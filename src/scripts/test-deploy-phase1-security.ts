import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { User } from "@/lib/db/models/User";
import { authOptions } from "@/lib/auth/auth";
import {
  LOGIN_EMAIL_IP_MAX_ATTEMPTS,
  LOGIN_IP_MAX_ATTEMPTS,
} from "@/lib/rate-limit";
import { verifyMetaWebhookSignature } from "@/lib/whatsapp/signature";
import {
  prepareSeedTargetFromEnv,
  validateSeedDatabaseTarget,
} from "@/lib/db/seed-safety";
import {
  GET as handleWebhookGet,
  POST as handleWebhookPost,
} from "@/app/api/webhooks/whatsapp/route";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

async function runDeployPhase1SecurityTests() {
  console.log("=================================================================");
  console.log(" Tukasa Salon CRM — Deployment Prep Phase 1 Security Test Suite");
  console.log("=================================================================\n");

  await connectToDatabase();

  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const testEmail = `sec_test_${suffix}@tukasa.test`;
  const nonExistentEmail = `missing_${suffix}@tukasa.test`;
  const testPassword = "SecTestPassword#2026";
  const attackerIp = `203.0.113.${Math.floor(10 + Math.random() * 200)}`;
  const nonExistentIp = `203.0.113.${Math.floor(10 + Math.random() * 200)}`;
  const legitIp = `198.51.100.${Math.floor(10 + Math.random() * 200)}`;
  const sprayIp = `192.0.2.${Math.floor(10 + Math.random() * 200)}`;

  const prevSim = process.env.WHATSAPP_SIMULATION_MODE;
  const prevAppSecret = process.env.WHATSAPP_APP_SECRET;
  const prevVerifyToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;

  const passwordHash = await bcrypt.hash(testPassword, 10);
  const testUser = await User.create({
    name: "Security Test Owner",
    email: testEmail,
    phone: "9899998888",
    passwordHash,
    role: "OWNER",
    status: "ACTIVE",
  });

  const credentialsProvider: any = authOptions.providers.find(
    (p: any) => p.id === "credentials" || p.name === "Salon Credentials"
  );
  assert(Boolean(credentialsProvider?.options?.authorize), "Credentials authorize function must exist");

  const callAuthorize = async (email: string, password: string, ip: string) => {
    return credentialsProvider.options.authorize(
      { email, password },
      { headers: { "x-forwarded-for": ip } }
    );
  };

  try {
    // -----------------------------------------------------------------------
    // SUITE 1: Login Rate Limiting (Failed NextAuth Credentials Attempts)
    // -----------------------------------------------------------------------
    console.log("--- 1. Testing Persistent Login Rate Limiting ---");

    // 1A: Valid login succeeds immediately
    const okUser = await callAuthorize(testEmail, testPassword, legitIp);
    assert(okUser?.email === testEmail, "Valid login must succeed");
    console.log("  ✓ 1A: Valid credentials login succeeds");

    // 1B: Brute-force against existing user hits rate limit after LOGIN_EMAIL_IP_MAX_ATTEMPTS
    for (let i = 1; i <= LOGIN_EMAIL_IP_MAX_ATTEMPTS; i++) {
      let errMsg = "";
      try {
        await callAuthorize(testEmail, "WrongPassword!", attackerIp);
      } catch (err: any) {
        errMsg = err.message;
      }
      assert(
        errMsg === "Invalid credentials",
        `Attempt ${i} should return 'Invalid credentials', got '${errMsg}'`
      );
    }

    let throttledErr = "";
    try {
      // Even with right password from attacker IP, throttle blocks before password check
      await callAuthorize(testEmail, testPassword, attackerIp);
    } catch (err: any) {
      throttledErr = err.message;
    }
    assert(
      throttledErr.includes("Too many failed login attempts"),
      `6th attempt from throttled IP+email must be blocked, got '${throttledErr}'`
    );
    console.log("  ✓ 1B: Brute-force attempts from attacker IP blocked after 5 failures");

    // 1C: Legitimate user on different IP is NOT locked out
    const legitUser = await callAuthorize(testEmail, testPassword, legitIp);
    assert(legitUser?.email === testEmail, "Legitimate user on clean IP must not be locked out");
    console.log("  ✓ 1C: Legitimate user on separate IP remains unaffected");

    // 1D: Non-existent email produces identical errors & rate limit behavior (no enumeration)
    for (let i = 1; i <= LOGIN_EMAIL_IP_MAX_ATTEMPTS; i++) {
      let errMsg = "";
      try {
        await callAuthorize(nonExistentEmail, "WrongPassword!", nonExistentIp);
      } catch (err: any) {
        errMsg = err.message;
      }
      assert(
        errMsg === "Invalid credentials",
        `Non-existent user attempt ${i} should return identical 'Invalid credentials', got '${errMsg}'`
      );
    }

    let missingThrottledErr = "";
    try {
      await callAuthorize(nonExistentEmail, "WrongPassword!", nonExistentIp);
    } catch (err: any) {
      missingThrottledErr = err.message;
    }
    assert(
      missingThrottledErr === throttledErr,
      "Rate-limit error for non-existent email must be identical to existing email"
    );
    console.log("  ✓ 1D: Error messages identical across existing and non-existent emails");

    // 1E: Window expiration unblocks user automatically (no permanent lock) & success clears failure bucket
    const emailHash = crypto.createHash("sha256").update(testEmail.toLowerCase()).digest("hex").slice(0, 24);
    const emailIpKey = `rl:login_fail:ip_email:${attackerIp}:${emailHash}`;
    await mongoose.connection
      .collection("ratelimit_buckets")
      .updateOne({ _id: emailIpKey as any }, { $set: { expiresAt: new Date(Date.now() - 1000) } });

    const recoveredUser = await callAuthorize(testEmail, testPassword, attackerIp);
    assert(recoveredUser?.email === testEmail, "Expired window must allow login without permanent lock");
    const clearedDoc = await mongoose.connection
      .collection("ratelimit_buckets")
      .findOne({ _id: emailIpKey as any });
    assert(!clearedDoc, "Successful login must clear (ip, email) failed-attempt bucket");
    console.log("  ✓ 1E: Window expiry restores login access and success clears counter");

    // 1F: Per-IP global spray limit prevents rotating emails from one IP
    for (let i = 1; i <= LOGIN_IP_MAX_ATTEMPTS; i++) {
      try {
        await callAuthorize(`spray_${i}_${suffix}@tukasa.test`, "BadPass#1", sprayIp);
      } catch {
        // expected
      }
    }
    let sprayBlockedErr = "";
    try {
      await callAuthorize(`spray_final_${suffix}@tukasa.test`, "BadPass#1", sprayIp);
    } catch (err: any) {
      sprayBlockedErr = err.message;
    }
    assert(
      sprayBlockedErr.includes("Too many failed login attempts"),
      `IP spray beyond ${LOGIN_IP_MAX_ATTEMPTS} failed attempts must be blocked, got '${sprayBlockedErr}'`
    );
    console.log("  ✓ 1F: Per-IP spray threshold blocks password spraying across emails\n");

    // -----------------------------------------------------------------------
    // SUITE 2: WhatsApp Webhook Security (Simulation & Production Parity)
    // -----------------------------------------------------------------------
    console.log("--- 2. Testing WhatsApp Webhook Security ---");
    process.env.WHATSAPP_SIMULATION_MODE = "true";

    // 2A: Simulation mode WITHOUT WHATSAPP_APP_SECRET must fail signature check & reject POST
    delete process.env.WHATSAPP_APP_SECRET;
    const sampleBody = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
    const sigMissingSecret = verifyMetaWebhookSignature(sampleBody, null);
    assert(
      sigMissingSecret.isValid === false && sigMissingSecret.reason === "MISSING_APP_SECRET",
      `Expected MISSING_APP_SECRET in simulation mode, got ${JSON.stringify(sigMissingSecret)}`
    );

    const postNoSecretReq = new NextRequest("http://localhost:3000/api/webhooks/whatsapp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: sampleBody,
    });
    const postNoSecretRes = await handleWebhookPost(postNoSecretReq);
    assert(
      postNoSecretRes.status === 500,
      `POST webhook without WHATSAPP_APP_SECRET must fail with 500, got ${postNoSecretRes.status}`
    );
    console.log("  ✓ 2A: Missing WHATSAPP_APP_SECRET rejected even in simulation mode");

    // 2B: Simulation mode WITH WHATSAPP_APP_SECRET rejects missing/bad HMAC and accepts valid HMAC
    const simSecret = "sim_mode_webhook_hmac_secret_2026";
    process.env.WHATSAPP_APP_SECRET = simSecret;

    const unsignedPostReq = new NextRequest("http://localhost:3000/api/webhooks/whatsapp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: sampleBody,
    });
    const unsignedPostRes = await handleWebhookPost(unsignedPostReq);
    assert(unsignedPostRes.status === 401, `Unsigned webhook POST must return 401, got ${unsignedPostRes.status}`);

    const badSigPostReq = new NextRequest("http://localhost:3000/api/webhooks/whatsapp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-hub-signature-256": "sha256=" + "0".repeat(64),
      },
      body: sampleBody,
    });
    const badSigPostRes = await handleWebhookPost(badSigPostReq);
    assert(badSigPostRes.status === 401, `Invalid HMAC webhook POST must return 401, got ${badSigPostRes.status}`);

    const validHmac = crypto.createHmac("sha256", simSecret).update(sampleBody).digest("hex");
    const validPostReq = new NextRequest("http://localhost:3000/api/webhooks/whatsapp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-hub-signature-256": `sha256=${validHmac}`,
      },
      body: sampleBody,
    });
    const validPostRes = await handleWebhookPost(validPostReq);
    assert(validPostRes.status === 200, `Valid signed webhook POST in simulation mode must return 200, got ${validPostRes.status}`);
    console.log("  ✓ 2B: Simulation-mode POST enforces HMAC SHA-256 and accepts valid signatures");

    // 2C: GET webhook challenge rejects missing token & old hardcoded fallback
    delete process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    const getNoTokenReq = new NextRequest(
      "http://localhost:3000/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=tukasa_salon_webhook_verify_token&hub.challenge=12345"
    );
    const getNoTokenRes = await handleWebhookGet(getNoTokenReq);
    assert(
      getNoTokenRes.status === 500,
      `GET webhook without WHATSAPP_WEBHOOK_VERIFY_TOKEN must fail (500) and reject old fallback, got ${getNoTokenRes.status}`
    );

    process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = "secure_verify_token_phase1";
    const getWrongTokenReq = new NextRequest(
      "http://localhost:3000/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=tukasa_salon_webhook_verify_token&hub.challenge=12345"
    );
    const getWrongTokenRes = await handleWebhookGet(getWrongTokenReq);
    assert(
      getWrongTokenRes.status === 403,
      `GET webhook with wrong/legacy token must return 403, got ${getWrongTokenRes.status}`
    );

    const getValidTokenReq = new NextRequest(
      "http://localhost:3000/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=secure_verify_token_phase1&hub.challenge=challenge_ok"
    );
    const getValidTokenRes = await handleWebhookGet(getValidTokenReq);
    assert(
      getValidTokenRes.status === 200 && (await getValidTokenRes.text()) === "challenge_ok",
      "GET webhook with valid WHATSAPP_WEBHOOK_VERIFY_TOKEN must echo challenge"
    );
    console.log("  ✓ 2C: GET challenge requires WHATSAPP_WEBHOOK_VERIFY_TOKEN (no hardcoded fallback)\n");

    // -----------------------------------------------------------------------
    // SUITE 3: MongoDB Seed Target Safety Guards
    // -----------------------------------------------------------------------
    console.log("--- 3. Testing Atlas / Seed Database Safety Guards ---");

    let missingDbRejected = false;
    try {
      validateSeedDatabaseTarget("mongodb+srv://demo:secret@cluster0.example.mongodb.net/?retryWrites=true");
    } catch (err: any) {
      missingDbRejected = !err.message.includes("secret");
    }
    assert(missingDbRejected, "Unnamed/missing Atlas DB must be rejected without leaking URI credentials");

    let testDbRejected = false;
    try {
      validateSeedDatabaseTarget("mongodb+srv://demo:secret@cluster0.example.mongodb.net/test");
    } catch {
      testDbRejected = true;
    }
    assert(testDbRejected, "Default 'test' DB must be rejected");

    let prodDbRejected = false;
    try {
      validateSeedDatabaseTarget("mongodb+srv://demo:secret@cluster0.example.mongodb.net/tukasa_salon_prod");
    } catch {
      prodDbRejected = true;
    }
    assert(prodDbRejected, "Remote production DB must be rejected by default");

    const demoTarget = validateSeedDatabaseTarget(
      "mongodb+srv://demo:secret@cluster0.example.mongodb.net/tukasa_salon_demo?retryWrites=true"
    );
    assert(
      demoTarget.dbName === "tukasa_salon_demo" && !demoTarget.isLocalhost,
      "Dedicated tukasa_salon_demo Atlas URI must be permitted"
    );
    console.log("  ✓ 3A: Seed safety blocks unnamed/'test'/production DBs while allowing tukasa_salon_demo");

    // 3B: Dotenv precedence (process.env > .env.local > .env), no silent localhost override
    const prevMongoUri = process.env.MONGODB_URI;
    const prevAdminEmail = process.env.ADMIN_EMAIL;
    const tempEnvDir = fs.mkdtempSync(path.join(os.tmpdir(), "tukasa-seed-env-test-"));
    try {
      // Case 1: No .env files and no MONGODB_URI -> local dev fallback
      delete process.env.MONGODB_URI;
      delete process.env.ADMIN_EMAIL;
      const localFallback = prepareSeedTargetFromEnv(tempEnvDir);
      assert(
        localFallback.isLocalhost && localFallback.dbName === "tukasa_salon_crm",
        "Absence of MONGODB_URI and env files must preserve local development seed fallback"
      );

      // Case 2: .env.local overrides .env when shell MONGODB_URI is unset
      fs.writeFileSync(
        path.join(tempEnvDir, ".env"),
        "MONGODB_URI=mongodb://127.0.0.1:27017/tukasa_from_dotenv\nADMIN_EMAIL=from-dotenv@tukasa.test\n",
        "utf8"
      );
      fs.writeFileSync(
        path.join(tempEnvDir, ".env.local"),
        "# Local Atlas override\nMONGODB_URI=\"mongodb+srv://demo:secret@cluster0.example.mongodb.net/tukasa_salon_demo?retryWrites=true&w=majority\"\nADMIN_EMAIL=from-env-local@tukasa.test\n",
        "utf8"
      );
      delete process.env.MONGODB_URI;
      delete process.env.ADMIN_EMAIL;
      const envLocalTarget = prepareSeedTargetFromEnv(tempEnvDir);
      assert(
        !envLocalTarget.isLocalhost &&
          envLocalTarget.dbName === "tukasa_salon_demo" &&
          envLocalTarget.loadedFiles.includes(".env.local") &&
          process.env.ADMIN_EMAIL === "from-env-local@tukasa.test",
        "Standalone seed loader must load .env.local over .env when shell env is unset"
      );

      // Case 3: Shell process.env overrides .env.local
      process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/tukasa_shell_override";
      const shellOverrideTarget = prepareSeedTargetFromEnv(tempEnvDir);
      assert(
        shellOverrideTarget.isLocalhost && shellOverrideTarget.dbName === "tukasa_shell_override",
        "Explicit shell MONGODB_URI must take precedence over .env.local"
      );

      // Case 4: Empty MONGODB_URI="" in .env.local must fail loudly instead of falling back to localhost
      fs.writeFileSync(path.join(tempEnvDir, ".env.local"), "MONGODB_URI=\n", "utf8");
      delete process.env.MONGODB_URI;
      let emptyUriBlocked = false;
      try {
        prepareSeedTargetFromEnv(tempEnvDir);
      } catch {
        emptyUriBlocked = true;
      }
      assert(
        emptyUriBlocked,
        "Empty MONGODB_URI declared in .env.local must fail loudly instead of silently targeting localhost"
      );
      console.log("  ✓ 3B: Standalone seed env precedence (shell > .env.local > .env) & no-silent-localhost guard\n");
    } finally {
      if (prevMongoUri === undefined) delete process.env.MONGODB_URI;
      else process.env.MONGODB_URI = prevMongoUri;
      if (prevAdminEmail === undefined) delete process.env.ADMIN_EMAIL;
      else process.env.ADMIN_EMAIL = prevAdminEmail;
      fs.rmSync(tempEnvDir, { recursive: true, force: true });
    }

    console.log("=================================================================");
    console.log(" ALL DEPLOYMENT PREP PHASE 1 SECURITY TESTS PASSED (100%)");
    console.log("=================================================================");
  } finally {
    if (prevSim === undefined) delete process.env.WHATSAPP_SIMULATION_MODE;
    else process.env.WHATSAPP_SIMULATION_MODE = prevSim;
    if (prevAppSecret === undefined) delete process.env.WHATSAPP_APP_SECRET;
    else process.env.WHATSAPP_APP_SECRET = prevAppSecret;
    if (prevVerifyToken === undefined) delete process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    else process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = prevVerifyToken;

    await User.deleteOne({ _id: testUser._id });
    await mongoose.connection.collection("ratelimit_buckets").deleteMany({
      _id: {
        $regex: new RegExp(`^rl:login_fail:.*(${attackerIp}|${nonExistentIp}|${legitIp}|${sprayIp})`),
      } as any,
    });
    await mongoose.disconnect();
  }
}

runDeployPhase1SecurityTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
