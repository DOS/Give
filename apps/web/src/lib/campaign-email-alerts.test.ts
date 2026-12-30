import { describe, expect, it } from "vitest"

import {
  buildPrelaunchInviteSharePayload,
  formatPrelaunchCountdownLabel,
  PRELAUNCH_COUNTDOWN_TODAY_LABEL,
} from "@/lib/campaign-email-alerts"
import { detectTextPiiKinds } from "@/lib/pii-guard"

// 2026-12-30 15:00:00 Asia/Ho_Chi_Minh (UTC+7)
const FIXED_NOW_ISO = "2026-12-30T08:00:00.000Z"
const FIXED_NOW_MS = Date.parse(FIXED_NOW_ISO)
const FIXED_NOW_DATE = new Date(FIXED_NOW_MS)
const HOUR_MS = 3_600_000
const DAY_MS = 86_400_000

describe("formatPrelaunchCountdownLabel (DOS/Give#1426)", () => {
  it("returns 'Mở sau X ngày' based on Vietnam calendar days (UTC+7) when starts_at is on a future date", () => {
    const fiveDaysLater = new Date(FIXED_NOW_MS + 5 * DAY_MS).toISOString()
    expect(formatPrelaunchCountdownLabel(fiveDaysLater, FIXED_NOW_MS)).toBe("Mở sau 5 ngày")
    expect(formatPrelaunchCountdownLabel(fiveDaysLater, FIXED_NOW_DATE)).toBe("Mở sau 5 ngày")

    // 2026-12-30 10:00 VN -> 2026-12-31 22:00 VN (36h, next Vietnam calendar day)
    expect(formatPrelaunchCountdownLabel("2026-12-31T15:00:00.000Z", Date.parse("2026-12-30T03:00:00.000Z"))).toBe(
      "Mở sau 1 ngày"
    )
    // 2026-12-30 20:00 VN -> 2027-01-01 08:00 VN (36h, two Vietnam calendar days ahead)
    expect(formatPrelaunchCountdownLabel("2027-01-01T01:00:00.000Z", Date.parse("2026-12-30T13:00:00.000Z"))).toBe(
      "Mở sau 2 ngày"
    )
  })

  it("returns 'Mở sau 1 ngày' when starts_at is exactly 24h away or crosses Vietnam midnight within 24h", () => {
    const exactly24h = new Date(FIXED_NOW_MS + DAY_MS).toISOString()
    expect(formatPrelaunchCountdownLabel(exactly24h, FIXED_NOW_MS)).toBe("Mở sau 1 ngày")

    // 2026-12-30 20:00 VN -> 2026-12-31 08:00 VN (12h away, next Vietnam calendar day)
    const vnEveningNow = Date.parse("2026-12-30T13:00:00.000Z")
    const vnNextMorning = "2026-12-31T01:00:00.000Z"
    expect(formatPrelaunchCountdownLabel(vnNextMorning, vnEveningNow)).toBe("Mở sau 1 ngày")

    // 2026-12-30 23:59:59 VN -> 2026-12-31 00:00:00 VN (1s across Vietnam midnight)
    expect(formatPrelaunchCountdownLabel("2026-12-30T17:00:00.000Z", Date.parse("2026-12-30T16:59:59.000Z"))).toBe(
      "Mở sau 1 ngày"
    )
  })

  it("returns 'Sắp mở trong hôm nay' only when starts_at is in the future on the same Vietnam calendar day", () => {
    // 2026-12-30 15:00 VN -> 2026-12-30 17:00 VN (2h later, same VN day)
    const twoHoursLater = new Date(FIXED_NOW_MS + 2 * HOUR_MS).toISOString()
    expect(formatPrelaunchCountdownLabel(twoHoursLater, FIXED_NOW_DATE)).toBe(PRELAUNCH_COUNTDOWN_TODAY_LABEL)

    // 2026-12-30 15:00 VN -> 2026-12-30 23:59:59 VN (same VN day)
    expect(formatPrelaunchCountdownLabel("2026-12-30T16:59:59.000Z", FIXED_NOW_MS)).toBe("Sắp mở trong hôm nay")

    const oneSecondLater = new Date(FIXED_NOW_MS + 1_000).toISOString()
    expect(formatPrelaunchCountdownLabel(oneSecondLater, FIXED_NOW_MS)).toBe("Sắp mở trong hôm nay")
  })

  it("returns null when starts_at equals now or is in the past", () => {
    expect(formatPrelaunchCountdownLabel(FIXED_NOW_ISO, FIXED_NOW_MS)).toBeNull()
    expect(formatPrelaunchCountdownLabel(new Date(FIXED_NOW_MS - 1).toISOString(), FIXED_NOW_MS)).toBeNull()
    expect(formatPrelaunchCountdownLabel("2026-12-01T00:00:00.000Z", FIXED_NOW_DATE)).toBeNull()
  })

  it("returns null for missing, empty, or malformed timestamps and invalid clocks", () => {
    expect(formatPrelaunchCountdownLabel(null, FIXED_NOW_MS)).toBeNull()
    expect(formatPrelaunchCountdownLabel(undefined, FIXED_NOW_MS)).toBeNull()
    expect(formatPrelaunchCountdownLabel("", FIXED_NOW_MS)).toBeNull()
    expect(formatPrelaunchCountdownLabel("   ", FIXED_NOW_MS)).toBeNull()
    expect(formatPrelaunchCountdownLabel("not-a-timestamp", FIXED_NOW_MS)).toBeNull()
    expect(formatPrelaunchCountdownLabel("2027-01-10T00:00:00.000Z", Number.NaN)).toBeNull()
    expect(formatPrelaunchCountdownLabel("2027-01-10T00:00:00.000Z", new Date("invalid"))).toBeNull()
  })
})

