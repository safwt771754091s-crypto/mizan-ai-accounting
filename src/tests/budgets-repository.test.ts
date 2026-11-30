import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

process.env.RAKAZ_DATA_DIR = mkdtempSync(path.join(tmpdir(), "rakaz-budgets-"));
process.env.RAKAZ_DATA_MODE = "demo";

let repo: import("@/lib/data/repository").Repository;

beforeAll(async () => {
  const { getRepository } = await import("@/lib/data/repository");
  repo = getRepository();
});

describe("موازنة الحسابات المحفوظة", () => {
  it("يحفظ بند موازنة لحساب إيراد ويعيده", async () => {
    const result = await repo.saveBudget("co-nakheel", "user-demo", {
      fiscalYear: 2025,
      accountCode: "4010",
      amount: 500000,
      note: "خطة المبيعات",
    });
    expect(result.ok).toBe(true);
    expect(result.budget).toMatchObject({ fiscalYear: 2025, accountCode: "4010", amount: 500000 });

    const budgets = await repo.listBudgets("co-nakheel");
    expect(budgets).toHaveLength(1);
    expect(budgets[0].note).toBe("خطة المبيعات");
  });

  it("يحدّث البند نفسه بدل إنشاء بند مكرر", async () => {
    await repo.saveBudget("co-nakheel", "user-demo", { fiscalYear: 2025, accountCode: "4010", amount: 450000 });
    const budgets = await repo.listBudgets("co-nakheel");
    const matches = budgets.filter((item) => item.fiscalYear === 2025 && item.accountCode === "4010");
    expect(matches).toHaveLength(1);
    expect(matches[0].amount).toBe(450000);
  });

  it("يسمح بموازنة السنة التالية لحساب الإيراد نفسه", async () => {
    const result = await repo.saveBudget("co-nakheel", "user-demo", {
      fiscalYear: 2026,
      accountCode: "4010",
      amount: 600000,
    });
    expect(result.ok).toBe(true);
    const budgets = await repo.listBudgets("co-nakheel");
    expect(budgets.filter((item) => item.accountCode === "4010")).toHaveLength(2);
  });

  it("يرفض حساباً غير موجود في دليل الحسابات", async () => {
    const result = await repo.saveBudget("co-nakheel", "user-demo", {
      fiscalYear: 2025,
      accountCode: "9999",
      amount: 1000,
    });
    expect(result.ok).toBe(false);
  });

  it("يرفض الموازنة على حساب غير إيراد أو مصروف", async () => {
    const result = await repo.saveBudget("co-nakheel", "user-demo", {
      fiscalYear: 2025,
      accountCode: "1010",
      amount: 1000,
    });
    expect(result.ok).toBe(false);
  });

  it("يرفض المبالغ السالبة", async () => {
    const result = await repo.saveBudget("co-nakheel", "user-demo", {
      fiscalYear: 2025,
      accountCode: "6010",
      amount: -5,
    });
    expect(result.ok).toBe(false);
  });

  it("يمنع المشاهد من تعديل الموازنة", async () => {
    const result = await repo.saveBudget("co-nakheel", "user-viewer", {
      fiscalYear: 2025,
      accountCode: "6010",
      amount: 1000,
    });
    expect(result.ok).toBe(false);
  });

  it("يحذف بند الموازنة", async () => {
    const budgets = await repo.listBudgets("co-nakheel");
    const target = budgets.find((item) => item.fiscalYear === 2026);
    expect(target).toBeDefined();
    const result = await repo.deleteBudget("co-nakheel", "user-demo", target!.id);
    expect(result.ok).toBe(true);
    const after = await repo.listBudgets("co-nakheel");
    expect(after.find((item) => item.id === target!.id)).toBeUndefined();
  });

  it("يرفض حذف بند غير موجود", async () => {
    const result = await repo.deleteBudget("co-nakheel", "user-demo", "budget-missing");
    expect(result.ok).toBe(false);
  });
});
