/**
 * Okul adı kuralları. Mail şablonu ve admin paneli aynı kuralı kullanır.
 */

/** Karşılaştırma için sadeleştirir: küçük harf, tek boşluk, noktalama yok. */
export function normalizeSchool(value: string): string {
  return value
    .toLocaleLowerCase("tr")
    .replace(/[.,]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Bizim okulun kabul edilen yazımları. Aday "Diğer" seçip okulu elle
 * yazdığında şehir adıyla da girebiliyor; o kayıt da bize ait sayılır.
 */
const ATATURK_LISESI_ALIASES = [
  "Atatürk Lisesi",
  "Eskişehir Atatürk Lisesi",
  "Atatürk Lisesi Eskişehir",
];

/**
 * Bizim okulun öğrencileri için true döner.
 * "Atatürk Mesleki ve Teknik Anadolu Lisesi" bu eşleşmeye girmez.
 */
export function isAtaturkLisesi(school?: string): boolean {
  if (!school) return false;
  const value = normalizeSchool(school);
  return ATATURK_LISESI_ALIASES.some(
    (alias) => normalizeSchool(alias) === value,
  );
}

/** "Diğer" seçilmişse yazılan okul adını döndürür. */
export function resolveSchoolName(school?: string, schoolOther?: string): string {
  const value = (school || "").trim();
  const other = (schoolOther || "").trim();
  if (value === "Diğer" && other) return other;
  return value || other;
}
