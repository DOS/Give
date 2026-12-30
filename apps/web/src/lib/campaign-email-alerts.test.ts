import { describe, expect, it } from "vitest"

import {
  buildPrelaunchInviteSharePayload,
  formatPrelaunchCountdownLabel,
  PRELAUNCH_COUNTDOWN_TODAY_LABEL,
} from "@/lib/campaign-email-alerts"
import { detectTextPiiKinds } from "@/lib/pii-guard"

const FIXED_NOW_ISO = "2026-12-30T08:00:00.000Z"
const FIXED_NOW_MS = Date.parse(FIXED_NOW_ISO)
const FIXED_NOW_DATE = new Date(FIXED_NOW_MS)
const HOUR_MS = 3_600_000
const DAY_MS = 86_400_000

describe("formatPrelaunchCountdownLabel (DOS/Give#1426)", () => {
  it("returns 'Mở sau X ngày' using ceiling days when starts_at is >= 24h in the future", () => {
    const fiveDaysLater = new Date(FIXED_NOW_MS + 5 * DAY_MS).toISOString()
    expect(formatPrelaunchCountdownLabel(fiveDaysLater, FIXED_NOW_MS)).toBe("Mở sau 5 ngày")
    expect(formatPrelaunchCountdownLabel(fiveDaysLater, FIXED_NOW_DATE)).toBe("Mở sau 5 ngày")

    const thirtySixHoursLater = new Date(FIXED_NOW_MS + 36 * HOUR_MS).toISOString()
    expect(formatPrelaunchCountdownLabel(thirtySixHoursLater, FIXED_NOW_MS)).toBe("Mở sau 2 ngày")

    const justOverOneDay = new Date(FIXED_NOW_MS + DAY_MS + 1).toISOString()
    expect(formatPrelaunchCountdownLabel(justOverOneDay, FIXED_NOW_MS)).toBe("Mở sau 2 ngày")
  })

  it("returns 'Mở sau 1 ngày' when starts_at is exactly 24h away", () => {
    const exactly24h = new Date(FIXED_NOW_MS + DAY_MS).toISOString()
    expect(formatPrelaunchCountdownLabel(exactly24h, FIXED_NOW_MS)).toBe("Mở sau 1 ngày")
  })

  it("returns 'Sắp mở trong hôm nay' when 0 < diffMs < 24h", () => {
    const justUnder24h = new Date(FIXED_NOW_MS + DAY_MS - 1).toISOString()
    expect(formatPrelaunchCountdownLabel(justUnder24h, FIXED_NOW_MS)).toBe(PRELAUNCH_COUNTDOWN_TODAY_LABEL)

    const twoHoursLater = new Date(FIXED_NOW_MS + 2 * HOUR_MS).toISOString()
    expect(formatPrelaunchCountdownLabel(twoHoursLater, FIXED_NOW_DATE)).toBe("Sắp mở trong hôm nay")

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
  it("builds a plain-Vietnamese, Decree-13-zero-PII invite payload pointing to https://give.vn/chien-dich/<slug>", () => {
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
    expect(payload.text).toContain("https://give.vn/chien-dich/xay-truong-ban-may")

    // Strict Decree 13 zero-PII check
    expect(detectTextPiiKinds(payload.title)).toEqual([])
    expect(detectTextPiiKinds(payload.text)).toEqual([])
    expect(detectTextPiiKinds(payload.url)).toEqual([])
  })

  it("includes same-day phrasing when launch is within 24h and omits countdown when startsAt is missing or past", () => {
    const sameDay = buildPrelaunchInviteSharePayload({
      campaignTitle: "Áo ấm vùng cao",
      campaignSlug: "ao-am-vung-cao",
      startsAt: new Date(FIXED_NOW_MS + 4 * HOUR_MS).toISOString(),
      now: FIXED_NOW_MS,
    })
    expect(sameDay.text).toContain("sắp mở trong hôm nay")
    expect(detectTextPiiKinds(sameDay.text)).toEqual([])

    const missingStart = buildPrelaunchInviteSharePayload({
      campaignTitle: "Áo ấm vùng cao",
      campaignSlug: "ao-am-vung-cao",
      startsAt: null,
      now: FIXED_NOW_MS,
    })
    expect(missingStart.text).not.toContain("mở sau")
    expect(missingStart.text).not.toContain("hôm nay")
    expect(missingStart.text).toContain("https://give.vn/chien-dich/ao-am-vung-cao")
    expect(detectTextPiiKinds(missingStart.text)).toEqual([])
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
    expect(detectTextPiiKinds(payload.text)).toEqual([])
  })
})
