// نصوص PDF العربية تُخزَّن غالباً بأشكال العرض (Presentation Forms) وبترتيب بصري معكوس،
// لأن ملف PDF يحفظ ما يرسمه المحرّك لا ما كتبه المستخدم. الاستخراج الخام يعطي:
//   "1010 وقﺪﻨﺼﻟﺎﺑ ﺔﻳﺪﻘﻨﻟا 250,000"
// بينما الصحيح: "1010 النقدية بالصندوق 250,000".
// هذا الملف يعيد النص إلى صورته المنطقية: تفكيك الأشكال ثم عكس المقاطع العربية.

const PRESENTATION_RANGES: Array<[number, number, string]> = [
  [0xfe80, 0xfe80, "\u0621"],
  [0xfe81, 0xfe82, "\u0622"],
  [0xfe83, 0xfe84, "\u0623"],
  [0xfe85, 0xfe86, "\u0624"],
  [0xfe87, 0xfe88, "\u0625"],
  [0xfe89, 0xfe8c, "\u0626"],
  [0xfe8d, 0xfe8e, "\u0627"],
  [0xfe8f, 0xfe92, "\u0628"],
  [0xfe93, 0xfe94, "\u0629"],
  [0xfe95, 0xfe98, "\u062a"],
  [0xfe99, 0xfe9c, "\u062b"],
  [0xfe9d, 0xfea0, "\u062c"],
  [0xfea1, 0xfea4, "\u062d"],
  [0xfea5, 0xfea8, "\u062e"],
  [0xfea9, 0xfeaa, "\u062f"],
  [0xfeab, 0xfeac, "\u0630"],
  [0xfead, 0xfeae, "\u0631"],
  [0xfeaf, 0xfeb0, "\u0632"],
  [0xfeb1, 0xfeb4, "\u0633"],
  [0xfeb5, 0xfeb8, "\u0634"],
  [0xfeb9, 0xfebc, "\u0635"],
  [0xfebd, 0xfec0, "\u0636"],
  [0xfec1, 0xfec4, "\u0637"],
  [0xfec5, 0xfec8, "\u0638"],
  [0xfec9, 0xfecc, "\u0639"],
  [0xfecd, 0xfed0, "\u063a"],
  [0xfed1, 0xfed4, "\u0641"],
  [0xfed5, 0xfed8, "\u0642"],
  [0xfed9, 0xfedc, "\u0643"],
  [0xfedd, 0xfee0, "\u0644"],
  [0xfee1, 0xfee4, "\u0645"],
  [0xfee5, 0xfee8, "\u0646"],
  [0xfee9, 0xfeec, "\u0647"],
  [0xfeed, 0xfeee, "\u0648"],
  [0xfeef, 0xfef0, "\u0649"],
  [0xfef1, 0xfef4, "\u064a"],
  [0xfef5, 0xfef6, "\u0644\u0622"],
  [0xfef7, 0xfef8, "\u0644\u0623"],
  [0xfef9, 0xfefa, "\u0644\u0625"],
  [0xfefb, 0xfefc, "\u0644\u0627"],
];

const FORMS = new Map<number, string>();
for (const [start, end, base] of PRESENTATION_RANGES) {
  for (let code = start; code <= end; code += 1) FORMS.set(code, base);
}

const ARABIC = /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/;
const SHAPED = /[\ufb50-\ufdff\ufe70-\ufeff]/;

export function hasShapedArabic(text: string): boolean {
  return SHAPED.test(text);
}

export function deshapeArabic(text: string): string {
  let out = "";
  for (const char of text) {
    out += FORMS.get(char.codePointAt(0) ?? 0) ?? char;
  }
  return out;
}

function reverseChars(word: string): string {
  return Array.from(word).reverse().join("");
}

/** يعكس ترتيب المقاطع العربية المتجاورة في سطر بصري (مع الحفاظ على مواضع الأرقام). */
function reverseArabicRuns(line: string): string {
  const parts = line.split(/(\s+)/);
  const out: string[] = [];
  let index = 0;

  while (index < parts.length) {
    const part = parts[index];
    if (!part || /^\s+$/.test(part) || !ARABIC.test(part)) {
      out.push(part);
      index += 1;
      continue;
    }

    const words: string[] = [];
    const gaps: string[] = [];
    let cursor = index;
    while (cursor < parts.length) {
      const current = parts[cursor];
      if (/^\s+$/.test(current)) {
        gaps.push(current);
        cursor += 1;
        continue;
      }
      if (!ARABIC.test(current)) break;
      words.push(current);
      cursor += 1;
    }

    const reversedWords = words.map(reverseChars).reverse();
    const innerGaps = gaps.slice(0, Math.max(words.length - 1, 0)).reverse();
    reversedWords.forEach((word, position) => {
      if (position > 0) out.push(innerGaps[position - 1] ?? " ");
      out.push(word);
    });
    // المسافة التي تفصل المجموعة عن الرقم التالي تبقى في مكانها
    if (gaps.length >= words.length) out.push(gaps[gaps.length - 1]);
    index = cursor;
  }

  return out.join("");
}

/** يطبّع سطراً واحداً: لا يلمس النص المنطقي السليم، ويصلح النص المشكَّل البصري فقط. */
export function normalizePdfLine(line: string): string {
  if (!hasShapedArabic(line)) return line;
  return deshapeArabic(reverseArabicRuns(line));
}

export function normalizePdfText(text: string): string {
  return text
    .split(/\r?\n/)
    .map(normalizePdfLine)
    .join("\n");
}

export function normalizePdfCell(cell: unknown): string {
  return normalizePdfLine(String(cell ?? "")).trim();
}
