/**
 * Tukasa Salon CRM — RFC 2426 / 6350 vCard (.vcf) Parser
 * Supports Phone Contacts, Android/iOS vCards, and Google Contacts VCF exports.
 */

export interface ParsedVCardContact {
  entryNumber: number; // 1-indexed card index
  name: string;
  phones: string[];
  primaryPhone: string;
  email?: string;
  birthday?: string;
  address?: string;
  notes?: string;
  tags?: string[];
  rawFields: Record<string, string>;
}

export interface VcfParseResult {
  contacts: ParsedVCardContact[];
  totalCards: number;
}

function unfoldVcfLines(rawText: string): string[] {
  const clean = rawText.replace(/^\uFEFF/, "");
  // Handle QUOTED-PRINTABLE soft line breaks ("=\r\n" or "=\n") first
  const qpUnfolded = clean.replace(/=(?:\r\n|\n)/g, "");
  // Unfold standard RFC 2426 / 6350 continuation lines (CRLF or LF followed by space/tab)
  const unfolded = qpUnfolded.replace(/\r?\n[ \t]/g, "");
  return unfolded.split(/\r?\n/);
}

function decodeQuotedPrintable(input: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "=" && i + 2 < input.length && /^[0-9A-Fa-f]{2}$/.test(input.slice(i + 1, i + 3))) {
      bytes.push(parseInt(input.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const encoded = Buffer.from(ch, "utf8");
      for (const b of encoded) bytes.push(b);
    }
  }
  return Buffer.from(bytes).toString("utf8");
}

function unescapeVcfValue(val: string): string {
  return val
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

export function parseVcfText(vcfText: string, maxCards = 5000): VcfParseResult {
  const lines = unfoldVcfLines(vcfText);
  const contacts: ParsedVCardContact[] = [];

  let inCard = false;
  let cardNumber = 0;
  let fn = "";
  let nFallback = "";
  const telEntries: Array<{ value: string; priority: number }> = [];
  let email = "";
  let birthday = "";
  let address = "";
  let notes = "";
  const tags: string[] = [];
  let rawFields: Record<string, string> = {};

  const resetCard = () => {
    fn = "";
    nFallback = "";
    telEntries.length = 0;
    email = "";
    birthday = "";
    address = "";
    notes = "";
    tags.length = 0;
    rawFields = {};
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (/^BEGIN:VCARD$/i.test(line)) {
      inCard = true;
      cardNumber++;
      if (cardNumber > maxCards) {
        throw new Error(`VCF file exceeds maximum limit of ${maxCards.toLocaleString()} contacts.`);
      }
      resetCard();
      continue;
    }

    if (/^END:VCARD$/i.test(line)) {
      if (inCard) {
        // Order phone candidates: CELL/PREF first
        telEntries.sort((a, b) => b.priority - a.priority);
        const phones = Array.from(new Set(telEntries.map((t) => t.value).filter(Boolean)));
        contacts.push({
          entryNumber: cardNumber,
          name: (fn || nFallback).trim(),
          phones,
          primaryPhone: phones[0] || "",
          email: email || undefined,
          birthday: birthday || undefined,
          address: address || undefined,
          notes: notes || undefined,
          tags: tags.length > 0 ? Array.from(new Set(tags)) : undefined,
          rawFields,
        });
      }
      inCard = false;
      continue;
    }

    if (!inCard) continue;

    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) continue;

    const keyPart = line.slice(0, colonIdx);
    const valPartRaw = line.slice(colonIdx + 1);
    const keyUpper = keyPart.toUpperCase();

    // Strip optional Apple/Google group prefixes like "item1.TEL"
    const propSegment = keyUpper.split(";")[0];
    const propName = propSegment.includes(".") ? propSegment.split(".").pop() || propSegment : propSegment;
    const isQp = /ENCODING=QUOTED-PRINTABLE/i.test(keyUpper);

    const decodedRaw = isQp ? decodeQuotedPrintable(valPartRaw) : valPartRaw;
    const valClean = unescapeVcfValue(decodedRaw);

    rawFields[propName.toLowerCase()] = valClean;

    switch (propName) {
      case "FN": {
        if (valClean) fn = valClean;
        break;
      }
      case "N": {
        // Family;Given;Additional;Prefix;Suffix
        const parts = decodedRaw.split(";").map((p) => unescapeVcfValue(p));
        const given = [parts[1], parts[2], parts[0]].filter(Boolean).join(" ").trim();
        if (given) nFallback = given;
        break;
      }
      case "TEL": {
        // Google/Apple phone strings sometimes include multiple numbers or formatting
        const cleanedTel = valClean.replace(/^tel:/i, "").trim();
        if (cleanedTel) {
          let priority = 1;
          if (/CELL|MOBILE/i.test(keyUpper)) priority += 2;
          if (/PREF|TYPE=PREF/i.test(keyUpper)) priority += 1;
          telEntries.push({ value: cleanedTel, priority });
        }
        break;
      }
      case "EMAIL": {
        if (!email && valClean) {
          email = valClean.toLowerCase();
        }
        break;
      }
      case "BDAY": {
        if (valClean) {
          // Support YYYYMMDD -> YYYY-MM-DD, --MM-DD, YYYY-MM-DD
          const compact = valClean.match(/^(\d{4})(\d{2})(\d{2})$/);
          const compactNoYear = valClean.match(/^--(\d{2})-?(\d{2})$/);
          if (compact) {
            birthday = `${compact[1]}-${compact[2]}-${compact[3]}`;
          } else if (compactNoYear) {
            birthday = `${compactNoYear[2]}/${compactNoYear[1]}`;
          } else {
            birthday = valClean.split("T")[0];
          }
        }
        break;
      }
      case "ADR": {
        const parts = decodedRaw
          .split(";")
          .map((p) => unescapeVcfValue(p))
          .filter(Boolean);
        if (parts.length > 0 && !address) {
          address = parts.join(", ");
        }
        break;
      }
      case "NOTE": {
        if (valClean && !notes) {
          notes = valClean.slice(0, 1000);
        }
        break;
      }
      case "CATEGORIES": {
        const cats = valClean
          .split(/[,;]/)
          .map((c) => c.trim())
          .filter((c) => c && !c.startsWith("*"));
        tags.push(...cats);
        break;
      }
    }
  }

  return {
    contacts,
    totalCards: contacts.length,
  };
}
