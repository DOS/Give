import { describe, expect, it } from "vitest"

import { sanitizeCommunityReplyOrigin } from "./ai-screening/community-reply"
import { buildPrelaunchInviteSharePayload } from "./campaign-email-alerts"
import { buildCsrExecutivePitchMessage } from "./csr-proposal"
import { sanitizeDonorShareOrigin, scrubCampaignTitleForShare } from "./donor-share-caption"
import { sanitizeFaqReplyOrigin, scrubFaqReplyCampaignTitle } from "./organizer-faq-replies"
import {
  buildOrganizerTrustBadgeKit,
  sanitizeTrustBadgeOrigin,
  scrubTrustBadgeDisplayName,
} from "./organizer-trust-badge"
import { detectTextPiiKinds } from "./pii-guard"

const BRACKETED_MOBILES = [
  "(+84) 912 345 678",
  "(84) 912345678",
  "(0912) 345 678",
  "(0912).345.678",
  "(+84) (912) 345 678",
  "(+84-912) 345 678",
  "(091) 2345678",
  "+84 (912) 345 678",
  "+84 (0) 912 345 678",
  "(+84) (0) 912 345 678",
  "(0) 912 345 678",
]

describe("Give v106A hardening (#1446)", () => {
  it.each(BRACKETED_MOBILES)("detects and scrubs the bracketed mobile %s", (phone) => {
    const title = `Quỹ ${phone}`
    expect(detectTextPiiKinds(title)).toContain("phone")
    for (const out of [scrubCampaignTitleForShare(title), scrubTrustBadgeDisplayName(title)]) {
      expect(out).not.toMatch(/345|678/)
    }
  })

  it.each(["(+84) 912345678 đồng hành cùng em", "(84) 912345678 đ"])("is not fooled by currency words: %s", (tail) => {
    const title = `Quỹ ${tail}`
    expect(detectTextPiiKinds(title)).toContain("phone")
    expect(scrubCampaignTitleForShare(title)).not.toContain("912345678")
    const payload = buildPrelaunchInviteSharePayload({ campaignTitle: title, campaignSlug: "quy-an-vui" })
    expect(JSON.stringify(payload)).not.toContain("912345678")
  })

  it("keeps emoji joined by ZWJ while blocking ZWJ + emoji wedged inside a phone number", () => {
    expect(scrubTrustBadgeDisplayName("Quỹ 👨‍👩‍👧 An Vui")).toContain("👨‍👩‍👧")
    expect(scrubTrustBadgeDisplayName("Quỹ 👩‍❤️‍👨 An Vui")).toContain("👩‍❤️‍👨")
    expect(detectTextPiiKinds("Quỹ 👨‍👩‍👧 An Vui")).toEqual([])

    const smuggled = "Quỹ 0912\u200d🌱345678"
    expect(detectTextPiiKinds(smuggled)).toContain("phone")
    expect(scrubTrustBadgeDisplayName(smuggled)).not.toContain("345678")
    expect(scrubCampaignTitleForShare(smuggled)).not.toContain("345678")
    const payload = buildPrelaunchInviteSharePayload({ campaignTitle: smuggled, campaignSlug: "quy-an-vui" })
    expect(JSON.stringify(payload)).not.toContain("345678")
  })

  it("caps spoofed-claim stripping iterations and fails closed on deeply nested crafted input", () => {
    // 6 nested spoofed-claim layers within the 80-char displayName cap exceed MAX_SPOOF_STRIP_PASSES (5)
    // and must fail closed to "" instead of oscillating or spinning CPU.
    let nested = "đã xác minh"
    for (let i = 0; i < 5; i += 1) {
      nested = `đã ${nested} xác minh`
    }
    expect(nested.length).toBeLessThanOrEqual(80)
    const kit = buildOrganizerTrustBadgeKit({
      handle: "quy-an-vui",
      displayName: nested,
      isVerified: false,
    })
    expect(kit?.displayName).toBe("")
    expect(JSON.stringify(kit)).not.toMatch(/đã xác minh/iu)
  })

  it("bounds extremely long invite titles before running regex scrubbing", () => {
    const huge = `${"Quỹ An Vui ".repeat(500)}0912345678`
    const payload = buildPrelaunchInviteSharePayload({ campaignTitle: huge, campaignSlug: "quy-an-vui" })
    expect(payload.title.length).toBeLessThanOrEqual(200)
    expect(JSON.stringify(payload)).not.toContain("0912345678")
  })

  it("redacts grouped digits rebuilt by stripping a spoofed claim", () => {
    const kit = buildOrganizerTrustBadgeKit({
      handle: "quy-an-vui",
      displayName: "Quỹ 1903 đã xác minh 4567 đã xác minh 8901",
      isVerified: false,
    })
    expect(kit?.displayName).not.toContain("4567")
  })

  it("does not rebuild a verified claim from the digits it removes", () => {
    const kit = buildOrganizerTrustBadgeKit({
      handle: "quy-an-vui",
      displayName: "Quỹ An Vui đã 0912 đã xác minh 345 678 xác minh",
      isVerified: false,
    })
    expect(JSON.stringify(kit)).not.toMatch(/đã xác minh/iu)
  })

  it.each(["\u202A", "\u0001", "\u009F"])("cannot split an account number with U+%j in a caption", (mark) => {
    expect(scrubCampaignTitleForShare(`Quỹ 1903456${mark}7890123`)).not.toMatch(/1903456|7890123/)
  })

  it("does not treat a bracketed quantity as a phone", () => {
    expect(detectTextPiiKinds("Trao (500) 000 suất quà")).toEqual([])
  })

  it("fails closed when stripping a spoofed claim joins a phone number", () => {
    const kit = buildOrganizerTrustBadgeKit({
      handle: "quy-an-vui",
      displayName: "0912 đã xác minh 345 678",
      isVerified: false,
    })
    expect(kit?.displayName).toBe("")
  })

  it.each([
    "\u200B",
    "\u200D",
    "\u200F",
    "\u2060",
    "\u2064",
    "\u009F",
    "\u0001",
    "\u202A",
    "\u2066",
    "\u034F",
    "\u061C",
    "\u180E",
    "\uFE0F",
  ])("cannot hide a phone behind U+%j", (mark) => {
    const title = `Quỹ 0912${mark}345678`
    expect(scrubTrustBadgeDisplayName(title)).not.toContain("345678")
    expect(scrubCampaignTitleForShare(title)).not.toContain("345678")
    const payload = buildPrelaunchInviteSharePayload({ campaignTitle: title, campaignSlug: "quy-an-vui" })
    expect(JSON.stringify(payload)).not.toContain("345678")
  })

  it("truncates invite titles without splitting a surrogate pair", () => {
    const payload = buildPrelaunchInviteSharePayload({
      campaignTitle: `${"a".repeat(138)}${"🌱".repeat(5)}`,
      campaignSlug: "quy-an-vui",
    })
    expect(JSON.stringify(payload)).not.toMatch(/\\ud[89a-f][0-9a-f]{2}/i)
  })

  it("leaks no shelter placeholder on a ~1,000 character pitch input", () => {
    const long = "Ngày 01.06.2026 góp 1.000.000 đồng. ".repeat(40)
    const message = buildCsrExecutivePitchMessage({
      sectorId: "giao-duc",
      campaignTitle: long,
      sponsorCompanyName: long,
    })
    expect(JSON.stringify(message)).not.toContain("EXCSAF")
  })

  it.each([sanitizeDonorShareOrigin, sanitizeTrustBadgeOrigin, sanitizeCommunityReplyOrigin, sanitizeFaqReplyOrigin])(
    "rejects numeric subdomains (%o)",
    (sanitize) => {
      expect(sanitize("https://0912345678.give.vn")).toBe("https://give.vn")
      expect(sanitize("https://sub123456789.give.vn")).toBe("https://give.vn")
      expect(sanitize("https://beta.give.vn")).toBe("https://beta.give.vn")
    }
  )

  it("detects and scrubs two adjacent phone numbers separated by an emoji without fusing them into a 20-digit bypass (#1457)", () => {
    const adjacent = "0912345678📞0987654321"
    expect(detectTextPiiKinds(adjacent)).toContain("phone")
    expect(detectTextPiiKinds(`Quỹ ${adjacent}`)).toContain("phone")
    // Mixed adjacent emoji-separated phones + single emoji-split CCCD returns union of both kinds.
    expect(detectTextPiiKinds(`Quỹ ${adjacent} và 0012\u200d🌱03045678`)).toEqual(
      expect.arrayContaining(["phone", "cccd"])
    )

    const invitePayload = buildPrelaunchInviteSharePayload({
      campaignTitle: `Quỹ ${adjacent}`,
      campaignSlug: "quy-an-vui",
    })
    expect(JSON.stringify(invitePayload)).not.toMatch(/0912345678|0987654321/)
    expect(detectTextPiiKinds(invitePayload.title)).toEqual([])
    expect(detectTextPiiKinds(invitePayload.clipboardText)).toEqual([])

    for (const scrubbed of [
      scrubCampaignTitleForShare(`Quỹ ${adjacent}`),
      scrubTrustBadgeDisplayName(`Quỹ ${adjacent}`),
      scrubFaqReplyCampaignTitle(`Quỹ ${adjacent}`),
    ]) {
      expect(scrubbed).not.toMatch(/0912345678|0987654321/)
      expect(detectTextPiiKinds(scrubbed)).toEqual([])
    }

    // Compound emoji-split + emoji-separated adjacent phones cannot evade via 20-digit fusion.
    const compound = "0912🌱345678📞0987🌱654321"
    expect(detectTextPiiKinds(compound).length).toBeGreaterThan(0)
    const compoundInvite = buildPrelaunchInviteSharePayload({
      campaignTitle: `Quỹ ${compound}`,
      campaignSlug: "quy-an-vui",
    })
    expect(JSON.stringify(compoundInvite)).not.toMatch(/345678|654321/)
    expect(scrubFaqReplyCampaignTitle(`Quỹ ${compound}`)).not.toMatch(/345678|654321/)

    // Square-bracketed mobile before Vietnamese currency word is detected and scrubbed everywhere.
    const squareBracketed = "Quỹ [+84] 912345678 đồng hành"
    expect(detectTextPiiKinds(squareBracketed)).toContain("phone")
    expect(scrubFaqReplyCampaignTitle(squareBracketed)).toBe("Quỹ đồng hành")
    const squareInvite = buildPrelaunchInviteSharePayload({
      campaignTitle: squareBracketed,
      campaignSlug: "quy-an-vui",
    })
    expect(JSON.stringify(squareInvite)).not.toContain("912345678")
    expect(JSON.stringify(squareInvite)).not.toContain("[+84]")
  })

  it("preserves benign dates, date ranges, and formatted VND amounts when scrubbing invite titles unconditionally (#1457)", () => {
    for (const cleanTitle of [
      "Đêm nhạc 05-09-2026 30 suất quà",
      "Khởi công 01-06-2026 1000 suất",
      "Quỹ 05-09-2026-30-09-2026",
      "Mừng 08.03.2026 50 suất quà",
      "Quỹ 84.500.000.000 đ",
    ]) {
      const payload = buildPrelaunchInviteSharePayload({
        campaignTitle: cleanTitle,
        campaignSlug: "quy-an-vui",
      })
      expect(payload.title, cleanTitle).toBe(`Sắp mở gây quỹ: ${cleanTitle} · Give`)
      expect(payload.text, cleanTitle).toContain(`"${cleanTitle}"`)
    }
  })
})
