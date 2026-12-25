import { afterEach, describe, expect, it, vi } from "vitest";
import { codeJuste, codeProvisoire } from "@/lib/auth/code-provisoire";

const FIN = "2030-01-08T12:00:00Z";
const regler = (code: string, fin: string) => { vi.stubEnv("CRM_CODE_PROVISOIRE", code); vi.stubEnv("CRM_CODE_PROVISOIRE_FIN", fin); };

describe("Code provisoire", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("s'arrête tout seul à sa date de fin", () => {
    regler("2468", FIN);
    expect(codeProvisoire(new Date("2030-01-08T11:59:59Z"))?.code).toBe("2468");
    expect(codeProvisoire(new Date(FIN))).toBeNull();
  });
  it("reste fermé sans code, sans date ou avec une date illisible", () => {
    const avant = new Date("2030-01-01T00:00:00Z");
    for (const [c, f] of [["", FIN], ["12", FIN], ["2468", ""], ["2468", "bientôt"]]) { regler(c, f); expect(codeProvisoire(avant)).toBeNull(); }
  });
  it("compare le code exactement", () => {
    expect(codeJuste("2468", "2468")).toBe(true);
    expect(codeJuste("2467", "2468") || codeJuste("24680", "2468") || codeJuste("", "2468")).toBe(false);
  });
});
