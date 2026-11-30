import Decimal from "decimal.js";
import { filterEntries } from "./engine";
import { dec, round2, toMoney } from "./money";
import type { Ledger } from "./types";

/** حركة في كشف البنك بعد قراءتها من الاستيراد. */
export interface StatementMovement {
  recordId: string;
  rowNumber: number;
  date: string;
  description: string;
  reference: string;
  /** موجب = إيداع، سالب = سحب. */
  amount: Decimal;
  /** رصيد الكشف بعد الحركة إن وُجد في الملف. */
  balance: Decimal | null;
}

/** حركة على حساب بنكي في الدفاتر من قيد مرحّل. */
export interface BookMovement {
  entryId: string;
  entryNumber: string;
  date: string;
  description: string;
  reference: string;
  accountCode: string;
  /** موجب = مدين (إيداع)، سالب = دائن (سحب). */
  amount: Decimal;
}

export type MatchConfidence = "strong" | "medium" | "weak";
export type MatchKind = "exact" | "amount_mismatch";

export interface ReconciliationMatch {
  statement: StatementMovement;
  book: BookMovement;
  confidence: MatchConfidence;
  kind: MatchKind;
  score: number;
  dateGap: number;
  /** فرق المبلغ (كشف − دفاتر) عند اختلافهما. */
  amountDifference: Decimal;
  reasons: string[];
}

export interface StatementDuplicate {
  date: string;
  amount: Decimal;
  description: string;
  recordIds: string[];
}

export interface ReconciliationResult {
  available: boolean;
  statement: {
    movements: StatementMovement[];
    totalIn: Decimal;
    totalOut: Decimal;
    net: Decimal;
    closingBalance: Decimal | null;
    lastDate: string | null;
  };
  book: {
    movements: BookMovement[];
    totalIn: Decimal;
    totalOut: Decimal;
    net: Decimal;
    accountCodes: string[];
  };
  matches: ReconciliationMatch[];
  unmatchedStatement: StatementMovement[];
  unmatchedBook: BookMovement[];
  statementDuplicates: StatementDuplicate[];
  /** فرق الرصيد بين الكشف والدفاتر عند توفر رصيد ختامي في الكشف. */
  balanceDifference: Decimal | null;
  notes: string[];
}

interface StatementRecord {
  id: string;
  rowNumber: number;
  data: Record<string, string>;
}

const AMOUNT_TOLERANCE = new Decimal("0.01");

/** يوحّد النص العربي/اللاتيني لمقارنة الأوصاف بلا حساسية للشكل. */
export function normalizeText(value: string): string {
  return value
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .toLowerCase();
}

function tokens(value: string): Set<string> {
  return new Set(normalizeText(value).split(" ").filter((token) => token.length > 1));
}

/** تشابه جاكارد بين كلمتين، مع مكافأة الاحتواء الجزئي. */
export function similarity(a: string, b: string): number {
  const left = tokens(a);
  const right = tokens(b);
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;
  const jaccard = shared / (left.size + right.size - shared);
  const containment = shared / Math.min(left.size, right.size);
  return Math.max(jaccard, containment * 0.8);
}

