import Decimal from "decimal.js";
import { dec } from "./money";
import { baseCurrencyOf, fxRateOf, isForeignEntry, normalizeCurrency } from "./fx";
import { isMonetaryAccount } from "./accounts";
import type { DateRange, Ledger } from "./types";

/** انكشاف حساب واحد بعملة أجنبية، بقيمته الدفترية بعملة الأساس. */
export interface AccountExposure {
  accountCode: string;
  accountName: string;
  currency: string;
  debitForeign: Decimal;
  creditForeign: Decimal;
  /** مدين − دائن بالعملة الأجنبية. */
  netForeign: Decimal;
  /** مجموع (مدين − دائن) × سعر القيد. */
  carryingBase: Decimal;
}

/** انكشاف عملة على مستوى البنود النقدية القابلة لإعادة التقييم. */
export interface CurrencyExposure {
  currency: string;
  netForeign: Decimal;
  carryingBase: Decimal;
  accounts: AccountExposure[];
}

export interface CurrencyExposureResult {
  baseCurrency: string;
  /** عملات لها انكشاف نقدي: نقدية، بنوك، عملاء، موردون، قروض، ضرائب. */
  currencies: CurrencyExposure[];
  /** أرصدة أجنبية في بنود غير نقدية (مخزون، أصول ثابتة، إيرادات)؛ تُعرض ولا تُعاد تقييمها. */
  nonMonetary: AccountExposure[];
  /** أرقام قيود أجنبية بسعر صرف غير صالح؛ لم تدخل التقييم بدل تقدير سعر لها. */
  unconverted: string[];
}

/**
 * الانكشاف بالعملات الأجنبية مقسّماً إلى بنود نقدية وغير نقدية.
 * إعادة التقييم تخصّ البنود النقدية فقط؛ خلطها مع المخزون أو الإيرادات يُنتج أرقاماً غير صحيحة.
 */
export function buildCurrencyExposure(
  ledger: Pick<Ledger, "entries" | "accounts" | "currency">,
  options: DateRange & { baseCurrency?: string } = {},
): CurrencyExposureResult {
  const baseCurrency = baseCurrencyOf(options.baseCurrency ?? ledger.currency);
  const byCode = new Map(ledger.accounts.map((account) => [account.code.trim(), account]));
  const perAccount = new Map<string, AccountExposure>();
  const unconverted: string[] = [];

  for (const entry of ledger.entries) {
    if (entry.status !== "posted") continue;
    if (options.from && entry.date < options.from) continue;
    if (options.to && entry.date > options.to) continue;
    if (!isForeignEntry(entry, baseCurrency)) continue;

    const fx = fxRateOf(entry, baseCurrency);
    if (!fx.valid) {
      unconverted.push(entry.entryNumber);
      continue;
    }

    for (const item of entry.lines) {
      const code = item.accountCode?.trim();
      if (!code) continue;
      const key = `${code}|${fx.currency}`;
      let line = perAccount.get(key);
      if (!line) {
        line = {
          accountCode: code,
          accountName: byCode.get(code)?.name ?? "",
          currency: fx.currency,
          debitForeign: new Decimal(0),
          creditForeign: new Decimal(0),
          netForeign: new Decimal(0),
          carryingBase: new Decimal(0),
        };
        perAccount.set(key, line);
      }
      const debit = dec(item.debit);
      const credit = dec(item.credit);
      line.debitForeign = line.debitForeign.plus(debit);
      line.creditForeign = line.creditForeign.plus(credit);
      line.carryingBase = line.carryingBase.plus(debit.minus(credit).times(fx.rate));
    }
  }

  const all = [...perAccount.values()].map((line) => ({
    ...line,
    netForeign: line.debitForeign.minus(line.creditForeign),
  }));

  const currencies = new Map<string, CurrencyExposure>();
  const nonMonetary: AccountExposure[] = [];
  for (const line of all) {
    const account = byCode.get(line.accountCode);
    if (!account || !isMonetaryAccount(account)) {
      nonMonetary.push(line);
      continue;
    }
    let currency = currencies.get(line.currency);
    if (!currency) {
      currency = { currency: line.currency, netForeign: new Decimal(0), carryingBase: new Decimal(0), accounts: [] };
      currencies.set(line.currency, currency);
    }
    currency.netForeign = currency.netForeign.plus(line.netForeign);
    currency.carryingBase = currency.carryingBase.plus(line.carryingBase);
    currency.accounts.push(line);
  }

  return { baseCurrency, currencies: [...currencies.values()], nonMonetary, unconverted };
}

/** فرق عملة محقق بين قيد أصلي وقيد تسديد مرتبطين بنفس الحساب والمرجع. */
export interface RealizedFxDifference {
  accountCode: string;
  reference: string;
  currency: string;
  /** المبلغ المسدد بالعملة الأجنبية (الجزء المتقابل فقط). */
  settledForeign: Decimal;
  originalRate: Decimal;
  settlementRate: Decimal;
  /** بعملة الأساس: موجب = ربح، سالب = خسارة. */
  difference: Decimal;
  originalEntryNumber: string;
  settlementEntryNumber: string;
  originalDate: string;
  settlementDate: string;
  /** true إذا لم يتساوِ طرفا التسديد (تسديد جزئي). */
  partial: boolean;
}

interface SideTotal {
  foreign: Decimal;
  base: Decimal;
  entryNumber: string;
  date: string;
}

/**
 * فروق العملة المحققة عند التسديد.
 * لا تُحتسب إلا عند وجود ربط صريح: نفس الحساب + نفس المرجع + نفس العملة + طرفان متعاكسان.
 * غياب المرجع يعني عدم إمكان إثبات التسديد، فلا يُدّعى وجود فرق.
 */
