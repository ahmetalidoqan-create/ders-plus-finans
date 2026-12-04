export function digitsOnly(value: string) {
  return String(value || "").replace(/\D/g, "");
}

export function normalizeTrMobile(raw: string): string | null {
  let digits = digitsOnly(raw);
  if (!digits) return null;
  if (digits.startsWith("90") && digits.length >= 12) digits = digits.slice(2);
  if (digits.startsWith("0") && digits.length >= 11) digits = digits.slice(1);
  if (digits.length !== 10 || !digits.startsWith("5")) return null;
  return digits;
}

export function formatPhoneDisplay(normalized: string) {
  if (normalized.length !== 10) return normalized;
  return `0${normalized.slice(0, 3)} ${normalized.slice(3, 6)} ${normalized.slice(6, 8)} ${normalized.slice(8)}`;
}
