import { readFileSync } from "node:fs"

import { afterEach, describe, expect, it, vi } from "vitest"

import {
  ABOUT_FACT_CARD_FILENAME,
  ABOUT_FACT_CARD_SIZE,
  buildAboutFactCardModel,
  buildAboutPressFactSheet,
  renderAboutFactCardCanvas,
  sanitizeAboutPressOrigin,
  type AboutFactCardInput,
  type AboutFactCardModel,
  type AboutPressFactSheetInput,
} from "./about-fact-card"
import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"

const BANNED_JARGON =
  /\b(?:NAPAS|BIN|DOSafe|Tingee|DOS\s*Claw|AER|PayOS|Supabase|Vercel|ESG)\b|bốn mắt|4 lớp|gemini-|0%\s*giữ\s*(?:hộ\s*)?tiền|không\s+giữ\s+hộ\s+tiền|zero-custody|CSV\/Excel|\.xlsx|PDF\/CSV\/Excel|CSV\/PDF|9 ngân hàng|tài khoản định danh|\bVA\b/i
const FORBIDDEN_1208_CLAIMS =
  /thuế|TT\s*96|TNDN|khấu\s+trừ|chứng\s+nhận|được\s+cấp\s+phép|đã\s+được\s+duyệt|đảm\s+bảo\s+tuân\s+thủ|cơ\s+quan\s+nhà\s+nước/i
const REALTIME_CLAIM = /60\s*giây|tự\s*động|tức\s*thì|thời\s+gian\s+thực/i

