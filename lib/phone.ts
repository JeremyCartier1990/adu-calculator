/** US 10-digit numbers become +1. Other 10–15 digit numbers keep a leading +. */
export function normalizePhone(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  if (digits.length >= 10 && digits.length <= 15) return `+${digits}`;
  return null;
}

/**
 * Digits used to compare two phone numbers. US numbers match with or without the
 * leading country code, so a +1 number and its 10-digit form share one key.
 */
export function phoneMatchKey(value: string): string | null {
  const normalized = normalizePhone(value);
  if (!normalized) return null;
  const digits = normalized.slice(1);
  if (digits.length === 11 && digits.startsWith("1")) return digits.slice(1);
  return digits;
}

/** Last four digits only. Logs use this so a full phone number is never written. */
export function maskPhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  const last4 = digits.slice(-4);
  return last4.length === 4 ? `***${last4}` : "***";
}

/** Normalized keys from a comma-separated list in any common phone format. */
export function unlimitedPhoneKeys(allowlist: string | null | undefined): string[] {
  if (!allowlist) return [];
  const keys: string[] = [];
  for (const part of allowlist.split(",")) {
    const key = phoneMatchKey(part);
    if (key && !keys.includes(key)) keys.push(key);
  }
  return keys;
}

/** True when the phone is listed in ADU_UNLIMITED_PHONES. Both sides are normalized first. */
export function isUnlimitedPhone(
  phone: string,
  allowlist: string | null | undefined = process.env.ADU_UNLIMITED_PHONES,
): boolean {
  const key = phoneMatchKey(phone);
  if (!key) return false;
  return unlimitedPhoneKeys(allowlist).includes(key);
}
