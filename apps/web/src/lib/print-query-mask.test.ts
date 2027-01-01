import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { maskPrintableCampaignQuery } from "./print-query-mask"

describe("maskPrintableCampaignQuery (Give v131A, DOS/Give#1727)", () => {
  it("redacts emails before phone masking so numeric local-parts collapse cleanly to [email đã ẩn]", () => {
    expect(maskPrintableCampaignQuery("0912345678@example.vn")).toBe("[email đã ẩn]")
    expect(maskPrintableCampaignQuery("lan0912345678@example.vn")).toBe("[email đã ẩn]")
    expect(maskPrintableCampaignQuery("0912.345.678@example.vn")).toBe("[email đã ẩn]")
    expect(maskPrintableCampaignQuery("lan.nguyen@example.vn")).toBe("[email đã ẩn]")
    expect(maskPrintableCampaignQuery("mail lan.nguyen@example.vn 0912345678")).toBe("mail [email đã ẩn] 09****678")
  })

  it("masks standalone, prefix-glued, trailing-letter, separator-glued, bare 84, +84, and exact-GV-prefixed phones", () => {
    const cases: readonly [string, string][] = [
      ["0912345678", "09****678"],
      ["lan0912345678", "lan09****678"],
      ["0912345678lan", "09****678lan"],
      ["lan0912345678anh", "lan09****678anh"],
      ["lan0912 345 678", "lan09****678"],
      ["lan0912.345.678", "lan09****678"],
      ["lan0912-345-678", "lan09****678"],
      ["0912 345 678lan", "09****678lan"],
      ["lan84912345678", "lan09****678"],
      ["84912345678lan", "09****678lan"],
      ["lan+84912345678", "lan09****678"],
      ["+84912345678lan", "09****678lan"],
      ["lan+84 912 345 678", "lan09****678"],
      ["+84.912.345.678", "09****678"],
      ["+84 912.345.678", "09****678"],
      ["lan+84.912.345.678", "lan09****678"],
      ["84 912.345.678", "09****678"],
      ["84-912.345.678", "09****678"],
      ["(+84) 912 345 678", "09****678"],
      ["(+84) 912.345.678", "09****678"],
      ["lan(+84) 912 345 678", "lan09****678"],
      ["GV0912345678", "GV09****678"],
      ["gv0912345678", "gv09****678"],
      ["GV0912 345 678", "GV09****678"],
      ["GV+84912345678", "GV09****678"],
      ["GV84912345678", "GV09****678"],
      ["GV0912345678lan", "GV09****678lan"],
      ["lan02438251234", "lan02****234"],
      ["lan0243825123", "lan02****123"],
    ]

    for (const [input, expected] of cases) {
      expect(maskPrintableCampaignQuery(input), input).toBe(expected)
      expect(maskPrintableCampaignQuery(input), `${input} leaks raw digits`).not.toContain("912345678")
    }
  })

  it("masks CCCD and standalone bank account numbers while keeping valid GV codes, dates, and VND amounts intact", () => {
    expect(maskPrintableCampaignQuery("CCCD 079095001234")).not.toContain("079095001234")
    expect(maskPrintableCampaignQuery("STK 19034567890123")).not.toContain("19034567890123")
    expect(maskPrintableCampaignQuery("GV2K9M4XP")).toBe("GV2K9M4XP")
    expect(maskPrintableCampaignQuery("GV8423456")).toBe("GV8423456")
    expect(maskPrintableCampaignQuery("GV-DEMO-AB12")).toBe("GV-DEMO-AB12")
    expect(maskPrintableCampaignQuery("GV2K9M4XP 0912 345 678")).toBe("GV2K9M4XP 09****678")
    expect(maskPrintableCampaignQuery("GV8423456 0912 345 678")).toBe("GV8423456 09****678")
    expect(maskPrintableCampaignQuery("03-09-2026 12:30")).toBe("03-09-2026 12:30")
    expect(maskPrintableCampaignQuery("84.500.000 200.000")).toBe("84.500.000 200.000")
    expect(maskPrintableCampaignQuery("1.500.000")).toBe("1.500.000")
    expect(maskPrintableCampaignQuery("84.900.000.000")).toBe("84.900.000.000")
    expect(maskPrintableCampaignQuery("02/09/2026")).toBe("02/09/2026")
    expect(maskPrintableCampaignQuery("0912345678@a.co 0987654321@b.co")).toBe("[email đã ẩn] [email đã ẩn]")
    expect(maskPrintableCampaignQuery("0912345678@localhost")).toBe("09****678@localhost")
    expect(maskPrintableCampaignQuery("")).toBe("")
  })

  it("scans long malformed email-like strings in linear time without backtracking stalls", () => {
    const start = Date.now()
    expect(maskPrintableCampaignQuery(`${"a".repeat(50_000)}@.`)).toHaveLength(50_002)
    expect(maskPrintableCampaignQuery(`a@${"a.".repeat(25_000)}1`)).toContain("a@")
    expect(Date.now() - start).toBeLessThan(200)
  })

  it("keeps print-query-mask.ts strictly client-safe with zero lookbehinds or U+2014 em-dashes", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "print-query-mask.ts")
    const source = readFileSync(filePath, "utf8")
    expect(source).not.toMatch(/import\s+["']server-only["']/)
    expect(source).not.toMatch(/from\s+["'](?:@\/server\/|node:|@\/lib\/supabase|next\/cache|ai|@ai-sdk\/)/)
    expect(source).not.toMatch(/\(\?<[=!]/)
    expect(source).not.toContain("\u2014")
  })
})
