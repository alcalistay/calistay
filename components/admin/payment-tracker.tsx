"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import {
  collection,
  doc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import {
  ArrowDownAZ,
  ArrowUpAZ,
  Check,
  Circle,
  Download,
  Filter,
  Mail,
  MessageCircle,
  RotateCcw,
  Search,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import { firebaseEnabled, getDb, paths } from "@/lib/firebase";
import { toDate, type ApplicationStatus } from "@/lib/submissions";
import { committees } from "@/constants/committees";
import { isAtaturkLisesi, resolveSchoolName } from "@/lib/school";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ */
/* Tipler ve sabitler                                                  */
/* ------------------------------------------------------------------ */

type AppRow = {
  id: string;
  name: string;
  applicantType: "delege" | "chair" | "admin";
  status: ApplicationStatus;
  assignedCommittee: string;
  school: string;
  schoolOther: string;
  city: string;
  grade: string;
  experience: string;
  phone: string;
  email: string;
  address: string;
  motivation: string;
  awards: string;
  createdAt: Date | null;
  paid: boolean;
  paidAt: Date | null;
  reminderSentAt: Date | null;
};

type RoleFilter = "hepsi" | "delege" | "chair" | "admin";
type StatusFilter = "hepsi" | ApplicationStatus;
type PayFilter = "hepsi" | "odedi" | "odemedi";
type SortMode = "date-desc" | "date-asc" | "name-asc" | "name-desc" | "committee";

const ROLE_LABEL: Record<AppRow["applicantType"], string> = {
  delege: "Delege",
  chair: "Chair",
  admin: "Admin",
};

const STATUS_LABEL: Record<ApplicationStatus, string> = {
  yeni: "Yeni",
  kabul: "Kabul",
  red: "Red",
};

const STATUS_BADGE: Record<ApplicationStatus, string> = {
  yeni: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  kabul: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  red: "border-rose-500/30 bg-rose-500/10 text-rose-400",
};

/** "Admin Ekibi" süzgeci için sabit anahtar. */
const ADMIN_KEY = "admin-ekibi";
const NONE_KEY = "secmemis";

const committeeName = (id: string) => {
  if (!id || id === "Admin" || id === "—") return "—";
  const found = committees.find((c) => c.id === id);
  if (found) return found.name;
  return id
    .split("-")
    .map((w) => w.charAt(0).toLocaleUpperCase("tr") + w.slice(1))
    .join(" ");
};

const TR_MAP = "ıİşŞğĞüÜöÖçÇ";
const TR_OUT = "iiSSgGuUoOcC";
function normalize(value: string) {
  let s = "";
  for (const ch of value) {
    const i = TR_MAP.indexOf(ch);
    s += i >= 0 ? TR_OUT[i] : ch;
  }
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Excel'de farklı yazılmış isimler için eşleme. */
const NAME_ALIASES: Record<string, string> = {
  "cem aydin": "cem ugur aydin",
  "duru calik": "nahide duru calik",
  "aysenil atay": "ayse nil atay",
  "delfin ada celik": "ada",
};

/** Onaylanan ödeyen listesi — toplu işaretlemede hazır gelir (ALÇAL'27 Ödemeler.xlsx, Ödeme Durumu = true). */
const CONFIRMED_PAID = [
  "Ada",
  "Ahmed Buğra Köken",
  "Almila Aslantepe",
  "Arda Çevik",
  "Arda Demirci",
  "arın güler",
  "Aybüke Aslantepe",
  "Ayça Çakır",
  "Ayşe Nil Atay",
  "Ayşen Ezgi Doğan",
  "Azra Gül",
  "Batu Çatmalı",
  "Belinay Aşkar",
  "Beren Şimşek",
  "Cem Uğur Aydın",
  "ceylin naz engür",
  "Çağatay KARACA",
  "Defne Toy",
  "Defne Yurtseven",
  "Denizhan Orhan",
  "Derin Güler",
  "Duru Sevim",
  "Ecem Aylis Şen",
  "Ecrin Berfin Acar",
  "Eda Başaran",
  "Ela Nuran Güngör",
  "Elif Alpar",
  "Elif Begüm VOLKAN",
  "Elif Ersoy",
  "Elifnaz ERMEÇ",
  "Elifnaz YAVUZ",
  "Eren Orhan",
  "Eren Sarıtaş",
  "Erva Aybike Turan",
  "Eycan Öztürk",
  "Eylül Ersoy",
  "Eylül İnci Uzun",
  "Fatih mert Portakal",
  "Fatma Nur Doğru",
  "Feyza Kandemir",
  "Gamze Öztürk",
  "Gökçe Soylu",
  "Hafsa Sultan Köroğlu",
  "Harun gökkaya",
  "HATİCE KARA",
  "İbrahim eren çeribaş",
  "inci aşcı",
  "İpek Gürler",
  "irem aydemir",
  "İREM KARAGÖZ",
  "İremsu Tabanlı",
  "İshak Kaplan",
  "Kayra Duymuş",
  "Kerem Gökkaya",
  "Melike Başkaya",
  "Meryem Zişan Türk",
  "Miray Algın",
  "Mustafa Suat ÇINAR",
  "Nahide Duru Çalık",
  "Nehir Altan",
  "Nisanur Cıbıroğlu",
  "Simay Girgin",
  "Sinem Aydemir",
  "Şevval Duru Bayrakcı",
  "Tuana Dinçer",
  "Yağmur şengul",
  "Yağmur Töre",
  "Yaren Can",
  "Yaren Yazıcıoğlu",
  "Zehra Aslan",
  "Zehra Ecrin Hatipoğlu",
  "Zeynep Ulugüner",
  "Zühre Naz Öğütçü",
];

const PAGE_SIZE = 40;

/** WhatsApp numarası: yalnızca rakam, ülke kodu 90 ile. */
function whatsappNumber(phone: string): string | null {
  let digits = phone.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 10) digits = `90${digits}`;
  if (digits.length === 12 && digits.startsWith("90")) return digits;
  return null;
}

/** Ödemeyenlere WhatsApp'tan sorulacak mesaj. */
function whatsappMessage(row: AppRow): string {
  const school = rowSchool(row);
  const firstName = row.name.split(/\s+/)[0] || row.name;
  const intro = `Merhaba ${firstName}, ALÇAL'27 Organizasyon Ekibi'nden yazıyoruz. Başvurunuz kabul edildi; katılım ücreti 2.500 TL'lik ödemeniz henüz tarafımıza ulaşmadı.`;
  const payment =
    isAtaturkLisesi(school)
      ? "Ödemeyi 12/F sınıfından Ceylin İmdat'a elden teslim edebilirsiniz."
      : 'Ödemeyi Atatürk Lisesi Okul Aile Birliği Başkanlığı hesabına (IBAN: TR51 0001 2001 2580 0016 1000 32) gönderebilirsiniz; açıklamaya "Adınız Soyadınız - T.C. Kimlik Numaranız - Bağış" yazın.';
  return `${intro} ${payment} Ne zaman ödemeyi planlıyorsunuz? Bilgi verirseniz seviniriz.`;
}

/* ------------------------------------------------------------------ */
/* Yardımcılar                                                         */
/* ------------------------------------------------------------------ */

function rowCommitteeKey(row: AppRow): string {
  if (row.applicantType === "admin") return ADMIN_KEY;
  if (row.status !== "kabul") return NONE_KEY;
  const assigned = row.assignedCommittee.trim();
  if (!assigned || assigned === "Admin") return NONE_KEY;
  return assigned;
}

function rowCommitteeLabel(row: AppRow): string {
  if (row.applicantType === "admin") return "Admin Ekibi";
  if (row.status !== "kabul") return "—";
  const assigned = row.assignedCommittee.trim();
  if (!assigned || assigned === "Admin") return "Komite Seçilmemiş";
  return committeeName(assigned);
}

function rowSchool(row: AppRow): string {
  const value = resolveSchoolName(row.school, row.schoolOther).trim();
  return value || "—";
}

const xlsxDateFormat = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "medium",
  timeStyle: "short",
});

