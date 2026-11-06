import { connectToDatabase } from "../lib/db/mongodb";
import { WhatsAppMessageLog } from "../lib/db/models/WhatsAppMessageLog";

async function main() {
  await connectToDatabase();
  console.log("Connecting and syncing indexes for WhatsAppMessageLog...");
  await WhatsAppMessageLog.syncIndexes();
  const rawIndexes = await WhatsAppMessageLog.collection.indexes();
  console.log("Current MongoDB collection indexes for whatsappmessagelogs:");
  console.log(JSON.stringify(rawIndexes, null, 2));
  process.exit(0);
}

main().catch((err) => {
  console.error("Index check failed:", err);
  process.exit(1);
});

