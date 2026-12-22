"use client";

import { useState } from "react";
import {
  Award,
  CheckCircle2,
  FilePlus2,
  Save,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { committees } from "@/constants/committees";
import { OTHER_SCHOOL_VALUE } from "@/constants/schools";
import { SchoolCombobox } from "@/components/site/school-combobox";
import { CommitteeSelect } from "@/components/site/committee-select";
import {
  createManualApplication,
  type ApplicantType,
  type ApplicationStatus,
} from "@/lib/submissions";

type Errors = Partial<
  Record<
    | "name"
    | "email"
    | "phone"
    | "school"
    | "schoolOther"
    | "grade"
    | "city"
    | "address"
    | "experience"
    | "pastConferencesAndAwards"
    | "choice1"
    | "choice2"
    | "choice3"
    | "motivation",
    string
  >
>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MIN_MOTIVATION = 80;

const GRADE_OPTIONS = [
  "Hazırlık",
  "9. Sınıf",
  "10. Sınıf",
  "11. Sınıf",
  "12. Sınıf",
  "Mezun",
] as const;

const EXPERIENCE_OPTIONS = ["0", "1-3", "3-5", "5+", "10+"] as const;
type Experience = (typeof EXPERIENCE_OPTIONS)[number];

const APPLICANT_TYPES: {
  id: ApplicantType;
  label: string;
  desc: string;
  icon: typeof Users;
}[] = [
  { id: "delege", label: "Delege", desc: "Katılımcı", icon: Users },
  { id: "chair", label: "Chair", desc: "Komite Başkanı", icon: Award },
  { id: "admin", label: "Admin", desc: "İdari Ekip", icon: ShieldCheck },
];

const STATUS_OPTIONS: { id: ApplicationStatus; label: string }[] = [
  { id: "yeni", label: "Yeni" },
  { id: "kabul", label: "Kabul Edildi" },
  { id: "red", label: "Reddedildi" },
];

/** Telefon formatlama: (5XX) XXX XX XX */
function formatPhoneNumber(val: string): string {
  let digits = val.replace(/\D/g, "");
  if (digits.startsWith("90")) digits = digits.slice(2);
  if (digits.startsWith("0")) digits = digits.slice(1);
  digits = digits.slice(0, 10);

  if (digits.length === 0) return "";
  if (digits.length <= 3) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
  if (digits.length <= 8)
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)} ${digits.slice(6)}`;
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)} ${digits.slice(6, 8)} ${digits.slice(8, 10)}`;
}

const inputClass =
  "mt-1.5 h-11 w-full rounded-lg border border-border bg-white/[0.04] px-3.5 text-[14px] text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-accent/60 focus:ring-2 focus:ring-accent/20 aria-invalid:border-destructive";
const textareaClass =
  "mt-1.5 w-full resize-none rounded-lg border border-border bg-white/[0.04] px-3.5 py-2.5 text-[14px] leading-relaxed text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-accent/60 focus:ring-2 focus:ring-accent/20 aria-invalid:border-destructive";
const selectClass =
  "h-10 w-full rounded-lg border border-border bg-white/[0.04] px-3 text-[13px] text-foreground outline-none transition-colors focus:border-accent/60 focus:ring-2 focus:ring-accent/20";

function FieldError({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-1.5 text-[12px] text-destructive" role="alert">
      {children}
    </p>
  );
}

function Section({
  no,
  title,
  detail,
}: {
  no: string;
  title: string;
  detail?: string;
}) {
  return (
    <div className="mb-4">
      <div className="flex items-baseline gap-2">
        <span className="tnum text-xs font-semibold text-accent">{no}</span>
        <h3 className="text-[15px] font-semibold text-foreground">{title}</h3>
      </div>
      {detail && (
        <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
          {detail}
        </p>
      )}
    </div>
  );
}

