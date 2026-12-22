import {
  addDoc,
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from "firebase/firestore";
import { getDb, paths } from "@/lib/firebase";

export type ApplicationStatus = "yeni" | "kabul" | "red";
export type ApplicantType = "delege" | "chair" | "admin";

export type SubmitResult =
  | { success: true }
  | { success: false; reason: "ALREADY_EXISTS" | "NO_DB" | "ERROR" };

export type DelegateApplication = {
  id: string;
  applicantType?: ApplicantType;
  name: string;
  email: string;
  phone: string;
  school: string;
  schoolOther?: string;
  grade: string;
  city: string;
  /** Başvuranın kendi ev adresi. */
  address: string;
  experience: string;
  /** Daha önce katıldığınız çalıştay / MUN isimleri ve aldığınız ödüller */
  pastConferencesAndAwards?: string;
  awards?: string;
  choices: string[];
  motivation: string;
  status: ApplicationStatus;
  assignedCommittee?: string;
  decisionEmailSent?: boolean;
  decisionEmailType?: "kabul" | "red";
  decisionEmailSentAt?: string;
  createdAt: Date | null;
};

export type SponsorRequest = {
  id: string;
  org: string;
  person: string;
  role: string;
  email: string;
  phone: string;
  kind: string;
  areas: string[];
  message: string;
  status: ApplicationStatus;
  createdAt: Date | null;
};

/** Firestore Timestamp'i Date'e çevirir; alan yoksa null döner. */
export function toDate(value: unknown): Date | null {
  if (!value) return null;
  const ts = value as Timestamp;
  return typeof ts.toDate === "function" ? ts.toDate() : null;
}

/**
 * Kaydı Firestore'a yazar.
 * Firebase yapılandırılmamışsa false döner; çağıran taraf bu durumda
 * e-posta taslağı açmaya geri düşer.
 */
async function submit(path: string, data: Record<string, unknown>) {
  const db = getDb();
  if (!db) return false;

  await addDoc(collection(db, path), {
    ...data,
    status: "yeni",
    createdAt: serverTimestamp(),
  });
  return true;
}

/**
 * Delege başvurusunu Firestore'a yazar.
 * Telefon numarasını benzersiz doküman ID'si yaparak mükerrer başvuruları
 * veritabanı seviyesinde engeller.
 */
export async function submitApplication(
  data: Omit<DelegateApplication, "id" | "status" | "createdAt">,
): Promise<SubmitResult> {
  const db = getDb();
  if (!db) return { success: false, reason: "NO_DB" };

  const cleanPhone = data.phone.replace(/\D/g, "");
  const safeEmail = data.email.trim().toLowerCase().replace(/[\/\s]/g, "_");

  // Doküman ID'si telefon numarası bazlıdır. Var olan doküman güncellenemez (update izni yoktur).
  const appRef = doc(db, paths.applications, `tel_${cleanPhone}`);

  try {
    await setDoc(appRef, {
      ...data,
      phoneNormalized: cleanPhone,
      emailNormalized: safeEmail,
      status: "yeni",
      createdAt: serverTimestamp(),
    });
    return { success: true };
  } catch (err: unknown) {
    const errorObj = err as { code?: string; message?: string };
    if (errorObj?.code === "permission-denied") {
      return { success: false, reason: "ALREADY_EXISTS" };
    }
    console.error("Firestore submission error:", err);
    return { success: false, reason: "ERROR" };
  }
}

export type ManualApplicationInput = {
  applicantType: ApplicantType;
  name: string;
  email: string;
  phone: string;
  city: string;
  school: string;
  schoolOther: string;
  grade: string;
  address: string;
  experience: string;
  pastConferencesAndAwards: string;
  choices: string[];
  motivation: string;
  status: ApplicationStatus;
  assignedCommittee: string;
  paid: boolean;
};

export type ManualApplicationResult =
  | { success: true; id: string }
  | {
      success: false;
      reason: "NO_DB" | "DUPLICATE" | "ERROR";
      message?: string;
    };

/**
 * Panelden elle başvuru ekler. Doküman kimliği otomatiktir.
 * Aynı telefonla kayıtlı başvuru varsa yazmaz, mevcut kişinin adını döner.
 */
export async function createManualApplication(
  input: ManualApplicationInput,
): Promise<ManualApplicationResult> {
  const db = getDb();
  if (!db) return { success: false, reason: "NO_DB" };

  const cleanPhone = input.phone.replace(/\D/g, "");
  const safeEmail = input.email.trim().toLowerCase().replace(/[\/\s]/g, "_");

  try {
    const dupSnap = await getDocs(
      query(
        collection(db, paths.applications),
        where("phoneNormalized", "==", cleanPhone),
      ),
    );
    if (!dupSnap.empty) {
      const existing = dupSnap.docs[0].data() as Record<string, unknown>;
      return {
        success: false,
        reason: "DUPLICATE",
        message: String(existing.name ?? "Kayıtlı başvuru"),
      };
    }

    const pastConferences = input.pastConferencesAndAwards.trim();
    const docRef = await addDoc(collection(db, paths.applications), {
      applicantType: input.applicantType,
      name: input.name,
      email: input.email,
      phone: input.phone,
      phoneNormalized: cleanPhone,
      emailNormalized: safeEmail,
      city: input.city,
      school: input.school,
      schoolOther: input.schoolOther,
      grade: input.grade,
      address: input.address,
      experience: input.experience,
      pastConferencesAndAwards: pastConferences,
      awards: pastConferences,
      choices: input.applicantType === "admin" ? [] : input.choices,
      motivation: input.motivation,
      status: "yeni",
      createdAt: serverTimestamp(),
      manualEntry: true,
    });

    const extra: Record<string, unknown> = {};
    if (input.status !== "yeni") extra.status = input.status;
    if (
      input.status === "kabul" &&
      input.applicantType !== "admin" &&
      input.assignedCommittee
    ) {
      extra.assignedCommittee = input.assignedCommittee;
      extra.decisionEmailSent = false;
    }
    if (input.paid) {
      extra.paid = true;
      extra.paidAt = serverTimestamp();
    }
    if (Object.keys(extra).length > 0) {
      await updateDoc(docRef, extra);
    }

    return { success: true, id: docRef.id };
  } catch (err: unknown) {
    console.error("Manuel başvuru kaydedilemedi:", err);
    const message = (err as { message?: string })?.message;
    return { success: false, reason: "ERROR", message };
  }
}

export const submitSponsorRequest = (
  data: Omit<SponsorRequest, "id" | "status" | "createdAt">,
) => submit(paths.sponsorRequests, data);
