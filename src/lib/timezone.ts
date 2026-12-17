export interface LocalizationSettings {
  currency: string;
  currencySymbol: string;
  taxName: string;
  taxRatePercent: number;
  timezone: string;
  dateFormat: "DD/MM/YYYY" | "MM/DD/YYYY" | "YYYY-MM-DD";
}

export const DEFAULT_LOCALIZATION: LocalizationSettings = {
  currency: "AUD",
  currencySymbol: "$",
  taxName: "GST",
  taxRatePercent: 10,
  timezone: "Australia/Sydney",
  dateFormat: "DD/MM/YYYY",
};

export function formatCurrency(
  cents: number,
  currency = "AUD"
): string {
  const amount = (cents || 0) / 100;
  try {
    return new Intl.NumberFormat("en-AU", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `$${amount.toFixed(2)}`;
  }
}

export function formatDateTimeInTz(
  date: Date | string | null | undefined,
  timezone = "Australia/Sydney",
  includeTime = true
): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "—";

  try {
    return new Intl.DateTimeFormat("en-AU", {
      timeZone: timezone,
      year: "numeric",
      month: "short",
      day: "2-digit",
      ...(includeTime
        ? { hour: "2-digit", minute: "2-digit", hour12: true }
        : {}),
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

export function formatDateInputInTz(
  date: Date | string | null | undefined,
  timezone = "Australia/Sydney"
): string {
  if (!date) return "";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}
