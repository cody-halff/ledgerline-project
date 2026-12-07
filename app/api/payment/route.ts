import { db } from "@/lib/db";
import { executeRun } from "@/lib/run";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * A person's decision on one receipt that has not been applied.
 *   apply    - the receipt is for this invoice. The invoice is marked paid here and leaves open AR.
 *   rule_out - the receipt is not for any of the invoices it is holding. The holds are released.
 *   place    - the tool could not tell who paid; the person names the customer and that customer's invoices are held.
 *   undo     - reverses either.
 * QuickBooks remains the ledger: applying here records the decision and puts it on the list to key in.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { action?: string; payment_id?: string; invoice_id?: string; customer_id?: string; note?: string };
    const action = String(body.action ?? "");
    const paymentId = String(body.payment_id ?? "");
    const supa = db();
    const { data: payment, error: pErr } = await supa.from("payments").select("*").eq("payment_id", paymentId).maybeSingle();
    if (pErr) throw new Error(pErr.message);
    if (!payment) throw new Error(`No receipt ${paymentId}.`);
    const { data: match } = await supa.from("payment_matches").select("*").eq("payment_id", paymentId).maybeSingle();
    const now = new Date().toISOString();
    const note = body.note ? String(body.note).trim().slice(0, 400) : null;

    if (action === "apply") {
      if (payment.invoice_id) throw new Error("This receipt has already been applied.");
      const invoiceId = String(body.invoice_id ?? "");
      const { data: invoice, error: iErr } = await supa.from("invoices").select("invoice_id,customer_id,amount,status").eq("invoice_id", invoiceId).maybeSingle();
      if (iErr) throw new Error(iErr.message);
      if (!invoice) throw new Error(`No invoice ${invoiceId}.`);
      if (!["open", "overdue", "payment_failed"].includes(String(invoice.status))) throw new Error(`${invoiceId} is not open.`);
      const difference = Math.round((Number(payment.amount) - Number(invoice.amount)) * 100) / 100;
      if (difference !== 0) {
        throw new Error(
          `The receipt is $${Number(payment.amount).toLocaleString("en-US")} and the invoice is $${Number(invoice.amount).toLocaleString("en-US")}. Part payments and overpayments are applied in QuickBooks, not here.`,
        );
      }
      const a = await supa.from("payments").update({ invoice_id: invoiceId, applied_date: now.slice(0, 10) }).eq("payment_id", paymentId);
      if (a.error) throw new Error(a.error.message);
      const b = await supa.from("invoices").update({ status: "paid", paid_date: payment.received_date }).eq("invoice_id", invoiceId);
      if (b.error) throw new Error(b.error.message);
      const c = await supa.from("payment_matches").upsert(
        {
          payment_id: paymentId,
          how: match?.how ?? "person",
          confidence: match?.confidence ?? "none",
          candidates: match?.candidates ?? [],
          proposed_invoice_id: match?.proposed_invoice_id ?? null,
          status: "applied",
          applied_invoice_id: invoiceId,
          prior_status: invoice.status,
          decided_by: "AR Specialist",
          decided_at: now,
          note,
        },
        { onConflict: "payment_id" },
      );
      if (c.error) throw new Error(c.error.message);
      await supa.from("events").insert({
        invoice_id: invoiceId,
        customer_id: invoice.customer_id,
        actor: "AR Specialist",
        action: "payment_applied",
        detail: { payment_id: paymentId, amount: Number(payment.amount), received: payment.received_date, payer: payment.payer_name, matched_by: match?.how ?? "person" },
      });
    } else if (action === "rule_out") {
      if (payment.invoice_id) throw new Error("This receipt has already been applied.");
      const c = await supa.from("payment_matches").upsert(
        {
          payment_id: paymentId,
          how: match?.how ?? "person",
          confidence: match?.confidence ?? "none",
          candidates: match?.candidates ?? [],
          proposed_invoice_id: match?.proposed_invoice_id ?? null,
          status: "rejected",
          decided_by: "AR Specialist",
          decided_at: now,
          note,
        },
        { onConflict: "payment_id" },
      );
      if (c.error) throw new Error(c.error.message);
      await supa.from("events").insert({ actor: "AR Specialist", action: "payment_ruled_out", detail: { payment_id: paymentId, amount: Number(payment.amount), payer: payment.payer_name, note } });
    } else if (action === "place") {
      // The tool could not tell who paid. A person names the customer; that customer's invoices are then held.
      if (payment.invoice_id) throw new Error("This receipt has already been applied.");
      const customerId = String(body.customer_id ?? "");
      const { data: theirs, error: tErr } = await supa.from("invoices").select("invoice_id,customer_name").eq("customer_id", customerId).in("status", ["open", "overdue", "payment_failed"]);
      if (tErr) throw new Error(tErr.message);
      if (!theirs || theirs.length === 0) throw new Error("That customer has no open invoice. If the receipt is not for an open invoice, use Not for these invoices.");
      const c = await supa.from("payment_matches").upsert(
        {
          payment_id: paymentId,
          how: "person",
          confidence: "customer_only",
          candidates: theirs.map((i) => i.invoice_id),
          proposed_invoice_id: null,
          status: "placed",
          placed_customer_id: customerId,
          decided_by: "AR Specialist",
          decided_at: now,
          note,
        },
        { onConflict: "payment_id" },
      );
      if (c.error) throw new Error(c.error.message);
      await supa.from("events").insert({
        customer_id: customerId,
        actor: "AR Specialist",
        action: "payment_placed",
        detail: { payment_id: paymentId, amount: Number(payment.amount), payer: payment.payer_name, customer: theirs[0].customer_name, holds: theirs.map((i) => i.invoice_id) },
      });
    } else if (action === "undo") {
      if (!match || !["applied", "rejected", "placed"].includes(String(match.status))) throw new Error("There is nothing to undo on this receipt.");
      if (match.status === "applied" && match.applied_invoice_id) {
        const a = await supa.from("payments").update({ invoice_id: null, applied_date: null }).eq("payment_id", paymentId);
        if (a.error) throw new Error(a.error.message);
        const b = await supa.from("invoices").update({ status: match.prior_status ?? "overdue", paid_date: null }).eq("invoice_id", match.applied_invoice_id);
        if (b.error) throw new Error(b.error.message);
      }
      const d = await supa.from("payment_matches").delete().eq("payment_id", paymentId);
      if (d.error) throw new Error(d.error.message);
      await supa.from("events").insert({ invoice_id: match.applied_invoice_id ?? null, actor: "AR Specialist", action: "payment_undone", detail: { payment_id: paymentId, was: match.status } });
    } else {
      throw new Error("Unknown action.");
    }
    await executeRun();
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
