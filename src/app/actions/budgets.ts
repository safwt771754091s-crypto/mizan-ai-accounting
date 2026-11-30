"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { assertCompanyPermission } from "@/lib/auth/permissions";
import { getRepository } from "@/lib/data/repository";

const saveSchema = z.object({
  companyId: z.string().min(1),
  fiscalYear: z.coerce
    .number({ message: "السنة المالية يجب أن تكون رقماً." })
    .int("السنة المالية يجب أن تكون عدداً صحيحاً.")
    .min(1900, "السنة المالية غير صالحة.")
    .max(2200, "السنة المالية غير صالحة."),
  accountCode: z.string().trim().min(1, "اختر حساباً للموازنة."),
  amount: z.coerce
    .number({ message: "مبلغ الموازنة يجب أن يكون رقماً." })
    .min(0, "مبلغ الموازنة لا يكون سالباً.")
    .max(1_000_000_000_000, "مبلغ الموازنة خارج النطاق المعقول."),
  note: z.string().trim().max(300, "الملاحظة طويلة جداً.").optional(),
});

function back(companyId: string, fiscalYear: string, params: Record<string, string>): string {
  const query = new URLSearchParams({ company: companyId, year: fiscalYear, ...params });
  return `/budgets?${query.toString()}`;
}

export async function saveBudgetAction(formData: FormData): Promise<void> {
  const user = await requireUser("/budgets");
  const companyId = String(formData.get("companyId") ?? "");
  const fiscalYearRaw = String(formData.get("fiscalYear") ?? "");
  const parsed = saveSchema.safeParse({
    companyId,
    fiscalYear: fiscalYearRaw,
    accountCode: String(formData.get("accountCode") ?? ""),
    amount: String(formData.get("amount") ?? ""),
    note: String(formData.get("note") ?? ""),
  });

  if (!parsed.success) {
    redirect(back(companyId, fiscalYearRaw, { budgetError: parsed.error.issues[0]?.message ?? "بيانات غير صالحة." }));
  }

  const gate = await assertCompanyPermission(user, parsed.data.companyId, "journal.create");
  if (!gate.ok) redirect(back(companyId, fiscalYearRaw, { budgetError: gate.error }));

  const repo = getRepository();
  const result = await repo.saveBudget(parsed.data.companyId, user.id, {
    fiscalYear: parsed.data.fiscalYear,
    accountCode: parsed.data.accountCode,
    amount: parsed.data.amount,
    note: parsed.data.note || null,
  });
  if (!result.ok) redirect(back(companyId, fiscalYearRaw, { budgetError: result.error ?? "تعذر حفظ الموازنة." }));

  await repo.log(parsed.data.companyId, user.id, "budget_saved", "budget", result.budget?.id, {
    fiscalYear: parsed.data.fiscalYear,
    accountCode: parsed.data.accountCode,
    amount: parsed.data.amount,
  });

  revalidatePath("/budgets");
  redirect(back(companyId, fiscalYearRaw, { budgetSaved: parsed.data.accountCode }));
}

export async function deleteBudgetAction(formData: FormData): Promise<void> {
  const user = await requireUser("/budgets");
  const companyId = String(formData.get("companyId") ?? "");
  const fiscalYearRaw = String(formData.get("fiscalYear") ?? "");
  const budgetId = String(formData.get("budgetId") ?? "");

  const gate = await assertCompanyPermission(user, companyId, "journal.create");
  if (!gate.ok) redirect(back(companyId, fiscalYearRaw, { budgetError: gate.error }));

  const repo = getRepository();
  const result = await repo.deleteBudget(companyId, user.id, budgetId);
  if (!result.ok) redirect(back(companyId, fiscalYearRaw, { budgetError: result.error ?? "تعذر حذف سطر الموازنة." }));

  await repo.log(companyId, user.id, "budget_deleted", "budget", budgetId, {
    fiscalYear: Number(fiscalYearRaw) || 0,
  });

  revalidatePath("/budgets");
  redirect(back(companyId, fiscalYearRaw, { budgetDeleted: "1" }));
}
