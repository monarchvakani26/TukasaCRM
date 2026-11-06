import mongoose from "mongoose";
import { env } from "@/config/env";

declare global {
  // eslint-disable-next-line no-var
  var mongooseConnection: {
    conn: typeof mongoose | null;
    promise: Promise<typeof mongoose> | null;
  };
}

let cached = global.mongooseConnection;

if (!cached) {
  cached = global.mongooseConnection = { conn: null, promise: null };
}

/**
 * Connect to MongoDB with safe connection reuse for Next.js App Router
 * Prevents multiple connections during hot-reloads and across serverless invocations.
 */
export async function connectToDatabase(): Promise<typeof mongoose> {
  const uri = env.MONGODB_URI;

  if (!uri) {
    throw new Error(
      "MONGODB_URI is not defined. Please set it in your environment or .env.local file."
    );
  }

  if (cached.conn) {
    return cached.conn;
  }

  if (!cached.promise) {
    const opts: mongoose.ConnectOptions = {
      bufferCommands: false,
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    };

    cached.promise = mongoose
      .connect(uri, opts)
      .then((mongooseInstance) => {
        if (process.env.NODE_ENV !== "production") {
          console.log("✅ [MongoDB] New connection established successfully.");
        }
        return mongooseInstance;
      })
      .catch((err) => {
        cached.promise = null;
        console.error("❌ [MongoDB] Connection error:", err.message);
        throw err;
      });
  }

  try {
    cached.conn = await cached.promise;
  } catch (e) {
    cached.promise = null;
    throw e;
  }

  return cached.conn;
}

export default connectToDatabase;

