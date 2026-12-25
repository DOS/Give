// @vitest-environment happy-dom
/**
 * Covers `/admin/ai-screening` Tab 2 3-Layer Organization Verification workbench
 * (`OrgVerificationCard` + `AiScreeningWorkbench` integration, DOS/Give#1021):
 * - Layer 1: VietQR MST lookup + Vietnamese legal-name cross-check badges
 *   (`exact`, `strong_match`, `partial_match`, `mismatch`) + degraded states.
 * - Layer 2A: CSPRNG DNS TXT token generation (`Tạo mã TXT mới`) with copyable
 *   `_give-verification.<domain>` instructions, stale-instruction clearing on
 *   domain edits, and live DNS TXT check states (`verified`, `not_found`,
 *   `timeout`, `unavailable`).
 * - Layer 2B: DOSafe GPKD / Quyết định thành lập forgery screening upload,
 *   client-side file validation, mid-flight file switch abort (prevents stale
 *   verdict attribution), cancel focus restoration, verdict badges, and tamper
 *   region details.
 * - DESIGN.md invariants: zero `.btn-primary` in `OrgVerificationCard`, zero
 *   nested `.card .card`, `min-h-11` targets, `<InfoTip>` progressive
 *   disclosure, single centralized `aria-live="polite"` status announcer,
 *   honest four-eyes moderation note, and semantic tokens only.
 */
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildOrgLicenseVerificationReport, ORG_LICENSE_MAX_UPLOAD_BYTES } from "@/lib/org-verification"

import { AiScreeningWorkbench } from "./AiScreeningWorkbench"
import { OrgVerificationCard } from "./OrgVerificationCard"
import type { AdminScreeningActionResult } from "./types"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const VALID_TOKEN = "give-verify-0123456789abcdef0123456789abcdef"

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  })
}

function setInputValue(input: HTMLInputElement, value: string) {
  const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
  nativeSetter?.call(input, value)
  input.dispatchEvent(new Event("input", { bubbles: true }))
  input.dispatchEvent(new Event("change", { bubbles: true }))
}

function setFileInput(input: HTMLInputElement, file: File) {
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [file],
  })
  input.dispatchEvent(new Event("change", { bubbles: true }))
}

