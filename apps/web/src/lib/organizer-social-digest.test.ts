import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import type { CampaignStatus } from "./campaigns"
import {
  buildOrganizerSocialDigest,
  DIGEST_CHECKER_CTA_LINE,
  DIGEST_DEFAULT_ORIGIN,
  DIGEST_ZERO_FEE_LABEL,
  isOrganizerSocialDigestEligible,
  ORGANIZER_SOCIAL_DIGEST_ELIGIBLE_STATUSES,
  ORGANIZER_SOCIAL_DIGEST_STYLES,
  sanitizeDigestOrigin,
  scrubDigestTitle,
  type OrganizerSocialDigestInput,
} from "./organizer-social-digest"
import { detectTextPiiKinds } from "./pii-guard"

function normalizeSpaces(text: string): string {
  return text.replace(/\u00a0/g, " ")
}

function sampleGiveInput(overrides: Partial<OrganizerSocialDigestInput> = {}): OrganizerSocialDigestInput {
  return {
    title: "Xây điểm trường mầm non Bản Mây",
    slug: "xay-truong-ban-may",
    type: "give",
    status: "live",
    raisedVnd: 125_500_000,
    goalVnd: 250_000_000,
    supportersCount: 142,
    disbursedVnd: 45_000_000,
    origin: "https://give.vn",
    ...overrides,
  }
}

