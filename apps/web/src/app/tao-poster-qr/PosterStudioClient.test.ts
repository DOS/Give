// @vitest-environment happy-dom
import { existsSync, readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import ts from "typescript"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { BANKS } from "@/lib/banks"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"
import {
  buildPosterSvg,
  DEMO_WATERMARK_TEXT,
  evaluatePosterInput,
  POSTER_THEMES,
  VIETQR_POSTER_PRESETS,
} from "@/lib/vietqr-poster"

import { PosterStudioClient } from "./PosterStudioClient"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const FIXED_TODAY_ISO = "2026-12-12"
const FORBIDDEN_JARGON_REGEX = /\b(?:DOSafe|NAPAS\d*|EMVCo|QRIBFTTA)\b|DOS\s*Claw|CRC-16|CCITT-FALSE/i

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void
const originalShareDescriptor = Object.getOwnPropertyDescriptor(navigator, "share")
const originalCanShareDescriptor = Object.getOwnPropertyDescriptor(navigator, "canShare")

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
  window.localStorage.clear()
  window.sessionStorage.clear()
  if (originalShareDescriptor) {
    Object.defineProperty(navigator, "share", originalShareDescriptor)
  } else {
    Reflect.deleteProperty(navigator, "share")
  }
  if (originalCanShareDescriptor) {
    Object.defineProperty(navigator, "canShare", originalCanShareDescriptor)
  } else {
    Reflect.deleteProperty(navigator, "canShare")
  }
  vi.restoreAllMocks()
  restorePolyfills()
})

function renderStudio() {
  act(() => {
    root.render(createElement(PosterStudioClient, { initialTodayIso: FIXED_TODAY_ISO }))
  })
}

function setControlValue(control: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto = control instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  const valueSetter = Object.getOwnPropertyDescriptor(proto, "value")?.set
  valueSetter?.call(control, value)
  control.dispatchEvent(new Event(control instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }))
}

function decodeSvgPreview(img: HTMLImageElement | null): string {
  const src = img?.getAttribute("src") ?? ""
  expect(src.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true)
  return decodeURIComponent(src.slice("data:image/svg+xml;charset=utf-8,".length))
}

/** The export modules load through `import()`, so a click settles over several ticks. */
async function waitForExportIdle(button: HTMLButtonElement) {
  await vi.waitFor(async () => {
    await act(async () => {
      await Promise.resolve()
    })
    expect(button.disabled).toBe(false)
  })
}

const SRC = resolve(__dirname, "..", "..")

/** Every project file `entry` pulls into its initial bundle: static imports only, `import()` and types excluded. */
function staticallyReachable(entry: string): Set<string> {
  const seen = new Set([entry])
  for (const file of seen) {
    const sourceFile = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest)
    for (const node of sourceFile.statements) {
      if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue
      if (ts.isImportDeclaration(node) ? node.importClause?.isTypeOnly : node.isTypeOnly) continue
      if (!node.moduleSpecifier || !ts.isStringLiteral(node.moduleSpecifier)) continue
      const specifier = node.moduleSpecifier.text
      if (!specifier.startsWith("@/") && !specifier.startsWith(".")) continue
      const base = specifier.startsWith("@/") ? resolve(SRC, specifier.slice(2)) : resolve(dirname(file), specifier)
      const target = [".ts", ".tsx", "/index.ts", "/index.tsx"]
        .map((ext) => base + ext)
        .find((path) => existsSync(path))
      if (!target) throw new Error(`${file}: cannot resolve ${specifier}`)
      seen.add(target)
    }
  }
  return seen
}