/** ALÇAL'27 Ödemeler.xlsx ile aynı sütun düzeni. */
const XLSX_HEADERS = [
  "Sıra",
  "Başvuru Türü",
  "Kayıt Tarihi",
  "Durum",
  "Kabul Edilen Komite",
  "Ödeme Durumu",
  "Ad Soyad",
  "Telefon",
  "E-posta",
  "Şehir",
  "Okul",
  "Sınıf",
  "Geçmiş Deneyim Sayısı",
  "Katılınan Çalıştay/MUN ve Ödüller",
  "Atanan Komite",
  "Açık Ev Adresi",
  "Motivasyon Metni",
];

const XLSX_COL_WIDTHS = [
  { wch: 8 },
  { wch: 16 },
  { wch: 22 },
  { wch: 14 },
  { wch: 26 },
  { wch: 16 },
  { wch: 30 },
  { wch: 20 },
  { wch: 34 },
  { wch: 18 },
  { wch: 48 },
  { wch: 14 },
  { wch: 22 },
  { wch: 45 },
  { wch: 30 },
  { wch: 65 },
  { wch: 90 },
];

/** Excel'deki "Admin (İdari Ekip)" dahil kabul edilen komite adı. */
function exportCommitteeLabel(row: AppRow): string {
  if (row.applicantType === "admin") return "Admin (İdari Ekip)";
  const assigned = row.assignedCommittee.trim();
  if (assigned && assigned !== "Admin") return committeeName(assigned);
  return "Komite Seçilmemiş";
}

function xlsxDataRows(list: AppRow[]): (string | number | null)[][] {
  return list.map((row, i) => {
    const committee = exportCommitteeLabel(row);
    return [
      i + 1,
      ROLE_LABEL[row.applicantType],
      row.createdAt ? xlsxDateFormat.format(row.createdAt) : "—",
      STATUS_LABEL[row.status],
      committee,
      row.paid ? "Ödendi" : "Ödenmedi",
      row.name,
      row.phone.trim() || "—",
      row.email.trim() || "—",
      row.city.trim() || "—",
      rowSchool(row),
      row.grade.trim() || "—",
      row.experience.trim() ? `${row.experience.trim()} konferans` : "0",
      row.awards.trim() || "—",
      committee,
      row.address.trim() || "—",
      row.motivation.trim() || "—",
    ];
  });
}

function xlsxSheet(
  dataRows: (string | number | null)[][],
  options?: { paidSummary?: boolean },
) {
  const aoa = options?.paidSummary
    ? [...dataRows, [null, null, null, null, null, null]]
    : dataRows;
  const ws = XLSX.utils.aoa_to_sheet([XLSX_HEADERS, ...aoa]);
  ws["!cols"] = XLSX_COL_WIDTHS;
  if (options?.paidSummary) {
    // Ödeme Durumu sütunundaki "Ödendi" sayısı en altta özetlenir.
    const countRow = dataRows.length + 2;
    ws[`F${countRow}`] = {
      t: "n",
      f: `COUNTIF(F2:F${dataRows.length + 1},"Ödendi")`,
    };
    ws[`G${countRow}`] = { t: "s", v: "Ödeme Yapan Sayısı" };
  }
  return ws;
}

