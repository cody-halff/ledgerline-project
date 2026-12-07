/**
 * Outgoing email, through Resend (https://resend.com/docs/api-reference/emails/send-email).
 *
 * Safety: unless EMAIL_LIVE is "true" AND a verified sender is set in EMAIL_FROM, every message is
 * redirected to TEST_INBOX and its subject says where it would have gone. Nothing reaches a customer
 * address until someone sets both on purpose.
 */
export function emailStatus() {
  const connected = Boolean(process.env.RESEND_API_KEY);
  const live = connected && process.env.EMAIL_LIVE === "true" && Boolean(process.env.EMAIL_FROM);
  const testInbox = process.env.TEST_INBOX ?? null;
  return { connected, live, testInbox, ready: connected && (live || Boolean(testInbox)) };
}

export type SendResult = { id: string; deliveredTo: string; redirected: boolean };

export async function sendEmail(input: { to: string; subject: string; body: string; key: string }): Promise<SendResult> {
  const status = emailStatus();
  if (!status.connected) throw new Error("No email service is connected yet. Use Open in my email.");
  if (!status.live && !status.testInbox) throw new Error("The test inbox is not set, so nothing can be sent safely.");
  const redirected = !status.live;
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