describe("OrgVerificationCard (DOS/Give#1021)", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement("div")
    document.body.appendChild(container)
    root = createRoot(container)
    if (typeof URL.createObjectURL !== "function") {
      vi.stubGlobal("URL", {
        ...URL,
        createObjectURL: vi.fn(() => "blob:mock-license-preview"),
        revokeObjectURL: vi.fn(),
      })
    } else {
      vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock-license-preview")
      vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    }
  })

  afterEach(async () => {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    vi.restoreAllMocks()
  })

  it("renders all 3 layers, InfoTip disclosures, four-eyes note, zero nested cards, and zero primary buttons", async () => {
    await act(async () => {
      root.render(createElement(OrgVerificationCard, { fetchImpl: vi.fn() as unknown as typeof fetch }))
    })

    const card = container.querySelector("[data-org-verification-card]")!
    expect(card).not.toBeNull()
    expect(card.textContent).toContain("Xác minh pháp nhân tổ chức (MST · Tên miền · GPKD)")
    expect(card.textContent).toContain("Lớp 1 — Tra cứu MST VietQR & đối chiếu tên pháp lý")
    expect(card.textContent).toContain("Lớp 2A — Xác minh tên miền chính thức (DNS TXT)")
    expect(card.textContent).toContain("Lớp 2B — Kiểm tra giả mạo ảnh GPKD / Quyết định thành lập (DOSafe)")
    expect(card.textContent).toContain("kiểm duyệt 4 mắt")

    expect(card.querySelectorAll(".btn-primary")).toHaveLength(0)
    expect(card.querySelectorAll(".card .card")).toHaveLength(0)
    expect(card.querySelectorAll('[data-slot="infotip"]').length).toBeGreaterThanOrEqual(6)
    expect(card.querySelectorAll('[aria-live="polite"]')).toHaveLength(1)
  })

  it("validates MST client-side and runs Layer 1 VietQR lookup + legal-name match badge rendering", async () => {
    const mockFetch = vi.fn(async () =>
      jsonRes({
        ok: true,
        action: "check",
        taxLookup: {
          status: "found",
          snapshot: {
            taxCode: "0101234567",
            officialName: "CÔNG TY TNHH XÃ HỘI ÁNH SÁNG",
            internationalName: "ANH SANG SOCIAL CO., LTD",
            shortName: "ANH SANG",
            address: "123 Nguyễn Huệ, Quận 1, TP. Hồ Chí Minh",
            taxStatus: "NNT đang hoạt động",
            provider: "vietqr_business",
            fetchedAtIso: "2026-12-20T11:00:00.000Z",
            legalNameComparison: {
              matchLevel: "strong_match",
              detailVi: "Tên khai báo khớp mạnh với tên doanh nghiệp chính thức.",
            },
          },
        },
        domainVerification: null,
        checkedAt: "2026-12-20T11:00:00.000Z",
        remaining: 59,
        limit: 60,
      })
    )

    await act(async () => {
      root.render(createElement(OrgVerificationCard, { fetchImpl: mockFetch as unknown as typeof fetch }))
    })

    const taxInput = container.querySelector<HTMLInputElement>("#org-verify-tax-id")!
    const nameInput = container.querySelector<HTMLInputElement>("#org-verify-legal-name")!
    const taxForm = taxInput.closest("form")!

    // Invalid MST shows inline error and does not fetch
    await act(async () => {
      setInputValue(taxInput, "12345")
    })
    await act(async () => {
      taxForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(taxInput.getAttribute("aria-invalid")).toBe("true")
    expect(mockFetch).not.toHaveBeenCalled()

    // Typing clears error; valid MST + name submits
    await act(async () => {
      setInputValue(taxInput, "0101234567")
      setInputValue(nameInput, "CTY TNHH Xã hội Ánh Sáng")
    })
    expect(taxInput.getAttribute("aria-invalid")).toBeNull()

    await act(async () => {
      taxForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })

    expect(mockFetch).toHaveBeenCalledTimes(1)
    const [url, init] = mockFetch.mock.calls[0]! as unknown as [string, RequestInit]
    expect(url).toBe("/api/admin/org-verification/check")
    expect(JSON.parse(String(init.body))).toEqual({
      action: "check",
      taxId: "0101234567",
      declaredLegalName: "CTY TNHH Xã hội Ánh Sáng",
    })

    const resultPanel = container.querySelector('[data-org-tax-result="found"]')!
    expect(resultPanel).not.toBeNull()
    expect(resultPanel.textContent).toContain("CÔNG TY TNHH XÃ HỘI ÁNH SÁNG")
    expect(resultPanel.textContent).toContain("ANH SANG")
    expect(resultPanel.textContent).toContain("123 Nguyễn Huệ")
    expect(container.querySelector('[data-org-name-match="strong_match"]')?.textContent).toContain("Khớp mạnh")

    // Editing declaredLegalName after MST lookup immediately recomputes nameMatch without re-fetching (DOS/Give#1043)
    await act(async () => {
      setInputValue(nameInput, "CÔNG TY TNHH XÃ HỘI ÁNH SÁNG")
    })
    expect(container.querySelector('[data-org-name-match="exact"]')?.textContent).toContain("Khớp chính xác")
    expect(mockFetch).toHaveBeenCalledTimes(1)

    await act(async () => {
      setInputValue(nameInput, "Công ty Cổ phần Hoàn Toàn Khác")
    })
    expect(container.querySelector('[data-org-name-match="mismatch"]')?.textContent).toContain("Không khớp")

    // Clearing declaredLegalName clears the comparison badge & detail completely
    await act(async () => {
      setInputValue(nameInput, "   ")
    })
    expect(container.querySelector("[data-org-name-match]")).toBeNull()
    expect(container.querySelector("[data-org-name-comparison-detail]")).toBeNull()

    // Typing a new name restores live comparison cleanly
    await act(async () => {
      setInputValue(nameInput, "CTY TNHH Xã hội Ánh Sáng")
    })
    expect(container.querySelector('[data-org-name-match="strong_match"]')?.textContent).toContain("Khớp mạnh")

    // Editing MST clears stale taxResult immediately
    await act(async () => {
      setInputValue(taxInput, "0309998888")
    })
    expect(container.querySelector("[data-org-tax-result]")).toBeNull()
  })

  it("aborts in-flight Layer 1 MST lookup and clears stale results when editing MST input (DOS/Give#1039)", async () => {
    let resolveFirstFetch!: (res: Response) => void
    let capturedSignal: AbortSignal | undefined
    const mockFetch = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((resolve) => {
          capturedSignal = init?.signal ?? undefined
          resolveFirstFetch = resolve
        })
    )

    await act(async () => {
      root.render(createElement(OrgVerificationCard, { fetchImpl: mockFetch as unknown as typeof fetch }))
    })

    const taxInput = container.querySelector<HTMLInputElement>("#org-verify-tax-id")!
    const taxForm = taxInput.closest("form")!
    const submitBtn = taxForm.querySelector<HTMLButtonElement>('button[type="submit"]')!

    await act(async () => {
      setInputValue(taxInput, "0101234567")
    })

    // Start in-flight MST lookup for 0101234567
    await act(async () => {
      taxForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(capturedSignal?.aborted).toBe(false)
    expect(submitBtn.disabled).toBe(true)

    // Edit MST input mid-flight -> aborts controller and re-enables submit immediately
    await act(async () => {
      setInputValue(taxInput, "0309998888")
    })
    expect(capturedSignal?.aborted).toBe(true)
    expect(submitBtn.disabled).toBe(false)

    // Stale promise resolving later MUST NEVER render old org snapshot under new MST
    await act(async () => {
      resolveFirstFetch(
        jsonRes({
          ok: true,
          action: "check",
          taxLookup: {
            status: "found",
            snapshot: {
              taxCode: "0101234567",
              officialName: "CÔNG TY CŨ BỊ HỦY",
              provider: "vietqr_business",
              fetchedAtIso: "2026-12-20T12:00:00.000Z",
            },
          },
          domainVerification: null,
          checkedAt: "2026-12-20T12:00:00.000Z",
          remaining: 59,
          limit: 60,
        })
      )
      await Promise.resolve()
    })

    expect(container.querySelector("[data-org-tax-result]")).toBeNull()
    expect(taxInput.value).toBe("0309998888")
  })

  it("renders degraded Layer 1 VietQR states and 429 rate-limit callouts cleanly", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonRes({
          ok: true,
          action: "check",
          taxLookup: { status: "timeout" },
          domainVerification: null,
          checkedAt: "2026-12-20T11:00:00.000Z",
          remaining: 58,
          limit: 60,
        })
      )
      .mockResolvedValueOnce(
        jsonRes({
          ok: true,
          action: "check",
          taxLookup: { status: "not_found" },
          domainVerification: null,
          checkedAt: "2026-12-20T11:00:30.000Z",
          remaining: 57,
          limit: 60,
        })
      )
      .mockResolvedValueOnce(jsonRes({ ok: false, code: "RATE_LIMITED", error: "Quá giới hạn 60 lượt/giờ." }, 429))

    await act(async () => {
      root.render(createElement(OrgVerificationCard, { fetchImpl: mockFetch as unknown as typeof fetch }))
    })

    const taxInput = container.querySelector<HTMLInputElement>("#org-verify-tax-id")!
    const taxForm = taxInput.closest("form")!

    await act(async () => {
      setInputValue(taxInput, "0101234567")
    })
    await act(async () => {
      taxForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(container.querySelector('[data-org-tax-result="timeout"]')?.textContent).toContain("quá thời gian chờ")

    await act(async () => {
      taxForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(container.querySelector('[data-org-tax-result="not_found"]')?.textContent).toContain(
      "Không tìm thấy mã số thuế"
    )

    await act(async () => {
      taxForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(container.querySelector("[data-org-tax-error]")?.textContent).toContain("Quá giới hạn 60 lượt/giờ.")
  })

  it("runs Layer 2A token generation, clears stale TXT instructions on domain edit, and renders DNS TXT states", async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonRes({
          ok: true,
          action: "generate_token",
          domain: "quyanhsang.org.vn",
          recordName: "_give-verification.quyanhsang.org.vn",
          recordType: "TXT",
          token: VALID_TOKEN,
          generatedAt: "2026-12-20T11:01:00.000Z",
          remaining: 59,
          limit: 60,
        })
      )
      .mockResolvedValueOnce(
        jsonRes({
          ok: true,
          action: "check",
          taxLookup: null,
          domainVerification: {
            status: "verified",
            domain: "quyanhsang.org.vn",
            txtHost: "_give-verification.quyanhsang.org.vn",
            verifiedAtIso: "2026-12-20T11:02:00.000Z",
          },
          checkedAt: "2026-12-20T11:02:00.000Z",
          remaining: 58,
          limit: 60,
        })
      )
      .mockResolvedValueOnce(
        jsonRes({
          ok: true,
          action: "check",
          taxLookup: null,
          domainVerification: {
            status: "not_found",
            domain: "quyanhsang.org.vn",
            txtHost: "_give-verification.quyanhsang.org.vn",
          },
          checkedAt: "2026-12-20T11:03:00.000Z",
          remaining: 57,
          limit: 60,
        })
      )
      .mockResolvedValueOnce(
        jsonRes({
          ok: true,
          action: "check",
          taxLookup: null,
          domainVerification: {
            status: "unavailable",
            domain: "quyanhsang.org.vn",
            txtHost: "_give-verification.quyanhsang.org.vn",
          },
          checkedAt: "2026-12-20T11:04:00.000Z",
          remaining: 56,
          limit: 60,
        })
      )

    await act(async () => {
      root.render(createElement(OrgVerificationCard, { fetchImpl: mockFetch as unknown as typeof fetch }))
    })

    const domainInput = container.querySelector<HTMLInputElement>("#org-verify-domain")!
    const tokenInput = container.querySelector<HTMLInputElement>("#org-verify-domain-token")!
    const generateBtn = container.querySelector<HTMLButtonElement>("[data-org-generate-txt-btn]")!
    const domainForm = domainInput.closest("form")!

    await act(async () => {
      setInputValue(domainInput, "quyanhsang.org.vn")
    })
    await act(async () => {
      generateBtn.click()
    })

    expect(tokenInput.value).toBe(VALID_TOKEN)
    const instructions = container.querySelector("[data-org-generated-txt]")!
    expect(instructions).not.toBeNull()
    expect(instructions.textContent).toContain("_give-verification.quyanhsang.org.vn")
    expect(instructions.textContent).toContain(VALID_TOKEN)

    // Submit DNS TXT verification -> verified
    await act(async () => {
      domainForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(container.querySelector('[data-org-domain-result="verified"]')?.textContent).toContain("Đã xác minh")

    // Re-submit -> not_found, then unavailable
    await act(async () => {
      domainForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(container.querySelector('[data-org-domain-result="not_found"]')?.textContent).toContain("Chưa tìm thấy")

    await act(async () => {
      domainForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(container.querySelector('[data-org-domain-result="unavailable"]')?.textContent).toContain("Lỗi DNS tạm thời")

    // Editing domain to another org clears stale TXT instructions & previous DNS result
    await act(async () => {
      setInputValue(domainInput, "other-org.vn")
    })
    expect(container.querySelector("[data-org-generated-txt]")).toBeNull()
    expect(container.querySelector("[data-org-domain-result]")).toBeNull()
  })

  it("validates GPKD file client-side and renders DOSafe warning with tamper regions and unavailable state", async () => {
    const warningReport = buildOrgLicenseVerificationReport({
      serviceStatus: "ok",
      dosafe: {
        verdict: "REJECT",
        finalScore: 0.91,
        layerScores: { classical: 0.88, vlmSemantic: 0.94 },
        tamperRegions: [{ x: 120, y: 240, w: 300, h: 64, score: 0.92 }],
        reasoningVi: "Phát hiện vùng chữ số MST bị ghép đè bất thường.",
        extractedHints: {
          amountVnd: null,
          dateVn: null,
          bankHint: null,
          accountLast4: null,
          referenceCodes: [],
        },
        fieldChecks: {},
        reasons: ["Nhiễu cục bộ không đồng nhất quanh dòng mã số doanh nghiệp."],
      },
      checkedAtIso: "2026-12-20T11:05:00.000Z",
    })

    const unavailableReport = buildOrgLicenseVerificationReport({
      serviceStatus: "unavailable",
      dosafe: null,
      checkedAtIso: "2026-12-20T11:06:00.000Z",
    })

    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonRes({
          ok: true,
          report: warningReport,
          checkedAt: warningReport.checkedAtIso,
          remaining: 29,
          limit: 30,
        })
      )
      .mockResolvedValueOnce(
        jsonRes({
          ok: true,
          report: unavailableReport,
          checkedAt: unavailableReport.checkedAtIso,
          remaining: 28,
          limit: 30,
        })
      )

    await act(async () => {
      root.render(createElement(OrgVerificationCard, { fetchImpl: mockFetch as unknown as typeof fetch }))
    })

    const fileInput = container.querySelector<HTMLInputElement>("#org-verify-license-file")!
    const licenseForm = fileInput.closest("form")!

    // Submit without selecting a file marks file input aria-invalid & describedby error
    await act(async () => {
      licenseForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(container.querySelector("[data-org-license-error]")?.textContent).toContain("Vui lòng chọn ảnh GPKD")
    expect(fileInput.getAttribute("aria-invalid")).toBe("true")
    expect(fileInput.getAttribute("aria-describedby")).toContain("org-verify-license-error")

    // Oversized file and non-image MIME rejected client-side
    const hugeFile = new File([new Uint8Array(ORG_LICENSE_MAX_UPLOAD_BYTES + 1)], "huge.png", { type: "image/png" })
    await act(async () => {
      setFileInput(fileInput, hugeFile)
    })
    expect(container.querySelector("[data-org-license-error]")?.textContent).toContain("4 MB")

    const pdfFile = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "doc.pdf", { type: "application/pdf" })
    await act(async () => {
      setFileInput(fileInput, pdfFile)
    })
    expect(container.querySelector("[data-org-license-error]")?.textContent).toContain("JPEG, PNG hoặc WebP")
    expect(mockFetch).not.toHaveBeenCalled()

    // Valid PNG file uploads and renders warning + tamper regions + filename
    const validFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], "gpkd.png", {
      type: "image/png",
    })
    await act(async () => {
      setFileInput(fileInput, validFile)
    })
    expect(fileInput.getAttribute("aria-invalid")).toBeNull()

    await act(async () => {
      licenseForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })

    expect(mockFetch).toHaveBeenCalledTimes(1)
    const [url, init] = mockFetch.mock.calls[0]! as unknown as [string, RequestInit]
    expect(url).toBe("/api/admin/org-verification/verify-license")
    expect(init.body).toBeInstanceOf(FormData)

    const resultBox = container.querySelector('[data-org-license-result="warning"]')!
    expect(resultBox.textContent).toContain("gpkd.png")
    expect(container.querySelector('[data-org-license-badge="warning"]')?.textContent).toContain(
      "Cảnh báo nghi vấn chỉnh sửa"
    )
    expect(container.querySelector("[data-org-license-tamper-regions]")?.textContent).toContain("tọa độ (120, 240)")
    expect(container.querySelector("[data-org-license-tamper-regions]")?.textContent).toContain("92%")

    // Re-submit -> unavailable DOSafe state renders gracefully
    await act(async () => {
      licenseForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(container.querySelector('[data-org-license-badge="unavailable"]')?.textContent).toContain(
      "DOSafe tạm gián đoạn"
    )
  })

  it("aborts in-flight Layer 2B DOSafe request when selecting a new GPKD file so stale verdicts never render", async () => {
    const passReport = buildOrgLicenseVerificationReport({
      serviceStatus: "ok",
      dosafe: {
        verdict: "PASS",
        finalScore: 0.03,
        layerScores: { classical: 0.02 },
        tamperRegions: [],
        reasoningVi: "Ảnh hợp lệ.",
        extractedHints: {
          amountVnd: null,
          dateVn: null,
          bankHint: null,
          accountLast4: null,
          referenceCodes: [],
        },
        fieldChecks: {},
        reasons: [],
      },
      checkedAtIso: "2026-12-20T11:05:00.000Z",
    })

    let resolveFirstFetch!: (res: Response) => void
    let capturedSignal: AbortSignal | undefined
    const mockFetch = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((resolve) => {
          capturedSignal = init?.signal ?? undefined
          resolveFirstFetch = resolve
        })
    )

    await act(async () => {
      root.render(createElement(OrgVerificationCard, { fetchImpl: mockFetch as unknown as typeof fetch }))
    })

    const fileInput = container.querySelector<HTMLInputElement>("#org-verify-license-file")!
    const licenseForm = fileInput.closest("form")!

    const legitFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], "legit.png", {
      type: "image/png",
    })
    await act(async () => {
      setFileInput(fileInput, legitFile)
    })

    // Start in-flight check for legit.png
    await act(async () => {
      licenseForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(capturedSignal?.aborted).toBe(false)

    // Switch to forged.png while legit.png is still in-flight
    const forgedFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], "forged.png", {
      type: "image/png",
    })
    await act(async () => {
      setFileInput(fileInput, forgedFile)
    })

    // In-flight request must be aborted immediately
    expect(capturedSignal?.aborted).toBe(true)

    // Even if the stale promise resolves later, legit.png's PASS report must NEVER render under forged.png
    await act(async () => {
      resolveFirstFetch(
        jsonRes({
          ok: true,
          report: passReport,
          checkedAt: passReport.checkedAtIso,
          remaining: 29,
          limit: 30,
        })
      )
      await Promise.resolve()
    })

    expect(container.querySelector("[data-org-license-result]")).toBeNull()
    expect(container.querySelector("[data-org-selected-license]")?.textContent).toContain("forged.png")
  })

  it("integrates into AiScreeningWorkbench Tab 2 while preserving max 1 primary button and zero nested cards", async () => {
    const noopAction = vi.fn(async (): Promise<AdminScreeningActionResult> => ({ ok: false, error: "noop" }))
    await act(async () => {
      root.render(
        createElement(AiScreeningWorkbench, {
          canModerate: true,
          canFinance: true,
          initialTab: "lookup",
          initialTarget: null,
          pendingCampaigns: [],
          pendingAccounts: [],
          openReports: [],
          queueLoadWarnings: [],
          screenCampaignAction: noopAction,
          screenAccountAction: noopAction,
          runAdHocAction: noopAction,
          fetchImpl: vi.fn() as unknown as typeof fetch,
        })
      )
    })

    const lookupPanel = container.querySelector('[role="tabpanel"][aria-labelledby="ai-tab-lookup"]')!
    expect(lookupPanel.hasAttribute("hidden")).toBe(false)
    expect(lookupPanel.querySelector("[data-org-verification-card]")).not.toBeNull()
    expect(lookupPanel.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(lookupPanel.querySelectorAll(".card .card")).toHaveLength(0)
  })

  it("uses exclusively Give semantic tokens (no raw Tailwind palette classes)", () => {
    const cardPath = resolve(dirname(fileURLToPath(import.meta.url)), "OrgVerificationCard.tsx")
    const src = readFileSync(cardPath, "utf8")
    expect(src).not.toMatch(
      /\b(?:bg|text|border)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/
    )
    expect(src).not.toContain('variant="primary"')
  })

  it("wraps layer header badges inside min-w-0 flex containers (Give v98E, DOS/Give#1338)", async () => {
    await act(async () => {
      root.render(createElement(OrgVerificationCard, { fetchImpl: vi.fn() as unknown as typeof fetch }))
    })
    const spans = Array.from(container.querySelectorAll("span"))
    for (const label of ["VietQR Business API", "DNS TXT", "JPEG · PNG · WebP · ≤ 4 MB"]) {
      const badge = spans.find((el) => el.textContent?.trim() === label)
      expect(badge).toBeDefined()
      expect(badge!.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    }
  })
})
