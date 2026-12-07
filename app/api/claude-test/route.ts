// Temporary setup check: confirms the Claude API key works. Remove after testing.
export const dynamic = "force-dynamic";

export async function GET() {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    return Response.json({ ok: false, error: "ANTHROPIC_API_KEY is not set" }, { status: 500 });
  }
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: "claude-haiku-5-5",
      max_tokens: 16,
      messages: [{ role: "user", content: "Reply with the single word: ok" }],
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    return Response.json(
      { ok: false, status: res.status, error: data?.error?.message ?? "request failed" },
      { status: 502 }
    );
  }
  return Response.json({ ok: true, model: data.model, reply: data.content?.[0]?.text ?? "" });
}