describe("organizer-social-digest (Give v104E — DOS/Give#1428)", () => {
  it("stays strictly browser-local with zero server-only, Supabase, or AI SDK imports", () => {
    const source = readFileSync(resolve(__dirname, "./organizer-social-digest.ts"), "utf8")
    expect(source).not.toMatch(/^import\s.*(?:server-only|@\/server\/|@supabase|ai-sdk|@ai-sdk|createGateway)/m)
    expect(ORGANIZER_SOCIAL_DIGEST_STYLES.map((s) => s.id)).toEqual(["zalo", "facebook"])
    expect(ORGANIZER_SOCIAL_DIGEST_ELIGIBLE_STATUSES).toEqual(["live", "settling", "succeeded", "closed"])
  })

  it("formats crisp 4–5 line Zalo digest and full structured Facebook digest for verified live give campaigns", () => {
    const input = sampleGiveInput()

    const zalo = normalizeSpaces(buildOrganizerSocialDigest(input, "zalo"))
    const zaloLines = zalo.split("\n")
    expect(zaloLines.length).toBe(5)
    expect(zalo).toContain("[Cập nhật tiến độ] Xây điểm trường mầm non Bản Mây")
    expect(zalo).toContain("Đã nhận đối chiếu sao kê: 125.500.000 ₫ / 250.000.000 ₫ (50%) · 142 lượt ủng hộ")
    expect(zalo).toContain("Đã chi theo sao kê: 45.000.000 ₫")
    expect(zalo).not.toContain("kèm chứng từ")
    expect(zalo).toContain(DIGEST_ZERO_FEE_LABEL)
    expect(zalo).toContain("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(zalo).toContain(DIGEST_CHECKER_CTA_LINE)
    expect(detectTextPiiKinds(zalo)).toEqual([])

    const facebook = normalizeSpaces(buildOrganizerSocialDigest(input, "facebook"))
    expect(facebook).toContain("[Cập nhật tiến độ] Xây điểm trường mầm non Bản Mây")
    expect(facebook).toContain("Đã nhận đối chiếu sao kê ngân hàng: 125.500.000 ₫ / 250.000.000 ₫ (50%)")
    expect(facebook).toContain("142 lượt ủng hộ")
    expect(facebook).toContain("- Đã chi theo sao kê: 45.000.000 ₫")
    expect(facebook).not.toContain("kèm chứng từ")
    expect(facebook).toContain(DIGEST_ZERO_FEE_LABEL)
    expect(facebook).toContain("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(facebook).toContain("https://give.vn/chien-dich/xay-truong-ban-may")
    expect(facebook).toContain(DIGEST_CHECKER_CTA_LINE)
    expect(detectTextPiiKinds(facebook)).toEqual([])

    // Without disbursed amount, Zalo compresses cleanly to 4 lines and omits outflow line
    const noDisbursedZalo = normalizeSpaces(buildOrganizerSocialDigest(sampleGiveInput({ disbursedVnd: 0 }), "zalo"))
    expect(noDisbursedZalo.split("\n")).toHaveLength(4)
    expect(noDisbursedZalo).not.toContain("Đã chi theo sao kê")

    const nullDisbursedFb = normalizeSpaces(
      buildOrganizerSocialDigest(sampleGiveInput({ disbursedVnd: null }), "facebook")
    )
    expect(nullDisbursedFb).not.toContain("Đã chi theo sao kê")
  })

  it("discloses unexplained outflows honestly when unexplainedOutVnd or unexplainedOutCount is > 0", () => {
    const withUnexplainedVnd = sampleGiveInput({
      disbursedVnd: 45_000_000,
      unexplainedOutVnd: 15_000_000,
      unexplainedOutCount: 2,
    })

    const zalo = normalizeSpaces(buildOrganizerSocialDigest(withUnexplainedVnd, "zalo"))
    expect(zalo).toContain("Đã chi theo sao kê: 45.000.000 ₫ (trong đó 15.000.000 ₫ chưa giải trình)")
    expect(zalo).not.toContain("kèm chứng từ")
    expect(detectTextPiiKinds(zalo)).toEqual([])

    const facebook = normalizeSpaces(buildOrganizerSocialDigest(withUnexplainedVnd, "facebook"))
    expect(facebook).toContain("- Đã chi theo sao kê: 45.000.000 ₫ (trong đó 15.000.000 ₫ chưa giải trình)")
    expect(facebook).not.toContain("kèm chứng từ")
    expect(detectTextPiiKinds(facebook)).toEqual([])

    const withUnexplainedCountOnly = sampleGiveInput({
      disbursedVnd: 45_000_000,
      unexplainedOutVnd: null,
      unexplainedOutCount: 3,
    })
    const zaloCount = normalizeSpaces(buildOrganizerSocialDigest(withUnexplainedCountOnly, "zalo"))
    expect(zaloCount).toContain("Đã chi theo sao kê: 45.000.000 ₫ (trong đó 3 khoản chưa giải trình)")
    expect(detectTextPiiKinds(zaloCount)).toEqual([])
  })

  it("distinguishes back pledged progress and 0 VND give campaigns honestly without claiming bank-reconciled inflows", () => {
    const backInput = sampleGiveInput({
      title: "Kỳ Sử Đại Việt — Phim hoạt hình lịch sử",
      slug: "ky-su-dai-viet",
      type: "back",
      status: "live",
      raisedVnd: 180_000_000,
      goalVnd: 200_000_000,
      supportersCount: 95,
      disbursedVnd: null,
    })

    const backZalo = normalizeSpaces(buildOrganizerSocialDigest(backInput, "zalo"))
    expect(backZalo).toContain("Đã cam kết công khai: 180.000.000 ₫ / 200.000.000 ₫ (90%) · 95 người đồng hành")
    expect(backZalo).not.toContain("đối chiếu sao kê ngân hàng")
    expect(backZalo).not.toContain("Đã nhận đối chiếu sao kê")
    expect(backZalo).toContain("https://give.vn/chien-dich/ky-su-dai-viet/sao-ke")
    expect(backZalo).toContain(DIGEST_CHECKER_CTA_LINE)
    expect(detectTextPiiKinds(backZalo)).toEqual([])

    const backFacebook = normalizeSpaces(buildOrganizerSocialDigest(backInput, "facebook"))
    expect(backFacebook).toContain("Tiến độ cam kết công khai: 180.000.000 ₫ / 200.000.000 ₫ (90%)")
    expect(backFacebook).toContain("95 người đồng hành")
    expect(backFacebook).not.toContain("đối chiếu sao kê ngân hàng")
    expect(backFacebook).toContain(DIGEST_ZERO_FEE_LABEL)
    expect(detectTextPiiKinds(backFacebook)).toEqual([])

    // 0 VND give campaign does NOT claim bank-reconciled inflows
    const zeroGiveZalo = normalizeSpaces(
      buildOrganizerSocialDigest(sampleGiveInput({ raisedVnd: 0, supportersCount: 0, disbursedVnd: 0 }), "zalo")
    )
    expect(zeroGiveZalo).toContain("Đã ghi nhận công khai: 0 ₫ / 250.000.000 ₫ (0%)")
    expect(zeroGiveZalo).not.toContain("Đã nhận đối chiếu sao kê")
    expect(zeroGiveZalo).not.toContain("lượt ủng hộ")
    expect(detectTextPiiKinds(zeroGiveZalo)).toEqual([])

    const zeroGiveFb = normalizeSpaces(
      buildOrganizerSocialDigest(sampleGiveInput({ raisedVnd: 0, supportersCount: 0, disbursedVnd: 0 }), "facebook")
    )
    expect(zeroGiveFb).toContain("Đã ghi nhận trên sổ cái công khai: 0 ₫ / 250.000.000 ₫ (0%)")
    expect(zeroGiveFb).not.toContain("Đã nhận đối chiếu sao kê ngân hàng")
    expect(detectTextPiiKinds(zeroGiveFb)).toEqual([])
  })

  it("omits totals honestly when raisedVnd/goalVnd/supportersCount/disbursedVnd are null or non-finite (never fabricates 0 ₫)", () => {
    const missingTotalsInput = sampleGiveInput({
      raisedVnd: null,
      goalVnd: 250_000_000,
      supportersCount: null,
      disbursedVnd: null,
    })

    const zalo = normalizeSpaces(buildOrganizerSocialDigest(missingTotalsInput, "zalo"))
    expect(zalo).not.toMatch(/(?<!\d)0 ₫/)
    expect(zalo).not.toContain("Đã nhận")
    expect(zalo).toContain("Mục tiêu công khai: 250.000.000 ₫")
    expect(zalo).toContain("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(zalo).toContain(DIGEST_CHECKER_CTA_LINE)
    expect(detectTextPiiKinds(zalo)).toEqual([])

    const facebook = normalizeSpaces(buildOrganizerSocialDigest(missingTotalsInput, "facebook"))
    expect(facebook).not.toMatch(/(?<!\d)0 ₫/)
    expect(facebook).not.toContain("Đã nhận")
    expect(facebook).toContain("Mục tiêu công khai: 250.000.000 ₫")
    expect(detectTextPiiKinds(facebook)).toEqual([])

    // All metrics null / NaN / negative
    const allMissing = sampleGiveInput({
      raisedVnd: Number.NaN,
      goalVnd: null,
      supportersCount: -5,
      disbursedVnd: Number.POSITIVE_INFINITY,
    })
    const zaloAllMissing = normalizeSpaces(buildOrganizerSocialDigest(allMissing, "zalo"))
    expect(zaloAllMissing).not.toContain("₫")
    expect(zaloAllMissing).toContain("đang được cập nhật trực tiếp trên Give.vn")
    expect(zaloAllMissing).toContain("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(detectTextPiiKinds(zaloAllMissing)).toEqual([])

    const fbAllMissing = normalizeSpaces(buildOrganizerSocialDigest(allMissing, "facebook"))
    expect(fbAllMissing).not.toContain("₫")
    expect(fbAllMissing).toContain("cập nhật trực tiếp trên trang sao kê Give.vn")
    expect(detectTextPiiKinds(fbAllMissing)).toEqual([])
  })

  it("adapts heading tags cleanly for live, settling, succeeded, and closed campaigns", () => {
    expect(buildOrganizerSocialDigest(sampleGiveInput({ status: "live" }), "zalo")).toContain("[Cập nhật tiến độ]")
    expect(buildOrganizerSocialDigest(sampleGiveInput({ status: "settling" }), "zalo")).toContain(
      "[Cập nhật tất toán & giải ngân]"
    )
    expect(buildOrganizerSocialDigest(sampleGiveInput({ status: "succeeded" }), "zalo")).toContain(
      "[Cập nhật kết quả chiến dịch]"
    )
    expect(buildOrganizerSocialDigest(sampleGiveInput({ status: "closed" }), "zalo")).toContain(
      "[Tổng kết & đối chiếu sao kê]"
    )

    const settlingFb = buildOrganizerSocialDigest(sampleGiveInput({ status: "settling" }), "facebook")
    expect(settlingFb).toContain("tất toán và hoàn thiện giải ngân")

    const closedFb = buildOrganizerSocialDigest(sampleGiveInput({ status: "closed" }), "facebook")
    expect(closedFb).toContain("tiếp tục được công khai minh bạch")
  })

  it("enforces strict Decree 13 zero-PII scrubbing across phones, landlines, emails, CCCD/CMND, bank accounts, and URLs", () => {
    const piiPayloads = [
      "Hỗ trợ bé An - LH 0912345678 hoặc +84 987 654 321",
      "Quỹ miền Trung STK 19034567890123 VCB 00110012345678901234",
      "Dự án cộng đồng (024) 3812 3456 email organizer@example.com",
      "Chiến dịch CCCD 001204009999 CMND 123456789 STK: 1903 4567 8901 23",
      "Ủng hộ https://user:secret@evil.example/0912345678?phone=0988777666",
      "0912345678",
      "Chiến dịch Tingee NAPAS DOSafe DOS Claw AER BIN gemini-2.5-pro",
    ]

    for (const dirtyTitle of piiPayloads) {
      const scrubbed = scrubDigestTitle(dirtyTitle)
      expect(detectTextPiiKinds(scrubbed), `scrubDigestTitle(${dirtyTitle})`).toEqual([])

      for (const style of ["zalo", "facebook"] as const) {
        const digest = buildOrganizerSocialDigest(
          sampleGiveInput({
            title: dirtyTitle,
            raisedVnd: 1_250_000_000,
            goalVnd: 2_500_000_000,
            disbursedVnd: 450_000_000,
          }),
          style
        )
        expect(detectTextPiiKinds(digest), `${style} digest for "${dirtyTitle}"`).toEqual([])
        expect(digest).not.toContain("0912345678")
        expect(digest).not.toContain("987 654 321")
        expect(digest).not.toContain("19034567890123")
        expect(digest).not.toContain("00110012345678901234")
        expect(digest).not.toContain("001204009999")
        expect(digest).not.toContain("organizer@example.com")
        expect(digest).not.toContain("secret@evil")
        expect(digest).not.toMatch(/\b(?:Tingee|NAPAS|DOSafe|DOS\s*Claw|AER|BIN|gemini-)\b/i)
      }
    }

    // Preserves legitimate campaign year ranges, ordinary Vietnamese words ("liên hệ", "tài khoản"), and formatted numbers
    expect(scrubDigestTitle("Học bổng vùng cao năm học 2026-2027")).toBe("Học bổng vùng cao năm học 2026-2027")
    expect(scrubDigestTitle("Kết nối liên hệ yêu thương")).toBe("Kết nối liên hệ yêu thương")
    expect(scrubDigestTitle("Hỗ trợ mở tài khoản học bổng")).toBe("Hỗ trợ mở tài khoản học bổng")
    expect(scrubDigestTitle("   ")).toBe("Chiến dịch minh bạch trên Give.vn")
  })

  it("sanitizes origin strictly to https://give.vn (allowing https://*.give.vn) and rejects preview/untrusted hosts", () => {
    expect(sanitizeDigestOrigin(undefined)).toBe(DIGEST_DEFAULT_ORIGIN)
    expect(sanitizeDigestOrigin("")).toBe(DIGEST_DEFAULT_ORIGIN)
    expect(sanitizeDigestOrigin("https://give.vn")).toBe("https://give.vn")
    expect(sanitizeDigestOrigin("https://www.give.vn/foo?bar=1")).toBe("https://give.vn")
    expect(sanitizeDigestOrigin("https://beta.give.vn")).toBe("https://beta.give.vn")
    expect(sanitizeDigestOrigin("http://give.vn")).toBe(DIGEST_DEFAULT_ORIGIN)
    expect(sanitizeDigestOrigin("http://localhost:3000")).toBe(DIGEST_DEFAULT_ORIGIN)
    expect(sanitizeDigestOrigin("https://give-git-dev-metados.vercel.app")).toBe(DIGEST_DEFAULT_ORIGIN)
    expect(sanitizeDigestOrigin("https://evil.example")).toBe(DIGEST_DEFAULT_ORIGIN)
    expect(sanitizeDigestOrigin("javascript:alert(1)")).toBe(DIGEST_DEFAULT_ORIGIN)

    const digestWithEvilOrigin = buildOrganizerSocialDigest(
      sampleGiveInput({ origin: "https://phishing.evil.example" }),
      "zalo"
    )
    expect(digestWithEvilOrigin).toContain("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(digestWithEvilOrigin).not.toContain("phishing.evil.example")

    const digestWithBetaOrigin = buildOrganizerSocialDigest(sampleGiveInput({ origin: "https://beta.give.vn" }), "zalo")
    expect(digestWithBetaOrigin).toContain("https://beta.give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(digestWithBetaOrigin).toContain(DIGEST_CHECKER_CTA_LINE)
  })

  it("gates eligibility strictly to live/settling/succeeded/closed statuses with valid slugs", () => {
    const allowed: CampaignStatus[] = ["live", "settling", "succeeded", "closed"]
    const blocked: CampaignStatus[] = [
      "draft",
      "in_review",
      "changes_requested",
      "approved",
      "failed",
      "suspended",
      "cancelled",
    ]

    for (const status of allowed) {
      expect(isOrganizerSocialDigestEligible(status, "xay-truong-ban-may"), status).toBe(true)
    }
    for (const status of blocked) {
      expect(isOrganizerSocialDigestEligible(status, "xay-truong-ban-may"), status).toBe(false)
    }

    expect(isOrganizerSocialDigestEligible("live", "")).toBe(false)
    expect(isOrganizerSocialDigestEligible("live", null)).toBe(false)
    expect(isOrganizerSocialDigestEligible("live", "../evil")).toBe(false)
    expect(isOrganizerSocialDigestEligible("live", "a".repeat(81))).toBe(false)
  })
})
