// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { DOSAFE_DOC_FORGERY_DISCLAIMER_VI, type VerifyReceiptResponse } from "@/lib/dosafe-doc-forgery"

import { ReceiptForgeryVerifier } from "./ReceiptForgeryVerifier"

const RAW_PALETTE_CLASS =
  /\b(?:bg|text|border|ring|from|to|via)-(?:white|black|gray|slate|zinc|neutral|stone|red|green|emerald|blue|yellow|amber|orange|indigo|purple|pink|rose|teal|cyan|lime|sky)-\d{2,3}\b|\b(?:bg|text|border)-(?:white|black)\b/

const ACCOUNT_ID = "bbbbbbbb-0000-4000-8000-000000000001"

const SAMPLE_RESPONSE: VerifyReceiptResponse = {
  ok: true,
  accountLabel: "Agribank · ****3456 · NGUYEN VAN A",
  checkedAt: "2026-12-20T05:00:00.000Z",
  validity: {
    serviceStatus: "ok",
    overallStatus: "verified",
    tone: "brand",
    badgeLabelVi: "Chứng từ hợp lệ — chưa phát hiện dấu hiệu chỉnh sửa",
    headlineVi: "Chứng từ hợp lệ — chưa phát hiện dấu hiệu chỉnh sửa",
    summaryVi: "Ảnh biên lai nguyên vẹn, khớp số tiền và mã ủng hộ.",
    checks: [
      {
        key: "authenticity",
        labelVi: "Xác thực ảnh chứng từ (DOSafe)",
        status: "pass",
        detailVi: "Chưa phát hiện dấu hiệu cắt ghép hay chỉnh sửa bất thường trên ảnh chứng từ.",
      },
      {
        key: "amount",
        labelVi: "Đối chiếu số tiền VNĐ",
        status: "pass",
        detailVi: "Số tiền trích xuất từ chứng từ (2.000.000 ₫) khớp chính xác 100% với số tiền dự kiến.",
      },
    ],
    dosafe: {
      verdict: "PASS",
      finalScore: 0.06,
      layerScores: { classical: 0.05, vlmSemantic: 0.07 },
      extractedHints: {
        amountVnd: "2000000",
        dateVn: "2026-12-20",
        bankHint: "Agribank",
        accountLast4: "3456",
        referenceCodes: ["GV2026TEST"],
      },
      fieldChecks: { amount_format_ok: true },
      reasons: ["Phông chữ và bố cục biên lai nhất quán."],
      reasoningVi: "Ảnh biên lai nguyên vẹn, khớp số tiền và mã ủng hộ.",
      tamperRegions: [],
    },
    disclaimerVi: DOSAFE_DOC_FORGERY_DISCLAIMER_VI,
  },
}

let container: HTMLDivElement
let root: Root

async function flushUi() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

function makeFile(name: string, type = "image/jpeg", size = 1024): File {
  const bytes = new Uint8Array(size)
  bytes[0] = 0xff
  bytes[1] = 0xd8
  bytes[2] = 0xff
  return new File([bytes], name, { type })
}

function selectFile(input: HTMLInputElement, file: File) {
  const dt = new DataTransfer()
  dt.items.add(file)
  Object.defineProperty(input, "files", { value: dt.files, configurable: true })
  act(() => {
    input.dispatchEvent(new Event("change", { bubbles: true }))
  })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:receipt-preview")
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
  container.remove()
  vi.restoreAllMocks()
})

