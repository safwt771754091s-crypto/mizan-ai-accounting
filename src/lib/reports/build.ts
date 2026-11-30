import type { AnomalyResult, AuditFinding, DuplicateGroup, Ledger } from "@/lib/accounting/types";
import { buildTrialBalance } from "@/lib/accounting/engine";
import {
  buildBalanceSheet,
  buildCashFlowStatement,
  buildEquityStatement,
  buildIncomeStatement,
} from "@/lib/accounting/statements";
import { buildFinancialAnalysis } from "@/lib/accounting/ratios";
import { detectAuditFindings } from "@/lib/accounting/findings";
import { detectDuplicates } from "@/lib/accounting/duplicates";
import { detectAnomalies } from "@/lib/accounting/anomalies";
import { compareBudgets, fiscalYearOf, fiscalYearRange } from "@/lib/accounting/budgets";
import type { BudgetComparison } from "@/lib/accounting/budgets";
import {
  buildCurrencyExposure,
  detectRealizedFxDifferences,
  revalueExposure,
} from "@/lib/accounting/fx-differences";
import type { CurrencyExposureResult, FxRevaluation, RealizedFxDifference } from "@/lib/accounting/fx-differences";
import type { Company, CompanyData } from "@/lib/data/types";
import { formatMoney } from "@/lib/accounting/money";

export interface ReportData {
  company: Company;
  period: { from: string; to: string };
  generatedAt: string;
  trial: ReturnType<typeof buildTrialBalance>;
  income: ReturnType<typeof buildIncomeStatement>;
  balance: ReturnType<typeof buildBalanceSheet>;
  cashFlow: ReturnType<typeof buildCashFlowStatement>;
  equity: ReturnType<typeof buildEquityStatement>;
  analysis: ReturnType<typeof buildFinancialAnalysis>;
  findings: AuditFinding[];
  duplicates: DuplicateGroup[];
  anomalies: AnomalyResult[];
  fx: {
    exposure: CurrencyExposureResult;
    revaluation: FxRevaluation;
    realized: RealizedFxDifference[];
    ratesUsed: Array<{ currency: string; rate: number; asOf: string }>;
  };
  /** الموازنة السنوية والمنفذ منها حتى نهاية الفترة؛ null عند غياب بنود الموازنة. */
  budget: BudgetComparison | null;
  kpis: Array<{ label: string; value: string; hint?: string }>;
  executiveSummary: string[];
  recommendations: string[];
  sources: string[];
  limitations: string[];
}

