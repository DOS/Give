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

  it("detects keycap phones, spaced-emoji phones, and spaced-emoji adjacent phones in linear time with zero false positives (#1468)", () => {
    const keycapPhone = "0️⃣9️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣8️⃣"
    const bareKeycapPhone = "0\u20e39\u20e31\u20e32\u20e33\u20e34\u20e35\u20e36\u20e37\u20e38\u20e3"
    const keycapBulletPhone = "1️⃣0912 345 678"
    const keycapBulletListPhones = "1️⃣0912 345 678\n2️⃣0987 654 321"
    const spacedEmojiPhone = "0912 🌱 345 678"
    const multiSpacedEmojiPhone = "0912 🌱 345 🌱 678"
    const dotEmojiPhone = "0912.🌱.345.678"
    const keycapEmojiPhone = "0️⃣9️⃣1️⃣2️⃣ 🌱 3️⃣4️⃣5️⃣ 6️⃣7️⃣8️⃣"
    const adjacentSpacedEmoji = "0912345678 📞 0987654321"
    const compoundSpacedEmoji = "0912 🌱 345678 📞 0987 🌱 654321"
    const compoundInternalSpaceEmoji = "0912 🌱 345 678 📞 0987 654 🌱 321"

    for (const phone of [
      keycapPhone,
      bareKeycapPhone,
      keycapBulletPhone,
      keycapBulletListPhones,
      spacedEmojiPhone,
      multiSpacedEmojiPhone,
      dotEmojiPhone,
      keycapEmojiPhone,
      adjacentSpacedEmoji,
      compoundSpacedEmoji,
      compoundInternalSpaceEmoji,
    ]) {
      expect(detectTextPiiKinds(phone), phone).toContain("phone")
      expect(detectTextPiiKinds(`Quỹ ${phone}`), phone).toContain("phone")
    }

    // Fail-closed scrubbing across share/invite/badge/FAQ helpers
    for (const sample of [
      keycapPhone,
      keycapBulletPhone,
      spacedEmojiPhone,
      adjacentSpacedEmoji,
      compoundSpacedEmoji,
      compoundInternalSpaceEmoji,
    ]) {
      const invite = buildPrelaunchInviteSharePayload({
        campaignTitle: `Quỹ ${sample}`,
        campaignSlug: "quy-an-vui",
      })
      expect(detectTextPiiKinds(invite.title), sample).toEqual([])
      expect(detectTextPiiKinds(invite.clipboardText), sample).toEqual([])
      expect(detectTextPiiKinds(scrubCampaignTitleForShare(`Quỹ ${sample}`)), sample).toEqual([])
      expect(detectTextPiiKinds(scrubTrustBadgeDisplayName(`Quỹ ${sample}`)), sample).toEqual([])
      expect(detectTextPiiKinds(scrubFaqReplyCampaignTitle(`Quỹ ${sample}`)), sample).toEqual([])
    }

    // Zero false positives on ordinary dates, VND amounts, counts, multi-line emoji lists, and keycap bullet lists
    for (const benign of [
      "1️⃣ Bước 1: Mở ứng dụng\n2️⃣ Bước 2: Chuyển khoản",
      "Ngày 01/06/2026 🌱 30/06/2026",
      "Đợt 01.06.2026 🌱 30.06.2026",
      "Đợt 08.03.2026 🌸 20.10.2026",
      "Đợt 05-09-2026 🌱 30-09-2026",
      "Mục tiêu 100.000.000 đ 🌱 200.000.000 đ",
      "100.000.000 🌱 200.000.000",
      "50.000.030 🌱 5.000.000",
      "Chiến dịch 2026 🌱 500 suất quà",
      "Chiến dịch 2026 🌱 10000 cây xanh",
      "Mốc 1: 2024\n🌱 2025\n🌱 2026",
      "Mục tiêu 2026\n🌱 50000 suất quà",
      "05-09-2026 - 30-09-2026",
    ]) {
      expect(detectTextPiiKinds(benign), benign).toEqual([])
    }

    // Strictly linear-time on 20k-char adversarial inputs (no ReDoS)
    const start = performance.now()
    for (const adversarial of [
      `${"0".repeat(20_000)}a`,
      `0${" ".repeat(20_000)}a`,
      `0${"🌱".repeat(20_000)}a`,
      `0${" 🌱".repeat(10_000)}a`,
      `0${"\ufe0f".repeat(20_000)}a`,
    ]) {
      detectTextPiiKinds(adversarial)
    }
    expect(performance.now() - start).toBeLessThan(2_000)
  })

  it("strips only the (+84) dotted phone in invite titles without falling back to the generic default or breaking ordinal VND titles (#1468)", () => {
    for (const rawTitle of [
      "Chiến dịch (+84) 912.345.678",
      "Chiến dịch (+84)912.345.678",
      "Chiến dịch [+84] 912.345.678",
      "Chiến dịch +84 912.345.678",
      "Chiến dịch (+84) (0) 912.345.678",
    ]) {
      const payload = buildPrelaunchInviteSharePayload({
        campaignTitle: rawTitle,
        campaignSlug: "quy-an-vui",
      })
      expect(payload.title, rawTitle).toBe("Sắp mở gây quỹ: Chiến dịch · Give")
      expect(payload.text, rawTitle).toContain('"Chiến dịch"')
      expect(JSON.stringify(payload), rawTitle).not.toMatch(/912|345|678|\+84/)
      expect(detectTextPiiKinds(payload.clipboardText), rawTitle).toEqual([])
    }

    for (const ordinalVndTitle of [
      "Đợt 03 50.000.000 đ",
      "Đợt 01 - 150000000 đ",
      "Tháng 05 - 200000000 đ",
      "Chiến dịch 2026 🌱 10000 cây xanh",
    ]) {
      const payload = buildPrelaunchInviteSharePayload({
        campaignTitle: ordinalVndTitle,
        campaignSlug: "quy-an-vui",
      })
      expect(payload.title, ordinalVndTitle).toBe(`Sắp mở gây quỹ: ${ordinalVndTitle} · Give`)
      expect(payload.text, ordinalVndTitle).toContain(`"${ordinalVndTitle}"`)
    }
  })

  it("enforces GV… receipt code & unaccented 'da xac minh' parity across organizer-trust-badge and csr-proposal (#1468)", () => {
    expect(scrubTrustBadgeDisplayName("Quỹ Bản Mây - GVA7K3M9P")).toBe("Quỹ Bản Mây")
    expect(scrubTrustBadgeDisplayName("Quỹ Bản Mây (GV-DEMO-2026)")).toBe("Quỹ Bản Mây")
    expect(sanitizeTrustBadgeOrigin("https://gva7k3m9p.give.vn")).toBe("https://give.vn")
    expect(sanitizeTrustBadgeOrigin("https://gv-demo-2026.give.vn")).toBe("https://give.vn")

    for (const spoof of [
      "Quỹ ABC da xac minh",
      "Quỹ ABC (Da Xac Minh)",
      "Quỹ ABC DA XAC MINH",
      "Quỹ ABC đã xac minh",
    ]) {
      const kit = buildOrganizerTrustBadgeKit({
        handle: "quy-abc",
        displayName: spoof,
        isVerified: false,
      })
      expect(kit?.displayName, spoof).toBe("Quỹ ABC")
      expect(JSON.stringify(kit), spoof).not.toMatch(/[đd][ãa]\s+x[áa]c\s+minh/iu)
    }

    const joinedPhone = buildOrganizerTrustBadgeKit({
      handle: "quy-abc",
      displayName: "0912 da xac minh 345 678",
      isVerified: false,
    })
    expect(joinedPhone?.displayName).toBe("")

    for (const gvOrigin of ["https://gva7k3m9p.give.vn", "https://gv-demo-2026.give.vn"]) {
      const pitch = buildCsrExecutivePitchMessage({ sectorId: "giao-duc", origin: gvOrigin })
      const url = new URL(pitch.match(/https:\/\/[^\s)]+\/de-xuat-csr\?[^\s)]+/)![0])
      expect(url.origin, gvOrigin).toBe("https://give.vn")
      expect(pitch, gvOrigin).not.toMatch(/gva7k3m9p|gv-demo-2026/i)
    }
  })
})
