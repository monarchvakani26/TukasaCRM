/**
 * Canonical Asia/Kolkata (+05:30, no DST) date & time utilities.
 * Independent of the host machine's local timezone (Windows IST, Render UTC, etc.).
 */

const IST_OFFSET_MINUTES = 330; // +05:30

export function timeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

export function minutesToTime(minutes: number): string {
  const safeMin = Math.max(0, Math.min(23 * 60 + 59, Math.round(minutes)));
  const h = Math.floor(safeMin / 60);
  const m = safeMin % 60;
  return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}`;
}

export function addDaysToDateStr(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function isValidDateStr(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    !Number.isNaN(dt.getTime()) &&
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function getKolkataWeekday(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function getKolkataNow(referenceNow: Date = new Date()): {
  date: string;
  minutes: number;
} {
  const shifted = new Date(referenceNow.getTime() + IST_OFFSET_MINUTES * 60_000);
  const date = shifted.toISOString().slice(0, 10);
  const minutes = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
  return { date, minutes };
}

/**
 * Converts a salon wall-clock date ("YYYY-MM-DD") and time ("HH:MM") in Asia/Kolkata
 * to the exact UTC Date instant. Never appends 'Z'.
 */
export function parseKolkataDateTime(date: string, time: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const min = timeToMinutes(time);
  return new Date(Date.UTC(y, m - 1, d) + (min - IST_OFFSET_MINUTES) * 60_000);
}

/**
 * Converts a UTC Date to minutes-from-midnight in Asia/Kolkata on the given `date`.
 */
export function getMinutesOnKolkataDate(date: string, instant: Date): number {
  const dayStartUtc = parseKolkataDateTime(date, "00:00").getTime();
  return Math.round((instant.getTime() - dayStartUtc) / 60_000);
}

/**
 * Exact UTC start/end timestamps corresponding to a full Asia/Kolkata calendar day.
 */
export function getKolkataDayBounds(date: string): { start: Date; end: Date } {
  const start = parseKolkataDateTime(date, "00:00");
  const end = new Date(start.getTime() + 24 * 60 * 60_000 - 1);
  return { start, end };
}