export function buildReportData({
  company,
  data,
  ledger,
  period,
}: {
  company: Company;
  data: CompanyData;
  ledger: Ledger;
  period: { from: string; to: string };
}): ReportData {
  const trial = buildTrialBalance(ledger, period);
  const income = buildIncomeStatement(ledger, period);
  const balance = buildBalanceSheet(ledger, { ...period, periodStart: period.from });
  const cashFlow = buildCashFlowStatement(ledger, period);
  const equity = buildEquityStatement(ledger, period);
  const analysis = buildFinancialAnalysis(ledger, period);
  const findings = detectAuditFindings(ledger, period);
  const duplicates = detectDuplicates(ledger, period);
  const anomalies = detectAnomalies(ledger, period);

  // أسعار الإقفال المحفوظة: الأحدث لكل عملة بتاريخ لا يتجاوز نهاية الفترة.
  const applicableRates = (data.fxRates ?? [])
    .filter((rate) => rate.asOf <= period.to)
    .sort((a, b) => b.asOf.localeCompare(a.asOf));
  const ratesUsed: Array<{ currency: string; rate: number; asOf: string }> = [];
  const rateMap: Record<string, number> = {};
  for (const rate of applicableRates) {
    if (rateMap[rate.currency] !== undefined) continue;
    rateMap[rate.currency] = rate.rate;
    ratesUsed.push({ currency: rate.currency, rate: rate.rate, asOf: rate.asOf });
  }
  const fxExposure = buildCurrencyExposure(ledger, { to: period.to });
  const fxRevaluation = revalueExposure(fxExposure, rateMap, period.to);
  const fxRealized = detectRealizedFxDifferences(ledger, period);

  const budgetFiscalYear = fiscalYearOf(period.to, company.fiscalYearStart);
  const budgetRange = fiscalYearRange(budgetFiscalYear, company.fiscalYearStart);
  const budgetComparison = compareBudgets({
    ledger,
    budgets: (data.budgets ?? []).map((budget) => ({
      accountCode: budget.accountCode,
      fiscalYear: budget.fiscalYear,
      amount: budget.amount,
      note: budget.note,
    })),
    fiscalYear: budgetFiscalYear,
    fiscalYearStart: company.fiscalYearStart,
    // المنفذ من الموازنة: من بداية السنة المالية إلى نهاية فترة التقرير، لا السنة كاملة.
    range: { from: budgetRange.from, to: period.to < budgetRange.from ? budgetRange.to : period.to },
  });
  const budget = budgetComparison.hasBudgets ? budgetComparison : null;

  const currency = company.currency;
  const grossMargin = income.netRevenue > 0 ? (income.grossProfit / income.netRevenue) * 100 : 0;
  const netMargin = income.netRevenue > 0 ? (income.netProfit / income.netRevenue) * 100 : 0;
  const currentRatio =
    balance.totalCurrentLiabilities > 0 ? balance.totalCurrentAssets / balance.totalCurrentLiabilities : null;

  const kpis = [
    { label: "صافي الإيرادات", value: formatMoney(income.netRevenue, currency), hint: `${period.from} — ${period.to}` },
    { label: "مجمل الربح", value: formatMoney(income.grossProfit, currency), hint: `هامش ${grossMargin.toFixed(1)}%` },
    { label: "صافي الربح", value: formatMoney(income.netProfit, currency), hint: `هامش ${netMargin.toFixed(1)}%` },
    { label: "إجمالي الأصول", value: formatMoney(balance.totalAssets, currency), hint: `كما في ${period.to}` },
    {
      label: "نسبة التداول",
      value: currentRatio === null ? "غير متاحة" : currentRatio.toFixed(2),
      hint: currentRatio === null ? "لا توجد التزامات متداولة" : "أصول متداولة ÷ التزامات متداولة",
    },
    {
      label: "ملاحظات الفحص",
      value: String(findings.length),
      hint: `${findings.filter((f) => f.severity === "critical" || f.severity === "high").length} عالية الخطورة`,
    },
    { label: "اشتباه تكرار", value: String(duplicates.length), hint: "مجموعات بحاجة لمراجعة" },
    { label: "عمليات غير معتادة", value: String(anomalies.length), hint: "مؤشرات إحصائية" },
  ];

  const topExpense = analysis.expenseBreakdown[0];
  const executiveSummary = [
    `بلغ صافي إيرادات ${company.name} عن الفترة من ${period.from} إلى ${period.to} مبلغ ${formatMoney(
      income.netRevenue,
      currency,
    )}، وبلغ صافي الربح ${formatMoney(income.netProfit, currency)} بهامش صافي ${netMargin.toFixed(1)}%.`,
    `مجمل الربح ${formatMoney(income.grossProfit, currency)} بهامش ${grossMargin.toFixed(
      1,
    )}%، والمصروفات التشغيلية ${formatMoney(income.operatingExpenses, currency)}.`,
    `إجمالي الأصول ${formatMoney(balance.totalAssets, currency)} مقابل إجمالي الالتزامات ${formatMoney(
      balance.totalLiabilities,
      currency,
    )} وحقوق ملكية ${formatMoney(balance.totalEquity, currency)}. ${
      balance.balanced
        ? "المعادلة المحاسبية متوازنة."
        : `يوجد فرق غير متوازن قدره ${formatMoney(balance.difference, currency)}.`
    }`,
    topExpense
      ? `أكبر بنود المصروفات هو «${topExpense.name}» بمبلغ ${formatMoney(
          topExpense.amount,
          currency,
        )} وبنسبة ${topExpense.share.toFixed(1)}% من إجمالي المصروفات.`
      : "لم تُسجل مصروفات في الفترة المحددة.",
    `أظهر الفحص ${findings.length} ملاحظة، منها ${
      findings.filter((f) => f.severity === "critical").length
    } حرجة، إضافة إلى ${duplicates.length} مجموعة اشتباه تكرار و${anomalies.length} مؤشر عملية غير معتادة.`,
  ];

  const recommendations: string[] = [];
  for (const finding of findings.filter((f) => f.severity === "critical" || f.severity === "high").slice(0, 4)) {
    recommendations.push(`${finding.title}: ${finding.recommendation}`);
  }
  for (const group of duplicates.filter((g) => g.strength === "strong").slice(0, 2)) {
    recommendations.push(group.recommendation);
  }
  for (const anomaly of anomalies.slice(0, 2)) {
    recommendations.push(`مراجعة ${anomaly.title}: ${anomaly.reasons[0] ?? anomaly.description}`);
  }
  if (!balance.balanced) {
    recommendations.push(
      "تصحيح فروقات المركز المالي قبل اعتماد القوائم، والتحقق من الأرصدة الافتتاحية والقيود غير المتوازنة.",
    );
  }
  if (fxRevaluation.missingRates.length) {
    recommendations.push(
      `تسجيل أسعار إقفال للعملات ${fxRevaluation.missingRates.join("، ")} لتمكين إعادة تقييم الأرصدة الأجنبية في التقرير.`,
    );
  }
  if (fxRealized.length) {
    recommendations.push(
      "مراجعة فروق العملة المحققة وإثباتها في حساب فروق العملة إن لم تكن مسجلة في القيود.",
    );
  }
  if (cashFlow.available === false) {
    recommendations.push("رفع كشف بنك أو قيود نقدية تفصيلية لتمكين إعداد قائمة تدفقات نقدية موثوقة.");
  }
  if (!recommendations.length) {
    recommendations.push("استمرار المراجعة الدورية للملاحظات، وتوثيق مستندات القيود ذات المبالغ المرتفعة.");
  }

  if (budget) {
    const over = budget.lines.filter((line) => line.status === "over" || line.status === "under").slice(0, 2);
    for (const line of over) {
      recommendations.push(
        `مراجعة بند «${line.accountName}»: الفعلي ${formatMoney(line.actual.toNumber(), currency)} مقابل موازنة ${formatMoney(
          line.budget.toNumber(),
          currency,
        )} حتى ${period.to}.`,
      );
    }
  }

  const sources = [
    `عدد القيود المرحّلة في الفترة: ${trial.entryCount}`,
    `عدد الحسابات في الدليل: ${data.accounts.length}`,
    data.batches.length
      ? `عمليات الاستيراد: ${data.batches
          .slice(0, 5)
          .map((batch) => `${batch.fileName} (${batch.rowCount} صف)`)
          .join("، ")}`
      : "لم تُسجل عمليات استيراد؛ البيانات قد تكون تجريبية أو مدخلة مباشرة.",
    budget
      ? `بنود الموازنة للسنة المالية ${budget.fiscalYear}: ${budget.lines.length} بنداً، والمنفذ محسوب حتى ${period.to}.`
      : "لا بنود موازنة مسجلة للسنة المالية الحالية.",
    "مصدر الأرقام: محرك RAKAZ المحاسبي المحسوب من القيود المرحّلة فقط.",
  ];

  const limitations = [
    "التقرير تحليل مساعد أُعد آلياً، ولا يُعد رأياً قانونياً أو تقرير مراجعة معتمداً وفق المعايير المهنية.",
    "دقة النتائج تعتمد على اكتمال البيانات وتصنيف الحسابات وصحة القيود المستوردة.",
    "القيود المسودة والمستبعدة لا تدخل في الحسابات.",
    "مؤشرات التكرار والشذوذ إحصائية وقد تكون مبررة بطبيعة النشاط؛ يلزم مراجعة المستندات.",
    "قائمة التدفقات النقدية مبنية بالطريقة غير المباشرة من التغيرات في النقدية والبنك، ولا تُعرض إذا لم تكف البيانات.",
    "إعادة تقييم العملات تعتمد على أسعار إقفال مُدخلة يدوياً؛ العملات بلا سعر لا تُقيَّم ولا يُفترض لها سعر.",
    "فروق العملة المحققة تُحتسب فقط بين قيود مرتبطة بنفس المرجع، وقد تبقى فروق غير مكتشفة لغياب المرجع.",
    "الموازنة سنوية لكل حساب ولا تُوزَّع شهرياً؛ «المنفذ» هو حركة الفترة حتى تاريخ نهاية التقرير مقابل كامل الموازنة السنوية، فالمقارنة في منتصف السنة جزئية بطبيعتها.",
  ];

  return {
    company,
    period,
    generatedAt: new Date().toISOString(),
    trial,
    income,
    balance,
    cashFlow,
    equity,
    analysis,
    findings,
    duplicates,
    anomalies,
    fx: { exposure: fxExposure, revaluation: fxRevaluation, realized: fxRealized, ratesUsed },
    budget,
    kpis,
    executiveSummary,
    recommendations,
    sources,
    limitations,
  };
}