export function ManualApplication() {
  const [selectedType, setSelectedType] = useState<ApplicantType>("delege");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("Eskişehir");
  const [school, setSchool] = useState("");
  const [schoolOther, setSchoolOther] = useState("");
  const [grade, setGrade] = useState("");
  const [address, setAddress] = useState("");
  const [experience, setExperience] = useState<Experience>("0");
  const [pastConferencesAndAwards, setPastConferencesAndAwards] = useState("");
  const [choices, setChoices] = useState({ c1: "", c2: "", c3: "" });
  const [motivation, setMotivation] = useState("");
  const [status, setStatus] = useState<ApplicationStatus>("yeni");
  const [assignedCommittee, setAssignedCommittee] = useState("");
  const [paid, setPaid] = useState(false);

  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [savedName, setSavedName] = useState<string | null>(null);
  const [schoolBoxKey, setSchoolBoxKey] = useState(0);

  const applicantType = selectedType;

  function resetForm() {
    setName("");
    setEmail("");
    setPhone("");
    setCity("Eskişehir");
    setSchool("");
    setSchoolOther("");
    setGrade("");
    setAddress("");
    setExperience("0");
    setPastConferencesAndAwards("");
    setChoices({ c1: "", c2: "", c3: "" });
    setMotivation("");
    setStatus("yeni");
    setAssignedCommittee("");
    setPaid(false);
    setErrors({});
    setSchoolBoxKey((k) => k + 1);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving) return;

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const cleanDigits = phone.replace(/\D/g, "");
    const trimmedCity = city.trim();
    const trimmedAddress = address.trim();
    const trimmedSchoolOther = schoolOther.trim();
    const trimmedPastConferences = pastConferencesAndAwards.trim();
    const trimmedMotivation = motivation.trim();

    const next: Errors = {};
    if (trimmedName.length < 3) next.name = "Ad ve soyadını eksiksiz yazın.";
    if (!EMAIL_RE.test(trimmedEmail))
      next.email = "Geçerli bir e-posta adresi girin.";
    if (cleanDigits.length !== 10)
      next.phone = "10 haneli telefon numarasını girin (Örn: 5XX XXX XX XX).";
    if (trimmedCity.length < 2) next.city = "Şehir alanını doldurun.";
    if (!school) {
      next.school = "Okul seçin.";
    } else if (school === OTHER_SCHOOL_VALUE && trimmedSchoolOther.length < 3) {
      next.schoolOther = "Okul adını yazın.";
    }
    if (!grade) next.grade = "Sınıf seçin.";
    if (trimmedAddress.length < 10)
      next.address = "Açık adresi mahalle/cadde/bina no ile yazın.";

    if (applicantType !== "admin") {
      if (!choices.c1) next.choice1 = "1. komite tercihini seçin.";
      if (!choices.c2) next.choice2 = "2. komite tercihini seçin.";
      if (!choices.c3) next.choice3 = "3. komite tercihini seçin.";
    }

    if (experience !== "0" && !trimmedPastConferences) {
      next.pastConferencesAndAwards =
        `Deneyim sayısı ${experience} seçildiği için katılınan etkinlikleri yazın.`;
    }

    if (trimmedMotivation.length < MIN_MOTIVATION) {
      next.motivation = `Motivasyon metni en az ${MIN_MOTIVATION} karakter olmalı (${trimmedMotivation.length}/${MIN_MOTIVATION}).`;
    }

    setErrors(next);
    if (Object.keys(next).length > 0) {
      toast.error("Formda eksik veya hatalı alanlar var.", {
        description: "Kırmızı ile işaretlenen alanları kontrol edin.",
      });
      return;
    }

    const isOtherSchool = school === OTHER_SCHOOL_VALUE;
    const effectiveSchool = isOtherSchool ? trimmedSchoolOther : school;
    const effectiveChoices =
      applicantType === "admin" ? [] : [choices.c1, choices.c2, choices.c3];
    const effectivePastConferences =
      trimmedPastConferences || (experience === "0" ? "Yok (İlk deneyimim)" : "");

    setSaving(true);
    try {
      const res = await createManualApplication({
        applicantType,
        name: trimmedName,
        email: trimmedEmail,
        phone: `+90 ${phone}`,
        city: trimmedCity,
        school: effectiveSchool,
        schoolOther: isOtherSchool ? trimmedSchoolOther : "",
        grade,
        address: trimmedAddress,
        experience,
        pastConferencesAndAwards: effectivePastConferences,
        choices: effectiveChoices,
        motivation: trimmedMotivation,
        status,
        assignedCommittee:
          status === "kabul" && applicantType !== "admin"
            ? assignedCommittee
            : "",
        paid,
      });

      if (!res.success) {
        if (res.reason === "DUPLICATE") {
          toast.error("Bu telefon numarasıyla kayıtlı başvuru var.", {
            description: res.message
              ? `Mevcut kayıt: ${res.message}`
              : undefined,
            duration: 7000,
          });
        } else if (res.reason === "NO_DB") {
          toast.error("Firebase yapılandırması bulunamadı.");
        } else {
          toast.error("Başvuru kaydedilemedi.", {
            description: res.message || "Firestore yazma iznini kontrol edin.",
          });
        }
        return;
      }

      setSavedName(trimmedName);
      toast.success("Başvuru kaydedildi.", {
        description: `${trimmedName} — Delege Başvuruları listesine eklendi.`,
      });
      resetForm();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Bilinmeyen bir hata oluştu.";
      toast.error("Başvuru kaydedilemedi.", { description: message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4">
      <div className="rounded-xl border border-border bg-card/60 p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-accent/30 bg-accent/10 text-accent">
            <FilePlus2 className="size-4" />
          </span>
          <div>
            <h2 className="text-[15px] font-semibold text-foreground">
              Elle Başvuru Ekle
            </h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
              Formdaki tüm alanları doldurup başvuruyu doğrudan veritabanına
              kaydedin. Kayıt, Delege Başvuruları listesinde normal
              başvurularla birlikte görünür; durum, komite ve ödeme bilgisini
              buradan seçebilirsiniz.
            </p>
          </div>
        </div>
        {savedName && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[13px] text-emerald-400">
            <CheckCircle2 className="size-4 shrink-0" />
            <span>
              <strong className="text-foreground">{savedName}</strong> kaydedildi.
              Yeni başvuru için formu doldurabilirsiniz.
            </span>
          </div>
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        noValidate
        className="rounded-xl border border-border bg-card/60 p-4 sm:p-6"
      >
        {/* BAŞVURU TÜRÜ */}
        <Section
          no="01"
          title="Başvuru Türü"
          detail="Başvurunun hangi rolde kaydedileceğini seçin."
        />
        <div className="grid gap-2 sm:grid-cols-3">
          {APPLICANT_TYPES.map((t) => {
            const isSelected = applicantType === t.id;
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSelectedType(t.id);
                  setErrors({});
                }}
                className={cn(
                  "flex items-center gap-3 rounded-lg border p-3 text-left transition-all duration-200",
                  isSelected
                    ? "border-accent bg-accent/15 text-foreground ring-1 ring-accent"
                    : "border-border bg-white/[0.03] text-muted-foreground hover:border-accent/40 hover:text-foreground",
                )}
              >
                <span
                  className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-lg",
                    isSelected
                      ? "bg-accent text-background"
                      : "bg-white/5 text-muted-foreground",
                  )}
                >
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-semibold text-foreground">
                    {t.label}
                  </span>
                  <span className="block text-[11.5px] text-muted-foreground">
                    {t.desc}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {/* KİŞİSEL BİLGİLER */}
        <div className="mt-8 border-t border-border pt-6">
          <Section
            no="02"
            title="Kişisel Bilgiler"
            detail="İletişim ve okul bilgileri."
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="manual-name" className="text-[12.5px] font-medium text-foreground">
                Ad Soyad <span className="text-accent">*</span>
              </label>
              <input
                id="manual-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Adı Soyadı"
                aria-invalid={Boolean(errors.name)}
                className={inputClass}
              />
              {errors.name && <FieldError>{errors.name}</FieldError>}
            </div>

            <div>
              <label htmlFor="manual-email" className="text-[12.5px] font-medium text-foreground">
                E-posta <span className="text-accent">*</span>
              </label>
              <input
                id="manual-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ornek@eposta.com"
                aria-invalid={Boolean(errors.email)}
                className={inputClass}
              />
              {errors.email && <FieldError>{errors.email}</FieldError>}
            </div>

            <div>
              <label htmlFor="manual-phone" className="text-[12.5px] font-medium text-foreground">
                Telefon Numarası <span className="text-accent">*</span>
              </label>
              <div
                className={cn(
                  "mt-1.5 flex h-11 w-full rounded-lg border border-border bg-white/[0.04] transition-colors focus-within:border-accent/60 focus-within:ring-2 focus-within:ring-accent/20",
                  errors.phone && "border-destructive",
                )}
              >
                <span className="inline-flex select-none items-center rounded-l-lg border-r border-border bg-white/[0.04] px-3 text-[13.5px] font-semibold text-accent">
                  +90
                </span>
                <input
                  id="manual-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(formatPhoneNumber(e.target.value))}
                  placeholder="(5XX) XXX XX XX"
                  maxLength={15}
                  aria-invalid={Boolean(errors.phone)}
                  className="h-full w-full rounded-r-lg bg-transparent px-3.5 text-[14px] text-foreground outline-none placeholder:text-muted-foreground/60"
                />
              </div>
              {errors.phone && <FieldError>{errors.phone}</FieldError>}
            </div>

            <div>
              <label htmlFor="manual-city" className="text-[12.5px] font-medium text-foreground">
                Şehir <span className="text-accent">*</span>
              </label>
              <input
                id="manual-city"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Eskişehir"
                aria-invalid={Boolean(errors.city)}
                className={inputClass}
              />
              {errors.city && <FieldError>{errors.city}</FieldError>}
            </div>

            <div className="sm:col-span-2">
              <label className="text-[12.5px] font-medium text-foreground">
                Okul <span className="text-accent">*</span>
              </label>
              <div className="mt-1.5">
                <SchoolCombobox
                  key={schoolBoxKey}
                  value={school}
                  otherValue={schoolOther}
                  onChange={(s, other) => {
                    setSchool(s);
                    setSchoolOther(other);
                  }}
                  error={errors.school || errors.schoolOther}
                />
              </div>
              {errors.school && <FieldError>{errors.school}</FieldError>}
              {errors.schoolOther && (
                <FieldError>{errors.schoolOther}</FieldError>
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="text-[12.5px] font-medium text-foreground">
                Sınıf <span className="text-accent">*</span>
              </label>
              <div className="mt-1.5 grid grid-cols-3 gap-2 sm:grid-cols-6">
                {GRADE_OPTIONS.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGrade(g)}
                    aria-pressed={grade === g}
                    className={cn(
                      "flex h-10 items-center justify-center rounded-lg border text-[13px] font-medium transition-colors",
                      grade === g
                        ? "border-accent bg-accent/15 text-accent"
                        : "border-border bg-white/[0.03] text-muted-foreground hover:border-accent/40 hover:text-foreground",
                    )}
                  >
                    {g}
                  </button>
                ))}
              </div>
              {errors.grade && <FieldError>{errors.grade}</FieldError>}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="manual-address" className="text-[12.5px] font-medium text-foreground">
                Açık Adres <span className="text-accent">*</span>
              </label>
              <textarea
                id="manual-address"
                rows={2}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Mahalle, cadde/sokak, bina no, daire, ilçe / il"
                aria-invalid={Boolean(errors.address)}
                className={textareaClass}
              />
              {errors.address && <FieldError>{errors.address}</FieldError>}
            </div>
          </div>
        </div>

        {/* KOMİTE TERCİHLERİ */}
        {applicantType !== "admin" && (
          <div className="mt-8 border-t border-border pt-6">
            <Section
              no="03"
              title="Komite Tercihleri"
              detail="Başvurudaki 1., 2. ve 3. komite tercihleri."
            />
            <div className="grid gap-4 sm:grid-cols-3">
              {(["c1", "c2", "c3"] as const).map((slot, i) => {
                const errorMsg =
                  i === 0
                    ? errors.choice1
                    : i === 1
                      ? errors.choice2
                      : errors.choice3;
                const disabledIds = [
                  slot !== "c1" ? choices.c1 : "",
                  slot !== "c2" ? choices.c2 : "",
                  slot !== "c3" ? choices.c3 : "",
                ].filter(Boolean);

                return (
                  <div key={slot}>
                    <label className="text-[12.5px] font-medium text-muted-foreground">
                      {i + 1}. Tercih <span className="text-accent">*</span>
                    </label>
                    <div className="mt-1.5">
                      <CommitteeSelect
                        slotLabel={`${i + 1}. Tercih`}
                        value={choices[slot]}
                        onChange={(id) =>
                          setChoices((prev) => ({ ...prev, [slot]: id }))
                        }
                        disabledIds={disabledIds}
                        error={errorMsg}
                      />
                    </div>
                    {errorMsg && <FieldError>{errorMsg}</FieldError>}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* DENEYİM */}
        <div className="mt-8 border-t border-border pt-6">
          <Section
            no={applicantType === "admin" ? "03" : "04"}
            title="Geçmiş Deneyim ve Tecrübe"
            detail="Daha önce katılınan çalıştay veya MUN sayısı ve tecrübeler."
          />
          <div className="flex flex-wrap gap-2">
            {EXPERIENCE_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setExperience(option)}
                aria-pressed={experience === option}
                className={cn(
                  "flex h-10 min-w-14 items-center justify-center rounded-lg border px-4 text-[13px] font-medium transition-colors",
                  experience === option
                    ? "border-accent bg-accent/15 text-accent"
                    : "border-border bg-white/[0.03] text-muted-foreground hover:border-accent/40 hover:text-foreground",
                )}
              >
                {option}
              </button>
            ))}
          </div>

          <div className="mt-4">
            <label
              htmlFor="manual-past"
              className="text-[12.5px] font-medium text-foreground"
            >
              Katılınan çalıştay / MUN isimleri ve ödüller{" "}
              {experience === "0" ? (
                <span className="text-[11.5px] font-normal text-muted-foreground">
                  (İlk katılımsa boş bırakılabilir)
                </span>
              ) : (
                <span className="text-accent">*</span>
              )}
            </label>
            <textarea
              id="manual-past"
              rows={3}
              value={pastConferencesAndAwards}
              onChange={(e) => setPastConferencesAndAwards(e.target.value)}
              placeholder="Örn: HASAL'24 (Best Delegate), ALÇAL'25 (Delege)..."
              aria-invalid={Boolean(errors.pastConferencesAndAwards)}
              className={textareaClass}
            />
            {errors.pastConferencesAndAwards && (
              <FieldError>{errors.pastConferencesAndAwards}</FieldError>
            )}
          </div>
        </div>

        {/* MOTİVASYON */}
        <div className="mt-8 border-t border-border pt-6">
          <Section
            no={applicantType === "admin" ? "04" : "05"}
            title="Motivasyon Metni"
            detail={`En az ${MIN_MOTIVATION} karakter.`}
          />
          <textarea
            id="manual-motivation"
            rows={5}
            value={motivation}
            onChange={(e) => setMotivation(e.target.value)}
            placeholder="Başvuranın motivasyon metni..."
            aria-invalid={Boolean(errors.motivation)}
            className={textareaClass}
          />
          <div className="mt-1.5 flex items-start justify-between gap-4">
            <span className="text-[11.5px] text-destructive" role="alert">
              {errors.motivation}
            </span>
            <span
              className={cn(
                "tnum shrink-0 text-[11.5px] font-medium",
                motivation.trim().length >= MIN_MOTIVATION
                  ? "text-accent"
                  : "text-muted-foreground",
              )}
            >
              {motivation.trim().length} / {MIN_MOTIVATION} karakter
            </span>
          </div>
        </div>

        {/* DURUM, KOMİTE VE ÖDEME */}
        <div className="mt-8 border-t border-border pt-6">
          <Section
            no={applicantType === "admin" ? "05" : "06"}
            title="Kayıt Durumu ve Ödeme"
            detail="Kayıt hangi durumla oluşturulsun?"
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="text-[12.5px] font-medium text-foreground">
                Durum
              </label>
              <div className="mt-1.5 grid grid-cols-3 gap-2">
                {STATUS_OPTIONS.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setStatus(s.id);
                      if (s.id !== "kabul") setAssignedCommittee("");
                    }}
                    aria-pressed={status === s.id}
                    className={cn(
                      "flex h-10 items-center justify-center rounded-lg border text-[12.5px] font-medium transition-colors",
                      status === s.id
                        ? "border-accent bg-accent/15 text-accent"
                        : "border-border bg-white/[0.03] text-muted-foreground hover:border-accent/40 hover:text-foreground",
                    )}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {status === "kabul" && applicantType !== "admin" && (
              <label className="block">
                <span className="mb-1.5 block text-[12.5px] font-medium text-foreground">
                  Kabul Edilen Komite
                </span>
                <select
                  value={assignedCommittee}
                  onChange={(e) => setAssignedCommittee(e.target.value)}
                  className={selectClass}
                >
                  <option value="">Seçilmedi</option>
                  {committees.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <button
            type="button"
            onClick={() => setPaid((v) => !v)}
            aria-pressed={paid}
            className={cn(
              "mt-4 inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-[12.5px] font-medium transition-colors",
              paid
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                : "border-border bg-white/[0.03] text-muted-foreground hover:border-accent/40 hover:text-foreground",
            )}
          >
            <span
              className={cn(
                "flex size-4 items-center justify-center rounded border",
                paid
                  ? "border-emerald-400 bg-emerald-500 text-white"
                  : "border-border",
              )}
            >
              {paid && <CheckCircle2 className="size-3.5" />}
            </span>
            Ödeme alındı olarak işaretle
          </button>
        </div>

        {/* BUTONLAR */}
        <div className="mt-8 flex flex-col-reverse items-center gap-2 border-t border-border pt-6 sm:flex-row sm:justify-between">
          <button
            type="button"
            onClick={resetForm}
            disabled={saving}
            className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-white/[0.03] px-4 text-[13px] font-medium text-muted-foreground transition-colors hover:border-accent/40 hover:text-foreground disabled:opacity-60 sm:w-auto"
          >
            <Trash2 className="size-4" />
            Formu Temizle
          </button>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-11 w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-primary px-6 text-[14px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50 sm:w-auto"
          >
            <Save className="size-4" />
            {saving ? "Kaydediliyor..." : "Başvuruyu Kaydet"}
          </button>
        </div>
      </form>
    </div>
  );
}
