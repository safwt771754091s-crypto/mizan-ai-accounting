import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("صفحة المطابقة تعرض المنهجية وحالة عدم وجود كشف", async ({ page }) => {
  await login(page);
  await page.goto("/reconciliation");
  await expect(page.getByRole("heading", { name: "مطابقة كشف البنك" }).first()).toBeVisible();
  await expect(page.getByText("اقتراحات لا تسويات")).toBeVisible();
  await expect(page.getByText("حدود المطابقة")).toBeVisible();
});

test("رابط المطابقة موجود في القائمة الجانبية", async ({ page }) => {
  await login(page);
  await expect(page.getByRole("link", { name: "مطابقة كشف البنك" }).first()).toBeVisible();
});

test("كشف بنك مستورد يظهر في صفحة المطابقة", async ({ page }) => {
  await login(page);
  await page.goto("/upload");
  await page.getByRole("button", { name: /كشف البنك/ }).click();

  const csv = [
    "التاريخ,البيان,المرجع,مدين,دائن,الرصيد",
    "2025-06-15,ايداع اختباري مطابقة,REF-E2E-RECON,0,1234.56,1234.56",
  ].join("\n");

  await page.locator('input[type="file"]').setInputFiles({
    name: "e2e-bank-statement.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv, "utf8"),
  });

  await expect(page.getByText("2. ورقة العمل والأعمدة")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "تأكيد الاستيراد" }).click();
  await expect(page.getByText(/تم استيراد|لم تُضف بيانات مكررة/).first()).toBeVisible({ timeout: 30_000 });

  await page.goto("/reconciliation?from=2025-06-01&to=2025-06-30");
  await expect(page.getByText("ايداع اختباري مطابقة").first()).toBeVisible();
  await expect(page.getByText(/حركة في الكشف/).first()).toBeVisible();
});
