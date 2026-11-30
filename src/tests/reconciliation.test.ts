import { describe, expect, it } from "vitest";
import {
  buildBookMovements,
  buildStatementMovements,
  normalizeText,
  reconcileBank,
  similarity,
} from "@/lib/accounting/reconciliation";
import type { Account, JournalEntry } from "@/lib/accounting/types";

const accounts: Account[] = [
  { id: "a1", code: "1020", name: "البنك الأهلي", type: "asset", subtype: "bank", isActive: true },
  { id: "a2", code: "1030", name: "العملاء", type: "asset", subtype: "receivable", isActive: true },
  { id: "a3", code: "4010", name: "المبيعات", type: "revenue", subtype: "sales", isActive: true },
  { id: "a4", code: "7010", name: "مصروفات مالية", type: "expense", subtype: "finance_expense", isActive: true },
  { id: "a5", code: "2010", name: "الموردون", type: "liability", subtype: "payable", isActive: true },
];

function entry(
  id: string,
  entryNumber: string,
  date: string,
  description: string,
  bank: number,
  otherCode: string,
  reference?: string,
): JournalEntry {
  return {
    id,
    entryNumber,
    date,
    description,
    source: "manual",
    status: "posted",
    currency: "SAR",
    reference,
    lines: [
      {
        id: `${id}-l0`,
        entryId: id,
        accountCode: "1020",
        debit: bank > 0 ? bank : 0,
        credit: bank < 0 ? -bank : 0,
        description,
      },
      {
        id: `${id}-l1`,
        entryId: id,
        accountCode: otherCode,
        debit: bank < 0 ? -bank : 0,
        credit: bank > 0 ? bank : 0,
        description,
      },
    ],
  };
}

const entries: JournalEntry[] = [
  entry("e1", "J-001", "2025-03-02", "إيداع عميل شركة النخيل", 5000, "1030", "DEP-1001"),
  entry("e2", "J-002", "2025-03-05", "سداد مورد الأسمنت", -1200, "2010", "CHQ-2002"),
  entry("e3", "J-003", "2025-03-09", "رسوم بنكية", -50, "7010"),
  entry("e4", "J-004", "2025-03-20", "إيداع نقدي", 3000, "4010"),
  entry("e5", "J-005", "2025-03-28", "تحويل إلى حساب آخر", -4000, "1030"),
];

function record(id: string, rowNumber: number, data: Record<string, string>) {
  return { id, rowNumber, data };
}

const statementRecords = [
  record("r1", 2, {
    date: "2025-03-02",
    description: "ايداع عميل شركه النخيل",
    reference: "DEP-1001",
    credit: "5000",
  }),
  record("r2", 3, {
    date: "2025-03-06",
    description: "سداد مورد الاسمنت",
    reference: "CHQ-2002",
    debit: "1200",
  }),
  record("r3", 4, { date: "2025-03-12", description: "عمولة بنكية", debit: "50" }),
  record("r4", 5, { date: "2025-03-21", description: "ايداع نقدي", credit: "3,000", balance: "9,000" }),
  record("r5", 6, { date: "2025-03-25", description: "تحويل من فرع", credit: "700", balance: "9,700" }),
];

const ledger = { accounts, entries };

