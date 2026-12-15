import { afterEach, describe, expect, it, vi } from "vitest";
import { limiterFor } from "@/lib/api/rate-limit";
import { proGatingOn, proPlanFromRequest } from "@/lib/pro";
import { auditLineLimit, canExportCsv, watchlistLimit } from "@/lib/pro-plan";

const req = (cookie?: string) => new Request("https://example.test/api/audit", { headers: cookie ? { cookie } : {} });

describe("CodeRx Pro draft", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("sets free and pro limits", () => {
    expect(auditLineLimit("free")).toBeLessThan(auditLineLimit("pro"));
    expect(watchlistLimit("free")).toBeLessThan(watchlistLimit("pro"));
    expect(canExportCsv("free")).toBe(false);
    expect(canExportCsv("pro")).toBe(true);
  });

  it("leaves production unlimited when gating is off", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("CODERX_PRO_GATING", "");
    expect(proGatingOn()).toBe(false);
    expect(proPlanFromRequest(req())).toBe("pro");
  });

  it("reads the preview cookie when gating is on", () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(proPlanFromRequest(req())).toBe("free");
    expect(proPlanFromRequest(req("a=1; coderx_pro_preview=pro"))).toBe("pro");
    expect(proPlanFromRequest(req("coderx_pro_preview=free"))).toBe("free");
  });

  it("rate-limits the preview switch like password attempts", () => {
    expect(limiterFor("/api/pro-preview")).toBe("access");
  });
});