/**
 * ALÇAL'27 Ödemeler.xlsx biçiminde çıktı:
 * "Tüm Kabul Edilenler" (alfabetik, ödeme yapan sayısı en altta) +
 * her komite için ayrı sekme + "Admin Ekibi".
 * Ödeme Durumu sütununda "Ödendi" / "Ödenmedi" yazar; en altta ödeyen sayısı bulunur.
 */
function downloadXlsx(rows: AppRow[]) {
  const accepted = rows
    .filter((r) => r.status === "kabul")
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));
  if (!accepted.length) {
    toast.error("Dışa aktarılacak kabul edilmiş kayıt bulunamadı.");
    return;
  }

  const wb = XLSX.utils.book_new();

  XLSX.utils.book_append_sheet(
    wb,
    xlsxSheet(xlsxDataRows(accepted), { paidSummary: true }),
    "Tüm Kabul Edilenler",
  );

  const nonAdmin = accepted.filter((r) => r.applicantType !== "admin");

  for (const c of committees) {
    const list = nonAdmin.filter((r) => r.assignedCommittee.trim() === c.id);
    if (list.length) {
      XLSX.utils.book_append_sheet(
        wb,
        xlsxSheet(xlsxDataRows(list)),
        c.name.slice(0, 31),
      );
    }
  }

  const adminList = accepted.filter((r) => r.applicantType === "admin");
  if (adminList.length) {
    XLSX.utils.book_append_sheet(
      wb,
      xlsxSheet(xlsxDataRows(adminList)),
      "Admin Ekibi",
    );
  }

  const unassigned = nonAdmin.filter((r) => {
    const assigned = r.assignedCommittee.trim();
    return !assigned || assigned === "Admin";
  });
  if (unassigned.length) {
    XLSX.utils.book_append_sheet(
      wb,
      xlsxSheet(xlsxDataRows(unassigned)),
      "Komite Atanmamış",
    );
  }

  const dateStr = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `alcal27-odeme-durumu-${dateStr}.xlsx`);
  toast.success("Excel (.xlsx) dosyası indirildi", {
    description: `${accepted.length} kişi dışa aktarıldı.`,
  });
}

function downloadCsv(rows: AppRow[]) {
  const header = [
    "Ödeme Durumu",
    "Ad Soyad",
    "Başvuru Türü",
    "Durum",
    "Kabul Edilen Komite",
    "Telefon",
    "E-posta",
    "Şehir",
    "Okul",
    "Sınıf",
    "Geçmiş Deneyim",
    "Kayıt Tarihi",
  ];
  const esc = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const lines = rows.map((r) =>
    [
      r.paid ? "ÖDEDİ" : "ÖDEMEDİ",
      r.name,
      ROLE_LABEL[r.applicantType],
      STATUS_LABEL[r.status],
      rowCommitteeLabel(r),
      r.phone,
      r.email,
      r.city,
      rowSchool(r),
      r.grade,
      r.experience,
      r.createdAt ? r.createdAt.toLocaleString("tr-TR") : "",
    ]
      .map((v) => esc(String(v ?? "")))
      .join(","),
  );
  const csv = "\uFEFF" + [header.join(","), ...lines].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "alcal27-odeme-durumu.csv";
  a.click();
  URL.revokeObjectURL(url);
}

/* ------------------------------------------------------------------ */
/* Ana bileşen                                                         */
/* ------------------------------------------------------------------ */

