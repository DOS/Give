import { describe, expect, it } from "vitest"

import {
  buildDonorShareCaption,
  CANONICAL_GIVE_ORIGIN,
  DONOR_CAPTION_TRUST_LINE,
  DONOR_CAPTION_VERIFY_LINE,
  sanitizeDonorShareOrigin,
  scrubCampaignTitleForShare,
} from "./donor-share-caption"
import { detectTextPiiKinds } from "./pii-guard"

describe("sanitizeDonorShareOrigin (Give v105D, DOS/Give#1438)", () => {
  it("allows https://give.vn and https://*.give.vn origins and canonicalizes www.give.vn", () => {
    expect(sanitizeDonorShareOrigin("https://give.vn")).toBe("https://give.vn")
    expect(sanitizeDonorShareOrigin("https://give.vn/")).toBe("https://give.vn")
    expect(sanitizeDonorShareOrigin("https://www.give.vn")).toBe("https://give.vn")
    expect(sanitizeDonorShareOrigin("https://beta.give.vn")).toBe("https://beta.give.vn")
    expect(sanitizeDonorShareOrigin("HTTPS://BETA.GIVE.VN/donations/GVABCDEFG")).toBe("https://beta.give.vn")
    expect(sanitizeDonorShareOrigin("https://staging.beta.give.vn")).toBe("https://staging.beta.give.vn")
  })

  it("falls back strictly to https://give.vn for untrusted, preview, non-HTTPS, or malformed origins", () => {
    for (const candidate of [
      undefined,
      null,
      "",
      "   ",
      "http://give.vn",
      "http://beta.give.vn",
      "https://give.vn:8443",
      "https://user:pass@give.vn",
      "https://give-git-dev-metados.vercel.app",
      "https://evil-give.vn",
      "https://give.vn.evil.com",
      "https://evil.com",
      "http://localhost:3000",
      "javascript:alert(1)",
      "//evil.com",
    ]) {
      expect(sanitizeDonorShareOrigin(candidate), String(candidate)).toBe(CANONICAL_GIVE_ORIGIN)
    }
  })
})

describe("scrubCampaignTitleForShare (Give v105D, DOS/Give#1438)", () => {
  it("preserves clean Vietnamese titles, non-PII numbers, and unlabeled unformatted VND goals", () => {
    expect(scrubCampaignTitleForShare("  Bữa trưa cho em  ")).toBe("Bữa trưa cho em")
    expect(scrubCampaignTitleForShare("Xây cầu cho bản nhỏ 2026")).toBe("Xây cầu cho bản nhỏ 2026")
    expect(scrubCampaignTitleForShare("Gây quỹ 150000000 đồng xây cầu")).toBe("Gây quỹ 150000000 đồng xây cầu")
    expect(detectTextPiiKinds(scrubCampaignTitleForShare("Gây quỹ 150000000 đồng xây cầu"))).toEqual([])
  })

  it("scrubs accidental phones, landlines, emails, CCCD, bank accounts, and GV receipt codes", () => {
    const dirtyTitle =
      "Bữa trưa cho em - SĐT 0912345678, (024) 3812 3456, donor@example.com, CCCD 001203045678, STK 19034567890123, GVABCDEFG"
    const clean = scrubCampaignTitleForShare(dirtyTitle)

    expect(clean).toBe("Bữa trưa cho em")
    expect(clean).not.toContain("0912345678")
    expect(clean).not.toContain("3812")
    expect(clean).not.toContain("donor@example.com")
    expect(clean).not.toContain("001203045678")
    expect(clean).not.toContain("19034567890123")
    expect(clean).not.toContain("GVABCDEFG")
    expect(clean).not.toContain("****")
    expect(detectTextPiiKinds(clean)).toEqual([])
  })

  it("scrubs grouped CCCD, international phones, pledge codes, demo codes, and empty brackets", () => {
    const clean = scrubCampaignTitleForShare("Hỗ trợ +84 987 654 321 0012 0304 5678 GVBK2345 GV-DEMO-AB12")
    expect(clean).toBe("Hỗ trợ")
    expect(detectTextPiiKinds(clean)).toEqual([])

    expect(scrubCampaignTitleForShare("Bữa trưa cho em (0912345678)")).toBe("Bữa trưa cho em")
    expect(scrubCampaignTitleForShare("Bữa trưa cho em [donor@example.com]")).toBe("Bữa trưa cho em")
  })

  it("scrubs zero-width obfuscated PII, 17-20 digit accounts, slash-preceded PII, and no-diacritic account labels", () => {
    expect(scrubCampaignTitleForShare("Hỗ trợ 0912\u200B345\u200B678")).toBe("Hỗ trợ")
    expect(scrubCampaignTitleForShare("Hỗ trợ GV\u200BABCDEFG a\u200B@b.com")).toBe("Hỗ trợ")
    expect(scrubCampaignTitleForShare("Hỗ trợ 123456789012345678")).toBe("Hỗ trợ")
    expect(scrubCampaignTitleForShare("Hỗ trợ/001203045678")).toBe("Hỗ trợ")
    expect(scrubCampaignTitleForShare("Hỗ trợ/19034567890123")).toBe("Hỗ trợ")
    expect(scrubCampaignTitleForShare("Hỗ trợ so tai khoan 19034567")).toBe("Hỗ trợ")
    expect(scrubCampaignTitleForShare("Hỗ trợ STK=19034567")).toBe("Hỗ trợ")
  })

  it("handles pathological long separator/email inputs in linear time without ReDoS", () => {
    const start = Date.now()
    scrubCampaignTitleForShare(`${"a".repeat(20_000)}@`)
    scrubCampaignTitleForShare(`${"-".repeat(20_000)}x`)
    expect(Date.now() - start).toBeLessThan(500)
  })

  it("returns empty string when the entire title consists only of PII", () => {
    expect(scrubCampaignTitleForShare("0912345678")).toBe("")
    expect(scrubCampaignTitleForShare("test@example.com")).toBe("")
    expect(scrubCampaignTitleForShare("   ")).toBe("")
  })
})

