import { renderDecisionHtml } from "@/lib/mail";

/**
 * Mail şablonunu göndermeden önizler. Mail kotası harcanmaz.
 * Sadece geliştirme ortamında açıktır.
 *
 * Örnek: /api/mail/preview?decision=kabul&school=Atatürk%20Lisesi
 */
export async function GET(req: Request) {
  if (process.env.NODE_ENV === "production") {
    return new Response("Not found", { status: 404 });
  }

  const params = new URL(req.url).searchParams;
  const decision = params.get("decision") === "red" ? "red" : "kabul";

  const html = renderDecisionHtml({
    name: params.get("name") || "Ceylin İmdat",
    applicantType: params.get("type") || "delege",
    decision,
    assignedCommittee: params.get("committee") || undefined,
    school: params.get("school") || "Atatürk Lisesi",
    customNote: params.get("note") || undefined,
    stage: params.get("stage") === "mulakat" ? "mulakat" : undefined,
    showPayment: params.get("payment") !== "0",
  });

  return new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}
