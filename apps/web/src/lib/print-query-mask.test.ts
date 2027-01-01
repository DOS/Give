import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { maskPrintableCampaignQuery, PRINT_QUERY_REDACTED_LABEL } from "./print-query-mask"

describe("maskPrintableCampaignQuery (fail-closed, DOS/Give#1773)", () => {
  it("fails closed on any email-like query containing @ (including full-width and zero-width variants)", () => {
    const cases = [
      "0912345678@example.vn",
      "lan0912345678@example.vn",
      "0912.345.678@example.vn",
      "lan.nguyen@example.vn",
      "mail lan.nguyen@example.vn 0912345678",
      "0912345678@a.co 0987654321@b.co",
      "0912345678@localhost",
      "lan\u200b@\u200bexample.vn",
      "lan＠example.vn",
      "lan﹫example.vn",
    ]

    for (const input of cases) {
      const masked = maskPrintableCampaignQuery(input)
      expect(masked, input).toBe(PRINT_QUERY_REDACTED_LABEL)
      expect(masked, `${input} leaks @`).not.toContain("@")
      expect(masked, `${input} leaks domain`).not.toContain("example.vn")
      expect(masked, `${input} leaks digits`).not.toMatch(/\p{Nd}/u)
    }
  })

  it("fails closed on all phone formats including slash, underscore, comma, spaced/en dash, spaced digits, zero-width, full-width, and non-ASCII digits", () => {
    const cases = [
      // Previously bypassed formats reported in DOS/Give#1773
      "0912/345/678",
      "0912_345_678",
      "0912,345,678",
      "0912 - 345 - 678",
      "0912–345–678",
      "0 9 1 2 3 4 5 6 7 8",
      "０９１２３４５６７８",
      // Extra Unicode / invisible-char evasions
      "0912\u200b345\u200c678",
      "0912\u00ad345\uFEFF678",
      "٠٩١٢٣٤٥٦٧٨",
      "0912 🌱 345 678",
      "0912\u2014345\u2014678",
      // Existing phone matrix from DOS/Give#1727 / #1744 / #1756 / #1758 / #1769 / #1771
      "0912345678",
      "lan0912345678",
      "0912345678lan",
      "lan0912345678anh",
      "lan0912 345 678",
      "lan0912.345.678",
      "lan0912-345-678",
      "0912 345.678",
      "0912-345.678",
      "0912 34.56.78",
      "0912 34-56-78",
      "0912 03.04.56",
      "0987 01-02-03",
      "0912 01.02.99",
      "0912.05.06.78",
      "0912-05-06-78",
      "0912-34-56 78",
      "0912.34.56 78",
      "(0912) 12.05.78",
      "0101 0912 34 56 78",
      "03-09-26 0912 345 678",
      "03-09-26 0912 345.678",
      "01.02.03 0912 01.02.03",
      "01.02.03 0912 03.04.56",
      "03-09-26 01.02.03 0912 01.02.03",
      "02-03-04 05-06-07 0912 345 678",
      "024 03.04.56 09 12 345 678",
      "024 03.04.56 09 12 01.02.99",
      "024 03.04.56 01.02.99 0912 345 678",
      "024 03.04.56 12",
      "024 03.04.56 02 0912 345 678",
      "09 12.03.04 05 0987 654 321",
      "0101 0912 34 56 08 0987 654 321",
      "024 03.04.56 12 0912 345 678",
      "02-09-2026 024 03.04.56 09 12 345 678",
      "GV8423456 024 03.04.56 09 12 345 678",
      "010126 0912 34 56 78",
      "0912 045 678 500000",
      "STK 0071 0912 34 56 78",
      "CMND 0101 0912 34 56 78",
      "+84 (0)912 345 678",
      "(+84) (0)912 345 678",
      "+84 (0)24 3825 1234",
      "024 3825.1234",
      "(024) 3825 1234",
      "(024) 3825.1234",
      "(024)38251234",
      "(0236) 3822 123",
      "(0912) 345 678",
      "(0912) 345.678",
      "(0912)345678",
      "lan(0912) 345 678",
      "(091) 234 5678",
      "(+84) 0912345678",
      "(+84) 0912 345.678",
      "(+84) 024 3825.1234",
      "GV84234580912345678",
      "GV84234580912 345 678",
      "GV84234580912 345.678",
      "GV84234580912.345.678",
      "GV84234580912-345-678",
      "GV842345809123 456 78",
      "GV8423458 0912 345.678",
      "GV84934645678 0987654321",
      "GVQuang84912345678",
      "0912 345 678lan",
      "lan84912345678",
      "84912345678lan",
      "lan+84912345678",
      "+84912345678lan",
      "lan+84 912 345 678",
      "+84.912.345.678",
      "+84.912.345.678,200",
      "0912 345.678,200",
      "(+84) 912.345.678,200",
      "0912 345.678,200 1.500.000",
      "+84 912.345.678",
      "lan+84.912.345.678",
      "84 912.345.678",
      "84-912.345.678",
      "(+84) 912 345 678",
      "(+84) 912.345.678",
      "lan(+84) 912 345 678",
      "GV0912345678",
      "gv0912345678",
      "GV0912 345 678",
      "GV+84912345678",
      "GV84912345678",
      "GV0912345678lan",
      "lan02438251234",
      "lan0243825123",
    ]

    for (const input of cases) {
      const masked = maskPrintableCampaignQuery(input)
      expect(masked, input).toBe(PRINT_QUERY_REDACTED_LABEL)
      expect(masked, `${input} leaks digits`).not.toMatch(/\p{Nd}/u)
    }
  })

  it("fails closed on CCCD, bank account numbers, and 8+ digit strings including full dates and combined amounts", () => {
    const cases = [
      "CCCD 079095001234",
      "CCCD 07909500 1234",
      "STK 079095001234",
      "stk 079095001234",
      "STK 079095 001234",
      "STK 079095-001234",
      "STK 079095.001234",
      "TK 079095001234",
      "TK079095001234",
      "TK 079095 001234",
      "ACC: 079095001234",
      "ACC: 079095-001234",
      "SỐ TK 079095001234",
      "SO TK 079095001234",
      "lan079095001234",
      "079095001234lan",
      "079 095 001 234",
      "079-095-001-234",
      "079.095.001.234",
      "079.195.001.234",
      "079 195.001.234,200",
      "GV8423458079095001234",
      "02-09-2026 079 095 001 234",
      "024 03.04.56 079 095 001 234",
      "CCCD 001 203 0456 09 12 345 678",
      "CCCD: 001 203 0456 09 12 345 678",
      "001 203 0456 09 12 345 678",
      "STK 001 203 0456 09 12 345 678",
      "001 203 045 091 2 345 678",
      "0912 045 678 079 095 001 234",
      "0912 345 678 07 9095 001 234",
      "001 203 091 234 0912 345 678",
      "CCCD 001 203 091 234 0912 345 678",
      "001203 091234 0912 345 678",
      "STK 19034567890123",
      "STK 19034560123 50.000.000",
      "0912345012 150.000.000",
      "GV2K9M4XP 0912 345 678",
      "GV8423456 0912 345 678",
      "GV-DEMO-12345678",
      // Fail-closed trade-off acknowledged in DOS/Give#1773: 8+ digits total are hidden on paper
      "03-09-2026 12:30",
      "84.500.000 200.000",
      "84.900.000.000",
      "84.900.000.000,200",
      "1.050.000.000 2.000.000.000",
      "1.079.095.001.234",
      "0912 200.000.000",
      "0912 1.500.000",
      "0912345678 50,000,000",
      "0912 345 678 50,000",
      "02438251234 5,000,000",
      "STK 0912345678 50,000,000",
      "0912345678 50",
      "0071001234 50,000,000",
      "STK 0071001234 50,000,000",
      "CMND 012345678 500,000,000",
      "0243825123 5,000,000",
      "024 3825 123 5,000,000",
      "02/09/2026",
      "0912 03.04.2026",
      "03-09-26 12:30",
      "0101 03.04.56 12",
      "0790 03.04.56 12",
      "03-09-26 0912 03.04.56",
      "0912 03.04.56,200",
      // Labelled 6-7 digit bank accounts and 7-digit phone numbers (P1 regression guard)
      "STK 123456",
      "stk 123 456",
      "TK: 1234567",
      "TK123456",
      "SỐ TK 123456",
      "ACC: 123456",
      "SĐT 3825123",
      "SDT 382-5123",
      "phone 3825123",
      "TEL 3825123",
      "ĐT 3825123",
      "CCCD 123456",
      // Glued-left and full-word Vietnamese PII labels (CodeRabbit CWE-359 hotfix)
      "SỐTK123456",
      "SỐĐT3825123",
      "lanSTK123456",
      "lanTK123456",
      "lanACC123456",
      "lanCCCD123456",
      "lanSDT3825123",
      "VCBSTK 123456",
      "số tài khoản 123456",
      "tài khoản 1234567",
      "điện thoại 3825123",
      "căn cước 123456",
      // Glued-left PHONE, inter-syllable separators, and CMND written-out labels (#1787 Opus P2 / #1788)
      "lanPHONE3825123",
      "myphone123456",
      "VCBphone 123456",
      "số-tài-khoản 123456",
      "so_tai_khoan_123456",
      "tài.khoản 1234567",
      "số.điện.thoại 3825123",
      "điện-thoại 3825123",
      "dien/thoai/3825123",
      "căn_cước_123456",
      "can.cuoc.123456",
      "căn🌱cước 123456",
      "SỐ.TK.123456",
      "SO-DT-3825123",
      "SỐTÀIKHOẢN123456",
      "chứng minh nhân dân 123456",
      "chung minh nhan dan 123456",
      "chứng-minh-nhân-dân 123456",
      "chung_minh_nhan_dan_123456",
      "số chứng minh nhân dân 123456",
      "so-chung-minh-nhan-dan-123456",
      // Bare CMT and short chứng minh / so chung minh labels (#1791)
      "CMT 123456",
      "C\u034fM\u034fT 123456",
      "cmt-123456",
      "CMT123456",
      "số chứng minh 123456",
      "so chung minh 123456",
      "số-chứng-minh 123456",
      "so_chung_minh_123456",
      "chứng.minh.123456",
      "chứng🌱minh 123456",
      "chứng minh thư 123456",
    ]

    for (const input of cases) {
      const masked = maskPrintableCampaignQuery(input)
      expect(masked, input).toBe(PRINT_QUERY_REDACTED_LABEL)
      expect(masked, `${input} leaks digits`).not.toMatch(/\p{Nd}/u)
    }
  })

  it("keeps ordinary Vietnamese keywords, short numbers (< 8 digits), and standalone Give codes intact", () => {
    expect(maskPrintableCampaignQuery("")).toBe("")
    expect(maskPrintableCampaignQuery("   \t\n  ")).toBe("")
    expect(maskPrintableCampaignQuery("\u200b\u200c\uFEFF\u00AD")).toBe("")
    expect(maskPrintableCampaignQuery("Bếp ăn 2026")).toBe("Bếp ăn 2026")
    expect(maskPrintableCampaignQuery("  Nguyễn Minh  ")).toBe("Nguyễn Minh")
    expect(maskPrintableCampaignQuery("cứu trợ miền Trung")).toBe("cứu trợ miền Trung")
    expect(maskPrintableCampaignQuery("1.500.000")).toBe("1.500.000")
    expect(maskPrintableCampaignQuery("03.04.56")).toBe("03.04.56")
    expect(maskPrintableCampaignQuery("GV2K9M4XP")).toBe("GV2K9M4XP")
    expect(maskPrintableCampaignQuery("GV8423456")).toBe("GV8423456")
    expect(maskPrintableCampaignQuery("GV8423458")).toBe("GV8423458")
    expect(maskPrintableCampaignQuery("GV-DEMO-AB12")).toBe("GV-DEMO-AB12")
    expect(maskPrintableCampaignQuery("  GV\u200b2K9M4XP  ")).toBe("GV2K9M4XP")
    expect(maskPrintableCampaignQuery("\u202EBếp ăn 2026")).toBe("Bếp ăn 2026")
    expect(maskPrintableCampaignQuery("hotel 123456")).toBe("hotel 123456")
    expect(maskPrintableCampaignQuery("attack 123456")).toBe("attack 123456")
    expect(maskPrintableCampaignQuery("HĐĐT 202601")).toBe("HĐĐT 202601")
    expect(maskPrintableCampaignQuery("STK 2026")).toBe("STK 2026")
    expect(maskPrintableCampaignQuery("CMT 2026")).toBe("CMT 2026")
    expect(maskPrintableCampaignQuery("chứng minh 2026")).toBe("chứng minh 2026")
    expect(maskPrintableCampaignQuery("XCMT 123456")).toBe("XCMT 123456")
  })

  it("scans long malformed inputs in linear time without backtracking stalls", () => {
    const start = Date.now()
    expect(maskPrintableCampaignQuery(`${"a".repeat(50_000)}@.`)).toBe(PRINT_QUERY_REDACTED_LABEL)
    expect(maskPrintableCampaignQuery(`a@${"a.".repeat(25_000)}1`)).toBe(PRINT_QUERY_REDACTED_LABEL)
    expect(maskPrintableCampaignQuery("1".repeat(50_000))).toBe(PRINT_QUERY_REDACTED_LABEL)
    expect(maskPrintableCampaignQuery(`SỐ${".".repeat(50_000)}123456`)).toBe("SỐ" + ".".repeat(50_000) + "123456")
    expect(maskPrintableCampaignQuery(`${"SỐ.".repeat(15_000)}123456`)).toBe(`${"SỐ.".repeat(15_000)}123456`)
    expect(maskPrintableCampaignQuery(`chứng${"-".repeat(50_000)}123456`)).toBe(`chứng${"-".repeat(50_000)}123456`)
    expect(maskPrintableCampaignQuery(`so${"-".repeat(50_000)}123456`)).toBe(`so${"-".repeat(50_000)}123456`)
    expect(maskPrintableCampaignQuery(`CMT${".".repeat(50_000)}12345`)).toBe(`CMT${".".repeat(50_000)}12345`)
    expect(Date.now() - start).toBeLessThan(200)
  })

  it("keeps print-query-mask.ts strictly client-safe with zero lookbehinds, zero imports, and zero U+2014 em-dashes", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "print-query-mask.ts")
    const source = readFileSync(filePath, "utf8")
    expect(source).not.toMatch(/import\s+["']server-only["']/)
    expect(source).not.toMatch(/from\s+["'](?:@\/server\/|node:|@\/lib\/supabase|next\/cache|ai|@ai-sdk\/)/)
    expect(source).not.toMatch(/\(\?<[=!]/)
    expect(source).not.toContain("\u2014")
  })
})
