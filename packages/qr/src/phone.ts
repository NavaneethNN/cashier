/**
 * An Indian mobile number as guests type it ("+91 98765 43210", "098765-43210", "9123456789"):
 * its 10 digits, "" when nothing was typed, or null when it isn't one. 91 is the country code only
 * in front of 10 more digits; plenty of numbers start with 91 themselves.
 */
export function cleanPhone(typed: string): string | null {
  const digits = typed.replace(/[\s().-]/g, "");
  if (!digits) return "";
  const m = /^(?:\+91|91|0)?([6-9]\d{9})$/.exec(digits);
  return m ? m[1]! : null;
}
