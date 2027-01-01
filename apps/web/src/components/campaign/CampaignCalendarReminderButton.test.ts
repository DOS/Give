// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { CAMPAIGN_DEADLINE_ICS_FILENAME, CAMPAIGN_LAUNCH_ICS_FILENAME } from "@/lib/campaign-calendar-ics"

import { CampaignCalendarReminderButton } from "./CampaignCalendarReminderButton"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => {
    root.unmount()
  })
  container.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("CampaignCalendarReminderButton (DOS/Give#1677, Give v127B)", () => {
  it("downloads a pre-launch .ics Blob with fixed ASCII filename and announces status", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-30T03:00:00.000Z"))
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:give-launch/1")
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    let downloadedName = ""
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      downloadedName = this.download
    })

    await act(async () => {
      root.render(
        createElement(CampaignCalendarReminderButton, {
          slug: "xay-truong-ban-may",
          title: "Xây trường Bản Mây",
          type: "give",
          status: "approved",
          kind: "launch",
          startsAt: "2027-01-05T02:00:00.000Z",
          prelaunchPublic: true,
        })
      )
    })

    const button = container.querySelector(
      '[data-slot="campaign-calendar-reminder-button"]'
    ) as HTMLButtonElement | null
    expect(button).not.toBeNull()
    expect(button?.getAttribute("data-kind")).toBe("launch")
    expect(button?.textContent).toContain("Thêm lịch nhắc (.ics)")
    const classes = button?.getAttribute("class")?.split(/\s+/) ?? []
    expect(classes).toContain("min-h-11")
    expect(classes).toContain("print:hidden")

    await act(async () => {
      button!.click()
    })

    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(clickSpy).toHaveBeenCalledTimes(1)
    expect(downloadedName).toBe(CAMPAIGN_LAUNCH_ICS_FILENAME)
    expect(container.querySelector('[role="status"][aria-live="polite"]')?.textContent).toContain(
      "Đã tải tệp lịch nhắc (.ics)"
    )

    await act(async () => {
      button!.click()
    })
    expect(container.querySelector('[role="status"][aria-live="polite"]')?.textContent).toContain("lần 2")

    vi.advanceTimersByTime(10_000)
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:give-launch/1")
  })

  it("downloads a deadline .ics Blob for active campaigns and fails gracefully after expiry", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-30T03:00:00.000Z"))
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:give-deadline/1")
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    let downloadedName = ""
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      downloadedName = this.download
    })

    await act(async () => {
      root.render(
        createElement(CampaignCalendarReminderButton, {
          slug: "sach-tranh-vung-cao",
          title: "Sách tranh vùng cao",
          type: "back",
          status: "live",
          kind: "deadline",
          endsAt: "2027-01-01T03:00:00.000Z",
        })
      )
    })

    const button = container.querySelector('[data-slot="campaign-calendar-reminder-button"]') as HTMLButtonElement
    expect(button.getAttribute("data-kind")).toBe("deadline")
    expect(button.getAttribute("aria-label")).toContain("Thêm lịch nhắc (.ics)")
    expect(button.getAttribute("aria-label")).toContain("dự án")

    await act(async () => {
      button.click()
    })
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(downloadedName).toBe(CAMPAIGN_DEADLINE_ICS_FILENAME)

    // Advance past endsAt -> clicking again must not create another Blob
    vi.setSystemTime(new Date("2027-01-02T03:00:00.000Z"))
    await act(async () => {
      button.click()
    })
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[role="status"][aria-live="polite"]')?.textContent).toContain("đã qua")
  })

  it("fails closed without downloading when a live future-start launch button is clicked after startsAt has passed", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-30T03:00:00.000Z"))
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:unused")

    await act(async () => {
      root.render(
        createElement(CampaignCalendarReminderButton, {
          slug: "xay-truong-ban-may",
          title: "Xây trường Bản Mây",
          type: "give",
          status: "live",
          kind: "launch",
          startsAt: "2027-01-01T03:00:00.000Z",
          endsAt: "2027-02-01T03:00:00.000Z",
        })
      )
    })

    // Advance clock past startsAt (now resolveCampaignCalendarEvent would return "deadline", not "launch")
    vi.setSystemTime(new Date("2027-01-02T03:00:00.000Z"))
    const button = container.querySelector('[data-slot="campaign-calendar-reminder-button"]') as HTMLButtonElement
    await act(async () => {
      button.click()
    })

    expect(createObjectURL).not.toHaveBeenCalled()
    expect(container.querySelector('[role="status"][aria-live="polite"]')?.textContent).toContain("đã qua")
  })

  it("uses semantic tokens only, zero em-dashes, and zero Safari < 16.4 lookbehinds", () => {
    const source = readFileSync(resolve(import.meta.dirname, "CampaignCalendarReminderButton.tsx"), "utf8")
    const codeOnly = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")
    expect(source).not.toContain("\u2014")
    expect(codeOnly).not.toMatch(/\(\?<[=!]/)
    expect(codeOnly).not.toMatch(
      /\b(?:bg|text|border)-(?:red|amber|emerald|green|gray|slate|zinc|neutral|blue|orange)-\d+/
    )
  })
})
