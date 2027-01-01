// @vitest-environment happy-dom
/** OrganizerProfileForm MST tax-ID lookup & progressive enhancement tests (DOS/Give#1020). */
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts } from "@/components/ui/Toast"
import type { Organizer } from "@/lib/campaigns"
import type { ActionResult } from "@/lib/errors"
import type { TaxLookupSnapshot } from "@/lib/org-verification"

import { OrganizerProfileForm } from "./OrganizerProfileForm"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const USER_ID = "11111111-1111-4111-8111-111111111111"

const SAMPLE_SNAPSHOT: TaxLookupSnapshot = {
  taxCode: "0101245486",
  officialName: "CÔNG TY CỔ PHẦN CÔNG NGHỆ GIVE VIỆT NAM",
  internationalName: "GIVE VIETNAM TECHNOLOGY JOINT STOCK COMPANY",
  shortName: "GIVE VIETNAM JSC",
  address: "Số 12 Phố Huế, Hoàn Kiếm, Hà Nội",
  taxStatus: "Đang hoạt động",
  provider: "vietqr_business",
  fetchedAtIso: "2026-12-20T10:00:00.000Z",
}

let container: HTMLDivElement
let root: Root

function makeOrganizer(overrides: Partial<Organizer> = {}): Organizer {
  return {
    user_id: USER_ID,
    kind: "organization",
    legal_name: "Quỹ học bổng vùng cao",
    display_name: "Quỹ vùng cao",
    phone: "0901234567",
    verification_status: "unverified",
    verified_at: null,
    created_at: "2026-11-01T00:00:00Z",
    ...overrides,
  }
}

function renderProfileForm(
  options: {
    organizer?: Organizer | null
    action?: (state: ActionResult, formData: FormData) => Promise<ActionResult>
    fetchImpl?: typeof fetch
  } = {}
) {
  act(() => {
    root.render(
      createElement(OrganizerProfileForm, {
        organizer: options.organizer ?? null,
        action: options.action ?? (async () => null),
        fetchImpl: options.fetchImpl,
      })
    )
  })
}

function setInputValue(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
    input.dispatchEvent(new Event("change", { bubbles: true }))
  })
}

function selectKind(kind: "individual" | "organization") {
  const radio = container.querySelector<HTMLInputElement>(`input[type="radio"][name="kind"][value="${kind}"]`)!
  expect(radio).toBeTruthy()
  act(() => {
    radio.click()
  })
}

function jsonFetchResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  })
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  clearToasts()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  clearToasts()
  vi.restoreAllMocks()
})

