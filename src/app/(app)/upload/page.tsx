import type { Metadata } from "next";
import { Download, ShieldCheck, Upload } from "lucide-react";
import { loadCompanyContext } from "@/lib/data/context";
import { ImportWizard } from "@/components/app/import-wizard";
import { AccessDenied, NoCompanyState } from "@/components/app/blocks";
import { PageHeader } from "@/components/ui/misc";

export const metadata: Metadata = { title: "رفع الملفات" };

const SAMPLE_FILES = [
  { href: "/samples/sample-trial-balance.xlsx", label: "ميزان مراجعة XLSX", hint: "ورقتان، متوازن" },
  { href: "/samples/sample-journal.csv", label: "قيود يومية CSV", hint: "6 أسطر متوازنة" },
  { href: "/samples/sample-trial-balance.pdf", label: "ميزان مراجعة PDF", hint: "نصّي لا ممسوح" },
];

export default async function UploadPage({
  searchParams,
}: {
  searchParams: Promise<{ company?: string }>;
}) {
  const params = await searchParams;
  const ctx = await loadCompanyContext(params.company);

  if (!ctx.company) {
    return (
      <>
        <PageHeader title="رفع الملفات" description="استيراد الملفات المحاسبية." />
        <NoCompanyState />
      </>
    );
  }

  if (!ctx.allows("imports.create")) {
    return (
      <>
        <PageHeader eyebrow={ctx.company.name} title="رفع الملفات" />
        <AccessDenied description="رفع الملفات واستيرادها يتطلب صلاحية «استيراد ملفات»." />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow={ctx.company.name}
        title="رفع واستيراد الملفات المحاسبية"
        description="ارفع ميزان المراجعة أو دفتر الأستاذ أو القيود أو المبيعات. يتم اكتشاف الأعمدة تلقائياً، ويمكنك مراجعة البيانات قبل الحفظ."
      />

      <ImportWizard companyId={ctx.company.id} currency={ctx.currency} />

      <div className="mt-6 rounded-2xl border border-teal-100 bg-teal-50/60 p-4">
        <div className="flex items-center gap-2">
          <Download className="h-4 w-4 text-teal-700" />
          <p className="text-xs font-bold text-ink">ملفات تجريبية جاهزة للاختبار</p>
        </div>
        <p className="mt-1 text-[11px] leading-6 text-muted">
          نزّل أحد الملفات ثم ارفعه هنا لتجربة الاستيراد كاملاً: معاينة، اكتشاف أعمدة، ربط، ثم حفظ. البيانات تجريبية
          ومتوازنة، وليست لعميل حقيقي.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {SAMPLE_FILES.map((file) => (
            <a
              key={file.href}
              href={file.href}
              download
              className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-teal-800 transition hover:border-teal-400"
            >
              <Download className="h-3.5 w-3.5" />
              {file.label}
              <span className="font-normal text-muted">{file.hint}</span>
            </a>
          ))}
        </div>
      </div>

      <div className="mt-6 grid gap-3 md:grid-cols-3">
        <div className="rounded-2xl border border-line bg-white p-4">
          <Upload className="mb-2 h-4 w-4 text-teal-700" />
          <p className="text-xs font-bold text-ink">الصيغ المدعومة</p>
          <p className="mt-1 text-[11px] leading-6 text-muted">
            XLSX وXLS (النصي) وCSV وPDF. صيغة XLS الثنائية القديمة تحتاج تحويلاً إلى XLSX. ملفات PDF الممسوحة تحتاج OCR ومراجعة يدوية.
          </p>
        </div>
        <div className="rounded-2xl border border-line bg-white p-4">
          <ShieldCheck className="mb-2 h-4 w-4 text-teal-700" />
          <p className="text-xs font-bold text-ink">حماية الملفات</p>
          <p className="mt-1 text-[11px] leading-6 text-muted">
            تحقق من الامتداد والتوقيع الفعلي والحجم، ومنع الملفات التنفيذية، وحساب بصمة SHA-256 لمنع الاستيراد المكرر.
          </p>
        </div>
        <div className="rounded-2xl border border-line bg-white p-4">
          <ShieldCheck className="mb-2 h-4 w-4 text-teal-700" />
          <p className="text-xs font-bold text-ink">تتبع المصدر</p>
          <p className="mt-1 text-[11px] leading-6 text-muted">
            كل سجل مستورد مرتبط بالملف والورقة والصف وعملية الاستيراد، ويمكن مراجعته لاحقاً من صفحة بيانات المحاسبة المستوردة.
          </p>
        </div>
      </div>
    </>
  );
}
