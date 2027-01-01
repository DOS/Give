// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts, getToastsSnapshot } from "@/components/ui/Toast"
import * as canvasCards from "@/lib/canvas-cards"
import * as clientDownload from "@/lib/client-download"
import { parseCsrFunnelSearchParams } from "@/lib/csr-funnel"
import { containsGvCode } from "@/lib/give-share-origin"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { CsrProposalClient, type CsrProposalClientProps } from "./CsrProposalClient"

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
  clearToasts()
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
  clearToasts()
  vi.restoreAllMocks()
  restorePolyfills()
})

function renderTool(props: CsrProposalClientProps = {}) {
  act(() => {
    root.render(createElement(CsrProposalClient, props))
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
  it("gives the projected total its own full-width row so amounts never break mid-number (DOS/Give#1294)", () => {
    renderTool()

    const total = container.querySelector("[data-preview-total]")!
    const tile = total.parentElement!
    expect(tile.classList.contains("sm:col-span-2")).toBe(true)
    expect(tile.parentElement!.classList.contains("sm:grid-cols-2")).toBe(true)
    expect(tile.parentElement!.classList.contains("sm:grid-cols-3")).toBe(false)
    expect(total.classList.contains("text-h2")).toBe(true)
    expect(total.classList.contains("sm:text-figure")).toBe(true)
  })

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

  it("copies a strictly zero-PII shareable scenario URL with origin and never leaks company or contact PII (DOS/Give#1216)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem")
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    renderTool({ origin: "https://give.vn" })

    // Strictly 1 .btn-primary in the tool (In / Lưu PDF A4)
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(container.querySelector(".btn-primary")?.textContent).toContain("In / Lưu PDF A4")

    // Switch scenario params and enter all PII fields
    const healthBtn = container.querySelector<HTMLButtonElement>('[data-sector-preset="y-te-cuu-tro"]')!
    const titleInput = container.querySelector<HTMLInputElement>("#csr-campaign-title")!
    const sponsorInput = container.querySelector<HTMLInputElement>("#csr-sponsor-company")!
    const organizerInput = container.querySelector<HTMLInputElement>("#csr-organizer-name")!
    const contactNameInput = container.querySelector<HTMLInputElement>("#csr-contact-name")!
    const contactEmailInput = container.querySelector<HTMLInputElement>("#csr-contact-email")!
    const contactPhoneInput = container.querySelector<HTMLInputElement>("#csr-contact-phone")!

    act(() => {
      healthBtn.click()
      setInputValue(titleInput, "Hỗ trợ phòng khám vùng cao")
      setInputValue(sponsorInput, "Công ty Cổ phần Xanh Việt")
      setInputValue(organizerInput, "Quỹ Ước Mơ Xanh")
      setInputValue(contactNameInput, "Nguyễn Minh Anh")
      setInputValue(contactEmailInput, "anh@xanhviet.vn")
      setInputValue(contactPhoneInput, "0912345678")
    })

    const shareWrap = container.querySelector("[data-csr-share-scenario]")!
    expect(shareWrap.querySelector('[data-slot="infotip"]')).not.toBeNull()
    const shareBtn = shareWrap.querySelector<HTMLButtonElement>("button")!
    expect(shareBtn.textContent).toContain("Sao chép link kịch bản")
    expect(shareBtn.className).toContain("btn-secondary")
    expect(shareBtn.className).toContain("min-h-11")

    await act(async () => {
      shareBtn.click()
      await Promise.resolve()
    })

    expect(writeText).toHaveBeenCalledTimes(1)
    const copiedUrl = writeText.mock.calls[0]?.[0] as string
    expect(copiedUrl).toMatch(/^https:\/\/give\.vn\/de-xuat-csr\?/)
    const parsed = new URL(copiedUrl)
    expect(parsed.origin).toBe("https://give.vn")
    expect(parsed.pathname).toBe("/de-xuat-csr")
    expect(parsed.searchParams.get("sector")).toBe("y-te-cuu-tro")
    expect(parsed.searchParams.get("cap")).toBe("200000000")
    expect(parsed.searchParams.get("goal")).toBe("200000000")
    expect(parsed.searchParams.get("ratio")).toBe("1:1")
    expect(parsed.searchParams.get("title")).toBe("Hỗ trợ phòng khám vùng cao")
    expect(parsed.searchParams.get("days")).toBe("30")
    for (const pii of ["Xanh", "Ước", "Minh", "anh@xanhviet.vn", "anh%40", "0912345678"]) {
      expect(copiedUrl).not.toContain(pii)
    }

    // Defense-in-depth: if user types an email/phone into campaign title, title param is dropped from URL
    act(() => {
      setInputValue(titleInput, "Liên hệ anh@xanhviet.vn hoặc 0912345678")
    })
    await act(async () => {
      shareBtn.click()
      await Promise.resolve()
    })
    const sanitizedUrl = new URL(writeText.mock.calls[1]?.[0] as string)
    expect(sanitizedUrl.searchParams.has("title")).toBe(false)

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(storageSetSpy).not.toHaveBeenCalled()
  })

  it("downloads UTF-8 BOM .txt and .md files locally via triggerBlobDownload with polite aria-live feedback and zero network/storage writes (DOS/Give#1216)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem")
    const downloads: { blob: Blob; filename: string }[] = []
    vi.spyOn(clientDownload, "triggerBlobDownload").mockImplementation((blob, filename) => {
      downloads.push({ blob, filename })
    })

    renderTool({ origin: "https://give.vn" })

    const liveRegion = container.querySelector("[data-csr-live-region]")!
    expect(liveRegion.getAttribute("aria-live")).toBe("polite")

    // 1. Download .txt on the Zalo / Email pitch tab
    const downloadTxtBtn = container.querySelector<HTMLButtonElement>("[data-download-pitch-txt]")!
    expect(downloadTxtBtn.textContent).toContain("Tải file .txt")
    expect(downloadTxtBtn.className).toContain("btn-secondary")
    expect(downloadTxtBtn.className).toContain("min-h-11")

    act(() => {
      downloadTxtBtn.click()
    })

    expect(downloads).toHaveLength(1)
    expect(downloads[0].filename).toBe("give-loi-ngo-csr.txt")
    expect(downloads[0].blob.type).toContain("text/plain")
    const txtContent = await downloads[0].blob.text()
    expect(txtContent.startsWith("\uFEFF")).toBe(true)
    expect(txtContent).toContain("Không giữ tiền")
    expect(liveRegion.textContent).toContain("give-loi-ngo-csr.txt")

    // Repeat click toggles trailing NBSP so VoiceOver re-announces identical feedback
    const firstAnnouncement = liveRegion.textContent
    act(() => {
      downloadTxtBtn.click()
    })
    expect(downloads).toHaveLength(2)
    expect(liveRegion.textContent).not.toBe(firstAnnouncement)
    expect(liveRegion.textContent?.trim()).toBe(firstAnnouncement?.trim())

    // 2. Switch to A4 Markdown tab and download .md
    const dossierTab = container.querySelector<HTMLButtonElement>('[data-export-tab="dossier"]')!
    act(() => {
      dossierTab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
      dossierTab.click()
    })

    const downloadMdBtn = container.querySelector<HTMLButtonElement>("[data-download-dossier-md]")!
    expect(downloadMdBtn.textContent).toContain("Tải file .md")
    expect(downloadMdBtn.className).toContain("btn-secondary")
    expect(downloadMdBtn.className).toContain("min-h-11")

    act(() => {
      downloadMdBtn.click()
    })

    expect(downloads).toHaveLength(3)
    expect(downloads[2].filename).toBe("give-de-xuat-csr-a4.md")
    expect(downloads[2].blob.type).toContain("text/markdown")
    const mdContent = await downloads[2].blob.text()
    expect(mdContent.startsWith("\uFEFF")).toBe(true)
    expect(mdContent).toContain("ĐỀ XUẤT HỢP TÁC TÀI TRỢ ĐỐI ỨNG CSR (1:1)")
    expect(liveRegion.textContent).toContain("give-de-xuat-csr-a4.md")

    // Strictly browser-local & zero storage writes
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(storageSetSpy).not.toHaveBeenCalled()
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)

    // Graceful fallback when URL.createObjectURL is unavailable
    const originalCreateObjectUrl = URL.createObjectURL
    Object.defineProperty(URL, "createObjectURL", { value: undefined, configurable: true, writable: true })
    try {
      act(() => {
        downloadMdBtn.click()
      })
      expect(downloads).toHaveLength(3)
      expect(liveRegion.textContent).toContain("không hỗ trợ tải tệp trực tiếp")
    } finally {
      Object.defineProperty(URL, "createObjectURL", {
        value: originalCreateObjectUrl,
        configurable: true,
        writable: true,
      })
    }
  })

  it("keeps always-mounted print:hidden Decree 13 PII guard clean on presets, numeric VND fields, and dedicated corporate contact fields, and warns non-blockingly on free-text proposal inputs without echoing raw PII (Give v97D, DOS/Give#1326)", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem")

    renderTool({ origin: "https://give.vn" })

    const statusRegion = container.querySelector<HTMLElement>("[data-csr-pii-status]")!
    expect(statusRegion).not.toBeNull()
    expect(statusRegion.getAttribute("role")).toBe("status")
    expect(statusRegion.getAttribute("aria-live")).toBe("polite")
    expect(statusRegion.closest(".print\\:hidden")).not.toBeNull()
    expect(container.querySelector("#csr-pii-warning")).toBeNull()

    // All 3 CSR sector presets stay clean
    for (const sectorId of ["giao-duc", "nuoc-sach-moi-truong", "y-te-cuu-tro"] as const) {
      const btn = container.querySelector<HTMLButtonElement>(`[data-sector-preset="${sectorId}"]`)!
      act(() => {
        btn.click()
      })
      expect(container.querySelector("#csr-pii-warning")).toBeNull()
    }

    // Numeric VND inputs (even 10-12 digits) and dedicated corporate contact email/phone fields MUST NOT trigger false positives
    const targetInput = container.querySelector<HTMLInputElement>("#csr-community-target")!
    const capInput = container.querySelector<HTMLInputElement>("#csr-match-cap")!
    const contactEmailInput = container.querySelector<HTMLInputElement>("#csr-contact-email")!
    const contactPhoneInput = container.querySelector<HTMLInputElement>("#csr-contact-phone")!
    act(() => {
      setInputValue(targetInput, "190345678901")
      setInputValue(capInput, "9876543210")
      setInputValue(contactEmailInput, "csr@tochuc.vn")
      setInputValue(contactPhoneInput, "0901234567")
    })
    expect(container.querySelector("#csr-pii-warning")).toBeNull()

    // Guarded free-text proposal fields trigger non-blocking Decree 13 warnings without echoing raw PII or setting aria-invalid
    const cases: Array<{
      selector: string
      sample: string
      rawToken: string
      expectedLabel: string
      cleanValue: string
    }> = [
      {
        selector: "#csr-campaign-title",
        sample: "Học bổng vùng cao - liên hệ 0912345678",
        rawToken: "0912345678",
        expectedLabel: "Số điện thoại",
        cleanValue: "Học bổng vùng cao 2026",
      },
      {
        selector: "#csr-organizer-name",
        sample: "Quỹ Ánh Dương anhduong@example.vn",
        rawToken: "anhduong@example.vn",
        expectedLabel: "Địa chỉ email",
        cleanValue: "Quỹ Ánh Dương",
      },
      {
        selector: "#csr-target-locality",
        sample: "Thôn Bản Mây - trưởng thôn CCCD 001203045678",
        rawToken: "001203045678",
        expectedLabel: "Số CCCD / CMND",
        cleanValue: "Các điểm trường xã vùng cao Lào Cai",
      },
      {
        selector: "#csr-impact-summary",
        sample: "Chuyển trực tiếp vào STK 19034567890123 để trao học bổng",
        rawToken: "19034567890123",
        expectedLabel: "Số tài khoản ngân hàng",
        cleanValue: "Trao 200 suất học bổng cho học sinh vùng cao",
      },
      {
        selector: "#csr-sponsor-company",
        sample: "Công ty Xanh Việt - gọi 0987654321",
        rawToken: "0987654321",
        expectedLabel: "Số điện thoại",
        cleanValue: "Công ty Cổ phần Xanh Việt",
      },
      {
        selector: "#csr-contact-name",
        sample: "Nguyễn Minh Anh (CCCD 079203001234)",
        rawToken: "079203001234",
        expectedLabel: "Số CCCD / CMND",
        cleanValue: "Nguyễn Minh Anh",
      },
    ]

    for (const testCase of cases) {
      const control = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(testCase.selector)!
      expect(control).not.toBeNull()

      act(() => {
        setInputValue(control, testCase.sample)
      })

      const warning = container.querySelector<HTMLElement>("#csr-pii-warning")!
      expect(warning).not.toBeNull()
      expect(warning.getAttribute("data-public-pii-warning")).toBe("true")
      expect(warning.textContent).toContain(testCase.expectedLabel)
      expect(warning.textContent).toContain("Nghị định 13/2023/NĐ-CP")
      expect(warning.textContent).not.toContain(testCase.rawToken)
      expect(control.hasAttribute("aria-invalid")).toBe(false)

      // Copy, download, and print actions remain strictly non-blocking
      expect(container.querySelector<HTMLButtonElement>("[data-print-proposal]")?.disabled).toBe(false)
      expect(container.querySelector<HTMLButtonElement>("[data-download-pitch-txt]")?.disabled).toBe(false)
      expect(container.querySelector<HTMLButtonElement>("[data-download-dossier-md]")?.disabled).toBe(false)

      act(() => {
        setInputValue(control, testCase.cleanValue)
      })
      expect(container.querySelector("#csr-pii-warning")).toBeNull()
    }

    // One-tap reset clears active PII warning cleanly
    const titleInput = container.querySelector<HTMLInputElement>("#csr-campaign-title")!
    act(() => {
      setInputValue(titleInput, "Chiến dịch liên hệ 0912345678")
    })
    expect(container.querySelector("#csr-pii-warning")).not.toBeNull()
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-reset-proposal]")!.click()
    })
    expect(container.querySelector("#csr-pii-warning")).toBeNull()

    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(storageSetSpy).not.toHaveBeenCalled()
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })

  it("wraps ratio option and A4 preview header badges inside min-w-0 flex containers (DOS/Give#1348)", () => {
    renderTool()

    const ratioBadges = Array.from(container.querySelectorAll("[data-ratio-option] span.rounded.font-semibold"))
    const previewBadges = Array.from(
      container.querySelectorAll("[data-a4-proposal-preview] header span.rounded.font-semibold")
    )
    expect(ratioBadges.length).toBeGreaterThanOrEqual(3)
    expect(previewBadges).toHaveLength(2)

    for (const badge of [...ratioBadges, ...previewBadges]) {
      const classes = badge.className.split(/\s+/)
      expect(classes).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(classes).not.toContain("whitespace-nowrap")
      expect(badge.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
    }
  })

  it("copies a 1-click Decree 13 zero-PII & tax-neutral 'Chép tin nhắn gửi Sếp / Ban CSR' executive pitch hidden from A4 print (Give v105E, DOS/Give#1439)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem")
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    renderTool({ origin: "https://give.vn" })

    // Single .btn-primary preserved (`In / Lưu PDF A4`)
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(container.querySelector(".btn-primary")?.textContent).toContain("In / Lưu PDF A4")

    const execWrap = container.querySelector<HTMLElement>("[data-csr-executive-pitch]")!
    expect(execWrap).not.toBeNull()
    expect(execWrap.className).toContain("print:hidden")
    expect(execWrap.closest(".print\\:hidden")).not.toBeNull()
    expect(execWrap.querySelector('[data-slot="infotip"]')).not.toBeNull()

    const execBtn = execWrap.querySelector<HTMLButtonElement>("button")!
    expect(execBtn.textContent).toContain("Chép tin nhắn gửi Sếp / Ban CSR")
    expect(execBtn.className).toContain("btn-secondary")
    expect(execBtn.className).toContain("min-h-11")
    expect(execBtn.className).toContain("print:hidden")

    // Customize scenario & inject accidental PII into company, title, and contact fields
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-sector-preset="nuoc-sach-moi-truong"]')!.click()
      container.querySelector<HTMLInputElement>("#csr-ratio-2-1")!.click()
      setInputValue(
        container.querySelector<HTMLInputElement>("#csr-campaign-title")!,
        "Nước sạch học đường 2026 - gọi 0912345678"
      )
      setInputValue(
        container.querySelector<HTMLInputElement>("#csr-sponsor-company")!,
        "Công ty Cổ phần Xanh Việt - ceo@xanhviet.vn"
      )
      setInputValue(container.querySelector<HTMLInputElement>("#csr-contact-name")!, "Nguyễn Minh Anh")
      setInputValue(container.querySelector<HTMLInputElement>("#csr-contact-email")!, "anh@xanhviet.vn")
      setInputValue(container.querySelector<HTMLInputElement>("#csr-contact-phone")!, "0909888777")
    })

    await act(async () => {
      execBtn.click()
      await Promise.resolve()
    })

    expect(writeText).toHaveBeenCalledTimes(1)
    const copied = writeText.mock.calls[0]?.[0] as string
    const lines = copied.split("\n")
    expect(lines.length).toBeGreaterThanOrEqual(5)
    expect(lines.length).toBeLessThanOrEqual(6)

    expect(copied).toContain("2:1")
    expect(copied).toContain("150.000.000 ₫")
    expect(copied).toContain("300.000.000 ₫")
    expect(copied).toContain("0% phí nền tảng")
    expect(copied).toContain("https://give.vn/doanh-nghiep")
    expect(copied).toContain("Công ty Cổ phần Xanh Việt")
    expect(copied).not.toMatch(/20\s*%|TT\s*96\/2015|Thông tư 96|thuế|TNDN|\bCIT\b|khấu trừ/i)
    expect(detectTextPiiKinds(copied)).toEqual([])

    for (const pii of ["0912345678", "ceo@xanhviet.vn", "Nguyễn Minh Anh", "anh@xanhviet.vn", "0909888777"]) {
      expect(copied).not.toContain(pii)
    }

    const urlMatch = copied.match(/https:\/\/[^\s)]+\/de-xuat-csr\?[^\s)]+/)
    expect(urlMatch).not.toBeNull()
    const parsedUrl = new URL(urlMatch![0])
    expect(parsedUrl.origin).toBe("https://give.vn")
    expect(parseCsrFunnelSearchParams(parsedUrl.search)).toEqual({
      sector: "nuoc-sach-moi-truong",
      cap: BigInt(150_000_000),
      goal: BigInt(150_000_000),
      ratio: "2:1",
      title: "Nước sạch học đường 2026",
      days: 45,
    })

    // Preview tab in print:hidden export tabs shows the exact same 6-line executive pitch
    const execTab = container.querySelector<HTMLButtonElement>('[data-export-tab="executive"]')!
    act(() => {
      execTab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
      execTab.click()
    })
    expect(execTab.getAttribute("aria-selected")).toBe("true")
    expect(container.querySelector("[data-executive-pitch-preview]")?.textContent).toBe(copied)
    expect(container.querySelector("[data-executive-pitch-preview]")?.closest(".print\\:hidden")).not.toBeNull()

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(storageSetSpy).not.toHaveBeenCalled()
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })

  it("renders a print:hidden 'Bài đăng LinkedIn / Fanpage' tab and copies a Decree 13 zero-PII & tax-neutral CSR public announcement post (Give v107D, DOS/Give#1460)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem")
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    renderTool({ origin: "https://give.vn" })

    // Single .btn-primary preserved (`In / Lưu PDF A4`)
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(container.querySelector(".btn-primary")?.textContent).toContain("In / Lưu PDF A4")

    // Customize scenario & inject accidental PII into company, title, and contact fields
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-sector-preset="y-te-cuu-tro"]')!.click()
      container.querySelector<HTMLInputElement>("#csr-ratio-2-1")!.click()
      setInputValue(
        container.querySelector<HTMLInputElement>("#csr-campaign-title")!,
        "Quỹ viện phí bệnh nhi 2026 - gọi 0912345678"
      )
      setInputValue(
        container.querySelector<HTMLInputElement>("#csr-sponsor-company")!,
        "Công ty Cổ phần Xanh Việt - ceo@xanhviet.vn"
      )
      setInputValue(container.querySelector<HTMLInputElement>("#csr-contact-name")!, "Nguyễn Minh Anh")
      setInputValue(container.querySelector<HTMLInputElement>("#csr-contact-email")!, "anh@xanhviet.vn")
      setInputValue(container.querySelector<HTMLInputElement>("#csr-contact-phone")!, "0909888777")
    })

    const announcementTab = container.querySelector<HTMLButtonElement>('[data-export-tab="announcement"]')!
    expect(announcementTab).not.toBeNull()
    expect(announcementTab.textContent?.trim()).toBe("Bài đăng LinkedIn / Fanpage")
    expect(announcementTab.closest(".print\\:hidden")).not.toBeNull()

    act(() => {
      announcementTab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
      announcementTab.click()
    })
    expect(announcementTab.getAttribute("aria-selected")).toBe("true")

    const panel = container.querySelector<HTMLElement>('[data-export-panel="announcement"]')!
    expect(panel).not.toBeNull()
    expect(panel.closest(".print\\:hidden")).not.toBeNull()
    expect(panel.querySelector('[data-slot="infotip"]')).not.toBeNull()

    const copyBtn = panel.querySelector<HTMLButtonElement>("button.btn-secondary")!
    expect(copyBtn).not.toBeNull()
    expect(copyBtn.textContent).toContain("Chép bài công bố CSR")
    expect(copyBtn.className).toContain("min-h-11")
    expect(copyBtn.className).toContain("print:hidden")

    await act(async () => {
      copyBtn.click()
      await Promise.resolve()
    })

    expect(writeText).toHaveBeenCalledTimes(1)
    const copied = writeText.mock.calls[0]?.[0] as string
    expect(container.querySelector("[data-public-announcement-preview]")?.textContent).toBe(copied)

    expect(copied).toContain("Công ty Cổ phần Xanh Việt chính thức đồng hành tài trợ đối ứng 2:1")
    expect(copied).toContain("200.000.000 ₫")
    expect(copied).toContain("400.000.000 ₫")
    expect(copied).toContain("0% phí nền tảng")
    expect(copied).toContain("không thu hộ và không giữ tiền trung gian")
    expect(copied).toContain("sao kê ngân hàng công khai")
    expect(copied).toContain("https://give.vn/doanh-nghiep")
    expect(copied).not.toMatch(/20\s*%|TT\s*96\/2015|Thông tư 96|thuế|TNDN|\bCIT\b|khấu trừ/i)
    expect(detectTextPiiKinds(copied)).toEqual([])

    for (const pii of ["0912345678", "ceo@xanhviet.vn", "Nguyễn Minh Anh", "anh@xanhviet.vn", "0909888777"]) {
      expect(copied).not.toContain(pii)
    }

    const urlMatch = copied.match(/https:\/\/[^\s)]+\/de-xuat-csr\?[^\s)]+/)
    expect(urlMatch).not.toBeNull()
    const parsedUrl = new URL(urlMatch![0])
    expect(parsedUrl.origin).toBe("https://give.vn")
    expect(parseCsrFunnelSearchParams(parsedUrl.search)).toEqual({
      sector: "y-te-cuu-tro",
      cap: BigInt(200_000_000),
      goal: BigInt(200_000_000),
      ratio: "2:1",
      title: "Quỹ viện phí bệnh nhi 2026",
      days: 30,
    })

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(storageSetSpy).not.toHaveBeenCalled()
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })

  it("mounts secondary print:hidden CsrCardExportButton and exports a 1080x1080 PNG brief card without leaking contact PII or GV codes (Give v114C, DOS/Give#1537)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem")
    const drawnTexts: string[] = []
    const ctx = {
      font: "",
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      textAlign: "left",
      textBaseline: "top",
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillRect: vi.fn(),
      fillText: vi.fn((text: string) => {
        drawnTexts.push(text)
      }),
      measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
    } as unknown as CanvasRenderingContext2D
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx)
    vi.spyOn(canvasCards, "waitForCanvasFonts").mockResolvedValue(undefined)
    const shareOrDownloadSpy = vi.spyOn(canvasCards, "shareOrDownloadCanvasPng").mockResolvedValue("downloaded")

    renderTool({ origin: "https://give.vn" })

    // Single .btn-primary preserved (`In / Lưu PDF A4`)
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)

    const exportBtn = container.querySelector<HTMLButtonElement>("[data-export-csr-card]")!
    expect(exportBtn).not.toBeNull()
    expect(exportBtn.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["btn-secondary", "min-h-11", "print:hidden"])
    )
    expect(exportBtn.closest(".print\\:hidden")).not.toBeNull()

    // Populate all free-text fields with accidental PII / GV… codes AND fill in-memory contact PII
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-sector-preset="nuoc-sach-moi-truong"]')!.click()
      container.querySelector<HTMLInputElement>("#csr-ratio-2-1")!.click()
      setInputValue(
        container.querySelector<HTMLInputElement>("#csr-campaign-title")!,
        "Nước sạch vùng hạn mặn 2026 - gọi 0912345678 mã GVA7K3M9P"
      )
      setInputValue(
        container.querySelector<HTMLInputElement>("#csr-sponsor-company")!,
        "Công ty Xanh Việt - ceo@xanhviet.vn"
      )
      setInputValue(
        container.querySelector<HTMLInputElement>("#csr-organizer-name")!,
        "Quỹ Môi Trường - STK 19034567890123"
      )
      setInputValue(container.querySelector<HTMLInputElement>("#csr-contact-name")!, "Nguyễn Minh Anh Bí Mật")
      setInputValue(container.querySelector<HTMLInputElement>("#csr-contact-email")!, "secret@xanhviet.vn")
      setInputValue(container.querySelector<HTMLInputElement>("#csr-contact-phone")!, "0909888777")
    })

    await act(async () => {
      exportBtn.click()
      await vi.waitFor(() => {
        expect(shareOrDownloadSpy).toHaveBeenCalledTimes(1)
      })
    })
    const [canvasArg, optionsArg] = shareOrDownloadSpy.mock.calls[0]!
    expect(canvasArg.width).toBe(1080)
    expect(canvasArg.height).toBe(1080)
    expect(optionsArg.filename).toMatch(/^give-csr-.*\.png$/)
    expect(detectTextPiiKinds(optionsArg.filename)).toEqual([])
    expect(containsGvCode(optionsArg.filename)).toBe(false)

    const drawnAll = drawnTexts.join(" ")
    expect(drawnAll).toContain("Đối ứng 2:1")
    expect(drawnAll).toContain("150.000.000 ₫")
    expect(drawnAll).toContain("300.000.000 ₫")
    expect(drawnAll).toContain("give.vn/de-xuat-csr")
    expect(drawnAll).toContain("Số liệu minh họa dự kiến · Không phải cam kết tài trợ ràng buộc")
    expect(drawnAll).not.toMatch(/20\s*%|TT\s*96\/2015|Thông tư 96|thuế|TNDN|\bCIT\b|khấu trừ/i)
    expect(detectTextPiiKinds(drawnAll)).toEqual([])
    expect(containsGvCode(drawnAll)).toBe(false)
    for (const secret of [
      "0912345678",
      "GVA7K3M9P",
      "ceo@xanhviet.vn",
      "19034567890123",
      "Nguyễn Minh Anh Bí Mật",
      "secret@xanhviet.vn",
      "0909888777",
    ]) {
      expect(drawnAll).not.toContain(secret)
    }

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(storageSetSpy).not.toHaveBeenCalled()
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })

  it("exposes unique accessible names for every CopyButton and keeps Vietnamese toast wording clean (DOS/Give#1753)", async () => {
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })

    try {
      renderTool({ origin: "https://give.vn" })

      const copyButtons = [...container.querySelectorAll<HTMLButtonElement>("button")].filter((btn) =>
        btn.querySelector('span[aria-live="polite"] > span.sr-only')
      )
      expect(copyButtons).toHaveLength(8)

      const srOnlyNames = copyButtons.map((btn) => normalizeText(btn.querySelector("span.sr-only")?.textContent))
      const accessibleNames = copyButtons.map((btn) => normalizeText(btn.textContent))

      expect(new Set(srOnlyNames).size).toBe(srOnlyNames.length)
      expect(new Set(accessibleNames).size).toBe(accessibleNames.length)
      expect(srOnlyNames).toContain("bản tóm tắt 6 dòng gửi Sếp và Ban CSR (thanh công cụ)")
      expect(srOnlyNames).toContain("bản tóm tắt 6 dòng gửi Sếp và Ban CSR (bản xem trước)")

      const execToolbarBtn = copyButtons.find((btn) =>
        normalizeText(btn.querySelector("span.sr-only")?.textContent).includes("(thanh công cụ)")
      )!
      const execPreviewBtn = copyButtons.find((btn) =>
        normalizeText(btn.querySelector("span.sr-only")?.textContent).includes("(bản xem trước)")
      )!

      await act(async () => {
        execToolbarBtn.click()
        await Promise.resolve()
      })
      expect(writeText).toHaveBeenCalledTimes(1)
      expect(getToastsSnapshot()).toHaveLength(1)
      expect(getToastsSnapshot().at(-1)?.title).toBe("Đã sao chép tin nhắn gửi Sếp / Ban CSR")

      act(() => {
        clearToasts()
      })
      await act(async () => {
        execPreviewBtn.click()
        await Promise.resolve()
      })
      expect(writeText).toHaveBeenCalledTimes(2)
      expect(getToastsSnapshot()).toHaveLength(1)
      expect(getToastsSnapshot().at(-1)?.title).toBe("Đã sao chép tin nhắn gửi Sếp / Ban CSR")
    } finally {
      if (originalClipboard) {
        Object.defineProperty(navigator, "clipboard", originalClipboard)
      } else {
        Reflect.deleteProperty(navigator, "clipboard")
      }
    }
  })
})
