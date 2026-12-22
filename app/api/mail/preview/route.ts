import {
  renderChairAssignmentHtml,
  renderCommitteeChangeHtml,
  renderDecisionHtml,
  renderPaymentReminderHtml,
} from "@/lib/mail";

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

  // Ödeme hatırlatması şablonu: ?kind=hatirlatma&school=Atatürk%20Lisesi
  if (params.get("kind") === "hatirlatma") {
    const html = renderPaymentReminderHtml({
      name: params.get("name") || "Ceylin İmdat",
      school: params.get("school") || "Atatürk Lisesi",
      customNote: params.get("note") || undefined,
    });

    return new Response(html, {
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  // Chair / Co-Chair görevlendirme şablonu: ?kind=gorev&committee=hukuk&role=co-chair
  if (params.get("kind") === "gorev") {
    const html = renderChairAssignmentHtml({
      name: params.get("name") || "Ceylin İmdat",
      committee: params.get("committee") || "hukuk",
      role:
        params.get("role") === "co-chair"
          ? "co-chair"
          : params.get("role") === "chair-2"
            ? "chair-2"
            : "chair",
      school: params.get("school") || "Atatürk Lisesi",
      customNote: params.get("note") || undefined,
    });

    return new Response(html, {
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  // Komite değişikliği şablonu: ?kind=komite&committee=hukuk&from=nato
  if (params.get("kind") === "komite") {
    const html = renderCommitteeChangeHtml({
      name: params.get("name") || "Ceylin İmdat",
      applicantType: params.get("type") || "delege",
      previousCommittee: params.get("from") || "nato",
      newCommittee: params.get("committee") || "hukuk",
      customNote: params.get("note") || undefined,
    });

    return new Response(html, {
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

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
