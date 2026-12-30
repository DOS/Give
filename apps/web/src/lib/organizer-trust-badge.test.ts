import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import {
  buildOrganizerTrustBadgeKit,
  escapeHtml,
  ORGANIZER_TRUST_BADGE_CANONICAL_ORIGIN,
  ORGANIZER_TRUST_BADGE_IFRAME_HEIGHT,
  organizerTrustBadgeEmbedPath,
  sanitizeTrustBadgeDisplayName,
  sanitizeTrustBadgeHandle,
  sanitizeTrustBadgeOrigin,
  scrubTrustBadgeDisplayName,
} from "./organizer-trust-badge"
import { detectTextPiiKinds } from "./pii-guard"

describe("organizer-trust-badge (Give v105C, DOS/Give#1437)", () => {
  it("stays strictly client-safe with zero server-only, Node, Supabase, or AI SDK imports", () => {
    const source = readFileSync(resolve(__dirname, "./organizer-trust-badge.ts"), "utf8")
    expect(source).not.toMatch(
      /["']server-only["']|from\s+["']node:|from\s+["']@\/server\/|from\s+["']@\/lib\/supabase|from\s+["']ai["']/
    )
  })

  it("builds all 4 snippets (including safe sandboxed websiteIframe) for a verified organizer with canonical https://give.vn URLs", () => {
    const kit = buildOrganizerTrustBadgeKit({
      handle: "quy-ban-may",
      displayName: "Quỹ Bản Mây",
      isVerified: true,
      origin: "https://give.vn",
    })

    expect(kit).not.toBeNull()
    expect(kit?.handle).toBe("quy-ban-may")
    expect(kit?.origin).toBe("https://give.vn")
    expect(kit?.profileUrl).toBe("https://give.vn/u/quy-ban-may")
    expect(kit?.reportUrl).toBe("https://give.vn/u/quy-ban-may/report")
    expect(kit?.embedUrl).toBe("https://give.vn/embed/ho-so/quy-ban-may")
    expect(organizerTrustBadgeEmbedPath("quy-ban-may")).toBe("/embed/ho-so/quy-ban-may")
    expect(kit?.socialBio).toBe(
      "Đã xác minh · Minh bạch 0% phí · Xem sao kê công khai tại https://give.vn/u/quy-ban-may"
    )
    expect(kit?.emailSignature).toBe(
      "Quỹ Bản Mây · Đã xác minh trên Give.vn · Hồ sơ thiện nguyện minh bạch 0% phí: https://give.vn/u/quy-ban-may/report"
    )
    expect(kit?.websiteHtml).toContain('href="https://give.vn/u/quy-ban-may"')
    expect(kit?.websiteHtml).toContain('target="_blank"')
    expect(kit?.websiteHtml).toContain('rel="noopener noreferrer"')
    expect(kit?.websiteHtml).toContain("Huy hiệu minh bạch Give.vn · Quỹ Bản Mây (Đã xác minh)")

    expect(kit?.websiteIframe).toBe(
      `<iframe src="https://give.vn/embed/ho-so/quy-ban-may" title="Huy hiệu minh bạch Give.vn · Quỹ Bản Mây" width="100%" height="${ORGANIZER_TRUST_BADGE_IFRAME_HEIGHT}" style="border:0;border-radius:6px" loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"></iframe>`
    )
    expect(kit?.websiteIframe).not.toContain("allow-same-origin")
    expect(kit?.websiteIframe).not.toContain("allow-forms")
    expect(kit?.websiteIframe).not.toContain("allow-top-navigation")
    expect(kit?.websiteIframe).not.toContain("overflow:hidden")
    expect(kit?.websiteIframe).not.toContain("scrolling=")

    expect(detectTextPiiKinds(kit!.socialBio)).toEqual([])
    expect(detectTextPiiKinds(kit!.emailSignature)).toEqual([])
    expect(detectTextPiiKinds(kit!.websiteHtml)).toEqual([])
    expect(detectTextPiiKinds(kit!.websiteIframe)).toEqual([])
  })

  it("never claims 'Đã xác minh' when isVerified is false or omitted", () => {
    const kit = buildOrganizerTrustBadgeKit({
      handle: "nhom-thien-nguyen-2026",
      displayName: "Nhóm Thiện Nguyện 2026",
      isVerified: false,
    })

    expect(kit).not.toBeNull()
    expect(kit?.socialBio).toBe("Minh bạch 0% phí · Xem sao kê công khai tại https://give.vn/u/nhom-thien-nguyen-2026")
    expect(kit?.emailSignature).toBe(
      "Nhóm Thiện Nguyện 2026 · Hồ sơ thiện nguyện minh bạch 0% phí: https://give.vn/u/nhom-thien-nguyen-2026/report"
    )
    expect(kit?.socialBio).not.toContain("Đã xác minh")
    expect(kit?.emailSignature).not.toContain("Đã xác minh")
    expect(kit?.websiteHtml).not.toContain("Đã xác minh")
    expect(kit?.websiteIframe).not.toContain("Đã xác minh")
    expect(sanitizeTrustBadgeDisplayName("Quỹ ABC (Đã xác minh)", false)).toBe("Quỹ ABC")
    expect(sanitizeTrustBadgeDisplayName("Quỹ ABC (da xac minh)", false)).toBe("Quỹ ABC")
    expect(sanitizeTrustBadgeDisplayName("Quỹ ABC (Đã xác minh)", true)).toBe("Quỹ ABC (Đã xác minh)")
  })

  it("strips spoofed 'Đã xác minh' claims from unverified displayName and preserves ordinary names like 'Quỹ Bé BIN'", () => {
    const spoofed = buildOrganizerTrustBadgeKit({
      handle: "quy-abc",
      displayName: "Quỹ ABC (Đã xác minh)",
      isVerified: false,
    })
    expect(spoofed?.displayName).toBe("Quỹ ABC")
    expect(spoofed?.badgeText).toBe("Huy hiệu minh bạch Give.vn · Quỹ ABC")
    expect(spoofed?.emailSignature).not.toContain("Đã xác minh")
    expect(spoofed?.websiteHtml).not.toContain("Đã xác minh")

    const binName = buildOrganizerTrustBadgeKit({
      handle: "quy-be-bin",
      displayName: "Quỹ Bé BIN",
      isVerified: false,
    })
    expect(binName?.displayName).toBe("Quỹ Bé BIN")
    expect(binName?.badgeText).toBe("Huy hiệu minh bạch Give.vn · Quỹ Bé BIN")
  })

  it("allows benign year and year-range handles while blocking PII digit runs", () => {
    expect(sanitizeTrustBadgeHandle("quy-hoc-bong-2025-2026")).toBe("quy-hoc-bong-2025-2026")
    expect(sanitizeTrustBadgeHandle("su-kien-2026-12-30")).toBe("su-kien-2026-12-30")
  })

  it.each([
    null,
    undefined,
    "",
    "   ",
    "ab",
    "a".repeat(41),
    "admin",
    "give",
    "report",
    "quy--ban-may",
    "-quy-ban-may",
    "quy-ban-may-",
    "quy ban may",
    "quy_ban_may",
    "../admin",
    "quy?x=1",
    'quy" onclick="alert(1)',
    "quy<script>alert(1)</script>",
    "0901234567",
    "001203045678",
    "stk-19034567890123",
    "quy-001203045678",
    "quy-19034567890123",
    "quy-02438123456",
    "190345678901234567",
    "1903-4567-8901-23",
    "quy-1903-4567-8901-23-2025-2026",
    "quy0901234567",
    "banmay19034567890123",
  ])("returns null for missing, invalid, reserved, malicious, or PII-bearing handle %j", (badHandle) => {
    expect(sanitizeTrustBadgeHandle(badHandle)).toBeNull()
    expect(
      buildOrganizerTrustBadgeKit({
        handle: badHandle,
        displayName: "Quỹ Bản Mây",
        isVerified: true,
      })
    ).toBeNull()
  })

  it("normalizes uppercase and outer whitespace on valid handles", () => {
    const kit = buildOrganizerTrustBadgeKit({
      handle: "  Quy-Ban-May  ",
      displayName: "Quỹ Bản Mây",
      isVerified: false,
    })

    expect(kit?.handle).toBe("quy-ban-may")
    expect(kit?.profileUrl).toBe("https://give.vn/u/quy-ban-may")
  })

  it.each([
    { input: undefined, expected: "https://give.vn" },
    { input: null, expected: "https://give.vn" },
    { input: "", expected: "https://give.vn" },
    { input: "https://give.vn", expected: "https://give.vn" },
    { input: "https://give.vn/foo?bar=1#baz", expected: "https://give.vn" },
    { input: "https://www.give.vn", expected: "https://give.vn" },
    { input: "https://beta.give.vn", expected: "https://beta.give.vn" },
    { input: "https://staging.give.vn/", expected: "https://staging.give.vn" },
    { input: "http://give.vn", expected: "https://give.vn" },
    { input: "http://beta.give.vn", expected: "https://give.vn" },
    { input: "http://localhost:3000", expected: "https://give.vn" },
    { input: "https://give-git-pr-metados.vercel.app", expected: "https://give.vn" },
    { input: "https://evil.com", expected: "https://give.vn" },
    { input: "https://give.vn.evil.com", expected: "https://give.vn" },
    { input: "https://evil-give.vn", expected: "https://give.vn" },
    { input: "https://user:pass@beta.give.vn", expected: "https://give.vn" },
    { input: "https://beta.give.vn:8443", expected: "https://give.vn" },
    { input: "https://gva7k3m9p.give.vn", expected: "https://give.vn" },
    { input: "https://gv-demo-2026.give.vn", expected: "https://give.vn" },
    { input: "javascript:alert(1)", expected: "https://give.vn" },
    { input: "data:text/html,<script>alert(1)</script>", expected: "https://give.vn" },
  ])("sanitizes origin $input strictly to $expected", ({ input, expected }) => {
    expect(sanitizeTrustBadgeOrigin(input)).toBe(expected)
    expect(ORGANIZER_TRUST_BADGE_CANONICAL_ORIGIN).toBe("https://give.vn")
  })

  it("strictly HTML-escapes &, \", ', <, > in websiteHtml against XSS injection in displayName", () => {
    expect(escapeHtml(`A & B "quoted" 'single' <tag>`)).toBe(
      "A &amp; B &quot;quoted&quot; &#39;single&#39; &lt;tag&gt;"
    )

    const xssName = `Quỹ <img src=x onerror="alert('xss')"> & "Bản Mây"`
    const kit = buildOrganizerTrustBadgeKit({
      handle: "quy-ban-may",
      displayName: xssName,
      isVerified: true,
      origin: "https://evil.example/steal?x=1",
    })

    expect(kit).not.toBeNull()
    const html = kit!.websiteHtml
    expect(html).toMatch(/^<a href="https:\/\/give\.vn\/u\/quy-ban-may" target="_blank" rel="noopener noreferrer" /)
    expect(html).toMatch(/<\/a>$/)
    // Only the outer <a> and </a> tags may exist as raw angle brackets.
    expect(html.match(/</g)).toHaveLength(2)
    expect(html.match(/>/g)).toHaveLength(2)
    expect(html).not.toContain("<img")
    expect(html).not.toContain('onerror="alert')
    expect(html).toContain("&lt;img")
    expect(html).toContain("&quot;alert(&#39;xss&#39;)&quot;&gt;")
    expect(html).toContain("&amp;")
    expect(html).toContain("&quot;Bản Mây&quot;")
    expect(detectTextPiiKinds(html)).toEqual([])

    const iframe = kit!.websiteIframe
    expect(iframe).toMatch(/^<iframe src="https:\/\/give\.vn\/embed\/ho-so\/quy-ban-may" title="/)
    expect(iframe).toMatch(/><\/iframe>$/)
    expect(iframe.match(/</g)).toHaveLength(2)
    expect(iframe.match(/>/g)).toHaveLength(2)
    expect(iframe).not.toContain("<img")
    expect(iframe).not.toContain('onerror="alert')
    expect(iframe).toContain("&lt;img")
    expect(iframe).toContain("&quot;alert(&#39;xss&#39;)&quot;&gt;")
    expect(iframe).toContain("&amp;")
    expect(iframe).toContain('sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"')
    expect(iframe).not.toContain("allow-same-origin")
    expect(iframe).toContain('referrerpolicy="no-referrer"')
    expect(iframe).toContain('loading="lazy"')
    expect(detectTextPiiKinds(iframe)).toEqual([])
  })

  it.each([
    { label: "VN mobile phone", raw: "Quỹ Bản Mây - 0901234567", expectedName: "Quỹ Bản Mây" },
    { label: "Hotline label + phone", raw: "Quỹ Bản Mây - Hotline 0901234567", expectedName: "Quỹ Bản Mây" },
    { label: "Zalo label + phone", raw: "Quỹ Bản Mây (Zalo: 0901234567)", expectedName: "Quỹ Bản Mây" },
    { label: "international VN phone", raw: "Quỹ Bản Mây (+84 912 345 678)", expectedName: "Quỹ Bản Mây" },
    { label: "parenthesized VN mobile", raw: "Quỹ Bản Mây (090) 123 4567", expectedName: "Quỹ Bản Mây" },
    { label: "parenthesized 4-digit mobile", raw: "Quỹ Bản Mây (0901) 234 567", expectedName: "Quỹ Bản Mây" },
    { label: "VN landline", raw: "Quỹ Bản Mây (024) 3812 3456", expectedName: "Quỹ Bản Mây" },
    { label: "email address", raw: "Quỹ Bản Mây · lienhe@banmay.vn", expectedName: "Quỹ Bản Mây" },
    { label: "mailto email", raw: "Quỹ Bản Mây mailto:lienhe@banmay.vn", expectedName: "Quỹ Bản Mây" },
    { label: "angle-bracketed email", raw: "Quỹ Bản Mây <org@example.vn>", expectedName: "Quỹ Bản Mây" },
    { label: "CCCD 12-digit", raw: "Quỹ Bản Mây CCCD 001203045678", expectedName: "Quỹ Bản Mây" },
    { label: "bank account", raw: "Quỹ Bản Mây STK 19034567890123", expectedName: "Quỹ Bản Mây" },
    {
      label: "grouped 20-digit bank account",
      raw: "Quỹ Bản Mây 1903 4567 8901 2345 6789",
      expectedName: "Quỹ Bản Mây",
    },
    {
      label: "grouped >20-digit account + year range",
      raw: "Quỹ Bản Mây 1903 4567 8901 23 2025-2026",
      expectedName: "Quỹ Bản Mây",
    },
    {
      label: "bank-prefixed 20-digit account",
      raw: "Quỹ Bản Mây VCB: 1903 4567 8901 2345 6789",
      expectedName: "Quỹ Bản Mây",
    },
    {
      label: "grouped 11-digit account with 7-digit block",
      raw: "Quỹ Bản Mây 1903 4567890",
      expectedName: "Quỹ Bản Mây",
    },
    { label: "glued zalo phone", raw: "Quỹ zalo0901234567", expectedName: "Quỹ" },
    { label: "glued vcb account", raw: "Quỹ vcb19034567890123", expectedName: "Quỹ" },
    { label: "GV receipt code", raw: "Quỹ Bản Mây - GVA7K3M9P", expectedName: "Quỹ Bản Mây" },
    { label: "GV demo code", raw: "Quỹ Bản Mây (GV-DEMO-2026)", expectedName: "Quỹ Bản Mây" },
    { label: "pure PII displayName", raw: "0901234567", expectedName: "" },
    { label: "pure email displayName", raw: "org@example.vn", expectedName: "" },
  ])("scrubs accidental Decree 13 PII ($label) from displayName across all 4 snippets", ({ raw, expectedName }) => {
    expect(scrubTrustBadgeDisplayName(raw)).toBe(expectedName)

    const kit = buildOrganizerTrustBadgeKit({
      handle: "quy-ban-may",
      displayName: raw,
      isVerified: true,
    })

    expect(kit).not.toBeNull()
    expect(kit?.displayName).toBe(expectedName)
    expect(detectTextPiiKinds(kit!.socialBio)).toEqual([])
    expect(detectTextPiiKinds(kit!.emailSignature)).toEqual([])
    expect(detectTextPiiKinds(kit!.websiteHtml)).toEqual([])
    expect(detectTextPiiKinds(kit!.websiteIframe)).toEqual([])
    expect(kit!.emailSignature).not.toContain("0901234567")
    expect(kit!.emailSignature).not.toContain("912 345 678")
    expect(kit!.emailSignature).not.toContain("123 4567")
    expect(kit!.emailSignature).not.toContain("234 567")
    expect(kit!.emailSignature).not.toContain("3812 3456")
    expect(kit!.emailSignature).not.toContain("lienhe@banmay.vn")
    expect(kit!.emailSignature).not.toContain("001203045678")
    expect(kit!.emailSignature).not.toContain("19034567890123")
    expect(kit!.emailSignature).not.toContain("6789")
    expect(kit!.emailSignature).not.toContain("4567890")
    expect(kit!.emailSignature).not.toContain("org@example.vn")
    expect(kit!.websiteHtml).not.toContain("[đã ẩn]")
    expect(kit!.websiteIframe).not.toContain("[đã ẩn]")
  })

  it("never leaks partial PII digits or truncated [đã ẩ… markers near the 80-char displayName boundary", () => {
    const longWith20Digit =
      "Quỹ Hỗ Trợ Trẻ Em Vùng Cao Miền Bắc Và Tây Nguyên Việt Nam Vì Tương Lai 12345678901234567890"
    const scrubbed20 = scrubTrustBadgeDisplayName(longWith20Digit)
    expect(scrubbed20).toBe("Quỹ Hỗ Trợ Trẻ Em Vùng Cao Miền Bắc Và Tây Nguyên Việt Nam Vì Tương Lai")
    expect(scrubbed20).not.toContain("1234567")
    expect(scrubbed20).not.toContain("[đã")

    const longWithPhone = "Quỹ Hỗ Trợ Trẻ Em Vùng Cao Miền Bắc Và Tây Nguyên Việt Nam Vì Tương Lai - 0901234567"
    const scrubbedPhone = scrubTrustBadgeDisplayName(longWithPhone)
    expect(scrubbedPhone).toBe("Quỹ Hỗ Trợ Trẻ Em Vùng Cao Miền Bắc Và Tây Nguyên Việt Nam Vì Tương Lai")
    expect(scrubbedPhone).not.toContain("[đã")
    expect(scrubbedPhone).not.toContain("0901234567")
  })

  it("produces clean fallback copy when displayName is empty or scrubbed to empty", () => {
    const verifiedKit = buildOrganizerTrustBadgeKit({
      handle: "quy-ban-may",
      displayName: "0901234567",
      isVerified: true,
    })
    expect(verifiedKit?.emailSignature).toBe(
      "Đã xác minh trên Give.vn · Hồ sơ thiện nguyện minh bạch 0% phí: https://give.vn/u/quy-ban-may/report"
    )
    expect(verifiedKit?.badgeText).toBe("Huy hiệu minh bạch Give.vn · Đã xác minh")

    const unverifiedKit = buildOrganizerTrustBadgeKit({
      handle: "quy-ban-may",
      displayName: null,
      isVerified: false,
    })
    expect(unverifiedKit?.emailSignature).toBe(
      "Hồ sơ thiện nguyện minh bạch 0% phí: https://give.vn/u/quy-ban-may/report"
    )
    expect(unverifiedKit?.badgeText).toBe("Huy hiệu minh bạch Give.vn · Minh bạch 0% phí")
  })

  it("scrubs typographic-dash demo codes from display names (DOS/Give#1482)", () => {
    expect(scrubTrustBadgeDisplayName("Quỹ Bản Mây GV\u2013DEMO\u2013204")).toBe("Quỹ Bản Mây")
    expect(scrubTrustBadgeDisplayName("Quỹ Bản Mây GV\u2212DEMO\u2014204")).toBe("Quỹ Bản Mây")
  })
})
