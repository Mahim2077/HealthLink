/** Chamber schedules use Bangladesh civil dates; timestamps remain UTC. */
export function careDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const value = (type: string) => parts.find((part) => part.type === type)?.value;
  return `${value("year")}-${value("month")}-${value("day")}`;
}

const careDayFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric",
});
const careTimeFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function parseCareTimestamp(value: string): Date {
  // Older API responses can contain timezone-less UTC timestamps.
  return new Date(/^\d{4}-\d{2}-\d{2}T[\d:.]+$/.test(value) ? `${value}Z` : value);
}

export function formatCareDate(value: string): string {
  const date = parseCareTimestamp(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : careDayFormat.format(date);
}

export function formatCareDateTime(value: string): string {
  const date = parseCareTimestamp(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : `${careDayFormat.format(date)}, ${careTimeFormat.format(date)} (Dhaka)`;
}
