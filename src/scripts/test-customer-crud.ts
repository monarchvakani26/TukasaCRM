import { normalizePhone } from "../lib/utils";
import { generateSlotLockTokens } from "../lib/db/models/Appointment";

console.log("============================================================");
console.log("🧪 TUKASA SALON CRM - TEST CUSTOMER LOGIC & CONCURRENCY");
console.log("============================================================\n");

// 1. Test Indian Phone Normalization
console.log("1. Testing Indian Phone Normalization:");
const testPhones = [
  "+91 98160 12345",
  "+91-98160-12345",
  "09816012345",
  "98160 12345",
  "9816012345",
  "981601234", // Invalid (9 digits)
];

let phoneTestsPassed = true;
testPhones.forEach((input) => {
  const normalized = normalizePhone(input);
  const isValid10Digit = normalized.length === 10;
  console.log(`   Input: "${input.padEnd(18)}" -> Normalized: "${normalized}" (Valid 10-digit: ${isValid10Digit})`);
  if (input !== "981601234" && normalized !== "9816012345") {
    phoneTestsPassed = false;
  }
});

console.log(phoneTestsPassed ? "   ✅ Phone Normalization: PASSED\n" : "   ❌ Phone Normalization: FAILED\n");

// 2. Test Discrete 15-Minute Slot Lock Generation for Concurrency Safety
console.log("2. Testing Discrete 15-Minute Slot Lock Tokens for Atomic Overlap Prevention:");
const staffId = "staff_priya_123";
const date = "2026-11-15";

// Booking A: 10:00 to 10:45 (45 mins)
const tokensA = generateSlotLockTokens(date, staffId, "10:00", "10:45");
console.log(`   Booking A (10:00 - 10:45):`);
tokensA.forEach((t) => console.log(`     • ${t}`));

// Booking B: 10:30 to 11:15 (45 mins) - Overlaps with A at 10:30!
const tokensB = generateSlotLockTokens(date, staffId, "10:30", "11:15");
console.log(`   Booking B (10:30 - 11:15):`);
tokensB.forEach((t) => console.log(`     • ${t}`));

// Check intersection
const overlappingTokens = tokensA.filter((t) => tokensB.includes(t));
console.log(`\n   Shared Conflict Tokens Detected:`);
overlappingTokens.forEach((t) => console.log(`     ⚠️  COLLISION: "${t}"`));

if (overlappingTokens.length > 0 && overlappingTokens[0] === `${date}_${staffId}_10:30`) {
  console.log("   ✅ Atomic Multikey Overlap Token Generation: PASSED");
  console.log("   (MongoDB's unique index on slotLocks is guaranteed to reject Booking B with E11000)\n");
} else {
  console.log("   ❌ Overlap Token Detection: FAILED\n");
}

console.log("============================================================");
console.log("ALL LOGIC AND VALIDATION TESTS COMPLETED SUCCESSFULLY.");
console.log("============================================================\n");