export function detectRealizedFxDifferences(
  ledger: Pick<Ledger, "entries" | "currency">,
  options: { baseCurrency?: string; from?: string; to?: string } = {},
): RealizedFxDifference[] {
  const baseCurrency = baseCurrencyOf(options.baseCurrency ?? ledger.currency);
  const groups = new Map<string, { debit?: SideTotal; credit?: SideTotal }>();

  for (const entry of ledger.entries) {
    if (entry.status !== "posted") continue;
    if (!isForeignEntry(entry, baseCurrency)) continue;
    const reference = (entry.reference ?? "").trim();
    if (!reference) continue;
    const fx = fxRateOf(entry, baseCurrency);
    if (!fx.valid) continue;

    const perCode = new Map<string, Decimal>();
    for (const item of entry.lines) {
      const code = item.accountCode?.trim();
      if (!code) continue;
      const net = dec(item.debit).minus(dec(item.credit));
      perCode.set(code, (perCode.get(code) ?? new Decimal(0)).plus(net));
    }

    for (const [code, net] of perCode) {
      if (net.isZero()) continue;
      const key = `${code}|${reference}|${fx.currency}`;
      const group = groups.get(key) ?? {};
      const side = net.isPositive() ? "debit" : "credit";
      const foreign = net.abs();
      const current = group[side];
      group[side] = {
        foreign: (current?.foreign ?? new Decimal(0)).plus(foreign),
        base: (current?.base ?? new Decimal(0)).plus(foreign.times(fx.rate)),
        entryNumber: current?.entryNumber ?? entry.entryNumber,
        date: current?.date ?? entry.date,
      };
      groups.set(key, group);
    }
  }

  const results: RealizedFxDifference[] = [];
  for (const [key, group] of groups) {
    const [accountCode, reference, currency] = key.split("|");
    if (!group.debit || !group.credit) continue;
    const settled = Decimal.min(group.debit.foreign, group.credit.foreign);
    if (settled.lte(0)) continue;

    const debitRate = group.debit.base.dividedBy(group.debit.foreign);
    const creditRate = group.credit.base.dividedBy(group.credit.foreign);
    if (debitRate.eq(creditRate)) continue;

    const original = group.debit.date <= group.credit.date ? group.debit : group.credit;
    const settlement = original === group.debit ? group.credit : group.debit;
    if (options.from && settlement.date < options.from) continue;
    if (options.to && settlement.date > options.to) continue;

    // موجب = ربح: ارتفاع قيمة المدين عند التسديد، أو انخفاض قيمة الدائن.
    const originalIsDebit = original === group.debit;
    const originalRate = originalIsDebit ? debitRate : creditRate;
    const settlementRate = originalIsDebit ? creditRate : debitRate;
    const difference = originalIsDebit
      ? settled.times(settlementRate.minus(originalRate))
      : settled.times(originalRate.minus(settlementRate));
    if (difference.abs().lt(new Decimal("0.01"))) continue;

    results.push({
      accountCode,
      reference,
      currency,
      settledForeign: settled,
      originalRate,
      settlementRate,
      difference,
      originalEntryNumber: original.entryNumber,
      settlementEntryNumber: settlement.entryNumber,
      originalDate: original.date,
      settlementDate: settlement.date,
      partial: !group.debit.foreign.eq(group.credit.foreign),
    });
  }

  return results.sort((a, b) => b.difference.abs().comparedTo(a.difference.abs()));
}

export interface RevaluationLine {
  currency: string;
  netForeign: Decimal;
  carryingBase: Decimal;
  closingRate: Decimal;
  revaluedBase: Decimal;
  /** موجب = ربح غير محقق، سالب = خسارة غير محققة. */
  unrealized: Decimal;
}

export interface FxRevaluation {
  asOf: string;
  baseCurrency: string;
  lines: RevaluationLine[];
  totalUnrealized: Decimal;
  /** عملات لها انكشاف بلا سعر إقفال صالح؛ لا يُخترع لها سعر. */
  missingRates: string[];
}

/**
 * إعادة تقييم الانكشاف النقدي بسعر إقفال يقدّمه المستخدم.
 * لا تُنتج قيمة لعملة بلا سعر صالح، وتُدرجها في missingRates بدل افتراض سعر.
 */
export function revalueExposure(
  exposure: CurrencyExposureResult,
  closingRates: Record<string, string | number>,
  asOf: string,
): FxRevaluation {
  const rates = normalizeRates(closingRates);
  const lines: RevaluationLine[] = [];
  const missingRates: string[] = [];
  let total = new Decimal(0);

  for (const item of exposure.currencies) {
    if (item.netForeign.isZero()) continue;
    const raw = rates[item.currency];
    const parsed = raw === undefined || raw === null || String(raw).trim() === "" ? null : dec(raw);
    if (!parsed || !parsed.isFinite() || parsed.lte(0)) {
      missingRates.push(item.currency);
      continue;
    }
    const revaluedBase = item.netForeign.times(parsed);
    const unrealized = revaluedBase.minus(item.carryingBase);
    total = total.plus(unrealized);
    lines.push({
      currency: item.currency,
      netForeign: item.netForeign,
      carryingBase: item.carryingBase,
      closingRate: parsed,
      revaluedBase,
      unrealized,
    });
  }

  return { asOf, baseCurrency: exposure.baseCurrency, lines, totalUnrealized: total, missingRates };
}

/** تطبيع مفاتيح أسعار الإقفال حتى لا يفشل التقييم بسبب اختلاف حالة الأحرف. */
export function normalizeRates(rates: Record<string, string | number>): Record<string, string | number> {
  const result: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(rates)) result[normalizeCurrency(key)] = value;
  return result;
}
