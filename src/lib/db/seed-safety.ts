import fs from "fs";
import path from "path";

export interface ValidatedSeedTarget {
  uri: string;
  dbName: string;
  host: string;
  isLocalhost: boolean;
}

export interface PreparedSeedTarget extends ValidatedSeedTarget {
  loadedFiles: string[];
}

export interface SeedEnvLoadResult {
  loadedFiles: string[];
  configuredKeys: Set<string>;
}

const LOCAL_DEFAULT_URI = "mongodb://127.0.0.1:27017/tukasa_salon_crm";

function parseDotEnvFile(content: string): Record<string, string> {
  const entries: Record<string, string> = {};
  const normalized = content.replace(/^\uFEFF/, "");

  for (const rawLine of normalized.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const withoutExport = trimmed.startsWith("export ")
      ? trimmed.slice("export ".length).trimStart()
      : trimmed;

    const match = withoutExport.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;

    const key = match[1];
    let rawVal = match[2];

    if (rawVal.startsWith('"')) {
      let parsed = "";
      let closed = false;
      for (let i = 1; i < rawVal.length; i++) {
        const ch = rawVal[i];
        if (ch === "\\" && i + 1 < rawVal.length) {
          const next = rawVal[i + 1];
          if (next === "n") parsed += "\n";
          else if (next === "r") parsed += "\r";
          else if (next === "t") parsed += "\t";
          else parsed += next;
          i++;
        } else if (ch === '"') {
          closed = true;
          break;
        } else {
          parsed += ch;
        }
      }
      entries[key] = closed ? parsed : rawVal.slice(1).trim();
    } else if (rawVal.startsWith("'")) {
      const endQuote = rawVal.indexOf("'", 1);
      entries[key] = endQuote >= 0 ? rawVal.slice(1, endQuote) : rawVal.slice(1).trim();
    } else {
      rawVal = rawVal.replace(/\s+#.*$/, "").trim();
      entries[key] = rawVal;
    }
  }

  return entries;
}

/**
 * Loads `.env` and `.env.local` for standalone CLI/seed scripts (`tsx`),
 * matching Next.js precedence: shell `process.env` > `.env.local` > `.env`.
 */
export function loadSeedEnvFiles(cwd = process.cwd()): SeedEnvLoadResult {
  const preexistingKeys = new Set<string>(
    Object.keys(process.env).filter((k) => process.env[k] !== undefined)
  );
  const configuredKeys = new Set<string>(preexistingKeys);
  const loadedFiles: string[] = [];

  for (const fileName of [".env", ".env.local"]) {
    const filePath = path.join(cwd, fileName);
    if (!fs.existsSync(filePath)) continue;

    const parsed = parseDotEnvFile(fs.readFileSync(filePath, "utf8"));
    loadedFiles.push(fileName);

    for (const [key, value] of Object.entries(parsed)) {
      configuredKeys.add(key);
      if (!preexistingKeys.has(key)) {
        process.env[key] = value;
      }
    }
  }

  return { loadedFiles, configuredKeys };
}

/**
 * Loads `.env`/`.env.local` and validates the resolved seed MongoDB target.
 * Never falls back to localhost if `MONGODB_URI` is configured anywhere in env or env files.
 */
export function prepareSeedTargetFromEnv(cwd = process.cwd()): PreparedSeedTarget {
  const envResult = loadSeedEnvFiles(cwd);
  const uriConfigured = envResult.configuredKeys.has("MONGODB_URI");
  const target = validateSeedDatabaseTarget(process.env.MONGODB_URI, {
    allowLocalFallback: !uriConfigured,
  });

  return {
    ...target,
    loadedFiles: envResult.loadedFiles,
  };
}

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
  const hasExplicitValue = rawUri !== undefined;
  const trimmedUri = (rawUri ?? "").trim();

  if (hasExplicitValue && !trimmedUri) {
    throw new Error(
      "MONGODB_URI is configured as empty. Provide a valid mongodb:// or mongodb+srv:// URI (e.g. .../tukasa_salon_demo), or unset MONGODB_URI for local development."
    );
  }

  const effectiveUri = trimmedUri || (options.allowLocalFallback ? LOCAL_DEFAULT_URI : "");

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
