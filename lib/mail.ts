import { event } from "@/constants/event";
import { committees } from "@/constants/committees";

/**
 * Gönderim Resend REST API üzerinden yapılır.
 * Gerekli env: RESEND_API_KEY ve MAIL_FROM (Resend'de doğrulanmış domain adresi).
 */
const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
const MAIL_FROM =
  process.env.MAIL_FROM || "ALÇAL'27 Organizasyon Ekibi <onboarding@resend.dev>";
/** Cevapların düşeceği adres. */
const CONTACT_EMAIL = process.env.MAIL_REPLY_TO || "alcalistay26@gmail.com";

export type SendEmailResult = {
  success: boolean;
  error?: string;
  id?: string;
};

/**
 * E-posta gönderimi (Resend). Hata sessizce yutulmaz; gerçek mesaj döndürülür.
 */
export async function sendEmail({
  to,
  subject,
  html,
  text,
  replyTo,
}: {
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
}): Promise<SendEmailResult> {
  if (!RESEND_API_KEY) {
    return {
      success: false,
      error: "E-posta altyapısı yapılandırılmamış. RESEND_API_KEY tanımlayın.",
    };
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: MAIL_FROM,
        to: [to],
        reply_to: replyTo || CONTACT_EMAIL,
        subject,
        html,
        text: text || subject,
      }),
    });

    const data = (await response.json().catch(() => null)) as
      | { id?: string; message?: string; name?: string }
      | null;

    if (!response.ok) {
      const detail = data?.message || data?.name || `HTTP ${response.status}`;
      console.error(`[Mail - Resend Hatası] ${to}: ${detail}`);
      return { success: false, error: detail };
    }

    console.log(`[Mail - Resend] E-posta iletildi: ${to} (id: ${data?.id ?? "-"})`);
    return { success: true, id: data?.id };
  } catch (err: unknown) {
    const error = err as Error;
    console.error(`[Mail - Resend Hatası] ${to}: ${error.message}`);
    return { success: false, error: error.message };
  }
}

function getCommitteeName(id: string): string {
  if (!id || id === "Admin" || id === "—") return "—";
  const found = committees.find((c) => c.id === id);
  if (found) return found.name;
  return id;
}

/**
 * 2. Karar E-postası Şablonu (Kabul veya Red)
 */
