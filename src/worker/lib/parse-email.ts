import PostalMime from "postal-mime";
import type { InboundEmail } from "../../shared/types";

/** Very small HTML → text fallback for HTML-only emails. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Parse a raw RFC 822 / MIME message (pasted text or the Email Worker stream). */
export async function parseRawEmail(raw: string | ArrayBuffer | ReadableStream<Uint8Array>): Promise<InboundEmail> {
  const parsed = await PostalMime.parse(raw);
  const from = parsed.from && "address" in parsed.from && parsed.from.address ? parsed.from : undefined;
  const to = parsed.to?.find((a) => a.address)?.address;
  const text = parsed.text?.trim() || (parsed.html ? htmlToText(parsed.html) : "");
  const date = parsed.date ? new Date(parsed.date) : null;
  return {
    from: from?.address ?? "",
    fromName: from?.name || undefined,
    to,
    subject: parsed.subject?.trim() || "(no subject)",
    text,
    receivedAt: date && !Number.isNaN(date.getTime()) ? date.toISOString() : undefined,
  };
}
