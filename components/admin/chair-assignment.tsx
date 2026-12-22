"use client";

import { useEffect, useMemo, useState } from "react";
import {
  collection,
  deleteField,
  doc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import { Check, Crown, Loader2, Mail, Send, UserRound, Users } from "lucide-react";
import { toast } from "sonner";
import { firebaseEnabled, getDb, paths } from "@/lib/firebase";
import { toDate, type ApplicationStatus } from "@/lib/submissions";
import { committees } from "@/constants/committees";
import { resolveSchoolName } from "@/lib/school";
import { cn } from "@/lib/utils";

/** Bazı komitelerde iki chair olur; ikinci chair isteğe bağlıdır. */
type Role = "chair" | "chair-2" | "co-chair";

type Member = {
  id: string;
  name: string;
  email: string;
  applicantType: "delege" | "chair" | "admin";
  status: ApplicationStatus;
  assignedCommittee: string;
  school: string;
  /** Komitedeki görevi; yoksa kişi yalnızca delege. */
  committeeRole: Role | "";
  /** Görevin verildiği komite kimliği. */
  committeeRoleCommittee: string;
  chairMailSentAt: Date | null;
  createdAt: Date | null;
};

const ROLE_LABEL: Record<Role, string> = {
  chair: "Chair",
  "chair-2": "2. Chair",
  "co-chair": "Co-Chair",
};

const ROLE_DETAIL: Record<Role, string> = {
  chair: "Komite başkanı",
  "chair-2": "İkinci başkan (isteğe bağlı)",
  "co-chair": "Başkan yardımcısı (isteğe bağlı)",
};

/** Kartlarda gösterim sırası. */
const ROLES: Role[] = ["chair", "chair-2", "co-chair"];

const dateFormat = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "short",
  timeStyle: "short",
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function ChairAssignment() {
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(firebaseEnabled);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [mailingId, setMailingId] = useState<string | null>(null);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkDone, setBulkDone] = useState(0);
  const [bulkTotal, setBulkTotal] = useState(0);

  useEffect(() => {
    const db = getDb();
    if (!db) return;
    setLoading(true);
    return onSnapshot(
      collection(db, paths.applications),
      (snapshot) => {
        const loaded: Member[] = snapshot.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const rawType = String(data.applicantType ?? "delege").toLowerCase();
          const rawRole = String(data.committeeRole ?? "");
          return {
            id: d.id,
            name: String(data.name ?? "").trim() || "İsimsiz",
            email: String(data.email ?? "").trim(),
            applicantType:
              rawType === "chair" ? "chair" : rawType === "admin" ? "admin" : "delege",
            status: (data.status as ApplicationStatus) ?? "yeni",
            assignedCommittee: String(data.assignedCommittee ?? ""),
            school: resolveSchoolName(
              String(data.school ?? ""),
              String(data.schoolOther ?? ""),
            ),
            committeeRole:
              rawRole === "chair" || rawRole === "chair-2" || rawRole === "co-chair"
                ? (rawRole as Role)
                : "",
            committeeRoleCommittee: String(data.committeeRoleCommittee ?? ""),
            chairMailSentAt: toDate(data.chairMailSentAt),
            createdAt: toDate(data.createdAt),
          };
        });
        setMembers(loaded);
        setLoading(false);
        setLoadError(null);
      },
      (error) => {
        console.error("Firestore error:", error);
        setLoading(false);
        setLoadError("Başvurular yüklenemedi: " + (error.message || "erişim hatası"));
      },
    );
  }, []);

  /** Kabul edilmiş, idari ekipte olmayan üyeler görev alabilir. */
  const eligible = useMemo(
    () =>
      members
        .filter((m) => m.status === "kabul" && m.applicantType !== "admin")
        .sort((a, b) => a.name.localeCompare(b.name, "tr")),
    [members],
  );

  const holderOf = (committeeId: string, role: Role): Member | undefined =>
    eligible.find(
      (m) => m.committeeRole === role && m.committeeRoleCommittee === committeeId,
    );

  const assignedCount = useMemo(
    () => eligible.filter((m) => m.committeeRole && m.committeeRoleCommittee).length,
    [eligible],
  );

  /** Atanmış ama görev maili gitmemiş kişiler. */
  const mailPending = useMemo(
    () =>
      eligible.filter(
        (m) => m.committeeRole && m.committeeRoleCommittee && !m.chairMailSentAt,
      ),
    [eligible],
  );

  async function assign(committeeId: string, role: Role, memberId: string) {
    const db = getDb();
    if (!db) return;
    const key = `${committeeId}:${role}`;
    if (savingKey) return;

    const previous = holderOf(committeeId, role);
    setSavingKey(key);
    try {
      if (!memberId) {
        if (previous) {
          await updateDoc(doc(db, paths.applications, previous.id), {
            committeeRole: deleteField(),
            committeeRoleCommittee: deleteField(),
          });
          toast.success(`${previous.name} kişisinin ${ROLE_LABEL[role]} görevi kaldırıldı.`);
        }
        return;
      }

      const next = eligible.find((m) => m.id === memberId);
      if (!next) return;

      // Aynı komitede eski görev sahibi varsa yalnızca görevi alınır,
      // komite ataması korunur.
      if (previous && previous.id !== memberId) {
        await updateDoc(doc(db, paths.applications, previous.id), {
          committeeRole: deleteField(),
          committeeRoleCommittee: deleteField(),
        });
      }

      await updateDoc(doc(db, paths.applications, memberId), {
        committeeRole: role,
        committeeRoleCommittee: committeeId,
        // Görev verilen kişi o komitenin üyesi olur.
        assignedCommittee: committeeId,
        chairMailSentAt: deleteField(),
      });

      const committeeName =
        committees.find((c) => c.id === committeeId)?.name ?? committeeId;
      toast.success(`${next.name} — ${committeeName} ${ROLE_LABEL[role]} olarak atandı.`);
    } catch (error) {
      console.error("Görev atanamadı:", error);
      toast.error("Görev kaydedilemedi.", {
        description: "Firestore yazma iznini kontrol edin.",
      });
    } finally {
      setSavingKey(null);
    }
  }

  async function sendAssignmentMail(member: Member) {
    const db = getDb();
    if (!db) return;
    const role = member.committeeRole;
    if (!role || !member.committeeRoleCommittee) return;
    if (!member.email) {
      toast.error(`${member.name} kişisinin e-posta adresi yok.`);
      return;
    }

    setMailingId(member.id);
    try {
      const res = await fetch("/api/mail/send-decision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision: "gorev",
          role,
          name: member.name,
          email: member.email,
          applicantType: member.applicantType,
          assignedCommittee: member.committeeRoleCommittee,
          school: member.school,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | { success?: boolean; error?: string }
        | null;
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "E-posta gönderilemedi.");
      }

      const sentAt = new Date();
      await updateDoc(doc(db, paths.applications, member.id), {
        chairMailSentAt: serverTimestamp(),
      }).catch(() => null);
      setMembers((prev) =>
        prev.map((m) => (m.id === member.id ? { ...m, chairMailSentAt: sentAt } : m)),
      );
      toast.success(`Görev maili gönderildi: ${member.email}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "E-posta gönderilemedi.";
      toast.error("Görev maili gönderilemedi.", { description: message });
    } finally {
      setMailingId(null);
    }
  }

  async function sendAllPending() {
    if (bulkRunning || mailPending.length === 0) return;
    if (
      !window.confirm(
        `${mailPending.length} kişiye görev maili gönderilecek. Devam etmek istiyor musunuz?`,
      )
    ) {
      return;
    }

    setBulkRunning(true);
    setBulkTotal(mailPending.length);
    setBulkDone(0);

    let sent = 0;
    let failed = 0;
    for (const member of mailPending) {
      setMailingId(member.id);
      try {
        const res = await fetch("/api/mail/send-decision", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision: "gorev",
            role: member.committeeRole,
            name: member.name,
            email: member.email,
            applicantType: member.applicantType,
            assignedCommittee: member.committeeRoleCommittee,
            school: member.school,
          }),
        });
        const data = (await res.json().catch(() => null)) as
          | { success?: boolean; error?: string }
          | null;
        if (!res.ok || !data?.success) throw new Error(data?.error || "hata");

        const db = getDb();
        if (db) {
          await updateDoc(doc(db, paths.applications, member.id), {
            chairMailSentAt: serverTimestamp(),
          }).catch(() => null);
        }
        const sentAt = new Date();
        setMembers((prev) =>
          prev.map((m) => (m.id === member.id ? { ...m, chairMailSentAt: sentAt } : m)),
        );
        sent++;
      } catch {
        failed++;
      }
      setBulkDone((n) => n + 1);
      // Resend ücretsiz plan sınırı: saniyede 2 istek.
      await sleep(600);
    }

    setMailingId(null);
    setBulkRunning(false);
    toast.success(
      `${sent} görev maili gönderildi${failed ? `, ${failed} tanesi başarısız` : ""}.`,
    );
  }

  if (!firebaseEnabled) {
    return (
      <div className="rounded-xl border border-destructive/30 bg-card p-8 text-center">
        <h2 className="text-[15px] font-semibold text-card-foreground">
          Firebase Yapılandırılmamış
        </h2>
        <p className="mt-2 text-[13px] text-muted-foreground">
          Görev atamaları için <code>.env.local</code> dosyasına Firebase anahtarlarını
          ekleyin.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-[15px] font-semibold text-card-foreground">
            <Crown className="size-4 text-accent" />
            Chair &amp; Co-Chair atamaları
          </h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
            Her komite için Chair seçin. Bazı komitelerde ikinci Chair olabilir;
            Co-Chair ve 2. Chair isteğe bağlıdır. Seçim anında kaydedilir; görev maili
            gönderildiğinde işaretlenir.
          </p>
          <p className="mt-2 text-[12.5px] text-muted-foreground">
            Atanan görev: <strong className="text-foreground">{assignedCount}</strong>
            {" "}
            · Mail bekleyen:{" "}
            <strong className="text-foreground">{mailPending.length}</strong>
          </p>
        </div>

        <button
          type="button"
          onClick={sendAllPending}
          disabled={bulkRunning || mailPending.length === 0}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-accent/30 bg-accent/10 px-3.5 py-2 text-[12.5px] font-medium text-accent transition-colors hover:border-accent/50 hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {bulkRunning ? (
            <>
              <Loader2 className="size-3.5 animate-spin" />
              {bulkDone} / {bulkTotal} gönderiliyor
            </>
          ) : (
            <>
              <Send className="size-3.5" />
              Bekleyen maillere gönder
            </>
          )}
        </button>
      </section>

      {loadError && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-[13px] text-destructive">
          {loadError}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-3 rounded-xl border border-border bg-card px-4 py-14 text-[13px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Görev atamaları yükleniyor…
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {committees.map((committee) => {
            const committeeMembers = eligible.filter(
              (m) => m.assignedCommittee === committee.id,
            ).length;

            return (
              <article
                key={committee.id}
                className="rounded-xl border border-border bg-card p-5"
              >
                <header className="flex items-start justify-between gap-3 border-b border-border/60 pb-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                      {committee.no}
                    </p>
                    <h3 className="mt-0.5 truncate text-[15px] font-semibold text-card-foreground">
                      {committee.name}
                    </h3>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border bg-white/[0.03] px-2.5 py-1 text-[11.5px] text-muted-foreground">
                    <Users className="size-3" />
                    {committeeMembers} üye
                  </span>
                </header>

                <div className="mt-3 space-y-3">
                  {ROLES.map((role) => {
                    const holder = holderOf(committee.id, role);
                    const busy = savingKey === `${committee.id}:${role}`;
                    return (
                      <div key={role} className="rounded-lg border border-border/70 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor={`${committee.id}-${role}`}
                            className="flex items-center gap-1.5 text-[12px] font-medium text-foreground"
                          >
                            {role === "chair" ? (
                              <Crown className="size-3.5 text-accent" />
                            ) : role === "chair-2" ? (
                              <Crown className="size-3.5 text-muted-foreground" />
                            ) : (
                              <UserRound className="size-3.5 text-muted-foreground" />
                            )}
                            {ROLE_LABEL[role]}
                            <span className="text-muted-foreground">
                              · {ROLE_DETAIL[role]}
                            </span>
                          </label>
                          {busy && <Loader2 className="size-3.5 animate-spin text-accent" />}
                        </div>

                        <select
                          id={`${committee.id}-${role}`}
                          value={holder?.id ?? ""}
                          disabled={busy}
                          onChange={(e) => assign(committee.id, role, e.target.value)}
                          className="mt-2 w-full rounded-lg border border-border bg-background px-2.5 py-2 text-[12.5px] text-foreground focus:border-accent/50 focus:outline-none"
                        >
                          <option value="">— Seçilmedi —</option>
                          {eligible.map((member) => {
                            const elsewhere =
                              member.committeeRole &&
                              member.committeeRoleCommittee &&
                              member.committeeRoleCommittee !== committee.id
                                ? ` · ${committees.find((c) => c.id === member.committeeRoleCommittee)?.name ?? ""} ${ROLE_LABEL[member.committeeRole]}`
                                : "";
                            return (
                              <option key={member.id} value={member.id}>
                                {member.name} — {member.school || "Okul yok"}
                                {elsewhere}
                              </option>
                            );
                          })}
                        </select>

                        {holder && (
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-[12px] text-muted-foreground">
                                {holder.email || "E-posta yok"}
                              </p>
                              {holder.chairMailSentAt ? (
                                <p className="mt-0.5 inline-flex items-center gap-1 text-[11.5px] text-emerald-400">
                                  <Check className="size-3" />
                                  Mail gönderildi ·{" "}
                                  {dateFormat.format(holder.chairMailSentAt)}
                                </p>
                              ) : (
                                <p className="mt-0.5 text-[11.5px] text-amber-400">
                                  Görev maili henüz gönderilmedi
                                </p>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-2">
                              {process.env.NODE_ENV !== "production" && (
                                <a
                                  href={`/api/mail/preview?kind=gorev&role=${role}&committee=${committee.id}&school=${encodeURIComponent(holder.school || "")}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="rounded-md border border-border px-2 py-1 text-[11.5px] text-muted-foreground transition-colors hover:border-accent/40 hover:text-foreground"
                                >
                                  Önizle
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => sendAssignmentMail(holder)}
                                disabled={mailingId === holder.id || bulkRunning}
                                className={cn(
                                  "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                                  holder.chairMailSentAt
                                    ? "border-border bg-white/[0.03] text-muted-foreground hover:border-accent/40 hover:text-foreground"
                                    : "border-accent/30 bg-accent/10 text-accent hover:border-accent/50",
                                )}
                              >
                                {mailingId === holder.id ? (
                                  <Loader2 className="size-3 animate-spin" />
                                ) : (
                                  <Mail className="size-3" />
                                )}
                                {holder.chairMailSentAt ? "Yeniden gönder" : "Mail gönder"}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
