import { DataTable, type Column, type Row } from "@/components/DataTable";
import { Shell } from "@/components/Shell";
import { db } from "@/lib/db";
import { getLatestRun } from "@/lib/read";

export const dynamic = "force-dynamic";

const WHAT: Record<string, string> = {
  run_completed: "Sorted every open invoice",
  tickets_read_by_ai: "AI Reader read tickets",
  dispute_briefs_written: "Dispute briefs written",
  read_confirmed: "AI read confirmed",
  read_overruled: "AI read overruled, hold released",
  read_check_undone: "AI read check undone",
  pass_agreed: "Spot check: agreed nothing to hold",
  pass_missed: "Spot check: reader missed it, hold added",
  pass_undone: "Spot check undone",
  reminder_edit_checked: "Edited reminder checked",
  reminder_marked_sent: "Reminder marked sent (own mail)",
  reminder_sent_from_tool: "Reminder sent from the tool",
  reminder_sent_automatically: "Reminder sent automatically",
  reminder_skipped: "Reminder not sent",
  reminder_mark_undone: "Reminder mark undone",
  auto_send_stages_changed: "Automatic stages changed",
  settings_changed: "Settings changed",
  dispute_send_brief: "Dispute brief sent to owner",
  dispute_decide: "Dispute decided",
  dispute_approve: "Credit approved",
  dispute_send_back: "Credit sent back",
  dispute_reissued: "Corrected invoice issued",
  dispute_reopen: "Dispute reopened",
  payment_applied: "Receipt applied to invoice",
  payment_ruled_out: "Receipt ruled out, hold released",
  payment_undone: "Receipt decision undone",
  file_uploaded: "File loaded",
  weekly_note_sent: "Weekly note sent",
  started_over: "Started over, AI reads kept",
  data_room_reloaded: "Data room reloaded",
  card_wording_approved: "Failed-card wording approved",
  card_wording_edited: "Failed-card wording edited",
  card_wording_reset: "Failed-card wording put back to the draft",
  card_wording_approval_withdrawn: "Failed-card wording approval withdrawn",
  payment_placed: "Receipt placed with a customer",
  reminder_history_cleared: "Loaded reminder history removed",
  time_logged: "Time on replies logged",
  daily_run: "Daily run",
  daily_run_skipped: "Daily run skipped",
  daily_run_failed: "Daily run failed",
};

const WHO: Record<string, string> = { tool: "Tool", timer: "Daily timer" };

function describe(detail: Record<string, unknown>): string {
  return Object.entries(detail)
    .filter(([, v]) => v !== null && v !== "" && !(Array.isArray(v) && v.length === 0))
    .map(([k, v]) => {
      const label = k.replace(/_/g, " ");
      if (Array.isArray(v)) return `${label}: ${v.length <= 3 && v.every((x) => typeof x !== "object") ? v.join(", ") : `${v.length} items`}`;
      if (typeof v === "object") return `${label}: ${JSON.stringify(v).slice(0, 80)}`;
      // The test inbox is a real person's address and this page is public, so it is shown shortened.
      const text = k === "delivered_to" ? String(v).replace(/^(.).*(@.*)$/, "$1…$2") : String(v);
      return `${label}: ${text.slice(0, 120)}`;
    })
    .join("; ")
    .slice(0, 320);
}

const COLUMNS: Column[] = [
  { key: "at", label: "When (Central)" },
  { key: "who", label: "Who", filter: true },
  { key: "what", label: "What", filter: true },
  { key: "invoice", label: "Invoice" },
  { key: "detail", label: "Detail", type: "long" },
];

export default async function AuditPage() {
  const run = await getLatestRun();
  const { data, error } = await db().from("events").select("id,at,actor,action,invoice_id,detail").order("id", { ascending: false }).limit(1000);
  if (error) throw new Error(error.message);
  const rows: Row[] = (data ?? []).map((e) => ({
    at: new Date(e.at as string).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }),
    who: WHO[e.actor as string] ?? String(e.actor),
    what: WHAT[e.action as string] ?? String(e.action).replace(/_/g, " "),
    invoice: (e.invoice_id as string | null) ?? null,
    detail: describe((e.detail ?? {}) as Record<string, unknown>),
  }));
  return (
    <Shell run={run} current="audit">
      <h1 className="text-xl font-semibold tracking-tight">Audit trail</h1>
      <p className="text-[13px] text-muted">
        Everything the tool or a person did, newest first. There are no logins yet, so a person is named by the step they took, not by who signed in.
      </p>
      <div className="mt-4">
        <DataTable columns={COLUMNS} rows={rows} exportName="audit-trail" empty="Nothing has been recorded yet." />
      </div>
    </Shell>
  );
}
