import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("مقارنة الفترات تعرض الأعمدة والفرق والتغير", async ({ page }) => {
  await test.step("فتح الصفحة", async () => {
    await login(page);
    await page.goto("/comparison");
  });

  await expect(page.getByRole("heading", { name: "مقارنة الفترات والأعوام" })).toBeVisible();
  await expect(page.getByText("المؤشرات الرئيسية")).toBeVisible();
  await expect(page.getByText("قائمة الدخل — مقارنة تفصيلية")).toBeVisible();
  await expect(page.getByText("قائمة المركز المالي — مقارنة تفصيلية")).toBeVisible();
  await expect(page.getByText("الفرق").first()).toBeVisible();

  await test.step("اختيار شهرين ومقارنتهما", async () => {
    await page.selectOption('select[name="a"]', "2025-01");
    await page.selectOption('select[name="b"]', "2025-03");
    await page.selectOption('select[name="c"]', "");
    await page.getByRole("button", { name: "قارن" }).click();
    await expect(page).toHaveURL(/a=2025-01/);
    await expect(page.getByRole("columnheader", { name: /يناير 2025/ }).first()).toBeVisible();
    await expect(page.getByRole("columnheader", { name: /مارس 2025/ }).first()).toBeVisible();
  });

  await test.step("فترة واحدة تُظهر تحذيراً", async () => {
    await page.selectOption('select[name="b"]', "");
    await page.getByRole("button", { name: "قارن" }).click();
    await expect(page.getByText(/فترتين مختلفتين/)).toBeVisible();
  });
});
