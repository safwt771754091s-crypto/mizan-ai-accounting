import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test.describe("الملفات التجريبية الجاهزة", () => {
  test("تظهر للتنزيل من صفحة الرفع", async ({ page }) => {
    await login(page);
    await page.goto("/upload");
    await expect(page.getByText("ملفات تجريبية جاهزة للاختبار")).toBeVisible();
    const hrefs = await page.locator('a[href^="/samples/"]').evaluateAll((links) =>
      links.map((link) => link.getAttribute("href")),
    );
    expect(hrefs).toEqual([
      "/samples/sample-trial-balance.xlsx",
      "/samples/sample-journal.csv",
      "/samples/sample-trial-balance.pdf",
    ]);
    for (const href of hrefs) {
      const response = await page.request.get(href!);
      expect(response.status(), href!).toBe(200);
    }
  });

  test("ميزان المراجعة XLSX يُقرأ ويُكتشف ربط أعمدته", async ({ page }) => {
    await login(page);
    await page.goto("/upload");
    await page.getByRole("button", { name: /ميزان المراجعة/ }).first().click();
    await page.locator('input[type="file"]').first().setInputFiles("public/samples/sample-trial-balance.xlsx");
    await expect(page.getByText("ربط الأعمدة والمراجعة")).toBeVisible({ timeout: 25000 });
    await expect(page.getByText(/16 صف/).first()).toBeVisible();
    await expect(page.getByText("جميع الحقول المطلوبة مربوطة")).toBeVisible();
  });

  test("القيود CSV يُقرأ بأعمدته العربية", async ({ page }) => {
    await login(page);
    await page.goto("/upload");
    await page.getByRole("button", { name: /قيود/ }).first().click();
    await page.locator('input[type="file"]').first().setInputFiles("public/samples/sample-journal.csv");
    await expect(page.getByText("ربط الأعمدة والمراجعة")).toBeVisible({ timeout: 25000 });
    await expect(page.getByText(/6 صف/).first()).toBeVisible();
  });
});
