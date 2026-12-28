// Content dates are calendar dates, so format in UTC or they shift by a day.
const format = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...options });

const full = format({ year: 'numeric', month: 'long', day: 'numeric' });
const short = format({ year: 'numeric', month: 'short' });

export const formatDate = (date: Date) => full.format(date);
export const formatMonth = (date: Date) => short.format(date);
export const isoDate = (date: Date) => date.toISOString().slice(0, 10);

const month = (yearMonth: string) => formatMonth(new Date(`${yearMonth}-01T00:00:00Z`));

/** "Sep 2025 – Present", "May 2025 – Aug 2025", or "May 2024" when there is no start. */
export function formatRange(start?: string, end?: string): string {
  if (!start) return end ? month(end) : '';
  return `${month(start)} – ${end ? month(end) : 'Present'}`;
}
