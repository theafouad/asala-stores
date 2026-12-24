/** قواعد التكويد. نفس القواعد بتستخدم في الإضافة اليدوية ورفع Excel وبيانات الديمو. */

/** مقارنة الأسماء من غير فرق همزات وتاء مربوطة ومسافات: «اسود» = «أسود» */
export const norm = (s: string) =>
  s.normalize("NFKC").replace(/[\u064B-\u0652\u0640\u200e\u200f]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").trim().toLowerCase();
export const clean = (s: string) => s.replace(/[\u200e\u200f\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();

const SIZE_ALIAS: Record<string, string> = { XXL: "2XL", XXXL: "3XL", XXXXL: "4XL", SMALL: "S", MEDIUM: "M", LARGE: "L", FREE: "مقاس واحد", "FREE SIZE": "مقاس واحد", "ONE SIZE": "مقاس واحد", OS: "مقاس واحد" };
export const cleanSize = (s: string) => {
  const u = clean(s).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).toUpperCase();
  return SIZE_ALIAS[u] ?? u;
};

export const CODE_RE = /^[A-Z0-9]{1,8}$/;
export const STYLE_RE = /^[A-Z0-9][A-Z0-9-]{1,19}$/;

const LETTERS: Record<string, string> = {
  ا: "A", ب: "B", ت: "T", ث: "S", ج: "G", ح: "H", خ: "K", د: "D", ذ: "Z", ر: "R", ز: "Z", س: "S", ش: "SH", ص: "S", ض: "D", ط: "T", ظ: "Z", ع: "A", غ: "G", ف: "F", ق: "Q", ك: "K", ل: "L", م: "M", ن: "N", ه: "H", و: "W", ي: "Y", ء: "A", ئ: "Y", ؤ: "W",
};
/** كود تلقائي من الاسم، ومضمون إنه مش متكرر في taken. مثلًا «عبايات» ← ABA */
export function autoCode(name: string, taken: Set<string>, len = 3) {
  const latin = [...norm(name).replace(/^ال/, "")].map((c) => LETTERS[c] ?? (/[a-z0-9]/.test(c) ? c.toUpperCase() : "")).join("") || "X";
  const base = latin.slice(0, len).padEnd(Math.min(len, 2), "X");
  let code = base;
  for (let i = 2; taken.has(code); i++) code = `${base.slice(0, len - 1)}${i}`;
  return code;
}
/** كود المقاس هو المقاس نفسه من غير رموز: M/L ← ML */
export function autoSizeCode(size: string, taken: Set<string>) {
  const plain = size.replace(/[^A-Z0-9]/g, "").slice(0, 8);
  return plain && !taken.has(plain) ? plain : autoCode(plain || size, taken);
}
export const styleCode = (category: string, no: number) => `${category}-${String(no).padStart(4, "0")}`;
export const makeSku = (style: string, color: string, size: string) => `${style}-${color}-${size}`;

export const CATEGORY_CODES: Record<string, string> = {
  برا: "BRA", أطقم: "SET", بيجامات: "PJM", "قمصان نوم": "NGT", أرواب: "ROB", بانتي: "PNT", مشدات: "SHP", شرابات: "HOS",
};
export const COLORS: [string, string, string][] = [
  ["أسود", "BLK", "#1f1b20"], ["أبيض", "WHT", "#ffffff"], ["أوفوايت", "OFW", "#f3ecdf"], ["بيج", "BEG", "#dcc3a5"], ["كافيه", "CAF", "#7b5640"], ["بني", "BRN", "#5a3a28"],
  ["رمادي", "GRY", "#8f8f98"], ["نبيتي", "BRG", "#6d1530"], ["أحمر", "RED", "#c0202f"], ["وردي", "PNK", "#eea6bd"], ["فوشيا", "FUS", "#c82a78"], ["موف", "MAU", "#8c6ba8"],
  ["كحلي", "NVY", "#1e2a52"], ["لبني", "SKY", "#a9cbe6"], ["أزرق", "BLU", "#2456a6"], ["تركواز", "TRQ", "#2b9c9c"], ["زيتي", "OLV", "#5e6440"], ["أخضر", "GRN", "#2f7d4f"],
  ["أصفر", "YLW", "#e8c53a"], ["دهبي", "GLD", "#c9a24b"], ["سيمون", "SLM", "#f0a58f"], ["منقوش", "PRT", ""],
];
export const SIZES: [string, string, number][] = [
  ...["XS", "S", "M", "M/L", "L", "XL", "XL/2XL", "2XL", "3XL", "4XL", "5XL"].map((s, i) => [s, s.replace("/", ""), 10 + i * 10] as [string, string, number]),
  ...[70, 75, 80, 85, 90, 95, 100].flatMap((n, i) => ["A", "B", "C", "D", "E"].map((c, j) => [`${n}${c}`, `${n}${c}`, 200 + i * 10 + j] as [string, string, number])),
  ["مقاس واحد", "OS", 900],
];
