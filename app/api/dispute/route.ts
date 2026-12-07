import { db } from "@/lib/db";
import { getDisputeRows } from "@/lib/disputes";
import { emailStatus, sendEmail } from "@/lib/email";
import { getStates } from "@/lib/read";
import { executeRun, getSettings } from "@/lib/run";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Steps on one disputed invoice.
 *   send_brief - email the brief to the account manager. Their decision clock starts.
 *   decide     - the account manager says the customer is right (with a credit) or the invoice stands.
 *   approve    - the VP Finance signs off a credit above the limit.
 *   send_back  - the VP Finance returns it to the account manager.
 *   reissued   - the AR Specialist has issued the corrected invoice in the ledger.
 *   reopen     - put it back to "to decide".
 * There are no logins yet, so who pressed the button is taken from the step, not checked.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { action?: string; invoice_id?: string; decision?: string; credit?: number; note?: string; brief_text?: string };
    const action = String(body.action ?? "");
    const invoiceId = String(body.invoice_id ?? "");
    const supa = db();
    const settings = await getSettings();
    const row = (await getDisputeRows()).find((r) => r.invoice_id === invoiceId);
    if (!row) throw new Error(`There is no dispute on file for ${invoiceId}.`);
    const state = (await getStates()).find((s) => s.invoice_id === invoiceId);
    const amount = Number(state?.detail.original_amount ?? state?.detail.amount ?? 0);
    const owner = String(state?.detail.account_manager ?? "Account manager");
    const now = new Date().toISOString();
    const note = body.note ? String(body.note).trim().slice(0, 600) : null;
    let patch: Record<string, unknown> = {};
    let actor = owner;
    let detail: Record<string, unknown> = {};

    if (action === "send_brief") {
      if (!emailStatus(settings.email_mode).ready) throw new Error("No email service is connected.");
      const text = String(body.brief_text ?? "").slice(0, 8000);
      if (!text) throw new Error("The brief is empty.");
      // The data room has no staff email addresses, so this one is made up. In test mode it is redirected anyway.
      const to = `${owner.toLowerCase().replace(/[^a-z ]/g, "").trim().replace(/\s+/g, ".")}@ledgerline.example`;
      const r = await sendEmail({
        to,
        subject: `Decision needed in ${settings.dispute_clock_days} working days: ${state?.detail.customer_name ?? ""} disputes ${invoiceId}`,
        body: text,
        key: `brief-${invoiceId}-${now.slice(0, 16)}`,
        mode: settings.email_mode,
      });
      patch = { sent_to_owner_at: now };
      actor = "AR Specialist";
      detail = { to, delivered_to: r.deliveredTo, redirected: r.redirected };
    } else if (action === "decide") {
      if (row.status !== "to_decide") throw new Error("This one has already been decided. Reopen it to change the decision.");
      if (body.decision === "invoice_stands") {
        patch = { status: "stands", decision: "invoice_stands", credit: 0, corrected_amount: amount, decision_note: note, decided_by: owner, decided_at: now, closed_at: now };
      } else if (body.decision === "customer_right") {
        const credit = Math.round(Number(body.credit) * 100) / 100;
        if (!Number.isFinite(credit) || credit <= 0) throw new Error("Enter the credit to give.");
        if (credit > amount) throw new Error("The credit cannot be more than the invoice.");
        const needsApproval = credit > settings.credit_approval_limit;
        patch = {
          status: needsApproval ? "to_approve" : "to_reissue",
          decision: "customer_right",
          credit,
          corrected_amount: Math.round((amount - credit) * 100) / 100,
          decision_note: note,
          decided_by: owner,
          decided_at: now,
        };
        detail = { credit, needs_vp_finance: needsApproval };
      } else {
        throw new Error("Choose a decision.");
      }
    } else if (action === "approve") {
      if (row.status !== "to_approve") throw new Error("Nothing is waiting for approval here.");
      patch = { status: "to_reissue", approved_by: "VP Finance", approved_at: now };
      actor = "VP Finance";
    } else if (action === "send_back") {
      if (row.status !== "to_approve") throw new Error("Nothing is waiting for approval here.");
      patch = { status: "to_decide", decision: null, credit: null, corrected_amount: null, decided_at: null, decision_note: note ?? row.decision_note };
      actor = "VP Finance";
    } else if (action === "reissued") {
      if (row.status !== "to_reissue") throw new Error("This one is not ready to reissue.");
      patch = { status: "corrected", closed_at: now };
      actor = "AR Specialist";
    } else if (action === "reopen") {
      patch = { status: "to_decide", decision: null, credit: null, corrected_amount: null, decided_by: null, decided_at: null, approved_by: null, approved_at: null, closed_at: null, decision_note: null };
      actor = "AR Specialist";
    } else {
      throw new Error("Unknown action.");
    }

    const up = await supa.from("disputes").update(patch).eq("invoice_id", invoiceId);
    if (up.error) throw new Error(up.error.message);
    await supa.from("events").insert({
      invoice_id: invoiceId,
      customer_id: state?.customer_id ?? null,
      actor,
      action: `dispute_${action}`,
      detail: { ...detail, decision: body.decision ?? null, note },
    });
    // Closing or reopening a dispute changes which group the invoice is in.
    if (action !== "send_brief") await executeRun();
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
