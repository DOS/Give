// @vitest-environment happy-dom
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it, vi } from "vitest"

import { detectTextPiiKinds } from "@/lib/pii-guard"
import { PUBLIC_GUIDES, type PublicGuide } from "@/lib/public-guides"

import {
  buildGuideChecklistCardFilename,
  buildGuideChecklistCardModel,
  GUIDE_CARD_DISCLAIMER,
  GUIDE_CARD_EYEBROW,
  GUIDE_CARD_FOOTER_SUBLINE,
  GUIDE_CARD_SIZE,
  measureGuideChecklistCardLayout,
  renderGuideChecklistCardCanvas,
  sanitizeGuideCardText,
} from "./guide-card-canvas"

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const EXTENSIONS = [".ts", ".tsx", "/index.ts", "/index.tsx"]
const SERVICE_CLIENT = join(SRC, "lib", "supabase.ts")
const SERVER_DIR = join(SRC, "server") + sep

const FORBIDDEN_1208_CLAIMS =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|khấu trừ thuế chắc chắn|miễn thuế|hoàn thuế|chứng nhận chính thức|được cấp phép|đã được duyệt pháp lý/i

const FORBIDDEN_JARGON_RE =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|BigInt|RAM|PII|PKCE|Blob|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|Supabase|Tingee|Vercel|Postgres|AER|BIN)\b|gemini-|DOS\s*Claw|bốn mắt|4\s*lớp|Đăng nhập bằng DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền/i

function runtimeImports(source: string): string[] {
  const specifiers: string[] = []
  const statement = /^\s*(import|export)\s+(type\s+)?[\w$*{},\s]*?from\s+["']([^"']+)["']/gm
  for (const match of source.matchAll(statement)) if (!match[2]) specifiers.push(match[3])
  for (const match of source.matchAll(/^\s*import\s+["']([^"']+)["']/gm)) specifiers.push(match[1])
  for (const match of source.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) specifiers.push(match[1])
  return specifiers
}

function resolveImport(from: string, specifier: string): string | null {
  let base: string
  if (specifier.startsWith("@/")) base = join(SRC, specifier.slice(2))
  else if (specifier.startsWith(".")) base = resolve(dirname(from), specifier)
  else return null
  for (const extension of ["", ...EXTENSIONS]) {
    const path = base + extension
    if (existsSync(path) && statSync(path).isFile()) return path
  }
  throw new Error(`${relative(SRC, from)}: cannot resolve ${specifier}`)
}

function reachable(entry: string): Map<string, string[]> {
  const chains = new Map<string, string[]>([[entry, [entry]]])
  const queue = [entry]
  while (queue.length > 0) {
    const file = queue.shift()!
    for (const specifier of runtimeImports(readFileSync(file, "utf8"))) {
      const target = resolveImport(file, specifier)
      if (target && !chains.has(target)) {
        chains.set(target, [...chains.get(file)!, target])
        queue.push(target)
      }
    }
  }
  return chains
}

/**
 * Conservative Canvas2D mock approximating Vietnamese proportional glyph widths
 * (slightly wider than real Be Vietnam Pro so tests catch clipping early).
 */
function createCanvasMock(charWidthFactor = 0.56) {
  let currentFontSize = 18
  const fillTextCalls: Array<{ text: string; x: number; y: number; maxWidth?: number }> = []
  const ctx = {
    get font() {
      return `${currentFontSize}px sans-serif`
    },
    set font(value: string) {
      const match = /(\d+(?:\.\d+)?)px/.exec(value)
      if (match) currentFontSize = Number(match[1])
    },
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
    fillText: vi.fn((text: string, x: number, y: number, maxWidth?: number) => {
      fillTextCalls.push({ text, x, y, maxWidth })
    }),
    measureText: vi.fn((text: string) => ({
      width: text.length * currentFontSize * charWidthFactor,
    })),
  } as unknown as CanvasRenderingContext2D

  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement

  return { canvas, ctx, fillTextCalls }
}

