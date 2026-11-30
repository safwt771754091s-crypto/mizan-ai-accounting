"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { assertCompanyPermission } from "@/lib/auth/permissions";
import { getRepository } from "@/lib/data/repository";

const schema = z.object({
  companyId: z.string().min(1),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "رمز العملة يجب أن يكون ثلاثة أحرف لاتينية."),
  asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "تاريخ غير صالح."),
  rate: z.coerce
    .number({ message: "سعر الصرف يجب أن يكون رقماً." })
    .positive("سعر الصرف يجب أن يكون أكبر من صفر.")
    .max(1_000_000, "سعر الصرف خارج النطاق المعقول."),
});

function back(companyId: string, to: string, params: Record<string, string>): string {
  const query = new URLSearchParams({ company: companyId, to, ...params });
  return `/fx?${query.toString()}`;
}

export async function saveFxRateAction(formData: FormData): Promise<void> {
  const user = await requireUser("/fx");
  const companyId = String(formData.get("companyId") ?? "");
  const to = String(formData.get("to") ?? "");
  const parsed = schema.safeParse({
    companyId,
    currency: String(formData.get("currency") ?? ""),
    asOf: String(formData.get("asOf") ?? ""),
    rate: String(formData.get("rate") ?? ""),
  });

  if (!parsed.success) {
    redirect(back(companyId, to, { fxError: parsed.error.issues[0]?.message ?? "بيانات غير صالحة." }));
  }

  const gate = await assertCompanyPermission(user, parsed.data.companyId, "journal.create");
  if (!gate.ok) redirect(back(companyId, to, { fxError: gate.error }));

  const repo = getRepository();
  const result = await repo.saveFxRate(parsed.data.companyId, user.id, {
    currency: parsed.data.currency,
    asOf: parsed.data.asOf,
    rate: parsed.data.rate,
  });
  if (!result.ok) redirect(back(companyId, to, { fxError: result.error ?? "تعذر حفظ السعر." }));

  await repo.log(
    parsed.data.companyId,
    user.id,
    "fx_rate_saved",
    "fx_rate",
    result.rate?.id,
    { currency: parsed.data.currency, asOf: parsed.data.asOf, rate: parsed.data.rate },
  );

  revalidatePath("/fx");
  revalidatePath("/reports");
  redirect(back(companyId, to, { fxSaved: parsed.data.currency }));
}
