process.env.ALLOW_TEST_AUTH = "true";

import { connectToDatabase } from "@/lib/db/mongodb";
import { Customer } from "@/lib/db/models/Customer";
import { CustomerConsent } from "@/lib/db/models/CustomerConsent";
import { ContactImport } from "@/lib/db/models/ContactImport";
import { parseVcfText } from "@/lib/vcf-parser";
import { normalizeAndValidateEmail } from "@/lib/csv-parser";
import { processContactImport } from "@/lib/contact-import-service";
import mongoose from "mongoose";

let passed = 0;
let failed = 0;

function assert(cond: boolean, name: string, detail?: string) {
  if (cond) {
    console.log(`  ✓ PASS: ${name}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${name}${detail ? ` — ${detail}` : ""}`);
    failed++;
  }
}

async function runModule1Tests() {
  console.log("\n=== MODULE 1: CUSTOMER CONTACT IMPORT VERIFICATION ===\n");
  await connectToDatabase();
  await Customer.init();
  await CustomerConsent.init();
  await ContactImport.init();

  const suffix = Date.now().toString().slice(-5);
  const p1 = `91110${suffix}`;
  const p2 = `92220${suffix}`;
  const p3 = `93330${suffix}`;
  const cleanupPhones = [p1, p2, p3];
  const createdImportIds: any[] = [];

  try {
    // 1. VCF parsing test (including QUOTED-PRINTABLE + folded lines + multi-phone priority)
    const sampleVcf = [
      "BEGIN:VCARD",
      "VERSION:3.0",
      "N:Kapoor;Aarav;;;",
      "FN:Aarav Kapoor",
      "TEL;TYPE=HOME:+91 22 2520 1111",
      `TEL;TYPE=CELL,PREF:+91 ${p1}`,
      `EMAIL;TYPE=INTERNET:Aarav.${suffix}@Example.COM`,
      "BDAY:19940519",
      "ADR;TYPE=HOME:;;Postal Colony;Chembur;Mumbai;400071;India",
      "NOTE;ENCODING=QUOTED-PRINTABLE:Prefers organic=20hair=0D=0Aspa",
      "CATEGORIES:VIP,Chembur",
      "END:VCARD",
      "BEGIN:VCARD",
      "VERSION:3.0",
      "FN:Invalid Contact Bad Phone",
      "TEL;TYPE=CELL:1234",
      "END:VCARD",
      "BEGIN:VCARD",
      "VERSION:3.0",
      "FN:Invalid Email Guest",
      `TEL;TYPE=CELL:${p2}`,
      "EMAIL:not-an-email",
      "END:VCARD",
    ].join("\r\n");

    const parsedVcf = parseVcfText(sampleVcf);
    assert(parsedVcf.totalCards === 3, "VCF parser extracts 3 vCards");
    assert(parsedVcf.contacts[0].primaryPhone.includes(p1), "VCF prioritizes CELL,PREF phone over HOME");
    assert(parsedVcf.contacts[0].birthday === "1994-05-19", "VCF normalizes compact BDAY");
    assert(Boolean(parsedVcf.contacts[0].notes?.includes("Prefers organic")), "VCF decodes QUOTED-PRINTABLE note");

    // 2. Email validation
    assert(normalizeAndValidateEmail("  Test.User@Gmail.com ").email === "test.user@gmail.com", "Normalizes valid email");
    assert(!normalizeAndValidateEmail("bad@@domain").valid, "Rejects malformed email");

    // 3. Seed existing customer with blank email + OPTED_OUT WhatsApp consent for safe merge test
    const existingOptOut = await Customer.create({
      name: "Existing Prized Client",
      phone: p2,
      notes: "Original receptionist note",
      tags: ["ExistingTag"],
      whatsappConsent: "OPTED_OUT",
      emailConsent: "UNKNOWN",
    });

    // 4. VCF preview -> conflict detection + zero DB writes
    const vcfPreview = await processContactImport({
      action: "preview",
      format: "VCF",
      fileName: "phone_contacts.vcf",
      duplicatePolicy: "MERGE_MISSING",
      rawText: [
        "BEGIN:VCARD",
        "VERSION:3.0",
        "FN:Aarav Kapoor",
        `TEL;TYPE=CELL:+91 ${p1}`,
        `EMAIL:aarav.${suffix}@example.com`,
        "CATEGORIES:Bridal",
        "END:VCARD",
        "BEGIN:VCARD",
        "VERSION:3.0",
        "FN:Different Incoming Name",
        `TEL;TYPE=CELL:${p2}`,
        `EMAIL:merged.${suffix}@example.com`,
        "ADDRESS:Chembur East",
        "NOTE:Should not overwrite note",
        "CATEGORIES:NewTag",
        "END:VCARD",
        "BEGIN:VCARD",
        "VERSION:3.0",
        "FN:Duplicate Phone In File",
        `TEL;TYPE=CELL:${p1}`,
        "END:VCARD",
        "BEGIN:VCARD",
        "VERSION:3.0",
        "FN:Bad Email Row",
        `TEL;TYPE=CELL:${p3}`,
        "EMAIL:invalid-email",
        "END:VCARD",
      ].join("\n"),
      actorId: new mongoose.Types.ObjectId().toString(),
      actorName: "Owner QA",
    });

    assert(vcfPreview.mode === "preview", "Preview completes cleanly");
    assert(vcfPreview.newContactsCount === 1, "Preview counts 1 new contact");
    assert(vcfPreview.conflictCount === 1, "Preview flags 1 conflict diff with existing DB client");
    assert(vcfPreview.intraFileDuplicatesCount === 1, "Preview flags 1 intra-file duplicate");
    assert(vcfPreview.invalidRows === 1, "Preview flags 1 invalid email row");
    assert(
      vcfPreview.consentBreakdown?.whatsappDefault === "UNKNOWN" &&
        vcfPreview.consentBreakdown?.emailDefault === "UNKNOWN",
      "Preview reports UNKNOWN default for both WhatsApp and Email"
    );
    const beforeCommitCount = await Customer.countDocuments({ phone: p1 });
    assert(beforeCommitCount === 0, "Preview performs zero Customer writes");

    // 5. Commit with MERGE_MISSING -> safe non-destructive merge + consent defaults + ContactImport history
    const commitRes = await processContactImport({
      action: "commit",
      format: "CSV",
      fileName: "google_contacts.csv",
      sourceType: "GOOGLE_CONTACTS",
      duplicatePolicy: "MERGE_MISSING",
      rawText: [
        "First Name,Last Name,Phone 1 - Value,E-mail 1 - Value,Address 1 - Formatted,Labels",
        `Aarav,Kapoor,+91 ${p1},Aarav.${suffix}@Example.com,Postal Colony,VIP ::: Chembur`,
        `Different,Incoming,+91 ${p2},merged.${suffix}@example.com,Chembur East,ImportedTag`,
        `Duplicate,Email,${p3},Aarav.${suffix}@Example.com,,`,
      ].join("\n"),
      actorId: new mongoose.Types.ObjectId().toString(),
      actorName: "Owner QA",
    });

    if (commitRes.importId) createdImportIds.push(commitRes.importId);
    assert(commitRes.insertedCount === 1, "Commit inserts 1 new Google Contact");
    assert(commitRes.mergedCount === 1, "Commit safely merges 1 existing contact");
    assert(commitRes.intraFileDuplicatesCount === 1, "Detects intra-file email duplicate");

    const insertedCust = await Customer.findOne({ phone: p1 }).lean();
    assert(insertedCust?.name === "Aarav Kapoor", "Google First + Last Name combined cleanly");
    assert(insertedCust?.whatsappConsent === "PENDING", "New Customer whatsappConsent stays PENDING");
    assert(insertedCust?.emailConsent === "UNKNOWN", "New Customer emailConsent defaults UNKNOWN");

    const consentDoc = await CustomerConsent.findOne({ customerId: insertedCust?._id }).lean();
    assert(
      consentDoc?.whatsapp.status === "UNKNOWN" && consentDoc?.emailChannel.status === "UNKNOWN",
      "CustomerConsent record tracks WhatsApp & Email separately as UNKNOWN"
    );

    const mergedCust = await Customer.findById(existingOptOut._id).lean();
    assert(mergedCust?.name === "Existing Prized Client", "Safe merge preserves existing non-empty name");
    assert(mergedCust?.notes === "Original receptionist note", "Safe merge preserves existing non-empty notes");
    assert(mergedCust?.email === `merged.${suffix}@example.com`, "Safe merge fills previously blank email");
    assert(mergedCust?.address === "Chembur East", "Safe merge fills previously blank address");
    assert(
      Boolean(mergedCust?.tags.includes("ExistingTag") && mergedCust?.tags.includes("ImportedTag")),
      "Safe merge unions tags without dropping existing tags"
    );
    assert(mergedCust?.whatsappConsent === "OPTED_OUT", "Safe merge preserves OPTED_OUT consent strictly");

    const historyDoc = await ContactImport.findById(commitRes.importId).lean();
    assert(Boolean(historyDoc && historyDoc.status === "COMPLETED"), "ContactImport audit record created");
  } finally {
    await Customer.deleteMany({ phone: { $in: cleanupPhones } });
    await CustomerConsent.deleteMany({ phone: { $in: cleanupPhones } });
    if (createdImportIds.length > 0) {
      await ContactImport.deleteMany({ _id: { $in: createdImportIds } });
    }
    await mongoose.disconnect();
  }

  console.log(`\nModule 1 Tests: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

runModule1Tests().catch((err) => {
  console.error("Fatal Module 1 test error:", err);
  process.exit(1);
});
