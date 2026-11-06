import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { User } from "../lib/db/models/User";

async function seedAdmin() {
  const mongoUri =
    process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/tukasa_salon_crm";
  const email = (process.env.ADMIN_EMAIL || "owner@tukasa.salon").toLowerCase();
  const password = process.env.ADMIN_PASSWORD || "TukasaOwner2026!";
  const name = process.env.ADMIN_NAME || "Tukasa Salon Owner";
  const phone = process.env.ADMIN_PHONE || "9800000000";

  console.log("Connecting to MongoDB...");
  await mongoose.connect(mongoUri);

  console.log(`Checking existing owner with email: ${email}`);
  const existingUser = await User.findOne({ email });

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
  console.log(`Email:    ${email}`);
  console.log(`Role:     OWNER`);
  console.log("Status:   ACTIVE");
  console.log("--------------------------------------------\n");

  await mongoose.disconnect();
}

seedAdmin().catch((err) => {
  console.error("❌ Seeding failed:", err);
  process.exit(1);
});

