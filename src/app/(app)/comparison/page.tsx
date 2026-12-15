import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftRight } from "lucide-react";
import {
  comparisonYearOptions,
  comparePeriods,
  defaultComparisonPresets,
  resolveComparisonPeriod,
} from "@/lib/accounting/comparison";
import { fiscalYearOf } from "@/lib/accounting/budgets";
import { loadCompanyContext } from "@/lib/data/context";
import { monthLabel } from "@/lib/utils/dates";
import { Money } from "@/components/app/money";
import { ChangeBadge, NoCompanyState } from "@/components/app/blocks";
import { PeriodComparisonChart } from "@/components/app/charts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, PageHeader, SectionTitle } from "@/components/ui/misc";
import { PrintButton } from "@/components/app/print-button";
import { Table, TableWrap, TBody, TD, TH, THead, TR } from "@/components/ui/table";

export const metadata: Metadata = { title: "مقارنة الفترات" };

const SLOTS = ["a", "b", "c"] as const;

function monthsBack(end: string, count: number): string[] {
  const [year, month] = end.split("-").map(Number);
  const result: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const total = year * 12 + (month - 1) - index;
    const y = Math.floor(total / 12);
    const m = (total % 12) + 1;
    result.push(`${y}-${String(m).padStart(2, "0")}`);
  }
  return result;
}

