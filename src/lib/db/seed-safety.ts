export interface ValidatedSeedTarget {
  uri: string;
  dbName: string;
  host: string;
  isLocalhost: boolean;
}

const LOCAL_DEFAULT_URI = "mongodb://127.0.0.1:27017/tukasa_salon_crm";

/**
 * Safely parses host and explicit database name from a MongoDB URI
 * without ever exposing credentials in logs or error messages.
 */
export function inspectMongoUriTarget(rawUri: string): {
  host: string;
  dbName: string;
  isLocalhost: boolean;
} {
  const trimmed = rawUri.trim();
  if (!trimmed.startsWith("mongodb://") && !trimmed.startsWith("mongodb+srv://")) {
    throw new Error("MONGODB_URI must start with mongodb:// or mongodb+srv://");
  }

  // Strip query string first, then strip scheme & credentials up to first '@' (if present)
  const withoutQuery = trimmed.split("?")[0];
  const afterScheme = withoutQuery.replace(/^mongodb(\+srv)?:\/\//, "");
  const atIdx = afterScheme.lastIndexOf("@");
  const hostAndPath = atIdx >= 0 ? afterScheme.slice(atIdx + 1) : afterScheme;

  const slashIdx = hostAndPath.indexOf("/");
  const hostPart = (slashIdx >= 0 ? hostAndPath.slice(0, slashIdx) : hostAndPath).toLowerCase();
  const dbName = slashIdx >= 0 ? hostAndPath.slice(slashIdx + 1).trim() : "";

  const firstHost = hostPart.split(",")[0].split(":")[0];
  const isLocalhost =
    firstHost === "127.0.0.1" || firstHost === "localhost" || firstHost === "::1";

  return {
    host: firstHost || "unknown",
    dbName,
    isLocalhost,
  };
}

/**
 * Validates that seed scripts target an explicit, safe demo/development database
 * and can never accidentally overwrite a production or unnamed ('test') database.
 */
export function validateSeedDatabaseTarget(
  rawUri = process.env.MONGODB_URI,
  options: { allowLocalFallback?: boolean } = {}
): ValidatedSeedTarget {
  const effectiveUri = (rawUri || "").trim() || (options.allowLocalFallback ? LOCAL_DEFAULT_URI : "");

  if (!effectiveUri) {
    throw new Error(
      "MONGODB_URI is required. Set MONGODB_URI pointing to the dedicated demo database (e.g. .../tukasa_salon_demo)."
    );
  }

  const { host, dbName, isLocalhost } = inspectMongoUriTarget(effectiveUri);

  if (!dbName || dbName.toLowerCase() === "test") {
    throw new Error(
      "MONGODB_URI must include an explicit database name (not empty or 'test'), e.g. /tukasa_salon_demo"
    );
  }

  const normalizedDb = dbName.toLowerCase();
  const looksLikeProduction =
    normalizedDb.includes("prod") || normalizedDb.includes("live");

  if (!isLocalhost) {
    const explicitOverride = process.env.ALLOW_SEED_TARGET_DB?.trim();
    const isExplicitDemoDb = normalizedDb.includes("demo");

    if (looksLikeProduction && explicitOverride !== dbName) {
      throw new Error(
        `SEED SAFETY BLOCK: Database "${dbName}" on remote host "${host}" appears to be a production database. Aborting seed.`
      );
    }

    if (!isExplicitDemoDb && explicitOverride !== dbName) {
      throw new Error(
        `SEED SAFETY BLOCK: Remote database "${dbName}" is not marked as a demo database (*demo*). Set ALLOW_SEED_TARGET_DB="${dbName}" only if you intend to seed this specific database.`
      );
    }
  }

  return {
    uri: effectiveUri,
    dbName,
    host,
    isLocalhost,
  };
}
