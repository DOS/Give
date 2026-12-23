import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import {
  buildDomainVerificationTxtHost,
  compareOrgLegalName,
  isValidDomainVerificationToken,
  isValidOfficialDomain,
  isValidVietnameseTaxCode,
  normalizeOfficialDomain,
  normalizeVietnameseTaxCode,
} from "./org-verification-pure"

describe("org-verification-pure (DOS/Give#1177)", () => {
  it("contains zero zod or server-only imports so lightweight client bundles stay lean", () => {
    const src = readFileSync(resolve(__dirname, "org-verification-pure.ts"), "utf8")
    expect(src).not.toMatch(/from\s+["']zod["']/)
    expect(src).not.toMatch(/from\s+["']server-only["']/)
    expect(src).not.toMatch(/from\s+["']@\/lib\/dosafe-doc-forgery["']/)
  })

  it("normalizes and validates 10-digit and 13-digit Vietnamese tax codes", () => {
    expect(normalizeVietnameseTaxCode(" 0101245486 ")).toBe("0101245486")
    expect(normalizeVietnameseTaxCode("0101245486001")).toBe("0101245486-001")
    expect(normalizeVietnameseTaxCode("0101245486–002")).toBe("0101245486-002")
    expect(normalizeVietnameseTaxCode("010124548")).toBeNull()
    expect(isValidVietnameseTaxCode("0101245486")).toBe(true)
    expect(isValidVietnameseTaxCode("invalid")).toBe(false)
  })

  it("normalizes public FQDNs and builds DNS TXT verification hosts", () => {
    expect(normalizeOfficialDomain("Give.VN.")).toBe("give.vn")
    expect(isValidOfficialDomain("give.vn")).toBe(true)
    expect(isValidOfficialDomain("127.0.0.1")).toBe(false)
    expect(isValidOfficialDomain("localhost")).toBe(false)
    expect(buildDomainVerificationTxtHost("give.vn")).toBe("_give-verification.give.vn")
    expect(isValidDomainVerificationToken("give-verify-0123456789abcdef0123456789abcdef")).toBe(true)
    expect(isValidDomainVerificationToken("give-verify-short")).toBe(false)
  })

  it("compares Vietnamese organization legal names accurately", () => {
    expect(compareOrgLegalName("CÔNG TY TNHH DOS", "Công ty TNHH DOS").matchLevel).toBe("exact")
    expect(compareOrgLegalName("CTY TNHH DOS", "CÔNG TY TRÁCH NHIỆM HỮU HẠN DOS").matchLevel).toBe("strong_match")
    expect(compareOrgLegalName("Quỹ Ánh Dương", "Quỹ Dương Ánh").matchLevel).toBe("partial_match")
    expect(compareOrgLegalName("Công ty Alpha", "Công ty Beta").matchLevel).toBe("mismatch")
  })
})