export default async function ComparisonPage({
  searchParams,
}: {
  searchParams: Promise<{ company?: string; a?: string; b?: string; c?: string }>;
}) {
  const params = await searchParams;
  const ctx = await loadCompanyContext(params.company);

  if (!ctx.company) {
    return (
      <>
        <PageHeader title="مقارنة الفترات" />
        <NoCompanyState />
      </>
    );
  }

  const company = ctx.company;
  const currentFiscalYear = fiscalYearOf(ctx.period.to, company.fiscalYearStart);
  const defaults = defaultComparisonPresets(currentFiscalYear);
  const presets = SLOTS.map((slot, index) => params[slot] ?? defaults[index]);
  const comparison = comparePeriods({
    ledger: ctx.ledger,
    presets,
    fiscalYearStart: company.fiscalYearStart,
  });

  const years = comparisonYearOptions(company.fiscalYearStart, currentFiscalYear);
  const months = monthsBack(ctx.period.to, 24);
  const columns = comparison.columns;

  const chartData = ["صافي الإيرادات", "مجمل الربح", "صافي الربح"].map((name, metricIndex) => ({
    name,
    ...Object.fromEntries(
      columns.map((column, columnIndex) => [column.preset, comparison.metrics[[0, 1, 3][metricIndex]].values[columnIndex]]),
    ),
  }));
  const series = columns.map((column) => ({ key: column.preset, label: column.label }));

  const periodLabel = (preset: string) => {
    const resolved = resolveComparisonPeriod(preset, company.fiscalYearStart);
    return resolved ? `${resolved.from} — ${resolved.to}` : preset;
  };

  return (
    <>
      <div className="no-print">
        <PageHeader
          eyebrow={company.name}
          title="مقارنة الفترات والأعوام"
          description="قارن حتى ثلاث فترات في جدول واحد: سنة مالية كاملة أو شهر محدد، مرتّبة زمنياً، مع الفرق والنسبة والتغير في كل بند."
          actions={
            <>
              <Button asChild variant="outline">
                <Link href={`/reports?company=${company.id}`}>
                  <ArrowLeftRight className="h-4 w-4" />
                  التقرير الشامل
                </Link>
              </Button>
              <PrintButton label="طباعة / PDF" />
            </>
          }
        />
      </div>

      <form
        method="get"
        className="no-print mb-4 flex flex-wrap items-end gap-3 rounded-2xl border border-line bg-white p-4"
      >
        <input type="hidden" name="company" value={company.id} />
        {SLOTS.map((slot, index) => (
          <label key={slot} className="text-[11px] font-semibold text-muted">
            {`الفترة ${index + 1}`}
            <select
              name={slot}
              defaultValue={presets[index]}
              className="mt-1 block h-9 min-w-44 rounded-lg border border-line bg-white px-2 text-xs text-ink"
            >
              <option value="">— بدون —</option>
              <optgroup label="سنوات مالية">
                {years.map((year) => (
                  <option key={`y-${year}`} value={String(year)}>
                    {`السنة المالية ${year}`}
                  </option>
                ))}
              </optgroup>
              <optgroup label="أشهر">
                {months.map((month) => (
                  <option key={`m-${month}`} value={month}>
                    {monthLabel(month)}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
        ))}
        <Button type="submit" size="sm">
          قارن
        </Button>
        <p className="w-full text-[10px] leading-5 text-muted">
          «السنة المالية» تبدأ في {company.fiscalYearStart} وتنتهي في {company.fiscalYearEnd}؛ فالسنة 2025 تعني{" "}
          {periodLabel("2025")}. الأشهر ميلادية كاملة من أول الشهر إلى آخره.
        </p>
      </form>

      {comparison.warnings.length ? (
        <div className="mb-4 space-y-2">
          {comparison.warnings.map((warning) => (
            <Alert key={warning} variant="warning">
              {warning}
            </Alert>
          ))}
        </div>
      ) : null}

      {columns.length < 2 ? null : (
        <>
          <SectionTitle hint={`${columns.length} فترات — العملة ${company.currency}`}>المؤشرات الرئيسية</SectionTitle>
          <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {comparison.metrics.map((metric) => (
              <Card key={metric.key}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-sm">{metric.label}</CardTitle>
                      <CardDescription className="text-[10px]">{metric.hint}</CardDescription>
                    </div>
                    <ChangeBadge value={metric.changePct} />
                  </div>
                </CardHeader>
                <CardContent className="space-y-1.5">
                  {metric.values.map((value, index) => (
                    <div key={columns[index].preset} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-muted">{columns[index].label}</span>
                      <Money value={value} currency={ctx.currency} className="font-semibold" />
                    </div>
                  ))}
                  <p className="border-t border-line pt-1.5 text-[10px] text-muted">
                    الفرق:{" "}
                    {metric.change === null ? (
                      "غير متاح"
                    ) : (
                      <Money value={metric.change} currency={ctx.currency} colored showCurrency={false} />
                    )}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card className="mb-5">
            <CardHeader>
              <CardTitle>مقارنة بيانية</CardTitle>
              <CardDescription>صافي الإيرادات ومجمل الربح وصافي الربح في كل فترة.</CardDescription>
            </CardHeader>
            <CardContent>
              <PeriodComparisonChart data={chartData} series={series} currency={ctx.currency} />
            </CardContent>
          </Card>

          <Card className="mb-5 print-page">
            <CardHeader>
              <CardTitle>قائمة الدخل — مقارنة تفصيلية</CardTitle>
              <CardDescription>كل بند مقابل الفترات المختارة، والفرق بين العمود الأخير والأول.</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <TableWrap className="rounded-none border-0">
                <Table>
                  <THead>
                    <TR>
                      <TH>البند</TH>
                      {columns.map((column) => (
                        <TH key={column.preset} className="text-center">
                          <span className="block">{column.label}</span>
                          <span className="block text-[9px] font-normal opacity-80" dir="ltr">
                            {column.from} — {column.to}
                          </span>
                        </TH>
                      ))}
                      <TH className="text-center">الفرق</TH>
                      <TH className="text-center">التغير</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {comparison.income.map((row) => (
                      <TR key={row.key}>
                        <TD className={row.isHeader ? "font-bold text-brand-900" : row.isTotal ? "font-bold" : ""}>
                          <span style={{ paddingInlineStart: `${row.level * 10}px` }}>{row.label}</span>
                        </TD>
                        {row.values.map((value, index) => (
                          <TD key={`${row.key}-${index}`} className="num text-center">
                            {value === null ? "—" : <Money value={value} currency={ctx.currency} showCurrency={false} />}
                          </TD>
                        ))}
                        <TD className="text-center">
                          {row.change === null ? (
                            <span className="text-[10px] text-muted">—</span>
                          ) : (
                            <Money value={row.change} currency={ctx.currency} colored showCurrency={false} />
                          )}
                        </TD>
                        <TD className="text-center">
                          {row.changePct === null ? (
                            <span className="text-[10px] text-muted">—</span>
                          ) : (
                            <ChangeBadge value={row.changePct} />
                          )}
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </TableWrap>
            </CardContent>
          </Card>

          <Card className="print-page">
            <CardHeader>
              <div>
                <CardTitle>قائمة المركز المالي — مقارنة تفصيلية</CardTitle>
                <CardDescription>الأرصدة كما في نهاية كل فترة، لا حركة الفترة.</CardDescription>
              </div>
              <Badge variant="neutral">أرصدة</Badge>
            </CardHeader>
            <CardContent className="p-0">
              <TableWrap className="rounded-none border-0">
                <Table>
                  <THead>
                    <TR>
                      <TH>البند</TH>
                      {columns.map((column) => (
                        <TH key={column.preset} className="text-center">
                          {column.label}
                        </TH>
                      ))}
                      <TH className="text-center">الفرق</TH>
                      <TH className="text-center">التغير</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {comparison.balance.map((row) => (
                      <TR key={row.key}>
                        <TD className={row.isHeader ? "font-bold text-brand-900" : row.isTotal ? "font-bold" : ""}>
                          <span style={{ paddingInlineStart: `${row.level * 10}px` }}>{row.label}</span>
                        </TD>
                        {row.values.map((value, index) => (
                          <TD key={`${row.key}-${index}`} className="num text-center">
                            {value === null ? "—" : <Money value={value} currency={ctx.currency} showCurrency={false} />}
                          </TD>
                        ))}
                        <TD className="text-center">
                          {row.change === null ? (
                            <span className="text-[10px] text-muted">—</span>
                          ) : (
                            <Money value={row.change} currency={ctx.currency} colored showCurrency={false} />
                          )}
                        </TD>
                        <TD className="text-center">
                          {row.changePct === null ? (
                            <span className="text-[10px] text-muted">—</span>
                          ) : (
                            <ChangeBadge value={row.changePct} />
                          )}
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </TableWrap>
            </CardContent>
          </Card>

          <div className="mt-4 rounded-2xl border border-line bg-surface p-4 text-[10px] leading-6 text-muted">
            <p className="mb-1 font-bold text-ink">كيف تُحسب المقارنة</p>
            <p>• قائمة الدخل تمثل حركة الفترة (من — إلى)، وقائمة المركز المالي تمثل الأرصدة كما في نهاية الفترة.</p>
            <p>
              • تُرتَّب الأعمدة زمنياً تصاعدياً مهما كان ترتيب اختيارك، و«الفرق» = أحدث فترة − أقدمها؛ و«التغير» نسبي على
              أساس أقدم فترة، ولا يُعرض إذا كانت قيمتها صفراً.
            </p>
            <p>• البند الغائب في فترة يظهر بشرطة ولا يُحسب كصفر، حتى لا تُضخَّم النسب.</p>
            <p>• المقارنة بين أشهر مختلفة الطول أو بين موسمين قد تعكس الموسمية لا الأداء؛ اقرأ الأرقام مع طبيعة النشاط.</p>
          </div>
        </>
      )}
    </>
  );
}