describe("PosterStudioClient (/tao-poster-qr, DOS/Give#586)", () => {
  it("keeps the canvas export modules out of the initial bundle, including through transitive imports (DOS/Give#1766)", () => {
    const reachable = staticallyReachable(resolve(__dirname, "PosterStudioClient.tsx"))

    expect(reachable).toContain(resolve(SRC, "lib/vietqr-poster.ts"))
    expect(reachable).not.toContain(resolve(SRC, "lib/canvas-cards.ts"))
    expect(reachable).not.toContain(resolve(SRC, "lib/vietqr-poster-canvas.ts"))
  })

  it.each(["focusin", "pointerover", "touchstart"])(
    "starts loading the export modules on %s, before any tap (DOS/Give#1766)",
    async (eventName) => {
      const moduleFactory = vi.fn(() => ({ renderPosterToCanvas: vi.fn() }))
      vi.resetModules()
      vi.doMock("@/lib/vietqr-poster-canvas", moduleFactory)

      try {
        const { PosterStudioClient: FreshStudio } = await import("./PosterStudioClient")
        act(() => {
          root.render(createElement(FreshStudio, { initialTodayIso: FIXED_TODAY_ISO }))
        })
        expect(moduleFactory).not.toHaveBeenCalled()

        act(() => {
          container
            .querySelector<HTMLButtonElement>("[data-download-png]")!
            .dispatchEvent(new Event(eventName, { bubbles: true }))
        })
        await vi.waitFor(() => expect(moduleFactory).toHaveBeenCalledTimes(1))
      } finally {
        vi.doUnmock("@/lib/vietqr-poster-canvas")
        vi.resetModules()
      }
    }
  )

  it("resets the button, points to the SVG fallback, and can retry when the export chunk fails to load (DOS/Give#1766)", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:give-test-png")
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb) =>
      cb(new Blob(["png"], { type: "image/png" }))
    )
    vi.resetModules()
    vi.doMock("@/lib/vietqr-poster-canvas", () => {
      throw new Error("ChunkLoadError")
    })

    try {
      const { PosterStudioClient: FreshStudio } = await import("./PosterStudioClient")
      act(() => {
        root.render(createElement(FreshStudio, { initialTodayIso: FIXED_TODAY_ISO }))
      })
      const pngBtn = container.querySelector<HTMLButtonElement>("[data-download-png]")!
      const liveRegion = container.querySelector("[data-poster-live-region]")!

      await act(async () => {
        pngBtn.click()
      })
      await waitForExportIdle(pngBtn)
      expect(liveRegion.textContent).toContain("Tải file SVG")
      expect(createObjectUrlSpy).not.toHaveBeenCalled()
      expect(container.querySelector<HTMLButtonElement>("[data-download-svg]")!.disabled).toBe(false)

      vi.doMock("@/lib/vietqr-poster-canvas", () => ({ renderPosterToCanvas: vi.fn() }))
      await act(async () => {
        pngBtn.click()
      })
      await waitForExportIdle(pngBtn)
      expect(liveRegion.textContent).toContain("Đã tải ảnh Poster PNG")
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1)
    } finally {
      vi.doUnmock("@/lib/vietqr-poster-canvas")
      vi.resetModules()
    }
  })

  it("enforces strict source-level Decree 13 RAM-only, XSS-safe, and semantic token invariants", () => {
    const source = readFileSync(resolve(__dirname, "PosterStudioClient.tsx"), "utf8")

    expect(source).not.toMatch(/\blocalStorage\b/)
    expect(source).not.toMatch(/\bsessionStorage\b/)
    expect(source).not.toMatch(/\bfetch\b/)
    expect(source).not.toMatch(/\bdangerouslySetInnerHTML\b/)
    expect(source).not.toContain("rounded-full")
    expect(source).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow)-/
    )
  })

  it("renders privacy notice, demo warning, 4 presets, 47 Vietnamese banks, single .btn-primary, and zero nested cards", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem")

    renderStudio()

    // Prominent Decree 13 privacy notice & demo warning on initial mount
    const privacyNotice = container.querySelector("[data-privacy-notice]")
    expect(privacyNotice).not.toBeNull()
    expect(privacyNotice?.textContent).toContain("Nghị định 13/2023/NĐ-CP")
    expect(privacyNotice?.textContent).not.toContain("(RAM)")
    expect(container.textContent).not.toContain("Điều 7")
    expect(container.textContent).not.toMatch(/zero-custody/i)
    expect(container.querySelector("[data-demo-warning]")).not.toBeNull()

    // 4 quick-start Vietnamese presets & 47 Vietnamese banks
    expect(container.querySelectorAll("[data-poster-preset]")).toHaveLength(VIETQR_POSTER_PRESETS.length)
    const bankSelect = container.querySelector<HTMLSelectElement>("#poster-bank-bin")!
    expect(bankSelect.options).toHaveLength(BANKS.length)

    // Strict DESIGN.md invariants inside studio: exactly 1 .btn-primary, zero nested .card .card
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(container.querySelector("[data-download-png]")?.className).toContain("btn-primary")
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)

    // Every input/select has an explicit htmlFor label
    for (const id of [
      "poster-bank-bin",
      "poster-account-number",
      "poster-account-holder",
      "poster-campaign-title",
      "poster-organizer-name",
      "poster-transfer-note",
      "poster-target-vnd",
      "poster-preset-vnd",
      "poster-deadline-date",
      "poster-beneficiary-note",
      "poster-dedicated-account",
    ]) {
      expect(container.querySelector(`label[for="${id}"]`)).not.toBeNull()
    }

    // Live SVG preview uses safe data:image/svg+xml img matching buildPosterSvg()
    const previewImg = container.querySelector<HTMLImageElement>("[data-poster-preview-img]")
    const svg = decodeSvgPreview(previewImg)
    expect(svg).toContain(DEMO_WATERMARK_TEXT)

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(storageSetSpy).not.toHaveBeenCalled()
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })

  it("toggles demo warning off on real bank account, keeps sensitive data strictly RAM-only, and wipes cleanly", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const storageSetSpy = vi.spyOn(Storage.prototype, "setItem")

    renderStudio()

    const bankSelect = container.querySelector<HTMLSelectElement>("#poster-bank-bin")!
    const accountInput = container.querySelector<HTMLInputElement>("#poster-account-number")!
    const holderInput = container.querySelector<HTMLInputElement>("#poster-account-holder")!
    const titleInput = container.querySelector<HTMLInputElement>("#poster-campaign-title")!
    const noteInput = container.querySelector<HTMLInputElement>("#poster-transfer-note")!

    act(() => {
      setControlValue(bankSelect, "970407") // Techcombank
      setControlValue(accountInput, "1903 4567 8901 23")
      setControlValue(holderInput, "Trần Minh Quân")
      setControlValue(titleInput, "Quỹ học bổng vùng cao Tây Bắc 2026")
      setControlValue(noteInput, "Ủng hộ học bổng vùng cao năm 2026 đặc biệt")
    })

    // Demo warning disappears when a real non-placeholder account is entered
    expect(container.querySelector("[data-demo-warning]")).toBeNull()

    // Live ASCII transfer note normalization preview <= 25 chars
    const notePreview = container.querySelector("[data-transfer-note-preview]")?.textContent ?? ""
    expect(notePreview).toContain("Ung ho hoc bong vung cao")
    expect(notePreview).toContain("/25 ký tự")

    // SVG preview matches exact buildPosterSvg() output with zero demo watermark
    const previewImg = container.querySelector<HTMLImageElement>("[data-poster-preview-img]")
    const svg = decodeSvgPreview(previewImg)
    expect(svg).not.toContain(DEMO_WATERMARK_TEXT)
    expect(svg).toContain("19034567890123")
    expect(svg).toContain("TRẦN MINH QUÂN")
    expect(svg).toContain("Techcombank")

    // Exact parity check against engine's buildPosterSvg()
    const evalResult = evaluatePosterInput(
      {
        bankBin: "970407",
        accountNumber: "1903 4567 8901 23",
        accountHolderName: "Trần Minh Quân",
        campaignTitle: "Quỹ học bổng vùng cao Tây Bắc 2026",
        organizerName: VIETQR_POSTER_PRESETS[0].input.organizerName,
        targetAmountVnd: VIETQR_POSTER_PRESETS[0].input.targetAmountVnd,
        presetAmountVnd: VIETQR_POSTER_PRESETS[0].input.presetAmountVnd,
        transferNote: "Ủng hộ học bổng vùng cao năm 2026 đặc biệt",
        deadlineDate: "2027-01-11",
        dedicatedAccountDeclared: true,
        beneficiaryNote: VIETQR_POSTER_PRESETS[0].input.beneficiaryNote,
      },
      FIXED_TODAY_ISO
    )
    expect(svg).toBe(buildPosterSvg(evalResult.model!, { format: "feed_4x5", theme: "emerald" }))

    // Strictly zero persistence or network calls after entering sensitive banking info
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
    expect(storageSetSpy).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()

    // One-tap "Xóa trắng" resets all fields to empty clean state
    const clearBtn = container.querySelector<HTMLButtonElement>("[data-clear-all]")!
    act(() => {
      clearBtn.click()
    })
    expect(accountInput.value).toBe("")
    expect(holderInput.value).toBe("")
    expect(titleInput.value).toBe("")
    expect(noteInput.value).toBe("")
    expect(container.querySelector("[data-poster-empty-preview]")).not.toBeNull()
    expect(container.querySelector<HTMLButtonElement>("[data-download-png]")?.disabled).toBe(true)
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })

  it("shows Decree 93 Article 8.2 (>90 days scoped warning and past deadline) warnings and switches formats, themes, and preset amounts", () => {
    renderStudio()

    // Deadline field InfoTip cites Khoản 2 Điều 8 with qualified scope & both exceptions (never Điều 7)
    const deadlinePopover = container.querySelector("#poster-deadline-date-info")
    expect(deadlinePopover?.textContent).toContain("Khoản 2 Điều 8")
    expect(deadlinePopover?.textContent).toContain("thiên tai, dịch bệnh, sự cố")
    expect(deadlinePopover?.textContent).toContain("Ban Vận động cấp tỉnh trở lên")
    expect(deadlinePopover?.textContent).not.toContain("Điều 7")

    // Trigger Decree 93 >90-day advisory warning
    const deadlineInput = container.querySelector<HTMLInputElement>("#poster-deadline-date")!
    act(() => {
      setControlValue(deadlineInput, "2027-04-30") // > 90 days after 2026-12-12
    })
    const over90Warning = container.querySelector('[data-decree93-warning="decree93_exceeds_90_days"]')
    expect(over90Warning).not.toBeNull()
    expect(over90Warning?.textContent).toContain("90 ngày")
    expect(over90Warning?.textContent).toContain("Khoản 2 Điều 8")
    expect(over90Warning?.textContent).toContain("thiên tai, dịch bệnh, sự cố")
    expect(over90Warning?.textContent).toContain("Ban Vận động cấp tỉnh trở lên")
    expect(over90Warning?.textContent).toContain("Điểm a Khoản 1 Điều 9")
    expect(over90Warning?.textContent).not.toContain("Điều 7")

    // Trigger past deadline warning
    act(() => {
      setControlValue(deadlineInput, "2026-11-01")
    })
    expect(container.querySelector('[data-decree93-warning="deadline_in_past"]')).not.toBeNull()

    // Switch preset donation amount via 1-tap chip (500.000 ₫ -> 0 static)
    const chip500k = container.querySelector<HTMLButtonElement>('[data-preset-amount-chip="500000"]')!
    act(() => {
      chip500k.click()
    })
    expect(chip500k.getAttribute("aria-pressed")).toBe("true")
    expect(decodeSvgPreview(container.querySelector("[data-poster-preview-img]"))).toContain("500.000 ₫")

    const chipStatic = container.querySelector<HTMLButtonElement>('[data-preset-amount-chip="0"]')!
    act(() => {
      chipStatic.click()
    })
    expect(chipStatic.getAttribute("aria-pressed")).toBe("true")
    expect(decodeSvgPreview(container.querySelector("[data-poster-preview-img]"))).toContain("QUÉT VIETQR CHUYỂN KHOẢN")

    // Switch format to Story 9:16 (1080x1920) & theme to Tối giản đậm (ink)
    const storyRadio = container.querySelector<HTMLInputElement>("#poster-format-story_9x16")!
    const inkRadio = container.querySelector<HTMLInputElement>("#poster-theme-ink")!
    act(() => {
      storyRadio.click()
      inkRadio.click()
    })
    const previewImg = container.querySelector<HTMLImageElement>("[data-poster-preview-img]")!
    expect(previewImg.getAttribute("width")).toBe("1080")
    expect(previewImg.getAttribute("height")).toBe("1920")
    const inkStorySvg = decodeSvgPreview(previewImg)
    expect(inkStorySvg).toContain('viewBox="0 0 1080 1920"')
    expect(inkStorySvg).toContain(POSTER_THEMES.ink.bg)

    // Switch format to Square 1:1 (1080x1080) & theme to Ấm áp cộng đồng (warm)
    const squareRadio = container.querySelector<HTMLInputElement>("#poster-format-square_1x1")!
    const warmRadio = container.querySelector<HTMLInputElement>("#poster-theme-warm")!
    act(() => {
      squareRadio.click()
      warmRadio.click()
    })
    const warmSquareSvg = decodeSvgPreview(container.querySelector("[data-poster-preview-img]"))
    expect(warmSquareSvg).toContain('viewBox="0 0 1080 1080"')
    expect(warmSquareSvg).toContain(POSTER_THEMES.warm.bg)
  })

  it("supports W3C tablist keyboard navigation (ArrowRight, ArrowLeft, Home, End) for Facebook/Zalo/Short captions and clean print/SVG export", () => {
    const printSpy = vi.fn()
    const originalPrint = window.print
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:give-test-svg")
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    Object.defineProperty(window, "print", { value: printSpy, configurable: true, writable: true })

    try {
      renderStudio()

      const tablist = container.querySelector('[role="tablist"]')
      expect(tablist).not.toBeNull()
      const tabs = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
      const panels = Array.from(container.querySelectorAll<HTMLElement>('[role="tabpanel"]'))
      expect(tabs).toHaveLength(3)
      expect(panels).toHaveLength(3)

      // Initially Facebook tab is selected
      expect(tabs[0].getAttribute("aria-selected")).toBe("true")
      expect(panels[0].hidden).toBe(false)
      expect(panels[1].hidden).toBe(true)
      expect(container.querySelector('[data-caption-text="facebook"]')?.textContent).toContain(
        "MINH BẠCH THEO NGHỊ ĐỊNH 93/2021/NĐ-CP"
      )

      // ArrowRight -> Zalo tab
      act(() => {
        tabs[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
      })
      expect(tabs[1].getAttribute("aria-selected")).toBe("true")
      expect(panels[1].hidden).toBe(false)
      expect(panels[0].hidden).toBe(true)
      expect(container.querySelector('[data-caption-text="zalo"]')?.textContent).toContain("Kiểm tra sao kê minh bạch")

      // End -> Short tab
      act(() => {
        tabs[1].dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }))
      })
      expect(tabs[2].getAttribute("aria-selected")).toBe("true")
      expect(panels[2].hidden).toBe(false)
      expect(container.querySelector('[data-caption-text="short"]')?.textContent).toContain("give.vn")

      // ArrowLeft -> Zalo tab
      act(() => {
        tabs[2].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }))
      })
      expect(tabs[1].getAttribute("aria-selected")).toBe("true")

      // Home -> Facebook tab
      act(() => {
        tabs[1].dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }))
      })
      expect(tabs[0].getAttribute("aria-selected")).toBe("true")

      // SVG export and Print A4 actions work cleanly (with Firefox-safe DOM-attached hidden <a>)
      let svgAttachedDuringClick = false
      let svgDisplayDuringClick = ""
      vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
        svgAttachedDuringClick = document.body.contains(this)
        svgDisplayDuringClick = this.style.display
      })
      const svgBtn = container.querySelector<HTMLButtonElement>("[data-download-svg]")!
      const printBtn = container.querySelector<HTMLButtonElement>("[data-print-poster]")!
      act(() => {
        svgBtn.click()
        printBtn.click()
      })
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1)
      expect(svgAttachedDuringClick).toBe(true)
      expect(svgDisplayDuringClick).toBe("none")
      expect(document.body.querySelector("a[download]")).toBeNull()
      expect(printSpy).toHaveBeenCalledTimes(1)
      expect(revokeObjectUrlSpy).not.toHaveBeenCalled()
    } finally {
      Object.defineProperty(window, "print", { value: originalPrint, configurable: true, writable: true })
    }
  })

  it("displays accessible inline validation error on invalid account number and exports PNG via Canvas", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:give-test-png")
    const origGetContext = HTMLCanvasElement.prototype.getContext
    const origToBlob = HTMLCanvasElement.prototype.toBlob
    const mockCtx = new Proxy(
      {
        measureText: (text: string) => ({ width: text.length * 10 }),
      },
      {
        get(target, prop) {
          if (prop in target) return target[prop as keyof typeof target]
          return () => {}
        },
        set() {
          return true
        },
      }
    )

    HTMLCanvasElement.prototype.getContext = vi.fn(
      () => mockCtx as unknown as CanvasRenderingContext2D
    ) as unknown as HTMLCanvasElement["getContext"]
    HTMLCanvasElement.prototype.toBlob = vi.fn((cb) => cb(new Blob(["png"], { type: "image/png" })))

    try {
      renderStudio()

      // Export PNG from valid preset
      const pngBtn = container.querySelector<HTMLButtonElement>("[data-download-png]")!
      expect(pngBtn.disabled).toBe(false)
      await act(async () => {
        pngBtn.click()
      })
      await waitForExportIdle(pngBtn)
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1)
      expect(container.querySelector("[data-poster-live-region]")?.textContent).toContain("PNG")

      // Enter invalid account number (< 6 chars) -> shows inline alert + aria-invalid + disables export
      const accountInput = container.querySelector<HTMLInputElement>("#poster-account-number")!
      act(() => {
        setControlValue(accountInput, "123")
      })
      expect(accountInput.getAttribute("aria-invalid")).toBe("true")
      expect(container.querySelector('[data-slot="field-error"]')?.textContent).toContain("6–20")
      expect(pngBtn.disabled).toBe(true)
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext
      HTMLCanvasElement.prototype.toBlob = origToBlob
    }
  })

  it("wires InfoTip progressive disclosure across privacy bar, form fields, checkbox, preview footer, and captions (DOS/Give#697)", () => {
    renderStudio()

    // Compact privacy bar keeps Decree 13/2023 full details inside a native popover="auto" InfoTip
    const privacyNotice = container.querySelector("[data-privacy-notice]")!
    const privacyTrigger = privacyNotice.querySelector<HTMLButtonElement>('[data-slot="infotip-trigger"]')!
    expect(privacyTrigger).not.toBeNull()
    const privacyPopoverId = privacyTrigger.getAttribute("popovertarget")
    expect(privacyPopoverId).toBe("poster-privacy-details")
    const privacyPopover = container.querySelector<HTMLElement>(`#${privacyPopoverId}`)!
    expect(privacyPopover.getAttribute("popover")).toBe("auto")
    expect(privacyPopover.getAttribute("role")).toBe("tooltip")
    expect(privacyPopover.textContent).toContain("Nghị định 13/2023/NĐ-CP")

    // Default form eliminates static verbose .hint blocks and wires Field info popovers via aria-describedby
    const form = container.querySelector("[data-poster-form]")!
    expect(form.querySelectorAll("p.hint")).toHaveLength(0)

    for (const controlId of [
      "poster-bank-bin",
      "poster-account-number",
      "poster-account-holder",
      "poster-campaign-title",
      "poster-transfer-note",
      "poster-target-vnd",
      "poster-preset-vnd",
      "poster-deadline-date",
      "poster-beneficiary-note",
    ]) {
      const control = container.querySelector<HTMLElement>(`#${controlId}`)!
      const infoId = `${controlId}-info`
      expect(control.getAttribute("aria-describedby") ?? "").toContain(infoId)
      const popover = container.querySelector<HTMLElement>(`#${infoId}`)!
      expect(popover).not.toBeNull()
      expect(popover.getAttribute("popover")).toBe("auto")
      expect(popover.getAttribute("role")).toBe("tooltip")
    }

    // Every InfoTip trigger inside the studio has a descriptive aria-label, valid popover="auto" target, and print:hidden
    const allTriggers = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-slot="infotip-trigger"]'))
    expect(allTriggers.length).toBeGreaterThanOrEqual(15)
    for (const trigger of allTriggers) {
      const label = (trigger.getAttribute("aria-label") ?? "").trim()
      expect(label.length).toBeGreaterThanOrEqual(8)
      expect(label).not.toMatch(/^[?i]$/i)
      expect(trigger.className).toContain("print:hidden")
      const targetId = trigger.getAttribute("popovertarget")!
      const popover = container.querySelector<HTMLElement>(`#${targetId}`)!
      expect(popover).not.toBeNull()
      expect(popover.getAttribute("popover")).toBe("auto")
      expect(popover.className).toContain("print:hidden")
    }
  })

  it("supports 1-tap mobile Web Share Level 2 ('Chia sẻ / Lưu ảnh') for PNG export while keeping strictly 1 .btn-primary (DOS/Give#808)", async () => {
    const shareSpy = vi.fn<(data?: ShareData) => Promise<void>>(async () => {})
    const canShareSpy = vi.fn((data?: ShareData) => Boolean(data?.files?.length))
    Object.defineProperty(navigator, "share", { configurable: true, writable: true, value: shareSpy })
    Object.defineProperty(navigator, "canShare", { configurable: true, writable: true, value: canShareSpy })

    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:give-studio-fallback")
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const clickedDownloads: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clickedDownloads.push(this.download)
    })

    const origGetContext = HTMLCanvasElement.prototype.getContext
    const origToBlob = HTMLCanvasElement.prototype.toBlob
    const mockCtx = new Proxy(
      { measureText: (text: string) => ({ width: text.length * 10 }) },
      {
        get(target, prop) {
          if (prop in target) return target[prop as keyof typeof target]
          return () => {}
        },
        set() {
          return true
        },
      }
    )
    HTMLCanvasElement.prototype.getContext = vi.fn(
      () => mockCtx as unknown as CanvasRenderingContext2D
    ) as unknown as HTMLCanvasElement["getContext"]
    HTMLCanvasElement.prototype.toBlob = vi.fn((cb) => cb(new Blob(["png"], { type: "image/png" })))

    try {
      renderStudio()

      expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)
      const shareBtn = container.querySelector<HTMLButtonElement>("[data-share-png]")!
      const downloadBtn = container.querySelector<HTMLButtonElement>("[data-download-png]")!
      expect(shareBtn.textContent).toContain("Chia sẻ / Lưu ảnh")
      expect(shareBtn.className).toContain("btn-primary")
      expect(shareBtn.className).toContain("min-h-11")
      expect(downloadBtn.className).toContain("btn-secondary")
      expect(downloadBtn.className).toContain("min-h-11")

      await act(async () => {
        shareBtn.click()
      })
      await waitForExportIdle(shareBtn)
      expect(shareSpy).toHaveBeenCalledTimes(1)
      expect(shareSpy.mock.calls[0]?.[0]?.files?.[0]?.name).toBe("give-poster-vietqr-feed-4x5-emerald.png")
      expect(clickedDownloads).toHaveLength(0)

      // Silent AbortError on share sheet dismissal
      shareSpy.mockRejectedValueOnce(new DOMException("Cancelled", "AbortError"))
      await act(async () => {
        shareBtn.click()
      })
      await waitForExportIdle(shareBtn)
      expect(clickedDownloads).toHaveLength(0)

      // Automatic fallback to Firefox-safe PNG download on non-abort rejection
      shareSpy.mockRejectedValueOnce(new DOMException("Not allowed", "NotAllowedError"))
      await act(async () => {
        shareBtn.click()
      })
      await waitForExportIdle(shareBtn)
      expect(clickedDownloads).toEqual(["give-poster-vietqr-feed-4x5-emerald.png"])
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext
      HTMLCanvasElement.prototype.toBlob = origToBlob
    }
  })

  it("uses plain everyday Vietnamese without vendor/protocol jargon in rendered studio UI and warnings (DOS/Give#1074)", () => {
    renderStudio()

    expect(container.textContent ?? "").not.toMatch(FORBIDDEN_JARGON_REGEX)
    expect(container.querySelector("#poster-form-info")?.textContent).toContain("Mã VietQR chuẩn ngân hàng Việt Nam")
    expect(container.querySelector("#poster-bank-bin-info")?.textContent).toContain("47 ngân hàng tại Việt Nam")

    // Trigger 20-char account length warning and confirm diagnostic copy also stays plain Vietnamese
    const accountInput = container.querySelector<HTMLInputElement>("#poster-account-number")!
    act(() => {
      setControlValue(accountInput, "12345678901234567890")
    })
    expect(container.textContent ?? "").not.toMatch(FORBIDDEN_JARGON_REGEX)
  })

  it("keeps always-mounted print:hidden Decree 13 PII guard clean on presets and explicitly excludes VietQR accountNumber from false positives (Give v95D, DOS/Give#1312)", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    renderStudio()

    const statusRegion = container.querySelector<HTMLElement>("[data-poster-pii-status]")!
    expect(statusRegion).not.toBeNull()
    expect(statusRegion.getAttribute("role")).toBe("status")
    expect(statusRegion.getAttribute("aria-live")).toBe("polite")
    expect(statusRegion.closest(".print\\:hidden")).not.toBeNull()
    expect(container.querySelector("#poster-pii-warning")).toBeNull()

    // All 4 presets stay clean
    for (const preset of VIETQR_POSTER_PRESETS) {
      const btn = container.querySelector<HTMLButtonElement>(`[data-poster-preset="${preset.id}"]`)!
      act(() => {
        btn.click()
      })
      expect(container.querySelector("#poster-pii-warning")).toBeNull()
    }

    // Explicit non-false-positive check: VietQR accountNumber (10-16 digits or leading-0 account) and numeric VND fields MUST NOT trigger PII warning
    const accountInput = container.querySelector<HTMLInputElement>("#poster-account-number")!
    for (const accountSample of ["19034567890123", "0011001234567", "0912345678", "1029 3847 5612"]) {
      act(() => {
        setControlValue(accountInput, accountSample)
      })
      expect(container.querySelector("#poster-pii-warning")).toBeNull()
    }
    const targetVndInput = container.querySelector<HTMLInputElement>("#poster-target-vnd")!
    act(() => {
      setControlValue(targetVndInput, "150000000")
    })
    expect(container.querySelector("#poster-pii-warning")).toBeNull()

    // Guarded public text fields trigger non-blocking warning without echoing raw PII, setting aria-invalid, or blocking export
    const cases: Array<{
      selector: string
      sample: string
      rawToken: string
      expectedLabel: string
      cleanValue: string
    }> = [
      {
        selector: "#poster-campaign-title",
        sample: "Hỗ trợ phẫu thuật - gọi 0912345678",
        rawToken: "0912345678",
        expectedLabel: "Số điện thoại",
        cleanValue: "Hỗ trợ phẫu thuật tim cho bé Minh An",
      },
      {
        selector: "#poster-organizer-name",
        sample: "Nhóm Bếp Ấm bepam@example.vn",
        rawToken: "bepam@example.vn",
        expectedLabel: "Địa chỉ email",
        cleanValue: "Nhóm Thiện Nguyện Bếp Ấm",
      },
      {
        selector: "#poster-transfer-note",
        sample: "CCCD 001203045678",
        rawToken: "001203045678",
        expectedLabel: "Số CCCD / CMND",
        cleanValue: "Ung ho be Minh An",
      },
      {
        selector: "#poster-beneficiary-note",
        sample: "STK phụ 19034567890123",
        rawToken: "19034567890123",
        expectedLabel: "Số tài khoản ngân hàng",
        cleanValue: "Công khai sao kê hằng tuần và biên lai giải ngân",
      },
    ]

    for (const testCase of cases) {
      const input = container.querySelector<HTMLInputElement>(testCase.selector)!
      expect(input).not.toBeNull()

      act(() => {
        setControlValue(input, testCase.sample)
      })

      const warning = container.querySelector<HTMLElement>("#poster-pii-warning")!
      expect(warning).not.toBeNull()
      expect(warning.getAttribute("data-public-pii-warning")).toBe("true")
      expect(warning.textContent).toContain(testCase.expectedLabel)
      expect(warning.textContent).toContain("Nghị định 13/2023/NĐ-CP")
      expect(warning.textContent).not.toContain(testCase.rawToken)
      expect(warning.textContent).not.toMatch(FORBIDDEN_JARGON_REGEX)
      expect(input.hasAttribute("aria-invalid")).toBe(false)

      // PNG/SVG/Print exports & caption copy stay strictly unblocked
      expect(container.querySelector<HTMLButtonElement>("[data-download-png]")?.disabled).toBe(false)
      expect(container.querySelector<HTMLButtonElement>("[data-download-svg]")?.disabled).toBe(false)
      expect(container.querySelector<HTMLButtonElement>("[data-print-poster]")?.disabled).toBe(false)

      act(() => {
        setControlValue(input, testCase.cleanValue)
      })
      expect(container.querySelector("#poster-pii-warning")).toBeNull()
    }

    // One-tap "Xóa trắng" clears an active PII warning cleanly
    const titleInput = container.querySelector<HTMLInputElement>("#poster-campaign-title")!
    act(() => {
      setControlValue(titleInput, "Chiến dịch liên hệ 0912345678")
    })
    expect(container.querySelector("#poster-pii-warning")).not.toBeNull()
    act(() => {
      container.querySelector<HTMLButtonElement>("[data-clear-all]")!.click()
    })
    expect(container.querySelector("#poster-pii-warning")).toBeNull()

    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })
})
