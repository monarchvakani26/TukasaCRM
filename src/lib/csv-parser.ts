/**
 * Tukasa Salon CRM — Robust CSV Parser
 * Complies with RFC 4180 for CSV parsing with quote escaping and newline handling.
 */

export interface ParsedCsvRow {
  rowNumber: number; // 1-indexed data row number (header is row 1)
  raw: Record<string, string>;
}

export interface CsvParseResult {
  headers: string[];
  rows: ParsedCsvRow[];
  totalLines: number;
}

/**
 * Splits raw CSV text into rows and columns, handling quoted fields with commas and newlines.
 */
export function parseCsvText(csvText: string, maxRows = 5000): CsvParseResult {
  const cleanText = csvText.replace(/^\uFEFF/, ""); // Remove UTF-8 BOM if present
  const lines: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const char = cleanText[i];
    const nextChar = cleanText[i + 1];

    if (inQuotes) {
      if (char === '"') {
        if (nextChar === '"') {
          // Escaped quote: "" -> "
          currentField += '"';
          i++;
        } else {
          // End of quoted field
          inQuotes = false;
        }
      } else {
        currentField += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ",") {
        currentRow.push(currentField.trim());
        currentField = "";
      } else if (char === "\r") {
        if (nextChar === "\n") {
          i++; // Skip \n in CRLF
        }
        currentRow.push(currentField.trim());
        currentField = "";
        // Only push non-empty rows
        if (currentRow.some((f) => f.length > 0)) {
          lines.push(currentRow);
        }
        currentRow = [];
      } else if (char === "\n") {
        currentRow.push(currentField.trim());
        currentField = "";
        if (currentRow.some((f) => f.length > 0)) {
          lines.push(currentRow);
        }
        currentRow = [];
      } else {
        currentField += char;
      }
    }
  }

  // Push final field/row if text didn't end with newline
  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    if (currentRow.some((f) => f.length > 0)) {
      lines.push(currentRow);
    }
  }

  if (lines.length === 0) {
    return { headers: [], rows: [], totalLines: 0 };
  }

  const rawHeaders = lines[0].map((h) => h.toLowerCase().trim());
  const dataLines = lines.slice(1);

  if (dataLines.length > maxRows) {
    throw new Error(`CSV file exceeds maximum limit of ${maxRows.toLocaleString()} data rows.`);
  }

  const rows: ParsedCsvRow[] = [];
  for (let idx = 0; idx < dataLines.length; idx++) {
    const dataRow = dataLines[idx];
    const rawMap: Record<string, string> = {};
    for (let c = 0; c < rawHeaders.length; c++) {
      const headerKey = rawHeaders[c];
      rawMap[headerKey] = dataRow[c] !== undefined ? dataRow[c].trim() : "";
    }
    rows.push({
      rowNumber: idx + 2, // Row 1 is header
      raw: rawMap,
    });
  }

  return {
    headers: rawHeaders,
    rows,
    totalLines: lines.length,
  };
}

/**
 * Maps known alias header names (including Google Contacts, phone & email CSV exports) to standard customer fields
 */
export function mapHeaderToStandardField(header: string): string | null {
  const h = header.toLowerCase().replace(/[\s_-]+/g, "");
  if (["name", "customername", "fullname", "clientname", "displayname"].includes(h)) return "name";
  if (["firstname", "givenname"].includes(h)) return "firstName";
  if (["lastname", "familyname", "surname"].includes(h)) return "lastName";
  if (
    [
      "phone",
      "phonenumber",
      "mobile",
      "mobilenumber",
      "contact",
      "contactnumber",
      "phone1value",
      "primaryphone",
      "cell",
      "mobilephone",
    ].includes(h)
  ) {
    return "phone";
  }
  if (["email", "emailaddress", "email1value", "primaryemail"].includes(h)) return "email";
  if (["gender", "sex"].includes(h)) return "gender";
  if (["birthday", "dob", "dateofbirth", "birthdate"].includes(h)) return "birthday";
  if (["address", "location", "city", "address1formatted", "homeaddress"].includes(h)) return "address";
  if (["notes", "note", "remark", "remarks"].includes(h)) return "notes";
  if (["tags", "tag", "labels", "label", "groupmembership"].includes(h)) return "tags";
  return null;
}

const STRICT_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeAndValidateEmail(raw?: string | null): {
  email?: string;
  valid: boolean;
} {
  if (!raw || typeof raw !== "string") return { valid: true };
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return { valid: true };
  if (!STRICT_EMAIL_REGEX.test(trimmed)) {
    return { valid: false };
  }
  return { email: trimmed, valid: true };
}

