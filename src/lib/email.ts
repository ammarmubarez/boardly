import { q } from "./db";

/**
 * Email through Resend (https://resend.com): RESEND_API_KEY, and EMAIL_FROM such as "Boardly <alerts@yourdomain.com>"
 * once that domain is verified with Resend. Without a key nothing is sent and the dashboard alone shows alerts.
 * Every try is written to email_log, so whether an alert went out can be checked.
 */
export const emailReady = () => !!process.env.RESEND_API_KEY;
const FROM = () => process.env.EMAIL_FROM || "Boardly <onboarding@resend.dev>";
const API = "https://api.resend.com/emails";

/** One email per person (nobody sees who else got it). Returns how many were sent. */
export async function sendEmail(to: string[], subject: string, text: string, html?: string): Promise<number> {
  let sent = 0;
  for (const addr of [...new Set(to.map((a) => a.trim().toLowerCase()).filter(Boolean))]) {
    let status: "sent" | "failed" | "skipped" = "skipped", error: string | null = emailReady() ? null : "RESEND_API_KEY is not set";
    if (emailReady()) {
      try {
        const res = await fetch(API, {
          method: "POST",
          headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
          body: JSON.stringify({ from: FROM(), to: [addr], subject, text, ...(html ? { html } : {}) }),
          signal: AbortSignal.timeout(15_000),
        });
        if (res.ok) { status = "sent"; sent++; }
        else { status = "failed"; error = `${res.status} ${(await res.text().catch(() => "")).slice(0, 300)}`; }
      } catch (e) {
        status = "failed"; error = String((e as Error)?.message ?? e).slice(0, 300);
      }
    }
    await q("insert into email_log (to_addr, subject, status, error) values ($1, $2, $3, $4)", [addr, subject.slice(0, 300), status, error])
      .catch(() => {});
    if (status === "failed") console.error("[email]", addr, error);
  }
  return sent;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

/** A plain, readable email: a heading, a few lines and a button. */
export function simpleHtml(heading: string, lines: string[], button?: { text: string; url: string }) {
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#1a1a1a">
<h2 style="font-size:20px;margin:0 0 12px">${esc(heading)}</h2>
${lines.map((l) => `<p style="font-size:15px;line-height:1.5;margin:0 0 10px">${esc(l)}</p>`).join("\n")}
${button ? `<p style="margin:20px 0 0"><a href="${esc(button.url)}" style="background:#1a1a1a;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;display:inline-block">${esc(button.text)}</a></p>` : ""}
<p style="font-size:12px;color:#777;margin:24px 0 0">Boardly · You get these because you look after this store. Turn them off in Profile &amp; settings.</p>
</div>`;
}
