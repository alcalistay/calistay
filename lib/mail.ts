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
/** E-posta istemcileri göreli yolu çözmez; logo ve bağlantılar mutlak adres ister. */
const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://alcalistay.com").replace(
  /\/+$/,
  ""
);
const LOGO_URL = `${SITE_URL}/logo-mail.png`;
const SITE_LINK = `${SITE_URL}/`;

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

/** Başvuru sahibinden gelen metin şablona gömülür; kaçış zorunlu. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Sitenin lacivert zemin + kısık altın vurgu paleti. */
const theme = {
  background: "#0a1019",
  card: "#101827",
  inset: "#0c1421",
  border: "#202b3e",
  heading: "#f1f4fa",
  text: "#c3ccdb",
  muted: "#8a97ac",
  faint: "#6d7a90",
  gold: "#d3b273",
  neutral: "#93a1b8",
} as const;

const FONT_STACK =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";

/**
 * Karar E-postası Şablonu (Kabul veya Red)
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

  const safeName = escapeHtml(name || "");
  const accent = isAccepted ? theme.gold : theme.neutral;

  const badgeText = isAccepted ? "Başvuru kabul edildi" : "Değerlendirme sonucu";
  const headingText = isAccepted
    ? "Başvurunuz kabul edildi"
    : "Başvurunuz sonuçlandı";
  const preheader = isAccepted
    ? `ALÇAL'27 ${roleName} başvurunuz kabul edildi.${
        assignedCommittee ? " Komite atamanız e-postada." : ""
      }`
    : "ALÇAL'27 başvuru değerlendirme sonucu.";

  const committeeDisplay = assignedCommittee
    ? escapeHtml(getCommitteeName(assignedCommittee))
    : "";

  const assignedHtml =
    isAccepted && committeeDisplay
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;background-color:${theme.inset};border:1px solid ${theme.border};border-radius:6px;">
          <tr>
            <td style="padding:13px 16px;font-size:10.5px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:${theme.muted};">Atandığınız komite</td>
            <td align="right" style="padding:13px 16px;font-size:14.5px;font-weight:600;color:${theme.heading};">${committeeDisplay}</td>
          </tr>
        </table>`
      : "";

  const customNoteHtml = customNote
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;">
        <tr>
          <td style="padding:2px 0 2px 14px;border-left:2px solid ${accent};">
            <div style="font-size:10.5px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:${theme.muted};">Organizasyon notu</div>
            <div style="margin-top:7px;font-size:13.5px;line-height:1.75;color:${theme.text};">${escapeHtml(
              customNote
            ).replace(/\n/g, "<br/>")}</div>
          </td>
        </tr>
      </table>`
    : "";

  const paragraph = (html: string, last = false) =>
    `<p style="margin:0 0 ${last ? 0 : 16}px;font-size:14px;line-height:1.8;color:${theme.text};">${html}</p>`;

  const bodyContent = isAccepted
    ? `
      ${paragraph(`Sayın <strong style="color:${theme.heading};font-weight:600;">${safeName}</strong>,`)}
      ${paragraph(
        `<strong style="color:${theme.heading};font-weight:600;">ALÇAL'27 (Atatürk Lisesi Çalıştayı 2027)</strong> için yaptığınız <strong style="color:${theme.heading};font-weight:600;">${escapeHtml(
          roleName
        )}</strong> başvurusu Akademi ve Organizasyon Kurulumuz tarafından değerlendirildi ve kabul edildi.`
      )}
      ${assignedHtml}
      ${paragraph(
        "Etkinlik süreci, oturum saatleri, çalışma kılavuzları (study guide) ve katılımcı bilgilendirme rehberimiz ilerleyen günlerde e-posta ve resmî duyuru kanallarımız üzerinden paylaşılacak."
      )}
      ${customNoteHtml}
      ${paragraph(
        "Sizi aramızda görmekten mutluluk duyuyoruz. Verimli ve ilham dolu bir çalıştay geçirmek dileğiyle.",
        true
      )}
    `
    : `
      ${paragraph(`Sayın <strong style="color:${theme.heading};font-weight:600;">${safeName}</strong>,`)}
      ${paragraph(
        `<strong style="color:${theme.heading};font-weight:600;">ALÇAL'27 (Atatürk Lisesi Çalıştayı 2027)</strong> için gösterdiğiniz ilgi ve kıymetli başvurunuz için teşekkür ederiz.`
      )}
      ${paragraph(
        "Bu yılki kontenjanlarımız ve komite kapasitelerimiz sınırlı olduğu için başvurunuzu bu dönem olumlu olarak sonuçlandıramadığımızı bildirmek isteriz."
      )}
      ${customNoteHtml}
      ${paragraph(
        "Akademik ve kişisel yolculuğunuzda başarılar diler, gelecekteki çalışmalarımızda sizi tekrar aramızda görmekten mutluluk duyarız.",
        true
      )}
    `;

  return `
<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <title>${headingText}</title>
</head>
<body style="margin:0;padding:0;background-color:${theme.background};font-family:${FONT_STACK};">
  <div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;color:transparent;font-size:1px;line-height:1px;">${preheader}</div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${theme.background}" style="background-color:${theme.background};">
    <tr>
      <td align="center" style="padding:40px 16px 48px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;font-family:${FONT_STACK};">

          <!-- Marka -->
          <tr>
            <td bgcolor="${theme.background}" style="padding:0 2px 20px;background-color:${theme.background};">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td valign="middle" style="padding:0 12px 0 0;">
                    <img src="${LOGO_URL}" width="40" height="40" alt="Atatürk Lisesi Çalıştayı logosu" style="display:block;width:40px;height:40px;border:0;outline:none;text-decoration:none;">
                  </td>
                  <td valign="middle">
                    <div style="font-size:12.5px;font-weight:600;letter-spacing:0.18em;text-transform:uppercase;color:#e8ecf4;line-height:1.2;">ALÇAL'27</div>
                    <div style="margin-top:4px;font-size:11px;color:${theme.muted};line-height:1.4;">Atatürk Lisesi Çalıştayı 2027</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Karar kartı -->
          <tr>
            <td bgcolor="${theme.card}" style="background-color:${theme.card};border:1px solid ${theme.border};border-top:2px solid ${accent};border-radius:8px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="padding:28px 30px 0;">
                    <div style="font-size:10.5px;font-weight:700;letter-spacing:0.24em;text-transform:uppercase;color:${accent};line-height:1.5;">${badgeText}</div>
                  </td>
                </tr>
                <tr>
                  <td style="padding:9px 30px 0;">
                    <h1 style="margin:0;font-size:21px;line-height:1.4;font-weight:600;color:${theme.heading};letter-spacing:-0.01em;">${headingText}</h1>
                  </td>
                </tr>
                <tr>
                  <td style="padding:18px 30px 0;">
                    <div style="height:1px;background-color:${theme.border};font-size:0;line-height:1px;">&nbsp;</div>
                  </td>
                </tr>
                <tr>
                  <td style="padding:20px 30px 30px;">${bodyContent}</td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Alt bilgi -->
          <tr>
            <td style="padding:22px 4px 0;">
              <div style="font-size:11.5px;line-height:1.85;color:${theme.faint};">
                <strong style="display:block;font-size:12px;font-weight:600;color:#a9b4c6;margin-bottom:2px;">ALÇAL'27 Organizasyon Ekibi</strong>
                Eskişehir Atatürk Lisesi &middot; ${escapeHtml(event.dateLabelLong)}<br>
                <a href="mailto:${CONTACT_EMAIL}" style="color:${theme.gold};text-decoration:none;">${CONTACT_EMAIL}</a>
                <span style="color:#3a4356;">&nbsp;&middot;&nbsp;</span>
                <a href="${event.contact.instagramUrl}" style="color:${theme.gold};text-decoration:none;">@${event.contact.instagram}</a>
                <span style="color:#3a4356;">&nbsp;&middot;&nbsp;</span>
                <a href="${SITE_LINK}" style="color:${theme.gold};text-decoration:none;">alcalistay.com</a>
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
