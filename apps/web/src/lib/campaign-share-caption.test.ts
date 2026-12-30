import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import {
  buildCampaignShareCaption,
  CAMPAIGN_SHARE_CAPTION_CANONICAL_ORIGIN,
  CAMPAIGN_SHARE_CAPTION_COPY_LABEL,
  CAMPAIGN_SHARE_CAPTION_TOAST_LABEL,
  CAMPAIGN_SHARE_CAPTION_VERIFY_LINE,
  sanitizeCampaignShareOrigin,
  sanitizeCampaignShareSlug,
  scrubCampaignShareTitle,
} from "./campaign-share-caption"
import { SAMPLE_CAMPAIGNS } from "./demo-campaign"
import { detectTextPiiKinds } from "./pii-guard"

const BANNED_JARGON_PATTERNS: readonly RegExp[] = [
  /\bNAPAS\b/i,
  /\bBIN\b/,
  /DOSafe/i,
  /Tingee/i,
  /DOS\s*Claw/i,
  /\bAER\b/,
  /bốn mắt/i,
  /4 lớp/i,
  /gemini-/i,
  /Đăng nhập bằng DOS\.Me/i,
  /0%\s*giữ\s*(?:hộ\s*)?tiền/i,
  /\b(?:supabase|vercel|payos|prisma|graphql)\b/i,
]

const GV_CODE_RE = /(?<![\p{L}0-9])(?:GV-DEMO-[A-Z0-9]{2,12}|GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10})(?![\p{L}0-9])/iu

describe("campaign-share-caption module boundaries (Give v108C, DOS/Give#1470)", () => {
  it("stays strictly client-safe with zero server-only, Node, Supabase, or AI SDK imports", () => {
    const source = readFileSync(resolve(__dirname, "./campaign-share-caption.ts"), "utf8")
    expect(source).not.toMatch(
      /["']server-only["']|from\s+["']node:|from\s+["']@\/server\/|from\s+["']@\/lib\/supabase|from\s+["']ai["']/
    )
    expect(CAMPAIGN_SHARE_CAPTION_COPY_LABEL).toBe("Chép lời mời Zalo / FB")
    expect(CAMPAIGN_SHARE_CAPTION_TOAST_LABEL).toBe("lời mời gửi Zalo / Facebook")
    expect(CAMPAIGN_SHARE_CAPTION_VERIFY_LINE).toBe("Kiểm tra độ tin cậy tại give.vn/kiem-tra")
  })
})

describe("sanitizeCampaignShareOrigin (Give v108C, DOS/Give#1470)", () => {
  it("allows https://give.vn and valid non-PII https://*.give.vn origins, canonicalizing www.give.vn", () => {
    expect(sanitizeCampaignShareOrigin("https://give.vn")).toBe("https://give.vn")
    expect(sanitizeCampaignShareOrigin("https://give.vn/")).toBe("https://give.vn")
    expect(sanitizeCampaignShareOrigin("https://www.give.vn")).toBe("https://give.vn")
    expect(sanitizeCampaignShareOrigin("https://beta.give.vn")).toBe("https://beta.give.vn")
    expect(sanitizeCampaignShareOrigin("HTTPS://BETA.GIVE.VN/chien-dich/nuoi-em")).toBe("https://beta.give.vn")
    expect(sanitizeCampaignShareOrigin("https://staging.beta.give.vn")).toBe("https://staging.beta.give.vn")
  })

  it("rejects untrusted, preview, non-HTTPS, numeric/PII, GV-code, credentialed, or port-bearing origins", () => {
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
      "https://0912345678.give.vn",
      "https://090-123-4567.give.vn",
      "https://090.123.4567.give.vn",
      "https://sub-19034567890123.give.vn",
      "https://001203045678.give.vn",
      "https://gvabcdefg.give.vn",
      "https://gv23456789.give.vn",
      "https://gv-demo-ab12.give.vn",
    ]) {
      expect(sanitizeCampaignShareOrigin(candidate), String(candidate)).toBe(CAMPAIGN_SHARE_CAPTION_CANONICAL_ORIGIN)
    }
  })
})

