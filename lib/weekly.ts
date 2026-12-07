import { db } from "./db";
import { sendEmail } from "./email";
import { getSettings } from "./run";
import { loadTargets, weeklyNote } from "./targets";

const APP_URL = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "ledgerline-project.vercel.app"}`;

/** The note as it would be sent now, for showing on the Targets page. */
export async function previewWeeklyNote() {
  const targets = await loadTargets();
  return targets ? weeklyNote(targets, APP_URL) : null;
}

/**
 * Sends the weekly note for the COO. The daily run calls this on Mondays; a person can send it at any time.
 * `onlyIfDue` makes it a no-op when one has already gone in the last six days, so the timer never sends two.
 */
export async function sendWeeklyNote(options: { actor: string; onlyIfDue: boolean }) {
  const supa = db();
  if (options.onlyIfDue) {
    const { data, error } = await supa.from("events").select("at").eq("action", "weekly_note_sent").order("id", { ascending: false }).limit(1);
    if (error) throw new Error(error.message);
    const last = data?.[0]?.at as string | undefined;
    if (last && Date.now() - Date.parse(last) < 6 * 86_400_000) return { sent: false, reason: "One has already gone this week." };
  }
  const [settings, note] = await Promise.all([getSettings(), previewWeeklyNote()]);
  if (!note) throw new Error("Nothing has been sorted yet, so there is nothing to report.");
  const to = settings.weekly_note_to.trim();
  if (settings.email_mode === "live" && !to) throw new Error("Set the address the weekly note goes to in Settings first.");
  const r = await sendEmail({
    to: to || "the COO (address not set)",
    subject: note.subject,
    body: note.body,
    key: `weekly-note-${new Date().toISOString().slice(0, 13)}`,
    mode: settings.email_mode,
  });
  await supa.from("events").insert({
    actor: options.actor,
    action: "weekly_note_sent",
    detail: { to: to || null, delivered_to: r.deliveredTo.replace(/^(.).*(@.*)$/, "$1…$2"), redirected: r.redirected, provider_id: r.id, subject: note.subject },
  });
  return { sent: true, redirected: r.redirected };
}
