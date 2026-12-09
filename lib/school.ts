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
 * Yalnızca tam adı "Atatürk Lisesi" olan öğrenciler için true döner.
 * "Atatürk Mesleki ve Teknik Anadolu Lisesi" bu eşleşmeye girmez.
 */
export function isAtaturkLisesi(school?: string): boolean {
  if (!school) return false;
  return normalizeSchool(school) === normalizeSchool("Atatürk Lisesi");
}

/** "Diğer" seçilmişse yazılan okul adını döndürür. */
export function resolveSchoolName(school?: string, schoolOther?: string): string {
  const value = (school || "").trim();
  const other = (schoolOther || "").trim();
  if (value === "Diğer" && other) return other;
  return value || other;
}