describe("مطابقة كشف البنك", () => {
  it("يطابق الحركات المتطابقة بالتاريخ والمرجع بثقة عالية", () => {
    const result = reconcileBank({ ledger, records: statementRecords, range: { from: "2025-03-01", to: "2025-03-31" } });
    const deposit = result.matches.find((match) => match.statement.recordId === "r1");
    expect(deposit).toBeDefined();
    expect(deposit?.confidence).toBe("strong");
    expect(deposit?.kind).toBe("exact");
    expect(deposit?.reasons).toContain("المرجع مطابق");
    expect(deposit?.book.entryNumber).toBe("J-001");
  });

  it("يقبل فرق تاريخ صغير عند تطابق المرجع والمبلغ", () => {
    const result = reconcileBank({ ledger, records: statementRecords, range: { from: "2025-03-01", to: "2025-03-31" } });
    const cheque = result.matches.find((match) => match.statement.recordId === "r2");
    expect(cheque).toBeDefined();
    expect(cheque?.dateGap).toBe(1);
    expect(["strong", "medium"]).toContain(cheque?.confidence);
  });

  it("يترك الحركات غير المتطابقة على الجانبين", () => {
    const result = reconcileBank({ ledger, records: statementRecords, range: { from: "2025-03-01", to: "2025-03-31" } });
    expect(result.unmatchedStatement.map((item) => item.recordId)).toEqual(["r5"]);
    expect(result.unmatchedBook.map((item) => item.entryNumber)).toEqual(["J-005"]);
    const fee = result.matches.find((match) => match.statement.recordId === "r3");
    expect(fee?.confidence).toBe("weak");
  });

  it("يحسب مجاميع الكشف والدفاتر والفرق", () => {
    const result = reconcileBank({ ledger, records: statementRecords, range: { from: "2025-03-01", to: "2025-03-31" } });
    expect(result.statement.totalIn.toNumber()).toBe(8700);
    expect(result.statement.totalOut.toNumber()).toBe(1250);
    expect(result.statement.net.toNumber()).toBe(7450);
    expect(result.book.net.toNumber()).toBe(2750);
    expect(result.statement.closingBalance?.toNumber()).toBe(9700);
    expect(result.balanceDifference?.toNumber()).toBe(6950);
  });

  it("يستبعد الحركات خارج الفترة", () => {
    const result = reconcileBank({ ledger, records: statementRecords, range: { from: "2025-03-01", to: "2025-03-10" } });
    expect(result.statement.movements.map((item) => item.recordId)).toEqual(["r1", "r2"]);
  });

  it("لا يعتبر التسوية متاحة بلا كشف أو بلا دفاتر", () => {
    const empty = reconcileBank({ ledger, records: [], range: { from: "2025-03-01", to: "2025-03-31" } });
    expect(empty.available).toBe(false);
    expect(empty.statement.movements).toHaveLength(0);
  });

  it("يكشف تكرار الحركات في الكشف", () => {
    const duplicates = [
      record("d1", 2, { date: "2025-03-15", description: "ايداع نقدي", credit: "100" }),
      record("d2", 3, { date: "2025-03-15", description: "ايداع نقدي", credit: "100" }),
    ];
    const result = reconcileBank({ ledger, records: duplicates, range: { from: "2025-03-01", to: "2025-03-31" } });
    expect(result.statementDuplicates).toHaveLength(1);
    expect(result.statementDuplicates[0].recordIds.sort()).toEqual(["d1", "d2"]);
  });

  it("يعلّم اختلاف المبلغ مع تطابق المرجع بدل اعتباره مطابقة تامة", () => {
    const records = [record("m1", 2, { date: "2025-03-02", description: "عميل", reference: "DEP-1001", credit: "4990" })];
    const result = reconcileBank({ ledger, records, range: { from: "2025-03-01", to: "2025-03-31" } });
    const match = result.matches.find((item) => item.statement.recordId === "m1");
    expect(match?.kind).toBe("amount_mismatch");
    expect(match?.amountDifference.toNumber()).toBe(-10);
  });

  it("لا يعدّل القيود الأصلية", () => {
    const snapshot = JSON.stringify(entries);
    reconcileBank({ ledger, records: statementRecords, range: { from: "2025-03-01", to: "2025-03-31" } });
    expect(JSON.stringify(entries)).toBe(snapshot);
  });

  it("يقرأ الأرقام العربية والفواصل في مبالغ الكشف", () => {
    const movements = buildStatementMovements([
      record("ar1", 2, { date: "2025-03-01", description: "ايداع", credit: "١٬٢٥٠٫٥٠" }),
    ]);
    expect(movements[0].amount.toNumber()).toBe(1250.5);
  });

  it("يبني حركات الدفاتر من الحسابات البنكية فقط", () => {
    const movements = buildBookMovements(ledger, { from: "2025-03-01", to: "2025-03-31" });
    expect(movements).toHaveLength(5);
    expect(movements.every((item) => item.accountCode === "1020")).toBe(true);
  });

  it("يوحّد النص العربي قبل المقارنة", () => {
    expect(normalizeText("إيداع  عميل، شركة")).toBe("ايداع عميل شركه");
    expect(similarity("ايداع عميل شركة النخيل", "ايداع عميل شركه النخيل")).toBeGreaterThan(0.9);
  });
});
