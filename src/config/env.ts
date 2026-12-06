import { z } from "zod";

const emptyToUndefined = (val: unknown) =>
  typeof val === "string" && val.trim() === "" ? undefined : val;

const renderExternalUrl = process.env.RENDER_EXTERNAL_URL?.trim() || undefined;

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  MONGODB_URI: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .min(1, "MONGODB_URI is required for database connectivity")
      .default(
        process.env.NODE_ENV === "production"
          ? ""
          : "mongodb://127.0.0.1:27017/tukasa_salon_crm"
      )
  ),
  NEXTAUTH_SECRET: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .min(1, "NEXTAUTH_SECRET is required for session security")
      .default(
        process.env.NODE_ENV === "production"
          ? ""
          : "development_auth_secret_change_in_production_min_32_chars"
      )
  ),
  NEXTAUTH_URL: z.preprocess(
    emptyToUndefined,
    z.string().url().default(renderExternalUrl || "http://localhost:3000")
  ),
  ALLOWED_BOOKING_ORIGINS: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .default(renderExternalUrl || "http://localhost:3000,http://localhost:3001")
  ),
  ADMIN_EMAIL: z.preprocess(emptyToUndefined, z.string().email().optional()),
  ADMIN_PASSWORD: z.preprocess(emptyToUndefined, z.string().min(8).optional()),
  ADMIN_NAME: z.preprocess(emptyToUndefined, z.string().optional()),
  ADMIN_PHONE: z.preprocess(emptyToUndefined, z.string().optional()),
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

  const data = parsed.success ? parsed.data : envSchema.parse({});

  // Ensure NextAuth v4 sees an HTTPS origin automatically on first Render deploy if NEXTAUTH_URL was omitted
  if (!process.env.NEXTAUTH_URL?.trim() && renderExternalUrl) {
    process.env.NEXTAUTH_URL = renderExternalUrl;
  }

  return data;
}

export const env = getValidatedEnv();