function dayGap(a: string, b: string): number {
  const first = Date.parse(`${a.slice(0, 10)}T00:00:00Z`);
  const second = Date.parse(`${b.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(first) || Number.isNaN(second)) return Number.POSITIVE_INFINITY;
  return Math.abs(first - second) / 86_400_000;
}

/** يقرأ حركات كشف البنك من سجلات الاستيراد. */
export function buildStatementMovements(records: StatementRecord[]): StatementMovement[] {
  const movements: StatementMovement[] = [];
  for (const record of records) {
    const date = (record.data.date ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const debit = toMoney(record.data.debit ?? "");
    const credit = toMoney(record.data.credit ?? "");
    const amount = round2(credit.minus(debit));
    const balanceRaw = (record.data.balance ?? "").trim();
    const balance = balanceRaw ? toMoney(balanceRaw) : null;
    if (amount.isZero() && !balance) continue;
    movements.push({
      recordId: record.id,
      rowNumber: record.rowNumber,
      date,
      description: record.data.description ?? "",
      reference: record.data.reference ?? "",
      amount,
      balance,
    });
  }
  return movements.sort((a, b) => a.date.localeCompare(b.date) || a.rowNumber - b.rowNumber);
}

/** حركات الحسابات البنكية من القيود المرحّلة. */
export function buildBookMovements(
  ledger: Pick<Ledger, "accounts" | "entries">,
  range: { from: string; to: string },
  accountCodes?: string[],
): BookMovement[] {
  const bankCodes = new Set(
    accountCodes ?? ledger.accounts.filter((account) => account.subtype === "bank").map((account) => account.code),
  );
  const movements: BookMovement[] = [];
  for (const entry of filterEntries(ledger.entries, { from: range.from, to: range.to })) {
    for (const line of entry.lines) {
      if (!bankCodes.has(line.accountCode)) continue;
      const amount = round2(dec(line.debit).minus(dec(line.credit)));
      if (amount.isZero()) continue;
      movements.push({
        entryId: entry.id,
        entryNumber: entry.entryNumber,
        date: entry.date.slice(0, 10),
        description: entry.description,
        reference: entry.reference ?? "",
        accountCode: line.accountCode,
        amount,
      });
    }
  }
  return movements.sort((a, b) => a.date.localeCompare(b.date) || a.entryNumber.localeCompare(b.entryNumber));
}

function confidenceOf(score: number): MatchConfidence {
  if (score >= 85) return "strong";
  if (score >= 65) return "medium";
  return "weak";
}

interface Candidate {
  statement: StatementMovement;
  book: BookMovement;
  score: number;
  kind: MatchKind;
  dateGap: number;
  amountDifference: Decimal;
  reasons: string[];
}

function scorePair(statement: StatementMovement, book: BookMovement): Candidate | null {
  if (statement.amount.isZero() || book.amount.isZero()) return null;
  if (statement.amount.isNegative() !== book.amount.isNegative()) return null;

  const gap = dayGap(statement.date, book.date);
  const difference = round2(statement.amount.minus(book.amount));
  const exactAmount = difference.abs().lte(AMOUNT_TOLERANCE);
  const sameReference =
    statement.reference.trim().length > 1 &&
    normalizeText(statement.reference) === normalizeText(book.reference);
  const textScore = similarity(statement.description, book.description);

  if (!exactAmount) {
    // اختلاف المبلغ لا يُقبل إلا بمرجع مطابق وتاريخ قريب؛ الفروق البنكية تُعرض للمراجعة لا تُطابق تلقائياً.
    if (!sameReference || gap > 3) return null;
    if (difference.abs().div(book.amount.abs()).gt(0.02)) return null;
  } else if (gap > 10 && !sameReference && textScore < 0.5) {
    return null;
  }

  let score = exactAmount ? 10 : 0;
  const reasons: string[] = [];
  if (exactAmount) reasons.push("المبلغ مطابق");
  else reasons.push(`فرق مبلغ ${difference.abs().toFixed(2)}`);

  if (gap === 0) {
    score += 40;
    reasons.push("التاريخ مطابق");
  } else if (gap <= 3) {
    score += 25;
    reasons.push(`فرق تاريخ ${gap} يوم`);
  } else if (gap <= 7) {
    score += 12;
    reasons.push(`فرق تاريخ ${gap} يوم`);
  } else {
    reasons.push(`فرق تاريخ ${gap} يوم`);
  }

  if (sameReference) {
    score += 35;
    reasons.push("المرجع مطابق");
  }
  if (textScore >= 0.6) {
    score += 20;
    reasons.push("وصف متقارب");
  } else if (textScore >= 0.35) {
    score += 10;
    reasons.push("تشابه جزئي في الوصف");
  }

  return {
    statement,
    book,
    score,
    kind: exactAmount ? "exact" : "amount_mismatch",
    dateGap: gap,
    amountDifference: difference,
    reasons,
  };
}

/**
 * مطابقة كشف البنك مع الدفاتر. لا تعدّل أي قيد ولا تنشئ تسوية؛ تُخرج اقتراحات
 * مرتبة بدرجة الثقة ليراجعها المحاسب. المطابقة واحد-لواحد وقرارية.
 */
export function reconcileBank({
  ledger,
  records,
  range,
  accountCodes,
  minimumScore = 45,
}: {
  ledger: Pick<Ledger, "accounts" | "entries">;
  records: StatementRecord[];
  range: { from: string; to: string };
  accountCodes?: string[];
  minimumScore?: number;
}): ReconciliationResult {
  const statementMovements = buildStatementMovements(records).filter(
    (movement) => movement.date >= range.from && movement.date <= range.to,
  );
  const bookMovements = buildBookMovements(ledger, range, accountCodes);

  const candidates: Candidate[] = [];
  for (const statement of statementMovements) {
    for (const book of bookMovements) {
      const candidate = scorePair(statement, book);
      if (candidate && candidate.score >= minimumScore) candidates.push(candidate);
    }
  }
  candidates.sort(
    (a, b) =>
      b.score - a.score ||
      a.dateGap - b.dateGap ||
      a.statement.rowNumber - b.statement.rowNumber ||
      a.book.entryNumber.localeCompare(b.book.entryNumber),
  );

  const usedStatement = new Set<string>();
  const usedBook = new Set<string>();
  const matches: ReconciliationMatch[] = [];
  for (const candidate of candidates) {
    if (usedStatement.has(candidate.statement.recordId)) continue;
    const bookKey = `${candidate.book.entryId}:${candidate.book.accountCode}`;
    if (usedBook.has(bookKey)) continue;
    usedStatement.add(candidate.statement.recordId);
    usedBook.add(bookKey);
    matches.push({
      statement: candidate.statement,
      book: candidate.book,
      confidence: confidenceOf(candidate.score),
      kind: candidate.kind,
      score: candidate.score,
      dateGap: candidate.dateGap,
      amountDifference: candidate.amountDifference,
      reasons: candidate.reasons,
    });
  }

  const unmatchedStatement = statementMovements.filter((movement) => !usedStatement.has(movement.recordId));
  const unmatchedBook = bookMovements.filter((movement) => !usedBook.has(`${movement.entryId}:${movement.accountCode}`));

  const duplicateMap = new Map<string, StatementMovement[]>();
  for (const movement of statementMovements) {
    const key = `${movement.date}|${movement.amount.toFixed(2)}|${normalizeText(movement.description)}`;
    duplicateMap.set(key, [...(duplicateMap.get(key) ?? []), movement]);
  }
  const statementDuplicates: StatementDuplicate[] = [...duplicateMap.values()]
    .filter((group) => group.length > 1)
    .map((group) => ({
      date: group[0].date,
      amount: group[0].amount,
      description: group[0].description,
      recordIds: group.map((item) => item.recordId),
    }));

  const withBalance = statementMovements.filter((movement) => movement.balance !== null);
  const closingBalance = withBalance.length ? withBalance[withBalance.length - 1].balance : null;

  const totalIn = statementMovements.reduce((acc, item) => acc.plus(item.amount.isPositive() ? item.amount : 0), dec(0));
  const totalOut = statementMovements.reduce((acc, item) => acc.plus(item.amount.isNegative() ? item.amount.abs() : 0), dec(0));
  const bookIn = bookMovements.reduce((acc, item) => acc.plus(item.amount.isPositive() ? item.amount : 0), dec(0));
  const bookOut = bookMovements.reduce((acc, item) => acc.plus(item.amount.isNegative() ? item.amount.abs() : 0), dec(0));
  const bookNet = bookMovements.reduce((acc, item) => acc.plus(item.amount), dec(0));
  const statementNet = statementMovements.reduce((acc, item) => acc.plus(item.amount), dec(0));

  const notes: string[] = [
    "المطابقة مقارنة بين حركات كشف البنك المستورد وحركات الحسابات البنكية في القيود المرحّلة فقط.",
    "المطابقة واحد-لواحد: كل حركة تُستخدم مرة واحدة، والأعلى درجة تُعتمد أولاً.",
    "لا يُنشئ النظام قيود تسوية ولا يعدّل الكشف أو الدفاتر؛ كل النتائج اقتراحات للمراجعة.",
  ];
  if (closingBalance === null) {
    notes.push("الكشف لا يحتوي عمود رصيد، لذلك لا تُحسب مطابقة الرصيد الختامي.");
  }

  return {
    available: statementMovements.length > 0 && bookMovements.length > 0,
    statement: {
      movements: statementMovements,
      totalIn: round2(totalIn),
      totalOut: round2(totalOut),
      net: round2(statementNet),
      closingBalance: closingBalance ? round2(closingBalance) : null,
      lastDate: statementMovements.length ? statementMovements[statementMovements.length - 1].date : null,
    },
    book: {
      movements: bookMovements,
      totalIn: round2(bookIn),
      totalOut: round2(bookOut),
      net: round2(bookNet),
      accountCodes: [...new Set(bookMovements.map((item) => item.accountCode))].sort(),
    },
    matches,
    unmatchedStatement,
    unmatchedBook,
    statementDuplicates,
    balanceDifference: closingBalance ? round2(closingBalance.minus(bookNet)) : null,
    notes,
  };
}
