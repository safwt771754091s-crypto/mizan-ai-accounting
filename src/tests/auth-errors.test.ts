import { describe, expect, it } from "vitest";
import { describeAuthErrorForTest } from "@/lib/auth";

describe("رسائل خطأ المصادقة", () => {
  it("تشرح انقطاع الاتصال بدل اتهام المستخدم بخطأ كلمة المرور", () => {
    for (const message of ["fetch failed", "ENOTFOUND", "ECONNREFUSED", "Network error", "timeout"]) {
      const text = describeAuthErrorForTest(message);
      expect(text).toContain("تعذر الاتصال");
      expect(text).not.toContain("بيانات الدخول غير صحيحة");
    }
  });

  it("تُبقي رسالة بيانات الدخول للخطأ الحقيقي", () => {
    expect(describeAuthErrorForTest("Invalid login credentials")).toBe("بيانات الدخول غير صحيحة.");
  });
});
