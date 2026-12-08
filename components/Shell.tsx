import Link from "next/link";
import { LogoMark } from "@/components/Logo";
import { shortDate } from "@/lib/format";
import { GROUP_ORDER, GROUP_STYLE } from "@/lib/groups";
import type { LatestRun } from "@/lib/read";

export function Shell({
  run,
  current,
  children,
}: {
  run: LatestRun | null;
  current: string;
  children: React.ReactNode;
}) {
  const item = (href: string, key: string, label: React.ReactNode, count?: number, active = current === key) => (
    <Link
      key={key}
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 ${
        active ? "bg-ink/[0.06] font-semibold text-ink" : "text-ink/80 hover:bg-ink/[0.04]"
      }`}
    >
      <span className="inline-flex items-center gap-2">{label}</span>
      {count !== undefined && <span className="text-[12px] font-normal text-muted">{count}</span>}
    </Link>
  );
  const groups = run?.summary.groups;
  // The group list duplicates most of "To do", so it stays folded unless a group page is open.
  // Cash to apply is reached from "Receipts to apply" in To do, so it does not unfold the list.
  const groupOpen = (GROUP_ORDER as readonly string[]).includes(current) && current !== "cash_to_apply";

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="shrink-0 border-b border-rule bg-surface md:sticky md:top-0 md:h-screen md:w-56 md:border-r md:border-b-0">
        <div className="px-4 pt-4 pb-3">
          <Link href="/" className="flex items-center gap-2.5">
            <LogoMark size={30} />
            <span className="text-[16px] leading-none font-semibold tracking-tight">Collections Desk</span>
          </Link>
          <p className="mt-2 text-[12px] text-muted">For Ledgerline{run ? `. Books at ${shortDate(run.as_of)}` : ""}</p>
        </div>
        <nav aria-label="Main" className="flex flex-wrap gap-x-1 gap-y-0.5 px-2 pb-3 md:block md:space-y-0.5">
          {item("/", "overview", "Overview")}
          {item("/targets", "targets", "Against the targets")}
          {item("/group/all", "all", "All open invoices", run?.summary.open)}
          <details open={groupOpen} className="group w-full md:pt-3">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-ink/80 hover:bg-ink/[0.04] [&::-webkit-details-marker]:hidden">
              <span>Invoices by group</span>
              <svg aria-hidden viewBox="0 0 12 12" className="h-3 w-3 text-muted transition-transform group-open:rotate-90">
                <path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </summary>
            <div className="flex flex-wrap gap-x-1 gap-y-0.5 pt-0.5 md:block md:space-y-0.5 md:pl-2">
              {GROUP_ORDER.map((g) =>
                item(
                  `/group/${g}`,
                  g,
                  <>
                    <span aria-hidden className={`inline-block h-2.5 w-2.5 rounded-sm ${GROUP_STYLE[g].bg}`} />
                    {GROUP_STYLE[g].label}
                  </>,
                  groups?.[g].count,
                ),
              )}
            </div>
          </details>
          <p className="hidden px-2.5 pt-4 pb-1 text-[12px] text-muted md:block">To do</p>
          {item("/reminders", "reminders", "Reminders to send", run?.summary.reminders?.toSend)}
          {item("/reminders?show=cards#card-notices", "cards", "Failed-card notices", run?.summary.reminders?.cardNotices)}
          {item(
            "/disputes",
            "disputes",
            "Disputes to decide",
            run?.summary.disputes ? run.summary.disputes.toDecide + run.summary.disputes.toApprove + run.summary.disputes.toReissue : undefined,
          )}
          {item("/group/cash_to_apply", "cash", "Receipts to apply", run?.summary.unappliedPayments, current === "cash_to_apply")}
          {item("/review", "review", "AI Reader checks", run?.summary.review?.toReview)}
          <p className="hidden px-2.5 pt-4 pb-1 text-[12px] text-muted md:block">Records</p>
          {item("/source", "source", "Source data")}
          {item("/audit", "audit", "Audit trail")}
          {item("/settings", "settings", "Settings")}
          {item("/wrong", "wrong", "What it gets wrong")}
          {item("/help", "help", "Help")}
        </nav>
      </aside>
      <main className="min-w-0 flex-1 px-5 py-6 md:px-8">{children}</main>
    </div>
  );
}
