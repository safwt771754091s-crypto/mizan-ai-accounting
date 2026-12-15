// يولّد ملفات محاسبية تجريبية للاختبار اليدوي: ميزان مراجعة XLSX وPDF، وقيود يومية CSV.
// التشغيل: node scripts/generate-sample-files.mjs
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";

const OUT_DIR = path.join(process.cwd(), "public", "samples");

const TRIAL_BALANCE = [
  ["1010", "النقدية بالصندوق", 250000, 0],
  ["1020", "البنك الأهلي - الحساب الجاري", 480000, 0],
  ["1030", "العملاء - المدينون", 320000, 0],
  ["1040", "المخزون - بضاعة جاهزة", 180000, 0],
  ["1210", "الأثاث والتجهيزات", 150000, 0],
  ["1220", "مجمع إهلاك الأثاث والتجهيزات", 0, 30000],
  ["2010", "الموردون - الدائنون", 0, 210000],
  ["2020", "مصروفات مستحقة", 0, 40000],
  ["3010", "رأس المال", 0, 810000],
  ["3020", "الأرباح المحتجزة", 0, 100000],
  ["4010", "إيرادات المبيعات", 0, 1200000],
  ["4020", "مردودات ومسموحات المبيعات", 20000, 0],
  ["5010", "تكلفة المبيعات", 700000, 0],
  ["6010", "الرواتب والأجور", 180000, 0],
  ["6020", "الإيجارات", 60000, 0],
  ["6030", "مصروفات عمومية وإدارية", 50000, 0],
];

const JOURNAL = [
  ["2025-01-05", "JV-0001", "بيع آجل للعميل شركة النخيل", "1030", "العملاء - المدينون", 120000, 0],
  ["2025-01-05", "JV-0001", "بيع آجل للعميل شركة النخيل", "4010", "إيرادات المبيعات", 0, 120000],
  ["2025-01-10", "JV-0002", "سداد إيجار المعرض السنوي", "6020", "الإيجارات", 60000, 0],
  ["2025-01-10", "JV-0002", "سداد إيجار المعرض السنوي", "1020", "البنك الأهلي - الحساب الجاري", 0, 60000],
  ["2025-01-25", "JV-0003", "رواتب موظفي يناير", "6010", "الرواتب والأجور", 15000, 0],
  ["2025-01-25", "JV-0003", "رواتب موظفي يناير", "1010", "النقدية بالصندوق", 0, 15000],
];

async function writeTrialBalanceXlsx() {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Mizan AI";
  const sheet = workbook.addWorksheet("ميزان المراجعة", { views: [{ rightToLeft: true }] });
  sheet.columns = [
    { header: "رمز الحساب", key: "code", width: 14 },
    { header: "اسم الحساب", key: "name", width: 38 },
    { header: "مدين", key: "debit", width: 16 },
    { header: "دائن", key: "credit", width: 16 },
  ];
  sheet.getRow(1).font = { bold: true };
  for (const [code, name, debit, credit] of TRIAL_BALANCE) {
    sheet.addRow({ code, name, debit, credit });
  }
  // لا صف إجمالي داخل ورقة البيانات: الاستيراد يرفض أي صف بلا رمز حساب.
  const debitTotal = TRIAL_BALANCE.reduce((sum, row) => sum + row[2], 0);
  const creditTotal = TRIAL_BALANCE.reduce((sum, row) => sum + row[3], 0);
  sheet.getColumn("debit").numFmt = "#,##0.00";
  sheet.getColumn("credit").numFmt = "#,##0.00";

  const summary = workbook.addWorksheet("ملاحظات", { views: [{ rightToLeft: true }] });
  summary.addRow(["شركة ميزان التجريبية"]);
  summary.addRow(["الفترة", "2025-01-01 إلى 2025-12-31"]);
  summary.addRow(["العملة", "SAR"]);
  summary.addRow(["إجمالي المدين", debitTotal]);
  summary.addRow(["إجمالي الدائن", creditTotal]);
  summary.addRow(["ملاحظة", "بيانات تجريبية للاختبار فقط، وليست بيانات عميل حقيقي."]);

  const buffer = await workbook.xlsx.writeBuffer();
  await writeFile(path.join(OUT_DIR, "sample-trial-balance.xlsx"), Buffer.from(buffer));
  return { debitTotal, creditTotal };
}

async function writeJournalCsv() {
  const header = "التاريخ,رقم القيد,البيان,رمز الحساب,اسم الحساب,مدين,دائن";
  const lines = JOURNAL.map((row) => row.join(","));
  const csv = `\uFEFF${[header, ...lines].join("\r\n")}\r\n`;
  await writeFile(path.join(OUT_DIR, "sample-journal.csv"), csv, "utf8");
}

async function writeTrialBalancePdf() {
  const { chromium } = await import("playwright");
  const rows = TRIAL_BALANCE.map(
    ([code, name, debit, credit]) =>
      `<tr><td>${code}</td><td class="name">${name}</td><td>${debit ? debit.toLocaleString("en-US") : "-"}</td><td>${
        credit ? credit.toLocaleString("en-US") : "-"
      }</td></tr>`,
  ).join("");
  const html = `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
    <style>
      @page { size: A4; margin: 18mm; }
      body { font-family: "DejaVu Sans", sans-serif; font-size: 11px; color: #111; }
      h1 { font-size: 15px; margin: 0 0 4px; }
      p.meta { font-size: 10px; color: #444; margin: 0 0 12px; }
      table { width: 100%; border-collapse: collapse; }
      th, td { border: 1px solid #999; padding: 4px 6px; text-align: right; }
      th { background: #eee; }
      td.name { width: 45%; }
    </style></head><body>
    <h1>شركة ميزان التجريبية</h1>
    <p class="meta">ميزان المراجعة — الفترة من 2025-01-01 إلى 2025-12-31 — العملة: SAR</p>
    <table>
      <thead><tr><th>رمز الحساب</th><th>اسم الحساب</th><th>مدين</th><th>دائن</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <p class="meta">بيانات تجريبية للاختبار فقط.</p>
    </body></html>`;

  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: "load" });
  const pdf = await page.pdf({ format: "A4", printBackground: true });
  await browser.close();
  await writeFile(path.join(OUT_DIR, "sample-trial-balance.pdf"), pdf);
}

await mkdir(OUT_DIR, { recursive: true });
const totals = await writeTrialBalanceXlsx();
await writeJournalCsv();
await writeTrialBalancePdf();
console.log(
  `تم توليد الملفات في public/samples — مدين ${totals.debitTotal} / دائن ${totals.creditTotal} (${
    totals.debitTotal === totals.creditTotal ? "متوازن" : "غير متوازن"
  })`,
);