describe("ReceiptForgeryVerifier (DOS/Give#985)", () => {
  it("enforces DESIGN.md semantic tokens, zero nested .card, zero primary CTA, and client-only boundary", () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    const source = readFileSync(join(dir, "ReceiptForgeryVerifier.tsx"), "utf8")
    expect(source).not.toMatch(RAW_PALETTE_CLASS)
    expect(source).not.toMatch(/variant\s*=\s*["']primary["']/)
    expect(source).not.toContain("server-only")
    expect(source).not.toContain("dbService")
  })

  it("uploads a selected receipt with optional account/amount/GV code and renders DOSafe validity report", async () => {
    const mockFetch = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify(SAMPLE_RESPONSE), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    })

    act(() => {
      root.render(
        createElement(ReceiptForgeryVerifier, {
          accounts: [{ id: ACCOUNT_ID, label: "Agribank · ****3456 · NGUYEN VAN A", channel: "statement_import" }],
          fetchImpl: mockFetch,
        })
      )
    })
    await flushUi()

    const fileInput = container.querySelector<HTMLInputElement>("#verify-receipt-file")!
    selectFile(fileInput, makeFile("bien-lai.jpg"))
    await flushUi()

    const amountInput = container.querySelector<HTMLInputElement>("#verify-receipt-amount")!
    const refInput = container.querySelector<HTMLInputElement>("#verify-receipt-ref")!
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
    act(() => {
      setter.call(amountInput, "2.000.000")
      amountInput.dispatchEvent(new Event("input", { bubbles: true }))
      setter.call(refInput, "gv2026test")
      refInput.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await flushUi()

    const form = container.querySelector("form")!
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
      await Promise.resolve()
    })
    await flushUi()

    expect(mockFetch).toHaveBeenCalledTimes(1)
    const [url, init] = mockFetch.mock.calls[0]
    expect(url).toBe("/api/me/statements/verify-receipt")
    expect(init?.body).toBeInstanceOf(FormData)
    const fd = init?.body as FormData
    expect(fd.get("accountId")).toBe(ACCOUNT_ID)
    expect(fd.get("expectedAmountVnd")).toBe("2.000.000")
    expect(fd.get("expectedReferenceCode")).toBe("GV2026TEST")

    const resultEl = container.querySelector("[data-verify-receipt-result]")!
    expect(resultEl).not.toBeNull()
    expect(resultEl.textContent).toContain("Chứng từ hợp lệ — chưa phát hiện dấu hiệu chỉnh sửa")
    expect(resultEl.textContent).toContain("Agribank · ****3456")
    expect(resultEl.textContent).toContain("6%")
    expect(resultEl.querySelector("[data-verify-disclaimer]")?.textContent).toContain("Nghị định 93/2021")
    expect(container.textContent).not.toMatch(/\b(DOSafe|Tingee|NAPAS)\b/i)

    // Long file-format & verification-status badges wrap cleanly on narrow mobile cards (DOS/Give#1325)
    const formatBadge = Array.from(container.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "JPEG · PNG · WebP · Tối đa 4 MB"
    )
    expect(formatBadge).toBeDefined()
    expect(formatBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(formatBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(formatBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")

    const statusBadge = resultEl.querySelector("[data-verify-receipt-status]")!
    expect(statusBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(statusBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(statusBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")

    // Individual verification check badges wrap cleanly inside min-w-0 rows (DOS/Give#1359)
    const checkBadges = Array.from(resultEl.querySelectorAll("[data-verify-checks] span.rounded.font-semibold"))
    expect(checkBadges.length).toBeGreaterThan(0)
    for (const checkBadge of checkBadges) {
      expect(checkBadge.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
      expect(checkBadge.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(checkBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    }
  })

  it("validates missing file and displays calm Vietnamese alert on HTTP 429/500 errors", async () => {
    const mockFetch = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify({ ok: false, code: "RATE_LIMITED", error: "Quá giới hạn 10 lượt." }), {
        status: 429,
        headers: { "Content-Type": "application/json" },
      })
    })

    act(() => {
      root.render(createElement(ReceiptForgeryVerifier, { accounts: [], fetchImpl: mockFetch }))
    })
    await flushUi()

    const form = container.querySelector("form")!
    act(() => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    await flushUi()
    expect(container.querySelector("[data-verify-receipt-error]")?.textContent).toContain("Vui lòng chọn ảnh")
    expect(mockFetch).not.toHaveBeenCalled()

    const fileInput = container.querySelector<HTMLInputElement>("#verify-receipt-file")!
    selectFile(fileInput, makeFile("receipt.jpg"))
    await flushUi()

    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
      await Promise.resolve()
    })
    await flushUi()
    expect(container.querySelector("[data-verify-receipt-error]")?.textContent).toContain("Quá giới hạn 10 lượt.")
  })

  it("rejects >4 MB files client-side before fetching and handles non-JSON HTTP 413 calmly", async () => {
    const mockFetch = vi.fn<typeof fetch>(async () => {
      return new Response("Request Entity Too Large", {
        status: 413,
        headers: { "Content-Type": "text/plain" },
      })
    })

    act(() => {
      root.render(createElement(ReceiptForgeryVerifier, { accounts: [], fetchImpl: mockFetch }))
    })
    await flushUi()

    const fileInput = container.querySelector<HTMLInputElement>("#verify-receipt-file")!
    // Select a valid file first, then replace with an invalid >4 MB file:
    // the previous file MUST be cleared so submit cannot silently check the old file.
    selectFile(fileInput, makeFile("old-valid.jpg", "image/jpeg", 1024))
    await flushUi()
    selectFile(fileInput, makeFile("huge-5mb.jpg", "image/jpeg", 5 * 1024 * 1024))
    await flushUi()

    expect(container.querySelector("[data-verify-receipt-error]")?.textContent).toContain(
      "vượt quá giới hạn tối đa 4 MB"
    )
    const form = container.querySelector("form")!
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
      await Promise.resolve()
    })
    await flushUi()
    expect(mockFetch).not.toHaveBeenCalled()

    // Valid-sized file hitting a proxy/platform non-JSON 413 response
    selectFile(fileInput, makeFile("ok.jpg", "image/jpeg", 1024))
    await flushUi()
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
      await Promise.resolve()
    })
    await flushUi()

    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(container.querySelector("[data-verify-receipt-error]")?.textContent).toContain("4 MB")
  })

  it("strips internal vendor names cleanly from unavailable and warning API responses (DOS/Give#1050)", async () => {
    const unavailableResponse: VerifyReceiptResponse = {
      ok: true,
      accountLabel: "Agribank · ****3456 · NGUYEN VAN A",
      checkedAt: "2026-12-20T05:00:00.000Z",
      validity: {
        serviceStatus: "rate_limited",
        overallStatus: "unavailable",
        tone: "neutral",
        badgeLabelVi: "DOSafe tạm quá tải",
        headlineVi: "Chưa thể xác thực tự động bằng DOSafe lúc này",
        summaryVi: "Hệ thống DOSafe đang tạm quá tải. Vui lòng thử lại sau ít phút.",
        checks: [
          {
            key: "authenticity",
            labelVi: "Xác thực ảnh chứng từ (DOSafe)",
            status: "unknown",
            detailVi: "Dịch vụ kiểm tra xác thực chứng từ DOSafe tạm thời chưa sẵn sàng.",
          },
        ],
        dosafe: null,
        disclaimerVi: DOSAFE_DOC_FORGERY_DISCLAIMER_VI,
      },
    }

    const warningResponse: VerifyReceiptResponse = {
      ok: true,
      accountLabel: "Agribank · ****3456 · NGUYEN VAN A",
      checkedAt: "2026-12-20T05:00:00.000Z",
      validity: {
        serviceStatus: "ok",
        overallStatus: "warning",
        tone: "danger",
        badgeLabelVi: "Cảnh báo nghi vấn chỉnh sửa",
        headlineVi: "Cảnh báo: DOSafe phát hiện dấu hiệu nghi vấn chỉnh sửa trên chứng từ",
        summaryVi: "DOSafe không xác nhận được tính nguyên vẹn của ảnh biên lai.",
        checks: [
          {
            key: "authenticity",
            labelVi: "Xác thực ảnh chứng từ (DOSafe)",
            status: "fail",
            detailVi: "Kiểm tra DOSafe phát hiện vùng chữ số bất thường.",
          },
        ],
        dosafe: {
          verdict: "REJECT",
          finalScore: 0.92,
          layerScores: { classical: 0.9 },
          extractedHints: {
            amountVnd: null,
            dateVn: null,
            bankHint: null,
            accountLast4: null,
            referenceCodes: [],
          },
          fieldChecks: {},
          reasons: ["DOSafe phát hiện vùng chỉnh sửa quanh số tiền."],
          reasoningVi: "Phát hiện bất thường.",
          tamperRegions: [{ x: 10, y: 10, w: 50, h: 20 }],
        },
        disclaimerVi: DOSAFE_DOC_FORGERY_DISCLAIMER_VI,
      },
    }

    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(unavailableResponse), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(warningResponse), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )

    act(() => {
      root.render(createElement(ReceiptForgeryVerifier, { accounts: [], fetchImpl: mockFetch }))
    })
    await flushUi()

    const fileInput = container.querySelector<HTMLInputElement>("#verify-receipt-file")!
    selectFile(fileInput, makeFile("receipt-1.jpg"))
    await flushUi()

    const form = container.querySelector("form")!
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
      await Promise.resolve()
    })
    await flushUi()

    expect(container.textContent).toContain("Hệ thống tạm quá tải")
    expect(container.textContent).toContain("Chưa thể xác thực tự động lúc này")
    expect(container.textContent).toContain("Hệ thống đang tạm quá tải")
    expect(container.textContent).not.toContain("Hệ thống hệ thống")
    expect(container.textContent).not.toMatch(/\b(DOSafe|Tingee|NAPAS)\b/i)

    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
      await Promise.resolve()
    })
    await flushUi()

    expect(container.textContent).toContain("Cảnh báo: Hệ thống phát hiện dấu hiệu nghi vấn chỉnh sửa trên chứng từ")
    expect(container.textContent).toContain("Hệ thống không xác nhận được tính nguyên vẹn")
    expect(container.textContent).toContain("Hệ thống phát hiện vùng chỉnh sửa quanh số tiền.")
    expect(container.textContent).not.toMatch(/\b(DOSafe|Tingee|NAPAS)\b/i)
  })
})
