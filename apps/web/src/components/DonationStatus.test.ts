// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  POLL_FAST_WINDOW_MS,
  POLL_INTERVAL_MS,
  POLL_SLOW_INTERVAL_MS,
  nextDonationPollDelayMs,
} from "@/lib/contributions"

import { DonationStatus, MANUAL_CHECK_COOLDOWN_SECONDS } from "./DonationStatus"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

const RECEIPT_CONTEXT = {
  referenceCode: "GVABCDEFG",
  createdAt: "2026-11-10T02:15:00.000Z",
  issuedAt: "2026-11-10T03:30:00.000Z",
  planPeriod: null,
  viewerKind: "guest" as const,
  donorName: null,
  isAnonymous: false,
  campaign: {
    title: "Bữa trưa cho em",
    slug: "nuoi-em",
    status: "live",
    type: "give" as const,
  },
  organizer: {
    displayName: "Quỹ Bữa Trưa",
    verified: true,
  },
  origin: "https://give.vn",
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("DonationStatus verified receipt unlock (DOS/Give#395)", () => {
  it("renders VerifiedReceiptCard and hides the celebration banner on print when received with positive amount", async () => {
    await act(async () => {
      root.render(
        createElement(
          DonationStatus,
          {
            code: "GVABCDEFG",
            initial: { status: "received", received_amount: 250_000 },
            qrExpired: false,
            qrMsLeft: 0,
            expiredNote: createElement("p", null, "Expired"),
            receipt: RECEIPT_CONTEXT,
          },
          createElement("p", null, "Payment instructions 0123456789")
        )
      )
    })

    const statusBanner = container.querySelector('[role="status"]')!
    expect(statusBanner.className).toContain("print:hidden")

    const receiptCard = container.querySelector("article[data-verified-receipt]")!
    expect(receiptCard).not.toBeNull()
    expect(receiptCard.textContent).toContain("Biên nhận đối soát minh bạch")
    expect(receiptCard.textContent).toContain("In / Lưu biên nhận PDF")
    expect(receiptCard.textContent).toContain("250.000")
    expect(container.textContent).not.toContain("0123456789")
  })

  it("never renders VerifiedReceiptCard for non-received statuses or zero received_amount", async () => {
    for (const initial of [
      { status: "awaiting_transfer", received_amount: 0 },
      { status: "expired", received_amount: 0 },
      { status: "cancelled", received_amount: 250_000 },
      { status: "refunded", received_amount: 250_000 },
      { status: "received", received_amount: 0 },
    ]) {
      await act(async () => {
        root.render(
          createElement(
            DonationStatus,
            {
              key: `${initial.status}-${initial.received_amount}`,
              code: "GVABCDEFG",
              initial,
              qrExpired: false,
              qrMsLeft: 60_000,
              expiredNote: createElement("p", null, "Expired"),
              receipt: RECEIPT_CONTEXT,
            },
            createElement("p", null, "QR instructions")
          )
        )
      })

      expect(container.querySelector("article[data-verified-receipt]")).toBeNull()
      expect(container.textContent).not.toContain("Biên nhận đối soát minh bạch")
      expect(container.textContent).not.toContain("In / Lưu biên nhận PDF")
    }
  })

  it("unlocks VerifiedReceiptCard live when polling transitions awaiting_transfer to received with positive amount", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-11-10T04:00:00.000Z"))

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ status: "received", received_amount: 300_000 }),
    } as Response)

    await act(async () => {
      root.render(
        createElement(
          DonationStatus,
          {
            code: "GVABCDEFG",
            initial: { status: "awaiting_transfer", received_amount: 0 },
            qrExpired: false,
            qrMsLeft: 60_000,
            expiredNote: createElement("p", null, "Expired"),
            receipt: { ...RECEIPT_CONTEXT, issuedAt: null },
          },
          createElement("p", null, "Transfer to 0123456789")
        )
      )
    })

    expect(container.querySelector("article[data-verified-receipt]")).toBeNull()
    expect(container.textContent).toContain("Transfer to 0123456789")

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(container.textContent).not.toContain("Transfer to 0123456789")

    const receiptCard = container.querySelector("article[data-verified-receipt]")!
    expect(receiptCard).not.toBeNull()
    expect(receiptCard.textContent).toContain("300.000")
    expect(receiptCard.textContent).toContain("In / Lưu biên nhận PDF")
    expect(receiptCard.textContent).toContain("Xuất biên nhận lúc (GMT+7)")
  })

  it("does not unlock VerifiedReceiptCard if polling returns received with zero amount", async () => {
    vi.useFakeTimers()
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ status: "received", received_amount: 0 }),
    } as Response)

    await act(async () => {
      root.render(
        createElement(
          DonationStatus,
          {
            code: "GVABCDEFG",
            initial: { status: "awaiting_transfer", received_amount: 0 },
            qrExpired: false,
            qrMsLeft: 60_000,
            expiredNote: createElement("p", null, "Expired"),
            receipt: { ...RECEIPT_CONTEXT, issuedAt: null },
          },
          createElement("p", null, "QR instructions")
        )
      )
    })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })

    expect(container.querySelector("article[data-verified-receipt]")).toBeNull()
    expect(container.textContent).not.toContain("In / Lưu biên nhận PDF")
    expect(container.querySelector('[role="status"]')?.className).not.toContain("print:hidden")
  })

  it("handles string and malformed received_amount payloads from polling safely", async () => {
    vi.useFakeTimers()
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ status: "received", received_amount: "300000" }),
    } as Response)

    await act(async () => {
      root.render(
        createElement(
          DonationStatus,
          {
            code: "GVABCDEFG",
            initial: { status: "awaiting_transfer", received_amount: 0 },
            qrExpired: false,
            qrMsLeft: 60_000,
            expiredNote: createElement("p", null, "Expired"),
            receipt: { ...RECEIPT_CONTEXT, issuedAt: null },
          },
          createElement("p", null, "QR instructions")
        )
      )
    })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })

    expect(container.querySelector("article[data-verified-receipt]")?.textContent).toContain("300.000")

    for (const badAmount of [-50_000, Number.NaN, 0.5]) {
      await act(async () => {
        root.render(
          createElement(
            DonationStatus,
            {
              key: `bad-${String(badAmount)}`,
              code: "GVABCDEFG",
              initial: { status: "received", received_amount: badAmount },
              qrExpired: false,
              qrMsLeft: 0,
              expiredNote: createElement("p", null, "Expired"),
              receipt: RECEIPT_CONTEXT,
            },
            createElement("p", null, "QR instructions")
          )
        )
      })
      expect(container.querySelector("article[data-verified-receipt]")).toBeNull()
    }
  })
})

