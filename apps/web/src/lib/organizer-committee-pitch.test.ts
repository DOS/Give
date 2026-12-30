import { describe, expect, it } from "vitest"

import {
  buildOrganizerCommitteePitch,
  ORGANIZER_COMMITTEE_PITCH_CANONICAL_ORIGIN,
  ORGANIZER_COMMITTEE_PITCH_COPY_LABEL,
  ORGANIZER_COMMITTEE_PITCH_TOAST_LABEL,
  sanitizeOrganizerCommitteeOrigin,
} from "./organizer-committee-pitch"
import { detectTextPiiKinds } from "./pii-guard"

const BANNED_JARGON =
  /\b(?:NAPAS|BIN|DOSafe|Tingee|DOS\s*Claw|AER|PayOS|Supabase|Vercel)\b|bốn mắt|4 lớp|gemini-|Đăng nhập bằng DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền|zero-custody/i

const FABRICATED_TAX_CLAIMS = /\b20%\b|thuế\s*TNDN|khấu\s*trừ\s*thuế|giảm\s*thuế|miễn\s*thuế|ưu\s*đãi\s*thuế|TT\s*96/i

describe("sanitizeOrganizerCommitteeOrigin (Give v108D, DOS/Give#1471)", () => {
  it("accepts canonical https://give.vn, canonicalizes https://www.give.vn, and permits clean https://*.give.vn hosts", () => {
    expect(sanitizeOrganizerCommitteeOrigin()).toBe(ORGANIZER_COMMITTEE_PITCH_CANONICAL_ORIGIN)
    expect(sanitizeOrganizerCommitteeOrigin(null)).toBe(ORGANIZER_COMMITTEE_PITCH_CANONICAL_ORIGIN)
    expect(sanitizeOrganizerCommitteeOrigin("")).toBe(ORGANIZER_COMMITTEE_PITCH_CANONICAL_ORIGIN)
    expect(sanitizeOrganizerCommitteeOrigin("   ")).toBe(ORGANIZER_COMMITTEE_PITCH_CANONICAL_ORIGIN)
    expect(sanitizeOrganizerCommitteeOrigin("https://give.vn")).toBe("https://give.vn")
    expect(sanitizeOrganizerCommitteeOrigin("https://give.vn/don-vi-to-chuc?foo=1#bar")).toBe("https://give.vn")
    expect(sanitizeOrganizerCommitteeOrigin("https://give.vn:443")).toBe("https://give.vn")
    expect(sanitizeOrganizerCommitteeOrigin("https://WWW.GIVE.VN/")).toBe("https://give.vn")
    expect(sanitizeOrganizerCommitteeOrigin("https://beta.give.vn")).toBe("https://beta.give.vn")
    expect(sanitizeOrganizerCommitteeOrigin("https://sub.beta.give.vn/path")).toBe("https://sub.beta.give.vn")
  })

  it("rejects non-HTTPS, credentials, custom ports, localhost, Vercel previews, third-party domains, numeric PII subdomains, and GV receipt/demo subdomains", () => {
    const rejectedOrigins = [
      "http://give.vn",
      "http://beta.give.vn",
      "http://localhost:3000",
      "https://localhost:3000",
      "https://give.vn:8443",
      "https://user:pass@give.vn",
      "https://user@give.vn",
      "https://:pass@give.vn",
      "https://[::1]",
      "https://give.vn.",
      "https://beta.give.vn.",
      "https://xn--gve-uma.give.vn",
      "https://tiếngviệt.give.vn",
      `https://${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(63)}.give.vn`,
      "https://give-git-dev-metados.vercel.app",
      "https://evil.com",
      "https://give.vn.evil.com",
      "https://notgive.vn",
      "javascript:alert(1)",
      "data:text/html,hi",
      "not-a-url",
      // Numeric PII-like subdomains (8+ digits contiguous or split)
      "https://0901234567.give.vn",
      "https://090-123-4567.give.vn",
      "https://090.123.4567.give.vn",
      "https://19034567890123.give.vn",
      "https://sub-001203045678.give.vn",
      "https://a1234.b5678.give.vn",
      // GV receipt / demo code subdomains
      "https://gva7k3m9p.give.vn",
      "https://gv-demo-ab12.give.vn",
      "https://pay-gv7k2m9qp.give.vn",
    ]

    for (const candidate of rejectedOrigins) {
      expect(sanitizeOrganizerCommitteeOrigin(candidate), candidate).toBe(ORGANIZER_COMMITTEE_PITCH_CANONICAL_ORIGIN)
    }
  })
})

