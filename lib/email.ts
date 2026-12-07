/**
 * Outgoing email, through Resend (https://resend.com/docs/api-reference/emails/send-email).
 *
 * Safety: a message only goes to a customer when BOTH are true: the Email delivery setting is "live",
 * and a verified sender address is set in EMAIL_FROM. Otherwise every message is redirected to
 * TEST_INBOX and its subject says where it would have gone.
 */
export function emailStatus(mode: "test" | "live" = "test") {
  const connected = Boolean(process.env.RESEND_API_KEY);
  const sender = process.env.EMAIL_FROM ?? null;
  const live = connected && mode === "live" && Boolean(sender);
  const testInbox = process.env.TEST_INBOX ?? null;
  return { connected, live, sender, testInbox, wantsLive: mode === "live", ready: connected && (live || Boolean(testInbox)) };
}

export type SendResult = { id: string; deliveredTo: string; redirected: boolean };

export async function sendEmail(input: { to: string; subject: string; body: string; key: string; mode: "test" | "live" }): Promise<SendResult> {
  const status = emailStatus(input.mode);
  if (!status.connected) throw new Error("No email service is connected yet. Use Open in my email.");
  if (!status.live && !status.testInbox) throw new Error("The test inbox is not set, so nothing can be sent safely.");
  const redirected = !status.live;
  // A made-up link or address must never reach a customer, whatever the settings say.
  if (!redirected && /\.example\b/.test(`${input.to} ${input.body}`)) {
    throw new Error("Not sent: this message has a placeholder pay link or a made-up address in it. Set the real pay link in Settings first.");
  }
  const to = redirected ? (status.testInbox as string) : input.to;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      "Idempotency-Key": input.key.slice(0, 256),
    },
    body: JSON.stringify({
      from: status.live ? process.env.EMAIL_FROM : "Ledgerline Billing (test) <onboarding@resend.dev>",
      to: [to],
      subject: redirected ? `[Test: would go to ${input.to}] ${input.subject}` : input.subject,
      text: input.body,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
  if (!res.ok || !data.id) throw new Error(`The email service refused the message: ${data.message ?? res.status}`);
  return { id: data.id, deliveredTo: to, redirected };
}
