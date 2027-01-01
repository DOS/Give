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
  stablePlanUidDigest,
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

    // Unparseable campaignEndsAt fails closed
    expect(
      resolveFirstReminderDate(
        { dayOfMonth: 5, nextPeriod: "2026-12-01", campaignEndsAt: "not-a-date" },
        new Date("2026-11-20T03:00:00.000Z")
      )
    ).toBeNull()
  })

  it("scrubs Decree 13 PII, GV code variants, invisible chars, and em-dashes while preserving dates and VND amounts", () => {
    const dirty = [
      "Bữa trưa\r\n2026-2027 ngày 01/01/2026",
      "— donor@example.vn",
      "0901234567 (028) 3823 4567 (090) 123 4567 (024) 3944-5566",
      "(+84) 90 123 45 67 (+84) 901 234 567 +84 (0) 901 234 567",
      "1903 1234 5678 90 123456-7890 101 100 4123456 123 4567890 1234 5678",
      "12 34 56 78 90 1234 5678 9 190 34 567 890 1903/1234/5678/90",
      "1903\u20131234\u20135678\u201390 1903 1234 5678 9012 34 9704 15 1234567890",
      "123456789012345678901 090\u200b123\u200b4567",
      "GV7K2M9Q5 GV-123456 GV 7K2M9Q5 GV 123456 GV 7K2M 9Q5 GV-7K2M-9Q5",
      "GV_1234_5678 donor_GV7K2M9Q5 GV\u200b7K2M9Q5\x07",
      "abcGV123456 donorGV7K2M9Q5 abcGV-1234-5678",
    ].join(" ")

    const scrubbed = scrubIcsFreeText(dirty)
    expect(scrubbed).toContain("Bữa trưa")
    expect(scrubbed).toContain("2026-2027")
    expect(scrubbed).toContain("01/01/2026")
    for (const leak of [
      "donor@example.vn",
      "0901234567",
      "3823",
      "3944",
      "901 234",
      "1903",
      "4123456",
      "4567890",
      "5678",
      "9704",
      "123456789012345678901",
      "7K2M",
      "9Q5",
      "123456",
      "5678",
      "\u2013",
      "\u2014",
      "\u200b",
      "\r",
      "\n",
      "\x07",
    ]) {
      expect(scrubbed, `expected scrubbed text not to contain ${JSON.stringify(leak)}`).not.toContain(leak)
    }

    // Preserves explicit dot-grouped VND currency amounts (no false positive on campaigns mentioning target VND)
    expect(scrubIcsFreeText("Góp 500.000.000 đồng xây cầu")).toBe("Góp 500.000.000 đồng xây cầu")
    expect(scrubIcsFreeText("Quỹ 100.000.000₫ cho em")).toBe("Quỹ 100.000.000₫ cho em")
    expect(scrubIcsFreeText("Quỹ 10.000.000 VND")).toBe("Quỹ 10.000.000 VND")
    // Preserves plain Vietnamese abbreviation without code digits or when digits appear only in a later token
    expect(scrubIcsFreeText("Học bổng GV Toán vùng cao")).toBe("Học bổng GV Toán vùng cao")
    expect(scrubIcsFreeText("Quỹ hỗ trợ GV THPT 2026")).toBe("Quỹ hỗ trợ GV THPT 2026")
    expect(scrubIcsFreeText("GV THCS 2026")).toBe("GV THCS 2026")
    expect(scrubIcsFreeText("donorGV THPT 2026")).toBe("donorGV THPT 2026")
    expect(scrubIcsFreeText("Quà Tết CBGV 2026")).toBe("Quà Tết CBGV 2026")
    expect(scrubIcsFreeText("CBGV-2026")).toBe("CBGV-2026")
    expect(scrubIcsFreeText("CBGV 500 suất")).toBe("CBGV 500 suất")
    expect(scrubIcsFreeText("Quà Tết CBGV 2026 cho em")).toBe("Quà Tết CBGV 2026 cho em")
    expect(scrubIcsFreeText("CBGV 500 em nhỏ")).toBe("CBGV 500 em nhỏ")
    expect(scrubIcsFreeText("CBGV 1000 em nhỏ")).toBe("CBGV 1000 em nhỏ")
    expect(scrubIcsFreeText("CBGV 1000 sinh viên")).toBe("CBGV 1000 sinh viên")
    expect(scrubIcsFreeText("CBGV 2026-2027")).toBe("CBGV 2026-2027")
    expect(scrubIcsFreeText("CBGV 2026 THPT")).toBe("CBGV 2026 THPT")
    expect(scrubIcsFreeText("CBGV 2026 THPT Chu Văn An")).toBe("CBGV 2026 THPT Chu Văn An")
    expect(scrubIcsFreeText("CBGV 2026 Trung tâm")).toBe("CBGV 2026 Trung tâm")
    expect(scrubIcsFreeText("CBGV 2026 - 500 suất")).toBe("CBGV 2026 - 500 suất")
    expect(scrubIcsFreeText("Quỹ CBGV 100.000.000đ")).toBe("Quỹ CBGV 100.000.000đ")
    // Scrubs letter-glued GV reference codes containing digits (contiguous, dashed, and spaced)
    expect(scrubIcsFreeText("abcGV123456")).not.toContain("123456")
    expect(scrubIcsFreeText("donorGV7K2M9Q5")).not.toContain("7K2M9Q5")
    expect(scrubIcsFreeText("abcGV-1234-5678")).not.toContain("1234")
    expect(scrubIcsFreeText("donorGV 7K2M9Q5")).not.toContain("7K2M9Q5")
    expect(scrubIcsFreeText("donorGV 7K2M 9Q5")).not.toContain("9Q5")
    expect(scrubIcsFreeText("donorGV 234 KMNP")).not.toContain("234")
    expect(scrubIcsFreeText("donorGV 234 KMNP")).not.toContain("KMNP")
    expect(scrubIcsFreeText("donorGV 1234 EM")).not.toContain("1234")
    expect(scrubIcsFreeText("donorGV 12345 ABCD")).not.toContain("12345")
    expect(scrubIcsFreeText("donorGV 1234 ABCD")).not.toContain("1234")
    expect(scrubIcsFreeText("donorGV 2026 - 12345")).not.toContain("12345")
    expect(scrubIcsFreeText("donorGV KMNP-234")).not.toContain("234")
    expect(scrubIcsFreeText("donorGV-KMN-P234")).not.toContain("234")
    // Linear-time guard against repeated GV prefix ReDoS input
    const startedAt = performance.now()
    scrubIcsFreeText("GV".repeat(5000))
    expect(performance.now() - startedAt).toBeLessThan(200)
    // Falls back cleanly when everything is scrubbed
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
          uidDigest: stablePlanUidDigest("44444444-4444-4444-8444-444444444442"),
          dayOfMonth: 30,
          nextPeriod: "2027-02-01",
          campaignTitle: "Thư viện bản xa".normalize("NFD"),
        }),
        makePlan({
          id: "null-campaign-plan",
          campaignStatus: null,
          campaignEndsAt: null,
          campaignTitle: "Chiến dịch không còn công khai",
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
        makePlan({
          id: "bad-date-plan",
          campaignEndsAt: "invalid-iso",
          campaignTitle: "Ngày không hợp lệ",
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
    // UNTIL subtracts 1s from campaignEndsAt so an occurrence at exact endsAt is excluded
    expect(unfolded).toContain("RRULE:FREQ=MONTHLY;BYMONTHDAY=5;UNTIL=20270630T165959Z\r\n")
    expect(unfolded).toContain("RRULE:FREQ=MONTHLY;BYMONTHDAY=28,29,30;BYSETPOS=-1;UNTIL=20270630T165959Z\r\n")
    expect(unfolded).toContain(`URL:${MONTHLY_PLAN_ICS_URL}\r\n`)
    expect(unfolded).toContain("SUMMARY:Nhắc ủng hộ hằng tháng: Bữa trưa\\; vùng cao\\, 2026 -\r\n")
    expect(unfolded).toContain("SUMMARY:Nhắc ủng hộ hằng tháng: Thư viện bản xa\r\n")
    expect(unfolded).toContain("200.000 ₫/tháng")
    expect(unfolded).toContain("xóa hoặc cập nhật sự kiện tương ứng trong ứng dụng lịch")
    expect(unfolded).toContain("BEGIN:VALARM\r\n")

    // Strictly 2 VEVENTs (null-campaign, ended, suspended, expired, bad-date excluded)
    expect(unfolded.match(/BEGIN:VEVENT/g)).toHaveLength(2)
    expect(unfolded).not.toContain("Chiến dịch không còn công khai")
    expect(unfolded).not.toContain("Kế hoạch đã dừng")
    expect(unfolded).not.toContain("Chiến dịch tạm dừng")
    expect(unfolded).not.toContain("Chiến dịch đã kết thúc")
    expect(unfolded).not.toContain("Ngày không hợp lệ")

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

  it("fails closed when campaignStatus is missing/null, amount rounds to 0, or no active plan exists", () => {
    expect(buildMonthlyPlansIcs([])).toBeNull()
    expect(filterActiveIcsPlans([makePlan({ status: "ended" })])).toEqual([])
    expect(filterActiveIcsPlans([makePlan({ campaignStatus: null })])).toEqual([])
    expect(filterActiveIcsPlans([makePlan({ amount: 0.4 })])).toEqual([])
    expect(buildMonthlyPlansIcs([makePlan({ amount: 0 })])).toBeNull()
  })

  it("triggers a safe Blob download with fixed ASCII filename and revokes the object URL after 10s", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-11-20T03:00:00.000Z"))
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

    vi.advanceTimersByTime(10_000)
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:give-test/ics")
  })

  it("contains zero Safari < 16.4 regex lookbehinds and zero U+2014 em-dashes in source", () => {
    const source = readFileSync(join(DIR, "monthly-plan-ics.ts"), "utf8")
    expect(source).not.toMatch(/\(\?<[=!]/)
    expect(source).not.toContain("\u2014")
  })
})
