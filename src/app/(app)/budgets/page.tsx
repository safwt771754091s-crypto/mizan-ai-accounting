import type { Metadata } from "next";
import { deleteBudgetAction, saveBudgetAction } from "@/app/actions/budgets";
import { compareBudgets } from "@/lib/accounting/budgets";
import { loadCompanyContext } from "@/lib/data/context";
import { Money } from "@/components/app/money";
import { NoCompanyState } from "@/components/app/blocks";
import { BudgetComparisonChart } from "@/components/app/charts";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, PageHeader } from "@/components/ui/misc";
import { EmptyRow, Table, TableWrap, TBody, TD, TH, THead, TR } from "@/components/ui/table";

export const metadata: Metadata = { title: "الموازنة مقابل الفعلي" };

type Params = Record<string, string | string[] | undefined>;

function str(params: Params, key: string): string | undefined {
  const value = params[key];
  return typeof value === "string" ? value : undefined;
}

const STATUS_LABEL = {
  on_track: "داخل الموازنة",
  over: "تجاوز الموازنة",
  under: "أقل من الموازنة",
  no_budget: "بلا موازنة",
} as const;
const STATUS_VARIANT = { on_track: "success", over: "danger", under: "warning", no_budget: "neutral" } as const;

export default async function BudgetsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const ctx = await loadCompanyContext(str(params, "company"));

  if (!ctx.company) {
    return (
      <>
        <PageHeader title="الموازنة مقابل الفعلي" />
        <NoCompanyState />
      </>
    );
  }

  const company = ctx.company;
  const startYear = Number(company.fiscalYearStart.slice(0, 4));
  const currentYear = new Date().getFullYear();
  const lastYear = Math.max(startYear, currentYear) + 1;
  const years: number[] = [];
  for (let year = lastYear; year >= startYear; year -= 1) years.push(year);

  const requestedYear = Number(str(params, "year"));
  const fiscalYear = Number.isInteger(requestedYear) && requestedYear >= 1900 ? requestedYear : startYear;

  const comparison = compareBudgets({
    ledger: ctx.ledger,
    budgets: (ctx.data.budgets ?? []).map((budget) => ({
      accountCode: budget.accountCode,
      fiscalYear: budget.fiscalYear,
      amount: budget.amount,
      note: budget.note,
    })),
    fiscalYear,
    fiscalYearStart: company.fiscalYearStart,
  });

  const budgetableAccounts = ctx.ledger.accounts
    .filter((account) => account.isActive !== false && (account.type === "revenue" || account.type === "expense"))
    .sort((a, b) => a.code.localeCompare(b.code));

  const budgetError = str(params, "budgetError");
  const budgetSaved = str(params, "budgetSaved");
  const budgetDeleted = str(params, "budgetDeleted");
  const canEdit = ctx.allows("journal.create");
  const currency = ctx.currency;

  const chartData = [...comparison.lines]
    .sort((a, b) => b.budget.minus(a.budget).toNumber())
    .slice(0, 8)
    .map((line) => ({
      name: `${line.accountCode} ${line.accountName}`.slice(0, 22),
      budget: line.budget.toNumber(),
      actual: line.actual.toNumber(),
    }));

  return (
    <>
      <PageHeader
        eyebrow={company.name}
        title="الموازنة مقابل الفعلي"
        description={`السنة المالية ${fiscalYear} (${comparison.from} — ${comparison.to}). الفعلي من القيود المرحّلة فقط.`}
        actions={
          <form method="get" className="flex flex-wrap items-end gap-2 rounded-xl border border-line bg-white p-3 no-print">
            <input type="hidden" name="company" value={company.id} />
            <label className="text-[11px] font-semibold text-muted">
              السنة المالية
              <select
                name="year"
                defaultValue={String(fiscalYear)}
                className="mt-1 block h-9 rounded-lg border border-line bg-white px-2 text-xs text-ink"
              >
                {years.map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="h-9 rounded-lg bg-brand-700 px-3 text-xs font-bold text-white">
              عرض
            </button>
          </form>
        }
      />

      {budgetError ? (
        <Alert variant="danger" title="تعذر تنفيذ العملية">
          {budgetError}
        </Alert>
      ) : null}
      {budgetSaved ? (
        <Alert variant="success" title="تم الحفظ">
          حُفظت موازنة الحساب {budgetSaved} للسنة {fiscalYear}.
        </Alert>
      ) : null}
      {budgetDeleted ? (
        <Alert variant="success" title="تم الحذف">
          حُذف سطر الموازنة.
        </Alert>
      ) : null}

      <Alert variant="info" title="كيف تُقرأ المقارنة">
        الموازنة سنوية لكل حساب. الفعلي هو حركة الفترة داخل السنة المالية من القيود المرحّلة فقط، بموجب طبيعة الحساب
        (الإيراد بالدائن موجب، والمصروف بالمدين موجب). لا تُقدَّر أي قيمة غائبة، والحساب بلا حركة يظهر بفعلي صفر.
        تجاوز موازنة المصروف أو نقص موازنة الإيراد يُبرز للمراجعة، وليس دليلاً على خطأ بحد ذاته.
      </Alert>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-line bg-white p-4">
          <p className="text-[11px] font-semibold text-muted">موازنة الإيرادات</p>
          <Money value={comparison.revenue.budget.toNumber()} currency={currency} className="text-lg font-bold" />
          <p className="mt-1 text-[11px] text-muted">الفعلي {comparison.revenue.actual.toFixed(2)}</p>
        </div>
        <div className="rounded-xl border border-line bg-white p-4">
          <p className="text-[11px] font-semibold text-muted">موازنة المصروفات</p>
          <Money value={comparison.expense.budget.toNumber()} currency={currency} className="text-lg font-bold" />
          <p className="mt-1 text-[11px] text-muted">الفعلي {comparison.expense.actual.toFixed(2)}</p>
        </div>
        <div className="rounded-xl border border-line bg-white p-4">
          <p className="text-[11px] font-semibold text-muted">فرق الإيرادات</p>
          <Money value={comparison.revenue.variance.toNumber()} currency={currency} colored className="text-lg font-bold" />
          <p className="mt-1 text-[11px] text-muted">موجب = أعلى من الموازنة</p>
        </div>
        <div className="rounded-xl border border-line bg-white p-4">
          <p className="text-[11px] font-semibold text-muted">فرق المصروفات</p>
          <Money value={comparison.expense.variance.toNumber()} currency={currency} colored className="text-lg font-bold" />
          <p className="mt-1 text-[11px] text-muted">موجب = تجاوز للموازنة</p>
        </div>
      </div>

      {chartData.length ? (
        <Card>
          <CardHeader>
            <CardTitle>الموازنة مقابل الفعلي — أكبر البنود</CardTitle>
            <CardDescription>أعلى ثمانية بنود بمبلغ الموازنة للسنة {fiscalYear}.</CardDescription>
          </CardHeader>
          <CardContent>
            <BudgetComparisonChart data={chartData} currency={currency} />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>بنود الموازنة</CardTitle>
          <CardDescription>نسبة الاستهلاك = الفعلي ÷ الموازنة. الفرق = الفعلي − الموازنة.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <TableWrap>
            <Table>
              <THead>
                <TR>
                  <TH>الحساب</TH>
                  <TH>النوع</TH>
                  <TH>الموازنة</TH>
                  <TH>الفعلي</TH>
                  <TH>الفرق</TH>
                  <TH>الاستهلاك</TH>
                  <TH>الحالة</TH>
                  {canEdit ? <TH>إجراء</TH> : null}
                </TR>
              </THead>
              <TBody>
                {comparison.lines.length ? (
                  comparison.lines.map((line) => {
                    const record = (ctx.data.budgets ?? []).find(
                      (budget) => budget.fiscalYear === fiscalYear && budget.accountCode === line.accountCode,
                    );
                    return (
                      <TR key={line.accountCode}>
                        <TD>
                          <span className="font-semibold">{line.accountName}</span>
                          <span className="block text-[11px] text-muted">{line.accountCode}</span>
                        </TD>
                        <TD className="text-[11px] text-muted">{line.type === "revenue" ? "إيراد" : "مصروف"}</TD>
                        <TD className="num">{line.budget.toFixed(2)}</TD>
                        <TD className="num">{line.actual.toFixed(2)}</TD>
                        <TD>
                          <Money value={line.variance.toNumber()} currency={currency} colored />
                        </TD>
                        <TD>
                          {line.utilization === null ? (
                            <span className="text-[11px] text-muted">—</span>
                          ) : (
                            <div className="min-w-24">
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
                                <div
                                  className={`h-full rounded-full ${line.utilization > 100 ? "bg-danger" : "bg-teal-600"}`}
                                  style={{ width: `${Math.min(100, Math.max(0, line.utilization))}%` }}
                                />
                              </div>
                              <span className="text-[11px] text-muted">{line.utilization.toFixed(1)}%</span>
                            </div>
                          )}
                        </TD>
                        <TD>
                          <Badge variant={STATUS_VARIANT[line.status]}>{STATUS_LABEL[line.status]}</Badge>
                        </TD>
                        {canEdit ? (
                          <TD>
                            {record ? (
                              <form action={deleteBudgetAction}>
                                <input type="hidden" name="companyId" value={company.id} />
                                <input type="hidden" name="fiscalYear" value={fiscalYear} />
                                <input type="hidden" name="budgetId" value={record.id} />
                                <button type="submit" className="text-[11px] font-semibold text-danger hover:underline">
                                  حذف
                                </button>
                              </form>
                            ) : null}
                          </TD>
                        ) : null}
                      </TR>
                    );
                  })
                ) : (
                  <EmptyRow colSpan={canEdit ? 8 : 7} message={`لا بنود موازنة للسنة ${fiscalYear} بعد.`} />
                )}
              </TBody>
            </Table>
          </TableWrap>
        </CardContent>
      </Card>

      {canEdit ? (
        <Card>
          <CardHeader>
            <CardTitle>إضافة أو تعديل بند موازنة</CardTitle>
            <CardDescription>حفظ الحساب نفسه للسنة نفسها يحدّث المبلغ بدل إنشاء بند مكرر.</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={saveBudgetAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <input type="hidden" name="companyId" value={company.id} />
              <input type="hidden" name="fiscalYear" value={fiscalYear} />
              <label className="text-[11px] font-semibold text-muted">
                الحساب
                <select
                  name="accountCode"
                  required
                  className="mt-1 block h-9 w-full rounded-lg border border-line bg-white px-2 text-xs text-ink"
                >
                  <option value="">اختر حساباً</option>
                  {budgetableAccounts.map((account) => (
                    <option key={account.code} value={account.code}>
                      {account.code} — {account.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-[11px] font-semibold text-muted">
                مبلغ الموازنة السنوي
                <input
                  type="number"
                  name="amount"
                  min="0"
                  step="0.01"
                  required
                  className="mt-1 block h-9 w-full rounded-lg border border-line bg-white px-2 text-xs text-ink"
                />
              </label>
              <label className="text-[11px] font-semibold text-muted">
                ملاحظة (اختياري)
                <input
                  type="text"
                  name="note"
                  maxLength={300}
                  className="mt-1 block h-9 w-full rounded-lg border border-line bg-white px-2 text-xs text-ink"
                />
              </label>
              <div className="flex items-end">
                <button type="submit" className="h-9 w-full rounded-lg bg-brand-700 px-3 text-xs font-bold text-white">
                  حفظ البند
                </button>
              </div>
            </form>
            {comparison.unbudgetedAccounts.length ? (
              <p className="mt-3 text-[11px] leading-5 text-muted">
                حسابات لها حركة في السنة بلا موازنة: {comparison.unbudgetedAccounts.join("، ")}. أضف لها بنوداً لتظهر في
                المقارنة.
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <Alert variant="warning" title="عرض فقط">
          دورك الحالي لا يملك صلاحية إضافة أو تعديل الموازنة.
        </Alert>
      )}

      {comparison.unknownAccounts.length ? (
        <Alert variant="warning" title="حسابات في الموازنة غير موجودة في الدليل">
          {comparison.unknownAccounts.join("، ")} — قد تكون حُذفت أو تغيّر رمزها. صحّح البنود لتظهر في المقارنة.
        </Alert>
      ) : null}
    </>
  );
}
