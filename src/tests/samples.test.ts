import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseWorkbook } from "@/lib/import/parse";
import { detectFileKind, validateFileSignature } from "@/lib/import/checksum";

const sample = (name: string) => path.join(process.cwd(), "public", "samples", name);

describe("الملفات التجريبية المرفقة", () => {
  it("يقرأ ميزان المراجعة XLSX بأوراقه وأرقامه العربية", async () => {
    const buffer = await readFile(sample("sample-trial-balance.xlsx"));
    expect(detectFileKind("sample-trial-balance.xlsx")).toBe("xlsx");
    expect(validateFileSignature(buffer, "xlsx").ok).toBe(true);

    const parsed = await parseWorkbook({ buffer, fileName: "sample-trial-balance.xlsx", kind: "xlsx" });
    expect(parsed.sheets.length).toBe(2);
    const sheet = parsed.sheets[0];
    expect(sheet.headers).toEqual(["رمز الحساب", "اسم الحساب", "مدين", "دائن"]);
    expect(sheet.rows.length).toBe(16);
    // لا صف إجمالي: كل صف له رمز حساب، وإلا رفض المستورد الصف.
    expect(sheet.rows.every((row) => String(row[0] ?? "").trim().length > 0)).toBe(true);
    const debit = sheet.rows.reduce((sum, row) => sum + Number(row[2] || 0), 0);
    const credit = sheet.rows.reduce((sum, row) => sum + Number(row[3] || 0), 0);
    expect(debit).toBe(credit);
    expect(debit).toBe(2390000);
  });

  it("يقرأ القيود اليومية CSV بترميز عربي", async () => {
    const buffer = await readFile(sample("sample-journal.csv"));
    expect(detectFileKind("sample-journal.csv")).toBe("csv");

    const parsed = await parseWorkbook({ buffer, fileName: "sample-journal.csv", kind: "csv" });
    const sheet = parsed.sheets[0];
    expect(sheet.headers).toEqual(["التاريخ", "رقم القيد", "البيان", "رمز الحساب", "اسم الحساب", "مدين", "دائن"]);
    expect(sheet.rows.length).toBe(6);
    const debit = sheet.rows.reduce((sum, row) => sum + Number(row[5] || 0), 0);
    const credit = sheet.rows.reduce((sum, row) => sum + Number(row[6] || 0), 0);
    expect(debit).toBe(credit);
  });

  it("يقرأ ميزان المراجعة PDF النصّي", async () => {
    const buffer = await readFile(sample("sample-trial-balance.pdf"));
    expect(detectFileKind("sample-trial-balance.pdf")).toBe("pdf");
    expect(validateFileSignature(buffer, "pdf").ok).toBe(true);

    const parsed = await parseWorkbook({ buffer, fileName: "sample-trial-balance.pdf", kind: "pdf" });
    expect(parsed.kind).toBe("pdf");
    const flat = parsed.sheets.flatMap((sheet) => sheet.rows.map((row) => row.join(" "))).join("\n");
    expect(parsed.sheets.length).toBeGreaterThan(0);
    // الأرقام والرموز تُستخرج بدقة كاملة من PDF
    expect(flat).toContain("1,200,000");
    expect(flat).toContain("1010");
    // أسماء الحسابات تعود عربية منطقية (لا أشكال عرض)، وقد تختلف حروفاً قليلة
    // لأن PDF يحفظ ترتيب الرسوم لا ترتيب المحارف.
    expect(flat).not.toMatch(/[\ufb50-\ufdff\ufe70-\ufeff]/);
    expect(flat).toContain("النقدية");
    expect(flat).toContain("مصروفات مستحقة");
    expect(flat).toContain("تكلفة المبيعات");
  });
});
