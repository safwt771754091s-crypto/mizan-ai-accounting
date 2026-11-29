import { dec } from "../accounting/money";
import { entryTotals } from "../accounting/engine";
import { baseCurrencyOf, fxRateOf, isForeignEntry, normalizeCurrency } from "../accounting/fx";
import type { ImportEntryDraft } from "./types";

export interface PostingIssue {
  entryNumber: string;
  code: string;
  message: string;
}

/**
 * فحص أخير قبل الحفظ: يمنع ترحيل أي قيد غير صالح مهما كان مصدر الخطة.
 * دفاع في العمق بجانب فحص الاستيراد، لأن الحفظ هو آخر نقطة قبل قاعدة البيانات.
 */
export function checkPostableEntries(
  entries: ImportEntryDraft[],
  baseCurrency?: string | null,
): PostingIssue[] {
  const issues: PostingIssue[] = [];
  const base = baseCurrencyOf(baseCurrency);
  for (const entry of entries) {
    // عملة أجنبية بلا سعر صرف صالح تُنتج أرقاماً غير محوَّلة؛ تُرفض قبل الحفظ.
    if (isForeignEntry(entry, base) && !fxRateOf(entry, base).valid) {
      issues.push({
        entryNumber: entry.entryNumber,
        code: "MISSING_EXCHANGE_RATE",
        message: `القيد ${entry.entryNumber} بعملة ${normalizeCurrency(entry.currency)} بلا سعر صرف صالح مقابل عملة الشركة (${base}).`,
      });
    }
    // السطور الصفرية لا تحمل مبلغاً ولا تُبطل القيد؛ تُستبعد من الفحص بدل رفض الاستيراد كله
    const lines = (entry.lines ?? []).filter((line) => !dec(line.debit).isZero() || !dec(line.credit).isZero());
    if (!lines.length) continue;
    if (lines.length < 2) {
      issues.push({
        entryNumber: entry.entryNumber,
        code: "TOO_FEW_LINES",
        message: `القيد ${entry.entryNumber} يحتوي ${lines.length} سطراً فقط.`,
      });
      continue;
    }
    for (const line of lines) {
      if (!line.accountCode?.trim()) {
        issues.push({
          entryNumber: entry.entryNumber,
          code: "LINE_WITHOUT_ACCOUNT",
          message: `القيد ${entry.entryNumber} يحتوي سطراً بلا حساب.`,
        });
      }
      const debit = dec(line.debit);
      const credit = dec(line.credit);
      if (debit.isNegative() || credit.isNegative()) {
        issues.push({
          entryNumber: entry.entryNumber,
          code: "NEGATIVE_AMOUNT",
          message: `القيد ${entry.entryNumber} يحتوي مبلغاً سالباً.`,
        });
      }
      if (!debit.isZero() && !credit.isZero()) {
        issues.push({
          entryNumber: entry.entryNumber,
          code: "BOTH_SIDES",
          message: `القيد ${entry.entryNumber} يحتوي سطراً مديناً ودائناً في آن واحد.`,
        });
      }
    }
    const totals = entryTotals({ lines });
    if (!totals.balanced) {
      issues.push({
        entryNumber: entry.entryNumber,
        code: "UNBALANCED",
        message: `القيد ${entry.entryNumber} غير متوازن بفرق ${totals.difference.toFixed(2)}.`,
      });
    }
  }
  return issues;
}
