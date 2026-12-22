import { event } from "@/constants/event";
import { committees } from "@/constants/committees";
import { isAtaturkLisesi } from "@/lib/school";

/**
 * Gönderim Resend REST API üzerinden yapılır.
 * Gerekli env: RESEND_API_KEY ve MAIL_FROM (Resend'de doğrulanmış domain adresi).
 */
const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
const MAIL_FROM =
  process.env.MAIL_FROM || "ALÇAL'27 Organizasyon Ekibi <onboarding@resend.dev>";
/** Cevapların düşeceği adres. */
const CONTACT_EMAIL = process.env.MAIL_REPLY_TO || "alcalistay26@gmail.com";
/** E-posta istemcileri göreli yolu çözmez; bağlantılar mutlak adres ister. */
const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://alcalistay.com").replace(
  /\/+$/,
  ""
);
const SITE_LINK = `${SITE_URL}/`;
/** Mailde günler tek tek yazılır. */
const DATE_LABEL = "15 - 16 - 17 Ocak 2027";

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

/**
 * Site paleti: derin lacivert zemin, saydam beyaz yüzeyler, çelik mavisi
 * vurgu (globals.css tokenlarıyla aynı tonlar).
 */
const theme = {
  deep: "#0d1726",
  surface: "#16202f",
  border: "#273343",
  ink: "#f6f8fa",
  body: "#c2cedd",
  muted: "#a3b1c4",
  faint: "#7e8da3",
  accent: "#93a9cd",
  white: "#f6f8fa",
} as const;

const FONT_STACK =
  "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";

/** Rolün kısa adı: konu satırı ve başlıkta kullanılır. */
export function roleShortName(applicantType: string): "Delege" | "Chair" | "Admin" {
  if (applicantType === "chair") return "Chair";
  if (applicantType === "admin") return "Admin";
  return "Delege";
}

/**
 * Karar E-postası Şablonu (Kabul veya Red)
 */
/**
 * Komite değişikliği e-postası: delege kabul edildikten sonra komitesi
 * değiştiğinde gönderilir. Karar, ödeme ve mülakat bilgisi içermez.
 */
