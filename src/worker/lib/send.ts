import type { Env } from "../env";

export interface SendResult {
  ok: boolean;
  detail: string;
}

/** Send via Resend when RESEND_API_KEY is set; otherwise just log the email (demo). */
export async function sendEmail(env: Env, msg: { to: string; subject: string; text: string }): Promise<SendResult> {
  if (!env.RESEND_API_KEY) {
    console.log(`[send:log-only] to=${msg.to} subject=${JSON.stringify(msg.subject)}\n${msg.text}`);
    return { ok: true, detail: "Logged only (RESEND_API_KEY not set)" };
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.RESEND_FROM, to: [msg.to], subject: msg.subject, text: msg.text }),
  });
  const body = await res.text();
  if (!res.ok) return { ok: false, detail: `Resend ${res.status}: ${body.slice(0, 300)}` };
  let id = "";
  try {
    id = (JSON.parse(body) as { id?: string }).id ?? "";
  } catch {
    /* ignore */
  }
  return { ok: true, detail: `Sent via Resend${id ? ` (id ${id})` : ""}` };
}