export function renderDecisionHtml({
  name,
  applicantType,
  decision,
  assignedCommittee,
  customNote,
}: {
  name: string;
  applicantType: string;
  decision: "kabul" | "red";
  assignedCommittee?: string;
  customNote?: string;
}) {
  const isAccepted = decision === "kabul";

  const roleName =
    applicantType === "chair"
      ? "Chair (Komite Başkanı)"
      : applicantType === "admin"
        ? "Admin (İdari Ekip)"
        : "Delege";

  const accentColor = isAccepted ? "#10b981" : "#f43f5e";
  const badgeText = isAccepted ? "BAŞVURUNUZ KABUL EDİLDİ" : "BAŞVURU SONUCU";

  const headingText = isAccepted
    ? "Tebrikler, ALÇAL'27'ye Kabul Edildiniz!"
    : "ALÇAL'27 Başvuru Değerlendirme Sonucu";

  const committeeDisplay = assignedCommittee
    ? getCommitteeName(assignedCommittee)
    : "";

  const assignedHtml =
    isAccepted && committeeDisplay
      ? `<div style="background-color: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.3); border-radius: 12px; padding: 16px 20px; margin-bottom: 24px; text-align: center;">
          <span style="font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 1.5px; color: #10b981;">Atandığınız Komite</span>
          <div style="font-size: 18px; font-weight: 800; color: #ffffff; margin-top: 4px;">${committeeDisplay}</div>
        </div>`
      : "";

  const customNoteHtml = customNote
    ? `<div style="background-color: #1e293b; border-left: 3px solid ${accentColor}; border-radius: 0 8px 8px 0; padding: 14px 18px; margin-bottom: 24px;">
        <span style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #94a3b8; display: block; margin-bottom: 4px;">Organizasyon Notu:</span>
        <p style="margin: 0; font-size: 13.5px; color: #f1f5f9; line-height: 1.6;">${customNote.replace(/\n/g, "<br/>")}</p>
      </div>`
    : "";

  const bodyContent = isAccepted
    ? `
      <p style="margin: 0 0 16px; font-size: 15px; color: #f1f5f9;">
        Sayın <strong>${name}</strong>,
      </p>
      <p style="margin: 0 0 20px; font-size: 14px; color: #cbd5e1; line-height: 1.7;">
        <strong>ALÇAL'27 (Atatürk Lisesi Çalıştayı 2027)</strong> için yapmış olduğunuz <strong>${roleName}</strong> başvurunuz Akademi ve Organizasyon Kurulumuz tarafından titizlikle değerlendirilmiş ve <strong>memnuniyetle kabul edilmiştir.</strong>
      </p>

      ${assignedHtml}

      <p style="margin: 0 0 20px; font-size: 13.5px; color: #cbd5e1; line-height: 1.7;">
        Etkinlik süreci, oturum saatleri, çalışma kılavuzları (study guide) ve katılımcı bilgilendirme rehberimiz ilerleyen günlerde e-posta ve resmî duyuru kanallarımız üzerinden sizinle paylaşılacaktır.
      </p>

      ${customNoteHtml}

      <p style="margin: 0; font-size: 13.5px; color: #94a3b8; line-height: 1.6;">
        Sizi aramızda görmekten büyük mutluluk duyuyoruz. Verimli, ilham dolu ve dinamik bir çalıştay geçirmek dileğiyle!
      </p>
    `
    : `
      <p style="margin: 0 0 16px; font-size: 15px; color: #f1f5f9;">
        Sayın <strong>${name}</strong>,
      </p>
      <p style="margin: 0 0 20px; font-size: 14px; color: #cbd5e1; line-height: 1.7;">
        <strong>ALÇAL'27 (Atatürk Lisesi Çalıştayı 2027)</strong> için göstermiş olduğunuz yoğun ilgi ve kıymetli başvurunuz için teşekkür ederiz.
      </p>
      <p style="margin: 0 0 20px; font-size: 13.5px; color: #cbd5e1; line-height: 1.7;">
        Bu yılki kontenjanlarımızın ve komite kapasitelerimizin sınırlı olması sebebiyle, başvurunuzu bu dönem için ne yazık ki olumlu olarak sonuçlandıramadığımızı üzülerek bildirmek isteriz.
      </p>

      ${customNoteHtml}

      <p style="margin: 0; font-size: 13.5px; color: #94a3b8; line-height: 1.6;">
        Akademik ve kişisel yolculuğunuzda üstün başarılar diler, gelecekteki çalışmalarımızda ve etkinliklerimizde sizi tekrar aramızda görmekten mutluluk duyarız.
      </p>
    `;

  return `
<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${headingText}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #080d1a; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #f1f5f9; line-height: 1.6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #080d1a; padding: 30px 15px;">
    <tr>
      <td align="center">
        <!-- Ana Kart -->
        <table role="presentation" width="100%" style="max-width: 580px; background-color: #0f172a; border: 1px solid #1e293b; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.5);">
          
          <!-- Üst Vurgu Çizgisi -->
          <tr>
            <td height="4" style="background: ${accentColor};"></td>
          </tr>

          <!-- Başlık Alanı -->
          <tr>
            <td style="padding: 36px 32px 24px; text-align: center; border-bottom: 1px solid #1e293b;">
              <span style="display: inline-block; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 2px; color: ${accentColor}; margin-bottom: 8px;">
                ${badgeText}
              </span>
              <h1 style="margin: 0; font-size: 22px; font-weight: 800; color: #ffffff; letter-spacing: -0.5px;">
                ${headingText}
              </h1>
            </td>
          </tr>

          <!-- İçerik -->
          <tr>
            <td style="padding: 32px 32px 28px;">
              ${bodyContent}
            </td>
          </tr>

          <!-- Alt Bilgi / Footer -->
          <tr>
            <td style="padding: 24px 32px; background-color: #0b1120; border-top: 1px solid #1e293b; text-align: center;">
              <p style="margin: 0 0 6px; font-size: 13px; font-weight: 600; color: #ffffff;">
                ALÇAL'27 Organizasyon Ekibi
              </p>
              <p style="margin: 0 0 12px; font-size: 12px; color: #64748b;">
                Sorularınız için: <a href="mailto:${CONTACT_EMAIL}" style="color: #f59e0b; text-decoration: none;">${CONTACT_EMAIL}</a>
              </p>
              <div style="font-size: 11px; color: #475569;">
                Instagram: <a href="${event.contact.instagramUrl}" style="color: #94a3b8; text-decoration: underline;">@alcalistay</a>
              </div>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();
}