describe("sanitizeCampaignShareSlug (Give v108C, DOS/Give#1470)", () => {
  it("accepts valid lowercase slugs including benign years, dates, and formatted VND tokens", () => {
    for (const valid of [
      "nuoc-sach-ban-may",
      "xay-truong-2026",
      "tet-2025-2026",
      "quy-150-000-000-dong",
      "xay-cau-2026-ab12c",
      "quyen-gop-05-09-2026-30-09-2026-ab1cd",
      "quyen-gop-05-09-2026-30-09-2026-7k3mz",
      "trao-qua-05-09-2026-10-suat-ab1cd",
      "dot-2-05-09-2026-30-09-2026-ab1cd",
      "su-kien-30-12-2026-7k3mz",
      "su-kien-2026-12-30-7k3mz",
    ]) {
      expect(sanitizeCampaignShareSlug(valid), valid).toBe(valid)
    }
  })

  it("fails closed (returns null) for malformed, overlong, PII-digit, or GV-code slugs", () => {
    for (const bad of [
      undefined,
      null,
      "",
      " ",
      " nuoi-em ",
      "Nuoi-Em",
      "../admin",
      "a/b",
      "nuoi em",
      "nuoi-em?ref=1",
      "a".repeat(81),
      "ho-tro-0912345678",
      "ho-tro-090-123-4567",
      "ho-tro-001203045678",
      "ung-ho-19034567890123-abc12",
      "stk-12345678",
      "ung-ho-gvabcdefg",
      "gv-demo-ab12",
      "xay-cau-gv23456789",
      "ho-tro-190345678901-dong-bao-mien-trung",
      "quy-190345678901-d-abc12",
      "quy-190345678901d",
      "ho-tro-09-12-2026-12",
      "ho-tro-09-12-2026-12-ab1cd",
      "ho-tro-09-12-2026-12-abcde",
      "ho-tro-09-12-1988-56-ab1cd",
      "ho-tro-09-12-2026-12-34",
      "ho-tro-09-12-2026-12-345-ab1cd",
      "ho-tro-09-12-2026-12345",
      "quyen-gop-84-9-12-1990-12-ab1cd",
      "quyen-gop-01-01-1990-1234-ab1cd",
      "quyen-gop-07-09-2001-1234-ab1cd",
      "quyen-gop-07-09-2001-1234-abcde",
      "quyen-gop-19-03-12-1990-456-789-ab1cd",
      "quyen-gop-19-2001-05-09-1234-ab1cd",
      "quyen-gop-05-09-2026-30-09-2026-12345",
      "ho-tro-99-99-2026-10-suat-ab1cd",
      "stk-05-09-2026-30-09-2026-ab1cd",
      "sdt-05-09-2026-10-suat-ab1cd",
      "lien-he-09-12-2026-10-em-lan",
    ]) {
      expect(sanitizeCampaignShareSlug(bad), String(bad)).toBeNull()
    }
  })
})

