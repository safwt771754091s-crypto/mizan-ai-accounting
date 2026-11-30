import { describe, expect, it } from "vitest";
import {
  buildCurrencyExposure,
  detectRealizedFxDifferences,
  normalizeRates,
  revalueExposure,
} from "@/lib/accounting/fx-differences";
import { detectAuditFindings } from "@/lib/accounting/findings";
import type { Account, JournalEntry, Ledger } from "@/lib/accounting/types";

const accounts: Account[] = [
  { id: "a1", code: "1010", name: "النقدية", type: "asset", subtype: "cash", isActive: true },
  { id: "a2", code: "1100", name: "العملاء", type: "asset", subtype: "receivable", isActive: true },
  { id: "a3", code: "2100", name: "الموردون", type: "liability", subtype: "payable", isActive: true },
  { id: "a4", code: "4010", name: "المبيعات", type: "revenue", subtype: "sales", isActive: true },
  { id: "a5", code: "1300", name: "المخزون", type: "asset", subtype: "inventory", isActive: true },
];

function entry(
  id: string,
  date: string,
  currency: string,
  rate: string | number | undefined,
  lines: Array<{ code: string; debit?: number; credit?: number }>,
  reference?: string,
): JournalEntry {
  return {
    id,
    entryNumber: `JE-${id}`,
    date,
    description: "قيد اختبار",
    reference,
    source: "manual",
    status: "posted",
    currency,
    exchangeRate: rate,
    lines: lines.map((line) => ({
      accountCode: line.code,
      debit: line.debit ?? 0,
      credit: line.credit ?? 0,
    })),
  };
}

function ledger(entries: JournalEntry[]): Ledger {
  return { accounts, entries, currency: "SAR" };
}

describe("انكشاف العملات", () => {
  it("يجمع الانكشاف النقدي بالعملة ويستبعد البنود غير النقدية", () => {
    const result = buildCurrencyExposure(
      ledger([
        entry("1", "2025-01-10", "USD", 3.75, [{ code: "1100", debit: 1000 }, { code: "4010", credit: 1000 }], "INV-1"),
        entry("2", "2025-01-20", "USD", 3.75, [{ code: "1300", debit: 500 }, { code: "4010", credit: 500 }], "INV-2"),
      ]),
    );

    const usd = result.currencies.find((item) => item.currency === "USD");
    expect(usd?.netForeign.toFixed(2)).toBe("1000.00");
    expect(usd?.carryingBase.toFixed(2)).toBe("3750.00");
    // المخزون غير نقدي: يُعرض ولا يدخل التقييم
    expect(result.nonMonetary.map((item) => item.accountCode)).toContain("1300");
  });

  it("يستبعد القيود غير المرحّلة والقيود بعملة الشركة", () => {
    const draft = { ...entry("3", "2025-02-01", "USD", 3.75, [{ code: "1100", debit: 100 }, { code: "4010", credit: 100 }]), status: "draft" as const };
    const local = entry("4", "2025-02-02", "SAR", 1, [{ code: "1100", debit: 200 }, { code: "4010", credit: 200 }]);
    const result = buildCurrencyExposure(ledger([draft, local]));
    expect(result.currencies).toHaveLength(0);
  });

  it("يبلّغ عن قيد أجنبي بسعر غير صالح ولا يقدّر له سعراً", () => {
    const result = buildCurrencyExposure(
      ledger([entry("5", "2025-03-01", "USD", undefined, [{ code: "1100", debit: 100 }, { code: "4010", credit: 100 }])]),
    );
    expect(result.unconverted).toEqual(["JE-5"]);
    expect(result.currencies).toHaveLength(0);
  });
});

