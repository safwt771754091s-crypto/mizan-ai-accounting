import { buildBalanceSheet, buildIncomeStatement } from "./statements";
import { fiscalYearRange } from "./budgets";
import { monthLabel } from "@/lib/utils/dates";
import type { Ledger } from "./types";

/** صيغة الفترة: "2025" لسنة مالية، أو "2025-03" لشهر ميلادي. */
export type ComparisonPreset = string;

export interface ComparisonColumn {
  preset: ComparisonPreset;
  label: string;
  from: string;
  to: string;
}

export interface ComparisonRow {
  key: string;
  label: string;
  level: number;
  isTotal?: boolean;
  isHeader?: boolean;
  /** قيمة كل عمود؛ null إذا لم يوجد البند في تلك الفترة. */
  values: Array<number | null>;
  /** فرق أحدث فترة عن أقدمها. */
  change: number | null;
  changePct: number | null;
}

export interface ComparisonMetric {
  key: string;
  label: string;
  hint: string;
  values: number[];
  change: number | null;
  changePct: number | null;
}

export interface PeriodComparison {
  columns: ComparisonColumn[];
  income: ComparisonRow[];
  balance: ComparisonRow[];
  metrics: ComparisonMetric[];
  warnings: string[];
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** يحوّل الصيغة إلى نطاق فعلي؛ السنة تُحسب بسنة الشركة المالية لا بالسنة الميلادية. */
export function resolveComparisonPeriod(
  preset: ComparisonPreset,
  fiscalYearStart: string,
): ComparisonColumn | null {
  const text = preset.trim();
  const yearMatch = text.match(/^(\d{4})$/);
  if (yearMatch) {
    const year = Number(yearMatch[1]);
    if (year < 1900 || year > 2200) return null;
    const range = fiscalYearRange(year, fiscalYearStart);
    return { preset: text, label: `السنة المالية ${year}`, from: range.from, to: range.to };
  }

  const monthMatch = text.match(/^(\d{4})-(\d{2})$/);
  if (monthMatch) {
    const year = Number(monthMatch[1]);
    const month = Number(monthMatch[2]);
    if (year < 1900 || year > 2200 || month < 1 || month > 12) return null;
    const mm = String(month).padStart(2, "0");
    return {
      preset: text,
      label: monthLabel(`${year}-${mm}`),
      from: `${year}-${mm}-01`,
      to: `${year}-${mm}-${String(lastDayOfMonth(year, month)).padStart(2, "0")}`,
    };
  }

  return null;
}

/** السنوات المالية المتاحة للاختيار، الأحدث أولاً. */
export function comparisonYearOptions(fiscalYearStart: string, currentFiscalYear: number): number[] {
  const years: number[] = [];
  for (let year = currentFiscalYear + 1; year >= currentFiscalYear - 4; year -= 1) {
    const range = fiscalYearRange(year, fiscalYearStart);
    if (range.from <= `${currentFiscalYear + 1}-12-31`) years.push(year);
  }
  return years;
}

/** الفترتان الافتراضيتان: السنة المالية الحالية والسابقة. */
export function defaultComparisonPresets(currentFiscalYear: number): [string, string, string] {
  return [String(currentFiscalYear), String(currentFiscalYear - 1), ""];
}

function pctChange(first: number, last: number): number | null {
  if (first === 0) return null;
  return ((last - first) / Math.abs(first)) * 100;
}

function alignRows(
  statements: Array<Array<{ key: string; label: string; amount: number; level: number; isTotal?: boolean; isHeader?: boolean }>>,
): ComparisonRow[] {
  const order: string[] = [];
  const meta = new Map<string, { label: string; level: number; isTotal?: boolean; isHeader?: boolean }>();

  for (const lines of statements) {
    for (const line of lines) {
      if (!meta.has(line.key)) {
        order.push(line.key);
        meta.set(line.key, { label: line.label, level: line.level, isTotal: line.isTotal, isHeader: line.isHeader });
      }
    }
  }

  return order.map((key) => {
    const info = meta.get(key)!;
    const values = statements.map((lines) => {
      const line = lines.find((item) => item.key === key);
      return line ? line.amount : null;
    });
    const first = values[0];
    const last = values[values.length - 1];
    const comparable = first !== null && last !== null && !info.isHeader;
    const change = comparable ? last - first : null;
    return {
      key,
      label: info.label,
      level: info.level,
      isTotal: info.isTotal,
      isHeader: info.isHeader,
      values,
      change,
      changePct: comparable ? pctChange(first, last) : null,
    };
  });
}

function metric(
  key: string,
  label: string,
  hint: string,
  values: number[],
): ComparisonMetric {
  const first = values[0];
  const last = values[values.length - 1];
  return {
    key,
    label,
    hint,
    values,
    change: values.length >= 2 ? last - first : null,
    changePct: values.length >= 2 ? pctChange(first, last) : null,
  };
}

export function comparePeriods({
  ledger,
  presets,
  fiscalYearStart,
}: {
  ledger: Ledger;
  presets: ComparisonPreset[];
  fiscalYearStart: string;
}): PeriodComparison {
  const warnings: string[] = [];
  const columns: ComparisonColumn[] = [];

  for (const preset of presets) {
    if (!preset.trim()) continue;
    const resolved = resolveComparisonPeriod(preset, fiscalYearStart);
    if (!resolved) {
      warnings.push(`صيغة فترة غير مفهومة: «${preset}». استخدم 2025 لسنة مالية أو 2025-03 لشهر.`);
      continue;
    }
    if (columns.some((column) => column.preset === resolved.preset)) {
      warnings.push(`الفترة «${resolved.label}» مكررة في المقارنة وأُهملت.`);
      continue;
    }
    columns.push(resolved);
  }

  if (columns.length < 2) {
    warnings.push("المقارنة تحتاج فترتين مختلفتين على الأقل؛ اختر فترة ثانية.");
  }

  // ترتيب زمني تصاعدي حتى يكون «الفرق» دائماً الأحدث − الأقدم أياً كان ترتيب اختيار المستخدم.
  columns.sort((a, b) => a.from.localeCompare(b.from));

  const incomes = columns.map((column) =>
    buildIncomeStatement(ledger, { from: column.from, to: column.to }),
  );
  const balances = columns.map((column) =>
    buildBalanceSheet(ledger, { from: column.from, to: column.to, periodStart: column.from }),
  );

  for (const [index, income] of incomes.entries()) {
    if (income.warnings.length) {
      warnings.push(`${columns[index].label}: ${income.warnings[0]}`);
    }
    const balance = balances[index];
    if (!balance.balanced) {
      warnings.push(
        `${columns[index].label}: المركز المالي غير متوازن بفرق ${balance.difference.toFixed(2)} كما في ${balance.asOf}.`,
      );
    }
  }

  const metrics = [
    metric("net_revenue", "صافي الإيرادات", "من قائمة الدخل للفترة", incomes.map((item) => item.netRevenue)),
    metric("gross_profit", "مجمل الربح", "صافي الإيرادات − تكلفة المبيعات", incomes.map((item) => item.grossProfit)),
    metric(
      "operating_profit",
      "الربح التشغيلي",
      "مجمل الربح − المصروفات التشغيلية",
      incomes.map((item) => item.operatingProfit),
    ),
    metric("net_profit", "صافي الربح", "بعد الإيرادات والمصروفات الأخرى والضريبة", incomes.map((item) => item.netProfit)),
    metric("total_assets", "إجمالي الأصول", "كما في نهاية كل فترة", balances.map((item) => item.totalAssets)),
    metric("total_liabilities", "إجمالي الالتزامات", "كما في نهاية كل فترة", balances.map((item) => item.totalLiabilities)),
    metric("total_equity", "حقوق الملكية", "كما في نهاية كل فترة", balances.map((item) => item.totalEquity)),
  ];

  return {
    columns,
    income: alignRows(incomes.map((item) => item.lines)),
    balance: alignRows(balances.map((item) => item.lines)),
    metrics,
    warnings,
  };
}
