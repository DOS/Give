import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it, vi } from "vitest"

import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"
import {
  buildCsrExecutiveCardModel,
  CSR_EXECUTIVE_CARD_FILENAME,
  CSR_EXECUTIVE_CARD_SIZE,
  renderCsrExecutiveCardCanvas,
  type CsrExecutiveCardModel,
} from "./csr-executive-card-canvas"

const HERE = dirname(fileURLToPath(import.meta.url))
const EM_DASH = String.fromCharCode(0x2014)

const BANNED_JARGON_RE =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|append-only|BigInt|RAM|PII|PKCE|Blob|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|Supabase|Tingee|Vercel|Postgres|PayOS|AER|BIN|webhook|HMAC-SHA512|sub-merchant|Master Merchant)\b|gemini-|DOS\s*Claw|bốn\s*mắt|4\s*lớp|Đăng\s*nhập\s*bằng\s*DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền/i

const FORBIDDEN_TAX_CLAIMS_RE =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|thuế\s*TNDN|\bCIT\b|khấu\s*trừ\s*thuế|giảm\s*thuế|miễn\s*thuế|ưu\s*đãi\s*thuế|hoàn\s*thuế/i

function collectStrings(model: CsrExecutiveCardModel): string[] {
  return [
    CSR_EXECUTIVE_CARD_FILENAME,
    model.corporateUrl,
    model.proposalUrl,
    model.eyebrow,
    model.statusBadgeText,
    model.title,
    model.subtitle,
    ...(model.metrics ? model.metrics.flatMap((m) => [m.label, m.valueText, m.subText]) : []),
    ...(model.principles ? model.principles.flatMap((p) => [p.title, p.body]) : []),
    ...model.caveatLines,
    model.trustLine,
    model.disclaimer,
    model.footerLine,
    model.footerSubline,
  ]
}

function assertModelInvariants(model: CsrExecutiveCardModel) {
  expect(model.width).toBe(CSR_EXECUTIVE_CARD_SIZE)
  expect(model.height).toBe(CSR_EXECUTIVE_CARD_SIZE)
  for (const text of collectStrings(model)) {
    expect(text, text).not.toContain(EM_DASH)
    expect(detectTextPiiKinds(text), text).toEqual([])
    expect(containsGvCode(text), text).toBe(false)
    expect(text, text).not.toMatch(BANNED_JARGON_RE)
    expect(text, text).not.toMatch(FORBIDDEN_TAX_CLAIMS_RE)
  }
}

