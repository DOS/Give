import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it, vi } from "vitest"

import { buildPreLaunchTeaserCardModel, DEFAULT_PRELAUNCH_WINDOW_ID } from "./crowdfunding-readiness"
import { PRELAUNCH_TEASER_CARD_SIZE, renderPreLaunchTeaserCardCanvas } from "./crowdfunding-readiness-card-canvas"
import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"

function makeMockCanvas(withContext = true) {
  const drawnTexts: string[] = []
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "top",
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 14 })),
    fillText: vi.fn((text: string) => {
      drawnTexts.push(text)
    }),
  }

  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => (withContext ? ctx : null)),
  } as unknown as HTMLCanvasElement

  return { canvas, ctx, drawnTexts }
}

describe("crowdfunding-readiness-card-canvas (Give v142B, DOS/Give#1849)", () => {
  it("renders a crisp 1080x1080 1:1 Pre-Launch Teaser Card with give.vn branding, zero PII, and zero em-dashes", () => {
    const model = buildPreLaunchTeaserCardModel({
      title: "Tuyển tập Truyện Tranh Dân Gian",
      tagline: "Ấn bản bìa cứng in màu kèm tranh ký tặng cho người đặt sớm",
      verticalId: "books_comics",
      launchWindowId: DEFAULT_PRELAUNCH_WINDOW_ID,
      goalVnd: 95_000_000,
      plannedDurationDays: 35,
      readinessScore: 7,
      readinessVerdictLabel: "Sẵn sàng mở quỹ",
    })

    const { canvas, drawnTexts } = makeMockCanvas(true)
    const rendered = renderPreLaunchTeaserCardCanvas(canvas, model)

    expect(rendered).toBe(true)
    expect(canvas.width).toBe(PRELAUNCH_TEASER_CARD_SIZE)
    expect(canvas.height).toBe(PRELAUNCH_TEASER_CARD_SIZE)
    expect(drawnTexts.join(" ")).toContain("SẮP RA MẮT")
    expect(drawnTexts.join(" ")).toContain("Sách & Truyện tranh")
    expect(drawnTexts.join(" ")).toContain("Tuyển tập Truyện Tranh Dân Gian")
    expect(drawnTexts.join(" ")).toContain("95.000.000 ₫")
    expect(drawnTexts.join(" ")).toContain("give.vn")
    expect(drawnTexts.join(" ")).toContain("0% phí nền tảng")
    expect(drawnTexts.join(" ")).not.toContain("\u2014")
    expect(detectTextPiiKinds(drawnTexts.join(" "))).toEqual([])
    expect(containsGvCode(drawnTexts.join(" "))).toBe(false)
  })

  it("returns false cleanly when 2D context is unavailable", () => {
    const model = buildPreLaunchTeaserCardModel({
      title: "Dự án mẫu",
      verticalId: "creative_product",
      launchWindowId: "tba",
      goalVnd: 50_000_000,
      plannedDurationDays: 30,
      readinessScore: 5,
      readinessVerdictLabel: "Cần bổ sung vài điểm",
    })

    const { canvas } = makeMockCanvas(false)
    expect(renderPreLaunchTeaserCardCanvas(canvas, model)).toBe(false)
  })

  it("contains zero Safari <16.4 lookbehind regexes and zero U+2014 em-dashes in source", () => {
    const source = readFileSync(resolve(__dirname, "crowdfunding-readiness-card-canvas.ts"), "utf8")
    expect(source).not.toMatch(/\(\?<[!=]/)
    expect(source).not.toContain("\u2014")
  })
})
