import Decimal from "decimal.js";
import { dec, toMoney } from "./money";
import type { JournalEntry } from "./types";

/** عملة أساس احتياطية عند غياب عملة الشركة؛ تطابق الافتراضي في قاعدة البيانات. */
export const DEFAULT_BASE_CURRENCY = "SAR";

export function normalizeCurrency(code?: string | null): string {
  return (code ?? "").trim().toUpperCase();
}

export function baseCurrencyOf(currency?: string | null): string {
  return normalizeCurrency(currency) || DEFAULT_BASE_CURRENCY;
}

export interface FxRate {
  /** عملة القيد بعد التطبيع. */
  currency: string;
  /** السعر المستخدم في التحويل؛ 1 عند قيد بعملة الأساس أو عند غياب سعر صالح. */
  rate: Decimal;
  /** false = عملة أجنبية بلا سعر صرف صالح، فلا يمكن التحويل بدقة. */
  valid: boolean;
}

/**
 * سعر صرف القيد نسبةً إلى عملة الأساس.
 * العملة نفسها → 1. عملة أجنبية بسعر موجب → السعر. سعر مفقود أو صفر أو سالب → غير صالح.
 */
export function fxRateOf(
  entry: Pick<JournalEntry, "currency" | "exchangeRate">,
  baseCurrency?: string | null,
): FxRate {
  const base = baseCurrencyOf(baseCurrency);
  const currency = normalizeCurrency(entry.currency) || base;
  if (currency === base) return { currency, rate: new Decimal(1), valid: true };

  const raw = entry.exchangeRate;
  if (raw === null || raw === undefined || String(raw).trim() === "") {
    return { currency, rate: new Decimal(1), valid: false };
  }
  // toMoney يرفض النصوص غير الرقمية بأمان بدل رمي استثناء.
  const parsed = toMoney(raw);
  if (!parsed.isFinite() || parsed.lte(0)) return { currency, rate: new Decimal(1), valid: false };
  return { currency, rate: parsed, valid: true };
}

export function isForeignEntry(
  entry: Pick<JournalEntry, "currency">,
  baseCurrency?: string | null,
): boolean {
  const base = baseCurrencyOf(baseCurrency);
  const currency = normalizeCurrency(entry.currency);
  return Boolean(currency) && currency !== base;
}

/**
 * يحوّل مبلغاً مسجلاً بعملة القيد إلى عملة الأساس.
 * عند غياب سعر صرف صالح يُعاد المبلغ كما هو حتى لا تتغير الأرقام بصمت،
 * ويُبلَّغ عن الحالة عبر fxRateOf/الفحص المحاسبي.
 */
export function convertToBase(
  amount: Decimal | string | number,
  entry: Pick<JournalEntry, "currency" | "exchangeRate">,
  baseCurrency?: string | null,
): Decimal {
  const fx = fxRateOf(entry, baseCurrency);
  const value = dec(amount);
  return fx.valid && fx.currency !== baseCurrencyOf(baseCurrency) ? value.times(fx.rate) : value;
}