describe("scrubCampaignShareTitle (Give v108C, DOS/Give#1470)", () => {
  it("preserves clean Vietnamese diacritics, legitimate numbers, school classroom titles, and ordinary organizer names", () => {
    expect(scrubCampaignShareTitle("  Bữa cơm dinh dưỡng cho 120 em nhỏ Mường Tè  ")).toBe(
      "Bữa cơm dinh dưỡng cho 120 em nhỏ Mường Tè"
    )
    expect(scrubCampaignShareTitle("Xây cầu cho bản nhỏ 2026")).toBe("Xây cầu cho bản nhỏ 2026")
    expect(scrubCampaignShareTitle("Xây 4 lớp học vùng cao")).toBe("Xây 4 lớp học vùng cao")
    expect(scrubCampaignShareTitle("Xây 24 lớp học ở miền núi")).toBe("Xây 24 lớp học ở miền núi")
    expect(scrubCampaignShareTitle("Quỹ Bé BIN xây thư viện")).toBe("Quỹ Bé BIN xây thư viện")
    expect(scrubCampaignShareTitle("Đợt 2 - 30/12/2026 xây cầu")).toBe("Đợt 2 - 30/12/2026 xây cầu")
  })

  it("scrubs phones, fullwidth/zero-width/typographic-dash/emoji-bridged PII, grouped accounts, emails, CCCD, GV codes, raw URLs, and quoted vendor jargon", () => {
    const dirty =
      'Xây trường Bản Mây - SĐT 0912–345–678, (+84) 987 654 321, ０９１２３４５６７８, donor@example.com, CCCD 001203045678, STK 19034567890123, GV\u200BABCDEFG, GV–DEMO–AB12, https://evil.example/phish, T"in"gee NAPAS DOSafe'
    const clean = scrubCampaignShareTitle(dirty)

    expect(clean).toBe("Xây trường Bản Mây")
    expect(detectTextPiiKinds(clean)).toEqual([])
    expect(clean).not.toMatch(GV_CODE_RE)
    for (const pattern of BANNED_JARGON_PATTERNS) {
      expect(clean).not.toMatch(pattern)
    }

    // Regression matrix for typographic-dash CCCD/accounts, spaced/slashed/underscored/middotted
    // phones, bracketed +84/(0) phones, bank-prefixed/unlabeled grouped accounts, and emoji-bridged digits
    const bypassSamples = [
      "Xây trường CCCD 0012–0304–5678",
      "Xây trường STK 1903–4567–8901–23",
      "Xây trường 0012—0304—5678",
      "Xây trường 1903−4567−8901−23",
      "Xây trường SĐT 0912 - 345 - 678",
      "Xây trường SĐT 0912 – 345 – 678",
      "Xây trường 024 - 3812 - 3456",
      "Xây trường SĐT 0912/345/678",
      "Xây trường 0912_345_678",
      "Xây trường 0912,345,678",
      "Xây trường 0912·345·678",
      "Xây trường (+84) 912–345–678",
      "Xây trường [+84] 912–345–678",
      "Xây trường +84 (0) 912–345–678",
      "Xây trường (0) 912–345–678",
      "Xây trường (+84) 24 3812 3456",
      "Xây trường (+84) 28–3812–3456",
      "Xây trường VCB 1903 4567 8901 23",
      "Xây trường MB Bank 1903 4567 8901 23",
      "Xây trường 1903 4567 8901",
      "Xây trường 1903 4567 8901 23",
      "Xây trường 0912🌱345678",
      "Xây trường 0912\u200d🌱345678",
      "Xây trường 0912🌱345678📞0987🌱654321",
      "Xây trường GV–DEMO–AB12",
      'Xây trường T"in"gee',
    ]
    for (const sample of bypassSamples) {
      const scrubbed = scrubCampaignShareTitle(sample)
      expect(scrubbed, sample).toBe("Xây trường")
      expect(detectTextPiiKinds(scrubbed), sample).toEqual([])
      expect(scrubbed, sample).not.toMatch(GV_CODE_RE)
    }
  })

  it("handles pathological long inputs in linear time without ReDoS", () => {
    const start = Date.now()
    scrubCampaignShareTitle(`${"a".repeat(20_000)}@`)
    scrubCampaignShareTitle(`${"-".repeat(20_000)}x`)
    expect(Date.now() - start).toBeLessThan(500)
  })
})