describe("DonationStatus live status watcher (DOS/Give#29)", () => {
  function setDocumentHidden(hidden: boolean) {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => hidden,
    })
  }

  afterEach(() => {
    setDocumentHidden(false)
  })

  it("computes 5s polling for the first 3 minutes and 15s backoff afterwards", () => {
    expect(nextDonationPollDelayMs(0)).toBe(POLL_INTERVAL_MS)
    expect(nextDonationPollDelayMs(POLL_FAST_WINDOW_MS - 1)).toBe(POLL_INTERVAL_MS)
    expect(nextDonationPollDelayMs(POLL_FAST_WINDOW_MS)).toBe(POLL_SLOW_INTERVAL_MS)
    expect(nextDonationPollDelayMs(10 * 60 * 1000)).toBe(POLL_SLOW_INTERVAL_MS)
  })

  it("polls /api/donations/[code]/status, backs off after 3 minutes, and stops immediately once received", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-17T08:00:00.000Z"))
    setDocumentHidden(false)

    let calls = 0
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      calls += 1
      if (calls < 38) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ status: "awaiting_transfer", received_amount: 0, confirmed_at: null }),
        } as Response
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: "received",
          received_amount: 250_000,
          confirmed_at: "2026-12-17T08:03:20.000Z",
        }),
      } as Response
    })

    await act(async () => {
      root.render(
        createElement(
          DonationStatus,
          {
            code: "GVABCDEFG",
            initial: { status: "awaiting_transfer", received_amount: 0 },
            qrExpired: false,
            qrMsLeft: 600_000,
            expiredNote: createElement("p", null, "Expired"),
            receipt: { ...RECEIPT_CONTEXT, issuedAt: null },
          },
          createElement("p", null, "QR instructions")
        )
      )
    })

    const statusEl = container.querySelector('[role="status"]')!
    expect(statusEl.getAttribute("aria-live")).toBe("polite")
    expect(statusEl.getAttribute("aria-atomic")).toBe("true")

    // First poll happens at 5s against the dedicated live status endpoint.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(fetchSpy.mock.calls[0]?.[0]).toBe("/api/donations/GVABCDEFG/status")
    expect(fetchSpy.mock.calls[0]?.[1]).toMatchObject({
      cache: "no-store",
      credentials: "same-origin",
    })

    // Advance to the end of the 3-minute fast window (36 polls total at 5s each).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_FAST_WINDOW_MS - POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(36)

    // At 3m + 5s (still within 15s slow interval), no poll fires yet.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(36)

    // At 3m + 15s, poll #37 fires (still awaiting_transfer).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_SLOW_INTERVAL_MS - POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(37)

    // Next 15s poll (#38) flips to received and announces confirmation in the live region.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_SLOW_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(38)
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Đã nhận khoản ủng hộ của bạn")
    expect(container.querySelector("article[data-verified-receipt]")).not.toBeNull()

    // Polling stops immediately once received.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(38)
  })

  it("pauses polling when document.hidden is true and checks immediately on visibilitychange", async () => {
    vi.useFakeTimers()
    setDocumentHidden(false)

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ status: "awaiting_transfer", received_amount: 0, confirmed_at: null }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          status: "received",
          received_amount: 100_000,
          confirmed_at: "2026-12-17T08:01:00.000Z",
        }),
      } as Response)

    await act(async () => {
      root.render(
        createElement(
          DonationStatus,
          {
            code: "GVABCDEFG",
            initial: { status: "awaiting_transfer", received_amount: 0 },
            qrExpired: false,
            qrMsLeft: 600_000,
            expiredNote: createElement("p", null, "Expired"),
          },
          createElement("p", null, "QR instructions")
        )
      )
    })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    // Hide the tab: zero fetches fire while hidden.
    setDocumentHidden(true)
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"))
      await vi.advanceTimersByTimeAsync(60_000)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    // Return to the tab: checks immediately and flips to Đã nhận.
    setDocumentHidden(false)
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"))
    })
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Đã nhận khoản ủng hộ của bạn")
  })

  it("continues polling at 15s when expired so late transfers still flip to received, and stops immediately on terminal statuses", async () => {
    vi.useFakeTimers()
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ status: "expired", received_amount: 0, confirmed_at: null }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          status: "received",
          received_amount: 150_000,
          confirmed_at: "2026-12-17T08:05:00.000Z",
        }),
      } as Response)

    await act(async () => {
      root.render(
        createElement(
          DonationStatus,
          {
            code: "GVABCDEFG",
            initial: { status: "awaiting_transfer", received_amount: 0 },
            qrExpired: false,
            qrMsLeft: 600_000,
            expiredNote: createElement("p", null, "Expired"),
          },
          createElement("p", null, "QR instructions")
        )
      )
    })

    // First poll at 5s returns expired -> shows expiredNote and slows to 15s.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain("Expired")

    // At +5s no poll yet (slow 15s cadence for expired donations).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    // At +15s late transfer arrives and flips live to Đã nhận, then stops polling.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_SLOW_INTERVAL_MS - POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Đã nhận khoản ủng hộ của bạn")

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(2)

    // Terminal status (cancelled) stops polling immediately.
    fetchSpy.mockClear()
    fetchSpy.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ status: "cancelled", received_amount: 0, confirmed_at: null }),
    } as Response)

    await act(async () => {
      root.render(
        createElement(
          DonationStatus,
          {
            key: "terminal-test",
            code: "GVABCDEFG",
            initial: { status: "awaiting_transfer", received_amount: 0 },
            qrExpired: false,
            qrMsLeft: 600_000,
            expiredNote: createElement("p", null, "Expired"),
          },
          createElement("p", null, "QR instructions")
        )
      )
    })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })

  it("keeps the original 30-minute poll budget when status flips from awaiting_transfer to expired", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-17T08:00:00.000Z"))
    const startMs = Date.now()

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      const elapsed = Date.now() - startMs
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: elapsed >= 25 * 60_000 ? "expired" : "awaiting_transfer",
          received_amount: 0,
          confirmed_at: null,
        }),
      } as Response
    })

    await act(async () => {
      root.render(
        createElement(
          DonationStatus,
          {
            code: "GVABCDEFG",
            initial: { status: "awaiting_transfer", received_amount: 0 },
            qrExpired: false,
            qrMsLeft: 30 * 60_000,
            expiredNote: createElement("p", null, "Expired"),
          },
          createElement("p", null, "QR instructions")
        )
      )
    })

    // Advance 30 minutes total (flips to expired at 25m); budget must NOT reset for another 30m.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30 * 60_000 + POLL_SLOW_INTERVAL_MS)
    })
    const callsAt30m = fetchSpy.mock.calls.length
    expect(container.textContent).toContain("Kiểm tra lại")

    // Advancing another 5 minutes must issue zero additional polls.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60_000)
    })
    expect(fetchSpy.mock.calls.length).toBe(callsAt30m)
  })
})