describe("buildDonorShareCaption (Give v105D, DOS/Give#1438)", () => {
  it("builds a warm plain-Vietnamese caption for a give campaign with public URL, 0% fee line, and checker link", () => {
    const caption = buildDonorShareCaption({
      campaignTitle: "Bữa trưa cho em",
      campaignSlug: "nuoi-em",
      campaignType: "give",
      origin: "https://give.vn",
    })

    expect(caption).not.toBeNull()
    expect(caption).toContain('Mình vừa ủng hộ chiến dịch "Bữa trưa cho em" trên Give')
    expect(caption).toContain("https://give.vn/chien-dich/nuoi-em")
    expect(caption).toContain(DONOR_CAPTION_TRUST_LINE)
    expect(caption).toContain(DONOR_CAPTION_VERIFY_LINE)
    expect(caption).not.toContain("\u2014")
    expect(caption).not.toContain("/donations")
    expect(caption).not.toContain("/sao-ke")
    expect(caption).not.toMatch(/GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,}/i)
    expect(detectTextPiiKinds(caption!)).toEqual([])
  })

  it("differentiates back campaigns cleanly from give campaigns", () => {
    const giveCaption = buildDonorShareCaption({
      campaignTitle: "Bữa trưa cho em",
      campaignSlug: "nuoi-em",
      campaignType: "give",
    })
    const backCaption = buildDonorShareCaption({
      campaignTitle: "Đèn gỗ thủ công",
      campaignSlug: "den-go",
      campaignType: "back",
    })

    expect(giveCaption).not.toBeNull()
    expect(backCaption).not.toBeNull()
    expect(giveCaption).toContain("ủng hộ chiến dịch")
    expect(backCaption).toContain('đồng hành cùng dự án "Đèn gỗ thủ công" trên Give')
    expect(backCaption).toContain("https://give.vn/chien-dich/den-go")
    expect(backCaption).toContain(DONOR_CAPTION_TRUST_LINE)
    expect(backCaption).toContain(DONOR_CAPTION_VERIFY_LINE)
    expect(backCaption).not.toContain("\u2014")
    expect(detectTextPiiKinds(backCaption!)).toEqual([])
  })

  it("sanitizes preview or untrusted origins to https://give.vn while preserving https://*.give.vn", () => {
    const fromPreview = buildDonorShareCaption({
      campaignTitle: "Bữa trưa cho em",
      campaignSlug: "nuoi-em",
      origin: "https://give-git-dev-metados.vercel.app",
    })
    expect(fromPreview).toContain("https://give.vn/chien-dich/nuoi-em")
    expect(fromPreview).not.toContain("vercel.app")

    const fromBeta = buildDonorShareCaption({
      campaignTitle: "Bữa trưa cho em",
      campaignSlug: "nuoi-em",
      origin: "https://beta.give.vn",
    })
    expect(fromBeta).toContain("https://beta.give.vn/chien-dich/nuoi-em")
  })

  it("falls back to a safe generic campaign reference if the title contained only PII", () => {
    const giveCaption = buildDonorShareCaption({
      campaignTitle: "0912345678 donor@example.com",
      campaignSlug: "nuoi-em",
      campaignType: "give",
    })
    expect(giveCaption).not.toBeNull()
    expect(giveCaption).toContain("Mình vừa ủng hộ một chiến dịch trên Give")
    expect(giveCaption).not.toContain("0912345678")
    expect(giveCaption).not.toContain("donor@example.com")
    expect(detectTextPiiKinds(giveCaption!)).toEqual([])

    const backCaption = buildDonorShareCaption({
      campaignTitle: "STK 19034567890123",
      campaignSlug: "den-go",
      campaignType: "back",
    })
    expect(backCaption).not.toBeNull()
    expect(backCaption).toContain("Mình vừa đồng hành cùng một dự án trên Give")
    expect(backCaption).not.toContain("19034567890123")
    expect(detectTextPiiKinds(backCaption!)).toEqual([])
  })

  it("fails closed (returns null) for blank titles, invalid slugs, or slugs embedding phone, CCCD, or account digits", () => {
    expect(buildDonorShareCaption({ campaignTitle: "   ", campaignSlug: "nuoi-em" })).toBeNull()

    for (const badSlug of [
      "",
      "Nuoi-Em",
      "../admin",
      "a/b",
      "nuoi em",
      "a".repeat(81),
      "ho-tro-0912345678",
      "ho-tro-001203045678",
      "ung-ho-19034567890123-abc12",
    ]) {
      expect(buildDonorShareCaption({ campaignTitle: "Bữa trưa cho em", campaignSlug: badSlug }), badSlug).toBeNull()
    }
  })
})
