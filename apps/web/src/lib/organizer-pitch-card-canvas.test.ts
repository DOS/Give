import { readFileSync } from "node:fs"

import { afterEach, describe, expect, it, vi } from "vitest"

import { containsGvCode } from "./give-share-origin"
import {
  buildOrganizerPitchCardModel,
  ORGANIZER_PITCH_CARD_FILENAME,
  renderOrganizerPitchCardCanvas,
  type OrganizerPitchCardInput,
  type OrganizerPitchCardModel,
} from "./organizer-pitch-card-canvas"
import { detectTextPiiKinds } from "./pii-guard"

const BANNED_JARGON =
  /\b(?:NAPAS|BIN|DOSafe|Tingee|DOS\s*Claw|AER|PayOS|Supabase|Vercel)\b|bốn mắt|4 lớp|gemini-|0%\s*giữ\s*(?:hộ\s*)?tiền|zero-custody/i
const FORBIDDEN_1208_CLAIMS =
  /thuế|TT\s*96|TNDN|chứng\s+nhận|được\s+cấp\s+phép|đã\s+được\s+duyệt|đảm\s+bảo\s+tuân\s+thủ|cơ\s+quan\s+nhà\s+nước/i
const REALTIME_CLAIM = /60\s*giây|tự\s*động|tức\s*thì|thời\s+gian\s+thực/i

function modelText(model: OrganizerPitchCardModel): string {
  const { benefits, ...rest } = model
  return [...Object.values(rest), ...benefits.flatMap((benefit) => [benefit.title, benefit.detail])].join("\n")
}

function mockCanvas(charWidthRatio: number) {
  const texts: { text: string; right: number; top: number; bottom: number }[] = []
  const fonts: string[] = []
  const ctx = {
    font: "",
    fillStyle: "",
    textAlign: "left",
    textBaseline: "top",
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    fillRect: vi.fn(),
    measureText(text: string) {
      return { width: text.length * fontSize() * charWidthRatio }
    },
    fillText(text: string, x: number, y: number, maxWidth?: number) {
      const natural = text.length * fontSize() * charWidthRatio
      expect(natural, `"${text}" would be squeezed`).toBeLessThanOrEqual(maxWidth ?? Infinity)
      const right = ctx.textAlign === "center" ? x + natural / 2 : x + natural
      const bottom = ctx.textBaseline === "middle" ? y + fontSize() / 2 : y + fontSize()
      fonts.push(ctx.font)
      texts.push({ text, right, top: bottom - fontSize(), bottom })
    },
  }
  function fontSize() {
    return Number(/(\d+)px/.exec(ctx.font)?.[1])
  }
  const canvas = { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement
  return { canvas, texts, fonts }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("buildOrganizerPitchCardModel (Give v115D, DOS/Give#1549)", () => {
  it("states the factual organizer benefits", () => {
    const text = modelText(buildOrganizerPitchCardModel({ realtimeEnabled: true }))
    expect(text).toContain("0%\nphí nền tảng")
    expect(text).toContain("Tiền về thẳng tài khoản của ban tổ chức")
    expect(text).toContain("Give không giữ tiền hộ")
    expect(text).toContain("tự động dưới 60 giây với ngân hàng hỗ trợ")
    expect(text).toContain("47 ngân hàng Việt Nam")
    expect(text).toContain("Nghị định 93/2021")
    expect(text).toContain("không phải cam kết pháp lý ràng buộc")
    expect(text).toContain("give.vn/don-vi-to-chuc")
  })

  it("makes no automatic-matching claim in Safe Mode, including for missing or non-boolean flags", () => {
    const inputs = [{ realtimeEnabled: false }, {}, { realtimeEnabled: "true" }] as OrganizerPitchCardInput[]
    for (const input of inputs) {
      const text = modelText(buildOrganizerPitchCardModel(input))
      expect(text).not.toMatch(REALTIME_CLAIM)
      expect(text).toContain("47 ngân hàng Việt Nam")
    }
  })

  it.each([true, false])("stays zero-PII, legally neutral and in plain Vietnamese (realtimeEnabled=%s)", (flag) => {
    const text = `${modelText(buildOrganizerPitchCardModel({ realtimeEnabled: flag }))}\n${ORGANIZER_PITCH_CARD_FILENAME}`
    expect(detectTextPiiKinds(text)).toEqual([])
    expect(containsGvCode(text)).toBe(false)
    expect(text).not.toMatch(BANNED_JARGON)
    expect(text).not.toMatch(FORBIDDEN_1208_CLAIMS)
    expect(text).not.toContain("\u2014")
  })

  it("depends only on the shared canvas helpers", () => {
    const source = readFileSync(new URL("./organizer-pitch-card-canvas.ts", import.meta.url), "utf8")
    expect([...source.matchAll(/^import\b[^"]*"([^"]+)"/gm)].map((match) => match[1])).toEqual(["./canvas-cards"])
    expect(source).not.toMatch(/\bfetch\(|\bimport\(/)
  })
})

describe("renderOrganizerPitchCardCanvas", () => {
  // 0.56em per character is wider than the average Be Vietnam Pro glyph.
  it.each([true, false])("draws all copy inside 1080x1080 without truncation (realtimeEnabled=%s)", (flag) => {
    const family = '"__Be_Vietnam_Pro_test", sans-serif'
    vi.stubGlobal("document", { body: {} })
    vi.stubGlobal("getComputedStyle", () => ({ fontFamily: family }))
    const model = buildOrganizerPitchCardModel({ realtimeEnabled: flag })
    const { canvas, texts, fonts } = mockCanvas(0.56)

    expect(renderOrganizerPitchCardCanvas(canvas, model)).toBe(true)
    expect([canvas.width, canvas.height]).toEqual([1080, 1080])
    expect(fonts.every((font) => font.includes(family))).toBe(true)

    const drawn = texts.map(({ text }) => text).join(" ")
    for (const copy of modelText(model).split("\n")) expect(drawn).toContain(copy)
    expect(drawn).not.toContain("…")
    for (const { text, right, bottom } of texts) {
      expect(right, text).toBeLessThanOrEqual(1080 - 72)
      expect(bottom, text).toBeLessThanOrEqual(1080 - 24)
    }

    // The note starts below the last benefit line, and the footer below the note.
    const noteStart = texts.findIndex(({ text }) => model.disclaimer.startsWith(text))
    const footerStart = texts.findIndex(({ text }) => text === model.footerUrl)
    const lowest = (lines: typeof texts) => Math.max(...lines.map(({ bottom }) => bottom))
    expect(texts[noteStart]!.top).toBeGreaterThan(lowest(texts.slice(0, noteStart)))
    expect(texts[footerStart]!.top).toBeGreaterThan(lowest(texts.slice(noteStart, footerStart)))
  })

  it("returns false when no 2D context is available", () => {
    const canvas = { width: 0, height: 0, getContext: () => null } as unknown as HTMLCanvasElement
    expect(renderOrganizerPitchCardCanvas(canvas, buildOrganizerPitchCardModel({ realtimeEnabled: true }))).toBe(false)
  })
})