describe("فروق العملة المحققة", () => {
  it("يحتسب ربحاً عند تحصيل العملاء بسعر أعلى", () => {
    const [diff] = detectRealizedFxDifferences(
      ledger([
        entry("1", "2025-01-10", "USD", 3.75, [{ code: "1100", debit: 1000 }, { code: "4010", credit: 1000 }], "INV-9"),
        entry("2", "2025-02-10", "USD", 3.8, [{ code: "1010", debit: 1000 }, { code: "1100", credit: 1000 }], "INV-9"),
      ]),
    );
    expect(diff.difference.toFixed(2)).toBe("50.00");
    expect(diff.settledForeign.toFixed(2)).toBe("1000.00");
    expect(diff.partial).toBe(false);
    expect(diff.originalEntryNumber).toBe("JE-1");
    expect(diff.settlementEntryNumber).toBe("JE-2");
  });

  it("يحتسب خسارة عند تحصيل العملاء بسعر أقل", () => {
    const [diff] = detectRealizedFxDifferences(
      ledger([
        entry("1", "2025-01-10", "USD", 3.75, [{ code: "1100", debit: 1000 }, { code: "4010", credit: 1000 }], "INV-8"),
        entry("2", "2025-02-10", "USD", 3.7, [{ code: "1010", debit: 1000 }, { code: "1100", credit: 1000 }], "INV-8"),
      ]),
    );
    expect(diff.difference.toFixed(2)).toBe("-50.00");
  });

  it("يعكس الإشارة للالتزامات: السداد بسعر أعلى خسارة", () => {
    const [diff] = detectRealizedFxDifferences(
      ledger([
        entry("1", "2025-01-10", "USD", 3.75, [{ code: "1300", debit: 1000 }, { code: "2100", credit: 1000 }], "BILL-1"),
        entry("2", "2025-02-10", "USD", 3.8, [{ code: "2100", debit: 1000 }, { code: "1010", credit: 1000 }], "BILL-1"),
      ]),
    );
    expect(diff.difference.toFixed(2)).toBe("-50.00");
    expect(diff.accountCode).toBe("2100");
  });

  it("لا يحتسب فرقاً إذا تساوى السعران", () => {
    expect(
      detectRealizedFxDifferences(
        ledger([
          entry("1", "2025-01-10", "USD", 3.75, [{ code: "1100", debit: 1000 }, { code: "4010", credit: 1000 }], "INV-7"),
          entry("2", "2025-02-10", "USD", 3.75, [{ code: "1010", debit: 1000 }, { code: "1100", credit: 1000 }], "INV-7"),
        ]),
      ),
    ).toEqual([]);
  });

  it("لا يدّعي فرقاً دون مرجع يربط القيدين", () => {
    expect(
      detectRealizedFxDifferences(
        ledger([
          entry("1", "2025-01-10", "USD", 3.75, [{ code: "1100", debit: 1000 }, { code: "4010", credit: 1000 }]),
          entry("2", "2025-02-10", "USD", 3.8, [{ code: "1010", debit: 1000 }, { code: "1100", credit: 1000 }]),
        ]),
      ),
    ).toEqual([]);
  });

  it("يحتسب التسديد الجزئي على الجزء المتقابل فقط", () => {
    const [diff] = detectRealizedFxDifferences(
      ledger([
        entry("1", "2025-01-10", "USD", 3.75, [{ code: "1100", debit: 1000 }, { code: "4010", credit: 1000 }], "INV-6"),
        entry("2", "2025-02-10", "USD", 3.8, [{ code: "1010", debit: 400 }, { code: "1100", credit: 400 }], "INV-6"),
      ]),
    );
    expect(diff.settledForeign.toFixed(2)).toBe("400.00");
    expect(diff.difference.toFixed(2)).toBe("20.00");
    expect(diff.partial).toBe(true);
  });

  it("يظهر في الفحص المحاسبي كملاحظة عملة", () => {
    const findings = detectAuditFindings(
      ledger([
        entry("1", "2025-01-10", "USD", 3.75, [{ code: "1100", debit: 1000 }, { code: "4010", credit: 1000 }], "INV-5"),
        entry("2", "2025-02-10", "USD", 3.8, [{ code: "1010", debit: 1000 }, { code: "1100", credit: 1000 }], "INV-5"),
      ]),
      { from: "2025-01-01", to: "2025-12-31" },
    );
    const fx = findings.filter((item) => item.code === "FX_REALIZED_DIFFERENCE");
    expect(fx).toHaveLength(1);
    expect(fx[0].category).toBe("currency");
    expect(fx[0].amount).toBe(50);
  });
});

describe("إعادة تقييم الأرصدة الأجنبية", () => {
  const exposure = buildCurrencyExposure(
    ledger([entry("1", "2025-01-10", "USD", 3.75, [{ code: "1100", debit: 1000 }, { code: "4010", credit: 1000 }], "INV-1")]),
  );

  it("يحتسب ربحاً غير محقق عند ارتفاع سعر الإقفال", () => {
    const result = revalueExposure(exposure, { USD: 3.9 }, "2025-12-31");
    expect(result.lines[0].revaluedBase.toFixed(2)).toBe("3900.00");
    expect(result.totalUnrealized.toFixed(2)).toBe("150.00");
    expect(result.missingRates).toEqual([]);
  });

  it("يحتسب خسارة غير محققة عند انخفاض سعر الإقفال", () => {
    const result = revalueExposure(exposure, { USD: 3.6 }, "2025-12-31");
    expect(result.totalUnrealized.toFixed(2)).toBe("-150.00");
  });

  it("لا يقيّم عملة بلا سعر إقفال بل يدرجها في المفقودة", () => {
    const result = revalueExposure(exposure, {}, "2025-12-31");
    expect(result.lines).toHaveLength(0);
    expect(result.missingRates).toEqual(["USD"]);
    expect(result.totalUnrealized.toFixed(2)).toBe("0.00");
  });

  it("يرفض سعر إقفال صفرياً أو سالباً", () => {
    expect(revalueExposure(exposure, { USD: 0 }, "2025-12-31").missingRates).toEqual(["USD"]);
    expect(revalueExposure(exposure, { USD: -3.9 }, "2025-12-31").missingRates).toEqual(["USD"]);
  });

  it("يطبّع مفاتيح العملات بحروف كبيرة", () => {
    expect(Object.keys(normalizeRates({ usd: 3.9 }))).toEqual(["USD"]);
    expect(revalueExposure(exposure, { usd: 3.9 }, "2025-12-31").lines).toHaveLength(1);
  });
});