function createMockCanvas() {
  let fontSize = 18
  const fillText = vi.fn()
  const ctx = {
    get font() {
      return `${fontSize}px sans-serif`
    },
    set font(value: string) {
      const match = /(\d+(?:\.\d+)?)px/.exec(value)
      if (match) fontSize = Number(match[1])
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
    fillText,
    measureText: vi.fn((text: string) => ({ width: text.length * fontSize * 0.55 })),
  } as unknown as CanvasRenderingContext2D

  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement

  return { canvas, ctx, fillText }
}

describe("csr-executive-card-canvas (Give v117B, DOS/Give#1568)", () => {
  it("builds a neutral principle-mode card when stats is null, missing, or empty without fabricating 0 VND", () => {
    for (const stats of [null, undefined, { matchedCampaignCount: 0 }, { matchedCampaignCount: -3 }]) {
      const model = buildCsrExecutiveCardModel({ origin: "https://give.vn", stats })
      assertModelInvariants(model)
      expect(model.mode).toBe("principle")
      expect(model.metrics).toBeNull()
      expect(model.principles).toHaveLength(3)
      const joined = collectStrings(model).join(" ")
      expect(joined).not.toMatch(/\b0\s*₫/)
      expect(joined).not.toMatch(/\b0\s*chiến dịch/i)
      expect(joined).not.toMatch(/\b0\s*doanh nghiệp/i)
      expect(joined).toContain("Nghị định 93/2021")
      expect(joined).toContain("0% phí nền tảng")
      expect(joined).toContain("không giữ tiền trung gian")
      expect(joined).toContain("nghĩa vụ thuế")
    }

    expect(buildCsrExecutiveCardModel({ stats: null }).fallbackReason).toBe("unavailable")
    expect(buildCsrExecutiveCardModel({ stats: { matchedCampaignCount: 0 } }).fallbackReason).toBe("empty")
  })

  it("builds a live 2x2 KPI card with honest 'Chưa có' fallbacks for missing/zero aggregates and truncation caveats", () => {
    const live = buildCsrExecutiveCardModel({
      origin: "https://beta.give.vn",
      stats: {
        matchedCampaignCount: 4,
        activeCampaignCount: 9, // clamped down to matchedCampaignCount
        distinctSponsorCount: 3,
        totalMatchCapVnd: 150_000_000,
        totalVerifiedMatchedVnd: "45000000",
        isTruncated: true,
        scanLimit: 24,
      },
    })
    assertModelInvariants(live)
    expect(live.mode).toBe("live")
    expect(live.fallbackReason).toBeNull()
    expect(live.corporateUrl).toBe("https://beta.give.vn/doanh-nghiep")
    expect(live.proposalUrl).toBe("https://beta.give.vn/de-xuat-csr")
    expect(live.footerLine).toBe("beta.give.vn/doanh-nghiep · beta.give.vn/de-xuat-csr")
    expect(live.metrics?.[0]).toMatchObject({ valueText: "4", subText: "4 chiến dịch đang mở" })
    expect(live.metrics?.[1]).toMatchObject({ valueText: "3" })
    expect(live.metrics?.[2]).toMatchObject({ valueText: "150.000.000 ₫", tone: "brand" })
    expect(live.metrics?.[3]).toMatchObject({ valueText: "45.000.000 ₫", tone: "brand" })
    expect(live.caveatLines).toEqual(["Phạm vi tổng hợp: mới tính 24 chiến dịch công khai mới nhất trên hệ thống."])

    const partial = buildCsrExecutiveCardModel({
      origin: "https://give.vn",
      stats: {
        matchedCampaignCount: 2,
        activeCampaignCount: 0,
        distinctSponsorCount: null,
        totalMatchCapVnd: 0,
        totalVerifiedMatchedVnd: "invalid",
      },
    })
    assertModelInvariants(partial)
    expect(partial.mode).toBe("live")
    expect(partial.metrics?.[0].subText).toBe("Đã ghi nhận trên sổ cái công khai")
    expect(partial.metrics?.[1].valueText).toBe("Chưa có")
    expect(partial.metrics?.[2].valueText).toBe("Chưa có")
    expect(partial.metrics?.[3].valueText).toBe("Chưa có")
    expect(collectStrings(partial).join(" ")).not.toMatch(/\b0\s*₫/)
    expect(partial.caveatLines).toEqual([])
  })

  it("sanitizes unsafe origins (PII, GV codes, third-party, http) to canonical https://give.vn", () => {
    const unsafeOrigins = [
      "https://0901234567.give.vn",
      "https://GVABCD2345.give.vn",
      "https://GV-DEMO-204.give.vn",
      "https://evil.example",
      "http://give.vn",
      "https://user:pass@give.vn",
      "https://give.vn:8443",
      "https://www.give.vn",
    ]
    for (const origin of unsafeOrigins) {
      const model = buildCsrExecutiveCardModel({ origin, stats: null })
      assertModelInvariants(model)
      expect(model.corporateUrl).toBe("https://give.vn/doanh-nghiep")
      expect(model.proposalUrl).toBe("https://give.vn/de-xuat-csr")
      expect(model.footerLine).toBe("give.vn/doanh-nghiep · give.vn/de-xuat-csr")
    }
  })

  it("fails closed to canonical https://give.vn principle card when an allowed subdomain triggers guard checks", () => {
    const guarded = buildCsrExecutiveCardModel({
      origin: "https://supabase.give.vn",
      stats: {
        matchedCampaignCount: 2,
        activeCampaignCount: 1,
        distinctSponsorCount: 1,
        totalMatchCapVnd: 100_000_000,
        totalVerifiedMatchedVnd: 25_000_000,
      },
    })
    assertModelInvariants(guarded)
    expect(guarded.mode).toBe("principle")
    expect(guarded.fallbackReason).toBe("guard")
    expect(guarded.corporateUrl).toBe("https://give.vn/doanh-nghiep")
    expect(guarded.proposalUrl).toBe("https://give.vn/de-xuat-csr")
    expect(guarded.footerLine).toBe("give.vn/doanh-nghiep · give.vn/de-xuat-csr")
  })

  it("renders 1080x1080 canvas in live and principle modes and returns false when 2D context is unavailable", () => {
    const liveMock = createMockCanvas()
    const liveModel = buildCsrExecutiveCardModel({
      origin: "https://give.vn",
      stats: {
        matchedCampaignCount: 5,
        activeCampaignCount: 2,
        distinctSponsorCount: 4,
        totalMatchCapVnd: 500_000_000n,
        totalVerifiedMatchedVnd: 120_000_000n,
        isTruncated: true,
      },
    })
    expect(renderCsrExecutiveCardCanvas(liveMock.canvas, liveModel)).toBe(true)
    expect(liveMock.canvas.width).toBe(1080)
    expect(liveMock.canvas.height).toBe(1080)
    const liveTexts = liveMock.fillText.mock.calls.map((call) => String(call[0]))
    expect(liveTexts.some((t) => t.includes("500.000.000 ₫"))).toBe(true)
    expect(liveTexts.some((t) => t.includes("120.000.000 ₫"))).toBe(true)
    expect(liveTexts.some((t) => t.includes("Phạm vi tổng hợp:"))).toBe(true)
    expect(liveTexts.some((t) => t.includes("0% phí nền tảng"))).toBe(true)

    const principleMock = createMockCanvas()
    const principleModel = buildCsrExecutiveCardModel({ origin: "https://give.vn", stats: null })
    expect(renderCsrExecutiveCardCanvas(principleMock.canvas, principleModel)).toBe(true)
    const principleTexts = principleMock.fillText.mock.calls.map((call) => String(call[0]))
    expect(principleTexts.some((t) => t.includes("Không giữ tiền trung gian"))).toBe(true)
    expect(principleTexts.some((t) => t.includes("Nghị định 93/2021"))).toBe(true)
    expect(principleTexts.join(" ")).not.toMatch(/\b0\s*₫/)

    const noCtxCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => null),
    } as unknown as HTMLCanvasElement
    expect(renderCsrExecutiveCardCanvas(noCtxCanvas, principleModel)).toBe(false)
  })

  it("keeps module strictly client-safe with zero server-only, Node, AI, Supabase, or U+2014 leaks", () => {
    const source = readFileSync(join(HERE, "csr-executive-card-canvas.ts"), "utf8")
    expect(source).not.toContain(EM_DASH)
    expect(source).not.toMatch(/from\s+["'](?:server-only|node:|react|ai|@\/server\/|@\/lib\/supabase)/)
    expect(source).not.toMatch(/\bfetch\s*\(/)
    expect(CSR_EXECUTIVE_CARD_FILENAME).toMatch(/^[a-z0-9-]+\.png$/)
    expect(detectTextPiiKinds(CSR_EXECUTIVE_CARD_FILENAME)).toEqual([])
    expect(containsGvCode(CSR_EXECUTIVE_CARD_FILENAME)).toBe(false)
  })
})
