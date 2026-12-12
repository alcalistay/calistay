"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  onSnapshot,
  updateDoc,
} from "firebase/firestore";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Filter,
  GraduationCap,
  LayoutGrid,
  List,
  Mail,
  MessageSquare,
  Phone,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import { firebaseEnabled, getDb } from "@/lib/firebase";
import { toDate, type ApplicationStatus } from "@/lib/submissions";
import { committees } from "@/constants/committees";
import { isAtaturkLisesi, resolveSchoolName } from "@/lib/school";
import { cn } from "@/lib/utils";

export type Column<T> = {
  key: string;
  label: string;
  value: (row: T) => string;
  hideOnMobile?: boolean;
  detailOnly?: boolean;
};

type Row = {
  id: string;
  status: ApplicationStatus;
  createdAt: Date | null;
} & Record<string, unknown>;

type PreferenceFilter = "hepsi" | "1" | "2" | "3" | "kabul";
type SortMode = "date-desc" | "date-asc" | "exp-desc" | "exp-asc";

const STATUS_LABELS: Record<ApplicationStatus, string> = {
  yeni: "Yeni / Beklemede",
  kabul: "Kabul Edildi",
  red: "Reddedildi",
};

const STATUS_SHORT: Record<ApplicationStatus, string> = {
  yeni: "Yeni",
  kabul: "Kabul",
  red: "Red",
};

const STATUS_BADGE: Record<ApplicationStatus, string> = {
  yeni: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  kabul: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  red: "border-rose-500/30 bg-rose-500/10 text-rose-400",
};

const dateFormat = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "medium",
  timeStyle: "short",
});

const dateOnlyFormat = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "short",
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const committeeName = (id: string) => {
  if (!id || id === "Admin" || id === "—") return "—";
  const found = committees.find((c) => c.id === id);
  if (found) return found.name;
  const legacyMap: Record<string, string> = {
    "avrupa-birligi-konseyi": "Avrupa Birliği Konseyi",
    unhcr: "UNHCR",
    interpol: "Interpol",
    "dunya-ticaret-orgutu": "Dünya Ticaret Örgütü",
    "turkiye-buyuk-millet-meclisi": "TBMM",
    nato: "NATO",
  };
  if (legacyMap[id]) return legacyMap[id];
  return id
    .split("-")
    .map((w) => w.charAt(0).toLocaleUpperCase("tr") + w.slice(1))
    .join(" ");
};

const getApplicantType = (row: Row): "delege" | "chair" | "admin" => {
  const raw = String(row.applicantType ?? "delege").toLowerCase();
  if (raw === "chair") return "chair";
  if (raw === "admin") return "admin";
  return "delege";
};

/** Toplu mail listesinde görünen kısa rol adı. */
const ROLE_LABEL: Record<"delege" | "chair" | "admin", string> = {
  delege: "Delege",
  chair: "Chair",
  admin: "Admin",
};

const getRowChoices = (row: Row): string[] =>
  Array.isArray(row.choices)
    ? (row.choices as string[]).filter((c) => Boolean(c) && c !== "Admin")
    : [];

const getRowSchool = (row: Row): string => {
  const s = String(row.school ?? "").trim();
  const other = String(row.schoolOther ?? "").trim();
  if (s === "Diğer" && other) return `${other} (Diğer)`;
  return s || other || "—";
};

const getRowSchoolKey = (row: Row): string =>
  getRowSchool(row).toLocaleLowerCase("tr");

const getRowPastExperience = (row: Row): string =>
  String(row.pastConferencesAndAwards || row.awards || "").trim();

const getAcceptedCommitteeLabel = (row: Row): string => {
  if (row.status !== "kabul") return "—";
  if (getApplicantType(row) === "admin") return "Admin (İdari Ekip)";
  const assigned = String(row.assignedCommittee ?? "").trim();
  if (assigned && assigned !== "Admin") return committeeName(assigned);
  return "Komite Seçilmemiş";
};

const getExperienceBadgeStyle = (exp: string): string => {
  if (!exp || exp === "0") {
    return "border-border bg-white/5 text-muted-foreground";
  }
  if (exp === "1-3") {
    return "border-sky-500/30 bg-sky-500/10 text-sky-400";
  }
  if (exp === "3-5") {
    return "border-indigo-500/30 bg-indigo-500/10 text-indigo-300";
  }
  return "border-amber-500/30 bg-amber-500/15 text-amber-300";
};

const getExperienceRank = (row: Row): number => {
  const raw = String(row.experience ?? "").trim();
  if (!raw || raw === "0") return 0;
  if (raw === "1-3") return 2;
  if (raw === "3-5") return 4;
  if (raw === "5+") return 6;
  if (raw === "10+") return 11;
  const rangeMatch = raw.match(/^(\d+)\s*-\s*(\d+)/);
  if (rangeMatch) {
    return (Number(rangeMatch[1]) + Number(rangeMatch[2])) / 2;
  }
  const plusMatch = raw.match(/^(\d+)\s*\+/);
  if (plusMatch) {
    return Number(plusMatch[1]) + 1;
  }
  const num = Number(raw);
  return Number.isFinite(num) ? num : 0;
};

const matchesCommitteeAndPref = (
  row: Row,
  committeeFilter: string,
  preferenceFilter: PreferenceFilter,
): boolean => {
  const isAdmin = getApplicantType(row) === "admin";
  const choices = getRowChoices(row);

  if (preferenceFilter === "kabul") {
    if (row.status !== "kabul") return false;
    if (committeeFilter === "hepsi") return true;
    return !isAdmin && String(row.assignedCommittee ?? "") === committeeFilter;
  }

  if (committeeFilter === "hepsi") {
    if (preferenceFilter === "hepsi") return true;
    if (isAdmin) return false;
    const idx = Number(preferenceFilter) - 1;
    return Boolean(choices[idx]);
  }

  if (isAdmin) return false;
  if (preferenceFilter === "hepsi") return choices.includes(committeeFilter);
  const idx = Number(preferenceFilter) - 1;
  return choices[idx] === committeeFilter;
};

// Web Tablosu İçin Geniş Ekranda Kaydırmasız Varsayılan Sütun Aralıkları
const DEFAULT_WIDTHS: Record<string, number> = {
  index: 44,
  name: 175,
  school: 205,
  experience: 245,
  committee: 210,
  phone: 135,
  status: 175,
  actions: 105,
};

const WIDTHS_STORAGE_KEY = "alcal27_admin_col_widths_v4";

