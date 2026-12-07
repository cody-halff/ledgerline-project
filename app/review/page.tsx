import { ReviewList, type ReviewItem } from "@/components/ReviewList";
import { SpotCheckList, type SpotItem } from "@/components/SpotCheckList";
import { dueDrafts } from "@/lib/reminders";
import { getSettings } from "@/lib/run";
import { Shell } from "@/components/Shell";
import { db } from "@/lib/db";
import { dayCount, shortDate, usd } from "@/lib/format";
import { GROUP_STYLE } from "@/lib/groups";
import { getLatestRun, getStates, getTicketsByIds, getTicketsForCustomers } from "@/lib/read";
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
  if (!r) return "not read";
  const parts: string[] = [];
  if (r.is_dispute) {
    parts.push(
      `disputes ${r.invoice_ref ?? "a bill, no invoice named"}${r.claim_type ? `: ${CLAIM[r.claim_type] ?? r.claim_type}` : ""}${r.withholding ? ", withholding payment" : ""}`,
    );
  }
  const flags = r.hold_flags ?? [];
  if (flags.length) parts.push(flags.join(", "));
  if (r.is_complaint && !r.is_dispute && flags.length === 0) parts.push("open complaint");
  return parts.length ? parts.join("; ") : "nothing for finance";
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

  type Held = { id: string; amount: number; state: (typeof states)[number] };
  const invoicesByTicket = new Map<string, Held[]>();
  for (const s of states) {
    const d = s.detail as D;
    for (const tid of d.ticket_ids as string[]) {
      invoicesByTicket.set(tid, [...(invoicesByTicket.get(tid) ?? []), { id: s.invoice_id, amount: Number(d.amount ?? 0), state: s }]);
    }
  }
  const ids = [...new Set([...invoicesByTicket.keys(), ...reviews.keys()])];
  const flagged = new Map((await getTicketsByIds(ids)).map((t) => [String(t.ticket_id), t]));

  // Every ticket from the customers involved, so the checker sees the history, not one message.
  const customerIds = [...new Set([...flagged.values()].map((t) => String(t.customer_id)))];
  const history = await getTicketsForCustomers(customerIds);
  const historyByCustomer = new Map<string, D[]>();
  for (const t of history) historyByCustomer.set(String(t.customer_id), [...(historyByCustomer.get(String(t.customer_id)) ?? []), t]);
  const allIds = history.map((t) => String(t.ticket_id));
  const reads = new Map<string, TicketRead>();
  for (let i = 0; i < allIds.length; i += 150) {
    const { data, error: rErr } = await db().from("ticket_reads").select("*").in("ticket_id", allIds.slice(i, i + 150));
    if (rErr) throw new Error(rErr.message);
    for (const r of (data ?? []) as TicketRead[]) reads.set(r.ticket_id, r);
  }
  const { data: customerRows } = customerIds.length
    ? await db().from("customers").select("customer_id,name,plan,current_arr,account_manager,payment_method").in("customer_id", customerIds)
    : { data: [] as D[] };
  const customers = new Map(((customerRows ?? []) as D[]).map((c) => [String(c.customer_id), c]));

  const stamp = (v: unknown) => String(v ?? "").replace("T", " ");
  const day = (v: unknown) => shortDate(stamp(v).slice(0, 10));
  const replyGap = (created: unknown, replied: unknown) => {
    if (!replied) return "No reply recorded";
    const hours = (Date.parse(stamp(replied).replace(" ", "T")) - Date.parse(stamp(created).replace(" ", "T"))) / 3_600_000;
    const after = hours < 1 ? "within the hour" : hours < 48 ? `after ${Math.round(hours)} h` : `after ${Math.round(hours / 24)} days`;
    return `${day(replied)}, ${after}`;
  };

  const { data: addedRows, error: addedErr } = await db().from("pass_checks").select("ticket_id").eq("verdict", "missed");
  if (addedErr) throw new Error(addedErr.message);
  const addedByPerson = new Set((addedRows ?? []).map((a) => a.ticket_id as string));

  const items: ReviewItem[] = ids
    .map((tid): { item: ReviewItem; heldAmount: number } => {
      const t = flagged.get(tid);
      const review = reviews.get(tid);
      const held = invoicesByTicket.get(tid) ?? [];
      const heldAmount = held.reduce((a, v) => a + v.amount, 0);
      // An overruled read no longer holds anything, so show what the reader said at the time.
      const read = review?.verdict === "rejected" ? review.read_snapshot : reads.get(tid);
      // The reader reads each ticket twice. Two different answers always go to a person.
      const twoAnswers = read?.agrees === false;
      const disagreement = twoAnswers
        ? `The reader read this ticket twice and got two answers: "${read?.second?.first ?? ""}" and "${read?.second?.second ?? ""}". The invoice is held on the more cautious of the two until you decide.`
        : null;
      const state: ReviewItem["state"] =
        review?.verdict === "rejected" ? "overruled" : review?.verdict === "confirmed" ? "confirmed" : heldAmount >= threshold || twoAnswers ? "to_check" : "below";
      const customer = customers.get(String(t?.customer_id));
      const first = held[0]?.state;
      const fd = (first?.detail ?? {}) as D;
      const name = String(fd.customer_name ?? customer?.name ?? "");
      const flags = (read?.hold_flags ?? []).filter((f) => f !== "open complaint");
      const kind: "dispute" | "hold" = first ? (first.grp === "disputed" ? "dispute" : "hold") : read?.is_dispute ? "dispute" : "hold";
      const heldIds = held.map((v) => v.id);
      const action =
        heldIds.length === 0
          ? kind === "dispute"
            ? `Hold ${read?.invoice_ref ?? "the disputed invoice"}. Do not send a reminder.`
            : `Hold every invoice for ${name}. Do not send a reminder.`
          : kind === "dispute"
            ? `Hold ${heldIds.join(" and ")}. Do not send a reminder.`
            : `Hold every open invoice for ${name} (${heldIds.join(", ")}). Do not send a reminder.`;
      const why = read?.is_dispute
        ? `The customer is disputing ${read.invoice_ref ?? "a Ledgerline bill without naming the invoice"}${read.claim_type ? ` (${CLAIM[read.claim_type] ?? read.claim_type})` : ""}${read.withholding ? " and says they will not pay until it is corrected" : ""}.${flags.length ? ` The ticket also raises ${flags.join(" and ")}.` : ""}`
        : flags.length
          ? `The ticket raises ${flags.join(" and ")} against Ledgerline. Policy: do not chase an account with an open escalation.`
          : "Support has not closed a complaint from this customer. Policy: do not chase a customer with an open complaint.";
      const recipient = fd.recipient as { name?: string; email?: string } | null | undefined;
      const arr = fd.arr ?? customer?.current_arr;
      const item: ReviewItem = {
        ticket_id: tid,
        customer: name,
        held: usd(heldAmount),
        state,
        note: review?.note ?? null,
        suggestion: {
          kind,
          action,
          why,
          disagreement,
          claim: read?.claim_summary ?? null,
          quote: read?.trigger_sentence ?? null,
          quoteSource: `${tid}, ${day(t?.created_at)}`,
          ifConfirmed: first ? `The hold stays. ${first.route}` : "The hold is put back.",
          ifOverruled:
            state === "overruled"
              ? "Done: the hold was released and the invoice was sorted again."
              : "The hold is released now and the invoice is sorted again, so a reminder may become due.",
        },
        invoices: held.map((v) => {
          const d = v.state.detail as D;
          return {
            id: v.id,
            amount: usd(v.amount),
            due: shortDate(String(d.due_date ?? "")),
            late: dayCount(v.state.days_past_due),
            group: GROUP_STYLE[v.state.grp].label,
            type: String(d.invoice_type ?? ""),
          };
        }),
        account: [
          { label: "Plan", value: String(fd.plan ?? customer?.plan ?? "") },
          { label: "ARR", value: arr === null || arr === undefined ? "" : usd(Number(arr)) },
          { label: "Top account", value: first ? (first.top_account ? "Yes" : "No") : "" },
          { label: "Account manager", value: String(fd.account_manager ?? customer?.account_manager ?? "") },
          { label: "Pays by", value: String(fd.payment_method ?? customer?.payment_method ?? "") },
          { label: "Billing contact", value: recipient ? `${recipient.name ?? ""} ${recipient.email ? `<${recipient.email}>` : ""}`.trim() : "" },
        ].filter((a) => a.value),
        history: (historyByCustomer.get(String(t?.customer_id)) ?? []).map((h) => ({
          ticket_id: String(h.ticket_id),
          opened: day(h.created_at),
          subject: String(h.subject ?? ""),
          category: String(h.category ?? ""),
          from: String(h.requester_name ?? ""),
          status: String(h.status ?? ""),
          replied: replyGap(h.created_at, h.first_response_at),
          resolved: h.resolved_at ? day(h.resolved_at) : "",
          read: String(h.ticket_id) === tid && review?.verdict === "rejected" ? "overruled" : conclusion(reads.get(String(h.ticket_id))),
          body: String(h.body ?? ""),
          flagged: String(h.ticket_id) === tid,
        })),
      };
      return { item, heldAmount };
    })
    // A hold a person added in the spot check is theirs already: it is shown there, not queued here.
    .filter(({ item }) => !addedByPerson.has(item.ticket_id))
    .filter(({ item }) => item.state === "overruled" || item.invoices.length > 0)
    .sort((a, b) => b.heldAmount - a.heldAmount)
    .map(({ item }) => item);

  // Spot check: tickets the reader passed, on accounts about to be chased for the review value or more.
  const settings = await getSettings();
  const lookbackStart = new Date(Date.parse(`${settings.as_of}T00:00:00Z`) - settings.hold_lookback_days * 86_400_000).toISOString().slice(0, 10);
  const { data: passData, error: passErr } = await db().from("pass_checks").select("ticket_id,verdict,note");
  if (passErr) throw new Error(passErr.message);
  const passes = new Map((passData ?? []).map((p) => [p.ticket_id as string, p]));
  const allStates = await getStates();
  const chase = dueDrafts(allStates, settings).filter((d) => Number(d.state.detail.amount ?? 0) >= threshold);
  const chaseByCustomer = new Map(chase.map((d) => [d.state.customer_id, d]));
  const passCustomerIds = [...new Set([...chaseByCustomer.keys()])];
  const passTickets = [
    ...(await getTicketsForCustomers(passCustomerIds)),
    ...(await getTicketsByIds([...passes.keys()])),
  ].filter((t, i, arr) => arr.findIndex((x) => x.ticket_id === t.ticket_id) === i);
  const passReads = new Map<string, TicketRead>();
  const passIds = passTickets.map((t) => String(t.ticket_id));
  for (let i = 0; i < passIds.length; i += 150) {
    const { data, error: rErr } = await db().from("ticket_reads").select("*").in("ticket_id", passIds.slice(i, i + 150));
    if (rErr) throw new Error(rErr.message);
    for (const x of (data ?? []) as TicketRead[]) passReads.set(x.ticket_id, x);
  }
  const stateByCustomer = new Map<string, (typeof allStates)[number]>();
  for (const st of allStates) if (!stateByCustomer.has(st.customer_id)) stateByCustomer.set(st.customer_id, st);
  const spot: SpotItem[] = passTickets
    .flatMap((t): SpotItem[] => {
      const tid = String(t.ticket_id);
      const check = passes.get(tid);
      const read = passReads.get(tid);
      const nothing = !read || (!read.is_dispute && (read.hold_flags ?? []).length === 0 && !(read.is_complaint && (t.status === "open" || t.status === "pending")));
      const due = chaseByCustomer.get(String(t.customer_id));
      const recent = stamp(t.created_at).slice(0, 10) >= lookbackStart;
      if (!check && !(nothing && due && recent)) return [];
      const about = due?.state ?? stateByCustomer.get(String(t.customer_id));
      return [
        {
          ticket_id: tid,
          customer: String(about?.detail.customer_name ?? t.customer_name ?? ""),
          reminder: due ? due.state.invoice_id : about ? `${about.invoice_id}, now held` : "",
          amount: about ? usd(Number(about.detail.amount ?? 0)) : "",
          opened: day(t.created_at),
          subject: String(t.subject ?? ""),
          from: String(t.requester_name ?? ""),
          status: String(t.status ?? ""),
          body: String(t.body ?? ""),
          read: read?.claim_summary || (read?.is_complaint ? "A complaint, closed by support" : "Nothing for finance"),
          state: check ? (check.verdict === "missed" ? "missed" : "agree") : "to_check",
          note: (check?.note as string | null) ?? null,
        },
      ];
    })
    .sort((a, b) => a.customer.localeCompare(b.customer) || b.opened.localeCompare(a.opened));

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
      <section className="mt-10">
        <h2 className="text-[15px] font-semibold">Spot check: tickets the reader passed</h2>
        <p className="mb-3 max-w-[90ch] text-[13px] text-muted">
          The queue above only shows what the reader flagged. These are tickets from the last {settings.hold_lookback_days} days that it read as nothing for finance,
          on accounts with a reminder of {usd(threshold)} or more due. Agree, or say what it missed and a hold is added. Any miss keeps automatic sending locked.
        </p>
        <SpotCheckList items={spot} />
      </section>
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
