// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { afterEach, describe, expect, it, vi } from "vitest"

import {
  buildMonthlyPlansIcs,
  buildMonthlyRecurrenceRule,
  clampReminderDay,
  downloadMonthlyPlansIcs,
  escapeIcsText,
  filterActiveIcsPlans,
  foldIcsLine,
  formatIcsUtc,
  MONTHLY_PLAN_ICS_FILENAME,
  MONTHLY_PLAN_ICS_TIMEZONE,
  MONTHLY_PLAN_ICS_URL,
  resolveFirstReminderDate,
  scrubIcsFreeText,
  type MonthlyPlanIcsInput,
} from "./monthly-plan-ics"

const DIR = dirname(fileURLToPath(import.meta.url))
const UTF8_ENCODER = new TextEncoder()

function unfoldIcs(ics: string): string {
  return ics.replace(/\r\n[ \t]/g, "")
}

function makePlan(overrides: Partial<MonthlyPlanIcsInput> = {}): MonthlyPlanIcsInput {
  return {
    id: "44444444-4444-4444-8444-444444444441",
    amount: 200_000,
    dayOfMonth: 5,
    status: "active",
    campaignTitle: "Bữa trưa cho em",
    campaignStatus: "live",
    campaignEndsAt: "2027-06-30T17:00:00.000Z",
    nextPeriod: "2026-12-01",
    ...overrides,
  }
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("monthly-plan-ics RFC 5545 helpers (DOS/Give#1667)", () => {
  it("escapes RFC 5545 special characters in backslash-first order", () => {
    expect(escapeIcsText("A\\B;C,D\r\nE\rF\nG")).toBe("A\\\\B\\;C\\,D\\nE\\nF\\nG")
  })

  it("folds lines strictly at <= 75 UTF-8 octets on Unicode code-point boundaries", () => {
    const longLine = `SUMMARY:Nhắc ủng hộ hằng tháng: ${"Hỗ trợ bữa ăn vùng cao ủ ắ ệ đ ".repeat(6)}`
    const folded = foldIcsLine(longLine)
    const physicalLines = folded.split("\r\n")

    expect(physicalLines.length).toBeGreaterThan(1)
    for (const [idx, part] of physicalLines.entries()) {
      expect(UTF8_ENCODER.encode(part).byteLength).toBeLessThanOrEqual(75)
      if (idx > 0) expect(part.startsWith(" ")).toBe(true)
    }
    expect(unfoldIcs(folded)).toBe(longLine)
  })

  it("clamps day-of-month across 29/30/31 and leap/common February", () => {
    expect(clampReminderDay(2027, 2, 29)).toBe(28)
    expect(clampReminderDay(2028, 2, 29)).toBe(29)
    expect(clampReminderDay(2027, 2, 30)).toBe(28)
    expect(clampReminderDay(2028, 2, 30)).toBe(29)
    expect(clampReminderDay(2027, 4, 31)).toBe(30)
    expect(clampReminderDay(2027, 1, 31)).toBe(31)
    expect(clampReminderDay(2027, 1, 0)).toBe(1)
    expect(clampReminderDay(2027, 1, 99)).toBe(31)
  })

  it("builds exact RFC 5545 RRULEs for regular days and short-month days 29/30/31", () => {
    expect(buildMonthlyRecurrenceRule(5)).toBe("FREQ=MONTHLY;BYMONTHDAY=5")
    expect(buildMonthlyRecurrenceRule(28)).toBe("FREQ=MONTHLY;BYMONTHDAY=28")
    expect(buildMonthlyRecurrenceRule(29)).toBe("FREQ=MONTHLY;BYMONTHDAY=28,29;BYSETPOS=-1")
    expect(buildMonthlyRecurrenceRule(30)).toBe("FREQ=MONTHLY;BYMONTHDAY=28,29,30;BYSETPOS=-1")
    expect(buildMonthlyRecurrenceRule(31)).toBe("FREQ=MONTHLY;BYMONTHDAY=-1")

    const until = new Date("2027-06-30T17:00:00.000Z")
    expect(buildMonthlyRecurrenceRule(15, until)).toBe("FREQ=MONTHLY;BYMONTHDAY=15;UNTIL=20270630T170000Z")
    expect(formatIcsUtc(until)).toBe("20270630T170000Z")
  })

  it("resolves first reminder date in GMT+7 (Asia/Ho_Chi_Minh), honoring nextPeriod and 09:00 cutoff", () => {
    // 08:30 on 05/11/2026 GMT+7 -> still today 05/11
    expect(
      resolveFirstReminderDate(
        { dayOfMonth: 5, nextPeriod: "2026-11-01", campaignEndsAt: "2027-06-30T17:00:00.000Z" },
        new Date("2026-11-05T01:30:00.000Z")
      )
    ).toEqual({ year: 2026, month: 11, day: 5 })

    // 09:30 on 05/11/2026 GMT+7 -> already past 09:00, advances to 05/12
    expect(
      resolveFirstReminderDate(
        { dayOfMonth: 5, nextPeriod: "2026-11-01", campaignEndsAt: "2027-06-30T17:00:00.000Z" },
        new Date("2026-11-05T02:30:00.000Z")
      )
    ).toEqual({ year: 2026, month: 12, day: 5 })

    // Future nextPeriod + day 31 in Feb 2027 (non-leap) -> clamps to Feb 28
    expect(
      resolveFirstReminderDate(
        { dayOfMonth: 31, nextPeriod: "2027-02-01", campaignEndsAt: "2027-06-30T17:00:00.000Z" },
        new Date("2027-01-15T03:00:00.000Z")
      )
    ).toEqual({ year: 2027, month: 2, day: 28 })

    // Campaign ends before the next occurrence -> returns null
    expect(
      resolveFirstReminderDate(
        { dayOfMonth: 25, nextPeriod: "2026-12-01", campaignEndsAt: "2026-12-10T17:00:00.000Z" },
        new Date("2026-11-20T03:00:00.000Z")
      )
    ).toBeNull()
  })

  it("scrubs Decree 13 PII, GV reference codes, control chars, and em-dashes without breaking year ranges", () => {
    const dirty =
      "Bữa trưa\r\n2026-2027 — donor@example.vn 0901234567 +84 912 345 678 1903 1234 5678 90 123456-7890 GV7K2M9Q5 GV-123456\x07"
    const scrubbed = scrubIcsFreeText(dirty)
    expect(scrubbed).toContain("Bữa trưa")
    expect(scrubbed).toContain("2026-2027")
    expect(scrubbed).not.toContain("donor@example.vn")
    expect(scrubbed).not.toContain("0901234567")
    expect(scrubbed).not.toContain("912 345 678")
    expect(scrubbed).not.toContain("1903 1234 5678 90")
    expect(scrubbed).not.toContain("123456-7890")
    expect(scrubbed).not.toContain("GV7K2M9Q5")
    expect(scrubbed).not.toContain("GV-123456")
    expect(scrubbed).not.toContain("\u2014")
    expect(scrubbed).not.toContain("\r")
    expect(scrubbed).not.toContain("\n")
    expect(scrubbed).not.toContain("\x07")

    expect(scrubIcsFreeText("GVNOV2026 donor@test.vn")).toBe("Chiến dịch trên Give")
  })

  it("emits a valid CRLF RFC 5545 VCALENDAR with GMT+7 VTIMEZONE, strict give.vn URL, zero PII, and #1208 voluntary copy", () => {
    const now = new Date("2026-11-20T03:00:00.000Z")
    const ics = buildMonthlyPlansIcs(
      [
        makePlan({
          campaignTitle: "Bữa trưa; vùng cao, 2026 — GVNOV2026 donor@example.vn 0901234567 1234567890",
        }),
        makePlan({
          id: "44444444-4444-4444-8444-444444444442",
          dayOfMonth: 30,
          nextPeriod: "2027-02-01",
          campaignTitle: "Thư viện bản xa",
        }),
        makePlan({
          id: "ended-plan",
          status: "ended",
          campaignTitle: "Kế hoạch đã dừng",
        }),
        makePlan({
          id: "susp-plan",
          campaignStatus: "suspended",
          campaignTitle: "Chiến dịch tạm dừng",
        }),
        makePlan({
          id: "expired-plan",
          campaignEndsAt: "2026-10-01T00:00:00.000Z",
          campaignTitle: "Chiến dịch đã kết thúc",
        }),
      ],
      now
    )

    expect(ics).not.toBeNull()
    expect(ics!.endsWith("\r\n")).toBe(true)
    // Every LF must be preceded by CR (strict CRLF line endings)
    expect(ics!.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/)

    // Every physical line <= 75 UTF-8 octets
    for (const line of ics!.split("\r\n")) {
      expect(UTF8_ENCODER.encode(line).byteLength).toBeLessThanOrEqual(75)
    }

    const unfolded = unfoldIcs(ics!)
    expect(unfolded).toContain("BEGIN:VCALENDAR\r\n")
    expect(unfolded).toContain("VERSION:2.0\r\n")
    expect(unfolded).toContain("BEGIN:VTIMEZONE\r\n")
    expect(unfolded).toContain(`TZID:${MONTHLY_PLAN_ICS_TIMEZONE}\r\n`)
    expect(unfolded).toContain(`DTSTART;TZID=${MONTHLY_PLAN_ICS_TIMEZONE}:20261205T090000\r\n`)
    expect(unfolded).toContain(`DTSTART;TZID=${MONTHLY_PLAN_ICS_TIMEZONE}:20270228T090000\r\n`)
    expect(unfolded).toContain("RRULE:FREQ=MONTHLY;BYMONTHDAY=5;UNTIL=20270630T170000Z\r\n")
    expect(unfolded).toContain("RRULE:FREQ=MONTHLY;BYMONTHDAY=28,29,30;BYSETPOS=-1;UNTIL=20270630T170000Z\r\n")
    expect(unfolded).toContain(`URL:${MONTHLY_PLAN_ICS_URL}\r\n`)
    expect(unfolded).toContain("SUMMARY:Nhắc ủng hộ hằng tháng: Bữa trưa\\; vùng cao\\, 2026 -\r\n")
    expect(unfolded).toContain("200.000 ₫/tháng")
    expect(unfolded).toContain("BEGIN:VALARM\r\n")

    // Strictly 2 VEVENTs (ended, suspended, expired excluded)
    expect(unfolded.match(/BEGIN:VEVENT/g)).toHaveLength(2)
    expect(unfolded).not.toContain("Kế hoạch đã dừng")
    expect(unfolded).not.toContain("Chiến dịch tạm dừng")
    expect(unfolded).not.toContain("Chiến dịch đã kết thúc")

    // Decree 13 zero-PII & no raw plan UUID in UID
    expect(unfolded).not.toContain("GVNOV2026")
    expect(unfolded).not.toContain("donor@example.vn")
    expect(unfolded).not.toContain("0901234567")
    expect(unfolded).not.toContain("1234567890")
    expect(unfolded).not.toContain("44444444-4444-4444-8444-444444444441")
    expect(unfolded).not.toContain("\u2014")

    // #1208 / Decree 93 neutrality
    const lower = unfolded.toLowerCase()
    for (const forbidden of ["quá hạn", "nợ", "overdue", "owed", "còn thiếu", "tự trừ"]) {
      expect(lower).not.toContain(forbidden)
    }

    // Re-running with the same plan ID produces identical stable UIDs
    const secondIcs = buildMonthlyPlansIcs([makePlan()], now)!
    const uid1 = /UID:([^\r\n]+)/.exec(unfoldIcs(ics!))?.[1]
    const uid2 = /UID:([^\r\n]+)/.exec(unfoldIcs(secondIcs))?.[1]
    expect(uid1).toBeDefined()
    expect(uid1).toBe(uid2)
    expect(uid1).toMatch(/^give-plan-[0-9a-f]{16}@give\.vn$/)
  })

  it("returns null when no active eligible plan exists", () => {
    expect(buildMonthlyPlansIcs([])).toBeNull()
    expect(filterActiveIcsPlans([makePlan({ status: "ended" })])).toEqual([])
    expect(buildMonthlyPlansIcs([makePlan({ amount: 0 })])).toBeNull()
  })

  it("triggers a safe Blob download with fixed ASCII filename and revokes the object URL", () => {
    vi.useFakeTimers()
    const createdBlobs: Blob[] = []
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockImplementation((obj) => {
      createdBlobs.push(obj as Blob)
      return "blob:give-test/ics"
    })
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    let clickedDownload = ""
    let clickedHref = ""
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      clickedDownload = this.download
      clickedHref = this.href
    })

    const ok = downloadMonthlyPlansIcs(
      [makePlan()],
      new Date("2026-11-20T03:00:00.000Z"),
      "../GVNOV2026-donor@example.vn.ics"
    )
    expect(ok).toBe(true)
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(createdBlobs[0]?.type).toBe("text/calendar;charset=utf-8")
    expect(clickedHref).toBe("blob:give-test/ics")
    expect(clickedDownload).toBe(MONTHLY_PLAN_ICS_FILENAME)
    expect(clickSpy).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1000)
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:give-test/ics")
  })

  it("contains zero Safari < 16.4 regex lookbehinds and zero U+2014 em-dashes in source", () => {
    const source = readFileSync(join(DIR, "monthly-plan-ics.ts"), "utf8")
    expect(source).not.toMatch(/\(\?<[=!]/)
    expect(source).not.toContain("\u2014")
  })
})
