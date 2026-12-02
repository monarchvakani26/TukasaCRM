import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { User } from "../lib/db/models/User";
import { validateSeedDatabaseTarget } from "../lib/db/seed-safety";

const DEFAULT_LOCAL_PASSWORDS = new Set(["TukasaOwner2026!", "password", "12345678"]);

async function seedAdmin() {
  const target = validateSeedDatabaseTarget(process.env.MONGODB_URI, {
    allowLocalFallback: true,
  });

  const envEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const envPassword = process.env.ADMIN_PASSWORD?.trim();

  if (!target.isLocalhost) {
    if (!envEmail || !envPassword) {
      throw new Error(
        "SECURITY ERROR: ADMIN_EMAIL and ADMIN_PASSWORD must be explicitly provided when seeding a remote database."
      );
    }
    if (envPassword.length < 12 || DEFAULT_LOCAL_PASSWORDS.has(envPassword)) {
      throw new Error(
        "SECURITY ERROR: ADMIN_PASSWORD for a remote/demo database must be at least 12 characters and must not match default seed passwords."
      );
    }
  }

  const email = envEmail || "owner@tukasa.salon";
  const password = envPassword || "TukasaOwner2026!";
  const name = process.env.ADMIN_NAME?.trim() || "Tukasa Salon Demo Owner";
  const phone = process.env.ADMIN_PHONE?.trim() || "9800000000";

  console.log(`Connecting to MongoDB (${target.isLocalhost ? "localhost" : target.host}, db: ${target.dbName})...`);
  await mongoose.connect(target.uri, {
    serverSelectionTimeoutMS: 10000,
    connectTimeoutMS: 10000,
  });

  console.log(`Checking existing owner with email: ${email}`);
  const existingUser = await User.findOne({ email });

  if (existingUser && process.env.ADMIN_SKIP_IF_EXISTS === "true") {
    console.log(`ℹ️ Owner account already exists (${email}); skipping modification due to ADMIN_SKIP_IF_EXISTS=true.`);
    await mongoose.disconnect();
    return;
  }

  const salt = await bcrypt.genSalt(10);
  const passwordHash = await bcrypt.hash(password, salt);

  if (existingUser) {
    existingUser.name = name;
    existingUser.phone = phone;
    existingUser.passwordHash = passwordHash;
    existingUser.role = "OWNER";
    existingUser.status = "ACTIVE";
    await existingUser.save();
    console.log(`✅ Updated existing owner account: ${email}`);
  } else {
    await User.create({
      name,
      email,
      phone,
      passwordHash,
      role: "OWNER",
      status: "ACTIVE",
    });
    console.log(`✅ Created initial owner account: ${email}`);
  }

  console.log("\n--------------------------------------------");
  console.log("Salon Owner Account Ready:");
  console.log(`Database: ${target.dbName}`);
  console.log(`Email:    ${email}`);
  console.log(`Role:     OWNER`);
  console.log("Status:   ACTIVE");
  console.log("--------------------------------------------\n");

  await mongoose.disconnect();
}

seedAdmin().catch((err) => {
  console.error("❌ Seeding failed:", err.message || err);
  process.exit(1);
});

