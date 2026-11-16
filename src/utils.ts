export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export const scanCode = (id: string) => `SC-${id.slice(-6).toUpperCase()}`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function time(d: Date) {
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** "Today", "Yesterday" or "Oct 12". */
export function formatDay(ts: number) {
  const d = new Date(ts);
  const now = new Date();
  if (sameDay(d, now)) return 'Today';
  if (sameDay(d, new Date(now.getTime() - 86400000))) return 'Yesterday';
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

export const formatDateTime = (ts: number) => `${formatDay(ts)}, ${time(new Date(ts))}`;
export const formatTime = (ts: number) => time(new Date(ts));

export function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning,' : h < 18 ? 'Good afternoon,' : 'Good evening,';
}

/** A short conversation title from the user's first question. */
export function chatTitle(text: string, max = 44) {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? clean.slice(0, max - 1).trimEnd() + '…' : clean || 'New chat';
}

/** Group items by recency for the history list: Today, Yesterday, Previous 7 days, Earlier. */
export function groupByRecency<T extends { updatedAt: number }>(items: T[], now = Date.now()) {
  const day = 86400000;
  const startOfToday = new Date(now).setHours(0, 0, 0, 0);
  const buckets: { title: string; items: T[] }[] = [
    { title: 'Today', items: [] },
    { title: 'Yesterday', items: [] },
    { title: 'Previous 7 days', items: [] },
    { title: 'Earlier', items: [] },
  ];
  for (const it of items) {
    const age = startOfToday - it.updatedAt;
    buckets[it.updatedAt >= startOfToday ? 0 : age <= day ? 1 : age <= 7 * day ? 2 : 3].items.push(it);
  }
  return buckets.filter((b) => b.items.length);
}