export function SubmissionsTable<T extends Row>({
  path,
  columns: _columns,
  searchKeys,
  emptyLabel,
  csvName,
  isDelegate = true,
}: {
  path: string;
  columns: Column<T>[];
  searchKeys: (keyof T & string)[];
  emptyLabel: string;
  csvName: string;
  isDelegate?: boolean;
}) {
  void _columns;

  const [rows, setRows] = useState<T[]>([]);
  const [loading, setLoading] = useState(firebaseEnabled);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<ApplicationStatus | "hepsi">("hepsi");
  const [committeeFilter, setCommitteeFilter] = useState<string>("hepsi");
  const [preferenceFilter, setPreferenceFilter] = useState<PreferenceFilter>("hepsi");
  const [schoolFilter, setSchoolFilter] = useState<string>("hepsi");
  const [roleFilter, setRoleFilter] = useState<"hepsi" | "delege" | "chair" | "admin">("hepsi");
  /** Karar maili gönderildi / gönderilmedi süzgeci. */
  const [mailFilter, setMailFilter] = useState<
    "hepsi" | "gonderildi" | "gonderilmedi"
  >("hepsi");
  const [sortBy, setSortBy] = useState<SortMode>("date-desc");
  const [viewMode, setViewMode] = useState<"tablo" | "kart">("tablo");
  const [selectedRow, setSelectedRow] = useState<T | null>(null);
  const [decisionCommittee, setDecisionCommittee] = useState<string>("");

  // Tablo veya karttan doğrudan "Kabul" butonuna basıldığında komite seçme penceresi
  const [acceptModalRow, setAcceptModalRow] = useState<T | null>(null);
  const [acceptModalCommittee, setAcceptModalCommittee] = useState<string>("");

  // E-posta Gönderme Modalı State'leri
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  /** Mail penceresi satırdan açıldıysa detay profili gösterme. */
  const [emailOnly, setEmailOnly] = useState(false);
  /** "komite": kabul edilmiş delegenin komitesi değişir ve yeni komite bildirilir. */
  const [emailDecisionType, setEmailDecisionType] = useState<
    "kabul" | "red" | "komite"
  >("kabul");
  const [emailAssignedCommittee, setEmailAssignedCommittee] = useState("");
  /** Komite değişikliği mailinde önceki komite; kartta üstü çizili gösterilir. */
  const [emailPreviousCommittee, setEmailPreviousCommittee] = useState("")
  const [emailCustomNote, setEmailCustomNote] = useState("");
  /** Kabul mailinde ödeme bölümü (IBAN / teslim) gönderilsin mi. */
  const [emailShowPayment, setEmailShowPayment] = useState(true);
  /** Mail penceresindeki alıcı adresi; yanlış yazılmışsa buradan düzeltilir. */
  const [emailRecipient, setEmailRecipient] = useState("");
  const [emailSending, setEmailSending] = useState(false);

  // Toplu Karar E-postası: kabul ve red ayrı düğmelerden, ayrı ayrı başlatılır.
  const [bulkDecision, setBulkDecision] = useState<"kabul" | "red" | null>(null);
  const [bulkNote, setBulkNote] = useState("");
  /** Toplu gönderimde kişiye özel notlar: yanlış/eksik bilgiyi mailde düzeltmek için. */
  const [bulkRowNotes, setBulkRowNotes] = useState<Record<string, string>>({});
  /** Not kutusu açık olan aday. */
  const [bulkNoteRowId, setBulkNoteRowId] = useState<string | null>(null);
  /** Toplu gönderimde düzeltilen e-posta adresleri: yanlış yazılmış maili düzeltmek için. */
  const [bulkRowEmails, setBulkRowEmails] = useState<Record<string, string>>({});
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkConfirmed, setBulkConfirmed] = useState(false);
  /**
   * Toplu mailde okul süzgeci: "all" = tüm okullar, "other" = Atatürk Lisesi
   * dışındaki okullar, aksi hâlde seçilen okulun adı.
   */
  const [bulkSchoolFilter, setBulkSchoolFilter] = useState("all");
  /** Toplu mailde rol süzgeci: varsayılan yalnızca delegeler. */
  const [bulkRoleFilter, setBulkRoleFilter] = useState<
    "all" | "delege" | "chair" | "admin"
  >("delege");
  /** Toplu gönderimde seçilen adaylar. null = listedeki herkes seçili. */
  const [bulkSelected, setBulkSelected] = useState<Set<string> | null>(null);
  const [bulkProgress, setBulkProgress] = useState({
    total: 0,
    done: 0,
    sent: 0,
    failed: 0,
  });
  const bulkCancelRef = useRef(false);
  const bulkOpen = bulkDecision !== null;

  function openDetailModal(row: T) {
    setSelectedRow(row);
    const assigned =
      row.assignedCommittee && row.assignedCommittee !== "Admin"
        ? String(row.assignedCommittee)
        : "";
    setDecisionCommittee(row.status === "kabul" ? assigned : "");
  }

  function openAcceptModal(row: T) {
    if (!isDelegate || getApplicantType(row) === "admin") {
      void setStatus(row.id, "kabul", row);
      return;
    }
    const assigned =
      row.assignedCommittee && row.assignedCommittee !== "Admin"
        ? String(row.assignedCommittee)
        : "";
    setAcceptModalRow(row);
    setAcceptModalCommittee(row.status === "kabul" ? assigned : "");
  }

  function openBulkModal(decision: "kabul" | "red") {
    setBulkDecision(decision);
    setBulkNote("");
    setBulkRowNotes({});
    setBulkNoteRowId(null);
    setBulkRowEmails({});
    setBulkConfirmed(false);
    setBulkSchoolFilter("all");
    setBulkRoleFilter("delege");
    setBulkSelected(null);
    setBulkProgress({ total: 0, done: 0, sent: 0, failed: 0 });
  }

  /** Toplu gönderim listesinde tek bir adayı seçer veya seçimi kaldırır. */
  function toggleBulkRow(id: string) {
    setBulkSelected((prev) => {
      const next =
        prev === null ? new Set(bulkCandidates.map((row) => row.id)) : new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setBulkConfirmed(false);
  }

  function selectAllBulkRows() {
    setBulkSelected(null);
    setBulkConfirmed(false);
  }

  /** Detay profilinden açılan mail penceresi. */
  function openEmailModal(type: "kabul" | "red") {
    if (!selectedRow) return;
    setEmailOnly(false);
    setEmailRecipient(String(selectedRow.email || ""));
    setEmailDecisionType(type);
    const choices = getRowChoices(selectedRow);
    setEmailAssignedCommittee(
      String(selectedRow.assignedCommittee || choices[0] || "hukuk"),
    );
    setEmailCustomNote("");
    setEmailPreviousCommittee("");
    setEmailShowPayment(true);
    setEmailModalOpen(true);
  }

  /** Listeden doğrudan mail penceresi: profil açılmaz. */
  function openEmailFor(row: T, type: "kabul" | "red") {
    const choices = getRowChoices(row);
    setSelectedRow(row);
    setEmailOnly(true);
    setEmailRecipient(String(row.email || ""));
    setEmailDecisionType(type);
    setEmailAssignedCommittee(String(row.assignedCommittee || choices[0] || "hukuk"));
    setEmailCustomNote("");
    setEmailPreviousCommittee("");
    setEmailShowPayment(true);
    setEmailModalOpen(true);
  }

  /** Kabul edilmiş delegede komite değişikliği maili penceresini açar. */
  function openEmailCommitteeChange() {
    if (!selectedRow) return;
    const current = String(selectedRow.assignedCommittee ?? "");
    setEmailOnly(false);
    setEmailRecipient(String(selectedRow.email || ""));
    setEmailDecisionType("komite");
    setEmailPreviousCommittee(current);
    setEmailAssignedCommittee(current);
    setEmailCustomNote("");
    setEmailShowPayment(true);
    setEmailModalOpen(true);
  }

  /** Mail penceresini kapatır; satırdan açıldıysa seçimi de temizler. */
  function closeEmailModal() {
    setEmailModalOpen(false);
    if (emailOnly) {
      setEmailOnly(false);
      setSelectedRow(null);
    }
  }

  async function handleSendDecisionEmail() {
    if (!selectedRow) return;
    const email = emailRecipient.trim();
    const name = String(selectedRow.name || selectedRow.person || "");
    if (!email) {
      toast.error("Adayın kayıtlı e-posta adresi bulunamadı.");
      return;
    }

    setEmailSending(true);
    try {
      const res = await fetch("/api/mail/send-decision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          applicationId: selectedRow.id,
          name,
          email,
          applicantType: String(selectedRow.applicantType || "delege"),
          school: resolveSchoolName(
            String(selectedRow.school || ""),
            String(selectedRow.schoolOther || ""),
          ),
          decision: emailDecisionType,
          // Admin başvurusunda komite yok; mailde komite kutusu çıkmamalı.
          assignedCommittee:
            emailDecisionType !== "red" && getApplicantType(selectedRow) !== "admin"
              ? emailAssignedCommittee
              : undefined,
          previousCommittee:
            emailDecisionType === "komite" ? emailPreviousCommittee : undefined,
          customNote: emailCustomNote.trim(),
          showPayment: emailShowPayment,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "E-posta gönderimi başarısız oldu.");
      }

      const db = getDb();
      const isCommitteeChange = emailDecisionType === "komite";
      if (db) {
        const updateData: Record<string, unknown> = isCommitteeChange
          ? {
              // Karar ve durum değişmez; yalnızca komite ve mail izi güncellenir.
              ...(email && email !== String(selectedRow.email || "")
                ? { email }
                : {}),
              assignedCommittee: emailAssignedCommittee,
              committeeChangeEmailSent: true,
              committeeChangeEmailSentAt: new Date().toISOString(),
            }
          : {
              // Düzeltilen adres mailden sonra kayda da yazılır.
              ...(email && email !== String(selectedRow.email || "")
                ? { email }
                : {}),
              decisionEmailSent: true,
              decisionEmailType: emailDecisionType,
              decisionEmailSentAt: new Date().toISOString(),
              status: emailDecisionType,
            };
        if (!isCommitteeChange) {
          if (emailDecisionType === "kabul" && emailAssignedCommittee) {
            updateData.assignedCommittee = emailAssignedCommittee;
          } else if (emailDecisionType === "red") {
            updateData.assignedCommittee = deleteField();
          }
        }
        await updateDoc(doc(db, path, selectedRow.id), updateData);

        setSelectedRow((prev) => {
          if (!prev) return null;
          if (isCommitteeChange) {
            setDecisionCommittee(emailAssignedCommittee);
            return {
              ...prev,
              ...(email ? { email } : {}),
              assignedCommittee: emailAssignedCommittee,
            } as T;
          }
          const next = {
            ...prev,
            ...(email ? { email } : {}),
            decisionEmailSent: true,
            decisionEmailType: emailDecisionType,
            decisionEmailSentAt: updateData.decisionEmailSentAt,
            status: emailDecisionType,
          } as T;
          if (emailDecisionType === "kabul" && emailAssignedCommittee) {
            (next as Record<string, unknown>).assignedCommittee = emailAssignedCommittee;
            setDecisionCommittee(emailAssignedCommittee);
          } else if (emailDecisionType === "red") {
            delete (next as Record<string, unknown>).assignedCommittee;
            setDecisionCommittee("");
          }
          return next;
        });
      }

      toast.success(
        isCommitteeChange
          ? `Komite değişikliği e-postası ${name} adlı adaya iletildi!`
          : emailDecisionType === "kabul"
            ? `Kabul e-postası ${name} adlı adaya iletildi!`
            : `Bilgilendirme e-postası ${name} adlı adaya iletildi!`,
      );
      closeEmailModal();
    } catch (err: unknown) {
      const error = err as Error;
      toast.error("E-posta gönderilemedi", {
        description:
          error.message ||
          "Lütfen internet bağlantısını ve e-posta ayarlarını kontrol edin.",
      });
    } finally {
      setEmailSending(false);
    }
  }

  /**
   * Yalnızca durumu kabul (veya red) olarak işaretlenmiş adaylara karar
   * e-postasını sırayla gönderir. Hedef, ekrandaki filtreden bağımsızdır.
   */
  async function sendDecisionBatch() {
    const db = getDb();
    const decision = bulkDecision;
    if (!decision) return;
    const targets = bulkTargets;
    if (targets.length === 0) return;

    bulkCancelRef.current = false;
    setBulkRunning(true);
    setBulkProgress({ total: targets.length, done: 0, sent: 0, failed: 0 });

    let sent = 0;
    let failed = 0;
    let quotaHit = false;

    for (let i = 0; i < targets.length; i++) {
      if (bulkCancelRef.current) break;

      const row = targets[i];
      const email = (bulkRowEmails[row.id] ?? String(row.email ?? "")).trim();
      const emailChanged =
        Boolean(email) && email !== String(row.email ?? "");
      const name = String(row.name || row.person || "");
      const choices = getRowChoices(row);
      const isRowAdmin = getApplicantType(row) === "admin";
      const committee =
        decision === "kabul" && !isRowAdmin
          ? String(row.assignedCommittee || choices[0] || "")
          : undefined;

      try {
        const res = await fetch("/api/mail/send-decision", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            applicationId: row.id,
            name,
            email,
            applicantType: String(row.applicantType || "delege"),
            school: resolveSchoolName(
              String(row.school || ""),
              String(row.schoolOther || ""),
            ),
            decision,
            assignedCommittee: committee,
            // Ortak not + bu kişiye özel not birlikte gider.
            customNote: [bulkNote.trim(), (bulkRowNotes[row.id] ?? "").trim()]
              .filter(Boolean)
              .join("\n\n"),
          }),
        });

        const data = (await res.json().catch(() => null)) as
          | { success?: boolean; error?: string }
          | null;

        if (!res.ok || !data?.success) {
          const message = String(data?.error || "E-posta gönderilemedi.");
          if (/quota/i.test(message)) {
            quotaHit = true;
            break;
          }
          failed++;
        } else {
          if (db) {
            const updateData: Record<string, unknown> = {
              // Düzeltilen adres mailden sonra kayda da yazılır.
              ...(emailChanged ? { email } : {}),
              decisionEmailSent: true,
              decisionEmailType: decision,
              decisionEmailSentAt: new Date().toISOString(),
              status: decision,
            };
            if (committee) updateData.assignedCommittee = committee;
            await updateDoc(doc(db, path, row.id), updateData);
          }
          if (emailChanged) {
            setRows((prev) =>
              prev.map((r) => (r.id === row.id ? ({ ...r, email } as T) : r)),
            );
          }
          sent++;
        }
      } catch {
        failed++;
      }

      setBulkProgress({ total: targets.length, done: i + 1, sent, failed });
      // Resend ücretsiz plan: saniyede 2 istek. 0,6 sn bekleme sınırın altında kalır.
      await sleep(600);
    }

    setBulkRunning(false);

    if (quotaHit) {
      toast.error("Resend günlük kotası doldu", {
        description: `${sent} mail gönderildi, kalanlar gönderilmedi. Kota 00:00 UTC (03:00 TSİ) sonrası sıfırlanır; sonra aynı filtreyle tekrar başlatın.`,
      });
    } else if (bulkCancelRef.current) {
      toast.warning(`Durduruldu: ${sent} mail gönderildi.`);
    } else {
      toast.success(
        `${sent} mail gönderildi${failed ? `, ${failed} tanesi başarısız` : ""}.`,
        failed
          ? { description: "Başarısız olanlar gönderilmedi olarak işaretli kaldı." }
          : undefined,
      );
    }
  }

  /** Gmail Web Taslağı Olarak Açma */
  function openInGmail() {
    if (!selectedRow) return;
    const email = emailRecipient.trim();
    const name = String(selectedRow.name || selectedRow.person || "");
    const roleName =
      String(selectedRow.applicantType).toLowerCase() === "chair"
        ? "Chair (Komite Başkanı)"
        : String(selectedRow.applicantType).toLowerCase() === "admin"
          ? "Admin (İdari Ekip)"
          : "Delege";

    const isAccepted = emailDecisionType === "kabul";
    const subject = isAccepted
      ? `Tebrikler! ALÇAL'27 Başvurunuz Kabul Edildi — ${name}`
      : `ALÇAL'27 Başvuru Değerlendirme Sonucu — ${name}`;

    const committeeText =
      isAccepted &&
      emailAssignedCommittee &&
      String(selectedRow.applicantType).toLowerCase() !== "admin"
        ? `Atandığınız Komite: ${committeeName(emailAssignedCommittee)}\n`
        : "";

    const noteText = emailCustomNote.trim()
      ? `\nÖzel Açıklama:\n${emailCustomNote.trim()}\n`
      : "";

    const bodyText = isAccepted
      ? `Sayın ${name},\n\nALÇAL'27 (Atatürk Lisesi Çalıştayı 2027) için yapmış olduğunuz ${roleName} başvurunuz Akademi ve Organizasyon Kurulumuz tarafından titizlikle değerlendirilmiş ve MEMNUNİYETLE KABUL EDİLMİŞTİR.\n\n${committeeText}Etkinlik Tarihi: 15 – 17 Ocak 2027\nEtkinlik Yeri: Eskişehir Atatürk Lisesi\n${noteText}\nEtkinlik oturum saatleri, çalışma kılavuzları (study guide) ve katılımcı bilgilendirme rehberimiz ilerleyen günlerde sizinle paylaşılacaktır.\n\nSizi aramızda görmekten büyük mutluluk duyuyoruz!\n\nSaygılarımızla,\nALÇAL'27 Organizasyon Ekibi\nE-posta: alcalistay26@gmail.com\nInstagram: instagram.com/alcalistay`
      : `Sayın ${name},\n\nALÇAL'27 (Atatürk Lisesi Çalıştayı 2027) için göstermiş olduğunuz ilgi ve kıymetli başvurunuz için teşekkür ederiz.\n\nBu yılki kontenjanlarımızın ve komite kapasitelerimizin sınırlı olması sebebiyle, başvurunuzu bu dönem için ne yazık ki olumlu olarak sonuçlandıramadığımızı üzülerek bildirmek isteriz.\n${noteText}\nAkademik ve kişisel yolculuğunuzda başarılar diler, gelecekteki çalışmalarımızda sizi tekrar aramızda görmekten mutluluk duyarız.\n\nSaygılarımızla,\nALÇAL'27 Organizasyon Ekibi\nE-posta: alcalistay26@gmail.com\nInstagram: instagram.com/alcalistay`;

    const composeUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
      email,
    )}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyText)}`;

    window.open(composeUrl, "_blank");

    const db = getDb();
    if (db) {
      const updateData: Record<string, unknown> = {
        decisionEmailSent: true,
        decisionEmailType: emailDecisionType,
        decisionEmailSentAt: new Date().toISOString(),
        status: emailDecisionType,
      };
      if (emailDecisionType === "kabul" && emailAssignedCommittee) {
        updateData.assignedCommittee = emailAssignedCommittee;
      } else if (emailDecisionType === "red") {
        updateData.assignedCommittee = deleteField();
      }
      if (email && email !== String(selectedRow.email || "")) {
        updateData.email = email;
      }
      updateDoc(doc(db, path, selectedRow.id), updateData);
      setSelectedRow((prev) => {
        if (!prev) return null;
        const next = {
          ...prev,
          ...(email ? { email } : {}),
          decisionEmailSent: true,
          decisionEmailType: emailDecisionType,
          decisionEmailSentAt: updateData.decisionEmailSentAt,
          status: emailDecisionType,
        } as T;
        if (emailDecisionType === "kabul" && emailAssignedCommittee) {
          (next as Record<string, unknown>).assignedCommittee = emailAssignedCommittee;
          setDecisionCommittee(emailAssignedCommittee);
        } else if (emailDecisionType === "red") {
          delete (next as Record<string, unknown>).assignedCommittee;
          setDecisionCommittee("");
        }
        return next;
      });
    }

    toast.success("Gmail yeni sekmede açıldı ve durum güncellendi!");
    closeEmailModal();
  }

  // Dışa Aktarma Menüsü Açık/Kapalı
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  // Web Tablosu Sütun Genişlikleri (Sürüklenebilir)
  const [colWidths, setColWidths] = useState<Record<string, number>>(DEFAULT_WIDTHS);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(WIDTHS_STORAGE_KEY);
      if (saved) {
        setColWidths({ ...DEFAULT_WIDTHS, ...JSON.parse(saved) });
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function startResizing(colKey: string, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const initialWidth = colWidths[colKey] || DEFAULT_WIDTHS[colKey] || 150;

    function onMouseMove(moveEvent: MouseEvent) {
      const delta = moveEvent.clientX - startX;
      const newWidth = Math.max(56, initialWidth + delta);
      setColWidths((prev) => {
        const updated = { ...prev, [colKey]: newWidth };
        try {
          localStorage.setItem(WIDTHS_STORAGE_KEY, JSON.stringify(updated));
        } catch {
          // ignore
        }
        return updated;
      });
    }

    function onMouseUp() {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    }

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }

  function resetWidths() {
    setColWidths(DEFAULT_WIDTHS);
    try {
      localStorage.removeItem(WIDTHS_STORAGE_KEY);
    } catch {
      // ignore
    }
    toast.info("Sütun genişlikleri ferah varsayılanlara sıfırlandı.");
  }

  // Firestore dinleyici
  useEffect(() => {
    const db = getDb();
    if (!db) return;

    return onSnapshot(
      collection(db, path),
      (snapshot) => {
        const loaded = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            ...data,
            id: d.id,
            status: (data.status as ApplicationStatus) ?? "yeni",
            createdAt: toDate(data.createdAt),
          } as unknown as T;
        });

        loaded.sort((a: unknown, b: unknown) => {
          const timeA = (a as { createdAt?: Date | null }).createdAt
            ? new Date((a as { createdAt: Date }).createdAt).getTime()
            : 0;
          const timeB = (b as { createdAt?: Date | null }).createdAt
            ? new Date((b as { createdAt: Date }).createdAt).getTime()
            : 0;
          return timeB - timeA;
        });

        setRows(loaded);
        setLoading(false);
      },
      (error) => {
        console.error("Firestore error:", error);
        toast.error(
          "Başvuru listesi yüklenemedi: " + (error.message || "Erişim izni hatası"),
        );
        setLoading(false);
      },
    );
  }, [path]);

  // Okul seçenekleri (dinamik, alfabetik)
  const schoolOptions = useMemo(() => {
    if (!isDelegate) return [];
    const map = new Map<string, { key: string; label: string; count: number }>();
    for (const row of rows) {
      const label = getRowSchool(row);
      const key = getRowSchoolKey(row);
      if (!key || key === "—") continue;
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, { key, label, count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.label.localeCompare(b.label, "tr"),
    );
  }, [rows, isDelegate]);

  // Komitelere göre kabul sayıları
  const committeeAcceptedCounts = useMemo(() => {
    const countsById: Record<string, number> = {};
    for (const c of committees) countsById[c.id] = 0;
    let adminAccepted = 0;
    let unassignedAccepted = 0;

    for (const row of rows) {
      if (row.status !== "kabul") continue;
      if (getApplicantType(row) === "admin") {
        adminAccepted += 1;
        continue;
      }
      const assigned = String(row.assignedCommittee ?? "").trim();
      if (assigned && assigned !== "Admin") {
        countsById[assigned] = (countsById[assigned] ?? 0) + 1;
      } else {
        unassignedAccepted += 1;
      }
    }
    return { countsById, adminAccepted, unassignedAccepted };
  }, [rows]);

  // Filtrelenmiş ve sıralanmış liste
  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("tr");

    const list = rows.filter((row) => {
      if (statusFilter !== "hepsi" && row.status !== statusFilter) return false;

      if (isDelegate && roleFilter !== "hepsi") {
        if (getApplicantType(row) !== roleFilter) return false;
      }

      if (isDelegate && schoolFilter !== "hepsi") {
        if (getRowSchoolKey(row) !== schoolFilter) return false;
      }

      if (mailFilter !== "hepsi") {
        const sent = Boolean(row.decisionEmailSent);
        if (mailFilter === "gonderildi" ? !sent : sent) return false;
      }

      if (isDelegate && !matchesCommitteeAndPref(row, committeeFilter, preferenceFilter)) {
        return false;
      }

      if (!term) return true;
      return searchKeys.some((key) =>
        String(row[key] ?? "")
          .toLocaleLowerCase("tr")
          .includes(term),
      );
    });

    const getTime = (r: Row) => (r.createdAt ? new Date(r.createdAt).getTime() : 0);

    return [...list].sort((a, b) => {
      if (isDelegate && (sortBy === "exp-desc" || sortBy === "exp-asc")) {
        const diff = getExperienceRank(a) - getExperienceRank(b);
        if (diff !== 0) {
          return sortBy === "exp-desc" ? -diff : diff;
        }
        const aHasDetail = Boolean(
          getRowPastExperience(a) && getRowPastExperience(a) !== "Yok (İlk deneyimim)",
        );
        const bHasDetail = Boolean(
          getRowPastExperience(b) && getRowPastExperience(b) !== "Yok (İlk deneyimim)",
        );
        if (aHasDetail !== bHasDetail) {
          return sortBy === "exp-desc"
            ? Number(bHasDetail) - Number(aHasDetail)
            : Number(aHasDetail) - Number(bHasDetail);
        }
        return getTime(b) - getTime(a);
      }
      if (sortBy === "date-asc") {
        return getTime(a) - getTime(b);
      }
      return getTime(b) - getTime(a);
    });
  }, [
    rows,
    search,
    statusFilter,
    committeeFilter,
    preferenceFilter,
    mailFilter,
    schoolFilter,
    roleFilter,
    sortBy,
    searchKeys,
    isDelegate,
  ]);

  /**
   * Toplu gönderim hedefleri. Ekrandaki arama/filtre durumundan BAĞIMSIZDIR:
   * bir adaya yalnızca kendi kararı (kabul/red) için mail gider.
   */
  const bulkQueue = useMemo(
    () => ({
      kabul: rows.filter(
        (row) =>
          row.status === "kabul" && Boolean(row.email) && !row.decisionEmailSent,
      ),
      red: rows.filter(
        (row) =>
          row.status === "red" && Boolean(row.email) && !row.decisionEmailSent,
      ),
    }),
    [rows],
  );

  const bulkQueueForDecision = bulkDecision ? bulkQueue[bulkDecision] : [];

  /** Satırın okul adı; "Diğer" seçildiyse yazılan ad kullanılır. */
  function bulkRowSchool(row: T): string {
    return (
      resolveSchoolName(String(row.school ?? ""), String(row.schoolOther ?? "")) ||
      "Okul belirtilmemiş"
    );
  }

  /** Listede okul okul gruplama: her okulun kaç adayı var. */
  const bulkSchoolGroups = (() => {
    const map = new Map<string, number>();
    for (const row of bulkQueueForDecision) {
      const name = bulkRowSchool(row);
      map.set(name, (map.get(name) ?? 0) + 1);
    }
    return [...map.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, "tr"));
  })();

  /** Atatürk Lisesi dışındaki okulların aday sayısı. */
  const bulkOtherCount = bulkQueueForDecision.filter(
    (row) => !isAtaturkLisesi(bulkRowSchool(row)),
  ).length;

  /** Okul süzgecine uyan adaylar. */
  const bulkSchoolCandidates = bulkQueueForDecision.filter((row) => {
    if (bulkSchoolFilter === "all") return true;
    const name = bulkRowSchool(row);
    if (bulkSchoolFilter === "other") return !isAtaturkLisesi(name);
    return name === bulkSchoolFilter;
  });

  /** Rol süzgeci sayıları seçili okula göre hesaplanır. */
  const bulkRoleGroups = (
    [
      { role: "delege", label: "Delege" },
      { role: "chair", label: "Chair" },
      { role: "admin", label: "Admin" },
    ] as const
  )
    .map((group) => ({
      ...group,
      count: bulkSchoolCandidates.filter(
        (row) => getApplicantType(row) === group.role,
      ).length,
    }))
    .filter((group) => group.count > 0);

  /** Okul ve rol süzgecine uyan adaylar. */
  const bulkCandidates =
    bulkRoleFilter === "all"
      ? bulkSchoolCandidates
      : bulkSchoolCandidates.filter(
          (row) => getApplicantType(row) === bulkRoleFilter,
        );
  /** Gerçekten mail gidecek adaylar: seçim yoksa uygun adayların tümü. */
  const bulkTargets =
    bulkSelected === null
      ? bulkCandidates
      : bulkCandidates.filter((row) => bulkSelected.has(row.id));

  // İstatistikler
  const counts = useMemo(
    () => ({
      hepsi: rows.length,
      yeni: rows.filter((r) => r.status === "yeni").length,
      kabul: rows.filter((r) => r.status === "kabul").length,
      red: rows.filter((r) => r.status === "red").length,
    }),
    [rows],
  );

  const hasActiveFilters = Boolean(
    search ||
      statusFilter !== "hepsi" ||
      committeeFilter !== "hepsi" ||
      preferenceFilter !== "hepsi" ||
      schoolFilter !== "hepsi" ||
      roleFilter !== "hepsi" ||
      mailFilter !== "hepsi",
  );

  function clearAllFilters() {
    setSearch("");
    setStatusFilter("hepsi");
    setCommitteeFilter("hepsi");
    setPreferenceFilter("hepsi");
    setSchoolFilter("hepsi");
    setRoleFilter("hepsi");
    setMailFilter("hepsi");
  }

  async function acceptWithCommittee(row: T, committeeId: string) {
    if (!committeeId) {
      toast.error("Lütfen kabul edilecek komiteyi seçin.");
      return;
    }
    const db = getDb();
    if (!db) return;

    try {
      await updateDoc(doc(db, path, row.id), {
        status: "kabul",
        assignedCommittee: committeeId,
      });

      const name = String(row.name ?? row.person ?? "Aday");
      toast.success(`${name} — ${committeeName(committeeId)} komitesine kabul edildi.`);

      if (selectedRow && selectedRow.id === row.id) {
        setSelectedRow((prev) =>
          prev
            ? ({ ...prev, status: "kabul", assignedCommittee: committeeId } as T)
            : null,
        );
        setDecisionCommittee(committeeId);
      }
      if (acceptModalRow && acceptModalRow.id === row.id) {
        setAcceptModalRow(null);
      }
    } catch {
      toast.error("Kabul işlemi kaydedilemedi.");
    }
  }

  async function setStatus(id: string, status: ApplicationStatus, rowHint?: T) {
    const target = rowHint ?? rows.find((r) => r.id === id);

    // Delege/Chair kabul edilirken komite seçimi zorunludur
    if (
      status === "kabul" &&
      isDelegate &&
      target &&
      getApplicantType(target) !== "admin"
    ) {
      openAcceptModal(target);
      return;
    }

    const db = getDb();
    if (!db) return;
    try {
      const updateData: Record<string, unknown> = { status };
      if (status !== "kabul" || (isDelegate && target && getApplicantType(target) === "admin")) {
        updateData.assignedCommittee = deleteField();
      }

      await updateDoc(doc(db, path, id), updateData);
      toast.success(`Durum "${STATUS_SHORT[status]}" olarak güncellendi.`);

      if (selectedRow && selectedRow.id === id) {
        setSelectedRow((prev) => {
          if (!prev) return null;
          const next = { ...prev, status } as T;
          if (status !== "kabul" || (isDelegate && getApplicantType(prev) === "admin")) {
            delete (next as Record<string, unknown>).assignedCommittee;
            setDecisionCommittee("");
          }
          return next;
        });
      }
    } catch {
      toast.error("Durum güncellenemedi.");
    }
  }

  /** Tek bir başvuruyu kalıcı olarak sil */
  async function deleteSubmission(id: string, name?: string) {
    const displayName = name ? `"${name}" adlı` : "Bu";
    if (
      !window.confirm(
        `${displayName} başvuruyu kalıcı olarak silmek istediğinizden emin misiniz?\n\nBu işlem geri alınamaz.`,
      )
    ) {
      return;
    }

    const db = getDb();
    if (!db) return;
    try {
      await deleteDoc(doc(db, path, id));
      toast.success("Başvuru kalıcı olarak silindi.");
      if (selectedRow && selectedRow.id === id) {
        setSelectedRow(null);
      }
      if (acceptModalRow && acceptModalRow.id === id) {
        setAcceptModalRow(null);
      }
    } catch (err) {
      console.error("Silme hatası:", err);
      toast.error(
        "Başvuru silinemedi. Firebase Console Kuralları'nda delete izninin açık olduğundan emin olun.",
      );
    }
  }

  /** Mevcut filtredeki tüm başvuruları toplu olarak sil */
  async function deleteAllSubmissions() {
    const target = filtered;
    if (target.length === 0) return;
    const count = target.length;
    if (
      !window.confirm(
        `DİKKAT: Listedeki ${count} adet başvuru kalıcı olarak silinecek!\n\nBu işlem geri alınamaz. Devam etmek istiyor musunuz?`,
      )
    ) {
      return;
    }

    const db = getDb();
    if (!db) return;
    try {
      let deletedCount = 0;
      for (const r of target) {
        await deleteDoc(doc(db, path, r.id));
        deletedCount++;
      }
      toast.success(`${deletedCount} adet başvuru kalıcı olarak silindi.`);
      setSelectedRow(null);
      setAcceptModalRow(null);
    } catch (err) {
      console.error("Toplu silme hatası:", err);
      toast.error(
        "Başvurular silinirken bir hata oluştu. Firebase Console Kuralları'nı kontrol edin.",
      );
    }
  }

  /**
   * KUSURSUZ VE SÜTUNLARI ÖZEL OLARAK GENİŞLETİLMİŞ GERÇEK EXCEL (.XLSX) DOSYASI
   */
  function exportExcelFile(targetRows: T[], categoryLabel: string) {
    if (targetRows.length === 0) {
      toast.error(`Dışa aktarılacak "${categoryLabel}" kaydı bulunamadı.`);
      return;
    }

    const dateStr = new Date().toISOString().slice(0, 10);
    const safeTag = categoryLabel.toLocaleLowerCase("tr").replace(/[^a-z0-9]/g, "-");

    if (isDelegate) {
      const headers = [
        "Sıra",
        "Başvuru Türü",
        "Kayıt Tarihi",
        "Durum",
        "Kabul Edilen Komite",
        // Ödeme panelde takip edilmez; sütun boş bırakılır, elle işaretlenir.
        "Ödeme Durumu",
        "Ad Soyad",
        "Telefon",
        "E-posta",
        "Şehir",
        "Okul",
        "Sınıf",
        "Geçmiş Deneyim Sayısı",
        "Katılınan Çalıştay/MUN ve Ödüller",
        "1. Tercih Komite / Departman",
        "2. Tercih Komite",
        "3. Tercih Komite",
        "Açık Ev Adresi",
        "Motivasyon Metni",
      ];

      const colWidthsConfig = [
        { wch: 8 },   // Sıra
        { wch: 16 },  // Başvuru Türü
        { wch: 22 },  // Kayıt Tarihi
        { wch: 14 },  // Durum
        { wch: 26 },  // Kabul Edilen Komite
        { wch: 16 },  // Ödeme Durumu
        { wch: 30 },  // Ad Soyad
        { wch: 20 },  // Telefon
        { wch: 34 },  // E-posta
        { wch: 18 },  // Şehir
        { wch: 48 },  // Okul Adı
        { wch: 14 },  // Sınıf
        { wch: 22 },  // Geçmiş Deneyim Sayısı
        { wch: 45 },  // Katılınan Çalıştay/MUN ve Ödüller
        { wch: 30 },  // 1. Tercih Komite
        { wch: 30 },  // 2. Tercih Komite
        { wch: 30 },  // 3. Tercih Komite
        { wch: 65 },  // Açık Ev Adresi
        { wch: 90 },  // Motivasyon Metni
      ];

      const buildWorksheet = (list: T[]) => {
        const dataRows = list.map((row, i) => {
          const choices = getRowChoices(row);
          const schoolName = getRowSchool(row);
          const rawType = getApplicantType(row);
          const roleLabel =
            rawType === "chair"
              ? "Chair"
              : rawType === "admin"
                ? "Admin"
                : "Delege";

          const awardsOrEvents = String(
            row.pastConferencesAndAwards || row.awards || "—",
          );
          const isRowAdmin = rawType === "admin";

          return [
            i + 1,
            roleLabel,
            row.createdAt ? dateFormat.format(row.createdAt) : "—",
            STATUS_SHORT[row.status] || "Yeni",
            getAcceptedCommitteeLabel(row),
            "",
            String(row.name || "—"),
            String(row.phone || "—"),
            String(row.email || "—"),
            String(row.city || "—"),
            schoolName,
            String(row.grade || "—"),
            row.experience ? `${row.experience} konferans` : "0",
            awardsOrEvents,
            isRowAdmin ? "—" : committeeName(choices[0] || ""),
            isRowAdmin ? "—" : committeeName(choices[1] || ""),
            isRowAdmin ? "—" : committeeName(choices[2] || ""),
            String(row.address || "—"),
            String(row.motivation || "—"),
          ];
        });

        const ws = XLSX.utils.aoa_to_sheet([headers, ...dataRows]);
        ws["!cols"] = colWidthsConfig;
        return ws;
      };

      const isAcceptedOnlyExport =
        categoryLabel === "kabul-edilenler" ||
        targetRows.every((r) => r.status === "kabul");

      const sortedRows = isAcceptedOnlyExport
        ? [...targetRows].sort((a, b) => {
            const comCompare = getAcceptedCommitteeLabel(a).localeCompare(
              getAcceptedCommitteeLabel(b),
              "tr",
            );
            if (comCompare !== 0) return comCompare;
            return String(a.name ?? "").localeCompare(String(b.name ?? ""), "tr");
          })
        : targetRows;

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        wb,
        buildWorksheet(sortedRows),
        isAcceptedOnlyExport ? "Tüm Kabul Edilenler" : "Delege Başvuruları",
      );

      // Kabul edilenler çıktısında birden fazla komite/grup varsa komitelere ayrılmış sekmeler de ekle
      if (isAcceptedOnlyExport) {
        const groupSheets: { name: string; list: T[] }[] = [];
        for (const c of committees) {
          const committeeRows = sortedRows.filter(
            (r) =>
              getApplicantType(r) !== "admin" &&
              String(r.assignedCommittee ?? "") === c.id,
          );
          if (committeeRows.length > 0) {
            groupSheets.push({ name: c.name.slice(0, 31), list: committeeRows });
          }
        }

        const adminRows = sortedRows.filter((r) => getApplicantType(r) === "admin");
        if (adminRows.length > 0) {
          groupSheets.push({ name: "Admin Ekibi", list: adminRows });
        }

        const unassignedRows = sortedRows.filter(
          (r) =>
            getApplicantType(r) !== "admin" &&
            (!r.assignedCommittee || r.assignedCommittee === "Admin"),
        );
        if (unassignedRows.length > 0) {
          groupSheets.push({ name: "Komite Atanmamış", list: unassignedRows });
        }

        if (categoryLabel === "kabul-edilenler" || groupSheets.length > 1) {
          for (const sheet of groupSheets) {
            XLSX.utils.book_append_sheet(
              wb,
              buildWorksheet(sheet.list),
              sheet.name,
            );
          }
        }
      }

      XLSX.writeFile(wb, `${csvName}-${safeTag}-${dateStr}.xlsx`);
    } else {
      const headers = [
        "Sıra",
        "Kayıt Tarihi",
        "Durum",
        "Kurum Adı",
        "Yetkili Kişi",
        "Görev / Pozisyon",
        "E-posta",
        "Telefon",
        "Destek Biçimi",
        "Destek Alanları",
        "Mesaj",
      ];

      const dataRows = targetRows.map((row, i) => {
        const areas = Array.isArray(row.areas) ? (row.areas as string[]).join(", ") : "";
        return [
          i + 1,
          row.createdAt ? dateFormat.format(row.createdAt) : "—",
          STATUS_SHORT[row.status] || "Yeni",
          String(row.org || "—"),
          String(row.person || "—"),
          String(row.role || "—"),
          String(row.email || "—"),
          String(row.phone || "—"),
          String(row.kind || "—"),
          areas,
          String(row.message || "—"),
        ];
      });

      const ws = XLSX.utils.aoa_to_sheet([headers, ...dataRows]);
      ws["!cols"] = [
        { wch: 8 },
        { wch: 20 },
        { wch: 15 },
        { wch: 35 },
        { wch: 25 },
        { wch: 22 },
        { wch: 30 },
        { wch: 22 },
        { wch: 20 },
        { wch: 35 },
        { wch: 65 },
      ];

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Sponsorluk Başvuruları");
      XLSX.writeFile(wb, `${csvName}-${safeTag}-${dateStr}.xlsx`);
    }

    setExportMenuOpen(false);
    toast.success(`Excel (.xlsx) dosyası indirildi`, {
      description: `${targetRows.length} adet kayıt dışa aktarıldı.`,
    });
  }

  /**
   * YEDEK DÜZ METİN CSV ÇIKTISI (Noktalı Virgül + UTF-8 BOM)
   */
  function exportCleanCsv(targetRows: T[], categoryLabel: string) {
    if (targetRows.length === 0) {
      toast.error(`Dışa aktarılacak "${categoryLabel}" kaydı bulunamadı.`);
      return;
    }

    const clean = (val: unknown) => {
      if (val === null || val === undefined) return '""';
      let s = String(val);
      s = s.replace(/\r\n/g, " ").replace(/\n/g, " ").replace(/\r/g, " ");
      s = s.replace(/"/g, '""');
      return `"${s.trim()}"`;
    };

    let csvContent = "\uFEFF";

    if (isDelegate) {
      const headers = [
        "Sıra",
        "Başvuru Türü",
        "Kayıt Tarihi",
        "Durum",
        "Kabul Edilen Komite",
        "Ad Soyad",
        "Telefon",
        "E-posta",
        "Şehir",
        "Okul",
        "Sınıf",
        "Geçmiş Deneyim",
        "Varsa Ödüller",
        "1. Tercih Komite",
        "2. Tercih Komite",
        "3. Tercih Komite",
        "Açık Adres",
        "Motivasyon Metni",
      ];

      const lines = [headers.join(";")];

      targetRows.forEach((row, i) => {
        const choices = getRowChoices(row);
        const schoolName = getRowSchool(row);
        const rawType = getApplicantType(row);
        const roleLabel =
          rawType === "chair"
            ? "Chair"
            : rawType === "admin"
              ? "Admin"
              : "Delege";
        const isRowAdmin = rawType === "admin";

        const line = [
          i + 1,
          clean(roleLabel),
          row.createdAt ? dateFormat.format(row.createdAt) : "—",
          STATUS_SHORT[row.status] || "Yeni",
          clean(getAcceptedCommitteeLabel(row)),
          clean(row.name),
          clean(row.phone),
          clean(row.email),
          clean(row.city),
          clean(schoolName),
          clean(row.grade || "—"),
          clean(row.experience ? `${row.experience} konferans` : "0"),
          clean(row.pastConferencesAndAwards || row.awards || "—"),
          clean(isRowAdmin ? "—" : committeeName(choices[0] || "")),
          clean(isRowAdmin ? "—" : committeeName(choices[1] || "")),
          clean(isRowAdmin ? "—" : committeeName(choices[2] || "")),
          clean(row.address),
          clean(row.motivation),
        ];

        lines.push(line.join(";"));
      });

      csvContent += lines.join("\r\n");
    }

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const dateStr = new Date().toISOString().slice(0, 10);
    const safeTag = categoryLabel.toLocaleLowerCase("tr").replace(/[^a-z0-9]/g, "-");
    link.download = `${csvName}-${safeTag}-${dateStr}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setExportMenuOpen(false);
    toast.success(`CSV listesi indirildi!`, {
      description: `${targetRows.length} adet "${categoryLabel}" kaydı CSV formatında indirildi.`,
    });
  }

  return (
    <div className="space-y-5">
      {/* 1. ÜST İSTATİSTİK KARTLARI */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        <div
          onClick={() => setStatusFilter("hepsi")}
          className={cn(
            "cursor-pointer rounded-xl border p-4 transition-all duration-200",
            statusFilter === "hepsi"
              ? "border-accent bg-accent/10 shadow-sm"
              : "border-border bg-card/60 hover:bg-card hover:border-border/80",
          )}
        >
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[12px] font-medium uppercase tracking-wider">
              Toplam
            </span>
            <Users className="size-4" />
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {counts.hepsi}
          </div>
          <span className="mt-1 block text-[11px] text-muted-foreground">
            Tüm başvurular
          </span>
        </div>

        <div
          onClick={() => setStatusFilter("yeni")}
          className={cn(
            "cursor-pointer rounded-xl border p-4 transition-all duration-200",
            statusFilter === "yeni"
              ? "border-amber-500/50 bg-amber-500/10 shadow-sm"
              : "border-border bg-card/60 hover:bg-card hover:border-amber-500/30",
          )}
        >
          <div className="flex items-center justify-between text-amber-400">
            <span className="text-[12px] font-medium uppercase tracking-wider">
              İncelenecek
            </span>
            <Clock className="size-4" />
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-amber-400 sm:text-3xl">
            {counts.yeni}
          </div>
          <span className="mt-1 block text-[11px] text-muted-foreground">
            İnceleme bekliyor
          </span>
        </div>

        <div
          onClick={() => setStatusFilter("kabul")}
          className={cn(
            "cursor-pointer rounded-xl border p-4 transition-all duration-200",
            statusFilter === "kabul"
              ? "border-emerald-500/50 bg-emerald-500/10 shadow-sm"
              : "border-border bg-card/60 hover:bg-card hover:border-emerald-500/30",
          )}
        >
          <div className="flex items-center justify-between text-emerald-400">
            <span className="text-[12px] font-medium uppercase tracking-wider">
              Kabul
            </span>
            <CheckCircle2 className="size-4" />
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-emerald-400 sm:text-3xl">
            {counts.kabul}
          </div>
          <span className="mt-1 block text-[11px] text-muted-foreground">
            Komitelere kabul edilenler
          </span>
        </div>

        <div
          onClick={() => setStatusFilter("red")}
          className={cn(
            "cursor-pointer rounded-xl border p-4 transition-all duration-200",
            statusFilter === "red"
              ? "border-rose-500/50 bg-rose-500/10 shadow-sm"
              : "border-border bg-card/60 hover:bg-card hover:border-rose-500/30",
          )}
        >
          <div className="flex items-center justify-between text-rose-400">
            <span className="text-[12px] font-medium uppercase tracking-wider">
              Red
            </span>
            <XCircle className="size-4" />
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-rose-400 sm:text-3xl">
            {counts.red}
          </div>
          <span className="mt-1 block text-[11px] text-muted-foreground">
            Reddedilenler
          </span>
        </div>
      </div>

      {/* 1B. KOMİTELERE GÖRE KABUL DAĞILIMI (Delege sekmesi) */}
      {isDelegate && rows.length > 0 && (
        <div className="rounded-xl border border-border bg-card/60 p-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Komitelere Göre Kabul Edilenler (Filtrelemek için tıklayın)
            </span>
            {preferenceFilter === "kabul" && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("hepsi");
                  setPreferenceFilter("hepsi");
                  setCommitteeFilter("hepsi");
                }}
                className="text-[11.5px] font-medium text-accent hover:underline"
              >
                Komite kabul filtresini kaldır
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {committees.map((c) => {
              const cnt = committeeAcceptedCounts.countsById[c.id] ?? 0;
              const isActive =
                statusFilter === "kabul" &&
                preferenceFilter === "kabul" &&
                committeeFilter === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    if (isActive) {
                      setStatusFilter("hepsi");
                      setPreferenceFilter("hepsi");
                      setCommitteeFilter("hepsi");
                    } else {
                      setStatusFilter("kabul");
                      setPreferenceFilter("kabul");
                      setCommitteeFilter(c.id);
                    }
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[12px] font-medium transition-colors",
                    isActive
                      ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-300"
                      : cnt > 0
                        ? "border-emerald-500/25 bg-emerald-500/5 text-foreground hover:border-emerald-500/45 hover:bg-emerald-500/15"
                        : "border-border/70 bg-white/[0.02] text-muted-foreground hover:border-border hover:text-foreground",
                  )}
                >
                  <span>{c.name}</span>
                  <span
                    className={cn(
                      "tnum rounded px-1.5 py-0.2 text-[11px] font-bold",
                      cnt > 0
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-white/5 text-muted-foreground",
                    )}
                  >
                    {cnt}
                  </span>
                </button>
              );
            })}

            {committeeAcceptedCounts.adminAccepted > 0 && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("kabul");
                  setRoleFilter("admin");
                  setPreferenceFilter("hepsi");
                  setCommitteeFilter("hepsi");
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-2.5 py-1 text-[12px] font-medium text-foreground transition-colors hover:border-emerald-500/45 hover:bg-emerald-500/15"
              >
                <span>Admin</span>
                <span className="tnum rounded bg-emerald-500/20 px-1.5 py-0.2 text-[11px] font-bold text-emerald-300">
                  {committeeAcceptedCounts.adminAccepted}
                </span>
              </button>
            )}

            {committeeAcceptedCounts.unassignedAccepted > 0 && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("kabul");
                  setPreferenceFilter("hepsi");
                  setCommitteeFilter("hepsi");
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[12px] font-medium text-amber-300 transition-colors hover:bg-amber-500/20"
              >
                <span>Komite Seçilmemiş</span>
                <span className="tnum rounded bg-amber-500/20 px-1.5 py-0.2 text-[11px] font-bold">
                  {committeeAcceptedCounts.unassignedAccepted}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 2. ARAÇ ÇUBUĞU */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
        {/* Üst Filtre Satırı */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {/* Durum Butonları */}
            <div className="inline-flex rounded-lg border border-border bg-white/[0.03] p-1">
              {(["hepsi", "yeni", "kabul", "red"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors",
                    statusFilter === key
                      ? "bg-accent/20 text-accent shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {key === "hepsi" ? "Tümü" : STATUS_SHORT[key]}
                  <span className="ml-1.5 opacity-60">({counts[key]})</span>
                </button>
              ))}
            </div>

            {/* Başvuru Türü Filtresi (Delege, Chair, Admin) */}
            {isDelegate && (
              <div className="inline-flex rounded-lg border border-border bg-white/[0.03] p-1">
                {(["hepsi", "delege", "chair", "admin"] as const).map((rKey) => {
                  const count =
                    rKey === "hepsi"
                      ? rows.length
                      : rows.filter((r) => getApplicantType(r) === rKey).length;
                  return (
                    <button
                      key={rKey}
                      type="button"
                      onClick={() => setRoleFilter(rKey)}
                      className={cn(
                        "rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors",
                        roleFilter === rKey
                          ? "bg-accent/20 text-accent shadow-sm"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {rKey === "hepsi"
                        ? "Tüm Roller"
                        : rKey === "chair"
                          ? "Chair"
                          : rKey === "admin"
                            ? "Admin"
                            : "Delege"}
                      <span className="ml-1.5 opacity-60">({count})</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Karar Maili Filtresi (Gönderilenler / Gönderilmeyenler) */}
            <div className="inline-flex rounded-lg border border-border bg-white/[0.03] p-1">
              {(
                [
                  { id: "hepsi", label: "Tüm Mailler" },
                  { id: "gonderildi", label: "Gönderilenler" },
                  { id: "gonderilmedi", label: "Gönderilmeyenler" },
                ] as const
              ).map((m) => {
                const count =
                  m.id === "hepsi"
                    ? rows.length
                    : rows.filter((r) =>
                        m.id === "gonderildi"
                          ? Boolean(r.decisionEmailSent)
                          : !r.decisionEmailSent,
                      ).length;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMailFilter(m.id)}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors",
                      mailFilter === m.id
                        ? "bg-accent/20 text-accent shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {m.label}
                    <span className="ml-1.5 opacity-60">({count})</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Görünüm Değiştirici (Tablo / Kart) */}
          <div className="inline-flex items-center rounded-lg border border-border bg-white/[0.03] p-1">
            <button
              type="button"
              onClick={() => setViewMode("tablo")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12px] font-medium transition-colors",
                viewMode === "tablo"
                  ? "bg-accent/20 text-accent shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <List className="size-3.5" />
              <span>Tablo</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("kart")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12px] font-medium transition-colors",
                viewMode === "kart"
                  ? "bg-accent/20 text-accent shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <LayoutGrid className="size-3.5" />
              <span>Kartlar</span>
            </button>
          </div>
        </div>

        {/* İkinci Satır: 1/2/3. Tercih, Komite, Okul Filtreleri + Arama & İşlemler */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Komite, Tercih Sırası ve Okul Filtreleri */}
          {isDelegate ? (
            <div className="flex flex-wrap items-center gap-2">
              {/* Tercih Sırası (1/2/3. Tercih veya Kabul Edilen) */}
              <div className="inline-flex flex-wrap rounded-lg border border-border bg-white/[0.03] p-1">
                {(
                  [
                    { id: "hepsi", label: "Tüm Tercihler" },
                    { id: "1", label: "1. Tercih" },
                    { id: "2", label: "2. Tercih" },
                    { id: "3", label: "3. Tercih" },
                    { id: "kabul", label: "Kabul Edilen" },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPreferenceFilter(p.id)}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors",
                      preferenceFilter === p.id
                        ? p.id === "kabul"
                          ? "bg-emerald-500/20 text-emerald-300 shadow-sm"
                          : "bg-accent/20 text-accent shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {/* Komite Seçimi */}
              <select
                value={committeeFilter}
                onChange={(e) => setCommitteeFilter(e.target.value)}
                aria-label="Komiteye göre filtrele"
                className="h-9 rounded-lg border border-input bg-white/5 pl-3 pr-8 text-[12.5px] text-foreground outline-none transition-colors [color-scheme:dark] focus:border-ring"
              >
                <option value="hepsi">
                  Tüm Komiteler (
                  {
                    rows.filter((r) =>
                      matchesCommitteeAndPref(r, "hepsi", preferenceFilter),
                    ).length
                  }
                  )
                </option>
                {committees.map((c) => {
                  const comCount = rows.filter((r) =>
                    matchesCommitteeAndPref(r, c.id, preferenceFilter),
                  ).length;
                  return (
                    <option key={c.id} value={c.id}>
                      {c.name} ({comCount})
                    </option>
                  );
                })}
              </select>

              {/* Okul Filtresi */}
              <select
                value={schoolFilter}
                onChange={(e) => setSchoolFilter(e.target.value)}
                aria-label="Okula göre filtrele"
                className="h-9 max-w-[260px] rounded-lg border border-input bg-white/5 pl-3 pr-8 text-[12.5px] text-foreground outline-none transition-colors [color-scheme:dark] focus:border-ring"
              >
                <option value="hepsi">Tüm Okullar ({rows.length})</option>
                {schoolOptions.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label} ({opt.count})
                  </option>
                ))}
              </select>

              {/* Sıralama (Tarih / Deneyim) */}
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortMode)}
                aria-label="Sıralama ölçütü"
                className="h-9 rounded-lg border border-input bg-white/5 pl-3 pr-8 text-[12.5px] text-foreground outline-none transition-colors [color-scheme:dark] focus:border-ring"
              >
                <option value="date-desc">Sırala: Yeni → Eski</option>
                <option value="date-asc">Sırala: Eski → Yeni</option>
                <option value="exp-desc">Deneyim: Çok → Az</option>
                <option value="exp-asc">Deneyim: Az → Çok</option>
              </select>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-border bg-white/[0.03] px-2.5 text-[12px] text-muted-foreground transition-colors hover:border-accent/40 hover:text-foreground"
                >
                  <X className="size-3.5" />
                  <span>Temizle</span>
                </button>
              )}
            </div>
          ) : (
            <div />
          )}

          {/* Sağ: Arama, Sıfırlama, Excel, Mail ve Sil */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1 sm:w-56 sm:flex-none">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Ad, okul, şehir veya deneyim ara..."
                className="h-9.5 w-full rounded-lg border border-input bg-white/5 pl-9 pr-3 text-[13px] text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-ring focus:ring-2 focus:ring-ring/20"
              />
            </div>

            {viewMode === "tablo" && (
              <button
                type="button"
                onClick={resetWidths}
                title="Tablo sütun genişliklerini ferah varsayılana getir"
                className="inline-flex size-9.5 items-center justify-center rounded-lg border border-border bg-white/5 text-muted-foreground transition-colors hover:border-accent hover:text-foreground"
              >
                <RotateCcw className="size-3.5" />
              </button>
            )}

            {/* EXCEL / CSV İNDİRME DROPDOWN */}
            <div className="relative" ref={exportMenuRef}>
              <div className="inline-flex rounded-lg shadow-sm">
                <button
                  type="button"
                  onClick={() =>
                    exportExcelFile(
                      filtered,
                      !hasActiveFilters
                        ? "tum-basvurular"
                        : statusFilter === "kabul" &&
                            committeeFilter === "hepsi" &&
                            schoolFilter === "hepsi" &&
                            preferenceFilter === "hepsi" &&
                            roleFilter === "hepsi" &&
                            !search
                          ? "kabul-edilenler"
                          : "filtreli-liste",
                    )
                  }
                  disabled={filtered.length === 0}
                  title="Başvuruları Excel (.xlsx) olarak indir"
                  className="inline-flex h-9.5 items-center gap-2 rounded-l-lg bg-emerald-600 px-3.5 text-[13px] font-semibold text-white transition-all hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <FileSpreadsheet className="size-4" />
                  <span>Excel İndir</span>
                  <span className="rounded bg-black/20 px-1.5 py-0.5 text-[11px] font-bold">
                    {filtered.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setExportMenuOpen((prev) => !prev)}
                  disabled={rows.length === 0}
                  title="Kabul, red veya tüm başvurular için Excel seçenekleri"
                  className="inline-flex h-9.5 items-center justify-center rounded-r-lg border-l border-emerald-700 bg-emerald-600 px-2 text-white transition-all hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronDown className="size-4" />
                </button>
              </div>

              {exportMenuOpen && (
                <div className="absolute right-0 top-full z-50 mt-1.5 w-80 rounded-xl border border-border bg-card p-2 shadow-2xl animate-in fade-in zoom-in-95 duration-150">
                  <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Excel (.xlsx) Olarak İndir
                  </div>

                  <div className="mt-1 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => exportExcelFile(rows, "tum-basvurular")}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12.5px] font-medium text-foreground transition-colors hover:bg-white/6"
                    >
                      <span className="flex items-center gap-2">
                        <Users className="size-3.5 text-accent" />
                        Tüm Başvurular (.xlsx)
                      </span>
                      <span className="tnum rounded bg-white/10 px-1.5 py-0.5 text-[11px] text-muted-foreground">
                        {counts.hepsi}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        exportExcelFile(
                          rows.filter((r) => r.status === "kabul"),
                          "kabul-edilenler",
                        )
                      }
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12.5px] font-medium text-emerald-400 transition-colors hover:bg-emerald-500/10"
                    >
                      <div>
                        <span className="flex items-center gap-2">
                          <CheckCircle2 className="size-3.5 text-emerald-400" />
                          Kabul Edilenler (.xlsx)
                        </span>
                        {isDelegate && (
                          <span className="ml-5.5 block text-[10.5px] font-normal text-emerald-400/75">
                            Komitelere ayrılmış ayrı sayfalarla
                          </span>
                        )}
                      </div>
                      <span className="tnum rounded bg-emerald-500/20 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                        {counts.kabul}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        exportExcelFile(
                          rows.filter((r) => r.status === "yeni"),
                          "incelenecek-yeni",
                        )
                      }
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12.5px] font-medium text-amber-400 transition-colors hover:bg-amber-500/10"
                    >
                      <span className="flex items-center gap-2">
                        <Clock className="size-3.5 text-amber-400" />
                        İncelenecekler (Yeni) (.xlsx)
                      </span>
                      <span className="tnum rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-semibold text-amber-300">
                        {counts.yeni}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        exportExcelFile(
                          rows.filter((r) => r.status === "red"),
                          "reddedilenler",
                        )
                      }
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12.5px] font-medium text-rose-400 transition-colors hover:bg-rose-500/10"
                    >
                      <span className="flex items-center gap-2">
                        <XCircle className="size-3.5 text-rose-400" />
                        Reddedilenler (.xlsx)
                      </span>
                      <span className="tnum rounded bg-rose-500/20 px-1.5 py-0.5 text-[11px] font-semibold text-rose-300">
                        {counts.red}
                      </span>
                    </button>

                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={() =>
                          exportExcelFile(filtered, "mevcut-filtrelenmis-liste")
                        }
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12.5px] font-medium text-foreground transition-colors hover:bg-white/6"
                      >
                        <span className="flex items-center gap-2">
                          <Filter className="size-3.5 text-accent" />
                          Mevcut Filtreli Liste (.xlsx)
                        </span>
                        <span className="tnum rounded bg-white/10 px-1.5 py-0.5 text-[11px] font-semibold text-accent">
                          {filtered.length}
                        </span>
                      </button>
                    )}
                  </div>

                  <div className="mt-2 border-t border-border pt-1.5">
                    <div className="px-2 py-0.5 text-[10.5px] font-medium uppercase tracking-wider text-muted-foreground/70">
                      Alternatif Format
                    </div>
                    <button
                      type="button"
                      onClick={() => exportCleanCsv(filtered, "csv-liste")}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] text-muted-foreground transition-colors hover:bg-white/6 hover:text-foreground"
                    >
                      <span className="flex items-center gap-2">
                        <Download className="size-3.5" />
                        Düz Metin (.csv) İndir
                      </span>
                      <span className="tnum text-[11px]">{filtered.length}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {isDelegate && rows.length > 0 && (
              <>
                <button
                  type="button"
                  disabled={bulkQueue.kabul.length === 0}
                  onClick={() => openBulkModal("kabul")}
                  title={
                    bulkQueue.kabul.length === 0
                      ? "Durumu kabul olan ve henüz mail gönderilmemiş aday yok"
                      : "Yalnızca durumu kabul olan adaylara kabul maili gönder"
                  }
                  className="inline-flex h-9.5 items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 text-[12.5px] font-semibold text-emerald-400 transition-colors hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <CheckCircle2 className="size-3.5" />
                  <span className="hidden sm:inline">
                    Kabul maili ({bulkQueue.kabul.length})
                  </span>
                  <span className="sm:hidden">Kabul ({bulkQueue.kabul.length})</span>
                </button>
                <button
                  type="button"
                  disabled={bulkQueue.red.length === 0}
                  onClick={() => openBulkModal("red")}
                  title={
                    bulkQueue.red.length === 0
                      ? "Durumu red olan ve henüz mail gönderilmemiş aday yok"
                      : "Yalnızca durumu red olan adaylara red maili gönder"
                  }
                  className="inline-flex h-9.5 items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 text-[12.5px] font-semibold text-rose-400 transition-colors hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <XCircle className="size-3.5" />
                  <span className="hidden sm:inline">
                    Red maili ({bulkQueue.red.length})
                  </span>
                  <span className="sm:hidden">Red ({bulkQueue.red.length})</span>
                </button>
              </>
            )}

            {filtered.length > 0 && (
              <button
                type="button"
                onClick={deleteAllSubmissions}
                title="Gösterilen başvuruları kalıcı olarak sil"
                className="inline-flex h-9.5 items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 text-[12.5px] font-semibold text-rose-400 transition-colors hover:bg-rose-500/20"
              >
                <Trash2 className="size-3.5" />
                <span className="hidden sm:inline">
                  {filtered.length === rows.length
                    ? "Tümünü Sil"
                    : `Filtrelenenleri Sil (${filtered.length})`}
                </span>
                <span className="sm:hidden">Sil</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 3. ANA LİSTE (TABLO VEYA KART GÖRÜNÜMÜ) */}
      {loading ? (
        <div className="flex h-56 flex-col items-center justify-center gap-3 rounded-xl border border-border bg-card shadow-sm">
          <div className="size-6 animate-spin rounded-full border-2 border-border border-t-accent" />
          <span className="text-[13px] text-muted-foreground">
            Başvurular yükleniyor…
          </span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-12 text-center shadow-sm">
          <p className="text-[14px] text-muted-foreground">
            {rows.length === 0
              ? emptyLabel
              : "Arama veya filtre kriterlerinize uyan başvuru bulunamadı."}
          </p>
          {rows.length > 0 && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="mt-3 text-[13px] text-accent hover:underline"
            >
              Filtreleri temizle
            </button>
          )}
        </div>
      ) : viewMode === "kart" ? (
        /* KART GÖRÜNÜMÜ */
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((row, index) => {
            const rawType = getApplicantType(row);
            const isRowAdmin = rawType === "admin";
            const choices = getRowChoices(row);
            const schoolName = getRowSchool(row);
            const exp = String(row.experience ?? "0");
            const pastExp = getRowPastExperience(row);
            const acceptedLabel = getAcceptedCommitteeLabel(row);

            return (
              <div
                key={row.id}
                onClick={() => openDetailModal(row)}
                className="group flex cursor-pointer flex-col justify-between rounded-xl border border-border bg-card p-4 shadow-sm transition-all hover:border-accent/40 hover:bg-card/90"
              >
                <div className="space-y-3">
                  {/* Üst: Sıra + Rol + Durum */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="tnum text-[11px] text-muted-foreground">
                          #{index + 1}
                        </span>
                        {isDelegate && (
                          <span
                            className={cn(
                              "rounded border px-1.5 py-0.5 text-[10px] font-bold",
                              rawType === "chair"
                                ? "border-amber-500/30 bg-amber-500/15 text-amber-400"
                                : rawType === "admin"
                                  ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-400"
                                  : "border-blue-500/30 bg-blue-500/15 text-blue-400",
                            )}
                          >
                            {rawType.toUpperCase()}
                          </span>
                        )}
                        <span
                          className={cn(
                            "rounded border px-2 py-0.5 text-[10.5px] font-semibold",
                            STATUS_BADGE[row.status],
                          )}
                        >
                          {row.status === "kabul" && isDelegate
                            ? `Kabul · ${acceptedLabel}`
                            : STATUS_SHORT[row.status]}
                        </span>
                      </div>

                      <h4 className="mt-1.5 truncate text-[15px] font-bold text-foreground">
                        {String(row.name ?? row.person ?? "—")}
                      </h4>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted-foreground">
                        <span>
                          {row.createdAt ? dateOnlyFormat.format(row.createdAt) : "—"}
                        </span>
                        <span>•</span>
                        <span>{String(row.phone ?? "—")}</span>
                      </div>
                    </div>
                  </div>

                  {/* Okul & Şehir */}
                  <div className="flex items-start gap-2 rounded-lg border border-border/60 bg-white/[0.02] px-3 py-2 text-[12px]">
                    <GraduationCap className="mt-0.5 size-3.5 shrink-0 text-accent" />
                    <div className="min-w-0">
                      <div className="truncate font-medium text-foreground" title={schoolName}>
                        {schoolName}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {String(row.city ?? row.org ?? "")}
                        {row.grade ? ` • ${row.grade}` : ""}
                      </div>
                    </div>
                  </div>

                  {/* DENEYİM KART KUTUSU (Doğrudan görünür) */}
                  {isDelegate && (
                    <div className="rounded-lg border border-border/70 bg-white/[0.025] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          <Award className="size-3 text-accent" />
                          Deneyim
                        </span>
                        <span
                          className={cn(
                            "rounded border px-2 py-0.5 text-[11px] font-semibold",
                            getExperienceBadgeStyle(exp),
                          )}
                        >
                          {exp === "0" ? "İlk Deneyim (0)" : `${exp} Konferans`}
                        </span>
                      </div>
                      <p className="mt-1.5 whitespace-pre-wrap break-words text-[12px] leading-relaxed text-foreground/90">
                        {pastExp || "Deneyim detayı belirtilmemiş."}
                      </p>
                    </div>
                  )}

                  {/* Komite Tercihleri */}
                  {isDelegate && (
                    <div className="space-y-1">
                      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {isRowAdmin ? "Görev Alanı" : "Komite Tercihleri"}
                      </div>
                      {isRowAdmin ? (
                        <span className="inline-block rounded border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[11.5px] text-emerald-300">
                          İdari Ekip (Admin)
                        </span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {choices.map((cId, idx) => {
                            const isAcceptedToThis =
                              row.status === "kabul" &&
                              String(row.assignedCommittee ?? "") === cId;
                            return (
                              <span
                                key={`${row.id}-${cId}-${idx}`}
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium",
                                  isAcceptedToThis
                                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                                    : idx === 0
                                      ? "border-accent/30 bg-accent/10 text-accent"
                                      : "border-border bg-white/[0.03] text-muted-foreground",
                                )}
                              >
                                <span className="opacity-70">{idx + 1}.</span>
                                <span>{committeeName(cId)}</span>
                                {isAcceptedToThis && <Check className="size-3" />}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Alt İşlem Çubuğu */}
                <div
                  className="mt-4 flex items-center justify-between gap-2 border-t border-border/60 pt-3"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="inline-flex items-center gap-1">
                    {(["yeni", "kabul", "red"] as const).map((status) => (
                      <button
                        key={status}
                        type="button"
                        onClick={() => setStatus(row.id, status, row)}
                        className={cn(
                          "rounded px-2 py-1 text-[11px] font-medium transition-colors",
                          row.status === status
                            ? STATUS_BADGE[status]
                            : "text-muted-foreground/60 hover:bg-white/5 hover:text-foreground",
                        )}
                      >
                        {status === "kabul" && isDelegate && !isRowAdmin
                          ? "Komiteye Kabul"
                          : STATUS_SHORT[status]}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {!Boolean(row.decisionEmailSent) && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEmailFor(row, "kabul");
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11.5px] font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/25"
                      >
                        <Mail className="size-3" />
                        Kabul maili
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openDetailModal(row)}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-white/5 px-2.5 py-1 text-[11.5px] text-muted-foreground transition-colors hover:border-accent hover:text-accent"
                    >
                      İncele
                      <ChevronRight className="size-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        deleteSubmission(
                          row.id,
                          String(row.name ?? row.person ?? ""),
                        )
                      }
                      title="Başvuruyu kalıcı olarak sil"
                      className="inline-flex size-7 items-center justify-center rounded-md border border-border bg-white/5 text-muted-foreground transition-colors hover:border-rose-500 hover:bg-rose-500/10 hover:text-rose-400"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* TABLO GÖRÜNÜMÜ */
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-border bg-white/[0.02]">
                  <th
                    style={{ width: colWidths.index }}
                    className="relative select-none px-2.5 py-3.5 text-center text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                  >
                    #
                    <div
                      onMouseDown={(e) => startResizing("index", e)}
                      title="Sütunu genişletmek için sürükleyin"
                      className="absolute right-0 top-0 h-full w-2 cursor-col-resize hover:bg-accent/40"
                    />
                  </th>

                  <th
                    style={{ width: colWidths.name }}
                    className="relative select-none px-3 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                  >
                    Ad Soyad
                    <div
                      onMouseDown={(e) => startResizing("name", e)}
                      title="Sütunu genişletmek için sürükleyin"
                      className="absolute right-0 top-0 h-full w-2 cursor-col-resize hover:bg-accent/40"
                    />
                  </th>

                  <th
                    style={{ width: colWidths.school }}
                    className="relative select-none px-3 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                  >
                    Okul / Şehir
                    <div
                      onMouseDown={(e) => startResizing("school", e)}
                      title="Sütunu genişletmek için sürükleyin"
                      className="absolute right-0 top-0 h-full w-2 cursor-col-resize hover:bg-accent/40"
                    />
                  </th>

                  {isDelegate && (
                    <th
                      style={{ width: colWidths.experience }}
                      className="relative select-none px-3 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setSortBy((prev) =>
                            prev === "exp-desc"
                              ? "exp-asc"
                              : prev === "exp-asc"
                                ? "date-desc"
                                : "exp-desc",
                          )
                        }
                        title="Deneyime göre sıralamak için tıklayın"
                        className={cn(
                          "inline-flex items-center gap-1.5 uppercase tracking-wider transition-colors hover:text-foreground",
                          (sortBy === "exp-desc" || sortBy === "exp-asc") &&
                            "text-accent",
                        )}
                      >
                        <span>Deneyim & Ödüller</span>
                        {sortBy === "exp-desc" ? (
                          <ArrowDown className="size-3.5" />
                        ) : sortBy === "exp-asc" ? (
                          <ArrowUp className="size-3.5" />
                        ) : (
                          <ArrowUpDown className="size-3.5 opacity-60" />
                        )}
                      </button>
                      <div
                        onMouseDown={(e) => startResizing("experience", e)}
                        title="Sütunu genişletmek için sürükleyin"
                        className="absolute right-0 top-0 h-full w-2 cursor-col-resize hover:bg-accent/40"
                      />
                    </th>
                  )}

                  {isDelegate && (
                    <th
                      style={{ width: colWidths.committee }}
                      className="relative select-none px-3 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                    >
                      Komite Tercihleri
                      <div
                        onMouseDown={(e) => startResizing("committee", e)}
                        title="Sütunu genişletmek için sürükleyin"
                        className="absolute right-0 top-0 h-full w-2 cursor-col-resize hover:bg-accent/40"
                      />
                    </th>
                  )}

                  <th
                    style={{ width: colWidths.phone }}
                    className="relative select-none px-3 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                  >
                    Telefon
                    <div
                      onMouseDown={(e) => startResizing("phone", e)}
                      title="Sütunu genişletmek için sürükleyin"
                      className="absolute right-0 top-0 h-full w-2 cursor-col-resize hover:bg-accent/40"
                    />
                  </th>

                  <th
                    style={{ width: colWidths.status }}
                    className="relative select-none px-3 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                  >
                    {isDelegate ? "Durum & Komite" : "Durum"}
                    <div
                      onMouseDown={(e) => startResizing("status", e)}
                      title="Sütunu genişletmek için sürükleyin"
                      className="absolute right-0 top-0 h-full w-2 cursor-col-resize hover:bg-accent/40"
                    />
                  </th>

                  <th
                    style={{ width: colWidths.actions }}
                    className="select-none px-3 py-3.5 text-right text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
                  >
                    İşlem
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-border/60">
                {filtered.map((row, index) => {
                  const rawType = getApplicantType(row);
                  const isRowAdmin = rawType === "admin";
                  const choices = getRowChoices(row);
                  const schoolName = getRowSchool(row);
                  const exp = String(row.experience ?? "0");
                  const pastExp = getRowPastExperience(row);
                  const assignedCom = String(row.assignedCommittee ?? "").trim();

                  // Hangi tercih sırası öncelikli vurgulanacak?
                  const primaryChoiceIdx =
                    preferenceFilter === "2"
                      ? 1
                      : preferenceFilter === "3"
                        ? 2
                        : 0;
                  const primaryChoice = choices[primaryChoiceIdx];

                  return (
                    <tr
                      key={row.id}
                      onClick={() => openDetailModal(row)}
                      className="group cursor-pointer transition-colors hover:bg-white/[0.04]"
                    >
                      {/* Sıra No */}
                      <td
                        style={{ width: colWidths.index }}
                        className="tnum px-2.5 py-4 align-top text-center text-[12px] text-muted-foreground"
                      >
                        {index + 1}
                      </td>

                      {/* Ad Soyad */}
                      <td
                        style={{ width: colWidths.name }}
                        className="px-3 py-4 align-top"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isDelegate && (
                            <span
                              className={cn(
                                "shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold",
                                rawType === "chair"
                                  ? "border-amber-500/30 bg-amber-500/15 text-amber-400"
                                  : rawType === "admin"
                                    ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-400"
                                    : "border-blue-500/30 bg-blue-500/15 text-blue-400",
                              )}
                            >
                              {rawType.toUpperCase()}
                            </span>
                          )}
                          <span className="break-words text-[13.5px] font-semibold text-foreground">
                            {String(row.name ?? row.person ?? "—")}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted-foreground">
                          <span>
                            {row.createdAt
                              ? dateOnlyFormat.format(row.createdAt)
                              : "—"}
                          </span>
                          {Boolean(row.decisionEmailSent) && (
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 rounded border px-1.5 py-0.2 text-[10px] font-semibold",
                                row.decisionEmailType === "kabul"
                                  ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-400"
                                  : "border-rose-500/30 bg-rose-500/15 text-rose-400",
                              )}
                              title={
                                row.decisionEmailType === "kabul"
                                  ? "Kabul e-postası adaya iletildi"
                                  : "Red e-postası adaya iletildi"
                              }
                            >
                              <Mail className="size-2.5" />
                              {row.decisionEmailType === "kabul"
                                ? "Kabul Maili"
                                : "Red Maili"}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Okul / Şehir */}
                      <td
                        style={{ width: colWidths.school }}
                        className="px-3 py-4 align-top"
                      >
                        <div className="whitespace-normal break-words text-[13px] font-medium leading-snug text-foreground">
                          {schoolName}
                        </div>
                        <div className="mt-1 text-[11.5px] text-muted-foreground">
                          {String(row.city ?? row.org ?? "")}
                          {row.grade ? ` • ${row.grade}` : ""}
                        </div>
                      </td>

                      {/* Deneyim & Ödüller (Doğrudan görünür, kesilmeden) */}
                      {isDelegate && (
                        <td
                          style={{ width: colWidths.experience }}
                          className="px-3 py-4 align-top"
                        >
                          <div className="rounded-lg border border-border/60 bg-white/[0.02] px-2.5 py-2">
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 rounded border px-1.5 py-0.2 text-[10.5px] font-semibold",
                                getExperienceBadgeStyle(exp),
                              )}
                            >
                              <Award className="size-2.5" />
                              {exp === "0" ? "İlk Deneyim (0)" : `${exp} Konferans`}
                            </span>
                            {pastExp && pastExp !== "Yok (İlk deneyimim)" ? (
                              <p className="mt-1.5 whitespace-pre-wrap break-words text-[11.5px] leading-relaxed text-foreground/85">
                                {pastExp}
                              </p>
                            ) : (
                              <p className="mt-1.5 text-[11px] text-muted-foreground/60">
                                {pastExp || "Deneyim kaydı yok"}
                              </p>
                            )}
                          </div>
                        </td>
                      )}

                      {/* Komite Tercihleri */}
                      {isDelegate && (
                        <td
                          style={{ width: colWidths.committee }}
                          className="px-3 py-4 align-top"
                        >
                          {isRowAdmin ? (
                            <span className="text-[12px] text-muted-foreground/70">
                              Admin (İdari Ekip)
                            </span>
                          ) : choices.length === 0 ? (
                            <span className="text-[12px] text-muted-foreground/60">
                              —
                            </span>
                          ) : (
                            <div className="space-y-1.5">
                              {primaryChoice && (
                                <span className="inline-flex items-center gap-1 rounded-md border border-accent/25 bg-accent/10 px-2 py-0.5 text-[11.5px] font-medium text-accent">
                                  <span className="opacity-75">
                                    {primaryChoiceIdx + 1}.
                                  </span>
                                  <span>{committeeName(primaryChoice)}</span>
                                </span>
                              )}
                              <div className="flex flex-col gap-0.5 text-[11px] leading-snug text-muted-foreground">
                                {choices.map((c, idx) => (
                                  <span key={`${row.id}-ch-${idx}`}>
                                    {idx + 1}. {committeeName(c)}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                        </td>
                      )}

                      {/* Telefon */}
                      <td
                        style={{ width: colWidths.phone }}
                        className="tnum whitespace-nowrap px-3 py-4 align-top text-[12.5px] text-muted-foreground"
                      >
                        {String(row.phone ?? "—")}
                      </td>

                      {/* Durum Değiştirici + Atanan Komite */}
                      <td
                        style={{ width: colWidths.status }}
                        className="px-3 py-4 align-top"
                      >
                        <div
                          className="space-y-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1">
                            {(["yeni", "kabul", "red"] as const).map((status) => (
                              <button
                                key={status}
                                type="button"
                                onClick={() => setStatus(row.id, status, row)}
                                className={cn(
                                  "rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
                                  row.status === status
                                    ? STATUS_BADGE[status]
                                    : "text-muted-foreground/45 hover:bg-white/5 hover:text-foreground",
                                )}
                              >
                                {STATUS_SHORT[status]}
                              </button>
                            ))}
                          </div>

                          {isDelegate && row.status === "kabul" && (
                            <div>
                              {isRowAdmin ? (
                                <span className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-300">
                                  <Check className="size-2.5" />
                                  Admin Ekibi
                                </span>
                              ) : assignedCom && assignedCom !== "Admin" ? (
                                <button
                                  type="button"
                                  onClick={() => openAcceptModal(row)}
                                  title="Kabul edilen komiteyi değiştirmek için tıklayın"
                                  className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-left text-[10.5px] font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/25"
                                >
                                  <Check className="size-2.5 shrink-0" />
                                  <span>{committeeName(assignedCom)}</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openAcceptModal(row)}
                                  className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-amber-300 transition-colors hover:bg-amber-500/25"
                                >
                                  Komite seç
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* İşlem Butonları */}
                      <td
                        style={{ width: colWidths.actions }}
                        className="px-3 py-4 align-top text-right"
                      >
                        <div className="flex items-center justify-end gap-1.5">
                          {!Boolean(row.decisionEmailSent) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEmailFor(row, "kabul");
                              }}
                              title="Profil açmadan kabul maili gönder"
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11.5px] font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/25"
                            >
                              <Mail className="size-3" />
                              Kabul maili
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openDetailModal(row);
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-border bg-white/5 px-2.5 py-1 text-[11.5px] text-muted-foreground transition-colors hover:border-accent hover:text-accent"
                          >
                            İncele
                            <ChevronRight className="size-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteSubmission(
                                row.id,
                                String(row.name ?? row.person ?? ""),
                              );
                            }}
                            title="Başvuruyu kalıcı olarak sil"
                            className="inline-flex size-7 items-center justify-center rounded-md border border-border bg-white/5 text-muted-foreground transition-colors hover:border-rose-500 hover:bg-rose-500/10 hover:text-rose-400"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3B. HIZLI KOMİTE SEÇEREK KABUL ETME MODALI */}
      {acceptModalRow && (
        <div
          className="fixed inset-0 z-[55] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => setAcceptModalRow(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3.5">
              <div>
                <h3 className="text-base font-bold text-foreground">
                  Komite Seçerek Kabul Et
                </h3>
                <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                  <strong className="text-foreground">
                    {String(acceptModalRow.name ?? acceptModalRow.person ?? "")}
                  </strong>{" "}
                  · {getApplicantType(acceptModalRow).toUpperCase()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAcceptModalRow(null)}
                className="rounded-lg border border-border p-1.5 text-muted-foreground transition-colors hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {/* Tercihlerden Hızlı Seçim */}
              {getRowChoices(acceptModalRow).length > 0 && (
                <div>
                  <div className="text-[11.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Adayın Komite Tercihleri
                  </div>
                  <div className="mt-2 grid gap-1.5">
                    {getRowChoices(acceptModalRow).map((cId, idx) => {
                      const selected = acceptModalCommittee === cId;
                      return (
                        <button
                          key={cId}
                          type="button"
                          onClick={() => setAcceptModalCommittee(cId)}
                          className={cn(
                            "flex items-center justify-between rounded-lg border px-3 py-2 text-left text-[13px] font-medium transition-colors",
                            selected
                              ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300"
                              : "border-border bg-white/[0.02] text-foreground hover:border-accent/40 hover:bg-white/[0.05]",
                          )}
                        >
                          <span>
                            <span className="mr-1.5 text-[11.5px] text-muted-foreground">
                              {idx + 1}. Tercih:
                            </span>
                            {committeeName(cId)}
                          </span>
                          {selected && <Check className="size-4 text-emerald-400" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Tüm Komitelerden Seç */}
              <div>
                <label className="text-[11.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Veya Tüm Komitelerden Seçin
                </label>
                <select
                  value={acceptModalCommittee}
                  onChange={(e) => setAcceptModalCommittee(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-input bg-white/5 px-3 text-[13px] text-foreground outline-none [color-scheme:dark] focus:border-ring"
                >
                  <option value="">— Kabul edilecek komiteyi seçin —</option>
                  {committees.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between gap-2 border-t border-border pt-4">
              <button
                type="button"
                onClick={() => {
                  const row = acceptModalRow;
                  setAcceptModalRow(null);
                  openDetailModal(row);
                }}
                className="rounded-lg border border-border px-3 py-2 text-[12.5px] font-medium text-muted-foreground hover:text-foreground"
              >
                Detayları Gör
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAcceptModalRow(null)}
                  className="rounded-lg border border-border px-3 py-2 text-[12.5px] font-medium text-muted-foreground hover:text-foreground"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  disabled={!acceptModalCommittee}
                  onClick={() =>
                    acceptWithCommittee(acceptModalRow, acceptModalCommittee)
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-[12.5px] font-semibold text-white transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <CheckCircle2 className="size-3.5" />
                  <span>
                    {acceptModalCommittee
                      ? `${committeeName(acceptModalCommittee)} Kabul Et`
                      : "Komite Seçin"}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. TOPLU KARAR E-POSTASI MODALI */}
      {bulkOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => {
            if (!bulkRunning) setBulkDecision(null);
          }}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold text-foreground">
                  {bulkDecision === "kabul"
                    ? "Kabul edilenlere e-posta"
                    : "Reddedilenlere e-posta"}
                </h3>
                <p className="mt-1 text-[12.5px] text-muted-foreground">
                  {bulkDecision === "kabul"
                    ? "Yalnızca durumu kabul olan ve daha önce kabul maili almamış adaylara gönderilir."
                    : "Yalnızca durumu red olan ve daha önce red maili almamış adaylara gönderilir."}
                </p>
              </div>
              {!bulkRunning && (
                <button
                  type="button"
                  onClick={() => setBulkDecision(null)}
                  className="rounded-lg border border-border p-1.5 text-muted-foreground transition-colors hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>

            {bulkProgress.total === 0 && (
              <>
                <div className="mt-4 rounded-lg border border-border bg-white/[0.02] p-3">
                  <div className="flex items-baseline justify-between">
                    <span className="text-[12.5px] text-muted-foreground">
                      Seçili alıcı
                    </span>
                    <span className="tnum text-lg font-bold text-foreground">
                      {bulkTargets.length}
                    </span>
                  </div>
                  {bulkCandidates.length > 0 && (
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11.5px] text-muted-foreground">
                      <span>{bulkCandidates.length} uygun aday</span>
                      <span className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={selectAllBulkRows}
                          disabled={bulkRunning}
                          className="text-accent hover:underline disabled:opacity-40"
                        >
                          Tümünü seç
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setBulkSelected(new Set());
                            setBulkConfirmed(false);
                          }}
                          disabled={bulkRunning}
                          className="hover:underline disabled:opacity-40"
                        >
                          Temizle
                        </button>
                      </span>
                    </div>
                  )}
                  {bulkSchoolGroups.length > 0 && (
                    <div className="mt-2 border-t border-border pt-2">
                      <label className="block text-[11px] font-medium text-muted-foreground">
                        Okul
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-medium text-muted-foreground">
                            Okul
                          </label>
                          <select
                            value={bulkSchoolFilter}
                            onChange={(e) => {
                              setBulkSchoolFilter(e.target.value);
                              setBulkSelected(null);
                              setBulkConfirmed(false);
                            }}
                            disabled={bulkRunning}
                            className="mt-1 h-8 w-full rounded-lg border border-input bg-white/5 px-2 text-[12px] [color-scheme:dark] outline-none focus:border-accent"
                          >
                            <option value="all">
                              Tüm okullar ({bulkQueueForDecision.length})
                            </option>
                            <option value="other">
                              Atatürk Lisesi hariç ({bulkOtherCount})
                            </option>
                            {bulkSchoolGroups.map((group) => (
                              <option key={group.name} value={group.name}>
                                {group.name} ({group.count})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-muted-foreground">
                            Rol
                          </label>
                          <select
                            value={bulkRoleFilter}
                            onChange={(e) => {
                              setBulkRoleFilter(
                                e.target.value as
                                  | "all"
                                  | "delege"
                                  | "chair"
                                  | "admin",
                              );
                              setBulkSelected(null);
                              setBulkConfirmed(false);
                            }}
                            disabled={bulkRunning}
                            className="mt-1 h-8 w-full rounded-lg border border-input bg-white/5 px-2 text-[12px] [color-scheme:dark] outline-none focus:border-accent"
                          >
                            <option value="all">
                              Tümü ({bulkSchoolCandidates.length})
                            </option>
                            {bulkRoleGroups.map((group) => (
                              <option key={group.role} value={group.role}>
                                {group.label} ({group.count})
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      {bulkSchoolFilter !== "all" &&
                        bulkSchoolFilter !== "other" && (
                          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                            {isAtaturkLisesi(bulkSchoolFilter)
                              ? "Bu grupta ücret 12 / F sınıfından Ceylin İmdat'a teslim edilir, IBAN gönderilmez."
                              : "Bu grupta ödeme için IBAN ve havale açıklaması gönderilir."}
                          </p>
                        )}
                    </div>
                  )}
                  {bulkCandidates.length > 0 && (
                    <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto border-t border-border pt-2">
                      {bulkCandidates.map((row) => {
                        const checked =
                          bulkSelected === null || bulkSelected.has(row.id);
                        const rowNote = bulkRowNotes[row.id] ?? "";
                        const noteOpen = bulkNoteRowId === row.id;
                        return (
                          <li key={row.id}>
                            <div className="flex items-start gap-1">
                            <label className="flex flex-1 cursor-pointer items-start gap-2 rounded px-1 py-1 text-[12px] text-muted-foreground transition-colors hover:bg-white/[0.04]">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleBulkRow(row.id)}
                                disabled={bulkRunning}
                                className={cn(
                                  "mt-0.5 size-3.5 shrink-0",
                                  bulkDecision === "kabul"
                                    ? "accent-emerald-500"
                                    : "accent-rose-500",
                                )}
                              />
                              <span className="min-w-0">
                                <span className="text-foreground/90">
                                  {String(row.name ?? row.person ?? "İsimsiz")}
                                </span>
                                {" · "}
                                <input
                                  type="text"
                                  value={bulkRowEmails[row.id] ?? String(row.email ?? "")}
                                  onChange={(e) =>
                                    setBulkRowEmails((prev) => ({
                                      ...prev,
                                      [row.id]: e.target.value,
                                    }))
                                  }
                                  disabled={bulkRunning}
                                  spellCheck={false}
                                  title="Yanlış yazılmışsa düzelt: mail bu adrese gider ve kayda yazılır."
                                  className={cn(
                                    "block w-full min-w-0 rounded border border-transparent bg-transparent px-1 py-0.5 text-[12px] break-all outline-none hover:border-border focus:border-accent",
                                    bulkRowEmails[row.id] !== undefined &&
                                      bulkRowEmails[row.id] !== String(row.email ?? "")
                                      ? "text-amber-400"
                                      : "text-muted-foreground",
                                  )}
                                />
                                <span className="block truncate text-[11px] text-muted-foreground/80">
                                  {ROLE_LABEL[getApplicantType(row)]} ·{" "}
                                  {bulkRowSchool(row)}
                                </span>
                                {bulkDecision === "kabul" && (
                                  <span className="block text-[11px] text-emerald-400">
                                    {getAcceptedCommitteeLabel(row)}
                                  </span>
                                )}
                              </span>
                            </label>
                            <button
                              type="button"
                              onClick={() => setBulkNoteRowId(noteOpen ? null : row.id)}
                              disabled={bulkRunning}
                              title="Bu kişinin mailine özel not ekle"
                              className={cn(
                                "mt-0.5 shrink-0 rounded p-1 transition-colors hover:text-foreground disabled:opacity-40",
                                rowNote ? "text-amber-400" : "text-muted-foreground",
                              )}
                            >
                              <MessageSquare className="size-3.5" />
                            </button>
                            </div>
                            {noteOpen && (
                              <textarea
                                value={rowNote}
                                onChange={(e) =>
                                  setBulkRowNotes((prev) => ({
                                    ...prev,
                                    [row.id]: e.target.value,
                                  }))
                                }
                                disabled={bulkRunning}
                                rows={2}
                                autoFocus
                                placeholder={`${String(
                                  row.name ?? row.person ?? "Bu kişi",
                                )} için özel not…`}
                                className="mb-1 ml-6 mr-1 w-[calc(100%-1.75rem)] rounded border border-input bg-transparent px-2 py-1 text-[12px] text-foreground outline-none focus:border-accent"
                              />
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {bulkTargets.length === 0 && (
                    <p className="mt-1 text-[12px] text-rose-400">
                      {bulkSchoolCandidates.length > 0
                        ? "Seçili okul ve rolde mail gönderilmemiş aday yok."
                        : bulkDecision === "kabul"
                          ? "Durumu kabul olan ve henüz mail gönderilmemiş aday yok."
                          : "Durumu red olan ve henüz mail gönderilmemiş aday yok."}
                    </p>
                  )}
                  <p className="mt-2 border-t border-border pt-2 text-[11.5px] leading-relaxed text-muted-foreground">
                    Ekrandaki arama ve filtre ne olursa olsun yalnızca bu liste
                    gönderilir. İşaretlediğin kişilere gider; aynı kişiye ikinci
                    kez mail gitmez.
                    {bulkDecision === "kabul" &&
                      " Kabul mailinde her adayın kabul edildiği komite kullanılır."}
                    {" "}Okul süzgeciyle tek bir okula, rol süzgeciyle yalnızca
                    delegelere gönderebilirsin. Mailler arasında 0,6 sn
                    beklenir. E-posta adresi yanlış yazılmışsa listede üzerine
                    tıklayıp düzeltin; mail yeni adrese gider ve kayda yazılır.
                  </p>
                </div>

                <label className="mt-3 block text-[12px] font-medium text-muted-foreground">
                  Ortak not (isteğe bağlı)
                </label>
                <textarea
                  value={bulkNote}
                  onChange={(e) => setBulkNote(e.target.value)}
                  disabled={bulkRunning}
                  rows={2}
                  placeholder="Tüm alıcılara eklenecek kısa not…"
                  className="mt-1 w-full rounded-lg border border-input bg-transparent px-3 py-2 text-[13px] text-foreground outline-none focus:border-accent"
                />
                <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">
                  Yazdığınız metin mailin altındaki &quot;Not&quot; kutusunda görünür.
                  Yanlış giren bir bilgi varsa listedeki konuşma simgesiyle o
                  kişiye özel not ekleyin; iki not birlikte gönderilir. Not
                  eklenen adaylar sarı simgeyle işaretlenir.
                </p>

                <p className="mt-3 text-[11.5px] leading-relaxed text-amber-400/90">
                  Resend ücretsiz planda günde 100 mail ve saniyede 2 istek:
                  mailler arasında 0,6 sn beklenir. Kota dolduğunda gönderim
                  otomatik durur, gitmeyenler gönderilmedi olarak kalır.
                </p>

                <label className="mt-3 flex items-start gap-2 text-[12px] leading-relaxed text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={bulkConfirmed}
                    onChange={(e) => setBulkConfirmed(e.target.checked)}
                    disabled={bulkRunning || bulkTargets.length === 0}
                    className={cn(
                      "mt-0.5 size-3.5",
                      bulkDecision === "kabul"
                        ? "accent-emerald-500"
                        : "accent-rose-500",
                    )}
                  />
                  Listeyi kontrol ettim; yalnızca yukarıdaki adaylara{" "}
                  {bulkDecision === "kabul" ? "kabul" : "red"} maili gidecek.
                </label>

                <div className="mt-4 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setBulkDecision(null)}
                    className="flex-1 rounded-lg border border-border px-3 py-2 text-[13px] font-medium text-muted-foreground hover:text-foreground"
                  >
                    Vazgeç
                  </button>
                  <button
                    type="button"
                    disabled={bulkTargets.length === 0 || !bulkConfirmed}
                    onClick={sendDecisionBatch}
                    className="flex-1 rounded-lg bg-foreground px-3 py-2 text-[13px] font-semibold text-background disabled:opacity-40"
                  >
                    {bulkDecision === "kabul" ? "Kabul" : "Red"} mailini{" "}
                    {bulkTargets.length} kişiye gönder
                  </button>
                </div>
              </>
            )}

            {bulkProgress.total > 0 && (
              <div className="mt-4">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-accent transition-all"
                    style={{
                      width: `${Math.round(
                        (bulkProgress.done / Math.max(bulkProgress.total, 1)) * 100,
                      )}%`,
                    }}
                  />
                </div>
                <div className="mt-2 flex justify-between text-[12px] text-muted-foreground">
                  <span>
                    {bulkProgress.done} / {bulkProgress.total} işlendi
                  </span>
                  <span>
                    {bulkProgress.sent} gönderildi
                    {bulkProgress.failed > 0 && ` · ${bulkProgress.failed} başarısız`}
                  </span>
                </div>

                <div className="mt-4 flex gap-2">
                  {bulkRunning ? (
                    <button
                      type="button"
                      onClick={() => {
                        bulkCancelRef.current = true;
                      }}
                      className="flex-1 rounded-lg border border-rose-500/30 px-3 py-2 text-[13px] font-semibold text-rose-400 hover:bg-rose-500/10"
                    >
                      Durdur
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setBulkDecision(null)}
                      className="flex-1 rounded-lg bg-foreground px-3 py-2 text-[13px] font-semibold text-background"
                    >
                      Kapat
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. DETAY MODALI */}
      {selectedRow && !emailModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => setSelectedRow(null)}
        >
          <div
            className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-y-auto rounded-2xl border border-border bg-card p-6 shadow-2xl sm:p-8"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Üst Başlık */}
            <div className="flex items-start justify-between border-b border-border pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      "rounded-md border px-2.5 py-0.5 text-[11.5px] font-semibold",
                      STATUS_BADGE[selectedRow.status],
                    )}
                  >
                    {STATUS_LABELS[selectedRow.status]}
                  </span>
                  {isDelegate && selectedRow.status === "kabul" && (
                    <span className="rounded-md border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11.5px] font-semibold text-emerald-300">
                      Komite: {getAcceptedCommitteeLabel(selectedRow)}
                    </span>
                  )}
                  <span className="text-[12px] text-muted-foreground">
                    {selectedRow.createdAt
                      ? dateFormat.format(selectedRow.createdAt)
                      : ""}
                  </span>
                </div>
                <h3 className="mt-2 text-xl font-bold text-foreground">
                  {String(selectedRow.name ?? selectedRow.person ?? "Başvuru Detayı")}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setSelectedRow(null)}
                className="rounded-lg border border-border p-1.5 text-muted-foreground transition-colors hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>

            {/* Karar Paneli: Delege/Chair için Komite Seçerek Kabul Etme */}
            {isDelegate && getApplicantType(selectedRow) !== "admin" ? (
              <div className="mt-4 space-y-3 rounded-xl border border-border bg-white/[0.02] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Komite Seçerek Karar Ver
                  </span>
                  {selectedRow.status === "kabul" && Boolean(selectedRow.assignedCommittee) && (
                    <span className="text-[12px] font-medium text-emerald-400">
                      Seçili Komite:{" "}
                      <strong>
                        {committeeName(String(selectedRow.assignedCommittee))}
                      </strong>
                    </span>
                  )}
                </div>

                {/* Adayın 1/2/3. Tercihlerinden Hızlı Seçim */}
                {getRowChoices(selectedRow).length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {getRowChoices(selectedRow).map((cId, idx) => {
                      const isPicked = decisionCommittee === cId;
                      return (
                        <button
                          key={`pick-${cId}`}
                          type="button"
                          onClick={() => setDecisionCommittee(cId)}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium transition-colors",
                            isPicked
                              ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300"
                              : "border-border bg-card text-foreground hover:border-accent/50 hover:bg-white/[0.04]",
                          )}
                        >
                          <span className="text-[11px] text-muted-foreground">
                            {idx + 1}. Tercih:
                          </span>
                          <span>{committeeName(cId)}</span>
                          {isPicked && <Check className="size-3.5 text-emerald-400" />}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Komite Dropdown + Kabul/Red/Bekleme/Sil */}
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={decisionCommittee}
                    onChange={(e) => setDecisionCommittee(e.target.value)}
                    aria-label="Kabul edilecek komite"
                    className="h-9 min-w-[210px] flex-1 rounded-lg border border-input bg-white/5 px-3 text-[12.5px] text-foreground outline-none [color-scheme:dark] focus:border-ring"
                  >
                    <option value="">— Kabul edilecek komiteyi seçin —</option>
                    {getRowChoices(selectedRow).map((cId, idx) => (
                      <option key={`opt-pref-${cId}`} value={cId}>
                        {idx + 1}. Tercihi: {committeeName(cId)}
                      </option>
                    ))}
                    {getRowChoices(selectedRow).length > 0 && (
                      <option disabled>────────── Tüm Komiteler ──────────</option>
                    )}
                    {committees.map((c) => (
                      <option key={`opt-all-${c.id}`} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={!decisionCommittee}
                    onClick={() =>
                      acceptWithCommittee(selectedRow, decisionCommittee)
                    }
                    className={cn(
                      "inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-[12.5px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                      selectedRow.status === "kabul" &&
                        selectedRow.assignedCommittee === decisionCommittee
                        ? "bg-emerald-600 text-white"
                        : "bg-emerald-600 text-white hover:bg-emerald-500",
                    )}
                  >
                    <CheckCircle2 className="size-3.5" />
                    <span>
                      {decisionCommittee
                        ? selectedRow.status === "kabul" &&
                          selectedRow.assignedCommittee === decisionCommittee
                          ? `Kabul Edildi (${committeeName(decisionCommittee)})`
                          : `${committeeName(decisionCommittee)} Komitesine Kabul Et`
                        : "Önce Komite Seçin"}
                    </span>
                  </button>
                </div>

                {Boolean(selectedRow.assignedCommittee) &&
                  String(selectedRow.assignedCommittee) !== "Admin" && (
                    <div className="border-t border-border/60 pt-2.5">
                      <button
                        type="button"
                        onClick={openEmailCommitteeChange}
                        title="Mevcut komiteyi değiştirip delegeye bilgilendirme maili gönder"
                        className="inline-flex items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-[12px] font-semibold text-sky-300 transition-colors hover:bg-sky-500/20"
                      >
                        <Mail className="size-3.5" />
                        Komite Değişikliği Maili
                      </button>
                    </div>
                  )}

                <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2.5">
                  <button
                    type="button"
                    onClick={() => setStatus(selectedRow.id, "red", selectedRow)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-semibold transition-colors",
                      selectedRow.status === "red"
                        ? "bg-rose-600 text-white"
                        : "border border-rose-500/30 text-rose-400 hover:bg-rose-500/10",
                    )}
                  >
                    <XCircle className="size-3.5" />
                    Reddet
                  </button>

                  <button
                    type="button"
                    onClick={() => setStatus(selectedRow.id, "yeni", selectedRow)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors",
                      selectedRow.status === "yeni"
                        ? "bg-amber-500/20 text-amber-300"
                        : "border border-border text-muted-foreground hover:bg-white/5",
                    )}
                  >
                    <Clock className="size-3.5" />
                    Beklemeye Al
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      deleteSubmission(
                        selectedRow.id,
                        String(selectedRow.name ?? selectedRow.person ?? ""),
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/30 px-3 py-1.5 text-[12px] font-semibold text-rose-400 hover:bg-rose-500/10 sm:ml-auto"
                  >
                    <Trash2 className="size-3.5" />
                    Başvuruyu Sil
                  </button>
                </div>
              </div>
            ) : (
              /* Admin başvurusu veya Sponsorluk için doğrudan karar butonları */
              <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-white/[0.02] p-3">
                <span className="text-[12px] font-medium text-muted-foreground">
                  Karar Ver:
                </span>
                <button
                  type="button"
                  onClick={() => setStatus(selectedRow.id, "kabul", selectedRow)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-semibold transition-colors",
                    selectedRow.status === "kabul"
                      ? "bg-emerald-600 text-white"
                      : "border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/10",
                  )}
                >
                  <CheckCircle2 className="size-3.5" />
                  {isDelegate ? "Admin Olarak Kabul Et" : "Kabul Et"}
                </button>

                <button
                  type="button"
                  onClick={() => setStatus(selectedRow.id, "red", selectedRow)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-semibold transition-colors",
                    selectedRow.status === "red"
                      ? "bg-rose-600 text-white"
                      : "border border-rose-500/30 text-rose-400 hover:bg-rose-500/10",
                  )}
                >
                  <XCircle className="size-3.5" />
                  Reddet
                </button>

                <button
                  type="button"
                  onClick={() => setStatus(selectedRow.id, "yeni", selectedRow)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors",
                    selectedRow.status === "yeni"
                      ? "bg-amber-500/20 text-amber-300"
                      : "border border-border text-muted-foreground hover:bg-white/5",
                  )}
                >
                  <Clock className="size-3.5" />
                  Beklemeye Al
                </button>

                <button
                  type="button"
                  onClick={() =>
                    deleteSubmission(
                      selectedRow.id,
                      String(selectedRow.name ?? selectedRow.person ?? ""),
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/30 px-3 py-1.5 text-[12px] font-semibold text-rose-400 hover:bg-rose-500/10 sm:ml-auto"
                >
                  <Trash2 className="size-3.5" />
                  Başvuruyu Sil
                </button>
              </div>
            )}

            {/* E-posta Bildirim Çubuğu */}
            {isDelegate && Boolean(selectedRow.email) && (
              <div className="mt-3.5 rounded-xl border border-border bg-white/[0.02] p-3.5 sm:p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <Mail className="size-4 text-accent" />
                      <span className="text-[13px] font-semibold text-foreground">
                        Resmî Sonuç E-postası Gönder
                      </span>
                    </div>
                    <p className="mt-1 text-[12px] text-muted-foreground">
                      {selectedRow.decisionEmailSent ? (
                        <span className="font-medium text-emerald-400">
                          ✓{" "}
                          {selectedRow.decisionEmailType === "kabul"
                            ? "Kabul"
                            : "Red"}{" "}
                          e-postası daha önce iletildi.
                          {Boolean(selectedRow.assignedCommittee) &&
                            selectedRow.assignedCommittee !== "Admin" &&
                            ` (Atanan Komite: ${committeeName(
                              String(selectedRow.assignedCommittee),
                            )})`}
                        </span>
                      ) : (
                        "Yanlışlıkla gönderimi önlemek için durum değiştirilse bile e-posta onaysız gitmez. Göndermek için sağdaki butonları kullanın."
                      )}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEmailModal("kabul")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[12px] font-semibold text-emerald-400 transition-colors hover:bg-emerald-500/20"
                    >
                      <CheckCircle2 className="size-3.5" />
                      Kabul E-postası...
                    </button>
                    <button
                      type="button"
                      onClick={() => openEmailModal("red")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-[12px] font-semibold text-rose-400 transition-colors hover:bg-rose-500/20"
                    >
                      <XCircle className="size-3.5" />
                      Red E-postası...
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Detay Bilgileri Izgarası */}
            <div className="mt-6 space-y-5 text-[13.5px]">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-border bg-white/[0.02] p-3.5">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Telefon & İletişim
                  </div>
                  <div className="mt-1 font-semibold text-foreground">
                    {String(selectedRow.phone || "—")}
                  </div>
                  {Boolean(selectedRow.phone) && (
                    <div className="mt-2.5 flex items-center gap-2">
                      <a
                        href={`tel:${String(selectedRow.phone).replace(/\D/g, "")}`}
                        className="inline-flex items-center gap-1 rounded border border-border bg-white/5 px-2.5 py-1 text-[11.5px] text-foreground hover:border-accent"
                      >
                        <Phone className="size-3" />
                        Ara
                      </a>
                      <a
                        href={`https://wa.me/${String(selectedRow.phone).replace(/\D/g, "")}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11.5px] text-emerald-400 hover:bg-emerald-500/20"
                      >
                        <MessageSquare className="size-3" />
                        WhatsApp
                      </a>
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-border bg-white/[0.02] p-3.5">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    E-posta Adresi
                  </div>
                  <div className="mt-1 truncate font-semibold text-foreground">
                    {String(selectedRow.email || "—")}
                  </div>
                  {Boolean(selectedRow.email) && (
                    <div className="mt-2.5">
                      <a
                        href={`mailto:${selectedRow.email}`}
                        className="inline-flex items-center gap-1 rounded border border-border bg-white/5 px-2.5 py-1 text-[11.5px] text-foreground hover:border-accent"
                      >
                        <Mail className="size-3" />
                        E-posta Gönder
                      </a>
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-border bg-white/[0.02] p-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
                      Okul
                    </span>
                    <p className="mt-1 font-medium text-foreground">
                      {getRowSchool(selectedRow)}
                    </p>
                  </div>
                  <div>
                    <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
                      Sınıf
                    </span>
                    <p className="mt-1 font-medium text-foreground">
                      {String(selectedRow.grade || "—")}
                    </p>
                  </div>
                  <div>
                    <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
                      Şehir
                    </span>
                    <p className="mt-1 font-medium text-foreground">
                      {String(selectedRow.city || "—")}
                    </p>
                  </div>
                </div>

                {Boolean(selectedRow.address) && (
                  <div className="mt-3.5 border-t border-border pt-3">
                    <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
                      Açık Ev Adresi
                    </span>
                    <p className="mt-1 leading-relaxed text-foreground">
                      {String(selectedRow.address)}
                    </p>
                  </div>
                )}
              </div>

              {isDelegate && (
                <div className="rounded-xl border border-border bg-white/[0.02] p-4">
                  <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                    {getApplicantType(selectedRow) === "admin"
                      ? "Görev Alanı & Deneyim"
                      : getApplicantType(selectedRow) === "chair"
                        ? "Yönetmek İstediği Komiteler & Deneyim"
                        : "Komite Tercihleri & Deneyim"}
                  </div>

                  {getApplicantType(selectedRow) === "admin" ? (
                    <div className="mt-3 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3 text-[13px] font-medium text-emerald-300">
                      İdari Ekip (Admin) — Çalıştay oturum düzeni ve salon akışında görev alır (Komite seçimi bulunmamaktadır).
                    </div>
                  ) : (
                    <div className="mt-3 grid gap-2 sm:grid-cols-3">
                      {getRowChoices(selectedRow).map((cId, idx) => {
                        const isAcceptedHere =
                          selectedRow.status === "kabul" &&
                          String(selectedRow.assignedCommittee ?? "") === cId;
                        return (
                          <div
                            key={cId}
                            className={cn(
                              "rounded-lg border p-2.5",
                              isAcceptedHere
                                ? "border-emerald-500/50 bg-emerald-500/10"
                                : "border-border bg-card",
                            )}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] text-muted-foreground">
                                {idx + 1}. Tercih
                              </span>
                              {isAcceptedHere && (
                                <span className="text-[10px] font-bold text-emerald-400">
                                  KABUL
                                </span>
                              )}
                            </div>
                            <div
                              className={cn(
                                "font-semibold",
                                isAcceptedHere ? "text-emerald-300" : "text-accent",
                              )}
                            >
                              {committeeName(cId)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-[12.5px] text-muted-foreground">
                    <div>
                      Geçmiş Çalıştay / MUN Sayısı:{" "}
                      <strong className="text-foreground">
                        {String(selectedRow.experience ?? "0")} adet
                      </strong>
                    </div>
                  </div>

                  {Boolean(getRowPastExperience(selectedRow)) && (
                    <div className="mt-3 rounded-lg border border-accent/25 bg-accent/5 p-3">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                        Daha Önce Katıldığı Çalıştay / MUN İsimleri ve Aldığı Ödüller:
                      </div>
                      <p className="mt-1.5 whitespace-pre-wrap text-[13px] font-medium leading-relaxed text-foreground">
                        {getRowPastExperience(selectedRow)}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {Boolean(selectedRow.motivation) && (
                <div className="rounded-xl border border-border bg-white/[0.02] p-4">
                  <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                    Motivasyon Metni
                  </div>
                  <div className="mt-2 whitespace-pre-wrap rounded-lg bg-card p-3.5 text-[13px] leading-relaxed text-foreground">
                    {String(selectedRow.motivation)}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 6. ONAYLI E-POSTA GÖNDERME PENCERESİ */}
      {emailModalOpen && selectedRow && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md animate-in fade-in duration-200"
          onClick={() => !emailSending && closeEmailModal()}
        >
          <div
            className="relative flex w-full max-w-lg flex-col rounded-2xl border border-border bg-card p-6 shadow-2xl animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-border pb-4">
              <div className="flex items-center gap-2.5">
                <span
                  className={cn(
                    "grid size-8 place-items-center rounded-lg border",
                    emailDecisionType === "kabul"
                      ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-400"
                      : emailDecisionType === "komite"
                        ? "border-sky-500/30 bg-sky-500/15 text-sky-400"
                        : "border-rose-500/30 bg-rose-500/15 text-rose-400",
                  )}
                >
                  <Mail className="size-4" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-foreground">
                    {emailDecisionType === "kabul"
                      ? "Kabul E-postası Gönderimi"
                      : emailDecisionType === "komite"
                        ? "Komite Değişikliği E-postası"
                        : "Red / Bilgilendirme E-postası Gönderimi"}
                  </h3>
                  <p className="text-[12px] text-muted-foreground">
                    Alıcı:{" "}
                    <strong className="text-foreground">
                      {emailRecipient || String(selectedRow.email)}
                    </strong>
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={emailSending}
                onClick={closeEmailModal}
                className="rounded-lg border border-border p-1.5 text-muted-foreground transition-colors hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-[13px]">
              <div
                className={cn(
                  "rounded-lg border p-3 text-[12.5px] leading-relaxed",
                  emailDecisionType === "kabul"
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : emailDecisionType === "komite"
                      ? "border-sky-500/30 bg-sky-500/10 text-sky-300"
                      : "border-rose-500/30 bg-rose-500/10 text-rose-300",
                )}
              >
                {emailDecisionType === "kabul"
                  ? `Sayın ${String(selectedRow.name || "")} adlı adaya resmî ALÇAL'27 kabul ve tebrik mektubu iletilecektir.`
                  : emailDecisionType === "komite"
                    ? `Sayın ${String(selectedRow.name || "")} adlı adaya yeni komite atamasını bildiren e-posta iletilecektir. Karar durumu değişmez.`
                    : `Sayın ${String(selectedRow.name || "")} adlı adaya ${getApplicantType(selectedRow) === "chair" ? "Chair" : getApplicantType(selectedRow) === "admin" ? "Admin" : "Delege"} başvurusunun reddedildiğini bildiren e-posta iletilecektir.`}
              </div>

              {emailDecisionType === "kabul" && (
                <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-border bg-white/[0.02] p-3 text-[12.5px] text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={emailShowPayment}
                    onChange={(e) => setEmailShowPayment(e.target.checked)}
                    disabled={emailSending}
                    className="mt-0.5 size-4 accent-emerald-400"
                  />
                  <span>
                    Katılım ödemesi bilgisi mailde gönderilsin.
                    <span className="block text-[11.5px] text-muted-foreground/80">
                      İşareti kaldırırsanız mail yalnızca kabul bilgisini içerir; ücret,
                      IBAN ve teslim metni çıkmaz.
                    </span>
                  </span>
                </label>
              )}

              {(emailDecisionType === "kabul" || emailDecisionType === "komite") &&
                getApplicantType(selectedRow) !== "admin" && (
                  <div>
                    <label className="text-[12.5px] font-semibold text-foreground">
                      {emailDecisionType === "komite" ? "Yeni Komite:" : "Atanan Komite:"}
                    </label>
                    <p className="text-[11.5px] text-muted-foreground">
                      {emailDecisionType === "komite"
                        ? "Delegenin atanacağı yeni komiteyi seçin. Değişiklik kayda da yazılır, mailde yeni komite duyurulur."
                        : "Adayın kabul edildiği komiteyi belirleyiniz (Kabul mektubunda vurgulanır)."}
                    </p>
                    <select
                      value={emailAssignedCommittee}
                      onChange={(e) => setEmailAssignedCommittee(e.target.value)}
                      className="mt-1.5 h-10 w-full rounded-lg border border-input bg-white/5 px-3 text-[13px] text-foreground outline-none [color-scheme:dark] focus:border-ring"
                    >
                      {getRowChoices(selectedRow).map((cId: string, idx: number) => (
                        <option key={`pref-${cId}`} value={cId}>
                          {idx + 1}. Tercihi: {committeeName(cId)}
                        </option>
                      ))}
                      <option disabled>────────── Diğer Komiteler ──────────</option>
                      {committees.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

              <div>
                <label className="text-[12.5px] font-semibold text-foreground">
                  Alıcı E-posta:
                </label>
                <p className="text-[11.5px] text-muted-foreground">
                  Aday mailini yanlış yazdıysa buradan düzeltin. Mail bu adrese
                  gider ve kayda yazılır.
                </p>
                <input
                  type="text"
                  value={emailRecipient}
                  onChange={(e) => setEmailRecipient(e.target.value)}
                  disabled={emailSending}
                  spellCheck={false}
                  className={cn(
                    "mt-1.5 h-9 w-full rounded-lg border border-input bg-white/5 px-2.5 text-[13px] outline-none focus:border-ring",
                    emailRecipient.trim() !== String(selectedRow.email || "")
                      ? "text-amber-400"
                      : "text-foreground",
                  )}
                />
              </div>

              <div>
                <label className="text-[12.5px] font-semibold text-foreground">
                  Adaya Özel Ek Not{" "}
                  <span className="font-normal text-muted-foreground">
                    (Opsiyonel)
                  </span>
                  :
                </label>
                <textarea
                  rows={3}
                  value={emailCustomNote}
                  onChange={(e) => setEmailCustomNote(e.target.value)}
                  placeholder="Örn: Çalışma kılavuzunuz hazırlanmaktadır. İletişim grubumuza katılım linkiniz ayrıca gönderilecektir..."
                  className="mt-1.5 w-full resize-none rounded-lg border border-input bg-white/5 p-2.5 text-[13px] text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-ring"
                />
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
              <button
                type="button"
                disabled={emailSending}
                onClick={closeEmailModal}
                className="rounded-lg border border-border bg-white/5 px-3.5 py-2 text-[12.5px] font-medium text-muted-foreground hover:bg-white/10 hover:text-foreground"
              >
                Vazgeç
              </button>

              <div className="flex flex-wrap items-center gap-2">
                {emailDecisionType !== "komite" && (
                  <button
                    type="button"
                    disabled={emailSending}
                    onClick={openInGmail}
                    title="Gmail web sayfasında hazır taslak olarak açar ve adayı işaretler"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3.5 py-2 text-[12.5px] font-semibold text-sky-400 transition-all hover:bg-sky-500/20"
                  >
                    <ExternalLink className="size-3.5" />
                    <span>Gmail ile Aç ve Gönder</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={emailSending}
                  onClick={handleSendDecisionEmail}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-[12.5px] font-semibold text-white transition-all disabled:opacity-50",
                    emailDecisionType === "kabul"
                      ? "bg-emerald-600 hover:bg-emerald-500"
                      : emailDecisionType === "komite"
                        ? "bg-sky-600 hover:bg-sky-500"
                        : "bg-rose-600 hover:bg-rose-500",
                  )}
                >
                  <Send className="size-3.5" />
                  <span>
                    {emailSending ? "Gönderiliyor..." : "Otomatik Gönder"}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
