// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { CampaignMomentumStrip, computeMomentumStripState } from "./CampaignMomentumStrip"

// 2026-12-30 10:00:00 Asia/Ho_Chi_Minh (UTC+7)
const NOW_ISO = "2026-12-30T03:00:00.000Z"

function parseDoc(html: string) {
  const win = new Window()
  win.document.body.innerHTML = html
  return win.document
}

describe("CampaignMomentumStrip (DOS/Give#1636)", () => {
  describe("upcoming state", () => {
    it("renders 'Sắp mở sau N ngày' with projected start and end dates on pre-launch campaigns", () => {
      const html = renderToStaticMarkup(
        createElement(CampaignMomentumStrip, {
          status: "approved",
          type: "give",
          raisedAmount: 0,
          goalAmount: 100_000_000,
          startsAt: "2027-01-01T03:00:00.000Z", // +2 VN calendar days (01/01/2027)
          endsAt: "2027-01-31T03:00:00.000Z",
          nowIso: NOW_ISO,
          isPrelaunch: true,
          showProgress: false,
        })
      )
      const doc = parseDoc(html)
      const strip = doc.querySelector('[data-slot="campaign-momentum-strip"]')!
      expect(strip.getAttribute("data-phase")).toBe("upcoming")
      expect(strip.getAttribute("data-urgent")).toBeNull()
      expect(strip.className).toContain("bg-primary-soft")
      expect(strip.textContent).toContain("Sắp mở sau 2 ngày")
      expect(strip.textContent).toContain("Dự kiến mở ngày 01/01/2027")
      expect(strip.textContent).toContain("Kết thúc 31/01/2027")
      expect(doc.querySelector('[data-slot="momentum-goal-gap"]')).toBeNull()
      const times = [...strip.querySelectorAll("time")].map((el) => el.getAttribute("dateTime"))
      expect(times).toEqual(["2027-01-01T03:00:00.000Z", "2027-01-01T03:00:00.000Z", "2027-01-31T03:00:00.000Z"])
    })

    it("renders 'Sắp mở trong hôm nay' on the same Vietnam calendar day and never contradicts formatDate across midnight", () => {
      const sameDay = computeMomentumStripState({
        status: "live",
        type: "give",
        raisedAmount: 0,
        goalAmount: 50_000_000,
        startsAt: "2026-12-30T14:00:00.000Z", // 21:00 VN same day
        endsAt: "2027-01-15T03:00:00.000Z",
        nowIso: NOW_ISO,
      })
      expect(sameDay?.phase).toBe("upcoming")
      expect(sameDay?.headline).toBe("Sắp mở trong hôm nay")

      const nextVnDay = computeMomentumStripState({
        status: "live",
        type: "give",
        raisedAmount: 0,
        goalAmount: 50_000_000,
        startsAt: "2026-12-30T17:30:00.000Z", // 2026-12-31 00:30 VN (14.5h away)
        endsAt: "2027-01-15T03:00:00.000Z",
        nowIso: NOW_ISO,
      })
      expect(nextVnDay?.phase).toBe("upcoming")
      expect(nextVnDay?.headline).toBe("Sắp mở sau 1 ngày")
    })

    it("hides countdown when showTimeRemaining is false while keeping projected date line", () => {
      const state = computeMomentumStripState({
        status: "approved",
        type: "give",
        raisedAmount: 0,
        goalAmount: 50_000_000,
        startsAt: "2027-01-05T03:00:00.000Z",
        nowIso: NOW_ISO,
        isPrelaunch: true,
        showTimeRemaining: false,
      })
      expect(state?.phase).toBe("upcoming")
      expect(state?.headline).toBeNull()
      expect(state?.tone).toBe("neutral")
      expect(state?.metaNote).toBe("Dự kiến mở ngày 05/01/2027")
    })
  })

  describe("active state", () => {
    it("renders calm 'Còn N ngày' and verified goal gap when more than 3 days remain", () => {
      const html = renderToStaticMarkup(
        createElement(CampaignMomentumStrip, {
          status: "live",
          type: "give",
          raisedAmount: 35_000_000,
          goalAmount: 100_000_000,
          endsAt: "2027-01-09T03:00:00.000Z", // +10 days
          nowIso: NOW_ISO,
        })
      )
      const doc = parseDoc(html)
      const strip = doc.querySelector('[data-slot="campaign-momentum-strip"]')!
      expect(strip.getAttribute("data-phase")).toBe("active")
      expect(strip.getAttribute("data-urgent")).toBeNull()
      expect(strip.className).toContain("bg-surface")
      expect(strip.textContent).toContain("Còn 10 ngày")
      expect(strip.textContent).toContain("Còn thiếu 65.000.000\u00A0₫ để đạt mục tiêu")
      expect(strip.textContent).toContain("Kết thúc 09/01/2027")
    })

    it("uses Math.ceil(remainingMs / 86_400_000) to agree with daysLeft() on 23:59 VN deadlines", () => {
      // 2026-12-30 10:00 VN -> 2027-01-02 23:59 VN = 85h59m -> ceil = 4 days (not 3!)
      const lateDeadline = computeMomentumStripState({
        status: "live",
        type: "give",
        raisedAmount: 50_000_000,
        goalAmount: 100_000_000,
        endsAt: "2027-01-02T16:59:00.000Z",
        nowIso: NOW_ISO,
      })
      expect(lateDeadline?.phase).toBe("active")
      expect(lateDeadline?.isUrgent).toBe(false)
      expect(lateDeadline?.headline).toBe("Còn 4 ngày")

      // 2026-12-30 08:00 VN -> 2026-12-31 23:00 VN = 39h -> ceil = 2 days (not 1!)
      const urgentLateDeadline = computeMomentumStripState({
        status: "live",
        type: "give",
        raisedAmount: 50_000_000,
        goalAmount: 100_000_000,
        endsAt: "2026-12-31T16:00:00.000Z",
        nowIso: "2026-12-30T01:00:00.000Z",
      })
      expect(urgentLateDeadline?.phase).toBe("active")
      expect(urgentLateDeadline?.isUrgent).toBe(true)
      expect(urgentLateDeadline?.headline).toBe("Còn 2 ngày cuối")
    })

    it("highlights final 3 days with warning urgency tone ('Còn 3 ngày cuối')", () => {
      const html = renderToStaticMarkup(
        createElement(CampaignMomentumStrip, {
          status: "live",
          type: "give",
          raisedAmount: 82_000_000,
          goalAmount: 100_000_000,
          endsAt: "2027-01-02T03:00:00.000Z", // +3 days
          nowIso: NOW_ISO,
        })
      )
      const doc = parseDoc(html)
      const strip = doc.querySelector('[data-slot="campaign-momentum-strip"]')!
      expect(strip.getAttribute("data-phase")).toBe("active")
      expect(strip.getAttribute("data-urgent")).toBe("true")
      expect(strip.className).toContain("bg-warning-soft")
      expect(strip.textContent).toContain("Còn 3 ngày cuối")
      expect(strip.textContent).toContain("Còn thiếu 18.000.000\u00A0₫ để đạt mục tiêu")
    })

    it("formats < 24h countdown in hours and minutes without rounding to 24 hours or 60 minutes", () => {
      const almostDay = computeMomentumStripState({
        status: "live",
        type: "give",
        raisedAmount: 90_000_000,
        goalAmount: 100_000_000,
        endsAt: "2026-12-31T02:59:10.000Z", // 23h 59m 10s
        nowIso: NOW_ISO,
      })
      expect(almostDay?.isUrgent).toBe(true)
      expect(almostDay?.tone).toBe("warning")
      expect(almostDay?.headline).toBe("Còn 23 giờ 59 phút")

      const exactHours = computeMomentumStripState({
        status: "live",
        type: "give",
        raisedAmount: 90_000_000,
        goalAmount: 100_000_000,
        endsAt: "2026-12-30T08:00:20.000Z", // 5h 0m 20s
        nowIso: NOW_ISO,
      })
      expect(exactHours?.headline).toBe("Còn 5 giờ")

      const underHour = computeMomentumStripState({
        status: "live",
        type: "give",
        raisedAmount: 90_000_000,
        goalAmount: 100_000_000,
        endsAt: "2026-12-30T03:45:00.000Z", // 45m
        nowIso: NOW_ISO,
      })
      expect(underHour?.headline).toBe("Còn 45 phút")

      const rollingHour = computeMomentumStripState({
        status: "live",
        type: "give",
        raisedAmount: 90_000_000,
        goalAmount: 100_000_000,
        endsAt: "2026-12-30T03:59:30.000Z", // 59m 30s -> rolls up cleanly to 1 giờ
        nowIso: NOW_ISO,
      })
      expect(rollingHour?.headline).toBe("Còn 1 giờ")

      const finalSeconds = computeMomentumStripState({
        status: "live",
        type: "give",
        raisedAmount: 90_000_000,
        goalAmount: 100_000_000,
        endsAt: "2026-12-30T03:00:15.000Z", // 15s -> minimum 1 phút
        nowIso: NOW_ISO,
      })
      expect(finalSeconds?.headline).toBe("Còn 1 phút")
    })

    it("respects showProgress=false by hiding goal gap and goal-reached disclosure", () => {
      const underGoal = renderToStaticMarkup(
        createElement(CampaignMomentumStrip, {
          status: "live",
          type: "give",
          raisedAmount: 10_000_000,
          goalAmount: 100_000_000,
          endsAt: "2027-01-01T03:00:00.000Z",
          nowIso: NOW_ISO,
          showProgress: false,
        })
      )
      expect(underGoal).toContain("Còn 2 ngày cuối")
      expect(underGoal).not.toContain("Còn thiếu")
      expect(underGoal).not.toContain("90.000.000")

      const overGoal = computeMomentumStripState({
        status: "live",
        type: "give",
        raisedAmount: 150_000_000,
        goalAmount: 100_000_000,
        endsAt: "2027-01-01T03:00:00.000Z",
        nowIso: NOW_ISO,
        showProgress: false,
      })
      expect(overGoal?.phase).toBe("active")
      expect(overGoal?.headline).toBe("Còn 2 ngày cuối")
      expect(overGoal?.goalGapVnd).toBeNull()
    })

    it("returns null when there is no date, no countdown, and showProgress is false", () => {
      const html = renderToStaticMarkup(
        createElement(CampaignMomentumStrip, {
          status: "live",
          type: "give",
          raisedAmount: 10_000_000,
          goalAmount: 100_000_000,
          endsAt: null,
          nowIso: NOW_ISO,
          showProgress: false,
        })
      )
      expect(html).toBe("")
    })

    it("fails safe to null when nowIso is invalid instead of falling back to Date.now()", () => {
      expect(
        computeMomentumStripState({
          status: "live",
          type: "give",
          raisedAmount: 10_000_000,
          goalAmount: 100_000_000,
          endsAt: "2027-01-01T03:00:00.000Z",
          nowIso: "not-a-date",
        })
      ).toBeNull()
    })

    it("respects showTimeRemaining=false while keeping goal gap and plain end date", () => {
      const html = renderToStaticMarkup(
        createElement(CampaignMomentumStrip, {
          status: "live",
          type: "give",
          raisedAmount: 25_000_000,
          goalAmount: 100_000_000,
          endsAt: "2027-01-01T03:00:00.000Z",
          nowIso: NOW_ISO,
          showTimeRemaining: false,
        })
      )
      const doc = parseDoc(html)
      const text = doc.body.textContent ?? ""
      expect(text).not.toContain("ngày cuối")
      expect(text).toContain("Còn thiếu")
      expect(text).toContain("75.000.000")
      expect(text).toContain("Kết thúc 01/01/2027")
      expect(doc.querySelector("time")?.getAttribute("dateTime")).toBe("2027-01-01T03:00:00.000Z")
    })
  })

  describe("goal_reached state", () => {
    it("celebrates verified goal completion with remaining countdown for live give and back campaigns", () => {
      const giveHtml = renderToStaticMarkup(
        createElement(CampaignMomentumStrip, {
          status: "live",
          type: "give",
          raisedAmount: 120_000_000,
          goalAmount: 100_000_000,
          endsAt: "2027-01-02T03:00:00.000Z",
          nowIso: NOW_ISO,
        })
      )
      const giveDoc = parseDoc(giveHtml)
      const strip = giveDoc.querySelector('[data-slot="campaign-momentum-strip"]')!
      expect(strip.getAttribute("data-phase")).toBe("goal_reached")
      expect(strip.getAttribute("data-urgent")).toBeNull()
      expect(strip.className).toContain("bg-primary-soft")
      expect(strip.textContent).toContain("Đã đạt mục tiêu")
      expect(strip.textContent).toContain("Vẫn đang nhận ủng hộ")
      expect(strip.textContent).toContain("Còn 3 ngày cuối")
      expect(strip.textContent).not.toContain("Còn thiếu")

      const backState = computeMomentumStripState({
        status: "live",
        type: "back",
        raisedAmount: 100_000_000,
        goalAmount: 100_000_000,
        endsAt: "2027-01-10T03:00:00.000Z",
        nowIso: NOW_ISO,
      })
      expect(backState?.phase).toBe("goal_reached")
      expect(backState?.metaNote).toContain("Vẫn đang nhận cam kết")

      const notAccepting = computeMomentumStripState({
        status: "live",
        type: "give",
        raisedAmount: 120_000_000,
        goalAmount: 100_000_000,
        endsAt: "2027-01-10T03:00:00.000Z",
        nowIso: NOW_ISO,
        isAccepting: false,
      })
      expect(notAccepting?.phase).toBe("goal_reached")
      expect(notAccepting?.metaNote).toBe("Kết thúc 10/01/2027")
      expect(notAccepting?.metaNote).not.toContain("Vẫn đang nhận")

      const urgentNotAccepting = computeMomentumStripState({
        status: "live",
        type: "give",
        raisedAmount: 40_000_000,
        goalAmount: 100_000_000,
        endsAt: "2027-01-01T03:00:00.000Z",
        nowIso: NOW_ISO,
        isAccepting: false,
      })
      expect(urgentNotAccepting?.phase).toBe("active")
      expect(urgentNotAccepting?.tone).toBe("neutral")
      expect(urgentNotAccepting?.isUrgent).toBe(false)

      const prelaunchPastEnd = computeMomentumStripState({
        status: "approved",
        type: "give",
        raisedAmount: 0,
        goalAmount: 100_000_000,
        startsAt: "2027-01-05T03:00:00.000Z",
        endsAt: "2026-12-20T03:00:00.000Z",
        nowIso: NOW_ISO,
        isPrelaunch: true,
        showProgress: false,
      })
      expect(prelaunchPastEnd?.phase).toBe("upcoming")
      expect(prelaunchPastEnd?.headline).toBe("Sắp mở sau 6 ngày")
      expect(prelaunchPastEnd?.metaNote).toContain("Dự kiến mở ngày 05/01/2027")
    })
  })

  describe("ended and halted states", () => {
    it("shows succeeded, failed, closed, expired, suspended, cancelled, and paymentsStopped states calmly", () => {
      const succeeded = computeMomentumStripState({
        status: "succeeded",
        type: "back",
        raisedAmount: 100_000_000,
        goalAmount: 100_000_000,
        endsAt: "2026-12-20T03:00:00.000Z",
        nowIso: NOW_ISO,
      })
      expect(succeeded?.phase).toBe("ended")
      expect(succeeded?.tone).toBe("brand")
      expect(succeeded?.headline).toBe("Đã đạt mục tiêu")
      expect(succeeded?.metaNote).toBe("Đã kết thúc · Ngày 20/12/2026")

      const settlingOpenEnd = computeMomentumStripState({
        status: "settling",
        type: "back",
        raisedAmount: 40_000_000,
        goalAmount: 100_000_000,
        endsAt: "2027-01-10T03:00:00.000Z",
        nowIso: NOW_ISO,
      })
      expect(settlingOpenEnd?.phase).toBe("ended")
      expect(settlingOpenEnd?.tone).toBe("neutral")
      expect(settlingOpenEnd?.headline).toBe("Đang tất toán")
      expect(settlingOpenEnd?.goalGapVnd).toBeNull()

      const settlingWon = computeMomentumStripState({
        status: "settling",
        type: "back",
        raisedAmount: 120_000_000,
        goalAmount: 100_000_000,
        endsAt: "2027-01-10T03:00:00.000Z",
        nowIso: NOW_ISO,
      })
      expect(settlingWon?.phase).toBe("ended")
      expect(settlingWon?.tone).toBe("brand")
      expect(settlingWon?.headline).toBe("Đã đạt mục tiêu")
      expect(settlingWon?.metaNote).toBe("Đang tất toán · Ngày 10/01/2027")

      const succeededHiddenProgress = computeMomentumStripState({
        status: "succeeded",
        type: "back",
        raisedAmount: 100_000_000,
        goalAmount: 100_000_000,
        endsAt: "2026-12-20T03:00:00.000Z",
        nowIso: NOW_ISO,
        showProgress: false,
      })
      expect(succeededHiddenProgress?.headline).toBe("Đã kết thúc")
      expect(succeededHiddenProgress?.tone).toBe("neutral")

      const failed = computeMomentumStripState({
        status: "failed",
        type: "back",
        raisedAmount: 40_000_000,
        goalAmount: 100_000_000,
        endsAt: "2026-12-20T03:00:00.000Z",
        nowIso: NOW_ISO,
      })
      expect(failed?.phase).toBe("ended")
      expect(failed?.tone).toBe("neutral")
      expect(failed?.headline).toBe("Đã kết thúc")
      expect(failed?.metaNote).toBe("Chưa đạt mục tiêu · Ngày 20/12/2026")

      const expired = computeMomentumStripState({
        status: "live",
        type: "give",
        raisedAmount: 40_000_000,
        goalAmount: 100_000_000,
        endsAt: "2026-12-29T03:00:00.000Z",
        nowIso: NOW_ISO,
      })
      expect(expired?.phase).toBe("ended")
      expect(expired?.tone).toBe("neutral")
      expect(expired?.headline).toBe("Đã kết thúc")
      expect(expired?.goalGapVnd).toBeNull()

      const suspended = computeMomentumStripState({
        status: "suspended",
        type: "give",
        raisedAmount: 40_000_000,
        goalAmount: 100_000_000,
        endsAt: "2027-01-10T03:00:00.000Z",
        nowIso: NOW_ISO,
      })
      expect(suspended?.headline).toBe("Đang tạm dừng")
      expect(suspended?.tone).toBe("neutral")

      const cancelled = computeMomentumStripState({
        status: "cancelled",
        type: "give",
        raisedAmount: 0,
        goalAmount: 100_000_000,
        endsAt: "2027-01-10T03:00:00.000Z",
        nowIso: NOW_ISO,
      })
      expect(cancelled?.headline).toBe("Đã hủy")
      expect(cancelled?.metaNote).toBeNull()

      const stopped = computeMomentumStripState({
        status: "live",
        type: "give",
        raisedAmount: 40_000_000,
        goalAmount: 100_000_000,
        endsAt: "2027-01-01T03:00:00.000Z",
        nowIso: NOW_ISO,
        paymentsStopped: true,
      })
      expect(stopped?.phase).toBe("stopped")
      expect(stopped?.headline).toBe("Đã tạm ngưng nhận ủng hộ")
      expect(stopped?.tone).toBe("neutral")
      expect(stopped?.goalGapVnd).toBeNull()

      const stoppedFutureStart = computeMomentumStripState({
        status: "live",
        type: "give",
        raisedAmount: 0,
        goalAmount: 100_000_000,
        startsAt: "2027-01-05T03:00:00.000Z",
        endsAt: "2027-01-20T03:00:00.000Z",
        nowIso: NOW_ISO,
        paymentsStopped: true,
      })
      expect(stoppedFutureStart?.phase).toBe("stopped")
      expect(stoppedFutureStart?.headline).toBe("Đã tạm ngưng nhận ủng hộ")
    })
  })

  it("stays deterministic, semantic-token-only, borderless, lookbehind-free, and em-dash-free", () => {
    const source = readFileSync(resolve(import.meta.dirname, "CampaignMomentumStrip.tsx"), "utf8")
    const codeOnly = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")
    expect(source).not.toContain("\u2014")
    expect(codeOnly).not.toContain("(?<!")
    expect(codeOnly).not.toContain("Date.now(")
    expect(codeOnly).not.toContain("new Date(")
    expect(codeOnly).not.toContain("Set-Cookie")
    expect(codeOnly).not.toMatch(
      /\b(?:bg|text|border)-(?:red|amber|emerald|green|gray|slate|zinc|neutral|blue|orange)-\d+/
    )
    expect(source).not.toContain("use client")
    expect(codeOnly).not.toMatch(/\bborder(?:-[trblxy])?\b/)
  })
})
