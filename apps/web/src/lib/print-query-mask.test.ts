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
      ["0912 345.678", "09****678"],
      ["0912-345.678", "09****678"],
      ["0912 34.56.78", "09****678"],
      ["0912 34-56-78", "09****678"],
      ["0912 03.04.56", "09****456"],
      ["0987 01-02-03", "09****203"],
      ["0912 01.02.99", "09****299"],
      ["0912.05.06.78", "09****678"],
      ["0912-05-06-78", "09****678"],
      ["0912-34-56 78", "09****678"],
      ["0912.34.56 78", "09****678"],
      ["(0912) 12.05.78", "09****578"],
      ["0101 0912 34 56 78", "0101 09****678"],
      ["03-09-26 0912 345 678", "03-09-26 09****678"],
      ["03-09-26 0912 345.678", "03-09-26 09****678"],
      ["01.02.03 0912 01.02.03", "01.02.03 09****203"],
      ["01.02.03 0912 03.04.56", "01.02.03 09****456"],
      ["03-09-26 01.02.03 0912 01.02.03", "03-09-26 01.02.03 09****203"],
      ["02-03-04 05-06-07 0912 345 678", "02-03-04 05-06-07 09****678"],
      ["024 03.04.56 09 12 345 678", "024 03.04.56 09****678"],
      ["024 03.04.56 09 12 01.02.99", "024 03.04.56 09****299"],
      ["024 03.04.56 01.02.99 0912 345 678", "024 03.04.56 01.02.99 09****678"],
      ["024 03.04.56 12", "02****612"],
      ["024 03.04.56 02 0912 345 678", "02****602 09****678"],
      ["09 12.03.04 05 0987 654 321", "09****405 09****321"],
      ["0101 0912 34 56 08 0987 654 321", "0101 09****608 09****321"],
      ["024 03.04.56 12 0912 345 678", "02****612 09****678"],
      ["02-09-2026 024 03.04.56 09 12 345 678", "02-09-2026 024 03.04.56 09****678"],
      ["GV8423456 024 03.04.56 09 12 345 678", "GV8423456 024 03.04.56 09****678"],
      ["010126 0912 34 56 78", "010126 09****678"],
      ["0912 045 678 500000", "09****678 500000"],
      ["STK 0071 0912 34 56 78", "STK **** 09****678"],
      ["CMND 0101 0912 34 56 78", "CMND **** 09****678"],
      ["+84 (0)912 345 678", "09****678"],
      ["(+84) (0)912 345 678", "09****678"],
      ["+84 (0)24 3825 1234", "02****234"],
      ["024 3825.1234", "02****234"],
      ["(024) 3825 1234", "02****234"],
      ["(024) 3825.1234", "02****234"],
      ["(024)38251234", "02****234"],
      ["(0236) 3822 123", "02****123"],
      ["(0912) 345 678", "09****678"],
      ["(0912) 345.678", "09****678"],
      ["(0912)345678", "09****678"],
      ["lan(0912) 345 678", "lan09****678"],
      ["(091) 234 5678", "09****678"],
      ["(+84) 0912345678", "(+84) 09****678"],
      ["(+84) 0912 345.678", "(+84) 09****678"],
      ["(+84) 024 3825.1234", "(+84) 02****234"],
      ["GV84234580912345678", "GV842345809****678"],
      ["GV84234580912 345 678", "GV842345809****678"],
      ["GV84234580912 345.678", "GV842345809****678"],
      ["GV84234580912.345.678", "GV842345809****678"],
      ["GV84234580912-345-678", "GV842345809****678"],
      ["GV842345809123 456 78", "GV842345809****678"],
      ["GV8423458 0912 345.678", "GV8423458 09****678"],
      ["GV84934645678 0987654321", "GV09****678 09****321"],
      ["GVQuang84912345678", "GVQuang09****678"],
      ["0912 345 678lan", "09****678lan"],
      ["lan84912345678", "lan09****678"],
      ["84912345678lan", "09****678lan"],
      ["lan+84912345678", "lan09****678"],
      ["+84912345678lan", "09****678lan"],
      ["lan+84 912 345 678", "lan09****678"],
      ["+84.912.345.678", "09****678"],
      ["+84.912.345.678,200", "09****678,200"],
      ["0912 345.678,200", "09****678,200"],
      ["(+84) 912.345.678,200", "09****678,200"],
      ["0912 345.678,200 1.500.000", "09****678,200 1.500.000"],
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
    expect(maskPrintableCampaignQuery("CCCD 079095001234")).toBe("CCCD 0790****1234")
    expect(maskPrintableCampaignQuery("CCCD 07909500 1234")).toBe("CCCD 0790****1234")
    for (const [input, expected] of [
      ["STK 079095001234", "STK ****1234"],
      ["stk 079095001234", "stk ****1234"],
      ["STK 079095 001234", "STK ****1234"],
      ["STK 079095-001234", "STK ****1234"],
      ["STK 079095.001234", "STK ****1234"],
      ["TK 079095001234", "TK ****1234"],
      ["TK079095001234", "TK****1234"],
      ["TK 079095 001234", "TK ****1234"],
      ["ACC: 079095001234", "ACC: ****1234"],
      ["ACC: 079095-001234", "ACC: ****1234"],
      ["SỐ TK 079095001234", "SỐ TK ****1234"],
      ["SO TK 079095001234", "SO TK ****1234"],
    ] as const) {
      const masked = maskPrintableCampaignQuery(input)
      expect(masked, input).toBe(expected)
      expect(masked, `${input} leaks CCCD prefix`).not.toContain("0790")
    }
    expect(maskPrintableCampaignQuery("lan079095001234")).toBe("lan0790****1234")
    expect(maskPrintableCampaignQuery("079095001234lan")).toBe("0790****1234lan")
    expect(maskPrintableCampaignQuery("079 095 001 234")).toBe("0790****1234")
    expect(maskPrintableCampaignQuery("079-095-001-234")).toBe("0790****1234")
    expect(maskPrintableCampaignQuery("079.095.001.234")).toBe("0790****1234")
    expect(maskPrintableCampaignQuery("079.195.001.234")).toBe("0791****1234")
    expect(maskPrintableCampaignQuery("079 195.001.234,200")).toBe("0791****1234,200")
    expect(maskPrintableCampaignQuery("GV8423458079095001234")).toBe("GV84234580790****1234")
    expect(maskPrintableCampaignQuery("02-09-2026 079 095 001 234")).toBe("02-09-2026 0790****1234")
    expect(maskPrintableCampaignQuery("024 03.04.56 079 095 001 234")).toBe("024 03.04.56 0790****1234")
    expect(maskPrintableCampaignQuery("CCCD 001 203 0456 09 12 345 678")).toBe("CCCD 0012****5609 09****678")
    expect(maskPrintableCampaignQuery("CCCD: 001 203 0456 09 12 345 678")).toBe("CCCD: 0012****5609 09****678")
    expect(maskPrintableCampaignQuery("001 203 0456 09 12 345 678")).toBe("0012****5609 09****678")
    expect(maskPrintableCampaignQuery("STK 001 203 0456 09 12 345 678")).toBe("STK ****5609 09****678")
    expect(maskPrintableCampaignQuery("001 203 045 091 2 345 678")).toBe("0012**** 09****678")
    expect(maskPrintableCampaignQuery("0912 045 678 079 095 001 234")).toBe("09****678 0790****1234")
    expect(maskPrintableCampaignQuery("0912 345 678 07 9095 001 234")).toBe("09****678 0790****1234")
    expect(maskPrintableCampaignQuery("001 203 091 234 0912 345 678")).toBe("0012****1234 09****678")
    expect(maskPrintableCampaignQuery("CCCD 001 203 091 234 0912 345 678")).toBe("CCCD 0012****1234 09****678")
    expect(maskPrintableCampaignQuery("001203 091234 0912 345 678")).toBe("0012****1234 09****678")
    expect(maskPrintableCampaignQuery("STK 19034567890123")).not.toContain("19034567890123")
    expect(maskPrintableCampaignQuery("STK 19034560123 50.000.000")).toBe("STK ****0123 50.000.000")
    expect(maskPrintableCampaignQuery("0912345012 150.000.000")).toBe("09****012 150.000.000")
    expect(maskPrintableCampaignQuery("GV2K9M4XP")).toBe("GV2K9M4XP")
    expect(maskPrintableCampaignQuery("GV8423456")).toBe("GV8423456")
    expect(maskPrintableCampaignQuery("GV8423458")).toBe("GV8423458")
    expect(maskPrintableCampaignQuery("GV-DEMO-AB12")).toBe("GV-DEMO-AB12")
    expect(maskPrintableCampaignQuery("GV2K9M4XP 0912 345 678")).toBe("GV2K9M4XP 09****678")
    expect(maskPrintableCampaignQuery("GV8423456 0912 345 678")).toBe("GV8423456 09****678")
    expect(maskPrintableCampaignQuery("03-09-2026 12:30")).toBe("03-09-2026 12:30")
    expect(maskPrintableCampaignQuery("84.500.000 200.000")).toBe("84.500.000 200.000")
    expect(maskPrintableCampaignQuery("1.500.000")).toBe("1.500.000")
    expect(maskPrintableCampaignQuery("84.900.000.000")).toBe("84.900.000.000")
    expect(maskPrintableCampaignQuery("84.900.000.000,200")).toBe("84.900.000.000,200")
    expect(maskPrintableCampaignQuery("1.050.000.000 2.000.000.000")).toBe("1.050.000.000 2.000.000.000")
    expect(maskPrintableCampaignQuery("1.079.095.001.234")).toBe("1.079.095.001.234")
    expect(maskPrintableCampaignQuery("0912 200.000.000")).toBe("0912 200.000.000")
    expect(maskPrintableCampaignQuery("0912 1.500.000")).toBe("0912 1.500.000")
    expect(maskPrintableCampaignQuery("0912345678 50,000,000")).toBe("09****678 50,000,000")
    expect(maskPrintableCampaignQuery("0912 345 678 50,000")).toBe("09****678 50,000")
    expect(maskPrintableCampaignQuery("02438251234 5,000,000")).toBe("02****234 5,000,000")
    expect(maskPrintableCampaignQuery("STK 0912345678 50,000,000")).toBe("STK 09****678 50,000,000")
    expect(maskPrintableCampaignQuery("0912345678 50")).toBe("09****678 50")
    expect(maskPrintableCampaignQuery("0071001234 50,000,000")).toBe("****1234 50,000,000")
    expect(maskPrintableCampaignQuery("STK 0071001234 50,000,000")).toBe("STK ****1234 50,000,000")
    expect(maskPrintableCampaignQuery("CMND 012345678 500,000,000")).toBe("CMND 01****678 500,000,000")
    expect(maskPrintableCampaignQuery("0243825123 5,000,000")).toBe("02****123 5,000,000")
    expect(maskPrintableCampaignQuery("024 3825 123 5,000,000")).toBe("02****123 5,000,000")
    expect(maskPrintableCampaignQuery("02/09/2026")).toBe("02/09/2026")
    expect(maskPrintableCampaignQuery("0912 03.04.2026")).toBe("0912 03.04.2026")
    expect(maskPrintableCampaignQuery("03.04.56")).toBe("03.04.56")
    expect(maskPrintableCampaignQuery("03-09-26 12:30")).toBe("03-09-26 12:30")
    expect(maskPrintableCampaignQuery("0101 03.04.56 12")).toBe("0101 03.04.56 12")
    expect(maskPrintableCampaignQuery("0790 03.04.56 12")).toBe("07****456 12")
    expect(maskPrintableCampaignQuery("03-09-26 0912 03.04.56")).toBe("03-09-26 09****456")
    expect(maskPrintableCampaignQuery("0912 03.04.56,200")).toBe("09****456,200")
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