describe("DonationStatus Safe-Mode <60s guidance & public ledger verify link (DOS/Give#924)", () => {
  it("shows honest <60s guidance when isRealtimeReconciled=true and statement-import guidance when false or omitted", async () => {
    await act(async () => {
      root.render(
        createElement(
          DonationStatus,
          {
            key: "realtime",
            code: "GVABCDEFG",
            initial: { status: "awaiting_transfer", received_amount: 0 },
            qrExpired: false,
            qrMsLeft: 60_000,
            expiredNote: createElement("p", null, "Expired"),
            isRealtimeReconciled: true,
            publicStatementHref: "/chien-dich/nuoi-em/sao-ke?q=GVABCDEFG",
          },
          createElement("p", null, "QR instructions")
        )
      )
    })

    const realtimeText = container.querySelector('[role="status"]')?.textContent ?? ""
    expect(realtimeText).toContain("<60 giây")
    expect(realtimeText).not.toContain("nhập sao kê ngân hàng")
    expect(container.textContent).not.toContain("Xem trên sao kê công khai →")

    for (const [key, isRealtimeReconciled] of [
      ["safe-false", false],
      ["safe-default", undefined],
    ] as const) {
      await act(async () => {
        root.render(
          createElement(
            DonationStatus,
            {
              key,
              code: "GVABCDEFG",
              initial: { status: "awaiting_transfer", received_amount: 0 },
              qrExpired: false,
              qrMsLeft: 60_000,
              expiredNote: createElement("p", null, "Expired"),
              ...(isRealtimeReconciled !== undefined ? { isRealtimeReconciled } : {}),
            },
            createElement("p", null, "QR instructions")
          )
        )
      })
      const statementText = container.querySelector('[role="status"]')?.textContent ?? ""
      expect(statementText).toContain("nhập sao kê ngân hàng")
      expect(statementText).not.toContain("<60 giây")
    }
  })

  it("reveals the print:hidden public statement verify link live once polling transitions to received", async () => {
    vi.useFakeTimers()
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ status: "received", received_amount: 250_000 }),
    } as Response)

    await act(async () => {
      root.render(
        createElement(
          DonationStatus,
          {
            code: "GVABCDEFG",
            initial: { status: "awaiting_transfer", received_amount: 0 },
            qrExpired: false,
            qrMsLeft: 60_000,
            expiredNote: createElement("p", null, "Expired"),
            receipt: { ...RECEIPT_CONTEXT, issuedAt: null },
            isRealtimeReconciled: true,
            publicStatementHref: "/chien-dich/nuoi-em/sao-ke?q=GVABCDEFG",
          },
          createElement("p", null, "QR instructions")
        )
      )
    })

    expect(container.querySelector('a[href="/chien-dich/nuoi-em/sao-ke?q=GVABCDEFG"]')).toBeNull()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })

    const verifyLink = container.querySelector('a[href="/chien-dich/nuoi-em/sao-ke?q=GVABCDEFG"]')
    expect(verifyLink).not.toBeNull()
    expect(verifyLink?.textContent).toBe("Xem trên sao kê công khai →")
    expect(verifyLink?.className).toContain("min-h-11")
    expect(verifyLink?.className).toContain("print:hidden")
    expect(verifyLink?.parentElement?.className).toContain("print:hidden")
  })

  it("omits the public statement verify link when publicStatementHref is null or unsafe", async () => {
    for (const [key, href] of [
      ["null-href", null],
      ["undefined-href", undefined],
      ["external-href", "https://evil.example/chien-dich/nuoi-em/sao-ke?q=GVABCDEFG"],
      ["js-href", "javascript:alert(1)"],
      ["traversal-href", "/chien-dich/../admin/sao-ke?q=GVABCDEFG"],
      ["protocol-rel-href", "//evil.example/chien-dich/nuoi-em/sao-ke"],
    ] as const) {
      await act(async () => {
        root.render(
          createElement(
            DonationStatus,
            {
              key,
              code: "GVABCDEFG",
              initial: { status: "received", received_amount: 250_000 },
              qrExpired: false,
              qrMsLeft: 0,
              expiredNote: createElement("p", null, "Expired"),
              ...(href !== undefined ? { publicStatementHref: href } : {}),
            },
            createElement("p", null, "QR instructions")
          )
        )
      })
      expect(container.textContent).not.toContain("Xem trên sao kê công khai →")
      expect(container.querySelector("a")).toBeNull()
    }
  })
})