function modelText(model: AboutFactCardModel): string {
  const { pillars, ...rest } = model
  return [...Object.values(rest), ...pillars.flatMap((pillar) => [pillar.title, pillar.detail])].join("\n")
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

describe("buildAboutPressFactSheet (Give v116E, DOS/Give#1559)", () => {
  it("builds a crisp 5-line intro using exact wording in live mode", () => {
    const sheet = buildAboutPressFactSheet({ origin: "https://give.vn", realtimeEnabled: true })
    const lines = sheet.split("\n")
    expect(lines).toHaveLength(5)
    expect(sheet).toContain("Không giữ tiền · 0% phí nền tảng")
    expect(sheet).toContain("DOS Labs Vietnam")
    expect(sheet).toContain("VietQR")
    expect(sheet).toContain("< 60 giây")
    expect(sheet).toContain("hầu hết ngân hàng Việt Nam")
    expect(sheet).toContain("https://give.vn/nghi-dinh-93")
    expect(sheet).toContain("https://give.vn/gioi-thieu")
    expect(sheet).toContain("https://give.vn/minh-bach")
    expect(sheet).not.toContain("\u2014")
    expect(sheet).not.toMatch(BANNED_JARGON)
    expect(sheet).not.toMatch(FORBIDDEN_1208_CLAIMS)
    expect(detectTextPiiKinds(sheet)).toEqual([])
    expect(containsGvCode(sheet)).toBe(false)
  })

  it("fails closed to Safe Mode with zero automatic < 60s claims unless realtimeEnabled is strictly true", () => {
    const inputs = [{}, { realtimeEnabled: false }, { realtimeEnabled: "true" }] as AboutPressFactSheetInput[]
    for (const input of inputs) {
      const sheet = buildAboutPressFactSheet(input)
      expect(sheet.split("\n")).toHaveLength(5)
      expect(sheet).toContain("Không giữ tiền · 0% phí nền tảng")
      expect(sheet).toContain("file sao kê cho hầu hết ngân hàng Việt Nam")
      expect(sheet).not.toMatch(REALTIME_CLAIM)
      expect(sheet).not.toMatch(BANNED_JARGON)
      expect(sheet).not.toMatch(FORBIDDEN_1208_CLAIMS)
      expect(sheet).not.toContain("\u2014")
      expect(detectTextPiiKinds(sheet)).toEqual([])
      expect(containsGvCode(sheet)).toBe(false)
    }
  })

  it("sanitizes unsafe, PII-like, and GV-code origins strictly to https://give.vn", () => {
    expect(sanitizeAboutPressOrigin("https://www.give.vn")).toBe("https://give.vn")
    expect(sanitizeAboutPressOrigin("https://beta.give.vn")).toBe("https://beta.give.vn")
    for (const bad of [
      "",
      null,
      undefined,
      "http://give.vn",
      "https://evil.example",
      "https://0901234567.give.vn",
      "https://gv-demo-204.give.vn",
      "https://give-preview.vercel.app",
      "https://user:pass@give.vn",
      "https://give.vn:8443",
    ]) {
      expect(sanitizeAboutPressOrigin(bad), String(bad)).toBe("https://give.vn")
    }

    const sheet = buildAboutPressFactSheet({ origin: "https://0901234567.give.vn", realtimeEnabled: false })
    expect(sheet).not.toContain("0901234567")
    expect(sheet).toContain("https://give.vn/gioi-thieu")
  })
})

describe("buildAboutFactCardModel (Give v116E, DOS/Give#1559)", () => {
  it("states the core non-custodial, 0%-fee, Give & Back, and Decree 93/2021 facts", () => {
    const text = modelText(buildAboutFactCardModel({ realtimeEnabled: true }))
    expect(text).toContain("Không giữ tiền · 0% phí nền tảng")
    expect(text).toContain("0%")
    expect(text).toContain("VietQR")
    expect(text).toContain("Give & Back")
    expect(text).toContain("100% mục tiêu")
    expect(text).toContain("< 60 giây")
    expect(text).toContain("hầu hết ngân hàng Việt Nam")
    expect(text).toContain("Nghị định 93/2021")
    expect(text).toContain("DOS Labs Vietnam")
    expect(text).toContain("give.vn/gioi-thieu")
  })

  it("makes zero automatic-matching claims in Safe Mode, including missing or non-boolean flags", () => {
    const inputs = [{}, { realtimeEnabled: false }, { realtimeEnabled: "true" }] as AboutFactCardInput[]
    for (const input of inputs) {
      const text = modelText(buildAboutFactCardModel(input))
      expect(text).not.toMatch(REALTIME_CLAIM)
      expect(text).toContain("hầu hết ngân hàng Việt Nam")
    }
  })

  it.each([true, false])(
    "stays zero-PII, zero-GV, #1208-neutral, zero-U+2014, and jargon-free (realtimeEnabled=%s)",
    (flag) => {
      const text = `${modelText(buildAboutFactCardModel({ realtimeEnabled: flag }))}\n${ABOUT_FACT_CARD_FILENAME}`
      expect(detectTextPiiKinds(text)).toEqual([])
      expect(containsGvCode(text)).toBe(false)
      expect(text).not.toMatch(BANNED_JARGON)
      expect(text).not.toMatch(FORBIDDEN_1208_CLAIMS)
      expect(text).not.toContain("\u2014")
    }
  )

  it("depends only on client-safe canvas, share-origin, and PII-guard helpers", () => {
    const source = readFileSync(new URL("./about-fact-card.ts", import.meta.url), "utf8")
    expect([...source.matchAll(/^import\b[^"]*"([^"]+)"/gm)].map((match) => match[1])).toEqual([
      "./canvas-cards",
      "./give-share-origin",
      "./pii-guard",
    ])
    expect(source).not.toMatch(/\bfetch\(|\bimport\(/)
  })
})

describe("renderAboutFactCardCanvas", () => {
  // 0.56em per character is wider than the average Be Vietnam Pro glyph.
  it.each([true, false])("draws all copy inside 1080x1080 without truncation (realtimeEnabled=%s)", (flag) => {
    const family = '"__Be_Vietnam_Pro_test", sans-serif'
    vi.stubGlobal("document", { body: {} })
    vi.stubGlobal("getComputedStyle", () => ({ fontFamily: family }))
    const model = buildAboutFactCardModel({ realtimeEnabled: flag })
    const { canvas, texts, fonts } = mockCanvas(0.56)

    expect(renderAboutFactCardCanvas(canvas, model)).toBe(true)
    expect([canvas.width, canvas.height]).toEqual([ABOUT_FACT_CARD_SIZE, ABOUT_FACT_CARD_SIZE])
    expect(fonts.every((font) => font.includes(family))).toBe(true)

    const drawn = texts.map(({ text }) => text).join(" ")
    for (const copy of modelText(model).split("\n")) expect(drawn).toContain(copy)
    expect(drawn).not.toContain("…")
    for (const { text, right, bottom } of texts) {
      expect(right, text).toBeLessThanOrEqual(ABOUT_FACT_CARD_SIZE - 72)
      expect(bottom, text).toBeLessThanOrEqual(ABOUT_FACT_CARD_SIZE - 24)
    }

    // The note starts below the last pillar line, and the footer below the note.
    const noteStart = texts.findIndex(({ text }) => model.disclaimer.startsWith(text))
    const footerStart = texts.findIndex(({ text }) => text === model.footerUrl)
    const lowest = (lines: typeof texts) => Math.max(...lines.map(({ bottom }) => bottom))
    expect(texts[noteStart]!.top).toBeGreaterThan(lowest(texts.slice(0, noteStart)))
    expect(texts[footerStart]!.top).toBeGreaterThan(lowest(texts.slice(noteStart, footerStart)))
  })

  it("returns false when no 2D context is available", () => {
    const canvas = { width: 0, height: 0, getContext: () => null } as unknown as HTMLCanvasElement
    expect(renderAboutFactCardCanvas(canvas, buildAboutFactCardModel({ realtimeEnabled: false }))).toBe(false)
  })
})
