import { ReviewList, type ReviewItem } from "@/components/ReviewList";
import { Shell } from "@/components/Shell";
import { db } from "@/lib/db";
import { shortDate, usd } from "@/lib/format";
import { GROUP_STYLE } from "@/lib/groups";
import { getLatestRun, getStates, getTicketsByIds } from "@/lib/read";
import { readVerdict } from "@/lib/reader";
import type { TicketRead } from "@/lib/types";

export const dynamic = "force-dynamic";

type D = Record<string, unknown>;
type Review = { ticket_id: string; verdict: "confirmed" | "rejected"; note: string | null; read_snapshot: TicketRead };

const CLAIM: Record<string, string> = {
  seat_count: "seat count",
  discount_not_applied: "discount not applied",
  fee_should_be_waived: "fee should be waived",
  tax: "tax",
  plan_or_billing_period: "plan or billing period",
  price_increase: "price increase",
  duplicate_charge: "duplicate charge",
  cancelled_item_still_billed: "cancelled item still billed",
  refund_owed: "refund owed",
  other: "other",
};

function conclusion(r: TicketRead | undefined): string {
  if (!r) return "nothing";
  const parts: string[] = [];
  if (r.is_dispute) {
    parts.push(
      `disputes ${r.invoice_ref ?? "a bill, no invoice named"}${r.claim_type ? `: ${CLAIM[r.claim_type] ?? r.claim_type}` : ""}${r.withholding ? ", withholding payment" : ""}`,
    );
  }
  const flags = r.hold_flags ?? [];
  if (flags.length) parts.push(flags.join(", "));
  if (r.is_complaint && !r.is_dispute && flags.length === 0) parts.push("open complaint");
  return parts.length ? parts.join("; ") : readVerdict(r);
}

export default async function ReviewPage() {
  const run = await getLatestRun();
  if (!run) {
    return (
      <Shell run={null} current="review">
        <h1 className="text-xl font-semibold tracking-tight">AI Reader checks</h1>
        <p className="mt-2 text-[13px] text-muted">Load the data room from the overview first.</p>
      </Shell>
    );
  }
  const threshold = run.summary.review?.threshold ?? 5000;
  const states = (await getStates()).filter(
    (s) => (s.grp === "disputed" || s.grp === "on_hold") && Array.isArray((s.detail as D).ticket_ids),
  );
  const { data: reviewData, error } = await db().from("read_reviews").select("ticket_id,verdict,note,read_snapshot");
  if (error) throw new Error(error.message);
  const reviews = new Map(((reviewData ?? []) as Review[]).map((r) => [r.ticket_id, r]));

  const invoicesByTicket = new Map<string, { id: string; amount: number; group: string; customer: string }[]>();
  for (const s of states) {
    const d = s.detail as D;
    for (const tid of d.ticket_ids as string[]) {
      invoicesByTicket.set(tid, [
        ...(invoicesByTicket.get(tid) ?? []),
        { id: s.invoice_id, amount: Number(d.amount ?? 0), group: GROUP_STYLE[s.grp].label.toLowerCase(), customer: String(d.customer_name ?? "") },
      ]);
    }
  }
  const ids = [...new Set([...invoicesByTicket.keys(), ...reviews.keys()])];
  const tickets = new Map((await getTicketsByIds(ids)).map((t) => [String(t.ticket_id), t]));
  const reads = new Map<string, TicketRead>();
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error: rErr } = await db().from("ticket_reads").select("*").in("ticket_id", ids.slice(i, i + 150));
    if (rErr) throw new Error(rErr.message);
    for (const r of (data ?? []) as TicketRead[]) reads.set(r.ticket_id, r);
  }
  const { data: customerRows } = await db()
    .from("customers")
    .select("customer_id,name")
    .in("customer_id", [...new Set([...tickets.values()].map((t) => String(t.customer_id)))]);
  const customerName = new Map((customerRows ?? []).map((c) => [String(c.customer_id), String(c.name)]));

  const items: ReviewItem[] = ids
    .map((tid): { item: ReviewItem; heldAmount: number } => {
      const t = tickets.get(tid);
      const review = reviews.get(tid);
      const held = invoicesByTicket.get(tid) ?? [];
      const heldAmount = held.reduce((a, v) => a + v.amount, 0);
      // An overruled read no longer holds anything, so show what the reader said at the time.
      const read = review?.verdict === "rejected" ? review.read_snapshot : reads.get(tid);
      const state: ReviewItem["state"] =
        review?.verdict === "rejected" ? "overruled" : review?.verdict === "confirmed" ? "confirmed" : heldAmount >= threshold ? "to_check" : "below";
      const item: ReviewItem = {
        ticket_id: tid,
        customer: held[0]?.customer || customerName.get(String(t?.customer_id)) || "",
        created: shortDate(String(t?.created_at ?? "").slice(0, 10)),
        ticket_status: String(t?.status ?? ""),
        subject: String(t?.subject ?? ""),
        body: String(t?.body ?? ""),
        conclusion: conclusion(read),
        summary: read?.claim_summary ?? null,
        quote: read?.trigger_sentence ?? null,
        invoices: held.map((v) => ({ id: v.id, amount: usd(v.amount), group: v.group })),
        held: usd(heldAmount),
        state,
        note: review?.note ?? null,
      };
      return { item, heldAmount };
    })
    .filter(({ item }) => item.state === "overruled" || item.invoices.length > 0)
    .sort((a, b) => b.heldAmount - a.heldAmount)
    .map(({ item }) => item);

  const r = run.summary.review;
  const checked = (r?.confirmed ?? 0) + (r?.rejected ?? 0);
  return (
    <Shell run={run} current="review">
      <h1 className="text-xl font-semibold tracking-tight">AI Reader checks</h1>
      <p className="text-[13px] text-muted">
        A person confirms or overrules every ticket read that holds {usd(threshold)} or more. Overruling releases the hold and teaches the reader.
      </p>
      <section aria-label="Key figures" className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="To check" value={String(r?.toReview ?? 0)} note={`${usd(r?.toReviewAmount ?? 0)} held`} />
        <Tile label="Confirmed" value={String(r?.confirmed ?? 0)} note={checked ? `${Math.round(((r?.confirmed ?? 0) / checked) * 100)}% of ${checked} checked` : "None checked yet"} />
        <Tile label="Overruled" value={String(r?.rejected ?? 0)} note="Shown to the reader as examples" />
        <Tile label="Review value" value={usd(threshold)} note="Raise it as the confirmed rate holds" />
      </section>
      <div className="mt-6">
        <ReviewList items={items} threshold={usd(threshold)} />
      </div>
    </Shell>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-lg border border-rule bg-surface px-4 py-3">
      <p className="text-[13px] text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>
      <p className="mt-0.5 text-[12px] text-muted">{note}</p>
    </div>
  );
}