describe("buildPrelaunchInviteSharePayload (DOS/Give#1426)", () => {
  it("builds a plain-Vietnamese, Decree-13-zero-PII invite payload pointing to https://give.vn/chien-dich/<slug> without duplicating the URL in Web Share text", () => {
    const startsAt = new Date(FIXED_NOW_MS + 3 * DAY_MS).toISOString()
    const payload = buildPrelaunchInviteSharePayload({
      campaignTitle: "Xây trường Bản Mây",
      campaignSlug: "xay-truong-ban-may",
      startsAt,
      now: FIXED_NOW_MS,
    })

    expect(payload.url).toBe("https://give.vn/chien-dich/xay-truong-ban-may")
    expect(payload.title).toContain("Xây trường Bản Mây")
    expect(payload.text).toContain("Xây trường Bản Mây")
    expect(payload.text).toContain("mở sau 3 ngày")
    expect(payload.text).toContain("Đặt lịch nhận thông báo")
    expect(payload.text).toContain("sao kê công khai")
    expect(payload.text).toContain("0% phí nền tảng")
    expect(payload.text).not.toContain(payload.url)
    expect(payload.clipboardText).toBe(`${payload.text}\n${payload.url}`)

    // Strict Decree 13 zero-PII check
    expect(detectTextPiiKinds(payload.title)).toEqual([])
    expect(detectTextPiiKinds(payload.text)).toEqual([])
    expect(detectTextPiiKinds(payload.clipboardText)).toEqual([])
    expect(detectTextPiiKinds(payload.url)).toEqual([])
  })

  it("includes same-day phrasing when launch is on the same Vietnam day and omits countdown when startsAt is missing or past", () => {
    const sameDay = buildPrelaunchInviteSharePayload({
      campaignTitle: "Áo ấm vùng cao",
      campaignSlug: "ao-am-vung-cao",
      startsAt: new Date(FIXED_NOW_MS + 4 * HOUR_MS).toISOString(),
      now: FIXED_NOW_MS,
    })
    expect(sameDay.text).toContain("sắp mở trong hôm nay")
    expect(sameDay.clipboardText).toContain("https://give.vn/chien-dich/ao-am-vung-cao")
    expect(detectTextPiiKinds(sameDay.clipboardText)).toEqual([])

    const missingStart = buildPrelaunchInviteSharePayload({
      campaignTitle: "Áo ấm vùng cao",
      campaignSlug: "ao-am-vung-cao",
      startsAt: null,
      now: FIXED_NOW_MS,
    })
    expect(missingStart.text).not.toContain("mở sau")
    expect(missingStart.text).not.toContain("hôm nay")
    expect(missingStart.clipboardText).toContain("https://give.vn/chien-dich/ao-am-vung-cao")
    expect(detectTextPiiKinds(missingStart.clipboardText)).toEqual([])
  })

  it("respects valid custom public origins and falls back to https://give.vn for preview or unsafe origins", () => {
    const beta = buildPrelaunchInviteSharePayload({
      campaignTitle: "Xây trường Bản Mây",
      campaignSlug: "xay-truong-ban-may",
      origin: "https://beta.give.vn/",
    })
    expect(beta.url).toBe("https://beta.give.vn/chien-dich/xay-truong-ban-may")

    for (const unsafeOrigin of [
      undefined,
      "",
      "https://give-git-feat-metados.vercel.app",
      "javascript:alert(1)",
      "https://give.vn@evil.example",
      "https://give.vn\nEvil: 1",
      "http://beta.give.vn",
      "http://localhost:3000",
      "https://evil.example",
      "https://beta.give.vn:8443",
      "https://xn--bta-9ma.give.vn",
      "https://0901.234567.give.vn",
      "https://gv-demo-2026.give.vn",
    ]) {
      const fallback = buildPrelaunchInviteSharePayload({
        campaignTitle: "Xây trường Bản Mây",
        campaignSlug: "xay-truong-ban-may",
        origin: unsafeOrigin,
      })
      expect(fallback.url, String(unsafeOrigin)).toBe("https://give.vn/chien-dich/xay-truong-ban-may")
    }
  })

  it("sanitizes blank/control-character titles and unsafe slugs gracefully", () => {
    const payload = buildPrelaunchInviteSharePayload({
      campaignTitle: "  \n\t  ",
      campaignSlug: "../bad slug!",
    })
    expect(payload.title).toContain("Chiến dịch trên Give")
    expect(payload.url).toBe("https://give.vn/chien-dich")
    expect(detectTextPiiKinds(payload.clipboardText)).toEqual([])
  })

  it("scrubs accidental PII (phones, emails, CCCD, bank accounts) from campaignTitle while preserving clean titles and VND amounts (DOS/Give#1435)", () => {
    const cases: Array<{ label: string; rawTitle: string; expectedTitle: string; forbidden: string[] }> = [
      {
        label: "mobile phone & email",
        rawTitle: "Xây trường Bản Mây (SĐT: 0901234567, email: btc@example.vn)",
        expectedTitle: "Xây trường Bản Mây",
        forbidden: ["0901234567", "btc@example.vn"],
      },
      {
        label: "international phone & landline with slash separator",
        rawTitle: "Cứu trợ miền Trung - LH +84 912 345 678 / (024) 3812 3456",
        expectedTitle: "Cứu trợ miền Trung",
        forbidden: ["912 345 678", "3812 3456"],
      },
      {
        label: "bracketed (+84) dot-grouped mobile phone preserves title prefix (#1468)",
        rawTitle: "Chiến dịch (+84) 912.345.678",
        expectedTitle: "Chiến dịch",
        forbidden: ["+84", "912.345.678"],
      },
      {
        label: "CCCD & bank account",
        rawTitle: "Hỗ trợ học bổng 150.000.000 đ - CCCD 0012 0304 5678 - STK 19034567890123",
        expectedTitle: "Hỗ trợ học bổng 150.000.000 đ",
        forbidden: ["0012 0304 5678", "19034567890123"],
      },
      {
        label: "non-standard grouped 079 CCCD",
        rawTitle: "Hỗ trợ học sinh 0792 030 456 78",
        expectedTitle: "Hỗ trợ học sinh",
        forbidden: ["0792", "456", "78"],
      },
      {
        label: "standalone account with trailing punctuation",
        rawTitle: "Quỹ áo ấm 2026-2027 chuyển về 19034567890123.",
        expectedTitle: "Quỹ áo ấm 2026-2027 chuyển về",
        forbidden: ["19034567890123"],
      },
      {
        label: "title consisting solely of PII falls back cleanly",
        rawTitle: "SĐT: 0901234567",
        expectedTitle: "Chiến dịch trên Give",
        forbidden: ["0901234567"],
      },
    ]

    for (const tc of cases) {
      const payload = buildPrelaunchInviteSharePayload({
        campaignTitle: tc.rawTitle,
        campaignSlug: "xay-truong-ban-may",
        startsAt: new Date(FIXED_NOW_MS + 2 * DAY_MS).toISOString(),
        now: FIXED_NOW_MS,
      })

      expect(payload.title, tc.label).toBe(`Sắp mở gây quỹ: ${tc.expectedTitle} · Give`)
      expect(payload.text, tc.label).toContain(`"${tc.expectedTitle}"`)
      for (const secret of tc.forbidden) {
        expect(payload.title, `${tc.label}: ${secret}`).not.toContain(secret)
        expect(payload.text, `${tc.label}: ${secret}`).not.toContain(secret)
        expect(payload.clipboardText, `${tc.label}: ${secret}`).not.toContain(secret)
      }
      expect(detectTextPiiKinds(payload.title), tc.label).toEqual([])
      expect(detectTextPiiKinds(payload.text), tc.label).toEqual([])
      expect(detectTextPiiKinds(payload.clipboardText), tc.label).toEqual([])
    }
  })
})
