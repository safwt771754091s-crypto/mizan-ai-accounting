import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

process.env.RAKAZ_DATA_DIR = mkdtempSync(path.join(tmpdir(), "rakaz-fx-"));
process.env.RAKAZ_DATA_MODE = "demo";

let repo: import("@/lib/data/repository").Repository;

beforeAll(async () => {
  const { getRepository } = await import("@/lib/data/repository");
  repo = getRepository();
});

describe("أسعار الإقفال المحفوظة", () => {
  it("يحفظ السعر ويعيده في القائمة", async () => {
    const result = await repo.saveFxRate("co-nakheel", "user-demo", {
      currency: "usd",
      asOf: "2025-12-31",
      rate: 3.75,
    });
    expect(result.ok).toBe(true);
    expect(result.rate?.currency).toBe("USD");

    const rates = await repo.listFxRates("co-nakheel");
    expect(rates).toHaveLength(1);
    expect(rates[0]).toMatchObject({ currency: "USD", asOf: "2025-12-31", rate: 3.75 });
  });

  it("يحدّث السعر نفسه بدل إنشاء سجل مكرر", async () => {
    const result = await repo.saveFxRate("co-nakheel", "user-demo", {
      currency: "USD",
      asOf: "2025-12-31",
      rate: 3.9,
    });
    expect(result.ok).toBe(true);
    const rates = await repo.listFxRates("co-nakheel");
    expect(rates.filter((item) => item.currency === "USD" && item.asOf === "2025-12-31")).toHaveLength(1);
    expect(rates.find((item) => item.currency === "USD")?.rate).toBe(3.9);
  });

  it("يرفض رمز عملة غير صالح", async () => {
    const result = await repo.saveFxRate("co-nakheel", "user-demo", {
      currency: "US",
      asOf: "2025-12-31",
      rate: 3.75,
    });
    expect(result.ok).toBe(false);
  });

  it("يرفض سعراً صفرياً أو سالباً", async () => {
    const zero = await repo.saveFxRate("co-nakheel", "user-demo", {
      currency: "EUR",
      asOf: "2025-12-31",
      rate: 0,
    });
    const negative = await repo.saveFxRate("co-nakheel", "user-demo", {
      currency: "EUR",
      asOf: "2025-12-31",
      rate: -1,
    });
    expect(zero.ok).toBe(false);
    expect(negative.ok).toBe(false);
  });

  it("يرفض تاريخاً غير صالح", async () => {
    const result = await repo.saveFxRate("co-nakheel", "user-demo", {
      currency: "EUR",
      asOf: "31-12-2025",
      rate: 4.1,
    });
    expect(result.ok).toBe(false);
  });

  it("يمنع المشاهد من تعديل الأسعار", async () => {
    const result = await repo.saveFxRate("co-nakheel", "user-viewer", {
      currency: "USD",
      asOf: "2025-06-30",
      rate: 3.8,
    });
    expect(result.ok).toBe(false);
  });

  it("يفصل أسعار الشركات عن بعضها", async () => {
    const other = await repo.listFxRates("co-ufuq");
    expect(other.some((item) => item.currency === "USD")).toBe(false);
  });
});
