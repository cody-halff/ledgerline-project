import Link from "next/link";
import { shortDate } from "@/lib/format";

export function Header({ asOf, current }: { asOf?: string | null; current: "status" | "queue" }) {
  const link = (href: string, label: string, key: string) => (
    <Link
      href={href}
      aria-current={current === key ? "page" : undefined}
      className={
        current === key
          ? "border-b-2 border-ink pb-1 font-semibold"
          : "border-b-2 border-transparent pb-1 text-muted hover:text-ink"
      }
    >
      {label}
    </Link>
  );
  return (
    <header className="border-b border-rule bg-surface">
      <div className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-x-8 gap-y-2 px-6 pt-5 pb-3">
        <div>
          <p className="text-lg font-semibold tracking-tight">Ledgerline collections desk</p>
          {asOf && <p className="text-sm text-muted">Books as at {shortDate(asOf)}</p>}
        </div>
        <nav className="flex gap-6 text-sm" aria-label="Main">
          {link("/", "Status", "status")}
          {link("/queue", "Queue", "queue")}
        </nav>
      </div>
    </header>
  );
}