describe("DonationStatus UX Wave 3A 3-step tracker & instant check button (DOS/Give#1049)", () => {
  it("renders the 3-step progress tracker across awaiting, checking/reconciling, and received states, and omits it for terminal non-received statuses", async () => {
    await act(async () => {
      root.render(
        createElement(
          DonationStatus,
          {
            key: "awaiting",
            code: "GVABCDEFG",
            initial: { status: "awaiting_transfer", received_amount: 0 },
            qrExpired: false,
            qrMsLeft: 60_000,
            expiredNote: createElement("p", null, "Expired"),
          },
          createElement("p", null, "QR instructions")
        )
      )
    })

    const stepsList = container.querySelector("ol[data-donation-progress-steps]")!
    expect(stepsList).not.toBeNull()
    expect(stepsList.textContent).toContain("Chờ chuyển khoản")
    expect(stepsList.textContent).toContain("Đang đối chiếu sao kê")
    expect(stepsList.textContent).toContain("Đã ghi nhận công khai")
    expect(stepsList.querySelector('[data-step="awaiting_transfer"]')?.getAttribute("aria-current")).toBe("step")
    expect(stepsList.querySelector('[data-step="reconciling"]')?.getAttribute("data-step-state")).toBe("upcoming")
    expect(stepsList.querySelector('[data-step="recorded"]')?.getAttribute("data-step-state")).toBe("upcoming")

    await act(async () => {
      root.render(
        createElement(
          DonationStatus,
          {
            key: "received",
            code: "GVABCDEFG",
            initial: { status: "received", received_amount: 250_000 },
            qrExpired: false,
            qrMsLeft: 0,
            expiredNote: createElement("p", null, "Expired"),
            receipt: RECEIPT_CONTEXT,
          },
          createElement("p", null, "QR instructions")
        )
      )
    })

    const receivedSteps = container.querySelector("ol[data-donation-progress-steps]")!
    expect(receivedSteps.className).toContain("print:hidden")
    expect(receivedSteps.querySelector('[data-step="awaiting_transfer"]')?.getAttribute("data-step-state")).toBe(
      "completed"
    )
    expect(receivedSteps.querySelector('[data-step="reconciling"]')?.getAttribute("data-step-state")).toBe("completed")
    expect(receivedSteps.querySelector('[data-step="recorded"]')?.getAttribute("data-step-state")).toBe("completed")
    expect(receivedSteps.querySelector('[data-step="recorded"]')?.getAttribute("aria-current")).toBe("step")
    expect(container.querySelector("[data-manual-check-button]")).toBeNull()

    for (const terminal of ["cancelled", "refunded"] as const) {
      await act(async () => {
        root.render(
          createElement(
            DonationStatus,
            {
              key: terminal,
              code: "GVABCDEFG",
              initial: { status: terminal, received_amount: 0 },
              qrExpired: false,
              qrMsLeft: 0,
              expiredNote: createElement("p", null, "Expired"),
            },
            createElement("p", null, "QR instructions")
          )
        )
      })
      expect(container.querySelector("ol[data-donation-progress-steps]")).toBeNull()
      expect(container.querySelector("[data-manual-check-button]")).toBeNull()
    }
  })

  it("triggers immediate GET /api/donations/[code]/status on click, advances tracker to step 2, and enforces a 4s anti-spam cooldown", async () => {
    vi.useFakeTimers()
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ status: "awaiting_transfer", received_amount: 0, confirmed_at: null }),
    } as Response)

    await act(async () => {
      root.render(
        createElement(
          DonationStatus,
          {
            code: "GVABCDEFG",
            initial: { status: "awaiting_transfer", received_amount: 0 },
            qrExpired: false,
            qrMsLeft: 600_000,
            expiredNote: createElement("p", null, "Expired"),
          },
          createElement("p", null, "QR instructions")
        )
      )
    })

    const button = container.querySelector<HTMLButtonElement>("[data-manual-check-button]")!
    expect(button).not.toBeNull()
    expect(button.textContent).toBe("Tôi đã chuyển khoản — kiểm tra ngay")
    expect(button.disabled).toBe(false)

    // 1-tap instant check fires immediately before the 5s adaptive poll.
    await act(async () => {
      button.click()
      await Promise.resolve()
    })

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(fetchSpy.mock.calls[0]?.[0]).toBe("/api/donations/GVABCDEFG/status")
    expect(fetchSpy.mock.calls[0]?.[1]).toMatchObject({
      cache: "no-store",
      credentials: "same-origin",
    })

    // Advances 3-step tracker to Step 2 (Đang đối chiếu sao kê) and shows clear inline feedback.
    expect(container.querySelector('[data-step="awaiting_transfer"]')?.getAttribute("data-step-state")).toBe(
      "completed"
    )
    expect(container.querySelector('[data-step="reconciling"]')?.getAttribute("aria-current")).toBe("step")
    const feedback = container.querySelector("[data-manual-check-feedback]")!
    expect(feedback.textContent).toContain("Đã kiểm tra vừa xong")
    expect(feedback.textContent).toContain("đối chiếu sao kê")

    // Cooldown disables the button for 4 seconds and ignores rapid repeat clicks.
    expect(button.disabled).toBe(true)
    expect(button.textContent).toBe(`Kiểm tra lại sau ${MANUAL_CHECK_COOLDOWN_SECONDS}s`)
    await act(async () => {
      button.click()
      await Promise.resolve()
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000)
    })
    expect(button.disabled).toBe(true)
    expect(button.textContent).toBe("Kiểm tra lại sau 2s")

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000)
    })
    expect(button.disabled).toBe(false)
    expect(button.textContent).toBe("Tôi đã chuyển khoản — kiểm tra ngay")
  })

  it("shows <60s inline feedback in realtime mode and unlocks receipt + ThankYouCardButton immediately when manual check returns received", async () => {
    vi.useFakeTimers()
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ status: "awaiting_transfer", received_amount: 0, confirmed_at: null }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          status: "received",
          received_amount: 250_000,
          confirmed_at: "2026-12-21T07:20:00.000Z",
        }),
      } as Response)

    await act(async () => {
      root.render(
        createElement(
          DonationStatus,
          {
            code: "GVABCDEFG",
            initial: { status: "awaiting_transfer", received_amount: 0 },
            qrExpired: false,
            qrMsLeft: 600_000,
            expiredNote: createElement("p", null, "Expired"),
            isRealtimeReconciled: true,
            receipt: { ...RECEIPT_CONTEXT, issuedAt: null },
            thankYou: {
              kind: "donation",
              campaignTitle: "Bữa trưa cho em",
              campaignSlug: "nuoi-em",
              campaignType: "give",
              donorName: null,
              isAnonymous: false,
              createdAt: "2026-12-21T07:00:00.000Z",
              origin: "https://give.vn",
            },
            publicStatementHref: "/chien-dich/nuoi-em/sao-ke?q=GVABCDEFG",
          },
          createElement("p", null, "QR instructions")
        )
      )
    })

    const button = container.querySelector<HTMLButtonElement>("[data-manual-check-button]")!
    await act(async () => {
      button.click()
      await Promise.resolve()
    })
    expect(container.querySelector("[data-manual-check-feedback]")?.textContent).toContain("<60 giây")

    // Advance past the 4s cooldown (still before 5s automatic poll) and click again -> immediately transitions to received.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(MANUAL_CHECK_COOLDOWN_SECONDS * 1_000)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    await act(async () => {
      button.click()
      await Promise.resolve()
    })

    expect(fetchSpy).toHaveBeenCalledTimes(2)
    expect(container.querySelector("[data-manual-check-button]")).toBeNull()
    expect(container.querySelector("article[data-verified-receipt]")).not.toBeNull()
    expect(container.textContent).toContain("Tải thẻ “Tôi đã chung tay”")
    expect(container.textContent).toContain("Xem trên sao kê công khai →")
  })

  it("handles network failures with danger feedback + cooldown, and handles 401/404 by hiding the check button", async () => {
    vi.useFakeTimers()
    vi.spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ ok: false, status: 401 } as Response)

    await act(async () => {
      root.render(
        createElement(
          DonationStatus,
          {
            code: "GVABCDEFG",
            initial: { status: "awaiting_transfer", received_amount: 0 },
            qrExpired: false,
            qrMsLeft: 600_000,
            expiredNote: createElement("p", null, "Expired"),
          },
          createElement("p", null, "QR instructions")
        )
      )
    })

    const button = container.querySelector<HTMLButtonElement>("[data-manual-check-button]")!
    await act(async () => {
      button.click()
      await Promise.resolve()
    })

    const feedback = container.querySelector("[data-manual-check-feedback]")!
    expect(feedback.textContent).toContain("Chưa kết nối được máy chủ")
    expect(feedback.className).toContain("text-danger")
    expect(button.disabled).toBe(true)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(MANUAL_CHECK_COOLDOWN_SECONDS * 1_000)
    })

    await act(async () => {
      button.click()
      await Promise.resolve()
    })
    expect(container.querySelector("[data-manual-check-button]")).toBeNull()
    expect(container.textContent).toContain("Phiên đăng nhập đã hết")
  })

  it("blocks duplicate in-flight clicks and prevents a stale awaiting response from regressing a received state", async () => {
    vi.useFakeTimers()
    let resolveManual!: (res: Response) => void
    let callNum = 0
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
      callNum += 1
      if (callNum === 1) {
        return new Promise<Response>((resolve) => {
          resolveManual = resolve
        })
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ status: "received", received_amount: 250_000, confirmed_at: "2026-12-21T07:25:00.000Z" }),
      } as Response)
    })

    await act(async () => {
      root.render(
        createElement(
          DonationStatus,
          {
            code: "GVABCDEFG",
            initial: { status: "awaiting_transfer", received_amount: 0 },
            qrExpired: false,
            qrMsLeft: 600_000,
            expiredNote: createElement("p", null, "Expired"),
            receipt: { ...RECEIPT_CONTEXT, issuedAt: null },
          },
          createElement("p", null, "QR instructions")
        )
      )
    })

    const button = container.querySelector<HTMLButtonElement>("[data-manual-check-button]")!
    // Click twice rapidly while first manual request is still in-flight -> only 1 manual fetch.
    await act(async () => {
      button.click()
      button.click()
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(button.disabled).toBe(true)
    expect(button.textContent).toBe("Đang kiểm tra trạng thái...")

    // Background poll fires at 5s and marks donation received.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    expect(container.querySelector("article[data-verified-receipt]")).not.toBeNull()

    // Stale manual response resolves late with awaiting_transfer -> must NOT regress received state!
    await act(async () => {
      resolveManual({
        ok: true,
        status: 200,
        json: async () => ({ status: "awaiting_transfer", received_amount: 0, confirmed_at: null }),
      } as Response)
      await Promise.resolve()
    })
    expect(container.querySelector("article[data-verified-receipt]")).not.toBeNull()
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Đã nhận khoản ủng hộ của bạn")
  })
})
