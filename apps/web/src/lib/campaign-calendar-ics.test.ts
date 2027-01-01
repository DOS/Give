// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { afterEach, describe, expect, it, vi } from "vitest"

import {
  buildCampaignCalendarIcs,
  buildCampaignCalendarUid,
  buildCanonicalCampaignIcsUrl,
  CAMPAIGN_DEADLINE_ICS_FILENAME,
  CAMPAIGN_ICS_TIMEZONE,
  CAMPAIGN_LAUNCH_ICS_FILENAME,
  doubleScrubCampaignIcsTitle,
  downloadCampaignCalendarIcs,
  resolveCampaignCalendarEvent,
  type CampaignCalendarReminderInput,
} from "./campaign-calendar-ics"

const DIR = dirname(fileURLToPath(import.meta.url))
const UTF8_ENCODER = new TextEncoder()

// 2026-12-30 10:00:00 Asia/Ho_Chi_Minh (UTC+7)
const NOW = new Date("2026-12-30T03:00:00.000Z")

function unfoldIcs(ics: string): string {
  return ics.replace(/\r\n[ \t]/g, "")
}

function makeInput(overrides: Partial<CampaignCalendarReminderInput> = {}): CampaignCalendarReminderInput {
  return {
    slug: "xay-truong-ban-may",
    title: "Xây trường Bản Mây",
    type: "give",
    status: "live",
    startsAt: "2026-12-01T03:00:00.000Z",
    endsAt: "2027-01-31T16:59:00.000Z", // 2027-01-31 23:59 VN
    prelaunchPublic: false,
    paymentsStopped: false,
    preview: false,
    ...overrides,
  }
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("campaign-calendar-ics (DOS/Give#1677, Give v127B)", () => {
  it("validates canonical give.vn URLs strictly and rejects traversal, query strings, uppercase, or overlong slugs", () => {
    expect(buildCanonicalCampaignIcsUrl("xay-truong-ban-may")).toEqual({
      safeSlug: "xay-truong-ban-may",
      canonicalUrl: "https://give.vn/chien-dich/xay-truong-ban-may",
    })
    for (const bad of [
      "",
      "   ",
      "Xay-Truong",
      "../admin",
      "xay-truong?ref=abc",
      "xay-truong#top",
      "https://evil.example/x",
      "a".repeat(81),
    ]) {
      expect(buildCanonicalCampaignIcsUrl(bad), `expected ${JSON.stringify(bad)} to be rejected`).toBeNull()
    }
  })

  it("double-scrubs adjacent bridged digits, PII, GV codes, invisible chars, and em-dashes while preserving dates and VND", () => {
    // GV code bridging two digit halves: first pass turns token into space, second pass scrubs the bridged 10-digit run!
    const bridged = "Hỗ trợ 09012 GV7K2M9Q5 34567 — donor@example.vn GV 123456"
    const scrubbed = doubleScrubCampaignIcsTitle(bridged, "Chiến dịch trên Give")
    expect(scrubbed).toContain("Hỗ trợ")
    expect(scrubbed).not.toContain("donor@example.vn")
    expect(scrubbed).not.toContain("09012")
    expect(scrubbed).not.toContain("34567")
    expect(scrubbed).not.toContain("7K2M")
    expect(scrubbed).not.toContain("123456")
    expect(scrubbed).not.toContain("\u2014")

    // Preserves legitimate year ranges and dot-grouped VND currency amounts
    expect(doubleScrubCampaignIcsTitle("Góp 500.000.000 đồng năm học 2026-2027", "Chiến dịch trên Give")).toBe(
      "Góp 500.000.000 đồng năm học 2026-2027"
    )
    // Normalizes NFD Vietnamese text to NFC before scrubbing
    expect(doubleScrubCampaignIcsTitle("Bữa trưa cho em".normalize("NFD"), "Chiến dịch trên Give")).toBe(
      "Bữa trưa cho em".normalize("NFC")
    )
    // Falls back cleanly when title is empty after scrubbing
    expect(doubleScrubCampaignIcsTitle("GVNOV2026 donor@example.vn", "Dự án trên Give")).toBe("Dự án trên Give")
  })

  it("resolves launch mode for pre-launch and future-start live campaigns, and deadline mode for active campaigns", () => {
    const prelaunch = resolveCampaignCalendarEvent(
      makeInput({
        status: "approved",
        prelaunchPublic: true,
        startsAt: "2027-01-05T02:00:00.000Z", // 09:00 VN
        endsAt: "2027-02-05T16:59:00.000Z",
      }),
      NOW
    )
    expect(prelaunch).toMatchObject({
      kind: "launch",
      canonicalUrl: "https://give.vn/chien-dich/xay-truong-ban-may",
      filename: CAMPAIGN_LAUNCH_ICS_FILENAME,
      alarmTrigger: "PT0S",
    })

    // Live campaign with future startsAt uses launch mode
    const liveFutureStart = resolveCampaignCalendarEvent(
      makeInput({
        status: "live",
        type: "back",
        startsAt: "2027-01-02T03:00:00.000Z",
      }),
      NOW
    )
    expect(liveFutureStart?.kind).toBe("launch")

    // Active campaign >= 24h before deadline -> -P1D alarm
    const deadlineDay = resolveCampaignCalendarEvent(makeInput({ endsAt: "2027-01-02T03:00:00.000Z" }), NOW)
    expect(deadlineDay).toMatchObject({
      kind: "deadline",
      filename: CAMPAIGN_DEADLINE_ICS_FILENAME,
      alarmTrigger: "-P1D",
    })

    // Active campaign 5h before deadline -> -PT1H alarm
    const deadlineHour = resolveCampaignCalendarEvent(makeInput({ endsAt: "2026-12-30T08:00:00.000Z" }), NOW)
    expect(deadlineHour?.alarmTrigger).toBe("-PT1H")

    // Active campaign 30m before deadline -> PT0S alarm
    const deadlineSoon = resolveCampaignCalendarEvent(makeInput({ endsAt: "2026-12-30T03:30:00.000Z" }), NOW)
    expect(deadlineSoon?.alarmTrigger).toBe("PT0S")
  })

  it("fails closed for previews, halted/stopped/terminal campaigns, invalid dates, past timestamps, or bad slugs", () => {
    expect(resolveCampaignCalendarEvent(makeInput({ preview: true }), NOW)).toBeNull()
    expect(resolveCampaignCalendarEvent(makeInput({ paymentsStopped: true }), NOW)).toBeNull()
    for (const status of ["suspended", "cancelled", "settling", "succeeded", "failed", "closed", "draft"] as const) {
      expect(resolveCampaignCalendarEvent(makeInput({ status }), NOW), `status=${status}`).toBeNull()
    }
    // Unapproved status must fail closed even if prelaunchPublic is set without preview=true
    for (const status of ["draft", "in_review", "changes_requested"] as const) {
      expect(
        resolveCampaignCalendarEvent(
          makeInput({ status, prelaunchPublic: true, startsAt: "2027-01-05T02:00:00.000Z" }),
          NOW
        ),
        `prelaunch status=${status}`
      ).toBeNull()
    }
    // Live campaign with contradictory endsAt <= now < startsAt fails closed (matches CampaignMomentumStrip)
    expect(
      resolveCampaignCalendarEvent(
        makeInput({
          status: "live",
          startsAt: "2027-01-05T02:00:00.000Z",
          endsAt: "2026-12-29T00:00:00.000Z",
        }),
        NOW
      )
    ).toBeNull()
    // Approved non-prelaunch without prelaunchPublic fails closed
    expect(
      resolveCampaignCalendarEvent(
        makeInput({ status: "approved", prelaunchPublic: false, startsAt: "2027-01-05T02:00:00.000Z" }),
        NOW
      )
    ).toBeNull()
    expect(
      resolveCampaignCalendarEvent(makeInput({ status: "approved", prelaunchPublic: true, startsAt: null }), NOW)
    ).toBeNull()
    expect(
      resolveCampaignCalendarEvent(
        makeInput({ status: "approved", prelaunchPublic: true, startsAt: "2026-12-29T00:00:00.000Z" }),
        NOW
      )
    ).toBeNull()
    expect(resolveCampaignCalendarEvent(makeInput({ endsAt: null }), NOW)).toBeNull()
    expect(resolveCampaignCalendarEvent(makeInput({ endsAt: "not-a-date" }), NOW)).toBeNull()
    expect(resolveCampaignCalendarEvent(makeInput({ endsAt: "2026-12-30T03:00:00.000Z" }), NOW)).toBeNull()
    expect(resolveCampaignCalendarEvent(makeInput({ slug: "bad?ref=1" }), NOW)).toBeNull()
    expect(resolveCampaignCalendarEvent(makeInput(), new Date("invalid"))).toBeNull()
  })

  it("emits RFC 5545 single-event pre-launch VCALENDAR with CRLF, NFC, <= 75 octet folding, no RRULE, TRANSPARENT, and GMT+7 VTIMEZONE", () => {
    const ics = buildCampaignCalendarIcs(
      makeInput({
        status: "approved",
        prelaunchPublic: true,
        type: "back",
        startsAt: "2027-01-05T02:00:00.000Z", // 09:00 VN
        title: "Sách tranh vùng cao; 2027, phiên bản đặc biệt — GVNOV2026 donor@example.vn 0901234567".normalize("NFD"),
      }),
      NOW
    )
    expect(ics).not.toBeNull()
    expect(ics!.endsWith("\r\n")).toBe(true)
    expect(ics!.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/)
    for (const line of ics!.split("\r\n")) {
      expect(UTF8_ENCODER.encode(line).byteLength).toBeLessThanOrEqual(75)
    }

    const unfolded = unfoldIcs(ics!)
    expect(unfolded).toContain("BEGIN:VCALENDAR\r\n")
    expect(unfolded).toContain("VERSION:2.0\r\n")
    expect(unfolded).toContain("BEGIN:VTIMEZONE\r\n")
    expect(unfolded).toContain(`TZID:${CAMPAIGN_ICS_TIMEZONE}\r\n`)
    expect(unfolded.match(/BEGIN:VEVENT/g)).toHaveLength(1)
    expect(unfolded).not.toContain("RRULE:")
    expect(unfolded).toContain("TRANSP:TRANSPARENT\r\n")
    expect(unfolded).toContain("STATUS:CONFIRMED\r\n")
    expect(unfolded).toContain(`DTSTART;TZID=${CAMPAIGN_ICS_TIMEZONE}:20270105T090000\r\n`)
    expect(unfolded).toContain(`DTEND;TZID=${CAMPAIGN_ICS_TIMEZONE}:20270105T091500\r\n`)
    expect(unfolded).toContain("SUMMARY:Nhắc mở cam kết: Sách tranh vùng cao\\; 2027\\, phiên bản đặc biệt -\r\n")
    expect(unfolded).toContain("URL:https://give.vn/chien-dich/xay-truong-ban-may\r\n")
    expect(unfolded).toContain("TRIGGER:PT0S\r\n")
    expect(unfolded).toContain("BEGIN:VALARM\r\n")
    expect(unfolded).toContain(`UID:${buildCampaignCalendarUid("launch", "xay-truong-ban-may")}\r\n`)
    expect(buildCampaignCalendarUid("launch", "xay-truong-ban-may")).toMatch(
      /^give-campaign-launch-[0-9a-f]{16}@give\.vn$/
    )

    // Zero PII & zero em-dash
    for (const forbidden of ["GVNOV2026", "donor@example.vn", "0901234567", "\u2014"]) {
      expect(unfolded).not.toContain(forbidden)
    }
    // #1208 / Decree 93 neutrality
    const lower = unfolded.toLowerCase()
    for (const forbidden of ["quá hạn", "nợ", "overdue", "owed", "còn thiếu", "tự trừ"]) {
      expect(lower).not.toContain(forbidden)
    }
    // NFC normalization check
    expect(unfolded).toBe(unfolded.normalize("NFC"))
  })

  it("emits RFC 5545 single-event deadline VCALENDAR handling midnight month rollover cleanly", () => {
    const ics = buildCampaignCalendarIcs(
      makeInput({
        endsAt: "2027-01-31T16:55:00.000Z", // 2027-01-31 23:55 VN -> +15m = 2027-02-01 00:10 VN
      }),
      NOW
    )
    expect(ics).not.toBeNull()
    const unfolded = unfoldIcs(ics!)
    expect(unfolded.match(/BEGIN:VEVENT/g)).toHaveLength(1)
    expect(unfolded).not.toContain("RRULE:")
    expect(unfolded).toContain("TRANSP:TRANSPARENT\r\n")
    expect(unfolded).toContain(`DTSTART;TZID=${CAMPAIGN_ICS_TIMEZONE}:20270131T235500\r\n`)
    expect(unfolded).toContain(`DTEND;TZID=${CAMPAIGN_ICS_TIMEZONE}:20270201T001000\r\n`)
    expect(unfolded).toContain("SUMMARY:Nhắc hạn ủng hộ: Xây trường Bản Mây\r\n")
    expect(unfolded).toContain("TRIGGER:-P1D\r\n")
    expect(unfolded).toContain(`UID:${buildCampaignCalendarUid("deadline", "xay-truong-ban-may")}\r\n`)
    expect(unfolded).toContain("URL:https://give.vn/chien-dich/xay-truong-ban-may\r\n")
  })

  it("triggers a safe Blob download with fixed ASCII filename and revokes the object URL after 10s", () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    const createdBlobs: Blob[] = []
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockImplementation((obj) => {
      createdBlobs.push(obj as Blob)
      return "blob:give-campaign-ics/1"
    })
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    let downloadedName = ""
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      downloadedName = this.download
    })

    const ok = downloadCampaignCalendarIcs(makeInput(), NOW, "../GVNOV2026-donor@example.vn.ics")
    expect(ok).toBe(true)
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(createdBlobs[0]?.type).toBe("text/calendar;charset=utf-8")
    expect(downloadedName).toBe(CAMPAIGN_DEADLINE_ICS_FILENAME)
    expect(clickSpy).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).not.toHaveBeenCalled()

    vi.advanceTimersByTime(10_000)
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:give-campaign-ics/1")
  })

  it("contains zero Safari < 16.4 lookbehinds and zero U+2014 em-dashes in source", () => {
    const source = readFileSync(join(DIR, "campaign-calendar-ics.ts"), "utf8")
    expect(source).not.toMatch(/\(\?<[=!]/)
    expect(source).not.toContain("\u2014")
  })
})