describe("buildCampaignShareCaption (Give v108C, DOS/Give#1470)", () => {
  it("builds a warm 4-line plain-Vietnamese caption for a live give campaign with progress, 0% fee, direct account, /sao-ke, and /kiem-tra", () => {
    const caption = buildCampaignShareCaption({
      title: "Xây trường Bản Mây",
      slug: "xay-truong-ban-may",
      campaignType: "give",
      isDemo: false,
      goalVnd: 100_000_000,
      raisedVnd: 45_000_000,
      origin: "https://give.vn",
    })

    expect(caption).not.toBeNull()
    const lines = caption!.split("\n")
    expect(lines).toHaveLength(4)

    expect(lines[0]).toContain('Cùng chung tay ủng hộ chiến dịch "Xây trường Bản Mây" trên Give nhé!')
    expect(lines[0]).toContain("Đã nhận 45.000.000 ₫ / mục tiêu 100.000.000 ₫ · 45%")
    expect(lines[1]).toContain("0% phí nền tảng")
    expect(lines[1]).toContain("tài khoản riêng của chiến dịch")
    expect(lines[1]).toContain("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(lines[2]).toContain("https://give.vn/chien-dich/xay-truong-ban-may")
    expect(lines[3]).toBe(CAMPAIGN_SHARE_CAPTION_VERIFY_LINE)

    expect(caption).not.toContain("\u2014")
    expect(caption).not.toContain("\u00a0")
    expect(caption).not.toContain("Dự án mẫu")
    expect(caption).not.toMatch(GV_CODE_RE)
    expect(detectTextPiiKinds(caption!)).toEqual([])
    for (const pattern of BANNED_JARGON_PATTERNS) {
      expect(caption).not.toMatch(pattern)
    }
  })

  it("uses honest all-or-nothing reward crowdfunding copy for live back campaigns", () => {
    const caption = buildCampaignShareCaption({
      title: "Đèn gỗ thủ công Tây Nguyên",
      slug: "den-go-tay-nguyen",
      campaignType: "back",
      isDemo: false,
      goalVnd: 200_000_000,
      raisedVnd: 120_000_000,
      origin: "https://beta.give.vn",
    })

    expect(caption).not.toBeNull()
    const lines = caption!.split("\n")
    expect(lines).toHaveLength(4)

    expect(lines[0]).toContain('đồng hành cùng dự án "Đèn gỗ thủ công Tây Nguyên" trên Give nhé!')
    expect(lines[0]).toContain("Đã cam kết 120.000.000 ₫ / mục tiêu 200.000.000 ₫ · 60%")
    expect(lines[1]).toContain("0% phí nền tảng")
    expect(lines[1]).toContain("đạt 100% mục tiêu")
    expect(lines[1]).toContain("https://beta.give.vn/chien-dich/den-go-tay-nguyen/sao-ke")
    expect(lines[2]).toContain("https://beta.give.vn/chien-dich/den-go-tay-nguyen")
    expect(lines[3]).toBe(CAMPAIGN_SHARE_CAPTION_VERIFY_LINE)

    expect(detectTextPiiKinds(caption!)).toEqual([])
    expect(caption).not.toMatch(GV_CODE_RE)
    for (const pattern of BANNED_JARGON_PATTERNS) {
      expect(caption).not.toMatch(pattern)
    }
  })

  it("clearly labels interactive demos with (Dự án mẫu tham khảo), avoids duplicate demo suffixes, links only to /trai-nghiem/[slug], and discloses no real transfer", () => {
    for (const sample of SAMPLE_CAMPAIGNS) {
      const caption = buildCampaignShareCaption({
        title: sample.overview.title,
        slug: sample.overview.slug,
        campaignType: sample.overview.type,
        isDemo: true,
        goalVnd: sample.overview.goalVnd,
        raisedVnd: sample.overview.totalResourcesVnd,
        origin: "https://give.vn",
      })

      expect(caption, sample.overview.slug).not.toBeNull()
      const lines = caption!.split("\n")
      expect(lines, sample.overview.slug).toHaveLength(4)

      expect(lines[0], sample.overview.slug).toContain("(Dự án mẫu tham khảo)")
      expect(lines[0], sample.overview.slug).not.toContain("(Dự án mẫu) (Dự án mẫu tham khảo)")
      expect(lines[0], sample.overview.slug).toContain("Số liệu minh họa:")
      expect(lines[1], sample.overview.slug).toContain("0% phí nền tảng")
      expect(lines[1], sample.overview.slug).toContain("không phát sinh giao dịch thật")
      if (sample.overview.type === "back") {
        expect(lines[1], sample.overview.slug).toContain("đạt 100% mục tiêu")
      }
      expect(lines[2], sample.overview.slug).toBe(
        `Trải nghiệm dự án mẫu: https://give.vn/trai-nghiem/${sample.overview.slug}`
      )
      expect(lines[3], sample.overview.slug).toBe(CAMPAIGN_SHARE_CAPTION_VERIFY_LINE)

      expect(caption, sample.overview.slug).not.toContain("/chien-dich/")
      expect(caption, sample.overview.slug).not.toContain("/sao-ke")
      expect(caption, sample.overview.slug).not.toMatch(GV_CODE_RE)
      expect(detectTextPiiKinds(caption!), sample.overview.slug).toEqual([])
      for (const pattern of BANNED_JARGON_PATTERNS) {
        expect(caption, sample.overview.slug).not.toMatch(pattern)
      }
    }
  })

  it("handles optional goalVnd and raisedVnd cleanly (omits zero, negative, NaN, Infinity, or out-of-range amounts)", () => {
    const goalOnly = buildCampaignShareCaption({
      title: "Bữa trưa cho em",
      slug: "bua-trua-cho-em",
      goalVnd: 50_000_000,
      raisedVnd: 0,
    })
    expect(goalOnly!.split("\n")[0]).toContain("(Mục tiêu 50.000.000 ₫)")

    const raisedOnly = buildCampaignShareCaption({
      title: "Bữa trưa cho em",
      slug: "bua-trua-cho-em",
      goalVnd: null,
      raisedVnd: 12_500_000,
    })
    expect(raisedOnly!.split("\n")[0]).toContain("(Đã nhận 12.500.000 ₫)")

    const invalidNumbers = buildCampaignShareCaption({
      title: "Bữa trưa cho em",
      slug: "bua-trua-cho-em",
      goalVnd: Number.NaN,
      raisedVnd: -500_000,
    })
    expect(invalidNumbers!.split("\n")[0]).toBe('Cùng chung tay ủng hộ chiến dịch "Bữa trưa cho em" trên Give nhé!')

    const hugeNumbers = buildCampaignShareCaption({
      title: "Bữa trưa cho em",
      slug: "bua-trua-cho-em",
      goalVnd: Number.POSITIVE_INFINITY,
      raisedVnd: 9e18,
    })
    expect(hugeNumbers!.split("\n")[0]).toBe('Cùng chung tay ủng hộ chiến dịch "Bữa trưa cho em" trên Give nhé!')
  })

  it("falls back to safe generic wording when title contains only PII and sanitizes untrusted/preview origins", () => {
    const caption = buildCampaignShareCaption({
      title: "0912345678 donor@example.com STK 19034567890123 GVABCDEFG",
      slug: "xay-cau",
      campaignType: "give",
      origin: "https://give-git-dev-metados.vercel.app",
    })

    expect(caption).not.toBeNull()
    expect(caption!.split("\n")).toHaveLength(4)
    expect(caption).toContain("Cùng chung tay ủng hộ một chiến dịch thiện nguyện trên Give nhé!")
    expect(caption).toContain("https://give.vn/chien-dich/xay-cau")
    expect(caption).not.toContain("vercel.app")
    expect(caption).not.toContain("0912345678")
    expect(caption).not.toContain("donor@example.com")
    expect(caption).not.toContain("19034567890123")
    expect(caption).not.toContain("GVABCDEFG")
    expect(detectTextPiiKinds(caption!)).toEqual([])
  })

  it("fails closed (returns null) for blank titles or invalid / PII / GV slugs", () => {
    expect(buildCampaignShareCaption({ title: "   ", slug: "xay-cau" })).toBeNull()
    expect(buildCampaignShareCaption({ title: "Xây cầu", slug: "" })).toBeNull()
    expect(buildCampaignShareCaption({ title: "Xây cầu", slug: "../admin" })).toBeNull()
    expect(buildCampaignShareCaption({ title: "Xây cầu", slug: "ho-tro-0912345678" })).toBeNull()
    expect(buildCampaignShareCaption({ title: "Xây cầu", slug: "ung-ho-gvabcdefg" })).toBeNull()
    expect(buildCampaignShareCaption({ title: "Xây cầu", slug: "gv-demo-ab12" })).toBeNull()
  })

  it("accepts dated slugs end-to-end without false-positive URL drops while still scrubbing title PII (DOS/Give#1502)", () => {
    for (const slug of ["quyen-gop-05-09-2026-30-09-2026-ab1cd", "trao-qua-05-09-2026-10-suat-ab1cd"]) {
      const caption = buildCampaignShareCaption({
        title: "Trao quà vùng cao - SĐT 0912345678",
        slug,
        campaignType: "give",
        goalVnd: 100_000_000,
        raisedVnd: 40_000_000,
        origin: "https://give.vn",
      })

      expect(caption, slug).not.toBeNull()
      expect(caption, slug).toContain(`https://give.vn/chien-dich/${slug}`)
      expect(caption, slug).toContain(`https://give.vn/chien-dich/${slug}/sao-ke`)
      expect(caption, slug).toContain('"Trao quà vùng cao"')
      expect(caption, slug).not.toContain("0912345678")

      const withoutValidatedUrls = caption!
        .replaceAll(`https://give.vn/chien-dich/${slug}/sao-ke`, "https://give.vn")
        .replaceAll(`https://give.vn/chien-dich/${slug}`, "https://give.vn")
      expect(detectTextPiiKinds(withoutValidatedUrls), slug).toEqual([])
    }
  })

  it("omits the percentage only when showProgress is false (DOS/Give#1482)", () => {
    const base = { title: "Áo ấm cho em", slug: "ao-am-cho-em", goalVnd: 100_000_000, raisedVnd: 45_000_000 }
    for (const extra of [{}, { isDemo: true }, { campaignType: "back" as const }]) {
      expect(buildCampaignShareCaption({ ...base, ...extra })).toContain("· 45%)")
      expect(buildCampaignShareCaption({ ...base, ...extra, showProgress: true })).toContain("· 45%)")
      const hidden = buildCampaignShareCaption({ ...base, ...extra, showProgress: false })
      expect(hidden).toContain("/ mục tiêu 100.000.000 ₫)")
      expect(hidden).not.toContain("45%")
    }
  })
})

describe("scrubCampaignShareTitle emoji- and keycap-split numbers (DOS/Give#1482)", () => {
  it.each([
    ["keycap phone", "Áo ấm cho em 0️⃣9️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣8️⃣"],
    ["spaced-emoji phone", "Áo ấm cho em 0912 🌱 345 678"],
    ["typographic-dash emoji phone", "Áo ấm cho em 0912\u2013🌱\u2013345\u2013678"],
  ])("removes a %s and keeps the rest of the title", (_label, title) => {
    expect(scrubCampaignShareTitle(title)).toBe("Áo ấm cho em")
  })

  it("keeps an unrelated number before the phone and no part of the phone", () => {
    expect(scrubCampaignShareTitle("Tết 2026 🌱 0912 🌱 345 678")).toMatch(/^Tết 2026(?: 🌱)?$/u)
    expect(scrubCampaignShareTitle("Tặng 100 🌱 0912 🌱 345 678")).toMatch(/^Tặng 100(?: 🌱)?$/u)
  })

  it("keeps date ranges next to an emoji", () => {
    const title = "Tết 2026 🌸 100 phần quà (01.01\u201315.01.2026)"
    expect(scrubCampaignShareTitle(title)).toBe(title)
  })

  it("keeps emojis, dates, and amounts in titles without PII", () => {
    for (const title of [
      "Tết 🌸 2026 cho 100 em nhỏ",
      "Áo ấm 🌱 08.03.2026 🌸 20.10.2026",
      "Góp 50.000.000 đ 🌱 cho 200 em",
    ]) {
      expect(scrubCampaignShareTitle(title)).toBe(title)
    }
  })

  it("stays linear-time on long digit and emoji runs", () => {
    const start = performance.now()
    scrubCampaignShareTitle("1".repeat(2_000))
    scrubCampaignShareTitle(`0912345678 ${"1🌱".repeat(600)}`)
    scrubCampaignShareTitle(`0912345678 ${"1 – ".repeat(480)}`)
    expect(performance.now() - start).toBeLessThan(1_000)
  })
})
