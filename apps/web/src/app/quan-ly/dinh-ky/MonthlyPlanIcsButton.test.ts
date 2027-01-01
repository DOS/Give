// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { MONTHLY_PLAN_ICS_FILENAME } from "@/lib/monthly-plan-ics"

import { MonthlyPlanIcsButton, MonthlyPlansPrintButton } from "./MonthlyPlanIcsButton"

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

describe("MonthlyPlanIcsButton & MonthlyPlansPrintButton (DOS/Give#1667)", () => {
  it("renders a min-h-11 print:hidden button that downloads an RFC 5545 .ics Blob and announces status", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-11-20T03:00:00.000Z"))
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:give-ics/1")
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    let downloadedName = ""
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      downloadedName = this.download
    })

    await act(async () => {
      root.render(
        createElement(MonthlyPlanIcsButton, {
          plans: [
            {
              uidDigest: "0123456789abcdef",
              amount: 200_000,
              dayOfMonth: 5,
              status: "active",
              campaignTitle: "Bữa trưa cho em",
              campaignStatus: "live",
              campaignEndsAt: "2027-12-31T17:00:00.000Z",
              nextPeriod: "2027-01-01",
            },
          ],
        })
      )
    })

    const button = container.querySelector('button[type="button"]') as HTMLButtonElement | null
    expect(button).not.toBeNull()
    expect(button?.textContent).toContain("Thêm lịch nhắc (.ics)")
    const classes = button?.getAttribute("class")?.split(/\s+/) ?? []
    expect(classes).toContain("min-h-11")
    expect(classes).toContain("print:hidden")

    await act(async () => {
      button!.click()
    })

    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(clickSpy).toHaveBeenCalledTimes(1)
    expect(downloadedName).toBe(MONTHLY_PLAN_ICS_FILENAME)
    expect(container.querySelector('[role="status"][aria-live="polite"]')?.textContent).toContain(
      "Đã tải tệp lịch nhắc (.ics)"
    )

    await act(async () => {
      button!.click()
    })
    expect(container.querySelector('[role="status"][aria-live="polite"]')?.textContent).toContain("lần 2")

    vi.advanceTimersByTime(10_000)
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:give-ics/1")
  })

  it("announces gracefully without creating a Blob when no eligible active plan remains", async () => {
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:unused")

    await act(async () => {
      root.render(
        createElement(MonthlyPlanIcsButton, {
          plans: [
            {
              uidDigest: "fedcba9876543210",
              amount: 200_000,
              dayOfMonth: 5,
              status: "ended",
              campaignTitle: "Đã dừng",
              campaignStatus: "live",
            },
          ],
        })
      )
    })

    const button = container.querySelector('button[type="button"]') as HTMLButtonElement
    await act(async () => {
      button.click()
    })

    expect(createObjectURL).not.toHaveBeenCalled()
    expect(container.querySelector('[role="status"][aria-live="polite"]')?.textContent).toContain(
      "chưa có kế hoạch đang bật phù hợp"
    )
  })

  it("renders MonthlyPlansPrintButton with min-h-11 print:hidden and calls window.print() safely", async () => {
    const originalPrint = window.print
    const printSpy = vi.fn()
    Object.defineProperty(window, "print", { configurable: true, writable: true, value: printSpy })

    try {
      await act(async () => {
        root.render(createElement(MonthlyPlansPrintButton))
      })

      const button = container.querySelector('button[type="button"]') as HTMLButtonElement | null
      expect(button).not.toBeNull()
      expect(button?.textContent).toContain("In / Lưu PDF")
      const classes = button?.getAttribute("class")?.split(/\s+/) ?? []
      expect(classes).toContain("min-h-11")
      expect(classes).toContain("print:hidden")

      await act(async () => {
        button!.click()
      })
      expect(printSpy).toHaveBeenCalledTimes(1)

      // Gracefully ignores missing window.print
      Object.defineProperty(window, "print", { configurable: true, writable: true, value: undefined })
      expect(() => button!.click()).not.toThrow()
    } finally {
      Object.defineProperty(window, "print", { configurable: true, writable: true, value: originalPrint })
    }
  })
})
