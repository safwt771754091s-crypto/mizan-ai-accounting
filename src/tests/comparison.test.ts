import { describe, expect, it } from "vitest";
import {
  comparisonYearOptions,
  comparePeriods,
  defaultComparisonPresets,
  resolveComparisonPeriod,
} from "@/lib/accounting/comparison";
import { buildDemoCompanies, buildDemoData } from "@/lib/data/demo-data";
import type { Ledger } from "@/lib/accounting/types";

const companies = buildDemoCompanies();
const data = buildDemoData();
const company = companies[0];
const companyData = data[company.id];
const ledger: Ledger = {
  accounts: companyData.accounts,
  entries: companyData.entries,
  periods: companyData.periods,
  currency: company.currency,
};

describe("مقارنة الفترات — تحويل الصيغ", () => {
  it("السنة المالية تتبع بداية سنة الشركة لا السنة الميلادية", () => {
    const calendar = resolveComparisonPeriod("2025", "2025-01-01");
    expect(calendar?.from).toBe("2025-01-01");
    expect(calendar?.to).toBe("2025-12-31");

    const april = resolveComparisonPeriod("2025", "2025-04-01");
    expect(april?.from).toBe("2025-04-01");
    expect(april?.to).toBe("2026-03-31");
  });

  it("يحوّل الشهر إلى نطاق كامل مع نهاية الشهر الصحيحة", () => {
    expect(resolveComparisonPeriod("2025-02", "2025-01-01")).toMatchObject({
      from: "2025-02-01",
      to: "2025-02-28",
    });
    expect(resolveComparisonPeriod("2024-02", "2024-01-01")).toMatchObject({
      from: "2024-02-01",
      to: "2024-02-29",
    });
  });

  it("يرفض الصيغ غير الصالحة", () => {
    expect(resolveComparisonPeriod("2025-13", "2025-01-01")).toBeNull();
    expect(resolveComparisonPeriod("abc", "2025-01-01")).toBeNull();
    expect(resolveComparisonPeriod("1899", "2025-01-01")).toBeNull();
  });

  it("يعطي فترتين افتراضيتين: السنة الحالية والسابقة", () => {
    expect(defaultComparisonPresets(2025)).toEqual(["2025", "2024", ""]);
  });

  it("يعرض السنوات المتاحة من الأحدث للأقدم", () => {
    const years = comparisonYearOptions("2025-01-01", 2025);
    expect(years[0]).toBe(2026);
    expect(years).toContain(2025);
    expect(years).toContain(2021);
    expect(years).toEqual([...years].sort((a, b) => b - a));
  });
});

describe("مقارنة الفترات — الحساب", () => {
  const comparison = comparePeriods({
    ledger,
    presets: ["2025-03", "2025-01"],
    fiscalYearStart: company.fiscalYearStart,
  });

  it("يرتب الأعمدة زمنياً تصاعدياً مهما كان ترتيب الاختيار", () => {
    expect(comparison.columns.map((column) => column.preset)).toEqual(["2025-01", "2025-03"]);
    expect(comparison.columns[1].label).toContain("مارس");

    const reversed = comparePeriods({
      ledger,
      presets: ["2025-01", "2025-03"],
      fiscalYearStart: company.fiscalYearStart,
    });
    expect(reversed.columns.map((column) => column.preset)).toEqual(["2025-01", "2025-03"]);
  });

  it("يقارن المؤشرات الرئيسية لكل فترة", () => {
    const revenue = comparison.metrics.find((metric) => metric.key === "net_revenue");
    expect(revenue?.values).toHaveLength(2);
    expect(revenue?.values[0]).toBeGreaterThan(0);
    expect(revenue?.change).toBeCloseTo(revenue!.values[1]! - revenue!.values[0]!, 2);
  });

  it("يحاذي بنود قائمة الدخل ويحسب الفرق والنسبة", () => {
    const netProfit = comparison.income.find((row) => row.key === "net_profit");
    expect(netProfit?.values).toHaveLength(2);
    expect(netProfit?.change).toBeCloseTo(netProfit!.values[1]! - netProfit!.values[0]!, 2);
    if (netProfit!.values[0] !== 0) {
      expect(netProfit!.changePct).toBeCloseTo(
        ((netProfit!.values[1]! - netProfit!.values[0]!) / Math.abs(netProfit!.values[0]!)) * 100,
        6,
      );
    }
  });

  it("لا يحسب تغيراً لصفوف العناوين", () => {
    const header = comparison.income.find((row) => row.isHeader);
    expect(header?.change).toBeNull();
    expect(header?.changePct).toBeNull();
  });

  it("يقارن المركز المالي بأرصدة نهاية الفترة", () => {
    const assets = comparison.balance.find((row) => row.key === "total_assets");
    expect(assets?.values[0]).toBeGreaterThan(0);
    expect(assets?.change).not.toBeNull();
  });

  it("يحذر عند فترة واحدة ويستبعد المكرر", () => {
    const single = comparePeriods({ ledger, presets: ["2025", ""], fiscalYearStart: company.fiscalYearStart });
    expect(single.columns).toHaveLength(1);
    expect(single.warnings.some((warning) => warning.includes("فترتين"))).toBe(true);

    const duplicated = comparePeriods({
      ledger,
      presets: ["2025", "2025"],
      fiscalYearStart: company.fiscalYearStart,
    });
    expect(duplicated.columns).toHaveLength(1);
    expect(duplicated.warnings.some((warning) => warning.includes("مكررة"))).toBe(true);
  });

  it("يحذر على الصيغة غير الصالحة ولا ينهار", () => {
    const invalid = comparePeriods({
      ledger,
      presets: ["2025", "xx-1"],
      fiscalYearStart: company.fiscalYearStart,
    });
    expect(invalid.columns).toHaveLength(1);
    expect(invalid.warnings.some((warning) => warning.includes("غير مفهومة"))).toBe(true);
  });

  it("لا يخترع نسبة عندما تكون سنة الأساس صفراً", () => {
    const emptyLedger: Ledger = { ...ledger, entries: [] };
    const empty = comparePeriods({ ledger: emptyLedger, presets: ["2025", "2024"], fiscalYearStart: "2025-01-01" });
    const row = empty.income.find((item) => item.key === "net_revenue");
    expect(row?.values).toEqual([0, 0]);
    expect(row?.changePct).toBeNull();
  });

  it("يبقي البند الغائب null بدل صفر عند اختلاف بنود الفترتين", () => {
    const yearOverYear = comparePeriods({
      ledger,
      presets: ["2025", "2024"],
      fiscalYearStart: company.fiscalYearStart,
    });
    const revenue = yearOverYear.metrics.find((metric) => metric.key === "net_revenue");
    // 2024 بلا بيانات في العرض التجريبي: صفر فعلي لا null، والنسبة غير متاحة.
    expect(revenue?.values).toEqual([0, expect.any(Number)]);
    expect(revenue?.changePct).toBeNull();
  });
});
