import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  MONGODB_URI: z
    .string()
    .min(1, "MONGODB_URI is required for database connectivity")
    .default(
      process.env.NODE_ENV === "production"
        ? ""
        : "mongodb://127.0.0.1:27017/tukasa_salon_crm"
    ),
  NEXTAUTH_SECRET: z
    .string()
    .min(1, "NEXTAUTH_SECRET is required for session security")
    .default(
      process.env.NODE_ENV === "production"
        ? ""
        : "development_auth_secret_change_in_production_min_32_chars"
    ),
  NEXTAUTH_URL: z.string().url().default("http://localhost:3000"),
  ALLOWED_BOOKING_ORIGINS: z
    .string()
    .default("http://localhost:3000,http://localhost:3001"),
  ADMIN_EMAIL: z.string().email().optional(),
  ADMIN_PASSWORD: z.string().min(8).optional(),
  ADMIN_NAME: z.string().optional(),
  ADMIN_PHONE: z.string().optional(),
});

function getValidatedEnv() {
  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    console.error("❌ Invalid environment variables configuration:", parsed.error.format());
    // In build or test time we avoid throwing hard to allow build steps to analyze schema
    if (process.env.NODE_ENV === "production") {
      throw new Error("Invalid environment variables. Check server logs.");
    }
  }

  return parsed.success ? parsed.data : envSchema.parse({});
}

export const env = getValidatedEnv();

