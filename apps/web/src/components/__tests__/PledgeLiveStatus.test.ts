// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { POLL_FAST_WINDOW_MS, POLL_INTERVAL_MS, POLL_SLOW_INTERVAL_MS, POLL_WINDOW_MS } from "@/lib/contributions"

const refreshMock = vi.hoisted(() => vi.fn())

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: refreshMock,
    push: vi.fn(),
    replace: vi.fn(),
  }),
}))

import { PledgeLiveStatus } from "../PledgeLiveStatus"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const CODE = "GVBK2345"

let container: HTMLDivElement
let root: Root

function setVisibility(hidden: boolean) {
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => hidden,
  })
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => (hidden ? "hidden" : "visible"),
  })
}

function okResponse(overrides: Record<string, unknown> = {}) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      status: "payment_due",
      referenceCode: CODE,
      paidAmountVnd: 0,
      pledgedAmountVnd: 350_000,
      lastUpdatedAt: null,
      surveyEligible: false,
      ...overrides,
    }),
  } as Response
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  refreshMock.mockReset()
  setVisibility(false)
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  setVisibility(false)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("PledgeLiveStatus (DOS/Give#894)", () => {
  it("renders truthful <60s RealtimeReconcileBadge copy when hasRealtimeReconcile=true and honest statement copy when false", async () => {
    await act(async () => {
      root.render(
        createElement(PledgeLiveStatus, {
          code: CODE,
          initialStatus: "payment_due",
          initialPaidAmountVnd: 0,
          active: true,
          hasRealtimeReconcile: true,
        })
      )
    })

    const realtimeRegion = container.querySelector('[role="status"]')!
    expect(realtimeRegion.getAttribute("aria-live")).toBe("polite")
    expect(realtimeRegion.getAttribute("aria-atomic")).toBe("true")
    expect(realtimeRegion.querySelector('[data-slot="infotip-trigger"]')).toBeNull()
    expect(container.querySelector("[data-realtime-reconcile-badge]")).not.toBeNull()
    expect(container.textContent).toContain("Đối soát tự động <60 giây")
    expect(realtimeRegion.textContent).toContain("dưới 60 giây")
    expect(realtimeRegion.textContent).not.toContain("vài ngày")

    await act(async () => {
      root.render(
        createElement(PledgeLiveStatus, {
          key: "statement-mode",
          code: CODE,
          initialStatus: "payment_due",
          initialPaidAmountVnd: 0,
          active: true,
          hasRealtimeReconcile: false,
        })
      )
    })

    const statementRegion = container.querySelector('[role="status"]')!
    expect(container.querySelector("[data-realtime-reconcile-badge]")).toBeNull()
    expect(statementRegion.textContent).toContain("đối soát qua sao kê")
    expect(statementRegion.querySelector('[data-slot="infotip-trigger"]')).toBeNull()
    expect(container.querySelector('[data-slot="infotip-trigger"]')?.getAttribute("aria-label")).toBe(
      "Giải thích thời gian đối soát sao kê"
    )
  })

  it("polls /api/pledges/[code]/status with 5s->15s backoff, announces paid via aria-live, calls router.refresh() once, and stops", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-18T10:00:00.000Z"))

    let calls = 0
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      calls += 1
      if (calls < 38) return okResponse()
      return okResponse({
        status: "paid",
        paidAmountVnd: 350_000,
        lastUpdatedAt: "2026-12-18T10:03:20.000Z",
        surveyEligible: true,
      })
    })

    await act(async () => {
      root.render(
        createElement(PledgeLiveStatus, {
          code: CODE,
          initialStatus: "payment_due",
          initialPaidAmountVnd: 0,
          active: true,
          hasRealtimeReconcile: true,
        })
      )
    })

    // First poll at 5s.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(fetchSpy.mock.calls[0]?.[0]).toBe(`/api/pledges/${CODE}/status`)
    expect(fetchSpy.mock.calls[0]?.[1]).toMatchObject({
      cache: "no-store",
      credentials: "same-origin",
    })

    // Complete the 3m fast window (36 polls at 5s each).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_FAST_WINDOW_MS - POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(36)

    // At 3m + 5s, still waiting for the 15s slow interval.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(36)

    // At 3m + 15s, poll #37 fires (still payment_due).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_SLOW_INTERVAL_MS - POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(37)
    expect(refreshMock).not.toHaveBeenCalled()

    // Poll #38 flips to paid -> polite announcement + single router.refresh().
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_SLOW_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(38)
    expect(refreshMock).toHaveBeenCalledTimes(1)

    const liveText = container.querySelector('[role="status"]')?.textContent ?? ""
    expect(liveText).toContain("Đã xác nhận thanh toán")
    expect(liveText).toContain("350.000")
    expect(liveText).toContain("khảo sát nhận quà")

    // Zero additional polls after paid.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(38)
    expect(refreshMock).toHaveBeenCalledTimes(1)
  })

  it("pauses polling when document.visibilityState is hidden and resumes immediately on return", async () => {
    vi.useFakeTimers()
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(okResponse())
      .mockResolvedValueOnce(
        okResponse({
          status: "paid",
          paidAmountVnd: 350_000,
          lastUpdatedAt: "2026-12-18T10:01:00.000Z",
          surveyEligible: false,
        })
      )

    await act(async () => {
      root.render(
        createElement(PledgeLiveStatus, {
          code: CODE,
          initialStatus: "payment_due",
          initialPaidAmountVnd: 0,
          active: true,
          hasRealtimeReconcile: true,
        })
      )
    })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    // Tab hidden -> zero polls while hidden.
    setVisibility(true)
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"))
      await vi.advanceTimersByTimeAsync(60_000)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    // Return to tab -> checks immediately, sees paid, calls router.refresh(), and stops.
    setVisibility(false)
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"))
    })
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    expect(refreshMock).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Đã xác nhận thanh toán")
  })

  it.each(["lapsed", "cancelled", "refunded"])(
    "stops polling immediately on terminal status %s and refreshes page once",
    async (terminalStatus) => {
      vi.useFakeTimers()
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(okResponse({ status: terminalStatus }))

      await act(async () => {
        root.render(
          createElement(PledgeLiveStatus, {
            key: terminalStatus,
            code: CODE,
            initialStatus: "payment_due",
            initialPaidAmountVnd: 0,
            active: true,
            hasRealtimeReconcile: true,
          })
        )
      })

      await act(async () => {
        await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
      })
      expect(fetchSpy).toHaveBeenCalledTimes(1)
      expect(refreshMock).toHaveBeenCalledTimes(1)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000)
      })
      expect(fetchSpy).toHaveBeenCalledTimes(1)
      expect(refreshMock).toHaveBeenCalledTimes(1)
    }
  )

  it("stops immediately on 401 and 404 responses", async () => {
    vi.useFakeTimers()

    // 401 -> signed_out banner with login return_path link
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: "unauthorized" }),
    } as Response)

    await act(async () => {
      root.render(
        createElement(PledgeLiveStatus, {
          key: "auth-401",
          code: CODE,
          initialStatus: "payment_due",
          initialPaidAmountVnd: 0,
          active: true,
          hasRealtimeReconcile: true,
        })
      )
    })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain("Phiên đăng nhập đã hết")
    expect(container.querySelector("a")?.getAttribute("href")).toBe(
      `/auth/login?return_path=${encodeURIComponent(`/quan-ly/ung-ho/${CODE}`)}`
    )

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    // 404 -> lost status banner, zero further polls
    fetchSpy.mockClear()
    fetchSpy.mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({ error: "not_found" }),
    } as Response)

    await act(async () => {
      root.render(
        createElement(PledgeLiveStatus, {
          key: "lost-404",
          code: CODE,
          initialStatus: "payment_due",
          initialPaidAmountVnd: 0,
          active: true,
          hasRealtimeReconcile: false,
        })
      )
    })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain("Không còn xem được trạng thái cam kết này")

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it("never polls when inactive (stopped/lapsed) or when initial status is already terminal", async () => {
    vi.useFakeTimers()
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(okResponse())

    for (const props of [
      { initialStatus: "payment_due", active: false },
      { initialStatus: "paid", active: true },
      { initialStatus: "lapsed", active: true },
      { initialStatus: "cancelled", active: true },
      { initialStatus: "refunded", active: true },
      { initialStatus: "pledged", active: true },
    ]) {
      await act(async () => {
        root.render(
          createElement(PledgeLiveStatus, {
            key: `${props.initialStatus}-${String(props.active)}`,
            code: CODE,
            initialStatus: props.initialStatus,
            initialPaidAmountVnd: 0,
            active: props.active,
            hasRealtimeReconcile: true,
          })
        )
      })
      expect(container.querySelector("[data-pledge-live-status]")).toBeNull()
    }

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000)
    })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(refreshMock).not.toHaveBeenCalled()
  })

  it("refreshes when a partial transfer arrives while continuing to watch until paid", async () => {
    vi.useFakeTimers()
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(okResponse({ status: "partially_paid", paidAmountVnd: 150_000 }))
      .mockResolvedValueOnce(okResponse({ status: "partially_paid", paidAmountVnd: 150_000 }))
      .mockResolvedValueOnce(
        okResponse({ status: "paid", paidAmountVnd: 350_000, lastUpdatedAt: "2026-12-18T10:00:15.000Z" })
      )

    await act(async () => {
      root.render(
        createElement(PledgeLiveStatus, {
          code: CODE,
          initialStatus: "payment_due",
          initialPaidAmountVnd: 0,
          active: true,
          hasRealtimeReconcile: true,
        })
      )
    })

    // Poll #1: partial transfer arrives -> refresh once, keep polling.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(refreshMock).toHaveBeenCalledTimes(1)

    // Poll #2: unchanged partial amount -> no redundant refresh, keep polling.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    expect(refreshMock).toHaveBeenCalledTimes(1)

    // Poll #3: fully paid -> refresh once more and stop.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(3)
    expect(refreshMock).toHaveBeenCalledTimes(2)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(3)
  })

  it("pauses cleanly after 30 minutes and resumes immediately when clicking Kiểm tra lại", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-18T10:00:00.000Z"))

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(okResponse())

    await act(async () => {
      root.render(
        createElement(PledgeLiveStatus, {
          code: CODE,
          initialStatus: "payment_due",
          initialPaidAmountVnd: 0,
          active: true,
          hasRealtimeReconcile: false,
        })
      )
    })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_WINDOW_MS + POLL_SLOW_INTERVAL_MS)
    })
    const callsAtPause = fetchSpy.mock.calls.length
    const retryBtn = container.querySelector("button")!
    expect(retryBtn).not.toBeNull()
    expect(retryBtn.textContent).toBe("Kiểm tra lại")

    // Stays paused until clicked.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(callsAtPause)

    // Clicking Kiểm tra lại checks immediately.
    fetchSpy.mockResolvedValueOnce(
      okResponse({ status: "paid", paidAmountVnd: 350_000, lastUpdatedAt: "2026-12-18T10:32:00.000Z" })
    )
    await act(async () => {
      retryBtn.click()
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(callsAtPause + 1)
    expect(refreshMock).toHaveBeenCalledTimes(1)
  })

  it("aborts an in-flight poll when the tab hides and polls immediately when returning", async () => {
    vi.useFakeTimers()
    let aborted = false
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementationOnce(
        (_input, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              aborted = true
              reject(new DOMException("Aborted", "AbortError"))
            })
          })
      )
      .mockResolvedValueOnce(
        okResponse({ status: "paid", paidAmountVnd: 350_000, lastUpdatedAt: "2026-12-18T10:01:00.000Z" })
      )

    await act(async () => {
      root.render(
        createElement(PledgeLiveStatus, {
          code: CODE,
          initialStatus: "payment_due",
          initialPaidAmountVnd: 0,
          active: true,
          hasRealtimeReconcile: true,
        })
      )
    })

    // Start poll #1 and leave it hanging in-flight (e.g. mobile OS socket suspended).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    // Tab hides -> aborts the hanging request.
    setVisibility(true)
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"))
    })
    expect(aborted).toBe(true)

    // Tab returns -> immediately starts a fresh poll instead of waiting for backoff.
    setVisibility(false)
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"))
    })
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    expect(refreshMock).toHaveBeenCalledTimes(1)
  })

  it("does not fabricate a paid amount when status transitions to paid with paidAmountVnd=0", async () => {
    vi.useFakeTimers()
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      okResponse({ status: "paid", paidAmountVnd: 0, lastUpdatedAt: "2026-12-18T10:01:00.000Z" })
    )

    await act(async () => {
      root.render(
        createElement(PledgeLiveStatus, {
          code: CODE,
          initialStatus: "payment_due",
          initialPaidAmountVnd: 0,
          active: true,
          hasRealtimeReconcile: true,
        })
      )
    })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    const liveText = container.querySelector('[role="status"]')?.textContent ?? ""
    expect(liveText).toContain("Đã xác nhận thanh toán.")
    expect(liveText).not.toContain("350.000")
  })
})