export function renderCommitteeChangeHtml({
  name,
  applicantType = "delege",
  previousCommittee,
  newCommittee,
  customNote,
}: {
  name: string;
  applicantType?: string;
  previousCommittee?: string;
  newCommittee: string;
  customNote?: string;
}) {
  const safeName = escapeHtml(name || "");
  const roleName =
    applicantType === "chair"
      ? "Chair (Komite Başkanı)"
      : applicantType === "admin"
        ? "Admin (İdari Ekip)"
        : "Delege";
  const newName = escapeHtml(getCommitteeName(newCommittee));
  const previousName = previousCommittee
    ? escapeHtml(getCommitteeName(previousCommittee))
    : "";

  const paragraph = (html: string, last = false) =>
    `<p style="margin:0 0 ${last ? 0 : 16}px;font-size:15.5px;line-height:1.75;color:${theme.body};">${html}</p>`;

  const kicker = (text: string) =>
    `<p style="margin:0 0 8px;text-align:center;font-size:11px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:${theme.accent};">${text}</p>`;

  const hr = `<div style="height:1px;background-color:${theme.border};margin:26px 0;font-size:0;line-height:1px;">&nbsp;</div>`;

  const previousHtml = previousName
    ? `<div style="margin-top:10px;font-size:12px;line-height:1.7;color:${theme.faint};">Önceki komite</div>
        <div style="font-size:14.5px;line-height:1.6;color:${theme.muted};text-decoration:line-through;">${previousName}</div>`
    : "";

  const committeeCard = `<div style="margin:4px 0 20px;padding:20px 22px;background-color:${theme.surface};border:1px solid ${theme.border};border-radius:10px;text-align:center;">
        ${kicker("Yeni komiteniz")}
        <div style="font-size:26px;line-height:1.25;font-weight:600;letter-spacing:-0.01em;color:${theme.ink};">${newName}</div>
        ${previousHtml}
      </div>`;

  const customNoteHtml = customNote
    ? `<div style="margin:22px 0 0;padding:16px 18px;background-color:${theme.surface};border:1px solid ${theme.border};border-radius:10px;font-size:14.5px;line-height:1.7;color:${theme.body};">
        <strong style="color:${theme.ink};font-weight:600;">Not:</strong> ${escapeHtml(
          customNote
        ).replace(/\n/g, "<br>")}
      </div>`
    : "";

  const headingText = "Komite atamanız güncellendi";
  const preheader = `ALÇAL'27 ${roleName} komite atamanız güncellendi: ${newName}.`;

  const bodyContent = `
      ${paragraph(`Sayın ${safeName},`)}
      ${paragraph(
        `ALÇAL'27 (Atatürk Lisesi Çalıştayı 2027) ${roleName} başvurunuz kapsamındaki komite atamanız güncellendi. Bundan sonraki çalışmalarınızı yeni komitenizle sürdüreceksiniz.`
      )}
      ${committeeCard}
      ${paragraph(
        "Yeni komitenizin çalışma kılavuzu ve oturum bilgileri önümüzdeki günlerde sizinle paylaşılacaktır. Önceki komiteniz için planlanan hazırlıkları yeni komitenize göre güncellemenizi rica ederiz."
      )}
      ${customNoteHtml}
      ${hr}
      ${paragraph("Gösterdiğiniz ilgi için teşekkür eder, çalıştayda sizi görmeyi sabırsızlıkla bekleriz.")}
      ${paragraph("Saygılarımızla,<br>ALÇAL'27 Organizasyon Ekibi", true)}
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
<body style="margin:0;padding:0;background-color:${theme.deep};font-family:${FONT_STACK};">
  <div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;color:transparent;font-size:1px;line-height:1px;">${preheader}</div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${theme.deep}" style="background-color:${theme.deep};">
    <tr>
      <td align="center" style="padding:38px 20px 44px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;font-family:${FONT_STACK};">

          <tr>
            <td align="center" style="padding:0 0 26px;text-align:center;">
              <div style="font-size:22px;line-height:1.2;font-weight:700;letter-spacing:-0.01em;color:${theme.ink};">
                ALÇAL<span style="color:${theme.accent};">'27</span>
              </div>
              <div style="margin-top:6px;font-size:11px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:${theme.muted};">
                Atatürk Lisesi Çalıştayı 2027
              </div>
              <div style="margin-top:4px;font-size:11px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:${theme.faint};">
                ${DATE_LABEL}
              </div>
            </td>
          </tr>

          <tr>
            <td bgcolor="${theme.surface}" align="center" style="background-color:${theme.surface};border:1px solid ${theme.border};border-radius:12px;padding:30px 28px;text-align:center;">
              <h1 style="margin:0 0 18px;font-size:25px;line-height:1.3;font-weight:600;letter-spacing:-0.01em;color:${theme.ink};text-align:center;">${headingText}</h1>
              ${bodyContent}
            </td>
          </tr>

          <tr>
            <td align="center" style="padding:22px 8px 0;text-align:center;font-size:12px;line-height:1.9;color:${theme.faint};">
              ALÇAL'27 Organizasyon Ekibi &middot; Eskişehir Atatürk Lisesi<br>
              ${DATE_LABEL}<br>
              <a href="mailto:${CONTACT_EMAIL}" style="color:${theme.muted};text-decoration:none;">${CONTACT_EMAIL}</a>
              &middot;
              <a href="${event.contact.instagramUrl}" style="color:${theme.muted};text-decoration:none;">@${event.contact.instagram}</a>
              &middot;
              <a href="${SITE_LINK}" style="color:${theme.muted};text-decoration:none;">alcalistay.com</a>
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

/**
 * Komite görevlendirmesi: kabul edilmiş bir üyeye komitesinde Chair ya da
 * Co-Chair görevi verildiğinde gönderilir. Görev kartı ve katılım ödemesi
 * bilgisi içerir; karar bilgisi içermez.
 */
