import { NextResponse } from "next/server";
import {
  renderChairAssignmentHtml,
  renderCommitteeChangeHtml,
  renderDecisionHtml,
  renderPaymentReminderHtml,
  roleShortName,
  sendEmail,
} from "@/lib/mail";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      name,
      email,
      applicantType = "delege",
      decision,
      assignedCommittee,
      school,
      customNote,
      showPayment,
      stage,
      previousCommittee,
      role,
    } = body;

    /** Komite değişikliği: karar maili değil, yalnızca yeni komite bildirilir. */
    const isCommitteeChange = decision === "komite";
    /** Ödeme hatırlatması: kabul maili değil, yalnızca son ödeme tarihini bildirir. */
    const isReminder = decision === "hatirlatma";
    /** Chair / Co-Chair görevlendirmesi: komite ve görev bildirilir. */
    const isAssignment = decision === "gorev";
    const assignmentRole =
      role === "co-chair" ? "co-chair" : role === "chair-2" ? "chair-2" : "chair";

    if (!name || !email || !decision) {
      return NextResponse.json(
        { success: false, error: "İsim, e-posta ve karar (kabul/red) bilgisi zorunludur." },
        { status: 400 }
      );
    }

    if (
      !isCommitteeChange &&
      !isReminder &&
      !isAssignment &&
      decision !== "kabul" &&
      decision !== "red"
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Karar yalnızca 'kabul', 'red', 'komite', 'hatirlatma' veya 'gorev' olabilir.",
        },
        { status: 400 }
      );
    }

    if (isCommitteeChange && !assignedCommittee) {
      return NextResponse.json(
        { success: false, error: "Komite değişikliği için yeni komite seçilmelidir." },
        { status: 400 }
      );
    }

    if (isAssignment && !assignedCommittee) {
      return NextResponse.json(
        { success: false, error: "Görevlendirme için komite seçilmelidir." },
        { status: 400 }
      );
    }

    const html = isAssignment
      ? renderChairAssignmentHtml({
          name,
          committee: String(assignedCommittee),
          role: assignmentRole,
          school,
          customNote,
        })
      : isReminder
      ? renderPaymentReminderHtml({ name, school, customNote })
      : isCommitteeChange
      ? renderCommitteeChangeHtml({
          name,
          applicantType,
          previousCommittee,
          newCommittee: String(assignedCommittee),
          customNote,
        })
      : renderDecisionHtml({
      name,
      applicantType,
      decision,
      assignedCommittee,
      school,
      customNote,
          showPayment: showPayment !== false,
          stage: stage === "mulakat" ? "mulakat" : undefined,
        });

    const isAccepted = decision === "kabul";
    /** Chair kabulünde mülakat daveti gider; konu satırı da ona göre yazılır. */
    const subject = isAssignment
      ? `ALÇAL'27 ${assignmentRole === "co-chair" ? "Co-Chair" : assignmentRole === "chair-2" ? "2. Chair" : "Chair"} Görevi — ${name}`
      : isReminder
      ? `ALÇAL'27 Ödeme Hatırlatması — ${name}`
      : isCommitteeChange
      ? `ALÇAL'27 Komite Değişikliği — ${name}`
      : isAccepted && applicantType === "chair"
        ? `ALÇAL'27 Chair Mülakat Daveti — ${name}`
        : isAccepted
          ? `Tebrikler! ALÇAL'27 Başvurunuz Kabul Edildi — ${name}`
          : `ALÇAL'27 ${roleShortName(applicantType)} Başvurunuz Reddedildi — ${name}`;

    const result = await sendEmail({
      to: email,
      subject,
      html,
    });

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error || "E-posta gönderilemedi." },
        { status: 500 }
      );
    }

    console.log(
      `[Mail] ${isAssignment ? "Görevlendirme" : isCommitteeChange ? "Komite değişikliği" : "Karar"} maili (${String(
        decision
      ).toUpperCase()}) başarıyla gönderildi: ${email}`
    );

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    const error = err as Error;
    console.error("[Mail] Karar maili gönderme hatası:", error?.message || error);
    return NextResponse.json(
      {
        success: false,
        error:
          error?.message ||
          "E-posta gönderilirken bir hata oluştu. Lütfen bağlantınızı kontrol edin.",
      },
      { status: 500 }
    );
  }
}
