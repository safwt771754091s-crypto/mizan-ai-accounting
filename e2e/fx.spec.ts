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
