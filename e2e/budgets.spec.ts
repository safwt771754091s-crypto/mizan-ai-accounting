import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("صفحة الموازنة تعرض المنهجية والحالة الفارغة", async ({ page }) => {
  await login(page);
  await page.goto("/budgets");
  await expect(page.getByRole("heading", { name: "الموازنة مقابل الفعلي" }).first()).toBeVisible();
  await expect(page.getByText("كيف تُقرأ المقارنة")).toBeVisible();
  await expect(page.getByRole("link", { name: "الموازنة مقابل الفعلي" }).first()).toBeVisible();
});

test("إضافة بند موازنة تظهر في الجدول مع الفعلي", async ({ page }) => {
  await login(page);
  await page.goto("/budgets?year=2025");

  const accountSelect = page.locator('select[name="accountCode"]');
  await expect(accountSelect).toBeVisible();
  await accountSelect.selectOption("4010");
  await page.locator('input[name="amount"]').fill("900000");
  await page.getByRole("button", { name: "حفظ البند" }).click();

  await expect(page.getByText(/حُفظت موازنة الحساب 4010/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("إيرادات المبيعات").first()).toBeVisible();
  await expect(page.getByText("900000.00").first()).toBeVisible();
  await expect(page.getByText(/داخل الموازنة|أقل من الموازنة|تجاوز الموازنة/).first()).toBeVisible();

  await page.goto("/reports");
  await expect(page.getByText("9. الموازنة مقابل الفعلي")).toBeVisible();
  await expect(page.getByText(/المنفذ/).first()).toBeVisible();
});

test("المساعد يجيب عن الموازنة من البنود المحفوظة", async ({ page }) => {
  await login(page);
  await page.goto("/budgets?year=2025");
  await page.locator('select[name="accountCode"]').selectOption("6010");
  await page.locator('input[name="amount"]').fill("1000");
  await page.getByRole("button", { name: "حفظ البند" }).click();
  await expect(page.getByText(/حُفظت موازنة الحساب 6010/)).toBeVisible({ timeout: 30_000 });

  await page.goto("/assistant");
  const box = page.getByRole("textbox").first();
  await box.fill("ما المنفذ من الموازنة؟");
  await page.getByRole("button", { name: /إرسال|اسأل/ }).first().click();
  await expect(page.getByText(/الموازنة مقابل الفعلي للسنة المالية/)).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText(/الرواتب والأجور/).first()).toBeVisible();
});
