import { db } from "@/lib/db";
import { executeRun } from "@/lib/run";
import { SETTING_META } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Stages that may ever send without a person. The second and final reminders are never on this list. */
const CAN_BE_AUTOMATIC = ["courtesy", "7-day"];

/** Changes which reminder stages send without review, then sorts again so every invoice reflects it. */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { auto_send_stages?: unknown };
    if (!Array.isArray(body.auto_send_stages)) throw new Error("Say which stages send without review.");
    const stages = [...new Set(body.auto_send_stages.map(String))];
    const refused = stages.filter((s) => !CAN_BE_AUTOMATIC.includes(s));
    if (refused.length) throw new Error(`These stages are always reviewed by a person: ${refused.join(", ")}.`);
    const supa = db();
    const up = await supa.from("settings").upsert({
      key: "auto_send_stages",
      value: stages,
      label: SETTING_META.auto_send_stages.label,
      description: SETTING_META.auto_send_stages.description,
    });
    if (up.error) throw new Error(up.error.message);
    await supa.from("events").insert({ actor: "AR Specialist", action: "auto_send_stages_changed", detail: { stages } });
    await executeRun();
    return Response.json({ ok: true, auto_send_stages: stages });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
