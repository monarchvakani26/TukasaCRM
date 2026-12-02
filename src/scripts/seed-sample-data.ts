import mongoose from "mongoose";
import { Service } from "../lib/db/models/Service";
import { Staff } from "../lib/db/models/Staff";
import { validateSeedDatabaseTarget } from "../lib/db/seed-safety";

async function seedData() {
  const target = validateSeedDatabaseTarget(process.env.MONGODB_URI, {
    allowLocalFallback: true,
  });

  console.log(
    `Connecting to MongoDB (${target.isLocalhost ? "localhost" : target.host}, db: ${target.dbName}) for sample services & staff...`
  );
  await mongoose.connect(target.uri, {
    serverSelectionTimeoutMS: 10000,
    connectTimeoutMS: 10000,
  });

  // 1. Seed Services
  const sampleServices = [
    {
      name: "Luxury Haircut & Styling",
      category: "HAIRCUT",
      durationMinutes: 45,
      bufferTimeMinutes: 10,
      price: 850,
      description: "Precision haircut, scalp wash, conditioning and blow-dry style.",
      isActive: true,
    },
    {
      name: "O3+ Bridal Brightening Facial",
      category: "FACIAL_SKINCARE",
      durationMinutes: 75,
      bufferTimeMinutes: 15,
      price: 3200,
      description: "Deep cleansing, exfoliation, and advanced bridal skin rejuvenation.",
      isActive: true,
    },
    {
      name: "Balayage Hair Color & Olaplex Spa",
      category: "HAIR_COLOR",
      durationMinutes: 150,
      bufferTimeMinutes: 20,
      price: 6800,
      description: "Hand-painted dimensional highlights paired with restorative Olaplex bond repair.",
      isActive: true,
    },
    {
      name: "Keratin Smooth Therapy",
      category: "HAIR_SPA",
      durationMinutes: 120,
      bufferTimeMinutes: 15,
      price: 5500,
      description: "Frizz-free, intense smoothing protein treatment lasting up to 4 months.",
      isActive: true,
    },
    {
      name: "Ayurvedic Scalp & Head Massage",
      category: "MASSAGE_BODY",
      durationMinutes: 40,
      bufferTimeMinutes: 10,
      price: 750,
      description: "Warm herbal oil massage for stress relief and hair vitality.",
      isActive: true,
    },
  ];

  for (const s of sampleServices) {
    await Service.findOneAndUpdate({ name: s.name }, s, {
      upsert: true,
      new: true,
    });
  }
  console.log(`✅ Seeded ${sampleServices.length} salon services.`);

  // 2. Seed Staff Members
  const sampleStaff = [
    {
      name: "Priya Verma",
      phone: "9816011223",
      email: "priya@tukasa.salon",
      role: "Senior Hair & Bridal Specialist",
      colorCode: "#846356",
      isActive: true,
      workingHours: [
        { day: 1, isAvailable: true, startTime: "10:00", endTime: "19:00" },
        { day: 2, isAvailable: true, startTime: "10:00", endTime: "19:00" },
        { day: 3, isAvailable: true, startTime: "10:00", endTime: "19:00" },
        { day: 4, isAvailable: true, startTime: "10:00", endTime: "19:00" },
        { day: 5, isAvailable: true, startTime: "10:00", endTime: "19:00" },
        { day: 6, isAvailable: true, startTime: "10:00", endTime: "20:00" },
        { day: 0, isAvailable: false, startTime: "10:00", endTime: "18:00" },
      ],
    },
    {
      name: "Aman Sharma",
      phone: "9418044556",
      email: "aman@tukasa.salon",
      role: "Master Barber & Stylist",
      colorCode: "#63473c",
      isActive: true,
      workingHours: [
        { day: 1, isAvailable: true, startTime: "10:30", endTime: "19:30" },
        { day: 2, isAvailable: true, startTime: "10:30", endTime: "19:30" },
        { day: 3, isAvailable: true, startTime: "10:30", endTime: "19:30" },
        { day: 4, isAvailable: false, startTime: "10:00", endTime: "19:00" },
        { day: 5, isAvailable: true, startTime: "10:30", endTime: "19:30" },
        { day: 6, isAvailable: true, startTime: "10:00", endTime: "20:00" },
        { day: 0, isAvailable: true, startTime: "11:00", endTime: "18:00" },
      ],
    },
    {
      name: "Neha Chandel",
      phone: "9805577889",
      email: "neha@tukasa.salon",
      role: "Aesthetician & Colorist",
      colorCode: "#a18073",
      isActive: true,
      workingHours: [
        { day: 1, isAvailable: true, startTime: "10:00", endTime: "19:00" },
        { day: 2, isAvailable: false, startTime: "10:00", endTime: "19:00" },
        { day: 3, isAvailable: true, startTime: "10:00", endTime: "19:00" },
        { day: 4, isAvailable: true, startTime: "10:00", endTime: "19:00" },
        { day: 5, isAvailable: true, startTime: "10:00", endTime: "19:00" },
        { day: 6, isAvailable: true, startTime: "10:00", endTime: "20:00" },
        { day: 0, isAvailable: true, startTime: "11:00", endTime: "18:00" },
      ],
    },
  ];

  for (const st of sampleStaff) {
    await Staff.findOneAndUpdate({ name: st.name }, st, {
      upsert: true,
      new: true,
    });
  }
  console.log(`✅ Seeded ${sampleStaff.length} staff members.`);

  await mongoose.disconnect();
}

seedData().catch((err) => {
  console.error("❌ Data seeding failed:", err);
  process.exit(1);
});