describe("buildOrganizerCommitteePitch (Give v108D, DOS/Give#1471)", () => {
  it("builds a crisp 6-line plain-Vietnamese decision brief with all required points, valid canonical URLs, zero PII, zero vendor jargon, and strict #1208 legal neutrality", () => {
    const pitch = buildOrganizerCommitteePitch()
    const lines = pitch.split("\n")

    expect(lines).toHaveLength(6)
    expect(pitch).toContain("Ban điều hành")
    expect(pitch).toContain("0% phí nền tảng")
    expect(pitch).toContain("tài khoản ngân hàng của chiến dịch")
    expect(pitch).toContain("Give không giữ tiền hộ")
    expect(pitch).toContain("< 60 giây")
    expect(pitch).toContain("47 ngân hàng Việt Nam")
    expect(pitch).toContain("Nghị định 93/2021")
    expect(pitch).toContain("https://give.vn/nghi-dinh-93")
    expect(pitch).toContain("https://give.vn/kiem-tra")
    expect(pitch).toContain("https://give.vn/trai-nghiem")
    expect(pitch).toContain("https://give.vn/tao-chien-dich")
    expect(pitch).toContain("5 phút")
    expect(pitch).toContain("không phải cam kết pháp lý ràng buộc")

    // Decree 13 zero-PII, plain-language zero jargon, zero em dash, and #1208 tax neutrality invariants
    expect(detectTextPiiKinds(pitch)).toEqual([])
    expect(pitch).not.toContain("\u2014")
    expect(pitch).not.toMatch(BANNED_JARGON)
    expect(pitch).not.toMatch(FABRICATED_TAX_CLAIMS)
    expect(pitch).not.toMatch(/[<>](?=\w)/)
  })

  it("supports truthful Safe Mode when realtimeEnabled is false without claiming < 60 giây", () => {
    const safePitch = buildOrganizerCommitteePitch({ realtimeEnabled: false })
    const lines = safePitch.split("\n")

    expect(lines).toHaveLength(6)
    expect(safePitch).toContain("0% phí nền tảng")
    expect(safePitch).toContain("47 ngân hàng Việt Nam")
    expect(safePitch).not.toContain("< 60 giây")
    expect(safePitch).not.toContain("dưới 60 giây")
    expect(safePitch).toContain("https://give.vn/nghi-dinh-93")
    expect(safePitch).toContain("https://give.vn/kiem-tra")
    expect(safePitch).toContain("https://give.vn/trai-nghiem")
    expect(safePitch).toContain("https://give.vn/tao-chien-dich")
    expect(detectTextPiiKinds(safePitch)).toEqual([])
    expect(safePitch).not.toMatch(BANNED_JARGON)
    expect(safePitch).not.toMatch(FABRICATED_TAX_CLAIMS)
  })

  it("propagates safe https://*.give.vn origins to all 4 public links and falls back to https://give.vn for unsafe origins", () => {
    const betaPitch = buildOrganizerCommitteePitch({ origin: "https://beta.give.vn" })
    expect(betaPitch).toContain("https://beta.give.vn/nghi-dinh-93")
    expect(betaPitch).toContain("https://beta.give.vn/kiem-tra")
    expect(betaPitch).toContain("https://beta.give.vn/trai-nghiem")
    expect(betaPitch).toContain("https://beta.give.vn/tao-chien-dich")
    expect(detectTextPiiKinds(betaPitch)).toEqual([])

    const evilPitch = buildOrganizerCommitteePitch({ origin: "https://0901234567.give.vn" })
    expect(evilPitch).not.toContain("0901234567")
    expect(evilPitch).toContain("https://give.vn/nghi-dinh-93")
    expect(evilPitch).toContain("https://give.vn/tao-chien-dich")
    expect(detectTextPiiKinds(evilPitch)).toEqual([])
  })

  it("exports exact plain-Vietnamese button and toast labels", () => {
    expect(ORGANIZER_COMMITTEE_PITCH_COPY_LABEL).toBe("Chép tóm tắt gửi Ban điều hành / CLB")
    expect(ORGANIZER_COMMITTEE_PITCH_TOAST_LABEL).toBe("tóm tắt gửi Ban điều hành / CLB")
  })
})