describe("OrganizerProfileForm (DOS/Give#1020)", () => {
  it("hides MST helper for individual onboarding and reveals it above legal_name when organization is selected", () => {
    renderProfileForm({ organizer: null })

    expect(container.querySelector("[data-mst-lookup-panel]")).toBeNull()
    expect(container.querySelector<HTMLInputElement>('input[name="kind"][value="individual"]')?.checked).toBe(true)
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')?.textContent).toBe("Tạo hồ sơ")

    selectKind("organization")

    const panel = container.querySelector<HTMLElement>("[data-mst-lookup-panel]")
    expect(panel).not.toBeNull()
    expect(panel?.className).toContain("noscript:hidden")
    expect(panel?.querySelectorAll(".card")).toHaveLength(0)

    const taxInput = container.querySelector<HTMLInputElement>("#org_tax_code")!
    expect(taxInput).not.toBeNull()
    expect(taxInput.getAttribute("name")).toBeNull()
    expect(taxInput.getAttribute("inputmode")).toBe("numeric")
    expect(taxInput.getAttribute("aria-invalid")).toBe("false")
    expect(container.querySelector("#org_tax_code_info")?.getAttribute("data-slot")).toBe("infotip-popover")

    const liveRegion = container.querySelector("[data-mst-lookup-status]")
    expect(liveRegion?.getAttribute("aria-live")).toBe("polite")
    expect(liveRegion?.className).not.toContain("empty:hidden")

    const lookupBtn = container.querySelector<HTMLButtonElement>("[data-mst-lookup-button]")!
    expect(lookupBtn.type).toBe("button")
    expect(lookupBtn.className).toContain("min-h-11")

    // Panel appears before legal_name in DOM order
    const legalInput = container.querySelector<HTMLInputElement>("#legal_name")!
    expect(Boolean(panel!.compareDocumentPosition(legalInput) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)

    // Switching back to individual hides the helper panel cleanly
    selectKind("individual")
    expect(container.querySelector("[data-mst-lookup-panel]")).toBeNull()
  })

  it("syncs pre-hydration radio selection and typed legal_name on hydrate without trapping the MST panel hidden", () => {
    act(() => root.unmount())
    const element = createElement(OrganizerProfileForm, { organizer: null, action: async () => null })
    container.innerHTML = renderToString(element)

    // Simulate user selecting "Tổ chức" and typing legal_name before JS hydration
    const indRadio = container.querySelector<HTMLInputElement>('input[name="kind"][value="individual"]')!
    const orgRadio = container.querySelector<HTMLInputElement>('input[name="kind"][value="organization"]')!
    const legalInput = container.querySelector<HTMLInputElement>("#legal_name")!
    indRadio.checked = false
    orgRadio.checked = true
    legalInput.value = "CÔNG TY CỔ PHẦN GIVE"

    act(() => {
      root = hydrateRoot(container, element)
    })

    expect(container.querySelector("[data-mst-lookup-panel]")).not.toBeNull()
    expect(container.querySelector<HTMLInputElement>("#legal_name")?.value).toBe("CÔNG TY CỔ PHẦN GIVE")
  })

  it("validates MST format on blur or submit without premature errors while typing", () => {
    const fetchMock = vi.fn<typeof fetch>()
    renderProfileForm({ organizer: makeOrganizer({ legal_name: "", display_name: "" }), fetchImpl: fetchMock })

    const taxInput = container.querySelector<HTMLInputElement>("#org_tax_code")!
    const lookupBtn = container.querySelector<HTMLButtonElement>("[data-mst-lookup-button]")!

    // Typing partial MST does not prematurely flag an error
    setInputValue(taxInput, "01012")
    expect(taxInput.getAttribute("aria-invalid")).toBe("false")
    expect(container.querySelector("[data-mst-input-error]")).toBeNull()

    // Blurring an invalid MST displays accessible error
    act(() => {
      taxInput.focus()
      taxInput.blur()
    })
    expect(taxInput.getAttribute("aria-invalid")).toBe("true")
    expect(taxInput.getAttribute("aria-describedby")).toContain("org_tax_code_error")
    expect(container.querySelector("#org_tax_code_error")?.textContent).toContain("10 chữ số")

    // Editing clears the error immediately
    setInputValue(taxInput, "010124")
    expect(taxInput.getAttribute("aria-invalid")).toBe("false")
    expect(container.querySelector("[data-mst-input-error]")).toBeNull()

    // Clicking lookup with invalid MST shows error, focuses input, and never calls fetch
    act(() => {
      lookupBtn.click()
    })
    expect(taxInput.getAttribute("aria-invalid")).toBe("true")
    expect(document.activeElement).toBe(taxInput)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("looks up MST, renders business details & live match badge, and one-click fills legal_name and empty display_name", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonFetchResponse({
        ok: true,
        status: "found",
        taxId: "0101245486",
        snapshot: SAMPLE_SNAPSHOT,
        nameComparison: null,
        messageVi: "Đã tìm thấy thông tin doanh nghiệp từ dữ liệu mã số thuế VietQR.",
      })
    )

    renderProfileForm({ organizer: null, fetchImpl: fetchMock })
    selectKind("organization")

    const taxInput = container.querySelector<HTMLInputElement>("#org_tax_code")!
    const legalInput = container.querySelector<HTMLInputElement>("#legal_name")!
    const displayInput = container.querySelector<HTMLInputElement>("#display_name")!

    setInputValue(taxInput, "0101245486")
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-mst-lookup-button]")!.click()
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/me/org-verification/tax-lookup",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ taxId: "0101245486" }),
      })
    )

    expect(container.querySelector("[data-mst-official-name]")?.textContent).toBe(SAMPLE_SNAPSHOT.officialName)
    expect(container.querySelector("[data-mst-short-name]")?.textContent).toBe(SAMPLE_SNAPSHOT.shortName)
    expect(container.querySelector("[data-mst-international-name]")?.textContent).toBe(
      SAMPLE_SNAPSHOT.internationalName
    )
    expect(container.querySelector("[data-mst-address]")?.textContent).toBe(SAMPLE_SNAPSHOT.address)
    // No match badge yet because legal_name is empty
    expect(container.querySelector("[data-mst-match-badge]")).toBeNull()

    // One-click apply populates legal_name AND empty display_name (with shortName)
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-mst-apply-button]")!.click()
    })

    expect(legalInput.value).toBe(SAMPLE_SNAPSHOT.officialName)
    expect(displayInput.value).toBe(SAMPLE_SNAPSHOT.shortName)
    expect(container.querySelector("[data-mst-match-badge]")?.getAttribute("data-mst-match-badge")).toBe("exact")
    expect(container.querySelector("[data-mst-match-badge]")?.textContent).toContain("Khớp chính xác")
    expect(container.querySelector("[data-mst-applied-notice]")?.textContent).toContain("Đã điền tên pháp lý")

    // FormData keeps exact saveOrganizer field names and no extra MST field
    const form = container.querySelector("form")!
    const fd = new FormData(form)
    expect([...fd.keys()].sort()).toEqual(["display_name", "kind", "legal_name", "phone"])
    expect(fd.get("kind")).toBe("organization")
    expect(fd.get("legal_name")).toBe(SAMPLE_SNAPSHOT.officialName)
    expect(fd.get("display_name")).toBe(SAMPLE_SNAPSHOT.shortName)
  })

  it("shows live mismatch badge, hides badge when legal_name is cleared, and preserves non-empty display_name on apply", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonFetchResponse({
        ok: true,
        status: "found",
        taxId: "0101245486",
        snapshot: SAMPLE_SNAPSHOT,
        nameComparison: {
          matchLevel: "mismatch",
          detailVi: "Tên khai báo không khớp với tên doanh nghiệp chính thức gắn với mã số thuế này.",
        },
        messageVi: "Đã tìm thấy thông tin doanh nghiệp từ dữ liệu mã số thuế VietQR.",
      })
    )

    renderProfileForm({
      organizer: makeOrganizer({
        kind: "organization",
        legal_name: "Quỹ học bổng vùng cao",
        display_name: "Quỹ vùng cao",
      }),
      fetchImpl: fetchMock,
    })

    const taxInput = container.querySelector<HTMLInputElement>("#org_tax_code")!
    const legalInput = container.querySelector<HTMLInputElement>("#legal_name")!
    const displayInput = container.querySelector<HTMLInputElement>("#display_name")!

    setInputValue(taxInput, "0101245486")
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-mst-lookup-button]")!.click()
    })

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/me/org-verification/tax-lookup",
      expect.objectContaining({
        body: JSON.stringify({
          taxId: "0101245486",
          declaredLegalName: "Quỹ học bổng vùng cao",
        }),
      })
    )
    expect(container.querySelector("[data-mst-match-badge]")?.getAttribute("data-mst-match-badge")).toBe("mismatch")

    // Clearing legal_name removes the mismatch badge instead of resurrecting stale serverComparison
    setInputValue(legalInput, "")
    expect(container.querySelector("[data-mst-match-badge]")).toBeNull()
    expect(container.querySelector("[data-mst-comparison-detail]")).toBeNull()

    // Applying fills legal_name while preserving non-empty display_name
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-mst-apply-button]")!.click()
    })

    expect(legalInput.value).toBe(SAMPLE_SNAPSHOT.officialName)
    expect(displayInput.value).toBe("Quỹ vùng cao")
    expect(container.querySelector("[data-mst-match-badge]")?.getAttribute("data-mst-match-badge")).toBe("exact")
  })

  it("renders clear Vietnamese notices on timeout, 429, 401 (JSON & non-JSON), invalid_tax_id, malformed payload, and network error", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonFetchResponse({
          ok: true,
          status: "timeout",
          taxId: "0101245486",
          snapshot: null,
          nameComparison: null,
          messageVi:
            "Hệ thống tra cứu VietQR phản hồi quá thời gian chờ. Không chặn việc tạo hồ sơ — bạn vẫn có thể tự nhập đúng tên theo Giấy phép kinh doanh.",
        })
      )
      .mockResolvedValueOnce(
        jsonFetchResponse(
          {
            ok: false,
            status: "rate_limited",
            retryAfterSeconds: 60,
            messageVi: "Bạn đã dùng hết 15 lượt tra cứu mã số thuế trong 15 phút qua. Không chặn việc tạo hồ sơ.",
          },
          429
        )
      )
      .mockResolvedValueOnce(new Response("Unauthorized", { status: 401 }))
      .mockResolvedValueOnce(
        jsonFetchResponse(
          {
            ok: false,
            status: "invalid_tax_id",
            messageVi: "Mã số thuế không hợp lệ từ máy chủ.",
          },
          400
        )
      )
      .mockResolvedValueOnce(jsonFetchResponse({ unexpected: true }, 200))
      .mockRejectedValueOnce(new Error("network down"))

    renderProfileForm({ organizer: makeOrganizer(), fetchImpl: fetchMock })
    const taxInput = container.querySelector<HTMLInputElement>("#org_tax_code")!
    const lookupBtn = container.querySelector<HTMLButtonElement>("[data-mst-lookup-button]")!
    setInputValue(taxInput, "0101245486")

    // 1. Timeout
    await act(async () => lookupBtn.click())
    expect(container.querySelector("[data-mst-lookup-notice]")?.textContent).toContain("quá thời gian chờ")
    expect(container.querySelector("[data-mst-lookup-notice]")?.textContent).toContain("Không chặn việc tạo hồ sơ")

    // 2. 429 rate limited
    await act(async () => lookupBtn.click())
    expect(container.querySelector("[data-mst-lookup-notice]")?.textContent).toContain("15 lượt tra cứu")

    // 3. Non-JSON 401
    await act(async () => lookupBtn.click())
    expect(container.querySelector("[data-mst-lookup-notice]")?.textContent).toContain("Phiên đăng nhập đã hết hạn")

    // 4. Server invalid_tax_id -> inline input error + focus
    await act(async () => lookupBtn.click())
    expect(taxInput.getAttribute("aria-invalid")).toBe("true")
    expect(container.querySelector("#org_tax_code_error")?.textContent).toContain("Mã số thuế không hợp lệ từ máy chủ")
    expect(document.activeElement).toBe(taxInput)

    // 5. Malformed 200 payload
    await act(async () => lookupBtn.click())
    expect(container.querySelector("[data-mst-lookup-notice]")?.textContent).toContain("Không chặn việc tạo hồ sơ")

    // 6. Network rejection
    await act(async () => lookupBtn.click())
    expect(container.querySelector("[data-mst-lookup-notice]")?.textContent).toContain("Không chặn việc tạo hồ sơ")
  })

  it("handles IME Enter, blocks duplicate Enter while loading, and aborts in-flight lookup when MST is edited or kind switches", async () => {
    let resolveFirst!: (res: Response) => void
    const firstPromise = new Promise<Response>((resolve) => {
      resolveFirst = resolve
    })
    let resolveSecond!: (res: Response) => void
    const secondPromise = new Promise<Response>((resolve) => {
      resolveSecond = resolve
    })
    const fetchMock = vi.fn<typeof fetch>().mockReturnValueOnce(firstPromise).mockReturnValueOnce(secondPromise)

    renderProfileForm({ organizer: makeOrganizer(), fetchImpl: fetchMock })
    const taxInput = container.querySelector<HTMLInputElement>("#org_tax_code")!
    setInputValue(taxInput, "0101245486")

    // IME composing Enter (isComposing or Safari keyCode 229) should not trigger lookup
    act(() => {
      const composingEvent = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })
      Object.defineProperty(composingEvent, "isComposing", { value: true })
      taxInput.dispatchEvent(composingEvent)

      const safariImeEvent = new KeyboardEvent("keydown", {
        key: "Enter",
        keyCode: 229,
        bubbles: true,
        cancelable: true,
      })
      taxInput.dispatchEvent(safariImeEvent)
    })
    expect(fetchMock).not.toHaveBeenCalled()

    // Non-composing Enter triggers lookup without submitting form
    act(() => {
      const enterEvent = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })
      taxInput.dispatchEvent(enterEvent)
      expect(enterEvent.defaultPrevented).toBe(true)
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Repeated Enter while loading does NOT fire a duplicate request
    act(() => {
      const dupEnter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })
      taxInput.dispatchEvent(dupEnter)
      expect(dupEnter.defaultPrevented).toBe(true)
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Editing MST mid-flight aborts the first request and resets loading state while panel stays mounted
    const firstSignal = (fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.signal
    expect(firstSignal?.aborted).toBe(false)
    setInputValue(taxInput, "0301234567")
    expect(firstSignal?.aborted).toBe(true)
    expect(container.querySelector<HTMLButtonElement>("[data-mst-lookup-button]")?.disabled).toBe(false)

    // Late resolution of first request must not render stale result
    await act(async () => {
      resolveFirst(
        jsonFetchResponse({
          ok: true,
          status: "found",
          taxId: "0101245486",
          snapshot: SAMPLE_SNAPSHOT,
          nameComparison: null,
          messageVi: "Found",
        })
      )
      await Promise.resolve()
    })
    expect(container.querySelector("[data-mst-lookup-result]")).toBeNull()

    // Start second lookup, then switch to individual -> aborts second request
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-mst-lookup-button]")!.click()
    })
    const secondSignal = (fetchMock.mock.calls[1]?.[1] as RequestInit | undefined)?.signal
    expect(secondSignal?.aborted).toBe(false)
    selectKind("individual")
    expect(secondSignal?.aborted).toBe(true)

    await act(async () => {
      resolveSecond(
        jsonFetchResponse({
          ok: true,
          status: "found",
          taxId: "0301234567",
          snapshot: { ...SAMPLE_SNAPSHOT, taxCode: "0301234567" },
          nameComparison: null,
          messageVi: "Found",
        })
      )
      await Promise.resolve()
    })
    selectKind("organization")
    expect(container.querySelector("[data-mst-lookup-result]")).toBeNull()
  })

  it("clamps overly long officialName to 120 chars and falls back to officialName when shortName is null or 1 char", async () => {
    const longOfficialName = `CÔNG TY CỔ PHẦN ${"PHÁT TRIỂN CỘNG ĐỒNG BỀN VỮNG ".repeat(5)}VIỆT NAM`.trim()
    expect(longOfficialName.length).toBeGreaterThan(120)

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonFetchResponse({
        ok: true,
        status: "found",
        taxId: "0101245486",
        snapshot: {
          ...SAMPLE_SNAPSHOT,
          officialName: longOfficialName,
          shortName: "-",
          internationalName: null,
          address: null,
        },
        nameComparison: null,
        messageVi: "Found",
      })
    )

    renderProfileForm({ organizer: null, fetchImpl: fetchMock })
    selectKind("organization")

    const taxInput = container.querySelector<HTMLInputElement>("#org_tax_code")!
    const legalInput = container.querySelector<HTMLInputElement>("#legal_name")!
    const displayInput = container.querySelector<HTMLInputElement>("#display_name")!

    setInputValue(taxInput, "0101245486")
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-mst-lookup-button]")!.click()
    })

    act(() => {
      container.querySelector<HTMLButtonElement>("[data-mst-apply-button]")!.click()
    })

    expect(legalInput.value.length).toBeLessThanOrEqual(120)
    expect(legalInput.value.length).toBeGreaterThanOrEqual(2)
    expect(displayInput.value.length).toBeLessThanOrEqual(80)
    expect(displayInput.value.length).toBeGreaterThanOrEqual(2)
    expect(displayInput.value).not.toBe("-")
    expect(container.querySelector("[data-mst-applied-notice]")?.textContent).toContain("120 ký tự")
    expect(container.querySelector("[data-mst-applied-notice]")?.textContent).not.toContain("giữ nguyên tên hiển thị")
    expect(container.querySelector("[data-mst-international-name]")).toBeNull()
    expect(container.querySelector("[data-mst-address]")).toBeNull()
  })

  it("SSR markup uses only Give semantic tokens and preserves progressive enhancement defaults", () => {
    const html = renderToString(
      createElement(OrganizerProfileForm, {
        organizer: makeOrganizer(),
        action: async () => null,
      })
    )
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
    expect(html).toContain('name="legal_name"')
    expect(html).toContain('name="display_name"')
    expect(html).toContain('name="phone"')
    expect(html).toContain("noscript:hidden")
    expect(html).not.toMatch(/gộp/i)
  })

  it("does not import zod or the Zod-bearing org-verification module (DOS/Give#1177)", () => {
    const src = readFileSync(resolve(__dirname, "OrganizerProfileForm.tsx"), "utf8")
    expect(src).not.toMatch(/from\s+["']zod["']/)
    expect(src).not.toMatch(/from\s+["']@\/lib\/org-verification["']/)
    expect(src).toContain('from "@/lib/org-verification-pure"')
  })
})
