import type { Metadata } from "next";
import Link from "next/link";
import { reconcileBank } from "@/lib/accounting/reconciliation";
import { loadCompanyContext, resolvePeriod } from "@/lib/data/context";
import { Money } from "@/components/app/money";
import { NoCompanyState, PeriodPicker } from "@/components/app/blocks";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, PageHeader } from "@/components/ui/misc";
import { EmptyRow, Table, TableWrap, TBody, TD, TH, THead, TR } from "@/components/ui/table";

export const metadata: Metadata = { title: "مطابقة كشف البنك" };

const CONFIDENCE_LABEL = { strong: "ثقة عالية", medium: "ثقة متوسطة", weak: "ثقة ضعيفة" } as const;
const CONFIDENCE_VARIANT = { strong: "success", medium: "warning", weak: "neutral" } as const;

export default async function ReconciliationPage({
  searchParams,
}: {
  searchParams: Promise<{ company?: string; from?: string; to?: string }>;
}) {
  const params = await searchParams;
  const ctx = await loadCompanyContext(params.company);

  if (!ctx.company) {
    return (
      <>
        <PageHeader title="مطابقة كشف البنك" />
        <NoCompanyState />
      </>
    );
  }

  const period = resolvePeriod(params, ctx.period);
  const records = ctx.data.records.filter((record) => record.dataset === "bank_statement");
  const result = reconcileBank({
    ledger: ctx.ledger,
    records: records.map((record) => ({ id: record.id, rowNumber: record.rowNumber, data: record.data })),
    range: period,
  });

  const currency = ctx.currency;
  const matched = result.matches.length;
  const totalLines = result.statement.movements.length;

  return (
    <>
      <PageHeader
        eyebrow={ctx.company.name}
        title="مطابقة كشف البنك"
        description={`مقارنة حركات كشف البنك المستورد مع الحسابات البنكية في الدفاتر للفترة ${period.from} — ${period.to}.`}
        actions={<PeriodPicker companyId={ctx.company.id} from={period.from} to={period.to} />}
      />

      <Alert variant="info" title="اقتراحات لا تسويات">
        النظام يطابق الحركات ويقترحها للمراجعة فقط. لا يُنشئ قيود تسوية ولا يعدّل الكشف أو الدفاتر، ولا يعتمد أي مطابقة
        تلقائياً. المطابقة واحد-لواحد: كل حركة تُستخدم مرة واحدة، والأعلى درجة تُعتمد أولاً.
      </Alert>

      {!records.length ? (
        <Alert variant="warning" title="لا يوجد كشف بنك مستورد">
          ارفع كشف الحساب البنكي من صفحة{" "}
          <Link href={`/imports?company=${ctx.company.id}`} className="font-semibold text-brand-700 underline">
            رفع الملفات
          </Link>{" "}
          باختيار نوع البيانات «كشف البنك»، ثم عُد إلى هنا للمطابقة.
        </Alert>
      ) : null}

      {records.length && !result.book.movements.length ? (
        <Alert variant="warning" title="لا حركات بنكية في الدفاتر">
          لا توجد قيود مرحّلة على حسابات من نوع «البنك» في هذه الفترة. تأكد من تصنيف الحساب البنكي في دليل الحسابات
          ومن ترحيل القيود، أو وسّع الفترة.
        </Alert>
      ) : null}

      {result.statementDuplicates.length ? (
        <Alert variant="danger" title="حركات مكررة في الكشف">
          {result.statementDuplicates.length} مجموعة حركات متطابقة في التاريخ والمبلغ والبيان. قد يكون الكشف مستورداً
          مرتين أو يحتوي حركات مكررة من البنك؛ راجعها قبل الاعتماد.
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-line bg-white p-4">
          <p className="text-[11px] font-semibold text-muted">صافي حركة الدفاتر</p>
          <Money value={result.book.net.toNumber()} currency={currency} colored className="text-lg font-bold" />
          <p className="mt-1 text-[11px] text-muted">{result.book.movements.length} حركة بنكية مرحّلة</p>
        </div>
        <div className="rounded-xl border border-line bg-white p-4">
          <p className="text-[11px] font-semibold text-muted">صافي حركة الكشف</p>
          <Money value={result.statement.net.toNumber()} currency={currency} colored className="text-lg font-bold" />
          <p className="mt-1 text-[11px] text-muted">{totalLines} حركة في الكشف</p>
        </div>
        <div className="rounded-xl border border-line bg-white p-4">
          <p className="text-[11px] font-semibold text-muted">رصيد الكشف الختامي</p>
          {result.statement.closingBalance === null ? (
            <p className="text-lg font-bold text-muted">غير متاح</p>
          ) : (
            <Money
              value={result.statement.closingBalance.toNumber()}
              currency={currency}
              className="text-lg font-bold"
            />
          )}
          <p className="mt-1 text-[11px] text-muted">
            {result.balanceDifference === null
              ? "الكشف بلا عمود رصيد"
              : `الفرق عن الدفاتر ${result.balanceDifference.toFixed(2)}`}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-white p-4">
          <p className="text-[11px] font-semibold text-muted">حالة المطابقة</p>
          <p className="text-lg font-bold text-ink">
            {matched} / {totalLines}
          </p>
          <p className="mt-1 text-[11px] text-muted">
            غير مطابق: {result.unmatchedStatement.length} في الكشف، {result.unmatchedBook.length} في الدفاتر
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>الحركات المطابقة</CardTitle>
          <CardDescription>مرتبة بدرجة الثقة. «فرق مبلغ» يعني تطابقاً بالمرجع مع اختلاف يسير في المبلغ.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <TableWrap>
            <Table>
              <THead>
                <TR>
                  <TH>تاريخ الكشف</TH>
                  <TH>بيان الكشف</TH>
                  <TH>المبلغ</TH>
                  <TH>القيد</TH>
                  <TH>تاريخ القيد</TH>
                  <TH>درجة الثقة</TH>
                  <TH>الأسباب</TH>
                </TR>
              </THead>
              <TBody>
                {result.matches.length ? (
                  result.matches.map((match) => (
                    <TR key={match.statement.recordId}>
                      <TD className="num">{match.statement.date}</TD>
                      <TD>{match.statement.description}</TD>
                      <TD>
                        <Money value={match.statement.amount.toNumber()} currency={currency} colored />
                      </TD>
                      <TD>
                        <span className="font-semibold">{match.book.entryNumber}</span>
                        <span className="block text-[11px] text-muted">{match.book.description}</span>
                      </TD>
                      <TD className="num">{match.book.date}</TD>
                      <TD>
                        <Badge variant={CONFIDENCE_VARIANT[match.confidence]}>
                          {CONFIDENCE_LABEL[match.confidence]}
                        </Badge>
                        {match.kind === "amount_mismatch" ? (
                          <Badge variant="danger" className="ms-1">
                            فرق مبلغ {match.amountDifference.abs().toFixed(2)}
                          </Badge>
                        ) : null}
                      </TD>
                      <TD className="text-[11px] text-muted">{match.reasons.join(" · ")}</TD>
                    </TR>
                  ))
                ) : (
                  <EmptyRow colSpan={7} message="لا مطابقات في الفترة المحددة." />
                )}
              </TBody>
            </Table>
          </TableWrap>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>حركات في الكشف بلا قيد مطابق</CardTitle>
          <CardDescription>قد تكون عمولات بنكية أو حركات لم تُسجَّل في الدفاتر بعد.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <TableWrap>
            <Table>
              <THead>
                <TR>
                  <TH>التاريخ</TH>
                  <TH>البيان</TH>
                  <TH>المرجع</TH>
                  <TH>المبلغ</TH>
                  <TH>الرصيد</TH>
                </TR>
              </THead>
              <TBody>
                {result.unmatchedStatement.length ? (
                  result.unmatchedStatement.map((item) => (
                    <TR key={item.recordId}>
                      <TD className="num">{item.date}</TD>
                      <TD>{item.description}</TD>
                      <TD>{item.reference || "—"}</TD>
                      <TD>
                        <Money value={item.amount.toNumber()} currency={currency} colored />
                      </TD>
                      <TD className="num">{item.balance ? item.balance.toFixed(2) : "—"}</TD>
                    </TR>
                  ))
                ) : (
                  <EmptyRow colSpan={5} message="كل حركات الكشف مطابقة." />
                )}
              </TBody>
            </Table>
          </TableWrap>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>قيود بنكية بلا حركة في الكشف</CardTitle>
          <CardDescription>قد تكون شيكات معلقة أو إيداعات لم تُقيَّد بعد في البنك.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <TableWrap>
            <Table>
              <THead>
                <TR>
                  <TH>القيد</TH>
                  <TH>التاريخ</TH>
                  <TH>البيان</TH>
                  <TH>المرجع</TH>
                  <TH>الحساب</TH>
                  <TH>المبلغ</TH>
                </TR>
              </THead>
              <TBody>
                {result.unmatchedBook.length ? (
                  result.unmatchedBook.map((item) => (
                    <TR key={`${item.entryId}-${item.accountCode}`}>
                      <TD className="font-semibold">{item.entryNumber}</TD>
                      <TD className="num">{item.date}</TD>
                      <TD>{item.description}</TD>
                      <TD>{item.reference || "—"}</TD>
                      <TD className="num">{item.accountCode}</TD>
                      <TD>
                        <Money value={item.amount.toNumber()} currency={currency} colored />
                      </TD>
                    </TR>
                  ))
                ) : (
                  <EmptyRow colSpan={6} message="كل القيود البنكية مطابقة." />
                )}
              </TBody>
            </Table>
          </TableWrap>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>حدود المطابقة</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="list-inside list-disc space-y-1 text-xs leading-6 text-muted">
            {result.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
            <li>المطابقة تعتمد على المبلغ والتاريخ والمرجع والوصف؛ قد تخطئ في الحركات المتشابهة، والمراجعة اليدوية لازمة.</li>
            <li>الحركات في قيود غير مرحّلة لا تدخل المطابقة، وكذلك القيود خارج الفترة المحددة.</li>
          </ul>
        </CardContent>
      </Card>
    </>
  );
}
