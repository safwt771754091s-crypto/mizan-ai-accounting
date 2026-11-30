import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("صفحة العملات تعرض المنهجية وحالة عدم وجود انكشاف", async ({ page }) => {
  await login(page);
  await page.goto("/fx");

  await expect(page.getByRole("heading", { name: "العملات وفروق الصرف" })).toBeVisible();
  await expect(page.getByText("منهجية الحساب")).toBeVisible();
  await expect(page.getByRole("heading", { name: "فروق العملة المحققة" })).toBeVisible();
  await expect(page.getByText(/لا توجد/).first()).toBeVisible();
});

test("رابط صفحة العملات موجود في القائمة الجانبية", async ({ page }) => {
  await login(page);
  await page.goto("/dashboard");

  await page.getByRole("link", { name: "العملات وفروق الصرف" }).first().click();
  await expect(page).toHaveURL(/\/fx/);
  await expect(page.getByRole("heading", { name: "العملات وفروق الصرف" })).toBeVisible();
});

test("حفظ سعر إقفال يظهر في الأسعار المحفوظة", async ({ page }) => {
  await login(page);
  await page.goto("/fx");

  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "حفظ السعر" }) });
  await form.locator('input[name="currency"]').fill("AED");
  await form.locator('input[name="asOf"]').fill("2025-12-31");
  await form.locator('input[name="rate"]').fill("3.6725");
  await form.getByRole("button", { name: "حفظ السعر" }).click();

  await expect(page).toHaveURL(/fxSaved=AED/);
  await expect(page.getByText("تم حفظ سعر الإقفال")).toBeVisible();
  await expect(page.getByText("AED").first()).toBeVisible();
  await expect(page.getByText("3.6725")).toBeVisible();
});
