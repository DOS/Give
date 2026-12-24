// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { CsrProposalClient } from "./CsrProposalClient"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  window.localStorage.clear()
  window.sessionStorage.clear()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  window.history.replaceState(null, "", "/")
  window.localStorage.clear()
  window.sessionStorage.clear()
  vi.restoreAllMocks()
  restorePolyfills()
})

function renderTool() {
  act(() => {
    root.render(createElement(CsrProposalClient))
  })
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? "")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function setInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const valueSetter = Object.getOwnPropertyDescriptor(proto, "value")?.set
  valueSetter?.call(input, value)
  input.dispatchEvent(new Event("input", { bubbles: true }))
}

describe("CsrProposalClient interactive & privacy flow (/de-xuat-csr, DOS/Give#552)", () => {
  it("renders default 1:1 Giáo dục preset, switches all 3 CSR presets, and recalculates exact BigInt VND math live", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem")

    renderTool()

    // Initial default: Giáo dục & Học bổng vùng cao (100M + 100M = 200M at 1:1)
    expect(container.querySelectorAll("[data-sector-preset]")).toHaveLength(3)
    expect(normalizeText(container.querySelector("[data-preview-community]")?.textContent)).toBe("100.000.000 ₫")
    expect(normalizeText(container.querySelector("[data-preview-matched]")?.textContent)).toBe("100.000.000 ₫")
    expect(normalizeText(container.querySelector("[data-preview-total]")?.textContent)).toBe("200.000.000 ₫")
    expect(normalizeText(container.querySelector("[data-preview-multiplier]")?.textContent)).toContain("2,0×")
    expect(container.querySelector("[data-preview-zero-custody]")?.textContent).toContain("KHÔNG giữ tiền")
    expect(container.querySelector("[data-non-binding-disclaimer]")?.textContent).toContain(
      "KHÔNG phải hợp đồng cam kết pháp lý ràng buộc"
    )
    expect(container.querySelector("#csr-duration-hint")?.textContent).toContain("Khoản 2 Điều 8")
    expect(container.querySelector("#csr-duration-hint")?.textContent).toContain("thiên tai, dịch bệnh, sự cố")
    expect(container.querySelector("[data-a4-proposal-preview]")?.textContent).not.toContain("≤ 90 ngày NĐ 93")
    expect(container.textContent ?? "").not.toContain("Điều 7")
    expect(container.textContent ?? "").not.toMatch(/zero-custody/i)

    // Switch to Nước sạch & Môi trường (150M + 150M = 300M)
    const envBtn = container.querySelector<HTMLButtonElement>('[data-sector-preset="nuoc-sach-moi-truong"]')!
    act(() => {
      envBtn.click()
    })
    expect(envBtn.getAttribute("aria-pressed")).toBe("true")
    expect(normalizeText(container.querySelector("[data-preview-community]")?.textContent)).toBe("150.000.000 ₫")
    expect(normalizeText(container.querySelector("[data-preview-total]")?.textContent)).toBe("300.000.000 ₫")
    expect(normalizeText(container.querySelector("[data-csr-live-region]")?.textContent)).toContain("Nước sạch")

    // Switch to Y tế & Cứu trợ (200M + 200M = 400M)
    const healthBtn = container.querySelector<HTMLButtonElement>('[data-sector-preset="y-te-cuu-tro"]')!
    act(() => {
      healthBtn.click()
    })
    expect(normalizeText(container.querySelector("[data-preview-community]")?.textContent)).toBe("200.000.000 ₫")
    expect(normalizeText(container.querySelector("[data-preview-total]")?.textContent)).toBe("400.000.000 ₫")

    // Switch ratio to 2:1 -> uncapped 400M clamped by 200M sponsor cap
    const ratio21 = container.querySelector<HTMLInputElement>("#csr-ratio-2-1")!
    act(() => {
      ratio21.click()
    })
    expect(normalizeText(container.querySelector("[data-preview-matched]")?.textContent)).toBe("200.000.000 ₫")
    expect(normalizeText(container.querySelector("[data-preview-cap-status]")?.textContent)).toContain("đã chạm trần")

    // Multi-billion custom VND input: 3.000.000.000 community, 2.500.000.000 cap at 1:1 -> 5.500.000.000 total
    const ratio11 = container.querySelector<HTMLInputElement>("#csr-ratio-1-1")!
    const targetInput = container.querySelector<HTMLInputElement>("#csr-community-target")!
    const capInput = container.querySelector<HTMLInputElement>("#csr-match-cap")!
    act(() => {
      ratio11.click()
      setInputValue(targetInput, "3000000000")
      setInputValue(capInput, "2500000000")
    })
    expect(normalizeText(container.querySelector("[data-preview-community]")?.textContent)).toBe("3.000.000.000 ₫")
    expect(normalizeText(container.querySelector("[data-preview-matched]")?.textContent)).toBe("2.500.000.000 ₫")
    expect(normalizeText(container.querySelector("[data-preview-total]")?.textContent)).toBe("5.500.000.000 ₫")

    // Strictly browser-local & zero storage writes
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(storageSetSpy).not.toHaveBeenCalled()
  })

  it("keeps sponsor and organizer contact PII strictly in-memory (zero localStorage/sessionStorage/fetch) and sanitizes exports", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem")

    renderTool()

    const sponsorInput = container.querySelector<HTMLInputElement>("#csr-sponsor-company")!
    const organizerInput = container.querySelector<HTMLInputElement>("#csr-organizer-name")!
    const contactNameInput = container.querySelector<HTMLInputElement>("#csr-contact-name")!
    const contactEmailInput = container.querySelector<HTMLInputElement>("#csr-contact-email")!
    const contactPhoneInput = container.querySelector<HTMLInputElement>("#csr-contact-phone")!

    // Labels are explicitly bound via htmlFor
    for (const id of [
      "csr-community-target",
      "csr-match-cap",
      "csr-duration-days",
      "csr-campaign-title",
      "csr-organizer-name",
      "csr-target-locality",
      "csr-impact-summary",
      "csr-sponsor-company",
      "csr-contact-name",
      "csr-contact-email",
      "csr-contact-phone",
    ]) {
      expect(container.querySelector(`label[for="${id}"]`)).not.toBeNull()
    }

    act(() => {
      setInputValue(sponsorInput, "<script>Công ty Xanh Việt</script>")
      setInputValue(organizerInput, "Quỹ Ước Mơ Xanh")
      setInputValue(contactNameInput, "Trần Thảo Vy")
      setInputValue(contactEmailInput, "vy@uocmoxanh.org")
      setInputValue(contactPhoneInput, "0909888777")
    })

    // Preview reflects sanitized values
    expect(normalizeText(container.querySelector("[data-preview-sponsor]")?.textContent)).toContain("Công ty Xanh Việt")
    expect(normalizeText(container.querySelector("[data-preview-sponsor]")?.textContent)).not.toContain("<script>")
    expect(normalizeText(container.querySelector("[data-preview-contact]")?.textContent)).toContain("Trần Thảo Vy")
    expect(normalizeText(container.querySelector("[data-preview-contact]")?.textContent)).toContain("vy@uocmoxanh.org")
    expect(normalizeText(container.querySelector("[data-preview-contact]")?.textContent)).toContain("0909888777")

    // Both plain-text previews contain sanitized contact & zero angle brackets
    const pitchText = container.querySelector("[data-pitch-preview]")?.textContent ?? ""
    const dossierText = container.querySelector("[data-dossier-preview]")?.textContent ?? ""
    expect(pitchText).toContain("Quỹ Ước Mơ Xanh")
    expect(pitchText).toContain("vy@uocmoxanh.org")
    expect(pitchText).not.toMatch(/[<>]/)
    expect(dossierText).toContain("Trần Thảo Vy")
    expect(dossierText).toContain("0909888777")
    expect(dossierText).not.toMatch(/[<>]/)

    // Privacy notice is visibly rendered and ZERO PII written to storage or network
    expect(container.querySelector("[data-privacy-notice]")?.textContent).toContain("localStorage")
    expect(storageSetSpy).not.toHaveBeenCalled()
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
    expect(fetchSpy).not.toHaveBeenCalled()

    // Reset wipes in-memory PII cleanly
    const resetBtn = container.querySelector<HTMLButtonElement>("[data-reset-proposal]")!
    act(() => {
      resetBtn.click()
    })
    expect(sponsorInput.value).toBe("")
    expect(contactNameInput.value).toBe("")
    expect(contactEmailInput.value).toBe("")
    expect(contactPhoneInput.value).toBe("")
    expect(storageSetSpy).not.toHaveBeenCalled()
  })

  it("switches plain-text export tabs and triggers window.print() cleanly", () => {
    const printSpy = vi.fn()
    const originalPrint = window.print
    Object.defineProperty(window, "print", { value: printSpy, configurable: true, writable: true })

    try {
      renderTool()

      const dossierTab = container.querySelector<HTMLButtonElement>('[data-export-tab="dossier"]')!
      act(() => {
        dossierTab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
        dossierTab.click()
      })
      expect(dossierTab.getAttribute("aria-selected")).toBe("true")
      expect(container.querySelector("[data-dossier-preview]")?.textContent).toContain(
        "ĐỀ XUẤT HỢP TÁC TÀI TRỢ ĐỐI ỨNG CSR (1:1)"
      )

      const printBtn = container.querySelector<HTMLButtonElement>("[data-print-proposal]")!
      act(() => {
        printBtn.click()
      })
      expect(printSpy).toHaveBeenCalledTimes(1)
    } finally {
      Object.defineProperty(window, "print", { value: originalPrint, configurable: true, writable: true })
    }
  })

  it("shows no CIT amount or tax rate in the A4 preview or text exports at default and changed budgets (DOS/Give#1208)", () => {
    renderTool()

    const dossierTab = container.querySelector<HTMLButtonElement>('[data-export-tab="dossier"]')!
    act(() => {
      dossierTab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
      dossierTab.click()
    })

    const expectNeutral = () => {
      const note = container.querySelector("[data-cit-eligibility-note]")?.textContent ?? ""
      expect(note).toContain("đơn vị tư vấn thuế")
      expect(note).not.toMatch(/₫|\d\s*%/)
      expect(container.querySelector("[data-dossier-preview]")?.textContent).not.toMatch(/thuế/i)
      // Outside the neutral note, no other part of the tool may mention tax
      const rest = container.cloneNode(true) as HTMLElement
      rest.querySelector("[data-cit-eligibility-note]")?.remove()
      expect(rest.textContent).not.toMatch(/thuế|TNDN/i)
    }

    const initialMatched = container.querySelector("[data-preview-matched]")?.textContent
    expectNeutral()
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-sector-preset="y-te-cuu-tro"]')!.click()
    })
    expect(container.querySelector("[data-preview-matched]")?.textContent).not.toBe(initialMatched)
    expectNeutral()
  })

  it("ingests non-PII URL scenario params while ignoring PII params and emits zero-PII /doanh-nghiep#dang-ky CTA", () => {
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem")
    window.history.replaceState(
      null,
      "",
      "/de-xuat-csr?sector=y-te-cuu-tro&cap=250000000&goal=150000000&ratio=2%3A1&title=G%C3%B3i+an+sinh+2026&days=45&companyName=SecretCorp&contactName=Leaked&contactEmail=leak@corp.vn&contactPhone=0909888777"
    )

    renderTool()

    // Non-PII scenario fields applied to live calculator & preview
    expect(
      container.querySelector<HTMLButtonElement>('[data-sector-preset="y-te-cuu-tro"]')?.getAttribute("aria-pressed")
    ).toBe("true")
    expect(normalizeText(container.querySelector("[data-preview-title]")?.textContent)).toBe("Gói an sinh 2026")
    expect(normalizeText(container.querySelector("[data-preview-community]")?.textContent)).toBe("150.000.000 ₫")
    expect(normalizeText(container.querySelector("[data-preview-matched]")?.textContent)).toBe("250.000.000 ₫")
    expect(normalizeText(container.querySelector("[data-preview-total]")?.textContent)).toBe("400.000.000 ₫")

    // PII query params were strictly ignored
    const sponsorInput = container.querySelector<HTMLInputElement>("#csr-sponsor-company")!
    const organizerInput = container.querySelector<HTMLInputElement>("#csr-organizer-name")!
    const contactNameInput = container.querySelector<HTMLInputElement>("#csr-contact-name")!
    const contactEmailInput = container.querySelector<HTMLInputElement>("#csr-contact-email")!
    const contactPhoneInput = container.querySelector<HTMLInputElement>("#csr-contact-phone")!
    expect(sponsorInput.value).toBe("")
    expect(organizerInput.value).toBe("")
    expect(contactNameInput.value).toBe("")
    expect(contactEmailInput.value).toBe("")
    expect(contactPhoneInput.value).toBe("")

    // Even after typing in-memory PII fields, the outbound /doanh-nghiep CTA never includes PII
    act(() => {
      setInputValue(sponsorInput, "Công ty Xanh Việt")
      setInputValue(organizerInput, "Quỹ Ước Mơ")
      setInputValue(contactNameInput, "Nguyễn Minh Anh")
      setInputValue(contactEmailInput, "anh@xanhviet.vn")
      setInputValue(contactPhoneInput, "0912345678")
    })

    const pilotCta = container.querySelector<HTMLAnchorElement>("[data-csr-pilot-cta]")!
    expect(pilotCta.textContent?.trim()).toBe("Gửi kịch bản này để đăng ký thí điểm CSR →")
    const href = pilotCta.getAttribute("href") ?? ""
    expect(href).toBe(
      "/doanh-nghiep?sector=y-te-cuu-tro&cap=250000000&goal=150000000&ratio=2%3A1&title=G%C3%B3i+an+sinh+2026&days=45#dang-ky"
    )
    for (const pii of ["Xanh", "Ước", "Minh", "anh%40", "anh@", "0912345678"]) {
      expect(href).not.toContain(pii)
    }
    expect(storageSetSpy).not.toHaveBeenCalled()
  })
})
