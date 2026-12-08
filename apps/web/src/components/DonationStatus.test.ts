// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { POLL_INTERVAL_MS } from "@/lib/contributions"

import { DonationStatus } from "./DonationStatus"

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