export function renderChairAssignmentHtml({
  name,
  committee,
  role = "chair",
  school,
  customNote,
}: {
  name: string;
  committee: string;
  /** Bazı komitelerde iki chair olur; "chair-2" ikinci başkandır. */
  role?: "chair" | "chair-2" | "co-chair";
  /** Atatürk Lisesi öğrencisinde ödeme elden alınır; diğerlerine IBAN yazılır. */
  school?: string;
  customNote?: string;
}) {
  const safeName = escapeHtml(name || "");
  const committeeDisplay = escapeHtml(getCommitteeName(committee));
  const isCoChair = role === "co-chair";
  const isSecondChair = role === "chair-2";
  const roleName = isCoChair
    ? "Co-Chair (Başkan Yardımcısı)"
    : isSecondChair
      ? "Chair (İkinci Başkan)"
      : "Chair (Komite Başkanı)";
  const headingText = isCoChair
    ? "Co-Chair olarak görevlendirildiniz"
    : isSecondChair
      ? "İkinci Chair olarak görevlendirildiniz"
      : "Chair olarak görevlendirildiniz";
  const preheader = `ALÇAL'27 ${committeeDisplay} komitesinde ${roleName} olarak görevlendirildiniz.`;

  const paragraph = (html: string, last = false) =>
    `<p style="margin:0 0 ${last ? 0 : 16}px;font-size:15.5px;line-height:1.75;color:${theme.body};">${html}</p>`;

  const kicker = (text: string) =>
    `<p style="margin:0 0 8px;text-align:center;font-size:11px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:${theme.accent};">${text}</p>`;

  const hr = `<div style="height:1px;background-color:${theme.border};margin:26px 0;font-size:0;line-height:1px;">&nbsp;</div>`;

  const roleCard = `<div style="margin:4px 0 20px;padding:20px 22px;background-color:${theme.surface};border:1px solid ${theme.border};border-radius:10px;text-align:center;">
        ${kicker("Komiteniz ve göreviniz")}
        <div style="font-size:26px;line-height:1.25;font-weight:600;letter-spacing:-0.01em;color:${theme.ink};">${committeeDisplay}</div>
        <div style="margin-top:10px;font-size:12px;line-height:1.7;color:${theme.faint};">Göreviniz</div>
        <div style="font-size:15.5px;font-weight:600;line-height:1.6;color:${theme.accent};">${roleName}</div>
      </div>`;

  const customNoteHtml = customNote
    ? `<div style="margin:22px 0 0;padding:16px 18px;background-color:${theme.surface};border:1px solid ${theme.border};border-radius:10px;font-size:14.5px;line-height:1.7;color:${theme.body};">
        <strong style="color:${theme.ink};font-weight:600;">Not:</strong> ${escapeHtml(
          customNote
        ).replace(/\n/g, "<br>")}
      </div>`
    : "";

  const sendReceiptButton = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 18px;">
      <tr>
        <td align="center" bgcolor="${theme.white}" style="background-color:${theme.white};border-radius:8px;">
          <a href="mailto:${CONTACT_EMAIL}?subject=AL%C3%87AL'27%20-%20%C3%96deme%20Dekontu" style="display:block;padding:15px 20px;font-size:15px;font-weight:600;color:${theme.deep};text-decoration:none;">Dekontu e-posta ile gönder</a>
        </td>
      </tr>
    </table>`;

  /** Atatürk Lisesi öğrencileri ücreti elden teslim eder, IBAN gönderilmez. */
  const ataturkStudent = isAtaturkLisesi(school);

  const paymentHtml = ataturkStudent
    ? `${hr}
      ${kicker("Katılım ödemesi")}
      ${paragraph(
        `Katılım ücreti <strong style="color:${theme.ink};font-weight:600;">2.500 TL</strong>'dir. Ödemenizi <strong style="color:${theme.ink};font-weight:600;">12 / F sınıfından Ceylin İmdat</strong>'a teslim edebilirsiniz.`
      )}`
    : `${hr}
      ${kicker("Katılım ödemesi")}
      ${paragraph(
        `Katılım ücreti <strong style="color:${theme.ink};font-weight:600;">2.500 TL</strong>'dir. Ödemenizi aşağıdaki hesaba gönderebilirsiniz.`
      )}
      <div style="margin:0 0 16px;padding:16px 18px;background-color:${theme.surface};border:1px solid ${theme.border};border-radius:10px;">
        <div style="font-size:12px;line-height:1.7;color:${theme.faint};">Hesap adı</div>
        <div style="font-size:14.5px;font-weight:600;line-height:1.5;color:${theme.ink};">Atatürk Lisesi Okul Aile Birliği Başkanlığı</div>
        <div style="margin-top:12px;font-size:12px;line-height:1.7;color:${theme.faint};">IBAN</div>
        <div style="font-size:15.5px;font-weight:600;letter-spacing:0.04em;color:${theme.ink};">TR51 0001 2001 2580 0016 1000 32</div>
      </div>
      ${paragraph(
        'Havale/EFT açıklamasına "Adınız Soyadınız - T.C. Kimlik Numaranız - Bağış" yazın. Örnek: "Ali Yılmaz, 12345678901, Bağış".'
      )}
      ${sendReceiptButton}`;

  const bodyContent = `
      ${paragraph(`Sayın ${safeName},`)}
      ${paragraph(
        `ALÇAL'27 (Atatürk Lisesi Çalıştayı 2027) kapsamında ${committeeDisplay} komitesinde ${roleName} olarak görevlendirildiniz. Bu görevi sizinle birlikte yürüteceğimizi bildirmekten mutluluk duyarız.`
      )}
      ${roleCard}
      ${paragraph(
        isCoChair
          ? "Göreviniz, komite başkanınızla birlikte komite oturumlarının düzenini planlamak ve delegelerin çalışmalarını yönlendirmektir."
          : isSecondChair
            ? "Göreviniz, komite başkanınızla birlikte komitenizin oturumlarını yönetmek, komite akışını planlamak ve delegelerin çalışmalarını yönlendirmektir."
            : "Göreviniz, komitenizin oturumlarını yönetmek, komite akışını planlamak ve delegelerin çalışmalarını yönlendirmektir."
      )}
      ${paragraph(
        "Çalıştay 15 - 16 - 17 Ocak 2027 tarihlerinde Eskişehir Atatürk Lisesi'nde yapılacaktır. Komite çalışma kılavuzu, oturum programı ve hazırlık notları önümüzdeki günlerde sizinle paylaşılacaktır."
      )}
      ${paymentHtml}
      ${customNoteHtml}
      ${hr}
      ${paragraph("Gösterdiğiniz ilgi için teşekkür eder, çalıştayda sizi görmeyi sabırsızlıkla bekleriz.")}
      ${paragraph("Saygılarımızla,<br>ALÇAL'27 Organizasyon Ekibi", true)}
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
<body style="margin:0;padding:0;background-color:${theme.deep};font-family:${FONT_STACK};">
  <div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;color:transparent;font-size:1px;line-height:1px;">${preheader}</div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${theme.deep}" style="background-color:${theme.deep};">
    <tr>
      <td align="center" style="padding:38px 20px 44px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;font-family:${FONT_STACK};">

          <tr>
            <td align="center" style="padding:0 0 26px;text-align:center;">
              <div style="font-size:22px;line-height:1.2;font-weight:700;letter-spacing:-0.01em;color:${theme.ink};">
                ALÇAL<span style="color:${theme.accent};">'27</span>
              </div>
              <div style="margin-top:6px;font-size:11px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:${theme.muted};">
                Atatürk Lisesi Çalıştayı 2027
              </div>
              <div style="margin-top:4px;font-size:11px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:${theme.faint};">
                ${DATE_LABEL}
              </div>
            </td>
          </tr>

          <tr>
            <td bgcolor="${theme.surface}" align="center" style="background-color:${theme.surface};border:1px solid ${theme.border};border-radius:12px;padding:30px 28px;text-align:center;">
              <h1 style="margin:0 0 18px;font-size:25px;line-height:1.3;font-weight:600;letter-spacing:-0.01em;color:${theme.ink};text-align:center;">${headingText}</h1>
              ${bodyContent}
            </td>
          </tr>

          <tr>
            <td align="center" style="padding:22px 8px 0;text-align:center;font-size:12px;line-height:1.9;color:${theme.faint};">
              ALÇAL'27 Organizasyon Ekibi &middot; Eskişehir Atatürk Lisesi<br>
              ${DATE_LABEL}<br>
              <a href="mailto:${CONTACT_EMAIL}" style="color:${theme.muted};text-decoration:none;">${CONTACT_EMAIL}</a>
              &middot;
              <a href="${event.contact.instagramUrl}" style="color:${theme.muted};text-decoration:none;">@${event.contact.instagram}</a>
              &middot;
              <a href="${SITE_LINK}" style="color:${theme.muted};text-decoration:none;">alcalistay.com</a>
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

/**
 * Ödeme hatırlatması: kabul edilmiş ama ödemesi henüz gelmemiş kişilere gider.
 * Son tarih 21 Aralık 2026, Pazartesi. "5 iş günü" gibi eski süre bilgisi yer almaz.
 */
export function renderPaymentReminderHtml({
  name,
  school,
  customNote,
}: {
  name: string;
  school?: string;
  customNote?: string;
}) {
  const safeName = escapeHtml(name || "");
  const ataturkStudent = isAtaturkLisesi(school);
  const deadline = "21 Aralık 2026, Pazartesi";
  const headingText = "Ödeme hatırlatması";
  const preheader = `ALÇAL'27 katılım ücreti ödemeniz için son tarih: ${deadline}.`;

  const paragraph = (html: string, last = false) =>
    `<p style="margin:0 0 ${last ? 0 : 16}px;font-size:15.5px;line-height:1.75;color:${theme.body};">${html}</p>`;

  const kicker = (text: string) =>
    `<p style="margin:0 0 8px;text-align:center;font-size:11px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:${theme.accent};">${text}</p>`;

  const hr = `<div style="height:1px;background-color:${theme.border};margin:26px 0;font-size:0;line-height:1px;">&nbsp;</div>`;

  const deadlineCard = `<div style="margin:4px 0 20px;padding:20px 22px;background-color:${theme.surface};border:1px solid ${theme.border};border-radius:10px;text-align:center;">
        ${kicker("Son ödeme tarihi")}
        <div style="font-size:24px;line-height:1.25;font-weight:600;letter-spacing:-0.01em;color:${theme.ink};">${deadline}</div>
        <div style="margin-top:8px;font-size:13px;line-height:1.6;color:${theme.muted};">Katılım ücreti: <strong style="color:${theme.ink};font-weight:600;">2.500 TL</strong></div>
      </div>`;

  const sendReceiptButton = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 18px;">
      <tr>
        <td align="center" bgcolor="${theme.white}" style="background-color:${theme.white};border-radius:8px;">
          <a href="mailto:${CONTACT_EMAIL}?subject=AL%C3%87AL'27%20-%20%C3%96deme%20Dekontu" style="display:block;padding:15px 20px;font-size:15px;font-weight:600;color:${theme.deep};text-decoration:none;">Dekontu e-posta ile gönder</a>
        </td>
      </tr>
    </table>`;

  const paymentHtml = ataturkStudent
    ? paragraph(
        `Ödemenizi en geç bu tarihe kadar <strong style="color:${theme.ink};font-weight:600;">12 / F sınıfından Ceylin İmdat</strong>'a teslim edebilirsiniz.`
      )
    : `${paragraph(
        "Ödemenizi en geç bu tarihe kadar kabul e-postanızda yer alan hesaba gönderebilirsiniz. Havale/EFT açıklamasına adınızı, T.C. kimlik numaranızı ve &quot;Bağış&quot; yazmayı unutmayın."
      )}
      ${sendReceiptButton}`;

  const customNoteHtml = customNote
    ? `<div style="margin:22px 0 0;padding:16px 18px;background-color:${theme.surface};border:1px solid ${theme.border};border-radius:10px;font-size:14.5px;line-height:1.7;color:${theme.body};">
        <strong style="color:${theme.ink};font-weight:600;">Not:</strong> ${escapeHtml(
          customNote
        ).replace(/\n/g, "<br>")}
      </div>`
    : "";

  const bodyContent = `
      ${paragraph(`Sayın ${safeName},`)}
      ${paragraph(
        "ALÇAL'27 (Atatürk Lisesi Çalıştayı 2027) başvurunuz kabul edildi. Katılım ücreti ödemeniz henüz tarafımıza ulaşmadı."
      )}
      ${deadlineCard}
      ${paymentHtml}
      ${paragraph("Ödemeniz tarafımıza ulaştığında kayıtlarımız güncellenecektir. Ödemeyi bu e-postadan önce yaptıysanız bu hatırlatmayı dikkate almayabilirsiniz.")}
      ${customNoteHtml}
      ${hr}
      ${paragraph("Gösterdiğiniz ilgi için teşekkür eder, çalıştayda sizi görmeyi sabırsızlıkla bekleriz.")}
      ${paragraph("Saygılarımızla,<br>ALÇAL'27 Organizasyon Ekibi", true)}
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
<body style="margin:0;padding:0;background-color:${theme.deep};font-family:${FONT_STACK};">
  <div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;color:transparent;font-size:1px;line-height:1px;">${preheader}</div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${theme.deep}" style="background-color:${theme.deep};">
    <tr>
      <td align="center" style="padding:38px 20px 44px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;font-family:${FONT_STACK};">

          <tr>
            <td align="center" style="padding:0 0 26px;text-align:center;">
              <div style="font-size:22px;line-height:1.2;font-weight:700;letter-spacing:-0.01em;color:${theme.ink};">
                ALÇAL<span style="color:${theme.accent};">'27</span>
              </div>
              <div style="margin-top:6px;font-size:11px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:${theme.muted};">
                Atatürk Lisesi Çalıştayı 2027
              </div>
              <div style="margin-top:4px;font-size:11px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:${theme.faint};">
                ${DATE_LABEL}
              </div>
            </td>
          </tr>

          <tr>
            <td bgcolor="${theme.surface}" align="center" style="background-color:${theme.surface};border:1px solid ${theme.border};border-radius:12px;padding:30px 28px;text-align:center;">
              <h1 style="margin:0 0 18px;font-size:25px;line-height:1.3;font-weight:600;letter-spacing:-0.01em;color:${theme.ink};text-align:center;">${headingText}</h1>
              ${bodyContent}
            </td>
          </tr>

          <tr>
            <td align="center" style="padding:22px 8px 0;text-align:center;font-size:12px;line-height:1.9;color:${theme.faint};">
              ALÇAL'27 Organizasyon Ekibi &middot; Eskişehir Atatürk Lisesi<br>
              ${DATE_LABEL}<br>
              <a href="mailto:${CONTACT_EMAIL}" style="color:${theme.muted};text-decoration:none;">${CONTACT_EMAIL}</a>
              &middot;
              <a href="${event.contact.instagramUrl}" style="color:${theme.muted};text-decoration:none;">@${event.contact.instagram}</a>
              &middot;
              <a href="${SITE_LINK}" style="color:${theme.muted};text-decoration:none;">alcalistay.com</a>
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

export function renderDecisionHtml({
  name,
  applicantType,
  decision,
  assignedCommittee,
  school,
  customNote,
  stage,
  showPayment = true,
}: {
  name: string;
  applicantType: string;
  decision: "kabul" | "red";
  assignedCommittee?: string;
  school?: string;
  customNote?: string;
  /** Chair başvurusunda "mulakat": kabul yerine mülakat daveti gönderilir. */
  stage?: "mulakat";
  /** false ise kabul mailinde katılım ödemesi bölümü hiç çıkmaz. */
  showPayment?: boolean;
}) {
  const isAccepted = decision === "kabul";

  const roleName =
    applicantType === "chair"
      ? "Chair (Komite Başkanı)"
      : applicantType === "admin"
        ? "Admin (İdari Ekip)"
        : "Delege";

  const safeName = escapeHtml(name || "");
  const shortRole = roleShortName(applicantType);
  /** Admin başvurusunda komite yok; metinlerde komiteden söz edilmez. */
  const isAdminApplicant = applicantType === "admin";
  /**
   * Chair akışı mülakatla ilerler: kabul seçilse de chair'a mülakat daveti gider,
   * kabul ve ödeme bilgisi bu mailde yer almaz.
   */
  const isInterview =
    applicantType === "chair" && (stage === "mulakat" || decision === "kabul");
  /**
   * Komite yalnızca delege mailinde yazılır. Chair ve admin başvurusunda komite
   * panelde seçilip saklanır, ama e-postada yer almaz.
   */
  const showsCommittee = applicantType === "delege";

  const headingText = isInterview
    ? "Mülakat daveti"
    : isAccepted
      ? "Başvurunuz kabul edildi"
      : `${shortRole} başvurunuz reddedildi`;
  const preheader = isInterview
    ? "ALÇAL'27 Chair başvurunuz mülakat aşamasına taşındı. Akademi Başkanımız sizinle iletişime geçecek."
    : isAccepted
      ? `ALÇAL'27 ${roleName} başvurunuz kabul edildi.${
          showsCommittee && assignedCommittee ? " Komite atamanız e-postada." : ""
        }`
      : `ALÇAL'27 ${shortRole} başvurunuz reddedildi.`;

  const committeeDisplay = assignedCommittee
    ? escapeHtml(getCommitteeName(assignedCommittee))
    : "";

  const paragraph = (html: string, last = false) =>
    `<p style="margin:0 0 ${last ? 0 : 16}px;font-size:15.5px;line-height:1.75;color:${theme.body};">${html}</p>`;

  const mailLink = `<a href="mailto:${CONTACT_EMAIL}" style="color:${theme.accent};text-decoration:none;">${CONTACT_EMAIL}</a>`;

  /** Site etiketleri: küçük, büyük harf, geniş aralık. */
  const kicker = (text: string, align = "center") =>
    `<p style="margin:0 0 8px;text-align:${align};font-size:11px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:${theme.accent};">${text}</p>`;

  const hr = `<div style="height:1px;background-color:${theme.border};margin:26px 0;font-size:0;line-height:1px;">&nbsp;</div>`;

  /** Komite ataması: site kartı gibi yüzey + büyük komite adı. Chair ve admin için komite yok. */
  const assignedHtml =
    isAccepted && showsCommittee && committeeDisplay
      ? `<div style="margin:4px 0 20px;padding:20px 22px;background-color:${theme.surface};border:1px solid ${theme.border};border-radius:10px;">
          ${kicker("Atandığınız komite")}
          <div style="font-size:26px;line-height:1.25;font-weight:600;letter-spacing:-0.01em;color:${theme.ink};">${committeeDisplay}</div>
        </div>`
      : "";

  /** Tek düğme: sitedeki birincil buton gibi beyaz zemin, lacivert yazı. */
  const sendReceiptButton = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 18px;">
      <tr>
        <td align="center" bgcolor="${theme.white}" style="background-color:${theme.white};border-radius:8px;">
          <a href="mailto:${CONTACT_EMAIL}?subject=AL%C3%87AL'27%20-%20%C3%96deme%20Dekontu" style="display:block;padding:15px 20px;font-size:15px;font-weight:600;color:${theme.deep};text-decoration:none;">Dekontu e-posta ile gönder</a>
        </td>
      </tr>
    </table>`;

  /**
   * Atatürk Lisesi öğrencileri ücreti 12 / F sınıfından Ceylin İmdat'a teslim eder, IBAN gönderilmez.
   * Diğer okullar için IBAN ve açıklama kuralları gönderilir.
   */
  const ataturkStudent = isAtaturkLisesi(school);

  const paymentHtml = !showPayment
    ? ""
    : ataturkStudent
    ? `${hr}
      ${kicker("Katılım ödemesi")}
      ${paragraph(
        `Katılım ücreti <strong style="color:${theme.ink};font-weight:600;">2.500 TL</strong>'dir. Ödemenizi <strong style="color:${theme.ink};font-weight:600;">5 iş günü</strong> içinde <strong style="color:${theme.ink};font-weight:600;">12 / F sınıfından Ceylin İmdat</strong>'a teslim etmeniz beklenmektedir.`
      )}
      ${paragraph("Ödeme belirtilen süre içinde yapılmazsa başvurunuz iptal edilir.", true)}`
    : `${hr}
      ${kicker("Katılım ödemesi")}
      ${paragraph(
        `Katılım ücreti <strong style="color:${theme.ink};font-weight:600;">2.500 TL</strong>'dir. Ödemenizi <strong style="color:${theme.ink};font-weight:600;">5 iş günü</strong> içinde aşağıdaki hesaba göndermeniz beklenmektedir.`
      )}
      <div style="margin:0 0 16px;padding:16px 18px;background-color:${theme.surface};border:1px solid ${theme.border};border-radius:10px;">
        <div style="font-size:12px;line-height:1.7;color:${theme.faint};">Hesap adı</div>
        <div style="font-size:14.5px;font-weight:600;line-height:1.5;color:${theme.ink};">Atatürk Lisesi Okul Aile Birliği Başkanlığı</div>
        <div style="margin-top:12px;font-size:12px;line-height:1.7;color:${theme.faint};">IBAN</div>
        <div style="font-size:15.5px;font-weight:600;letter-spacing:0.04em;color:${theme.ink};">TR51 0001 2001 2580 0016 1000 32</div>
      </div>
      ${paragraph(
        'Havale/EFT açıklamasına "Adınız Soyadınız - T.C. Kimlik Numaranız - Bağış" yazın. Örnek: "Ali Yılmaz, 12345678901, Bağış". Bilgiler eksik veya yanlış olursa ödemenin kime ait olduğu bulunamaz ve başvurunuz geçersiz sayılabilir.'
      )}
      ${sendReceiptButton}
      ${paragraph("Ödeme belirtilen süre içinde yapılmazsa başvurunuz iptal edilir.", true)}`;

  const customNoteHtml = customNote
    ? `<div style="margin:22px 0 0;padding:16px 18px;background-color:${theme.surface};border:1px solid ${theme.border};border-radius:10px;font-size:14.5px;line-height:1.7;color:${theme.body};">
        <strong style="color:${theme.ink};font-weight:600;">Not:</strong> ${escapeHtml(
          customNote
        ).replace(/\n/g, "<br>")}
      </div>`
    : "";

  const signature = `${paragraph("Saygılarımızla,<br>ALÇAL'27 Organizasyon Ekibi", true)}`;

  /** Mülakat davetinde süreç iki satırlık kart olarak gösterilir. */
  const interviewCard = `<div style="margin:4px 0 20px;padding:18px 20px;background-color:${theme.surface};border:1px solid ${theme.border};border-radius:10px;text-align:left;">
        <div style="font-size:12px;line-height:1.7;color:${theme.faint};">Görüşme</div>
        <div style="font-size:14.5px;font-weight:600;line-height:1.5;color:${theme.ink};">Akademi Başkanımız sizinle iletişime geçecek</div>
        <div style="margin-top:12px;font-size:12px;line-height:1.7;color:${theme.faint};">Sonuç</div>
        <div style="font-size:14.5px;font-weight:600;line-height:1.5;color:${theme.ink};">Mülakat sonrası komite atamanız paylaşılacak</div>
      </div>`;

  const bodyContent = isInterview
    ? `
      ${paragraph(`Sayın ${safeName},`)}
      ${paragraph(
        `ALÇAL'27 (Atatürk Lisesi Çalıştayı 2027) için yaptığınız ${escapeHtml(
          roleName
        )} başvurusu Akademi ve Organizasyon Kurulumuz tarafından değerlendirildi. Başvurunuzu mülakat aşamasına taşımaktan memnuniyet duyarız.`
      )}
      ${interviewCard}
      ${paragraph(
        "Akademi Başkanımız sizinle en kısa sürede iletişime geçecektir. Görüşme öncesinde e-postanızı ve iletişim bilgilerinizi düzenli olarak kontrol etmenizi rica ederiz."
      )}
      ${paragraph(
        "Mülakatı geçmeniz durumunda komite atamanız ve katılım ödemesi bilgileri ayrıca iletilecektir."
      )}
      ${customNoteHtml}
      ${hr}
      ${paragraph("Gösterdiğiniz ilgi için teşekkür eder, görüşmede sizi tanımayı sabırsızlıkla bekleriz.")}
      ${signature}
    `
    : isAccepted
    ? `
      ${paragraph(`Sayın ${safeName},`)}
      ${paragraph(
        isAdminApplicant
          ? "ALÇAL'27 (Atatürk Lisesi Çalıştayı 2027) İdari Ekip başvurunuz kabul edildi. Sizi aramızda görmekten mutluluk duyarız."
          : `ALÇAL'27 (Atatürk Lisesi Çalıştayı 2027) için yaptığınız ${escapeHtml(
              roleName
            )} başvurusunun kabul edildiğini bildirmekten mutluluk duyarız. Gösterdiğiniz ilgi için teşekkür eder, sizi aramızda görmekten memnuniyet duyarız.`
      )}
      ${assignedHtml}
      ${paymentHtml}
      ${customNoteHtml}
      ${hr}
      ${paragraph(
        isAdminApplicant
          ? "Çalıştay programı, görev alanınız ve diğer ayrıntılar önümüzdeki günlerde sizinle paylaşılacaktır. Güncellemelerden haberdar olmak için e-postanızı düzenli olarak kontrol ediniz."
          : showsCommittee
            ? "Çalıştay programı, komite bilgileri ve diğer ayrıntılar önümüzdeki günlerde sizinle paylaşılacaktır. Güncellemelerden haberdar olmak için e-postanızı düzenli olarak kontrol ediniz."
            : "Çalıştay programı ve diğer ayrıntılar önümüzdeki günlerde sizinle paylaşılacaktır. Güncellemelerden haberdar olmak için e-postanızı düzenli olarak kontrol ediniz."
      )}
      ${paragraph("Bir kez daha tebrik eder, çalıştayda sizi görmeyi sabırsızlıkla bekleriz.")}
      ${signature}
    `
    : `
      ${paragraph(`Sayın ${safeName},`)}
      ${paragraph(
        `ALÇAL'27 (Atatürk Lisesi Çalıştayı 2027) için yaptığınız ${escapeHtml(
          roleName
        )} başvurusu Akademi ve Organizasyon Kurulumuz tarafından değerlendirildi.`
      )}
      ${paragraph(
        "Bu yılki kontenjanlarımız ve komite kapasitelerimiz sınırlı olduğu için başvurunuzu bu dönem olumlu olarak sonuçlandıramadığımızı bildirmek isteriz."
      )}
      ${
        applicantType === "chair"
          ? paragraph(
              `Chair başvurunuz olumlu sonuçlanmadı; ancak delege olarak aramızda yer almak isterseniz ${mailLink} adresinden bize ulaşabilirsiniz.`
            )
          : ""
      }
      ${customNoteHtml}
      ${hr}
      ${paragraph(
        "Akademik ve kişisel yolculuğunuzda başarılar diler, gelecekteki çalışmalarımızda sizi tekrar aramızda görmekten mutluluk duyarız."
      )}
      ${signature}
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
<body style="margin:0;padding:0;background-color:${theme.deep};font-family:${FONT_STACK};">
  <div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;color:transparent;font-size:1px;line-height:1px;">${preheader}</div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${theme.deep}" style="background-color:${theme.deep};">
    <tr>
      <td align="center" style="padding:38px 20px 44px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;font-family:${FONT_STACK};">

          <!-- Ortalanmış üst blok -->
          <tr>
            <td align="center" style="padding:0 0 26px;text-align:center;">
              <div style="font-size:22px;line-height:1.2;font-weight:700;letter-spacing:-0.01em;color:${theme.ink};">
                ALÇAL<span style="color:${theme.accent};">'27</span>
              </div>
              <div style="margin-top:6px;font-size:11px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:${theme.muted};">
                Atatürk Lisesi Çalıştayı 2027
              </div>
              <div style="margin-top:4px;font-size:11px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:${theme.faint};">
                ${DATE_LABEL}
              </div>
            </td>
          </tr>

          <!-- Başlık ve gövde -->
          <tr>
            <td bgcolor="${theme.surface}" align="center" style="background-color:${theme.surface};border:1px solid ${theme.border};border-radius:12px;padding:30px 28px;text-align:center;">
              <h1 style="margin:0 0 18px;font-size:25px;line-height:1.3;font-weight:600;letter-spacing:-0.01em;color:${theme.ink};text-align:center;">${headingText}</h1>
              ${bodyContent}
            </td>
          </tr>

          <!-- Ortalanmış alt bilgi -->
          <tr>
            <td align="center" style="padding:22px 8px 0;text-align:center;font-size:12px;line-height:1.9;color:${theme.faint};">
              ALÇAL'27 Organizasyon Ekibi &middot; Eskişehir Atatürk Lisesi<br>
              ${DATE_LABEL}<br>
              <a href="mailto:${CONTACT_EMAIL}" style="color:${theme.muted};text-decoration:none;">${CONTACT_EMAIL}</a>
              &middot;
              <a href="${event.contact.instagramUrl}" style="color:${theme.muted};text-decoration:none;">@${event.contact.instagram}</a>
              &middot;
              <a href="${SITE_LINK}" style="color:${theme.muted};text-decoration:none;">alcalistay.com</a>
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
