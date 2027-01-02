/** Today's date as the clock on this computer shows it. `toISOString` gives the day in UTC, which is tomorrow every evening west of Greenwich. */
export function today(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