export function PaymentTracker() {
  const [rows, setRows] = useState<AppRow[]>([]);
  const [loading, setLoading] = useState(firebaseEnabled);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [payFilter, setPayFilter] = useState<PayFilter>("hepsi");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("kabul");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("hepsi");
  const [committeeFilter, setCommitteeFilter] = useState<string>("hepsi");
  const [schoolFilter, setSchoolFilter] = useState("hepsi");
  const [gradeFilter, setGradeFilter] = useState("hepsi");
  const [expFilter, setExpFilter] = useState("hepsi");
  const [sortBy, setSortBy] = useState<SortMode>("date-desc");
  const [showFilters, setShowFilters] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set());

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkResult, setBulkResult] = useState<string | null>(null);

  const [reminderTarget, setReminderTarget] = useState<AppRow | null>(null);
  const [reminderSending, setReminderSending] = useState(false);

  const deferredSearch = useDeferredValue(search);

  /* --- Firestore dinleyici --- */
  useEffect(() => {
    const db = getDb();
    if (!db) return;
    setLoading(true);
    return onSnapshot(
      collection(db, paths.applications),
      (snapshot) => {
        const loaded: AppRow[] = snapshot.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const rawType = String(data.applicantType ?? "delege").toLowerCase();
          const applicantType: AppRow["applicantType"] =
            rawType === "chair" ? "chair" : rawType === "admin" ? "admin" : "delege";
          return {
            id: d.id,
            name: String(data.name ?? "").trim() || "İsimsiz",
            applicantType,
            status: (data.status as ApplicationStatus) ?? "yeni",
            assignedCommittee: String(data.assignedCommittee ?? ""),
            school: String(data.school ?? ""),
            schoolOther: String(data.schoolOther ?? ""),
            city: String(data.city ?? ""),
            grade: String(data.grade ?? ""),
            experience: String(data.experience ?? "0"),
            phone: String(data.phone ?? ""),
            email: String(data.email ?? ""),
            address: String(data.address ?? ""),
            motivation: String(data.motivation ?? ""),
            awards: String(data.pastConferencesAndAwards ?? data.awards ?? ""),
            createdAt: toDate(data.createdAt),
            paid: data.paid === true || data.paymentStatus === "odendi",
            paidAt: toDate(data.paidAt),
            reminderSentAt: toDate(data.paymentReminderSentAt),
          };
        });
        setRows(loaded);
        setLoading(false);
        setLoadError(null);
      },
      (error) => {
        console.error("Firestore error:", error);
        setLoading(false);
        setLoadError(
          "Başvurular yüklenemedi: " + (error.message || "erişim hatası"),
        );
      },
    );
  }, []);

  /* --- Ödeme işaretle (anında geri bildirim) --- */
  async function setPaid(row: AppRow, next: boolean) {
    const db = getDb();
    if (!db || savingIds.has(row.id)) return;
    setSavingIds((prev) => new Set(prev).add(row.id));
    setRows((prev) =>
      prev.map((r) => (r.id === row.id ? { ...r, paid: next } : r)),
    );
    try {
      await updateDoc(doc(db, paths.applications, row.id), {
        paid: next,
        paidAt: next ? serverTimestamp() : null,
      });
    } catch (error) {
      console.error("Ödeme güncellenemedi:", error);
      setRows((prev) =>
        prev.map((r) => (r.id === row.id ? { ...r, paid: row.paid } : r)),
      );
      toast.error("Ödeme durumu güncellenemedi.");
    } finally {
      setSavingIds((prev) => {
        const copy = new Set(prev);
        copy.delete(row.id);
        return copy;
      });
    }
  }

  /* --- Ödeme hatırlatma maili gönder --- */
  async function sendReminder() {
    const row = reminderTarget;
    const db = getDb();
    if (!row || !db || reminderSending) return;
    if (!row.email.trim()) {
      toast.error("Kişinin e-posta adresi yok.");
      return;
    }
    setReminderSending(true);
    try {
      const schoolName = rowSchool(row);
      const res = await fetch("/api/mail/send-decision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision: "hatirlatma",
          name: row.name,
          email: row.email.trim(),
          applicantType: row.applicantType,
          school: schoolName === "—" ? "" : schoolName,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | { success?: boolean; error?: string }
        | null;
      if (!res.ok || !data?.success) {
        toast.error(data?.error || "Hatırlatma maili gönderilemedi.");
        return;
      }
      const sentAt = new Date();
      await updateDoc(doc(db, paths.applications, row.id), {
        paymentReminderSentAt: serverTimestamp(),
      }).catch(() => null);
      setRows((prev) =>
        prev.map((r) => (r.id === row.id ? { ...r, reminderSentAt: sentAt } : r)),
      );
      toast.success(`Hatırlatma maili gönderildi: ${row.email.trim()}`);
      setReminderTarget(null);
    } catch (error) {
      console.error("Hatırlatma maili hatası:", error);
      toast.error("Hatırlatma maili gönderilemedi.");
    } finally {
      setReminderSending(false);
    }
  }

  /* --- Seçenek listeleri --- */
  const optionLists = useMemo(() => {
    const schools = new Set<string>();
    const grades = new Set<string>();
    const exps = new Set<string>();
    for (const row of rows) {
      const s = rowSchool(row);
      if (s && s !== "—") schools.add(s);
      if (row.grade.trim()) grades.add(row.grade.trim());
      if (row.experience.trim()) exps.add(row.experience.trim());
    }
    const sorted = (set: Set<string>) =>
      Array.from(set).sort((a, b) => a.localeCompare(b, "tr"));
    return {
      schools: sorted(schools),
      grades: sorted(grades),
      exps: sorted(exps),
    };
  }, [rows]);

  /* --- Ödeme ve komite dışındaki süzgeçler --- */
  const baseRows = useMemo(() => {
    const q = normalize(deferredSearch);
    return rows.filter((row) => {
      if (statusFilter !== "hepsi" && row.status !== statusFilter) return false;
      if (roleFilter !== "hepsi" && row.applicantType !== roleFilter) return false;
      if (committeeFilter !== "hepsi" && rowCommitteeKey(row) !== committeeFilter)
        return false;
      if (schoolFilter !== "hepsi" && rowSchool(row) !== schoolFilter) return false;
      if (gradeFilter !== "hepsi" && row.grade.trim() !== gradeFilter) return false;
      if (expFilter !== "hepsi" && row.experience.trim() !== expFilter) return false;
      if (q) {
        const haystack = normalize(
          [row.name, row.email, row.phone, row.school, row.city, row.email].join(" "),
        );
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    rows,
    deferredSearch,
    statusFilter,
    roleFilter,
    committeeFilter,
    schoolFilter,
    gradeFilter,
    expFilter,
  ]);

  /* --- Sayaçlar (ödeme süzgeci hariç) --- */
  const stats = useMemo(() => {
    let paid = 0;
    for (const r of baseRows) if (r.paid) paid += 1;
    const total = baseRows.length;
    return {
      total,
      paid,
      unpaid: total - paid,
      rate: total ? Math.round((paid / total) * 100) : 0,
    };
  }, [baseRows]);

  /* --- Komite özeti (tüm kabul edilenler, ödeme durumuna göre) --- */
  const committeeSummary = useMemo(() => {
    const map = new Map<string, { key: string; label: string; total: number; paid: number }>();
    const add = (key: string, label: string, paid: boolean) => {
      const item = map.get(key) ?? { key, label, total: 0, paid: 0 };
      item.total += 1;
      if (paid) item.paid += 1;
      map.set(key, item);
    };
    for (const row of rows) {
      if (row.status !== "kabul") continue;
      if (row.applicantType === "admin") add(ADMIN_KEY, "Admin Ekibi", row.paid);
      else {
        const key = rowCommitteeKey(row);
        add(key, rowCommitteeLabel(row), row.paid);
      }
    }
    const order = [...committees.map((c) => c.id), NONE_KEY, ADMIN_KEY];
    return Array.from(map.values()).sort(
      (a, b) => order.indexOf(a.key) - order.indexOf(b.key),
    );
  }, [rows]);

  /* --- Ödeme süzgeci + sıralama --- */
  const visibleRows = useMemo(() => {
    const filtered = baseRows.filter((row) => {
      if (payFilter === "odedi") return row.paid;
      if (payFilter === "odemedi") return !row.paid;
      return true;
    });
    const sorted = [...filtered];
    switch (sortBy) {
      case "date-desc":
        sorted.sort(
          (a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0),
        );
        break;
      case "date-asc":
        sorted.sort(
          (a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0),
        );
        break;
      case "name-asc":
        sorted.sort((a, b) => a.name.localeCompare(b.name, "tr"));
        break;
      case "name-desc":
        sorted.sort((a, b) => b.name.localeCompare(a.name, "tr"));
        break;
      case "committee":
        sorted.sort(
          (a, b) =>
            rowCommitteeLabel(a).localeCompare(rowCommitteeLabel(b), "tr") ||
            a.name.localeCompare(b.name, "tr"),
        );
        break;
    }
    return sorted;
  }, [baseRows, payFilter, sortBy]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [
    deferredSearch,
    payFilter,
    statusFilter,
    roleFilter,
    committeeFilter,
    schoolFilter,
    gradeFilter,
    expFilter,
    sortBy,
  ]);

  const activeFilterCount =
    (payFilter !== "hepsi" ? 1 : 0) +
    (statusFilter !== "kabul" ? 1 : 0) +
    (roleFilter !== "hepsi" ? 1 : 0) +
    (committeeFilter !== "hepsi" ? 1 : 0) +
    (schoolFilter !== "hepsi" ? 1 : 0) +
    (gradeFilter !== "hepsi" ? 1 : 0) +
    (expFilter !== "hepsi" ? 1 : 0);

  function resetFilters() {
    setSearch("");
    setPayFilter("hepsi");
    setStatusFilter("kabul");
    setRoleFilter("hepsi");
    setCommitteeFilter("hepsi");
    setSchoolFilter("hepsi");
    setGradeFilter("hepsi");
    setExpFilter("hepsi");
    setSortBy("date-desc");
  }

  /* --- Toplu işaretleme (isim listesinden) --- */
  async function bulkMark() {
    const db = getDb();
    if (!db || bulkRunning) return;
    const names = bulkText
      .split(/[\n,;]+/)
      .map((n) => n.trim())
      .filter(Boolean);
    if (!names.length) {
      toast.error("Önce isim listesi girin.");
      return;
    }
    const byKey = new Map<string, AppRow[]>();
    for (const row of rows) {
      const key = normalize(row.name);
      const list = byKey.get(key) ?? [];
      list.push(row);
      byKey.set(key, list);
    }
    const targets = new Map<string, AppRow>();
    const unmatched: string[] = [];
    for (const name of names) {
      const nk = normalize(name);
      const key = NAME_ALIASES[nk] ?? nk;
      const matches = byKey.get(key) ?? [];
      if (!matches.length) {
        unmatched.push(name);
        continue;
      }
      for (const m of matches) if (!m.paid) targets.set(m.id, m);
    }
    if (!targets.size) {
      setBulkResult(
        unmatched.length
          ? `Eklenecek yeni kişi yok. Bulunamayan: ${unmatched.join(", ")}`
          : "Listedeki herkes zaten işaretli.",
      );
      return;
    }
    setBulkRunning(true);
    setBulkResult(null);
    let done = 0;
    let failed = 0;
    const ids = Array.from(targets.keys());
    for (let i = 0; i < ids.length; i += 8) {
      const chunk = ids.slice(i, i + 8);
      await Promise.all(
        chunk.map(async (id) => {
          try {
            await updateDoc(doc(db, paths.applications, id), {
              paid: true,
              paidAt: serverTimestamp(),
            });
            done += 1;
          } catch {
            failed += 1;
          }
        }),
      );
    }
    // Yerel listeyi de hemen güncelle
    const markedIds = new Set(ids);
    setRows((prev) =>
      prev.map((r) => (markedIds.has(r.id) ? { ...r, paid: true } : r)),
    );
    setBulkRunning(false);
    const parts = [`${done} kişi işaretlendi`];
    if (failed) parts.push(`${failed} kişi güncellenemedi`);
    if (unmatched.length) parts.push(`Bulunamayan: ${unmatched.join(", ")}`);
    setBulkResult(parts.join(" · "));
    if (done) toast.success(`${done} kişi ödendi olarak işaretlendi.`);
  }

  /* --- Görünüm --- */

  if (!firebaseEnabled) {
    return (
      <div className="rounded-xl border border-destructive/30 bg-destructive/8 p-6 text-[13.5px] leading-relaxed text-muted-foreground">
        Firebase yapılandırması bulunamadı. Proje kökündeki{" "}
        <code className="text-foreground">.env.local</code> dosyasına Firebase
        anahtarlarını ekleyin.
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-24">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-accent" />
        <span className="text-[13px] text-muted-foreground">
          Başvurular yükleniyor…
        </span>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="rounded-xl border border-destructive/30 bg-destructive/8 p-6 text-[13.5px] text-muted-foreground">
        {loadError}
      </div>
    );
  }

  const summaryCards = [
    {
      label: "Toplam",
      value: stats.total,
      hint: "Seçili filtredeki kişi",
      icon: Users,
      tone: "text-sky-400 border-sky-500/25 bg-sky-500/10",
    },
    {
      label: "Ödeyen",
      value: stats.paid,
      hint: `%${stats.rate} ödeme oranı`,
      icon: Wallet,
      tone: "text-emerald-400 border-emerald-500/25 bg-emerald-500/10",
    },
    {
      label: "Ödemeyen",
      value: stats.unpaid,
      hint: "Ödeme bekleyen",
      icon: Circle,
      tone: "text-rose-400 border-rose-500/25 bg-rose-500/10",
    },
  ];

  const selectClass =
    "h-10 w-full rounded-lg border border-border bg-white/[0.04] px-3 text-[13px] text-foreground outline-none transition-colors focus:border-accent/60 focus:ring-2 focus:ring-accent/20";

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* ÖZET KARTLARI */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {summaryCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-xl border border-border bg-card/70 p-3 sm:p-4"
            >
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    "flex size-7 items-center justify-center rounded-lg border sm:size-8",
                    card.tone,
                  )}
                >
                  <Icon className="size-3.5 sm:size-4" />
                </span>
                <span className="text-[11.5px] font-medium text-muted-foreground sm:text-[12.5px]">
                  {card.label}
                </span>
              </div>
              <div className="mt-2 text-[22px] font-bold leading-none text-foreground sm:text-[28px]">
                {card.value}
              </div>
              <div className="mt-1 truncate text-[11px] text-muted-foreground sm:text-[12px]">
                {card.hint}
              </div>
            </div>
          );
        })}
      </div>

      {/* KOMİTE ÖZETİ */}
      <section className="rounded-xl border border-border bg-card/60 p-3 sm:p-4">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 className="text-[13px] font-semibold text-foreground sm:text-[14px]">
            Komiteler · ödeyen / kabul edilen
          </h2>
          {committeeFilter !== "hepsi" && (
            <button
              type="button"
              onClick={() => setCommitteeFilter("hepsi")}
              className="text-[12px] font-medium text-accent hover:underline"
            >
              Komite süzgecini kaldır
            </button>
          )}
        </div>
        <div className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible">
          {committeeSummary.map((c) => {
            const active = committeeFilter === c.key;
            return (
              <button
                key={c.key}
                type="button"
                onClick={() =>
                  setCommitteeFilter((prev) => (prev === c.key ? "hepsi" : c.key))
                }
                className={cn(
                  "snap-start shrink-0 rounded-lg border px-3 py-2 text-left transition-colors",
                  active
                    ? "border-accent/50 bg-accent/15"
                    : "border-border bg-white/[0.03] hover:border-accent/40",
                )}
              >
                <div className="text-[12.5px] font-medium text-foreground">
                  {c.label}
                </div>
                <div className="mt-0.5 flex items-baseline gap-1 text-[12px]">
                  <span className="font-semibold text-emerald-400">{c.paid}</span>
                  <span className="text-muted-foreground">/ {c.total} ödedi</span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* ARAMA + FİLTRE */}
      <section className="rounded-xl border border-border bg-card/60 p-3 sm:p-4">
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="İsim, telefon, e-posta, okul ara…"
              autoComplete="off"
              className="h-11 w-full rounded-lg border border-border bg-white/[0.04] pl-9 pr-9 text-[14px] text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-accent/60 focus:ring-2 focus:ring-accent/20 sm:h-10 sm:text-[13.5px]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Aramayı temizle"
                className="absolute right-2.5 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className={cn(
              "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium transition-colors sm:h-10 md:hidden",
              showFilters || activeFilterCount
                ? "border-accent/50 bg-accent/15 text-accent"
                : "border-border bg-white/[0.04] text-muted-foreground",
            )}
          >
            <Filter className="size-4" />
            Filtre
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-accent/25 px-1.5 text-[11px] font-semibold">
                {activeFilterCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => downloadXlsx(rows)}
            className="hidden h-10 shrink-0 items-center gap-1.5 rounded-lg border border-accent/35 bg-accent/10 px-3 text-[13px] font-medium text-accent transition-colors hover:border-accent/60 hover:bg-accent/15 sm:inline-flex"
          >
            <Download className="size-4" />
            Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => downloadCsv(visibleRows)}
            className="hidden h-10 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-white/[0.04] px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:border-accent/40 hover:text-foreground sm:inline-flex"
          >
            <Download className="size-4" />
            CSV
          </button>
        </div>

        <div
          className={cn(
            "mt-3 grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4 lg:grid-cols-4",
            showFilters ? "grid" : "hidden md:grid",
          )}
        >
          <SelectBox
            label="Ödeme"
            value={payFilter}
            onChange={(v) => setPayFilter(v as PayFilter)}
            options={[
              { value: "hepsi", label: "Hepsi" },
              { value: "odedi", label: "Ödedi" },
              { value: "odemedi", label: "Ödemedi" },
            ]}
          />
          <SelectBox
            label="Durum"
            value={statusFilter}
            onChange={(v) => setStatusFilter(v as StatusFilter)}
            options={[
              { value: "hepsi", label: "Hepsi" },
              { value: "kabul", label: "Kabul Edildi" },
              { value: "yeni", label: "Yeni" },
              { value: "red", label: "Reddedildi" },
            ]}
          />
          <SelectBox
            label="Tür"
            value={roleFilter}
            onChange={(v) => setRoleFilter(v as RoleFilter)}
            options={[
              { value: "hepsi", label: "Hepsi" },
              { value: "delege", label: "Delege" },
              { value: "chair", label: "Chair" },
              { value: "admin", label: "Admin" },
            ]}
          />
          <SelectBox
            label="Kabul edilen komite"
            value={committeeFilter}
            onChange={setCommitteeFilter}
            options={[
              { value: "hepsi", label: "Hepsi" },
              ...committees.map((c) => ({ value: c.id, label: c.name })),
              { value: NONE_KEY, label: "Komite Seçilmemiş" },
              { value: ADMIN_KEY, label: "Admin Ekibi" },
            ]}
          />
          <SelectBox
            label="Okul"
            value={schoolFilter}
            onChange={setSchoolFilter}
            options={[
              { value: "hepsi", label: "Hepsi" },
              ...optionLists.schools.map((s) => ({ value: s, label: s })),
            ]}
          />
          <SelectBox
            label="Sınıf"
            value={gradeFilter}
            onChange={setGradeFilter}
            options={[
              { value: "hepsi", label: "Hepsi" },
              ...optionLists.grades.map((g) => ({ value: g, label: g })),
            ]}
          />
          <SelectBox
            label="Deneyim"
            value={expFilter}
            onChange={setExpFilter}
            options={[
              { value: "hepsi", label: "Hepsi" },
              ...optionLists.exps.map((e) => ({ value: e, label: e })),
            ]}
          />
        </div>

        <div
          className={cn(
            "mt-3 items-center justify-between gap-2",
            showFilters ? "flex flex-wrap" : "hidden md:flex",
          )}
        >
          <div className="flex items-center gap-2">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortMode)}
              aria-label="Sıralama"
              className={cn(selectClass, "w-auto")}
            >
              <option value="date-desc">Kayıt: yeni → eski</option>
              <option value="date-asc">Kayıt: eski → yeni</option>
              <option value="name-asc">İsim: A → Z</option>
              <option value="name-desc">İsim: Z → A</option>
              <option value="committee">Komiteye göre</option>
            </select>
            {sortBy.startsWith("name") ? (
              <ArrowDownAZ className="hidden size-4 text-muted-foreground sm:block" />
            ) : sortBy === "committee" ? (
              <ArrowUpAZ className="hidden size-4 text-muted-foreground sm:block" />
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => downloadXlsx(rows)}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-accent/35 bg-accent/10 px-3 text-[13px] font-medium text-accent transition-colors hover:border-accent/60 hover:bg-accent/15 sm:hidden"
            >
              <Download className="size-4" />
              Excel
            </button>
            <button
              type="button"
              onClick={() => downloadCsv(visibleRows)}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-white/[0.04] px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:border-accent/40 hover:text-foreground sm:hidden"
            >
              <Download className="size-4" />
              CSV
            </button>
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-white/[0.04] px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:border-accent/40 hover:text-foreground"
            >
              <RotateCcw className="size-4" />
              Sıfırla
            </button>
          </div>
        </div>
      </section>

      {/* TOPLU İŞARETLEME */}
      <section className="rounded-xl border border-border bg-card/60 p-3 sm:p-4">
        <button
          type="button"
          onClick={() => setBulkOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-2 text-left"
        >
          <span className="text-[13px] font-semibold text-foreground sm:text-[14px]">
            İsim listesinden toplu işaretle
          </span>
          <span className="text-[12px] text-muted-foreground">
            {bulkOpen ? "Kapat" : "Aç"}
          </span>
        </button>
        {bulkOpen && (
          <div className="mt-3 space-y-2">
            <p className="text-[12.5px] leading-relaxed text-muted-foreground">
              Her satıra bir ad soyad yazın. İsimler başvurularla
              karşılaştırılır ve eşleşenler &quot;ödedi&quot; olarak işaretlenir.
            </p>
            <textarea
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              rows={6}
              placeholder={"Melike Başkaya\nArda Çevik\n…"}
              className="w-full rounded-lg border border-border bg-white/[0.04] p-3 text-[13px] leading-relaxed text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-accent/60 focus:ring-2 focus:ring-accent/20"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setBulkText(CONFIRMED_PAID.join("\n"))}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border bg-white/[0.04] px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:border-accent/40 hover:text-foreground"
              >
                Onaylı listeyi doldur ({CONFIRMED_PAID.length})
              </button>
              <button
                type="button"
                onClick={bulkMark}
                disabled={bulkRunning}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
              >
                <Check className="size-4" />
                {bulkRunning ? "İşaretleniyor…" : "İşaretle"}
              </button>
            </div>
            {bulkResult && (
              <p className="text-[12.5px] text-muted-foreground">{bulkResult}</p>
            )}
          </div>
        )}
      </section>

      {/* LİSTE */}
      <section>
        <div className="mb-2 flex items-center justify-between px-1">
          <span className="text-[12.5px] text-muted-foreground">
            {visibleRows.length} kişi bulundu
            {visibleRows.length > visibleCount
              ? ` · ${visibleCount} tanesi gösteriliyor`
              : ""}
          </span>
          {(payFilter !== "hepsi" || committeeFilter !== "hepsi") && (
            <span className="text-[12px] text-muted-foreground">
              {payFilter === "odedi"
                ? "Sadece ödeyenler"
                : payFilter === "odemedi"
                  ? "Sadece ödemeyenler"
                  : ""}
            </span>
          )}
        </div>

        {visibleRows.length === 0 ? (
          <div className="rounded-xl border border-border bg-card/60 p-10 text-center text-[13.5px] text-muted-foreground">
            Bu filtreye uyan kişi yok.
          </div>
        ) : (
          <ul className="space-y-2">
            {visibleRows.slice(0, visibleCount).map((row) => {
              const saving = savingIds.has(row.id);
              return (
                <li
                  key={row.id}
                  className={cn(
                    "flex items-start gap-3 rounded-xl border p-3 transition-colors sm:items-center sm:p-3.5",
                    row.paid
                      ? "border-emerald-500/25 bg-emerald-500/[0.06]"
                      : "border-border bg-card/60",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setPaid(row, !row.paid)}
                    disabled={saving}
                    aria-pressed={row.paid}
                    aria-label={`${row.name} ödeme durumunu değiştir`}
                    className={cn(
                      "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border-2 transition-all sm:mt-0 sm:size-8",
                      row.paid
                        ? "border-emerald-400 bg-emerald-500 text-white"
                        : "border-border bg-white/[0.03] text-transparent hover:border-emerald-400/60",
                      saving && "opacity-60",
                    )}
                  >
                    <Check className="size-5" strokeWidth={3} />
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-[14px] font-semibold text-foreground sm:text-[14.5px]">
                        {row.name}
                      </span>
                      <span className="rounded-md border border-border bg-white/[0.04] px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground">
                        {ROLE_LABEL[row.applicantType]}
                      </span>
                      <span
                        className={cn(
                          "rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium",
                          STATUS_BADGE[row.status],
                        )}
                      >
                        {STATUS_LABEL[row.status]}
                      </span>
                      <span className="rounded-md border border-accent/25 bg-accent/10 px-1.5 py-0.5 text-[10.5px] font-medium text-accent">
                        {rowCommitteeLabel(row)}
                      </span>
                    </div>
                    <div className="mt-1 truncate text-[12px] text-muted-foreground sm:text-[12.5px]">
                      {rowSchool(row)}
                      {row.city ? ` · ${row.city}` : ""}
                      {row.grade ? ` · ${row.grade}` : ""}
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-x-2 text-[11.5px] text-muted-foreground/80">
                      {row.phone && <span>{row.phone}</span>}
                      {row.email && (
                        <span className="truncate">{row.email}</span>
                      )}
                    </div>
                  </div>

                  <span
                    className={cn(
                      "hidden shrink-0 rounded-lg border px-2.5 py-1 text-[12px] font-semibold sm:block",
                      row.paid
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                        : "border-border bg-white/[0.03] text-muted-foreground",
                    )}
                  >
                    {row.paid ? "Ödedi" : "Ödemedi"}
                  </span>

                  {!row.paid && (() => {
                    const wa = whatsappNumber(row.phone);
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          if (!wa) {
                            toast.error("Kişinin geçerli telefon numarası yok.");
                            return;
                          }
                          window.open(
                            `https://wa.me/${wa}?text=${encodeURIComponent(whatsappMessage(row))}`,
                            "_blank",
                            "noopener,noreferrer",
                          );
                        }}
                        title={
                          wa
                            ? "WhatsApp'tan ödeme zamanını sor"
                            : "Telefon numarası eksik"
                        }
                        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 text-[12px] font-medium text-emerald-400 transition-colors hover:border-emerald-500/60 hover:bg-emerald-500/15"
                      >
                        <MessageCircle className="size-3.5" />
                        <span className="hidden sm:inline">WhatsApp</span>
                      </button>
                    );
                  })()}

                  {!row.paid && (
                    <button
                      type="button"
                      onClick={() => setReminderTarget(row)}
                      title={
                        row.reminderSentAt
                          ? `Son hatırlatma: ${row.reminderSentAt.toLocaleString("tr-TR")}`
                          : "Ödeme hatırlatma maili gönder"
                      }
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-accent/35 bg-accent/10 px-2.5 text-[12px] font-medium text-accent transition-colors hover:border-accent/60 hover:bg-accent/15"
                    >
                      <Mail className="size-3.5" />
                      <span className="hidden sm:inline">Hatırlatma Gönder</span>
                      <span className="sm:hidden">Hatırlat</span>
                      {row.reminderSentAt && (
                        <span
                          className="size-1.5 rounded-full bg-accent"
                          aria-hidden
                        />
                      )}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {visibleRows.length > visibleCount && (
          <div className="mt-3 flex justify-center">
            <button
              type="button"
              onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
              className="h-11 rounded-lg border border-border bg-white/[0.04] px-5 text-[13px] font-medium text-foreground transition-colors hover:border-accent/40"
            >
              Daha fazla göster ({visibleRows.length - visibleCount} kişi daha)
            </button>
          </div>
        )}
      </section>

      {reminderTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (!reminderSending) setReminderTarget(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-[15px] font-semibold text-foreground">
              Ödeme hatırlatması gönder
            </h3>
            <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
              <strong className="text-foreground">{reminderTarget.name}</strong>{" "}
              adlı kişiye son ödeme tarihi{" "}
              <strong className="text-foreground">21 Aralık 2026, Pazartesi</strong>{" "}
              olan hatırlatma maili gönderilecek.
            </p>
            <p className="mt-1.5 break-all text-[12.5px] text-muted-foreground">
              {reminderTarget.email.trim() || "E-posta adresi yok"}
            </p>
            {reminderTarget.reminderSentAt && (
              <p className="mt-2 text-[12px] text-amber-400">
                Daha önce gönderildi:{" "}
                {reminderTarget.reminderSentAt.toLocaleString("tr-TR")}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReminderTarget(null)}
                disabled={reminderSending}
                className="inline-flex h-10 items-center rounded-lg border border-border bg-white/[0.04] px-4 text-[13px] font-medium text-muted-foreground transition-colors hover:border-accent/40 hover:text-foreground disabled:opacity-60"
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={sendReminder}
                disabled={reminderSending || !reminderTarget.email.trim()}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
              >
                <Mail className="size-4" />
                {reminderSending ? "Gönderiliyor…" : "Gönder"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Küçük yardımcı bileşen                                              */
/* ------------------------------------------------------------------ */

function SelectBox({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11.5px] font-medium text-muted-foreground">
        {label}
      </span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full rounded-lg border border-border bg-white/[0.04] px-2.5 text-[13px] text-foreground outline-none transition-colors focus:border-accent/60 focus:ring-2 focus:ring-accent/20"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
