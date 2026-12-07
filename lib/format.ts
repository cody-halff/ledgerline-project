export const usd = (n: number) => "$" + Math.round(n).toLocaleString("en-US");

export const pct = (part: number, whole: number) =>
  whole === 0 ? "0%" : `${Math.round((part / whole) * 100)}%`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function shortDate(iso: string | null | undefined): string {
  if (!iso) return "";
  return `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`;
}

export function dayCount(dpd: number): string {
  if (dpd > 0) return `${dpd} ${dpd === 1 ? "day" : "days"} late`;
  if (dpd === 0) return "Due today";
  return `Due in ${-dpd} ${dpd === -1 ? "day" : "days"}`;
}
