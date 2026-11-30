import type { Metadata } from "next";
import { saveFxRateAction } from "@/app/actions/fx";
import {
  buildCurrencyExposure,
  detectRealizedFxDifferences,
  revalueExposure,
} from "@/lib/accounting/fx-differences";
import { loadCompanyContext, resolvePeriod } from "@/lib/data/context";
import type { FxRate } from "@/lib/data/types";
import { Money } from "@/components/app/money";
import { NoCompanyState } from "@/components/app/blocks";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, PageHeader, SectionTitle } from "@/components/ui/misc";
import { Table, TableWrap, TBody, TD, TH, THead, TR } from "@/components/ui/table";

export const metadata: Metadata = { title: "العملات وفروق الصرف" };

type Params = Record<string, string | string[] | undefined>;

function str(params: Params, key: string): string | undefined {
  const value = params[key];
  return typeof value === "string" ? value : undefined;
}

export default async function FxPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const ctx = await loadCompanyContext(str(params, "company"));

  if (!ctx.company) {
    return (
      <>
        <PageHeader title="العملات وفروق الصرف" />
        <NoCompanyState />
      </>
    );
  }

  const period = resolvePeriod({ from: str(params, "from"), to: str(params, "to") }, ctx.period);
  const baseCurrency = ctx.ledger.currency;
  const fxError = str(params, "fxError");
  const fxSaved = str(params, "fxSaved");

  const savedRates: FxRate[] = ctx.data.fxRates ?? [];
  /** أحدث سعر محفوظ للعملة بتاريخ لا يتجاوز نهاية الفترة، وإلا أحدث سعر متاح. */
  function savedRateFor(currency: string): FxRate | undefined {
    const forCurrency = savedRates.filter((item) => item.currency === currency);
    const eligible = forCurrency
      .filter((item) => item.asOf <= period.to)
      .sort((a, b) => b.asOf.localeCompare(a.asOf));
    return eligible[0] ?? [...forCurrency].sort((a, b) => b.asOf.localeCompare(a.asOf))[0];
  }

  const overrides: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (key.startsWith("rate_") && typeof value === "string") overrides[key.slice(5)] = value;
  }

  const exposure = buildCurrencyExposure(ctx.ledger, { to: period.to });
  const applied: Record<string, { value: number; source: string }> = {};
  for (const item of exposure.currencies) {
    const override = overrides[item.currency]?.trim();
    if (override) {
      applied[item.currency] = { value: Number(override), source: "مُدخل الآن" };
      continue;
    }
    const saved = savedRateFor(item.currency);
    if (saved) applied[item.currency] = { value: saved.rate, source: `محفوظ ${saved.asOf}` };
  }

  const revaluation = revalueExposure(
    exposure,
    Object.fromEntries(Object.entries(applied).map(([currency, item]) => [currency, item.value])),
    period.to,
  );
  const realized = detectRealizedFxDifferences(ctx.ledger, { from: period.from, to: period.to });
  const totalRealized = realized.reduce((sum, item) => sum + item.difference.toNumber(), 0);
  const hasExposure = exposure.currencies.length > 0;

  return (
    <>
      <PageHeader
        eyebrow={ctx.company.name}
        title="العملات وفروق الصرف"
        description={`الانكشاف بالعملات الأجنبية مقابل ${baseCurrency} حتى ${period.to}، مع فروق العملة المحققة بين القيود المرتبطة بنفس المرجع.`}
      />

      {fxError ? (
        <Alert variant="danger" title="لم يُحفظ السعر">
          {fxError}
        </Alert>
      ) : null}
      {fxSaved ? (
        <Alert variant="success" title="تم حفظ سعر الإقفال">
          حُفظ سعر {fxSaved} وأُعيد حساب التقييم. السعر محفوظ ضمن بيانات الشركة ويُستخدم في التقرير الشامل.
        </Alert>
      ) : null}

      <Alert variant="info" title="منهجية الحساب">
        القيمة الدفترية لكل حساب = مجموع (مدين − دائن) × سعر صرف قيده. تُعاد التقييم البنود النقدية فقط (نقدية، بنوك،
        عملاء، موردون، قروض، ضرائب) بسعر الإقفال المعتمد؛ المخزون والأصول الثابتة والإيرادات لا تُعاد تقييمها. الفرق غير
        المحقق = (صافي الرصيد الأجنبي × سعر الإقفال) − القيمة الدفترية. لا يُنشئ النظام قيد إعادة تقييم تلقائياً، ولا
        يفترض سعراً لعملة لم تُسجَّل لها سعراً.
      </Alert>

      <Card className="no-print">
        <CardHeader>
          <CardTitle>أسعار الإقفال المعتمدة</CardTitle>
          <CardDescription>
            تُطبَّق أحدث أسعار محفوظة بتاريخ لا يتجاوز {period.to}. يمكنك تجربة سعر آخر مؤقتاً دون حفظه.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form method="get" className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="company" value={ctx.company.id} />
            <label className="text-[11px] font-semibold text-muted">
              حتى تاريخ
              <input
                type="date"
                name="to"
                defaultValue={period.to}
                className="mt-1 block h-9 rounded-lg border border-line bg-white px-2 text-xs text-ink"
              />
            </label>
            {hasExposure ? (
              exposure.currencies.map((item) => (
                <label key={item.currency} className="text-[11px] font-semibold text-muted">
                  سعر إقفال {item.currency}
                  <input
                    type="text"
                    inputMode="decimal"
                    name={`rate_${item.currency}`}
                    defaultValue={applied[item.currency]?.value ?? ""}
                    placeholder="0.0000"
                    className="mt-1 block h-9 w-28 rounded-lg border border-line bg-white px-2 text-xs text-ink"
                  />
                </label>
              ))
            ) : (
              <p className="text-xs text-muted">لا توجد عملات أجنبية لها انكشاف نقدي في هذه الفترة.</p>
            )}
            <button
              type="submit"
              className="h-9 rounded-lg bg-brand-600 px-4 text-xs font-semibold text-white hover:bg-brand-700"
            >
              تحديث التقييم
            </button>
          </form>
        </CardContent>
      </Card>

      <Card className="no-print">
        <CardHeader>
          <CardTitle>حفظ سعر إقفال</CardTitle>
          <CardDescription>
            السعر المحفوظ يبقى أثراً للمراجعة ويُستخدم تلقائياً في التقييم والتقرير الشامل. لحفظ سعر جديد في تاريخ آخر
            أدخل التاريخ نفسه.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={saveFxRateAction} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="companyId" value={ctx.company.id} />
            <input type="hidden" name="to" value={period.to} />
            <label className="text-[11px] font-semibold text-muted">
              العملة
              <input
                type="text"
                name="currency"
                required
                maxLength={3}
                defaultValue={exposure.currencies[0]?.currency ?? "USD"}
                className="mt-1 block h-9 w-24 rounded-lg border border-line bg-white px-2 text-xs uppercase text-ink"
              />
            </label>
            <label className="text-[11px] font-semibold text-muted">
              تاريخ الإقفال
              <input
                type="date"
                name="asOf"
                required
                defaultValue={period.to}
                className="mt-1 block h-9 rounded-lg border border-line bg-white px-2 text-xs text-ink"
              />
            </label>
            <label className="text-[11px] font-semibold text-muted">
              السعر مقابل {baseCurrency}
              <input
                type="text"
                inputMode="decimal"
                name="rate"
                required
                placeholder="0.0000"
                className="mt-1 block h-9 w-28 rounded-lg border border-line bg-white px-2 text-xs text-ink"
              />
            </label>
            <button
              type="submit"
              className="h-9 rounded-lg border border-brand-600 px-4 text-xs font-semibold text-brand-700 hover:bg-brand-50"
            >
              حفظ السعر
            </button>
          </form>
        </CardContent>
      </Card>

      {exposure.unconverted.length ? (
        <Alert variant="warning" title="قيود أجنبية بلا سعر صرف">
          القيود {exposure.unconverted.slice(0, 10).join("، ")}
          {exposure.unconverted.length > 10 ? " وغيرها" : ""} لم تدخل التقييم لغياب سعر صرف صالح. صحّح أسعارها ثم أعد
          الفحص.
        </Alert>
      ) : null}

      {revaluation.missingRates.length ? (
        <Alert variant="warning" title="عملات بلا سعر إقفال">
          {revaluation.missingRates.join("، ")} — لم تُقيَّم لعدم توفر سعر إقفال صالح. احفظ سعراً لها أعلاه، أو أدخله
          مؤقتاً في النموذج السابق. لا يقدّر النظام سعراً بديلاً.
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>إعادة تقييم الأرصدة النقدية</CardTitle>
          <CardDescription>الفرق موجب يعني ربحاً غير محقق، وسالب يعني خسارة غير محققة.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {revaluation.lines.length ? (
            <>
              <div className="flex flex-wrap gap-3">
                <div className="rounded-xl border border-line px-4 py-3">
                  <p className="text-[11px] font-semibold text-muted">صافي الفرق غير المحقق</p>
                  <Money
                    value={revaluation.totalUnrealized.toNumber()}
                    currency={baseCurrency}
                    colored
                    className="text-lg font-bold"
                  />
                </div>
                <div className="rounded-xl border border-line px-4 py-3">
                  <p className="text-[11px] font-semibold text-muted">عملات مُقيَّمة</p>
                  <p className="text-lg font-bold text-ink">{revaluation.lines.length}</p>
                </div>
              </div>
              <TableWrap>
                <Table>
                  <THead>
                    <TR>
                      <TH>العملة</TH>
                      <TH>صافي الرصيد الأجنبي</TH>
                      <TH>القيمة الدفترية</TH>
                      <TH>سعر الإقفال</TH>
                      <TH>مصدر السعر</TH>
                      <TH>القيمة بعد التقييم</TH>
                      <TH>الفرق غير المحقق</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {revaluation.lines.map((line) => (
                      <TR key={line.currency}>
                        <TD>
                          <Badge variant="neutral">{line.currency}</Badge>
                        </TD>
                        <TD className="num">{line.netForeign.toFixed(2)}</TD>
                        <TD>
                          <Money value={line.carryingBase.toNumber()} currency={baseCurrency} />
                        </TD>
                        <TD className="num">{line.closingRate.toFixed(4)}</TD>
                        <TD className="text-xs text-muted">{applied[line.currency]?.source ?? "—"}</TD>
                        <TD>
                          <Money value={line.revaluedBase.toNumber()} currency={baseCurrency} />
                        </TD>
                        <TD>
                          <Money value={line.unrealized.toNumber()} currency={baseCurrency} colored />
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </TableWrap>
            </>
          ) : (
            <p className="text-xs text-muted">
              لا توجد أرصدة نقدية بعملات أجنبية في هذه الفترة، أو لم تُسجَّل أسعار إقفال بعد.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>الأسعار المحفوظة</CardTitle>
          <CardDescription>أحدث 20 سعراً مسجلاً لهذه الشركة.</CardDescription>
        </CardHeader>
        <CardContent>
          {savedRates.length ? (
            <TableWrap>
              <Table>
                <THead>
                  <TR>
                    <TH>العملة</TH>
                    <TH>تاريخ الإقفال</TH>
                    <TH>السعر</TH>
                    <TH>آخر تحديث</TH>
                  </TR>
                </THead>
                <TBody>
                  {savedRates.slice(0, 20).map((rate) => (
                    <TR key={rate.id}>
                      <TD>
                        <Badge variant="neutral">{rate.currency}</Badge>
                      </TD>
                      <TD className="num">{rate.asOf}</TD>
                      <TD className="num">{rate.rate.toFixed(4)}</TD>
                      <TD className="text-xs text-muted">{rate.updatedAt?.slice(0, 16).replace("T", " ") ?? "—"}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableWrap>
          ) : (
            <p className="text-xs text-muted">لم تُسجَّل أسعار إقفال بعد.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>فروق العملة المحققة</CardTitle>
          <CardDescription>
            تُحتسب فقط عند وجود ربط صريح: نفس الحساب ونفس المرجع ونفس العملة بطرفين متعاكسين. القيود بلا مرجع لا تُطابق.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {realized.length ? (
            <>
              <div className="rounded-xl border border-line px-4 py-3">
                <p className="text-[11px] font-semibold text-muted">صافي الفروق المحققة</p>
                <Money value={totalRealized} currency={baseCurrency} colored className="text-lg font-bold" />
              </div>
              <TableWrap>
                <Table>
                  <THead>
                    <TR>
                      <TH>الحساب</TH>
                      <TH>المرجع</TH>
                      <TH>العملة</TH>
                      <TH>المبلغ المسدد</TH>
                      <TH>السعر الأصلي</TH>
                      <TH>سعر التسديد</TH>
                      <TH>الفرق</TH>
                      <TH>النوع</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {realized.map((item) => (
                      <TR key={`${item.accountCode}-${item.reference}-${item.currency}`}>
                        <TD>{item.accountCode}</TD>
                        <TD>{item.reference}</TD>
                        <TD>
                          <Badge variant="neutral">{item.currency}</Badge>
                        </TD>
                        <TD className="num">{item.settledForeign.toFixed(2)}</TD>
                        <TD className="num">{item.originalRate.toFixed(4)}</TD>
                        <TD className="num">{item.settlementRate.toFixed(4)}</TD>
                        <TD>
                          <Money value={item.difference.toNumber()} currency={baseCurrency} colored />
                        </TD>
                        <TD>
                          <Badge variant={item.difference.gte(0) ? "success" : "danger"}>
                            {item.difference.gte(0) ? "ربح" : "خسارة"}
                          </Badge>
                          {item.partial ? (
                            <Badge variant="warning" className="ms-1">
                              تسديد جزئي
                            </Badge>
                          ) : null}
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </TableWrap>
            </>
          ) : (
            <p className="text-xs text-muted">لا توجد فروق عملة محققة يمكن إثباتها من البيانات الحالية.</p>
          )}
        </CardContent>
      </Card>

      {exposure.nonMonetary.length ? (
        <section className="space-y-2">
          <SectionTitle hint="للعلم فقط — لا تُعاد تقييمها">أرصدة أجنبية في بنود غير نقدية</SectionTitle>
          <TableWrap>
            <Table>
              <THead>
                <TR>
                  <TH>الحساب</TH>
                  <TH>الاسم</TH>
                  <TH>العملة</TH>
                  <TH>صافي الرصيد الأجنبي</TH>
                  <TH>القيمة الدفترية</TH>
                </TR>
              </THead>
              <TBody>
                {exposure.nonMonetary.map((item) => (
                  <TR key={`${item.accountCode}-${item.currency}`}>
                    <TD>{item.accountCode}</TD>
                    <TD>{item.accountName}</TD>
                    <TD>
                      <Badge variant="neutral">{item.currency}</Badge>
                    </TD>
                    <TD className="num">{item.netForeign.toFixed(2)}</TD>
                    <TD>
                      <Money value={item.carryingBase.toNumber()} currency={baseCurrency} />
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableWrap>
        </section>
      ) : null}
    </>
  );
}