describe("guide-card-canvas (Give v115E, DOS/Give#1550)", () => {
  it("keeps guide-card-canvas.ts strictly client-safe with zero server/node/AI imports", () => {
    const entry = join(SRC, "lib", "guide-card-canvas.ts")
    const chains = reachable(entry)

    const offendingFiles = [...chains.entries()]
      .filter(([file]) => file === SERVICE_CLIENT || file.startsWith(SERVER_DIR))
      .map(([, chain]) => chain.map((file) => relative(SRC, file)).join(" -> "))
    expect(offendingFiles).toEqual([])

    const offendingPackages = [...chains.keys()].flatMap((file) =>
      runtimeImports(readFileSync(file, "utf8"))
        .filter((specifier) => specifier === "server-only" || specifier.startsWith("node:") || specifier === "ai")
        .map((specifier) => `${relative(SRC, file)} -> ${specifier}`)
    )
    expect(offendingPackages).toEqual([])
  })

  it.each(PUBLIC_GUIDES)(
    "builds a clean, non-truncated, #1208-neutral, zero-PII, zero-U+2014 1080x1080 card model & layout for $id",
    (guide) => {
      const model = buildGuideChecklistCardModel(guide)
      expect(model).not.toBeNull()
      expect(model?.width).toBe(GUIDE_CARD_SIZE)
      expect(model?.height).toBe(GUIDE_CARD_SIZE)
      expect(model?.eyebrow).toBe(GUIDE_CARD_EYEBROW)
      expect(model?.footerUrl).toBe(`give.vn/huong-dan/${guide.id}`)
      expect(model?.disclaimer).toBe(GUIDE_CARD_DISCLAIMER)
      expect(model?.footerSubline).toBe(GUIDE_CARD_FOOTER_SUBLINE)
      expect(model?.steps).toHaveLength(guide.steps.length)
      expect(model?.checklistItems).toHaveLength(guide.checklistItems.length)

      const allStrings = [
        model!.eyebrow,
        model!.audienceLabel,
        model!.title,
        model!.metaLine,
        model!.stepsHeading,
        ...model!.steps.map((s) => s.title),
        model!.checklistHeading,
        ...model!.checklistItems,
        model!.disclaimer,
        model!.footerUrl,
        model!.footerSubline,
      ]
      for (const text of allStrings) {
        expect(text.length).toBeGreaterThan(0)
        expect(text).not.toContain("\u2014")
        expect(detectTextPiiKinds(text)).toEqual([])
        expect(text).not.toMatch(FORBIDDEN_1208_CLAIMS)
        expect(text).not.toMatch(FORBIDDEN_JARGON_RE)
      }

      const filename = buildGuideChecklistCardFilename(guide.id)
      expect(filename).toBe(`give-huong-dan-${guide.id}.png`)
      expect(filename).toMatch(/^give-huong-dan-[a-z0-9-]+\.png$/)
      expect(filename).not.toContain("_")
      expect(filename).not.toContain("\u2014")

      // Verify layout geometry with conservative Vietnamese glyph width estimate
      const { canvas, ctx, fillTextCalls } = createCanvasMock(0.56)
      const layout = measureGuideChecklistCardLayout(ctx, model!, "sans-serif")
      expect(layout.hasTruncation).toBe(false)
      expect(layout.overflowsNote).toBe(false)
      expect(layout.overflowsFooter).toBe(false)
      expect(layout.stepsCardY + layout.stepsCardH).toBeLessThanOrEqual(layout.checklistCardY)
      expect(layout.checklistCardY + layout.checklistCardH).toBeLessThanOrEqual(layout.noteCardY)
      expect(layout.noteCardY + layout.noteCardH).toBeLessThanOrEqual(layout.footerDividerY)
      expect(layout.footerSublineY + 24).toBeLessThanOrEqual(GUIDE_CARD_SIZE)

      // Verify actual render output writes expected footer & zero U+2014 / ellipsis
      const rendered = renderGuideChecklistCardCanvas(canvas, model!)
      expect(rendered).toBe(true)
      expect(canvas.width).toBe(1080)
      expect(canvas.height).toBe(1080)
      const drawnTexts = fillTextCalls.map((call) => call.text)
      expect(drawnTexts).toContain(`give.vn/huong-dan/${guide.id}`)
      expect(drawnTexts).toContain(GUIDE_CARD_EYEBROW)
      expect(drawnTexts.some((text) => text.includes("\u2014"))).toBe(false)
      expect(drawnTexts.some((text) => text.endsWith("…"))).toBe(false)
    }
  )

  it("handles pessimistic wide glyph measurements across all 8 guides with zero note/footer overflow and triggers compact mode when needed", () => {
    for (const guide of PUBLIC_GUIDES) {
      const model = buildGuideChecklistCardModel(guide)!
      const { ctx } = createCanvasMock(0.62)
      const layout = measureGuideChecklistCardLayout(ctx, model, "sans-serif")
      expect(layout.overflowsNote, guide.id).toBe(false)
      expect(layout.overflowsFooter, guide.id).toBe(false)
      expect(layout.noteCardY + layout.noteCardH, guide.id).toBeLessThanOrEqual(layout.footerDividerY)
      expect(layout.hasTruncation, guide.id).toBe(false)
    }

    // Explicitly exercise COMPACT_LAYOUT fallback with an extra-long checklist fixture
    const base = PUBLIC_GUIDES.find((g) => g.id === "lap-du-toan-giai-ngan")!
    const extraLongGuide: PublicGuide = {
      ...base,
      checklistItems: [
        ...base.checklistItems,
        "Bổ sung lưu ý kiểm tra hóa đơn, chứng từ bàn giao và đối chiếu sao kê công khai định kỳ để bảo đảm cộng đồng dễ dàng theo dõi toàn bộ tiến độ thực hiện của chiến dịch theo từng giai đoạn cụ thể.",
      ],
    }
    const extraLongModel = buildGuideChecklistCardModel(extraLongGuide)!
    const { canvas, ctx: wideCtx } = createCanvasMock(0.62)
    const compactLayout = measureGuideChecklistCardLayout(wideCtx, extraLongModel, "sans-serif")
    expect(compactLayout.compactMode).toBe(true)
    expect(compactLayout.overflowsNote).toBe(false)
    expect(compactLayout.overflowsFooter).toBe(false)
    expect(compactLayout.hasTruncation).toBe(false)
    expect(renderGuideChecklistCardCanvas(canvas, extraLongModel)).toBe(true)
  })

  it("strips U+2014 em-dashes and angle brackets in sanitizeGuideCardText and buildGuideChecklistCardModel", () => {
    expect(sanitizeGuideCardText("Bước 1 — kiểm tra <script> ngay")).toBe("Bước 1 - kiểm tra script ngay")
    expect(sanitizeGuideCardText("A\u200bB\u2014C")).toBe("AB - C")

    const base = PUBLIC_GUIDES[0]!
    const withEmDash: PublicGuide = { ...base, title: "Kiểm tra nhanh — an toàn hơn" }
    const model = buildGuideChecklistCardModel(withEmDash)
    expect(model?.title).toBe("Kiểm tra nhanh - an toàn hơn")
    expect(model?.title).not.toContain("\u2014")
  })

  it("fails closed (returns null) when any guide field contains PII, GV codes, banned #1208 claims, or vendor jargon", () => {
    const base = PUBLIC_GUIDES[0]!
    const withPhone: PublicGuide = { ...base, title: "Liên hệ 0912 345 678 để ủng hộ" }
    const withEmail: PublicGuide = { ...base, checklistItems: ["Gửi tới test@example.com"] }
    const withGvCode: PublicGuide = { ...base, steps: [{ ...base.steps[0]!, title: "Dùng mã GVA7K3M9P" }] }
    const withAudiencePii: PublicGuide = { ...base, audienceLabel: "LH 0912345678" }
    const withTimeGv: PublicGuide = { ...base, estimatedTimeVi: "GVA7K3M9P" }
    const withBadSlug: PublicGuide = { ...base, id: "0912345678" as PublicGuide["id"] }
    const withTaxClaim: PublicGuide = { ...base, checklistItems: ["Được khấu trừ thuế chắc chắn 20%"] }
    const withUnaccentedTaxClaim: PublicGuide = { ...base, checklistItems: ["Theo Thong tu 96 duoc mien thue"] }
    const withJargon: PublicGuide = { ...base, checklistItems: ["Xác minh qua Supabase và Tingee"] }
    const withTrailingGemini: PublicGuide = { ...base, checklistItems: ["Chạy qua gemini-"] }
    const withEmptySteps: PublicGuide = { ...base, steps: [] }
    const withEmptyChecklist: PublicGuide = { ...base, checklistItems: [] }

    expect(buildGuideChecklistCardModel(null)).toBeNull()
    expect(buildGuideChecklistCardModel(withPhone)).toBeNull()
    expect(buildGuideChecklistCardModel(withEmail)).toBeNull()
    expect(buildGuideChecklistCardModel(withGvCode)).toBeNull()
    expect(buildGuideChecklistCardModel(withAudiencePii)).toBeNull()
    expect(buildGuideChecklistCardModel(withTimeGv)).toBeNull()
    expect(buildGuideChecklistCardModel(withBadSlug)).toBeNull()
    expect(buildGuideChecklistCardModel(withTaxClaim)).toBeNull()
    expect(buildGuideChecklistCardModel(withUnaccentedTaxClaim)).toBeNull()
    expect(buildGuideChecklistCardModel(withJargon)).toBeNull()
    expect(buildGuideChecklistCardModel(withTrailingGemini)).toBeNull()
    expect(buildGuideChecklistCardModel(withEmptySteps)).toBeNull()
    expect(buildGuideChecklistCardModel(withEmptyChecklist)).toBeNull()
  })

  it("sanitizes invalid, path-traversal, underscore, PII, or GV filenames to safe default PNG", () => {
    expect(buildGuideChecklistCardFilename("kiem-tra-tu-thien")).toBe("give-huong-dan-kiem-tra-tu-thien.png")
    expect(buildGuideChecklistCardFilename("../evil")).toBe("give-huong-dan-tom-tat.png")
    expect(buildGuideChecklistCardFilename("bad_slug")).toBe("give-huong-dan-tom-tat.png")
    expect(buildGuideChecklistCardFilename("0912345678")).toBe("give-huong-dan-tom-tat.png")
    expect(buildGuideChecklistCardFilename("GVA7K3M9P")).toBe("give-huong-dan-tom-tat.png")
    expect(buildGuideChecklistCardFilename("a—b")).toBe("give-huong-dan-tom-tat.png")
    expect(buildGuideChecklistCardFilename(undefined)).toBe("give-huong-dan-tom-tat.png")
  })

  it("returns false cleanly when Canvas 2D context is unavailable", () => {
    const model = buildGuideChecklistCardModel(PUBLIC_GUIDES[0]!)!
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => null),
    } as unknown as HTMLCanvasElement
    expect(renderGuideChecklistCardCanvas(canvas, model)).toBe(false)
  })
})
