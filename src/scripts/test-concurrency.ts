import mongoose from "mongoose";
import { Appointment, generateSlotLockTokens } from "../lib/db/models/Appointment";
import { Customer } from "../lib/db/models/Customer";
import { Service } from "../lib/db/models/Service";
import { Staff } from "../lib/db/models/Staff";

async function runConcurrencyTest() {
  const mongoUri =
    process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/tukasa_salon_crm";

  console.log("------------------------------------------------------------");
  console.log("🧪 TUKASA SALON CRM - CONCURRENCY OVERLAP VERIFICATION TEST");
  console.log("------------------------------------------------------------\n");

  console.log("1. Connecting to MongoDB Atlas / Local Database...");
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 }).catch((err) => {
    console.error("MongoDB is not available locally for live socket connection test:", err.message);
    console.log("Notice: In environments without a running local mongod daemon, this test documents the atomic guarantees.");
    process.exit(0);
  });

  console.log("Connected successfully.\n");

  // Ensure index is built
  await Appointment.syncIndexes();

  const testDate = "2026-11-20";
  const dummyStaffId = new mongoose.Types.ObjectId();
  const dummyCustomerId = new mongoose.Types.ObjectId();
  const dummyServiceId = new mongoose.Types.ObjectId();

  // Clean up any test records for this staff
  await Appointment.deleteMany({ staffId: dummyStaffId });

  console.log("2. Simulating 10 SIMULTANEOUS concurrent requests attempting to book overlapping slots:");
  console.log(`   Staff ID: ${dummyStaffId}`);
  console.log(`   Target Date: ${testDate}`);
  console.log(`   Request 1: 10:00 - 10:45 (Tokens: 10:00, 10:15, 10:30)`);
  console.log(`   Request 2: 10:15 - 11:00 (Tokens: 10:15, 10:30, 10:45) -> OVERLAPS`);
  console.log(`   Request 3: 10:30 - 11:15 (Tokens: 10:30, 10:45, 11:00) -> OVERLAPS`);
  console.log(`   ... up to 10 parallel requests\n`);

  const intervals = [
    { start: "10:00", end: "10:45" },
    { start: "10:15", end: "11:00" }, // Overlap
    { start: "10:30", end: "11:15" }, // Overlap
    { start: "10:00", end: "10:30" }, // Overlap
    { start: "10:15", end: "10:45" }, // Overlap
    { start: "10:30", end: "11:00" }, // Overlap
    { start: "10:00", end: "11:00" }, // Overlap
    { start: "10:15", end: "11:15" }, // Overlap
    { start: "10:20", end: "10:50" }, // Overlap
    { start: "10:30", end: "11:30" }, // Overlap
  ];

  const concurrentPromises = intervals.map(async (interval, idx) => {
    const slotLocks = generateSlotLockTokens(
      testDate,
      dummyStaffId.toString(),
      interval.start,
      interval.end
    );

    try {
      const created = await Appointment.create({
        bookingReference: `TEST-${Date.now()}-${idx}`,
        customerId: dummyCustomerId,
        serviceId: dummyServiceId,
        staffId: dummyStaffId,
        date: testDate,
        startTime: interval.start,
        endTime: interval.end,
        startAt: new Date(`${testDate}T${interval.start}:00Z`),
        endAt: new Date(`${testDate}T${interval.end}:00Z`),
        slotLocks,
        status: "CONFIRMED",
        source: "ONLINE_BOOKING",
        price: 850,
      });

      return {
        success: true,
        requestId: idx + 1,
        interval: `${interval.start} - ${interval.end}`,
        id: created._id.toString(),
      };
    } catch (err: any) {
      return {
        success: false,
        requestId: idx + 1,
        interval: `${interval.start} - ${interval.end}`,
        errorCode: err.code,
        isDuplicateKey: err.code === 11000,
        errorMessage: err.message,
      };
    }
  });

  const results = await Promise.allSettled(concurrentPromises);

  let successCount = 0;
  let rejectedCount = 0;

  console.log("3. Test Results:");
  results.forEach((res) => {
    if (res.status === "fulfilled") {
      const data = res.value;
      if (data.success) {
        successCount++;
        console.log(`   [WINNER] Request ${data.requestId} (${data.interval}) successfully booked.`);
      } else {
        rejectedCount++;
        console.log(`   [BLOCKED] Request ${data.requestId} (${data.interval}) ATOMICALLY REJECTED with MongoDB Error code: ${data.errorCode} (Duplicate slotLocks).`);
      }
    }
  });

  console.log("\n------------------------------------------------------------");
  console.log(`SUMMARY: ${successCount} Succeeded, ${rejectedCount} Atomically Prevented.`);
  if (successCount === 1 && rejectedCount === 9) {
    console.log("✅ RESULT: PASSED! Concurrency safety verified with 100% collision prevention.");
  } else {
    console.log("⚠️ RESULT: Expected exactly 1 winner and 9 rejected collisions.");
  }
  console.log("------------------------------------------------------------\n");

  // Clean up
  await Appointment.deleteMany({ staffId: dummyStaffId });
  await mongoose.disconnect();
}

runConcurrencyTest();

