import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it, vi } from "vitest"

import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"
import {
  buildPlatformCardModel,
  PLATFORM_CARD_DISCLAIMER,
  PLATFORM_CARD_FILENAME,
  PLATFORM_CARD_FOOTER_LINE,
  PLATFORM_CARD_SIZE,
  renderPlatformCardCanvas,
  type PlatformCardModel,
} from "./platform-card-canvas"

const HERE = dirname(fileURLToPath(import.meta.url))
const EM_DASH = String.fromCharCode(0x2014)
const BANNED_JARGON_RE =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|append-only|BigInt|RAM|PII|PKCE|Blob|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|Supabase|Tingee|Vercel|Postgres|AER|BIN|webhook|HMAC-SHA512|sub-merchant|Master Merchant)\b|gemini-|DOS\s*Claw|bốn mắt|4\s*lớp|Đăng nhập bằng DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền/i
const FORBIDDEN_1208_RE =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|khấu trừ thuế chắc chắn|miễn thuế|hoàn thuế|chứng nhận chính thức|được cấp phép|đã được duyệt pháp lý/i

function collectModelEntries(model: PlatformCardModel): { text: string; allowComputedPercent?: boolean }[] {
  return [
    { text: model.canonicalUrl },
    { text: model.eyebrow },
    { text: model.statusBadgeText },
    { text: model.title },
    { text: model.subtitle },
    ...(model.metrics
      ? model.metrics.flatMap((m, idx) => [
          { text: m.label },
          { text: m.valueText, allowComputedPercent: idx === 2 },
          { text: m.subText },
        ])
      : []),
    ...(model.principles ? model.principles.flatMap((p) => [{ text: p.title }, { text: p.body }]) : []),
    ...model.caveatLines.map((text) => ({ text })),
    { text: model.disclaimer },
    { text: model.footerLine },
    { text: model.footerSubline },
  ]
}

function collectModelStrings(model: PlatformCardModel): string[] {
  return collectModelEntries(model).map((entry) => entry.text)
}

function assertCleanInvariants(model: PlatformCardModel) {
  expect(model.width).toBe(PLATFORM_CARD_SIZE)
  expect(model.height).toBe(PLATFORM_CARD_SIZE)
  expect(model.footerLine).toBe("give.vn/minh-bach · 0% phí nền tảng · Give không giữ tiền")

  for (const { text, allowComputedPercent } of collectModelEntries(model)) {
    expect(text, `em-dash in: ${text}`).not.toContain(EM_DASH)
    expect(detectTextPiiKinds(text), `PII in: ${text}`).toEqual([])
    expect(containsGvCode(text), `GV code in: ${text}`).toBe(false)
    expect(text, `banned jargon in: ${text}`).not.toMatch(BANNED_JARGON_RE)
    const isBarePercent = allowComputedPercent === true && /^(?:100|[1-9]?\d)%$/.test(text)
    if (!isBarePercent) {
      expect(text, `#1208 forbidden claim in: ${text}`).not.toMatch(FORBIDDEN_1208_RE)
    }
  }
}

function makeMockCanvas() {
  let fontSize = 18
  const fillTextCalls: { text: string; x: number; y: number }[] = []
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
    fillText: vi.fn((text: string, x: number, y: number) => {
      fillTextCalls.push({ text, x, y })
    }),
    measureText: vi.fn((text: string) => ({ width: text.length * fontSize * 0.56 })),
  } as unknown as CanvasRenderingContext2D

  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement

  return { canvas, ctx, fillTextCalls }
}

describe("platform-card-canvas (Give v116B, DOS/Give#1556)", () => {
  it("builds a clean live metrics card with verified Vietnam-time date and exact footer", () => {
    const model = buildPlatformCardModel({
      stats: {
        publicCampaignCount: 24,
        liveCampaignCount: 9,
        totalVerifiedInflowVnd: 1_250_000_000,
        totalDisbursedVnd: 800_000_000,
        totalExplainedOutVnd: 800_000_000,
        totalUnexplainedOutCount: 0,
        disbursementsExplainedPercent: 100,
        totalContributorsCount: 640,
        excludedNonVndCampaignCount: 0,
        isTruncated: false,
      },
      origin: "https://give.vn",
      generatedAt: "2026-12-30T20:30:00.000Z", // 2026-12-31 03:30 UTC+7
    })

    expect(model.mode).toBe("live")
    expect(model.fallbackReason).toBeNull()
    expect(model.statusBadgeTone).toBe("brand")
    expect(model.subtitle).toContain("31/12/2026")
    expect(model.metrics?.[0]).toMatchObject({ valueText: "24", subText: "9 đang gây quỹ" })
    expect(model.metrics?.[1]).toMatchObject({ valueText: "1.250.000.000 ₫" })
    expect(model.metrics?.[2]).toMatchObject({ valueText: "100%", tone: "brand" })
    expect(model.metrics?.[3]).toMatchObject({ valueText: "640" })
    expect(model.caveatLines).toEqual([])
    expect(model.disclaimer).toBe(PLATFORM_CARD_DISCLAIMER)
    assertCleanInvariants(model)
  })

  it("renders a neutral non-custodial principle card when stats are null or empty (never fabricates 0 ₫)", () => {
    const unavailable = buildPlatformCardModel({ stats: null, origin: "https://give.vn" })
    expect(unavailable.mode).toBe("charter")
    expect(unavailable.fallbackReason).toBe("unavailable")
    expect(unavailable.metrics).toBeNull()
    expect(unavailable.principles).toHaveLength(3)
    expect(unavailable.subtitle).toContain("tạm chưa tải được")
    for (const text of collectModelStrings(unavailable)) {
      expect(text).not.toContain("0 ₫")
      expect(text).not.toContain("0 chiến dịch")
    }
    assertCleanInvariants(unavailable)

    const empty = buildPlatformCardModel({
      stats: {
        publicCampaignCount: 0,
        liveCampaignCount: 0,
        totalVerifiedInflowVnd: 0,
        totalDisbursedVnd: 0,
        totalExplainedOutVnd: 0,
        totalUnexplainedOutCount: 0,
        disbursementsExplainedPercent: null,
        totalContributorsCount: 0,
      },
    })
    expect(empty.mode).toBe("charter")
    expect(empty.fallbackReason).toBe("empty")
    for (const text of collectModelStrings(empty)) {
      expect(text).not.toContain("0 ₫")
      expect(text).not.toContain("0 chiến dịch")
    }
    assertCleanInvariants(empty)
  })

  it("caps explained ratio at <= 99% whenever unexplained outflows exist, are malformed, or contradict ledger totals", () => {
    const withUnexplained = buildPlatformCardModel({
      stats: {
        publicCampaignCount: 10,
        totalVerifiedInflowVnd: 500_000_000,
        totalDisbursedVnd: 200_000_000,
        totalExplainedOutVnd: 199_500_000,
        totalUnexplainedOutCount: 2,
        disbursementsExplainedPercent: 100,
      },
    })
    expect(withUnexplained.statusBadgeTone).toBe("warning")
    expect(withUnexplained.metrics?.[2]).toMatchObject({
      valueText: "99%",
      tone: "warning",
      subText: "Còn 2 khoản chưa giải trình",
    })
    expect(withUnexplained.caveatLines.join(" ")).toContain("còn 2 khoản chi chưa giải trình công khai")
    assertCleanInvariants(withUnexplained)

    const withLedgerDelta = buildPlatformCardModel({
      stats: {
        publicCampaignCount: 10,
        totalDisbursedVnd: 100_000_000,
        totalExplainedOutVnd: 99_999_999,
        totalUnexplainedOutCount: 0,
        disbursementsExplainedPercent: 100,
      },
    })
    expect(withLedgerDelta.metrics?.[2]).toMatchObject({ valueText: "99%", tone: "warning" })
    expect(withLedgerDelta.caveatLines.join(" ")).toContain("đối chiếu trực tiếp trên sổ cái công khai")
    assertCleanInvariants(withLedgerDelta)

    const withMalformedUnexplained = buildPlatformCardModel({
      stats: {
        publicCampaignCount: 10,
        totalDisbursedVnd: 100_000_000,
        totalExplainedOutVnd: 100_000_000,
        totalUnexplainedOutCount: Number.NaN,
        disbursementsExplainedPercent: 100,
      },
    })
    expect(withMalformedUnexplained.metrics?.[2]).toMatchObject({ valueText: "99%", tone: "warning" })
    expect(withMalformedUnexplained.caveatLines.join(" ")).toContain("cần đối chiếu trực tiếp")
    assertCleanInvariants(withMalformedUnexplained)

    // Missing/omitted totalUnexplainedOutCount with disbursements cannot claim 100%
    const withOmittedUnexplained = buildPlatformCardModel({
      stats: {
        publicCampaignCount: 10,
        totalDisbursedVnd: 100_000_000,
        totalExplainedOutVnd: 100_000_000,
        disbursementsExplainedPercent: 100,
      },
    })
    expect(withOmittedUnexplained.mode).toBe("live")
    expect(withOmittedUnexplained.metrics?.[2]).toMatchObject({ valueText: "99%", tone: "warning" })
    expect(withOmittedUnexplained.caveatLines.join(" ")).toContain("cần đối chiếu trực tiếp")
    assertCleanInvariants(withOmittedUnexplained)

    // Regression: real 20% explained disbursement ratio MUST NOT collide with #1208 tax regex (\b20\s*%)
    const withTwentyPercent = buildPlatformCardModel({
      stats: {
        publicCampaignCount: 10,
        totalDisbursedVnd: 100_000_000,
        totalExplainedOutVnd: 20_000_000,
        totalUnexplainedOutCount: 3,
        disbursementsExplainedPercent: 20,
      },
    })
    expect(withTwentyPercent.mode).toBe("live")
    expect(withTwentyPercent.fallbackReason).toBeNull()
    expect(withTwentyPercent.metrics?.[2]).toMatchObject({
      valueText: "20%",
      tone: "warning",
      subText: "Còn 3 khoản chưa giải trình",
    })
    expect(withTwentyPercent.caveatLines.join(" ")).toContain("còn 3 khoản chi chưa giải trình công khai")
    assertCleanInvariants(withTwentyPercent)
  })

  it("shows honest 'Chưa có' for missing/malformed live metrics and omits invalid generatedAt dates", () => {
    const model = buildPlatformCardModel({
      stats: {
        publicCampaignCount: 5,
        totalVerifiedInflowVnd: "not-a-number",
        totalDisbursedVnd: 0,
        totalExplainedOutVnd: 0,
        totalUnexplainedOutCount: 0,
        disbursementsExplainedPercent: 100,
        totalContributorsCount: null,
      },
      generatedAt: "2026-02-30T10:00:00.000Z",
    })

    expect(model.mode).toBe("live")
    expect(model.metrics?.[1].valueText).toBe("Chưa có")
    expect(model.metrics?.[2].valueText).toBe("Chưa có")
    expect(model.metrics?.[2].subText).toBe("Chưa phát sinh khoản chi")
    expect(model.metrics?.[3].valueText).toBe("Chưa có")
    expect(model.subtitle).not.toMatch(/\d{2}\/\d{2}\/\d{4}/)
    for (const text of collectModelStrings(model)) {
      expect(text).not.toContain("0 ₫")
    }
    assertCleanInvariants(model)

    // Naive ISO timestamp without timezone offset must be omitted to avoid viewer-TZ drift
    const naiveTs = buildPlatformCardModel({
      stats: { publicCampaignCount: 5 },
      generatedAt: "2026-12-30T23:00:00",
    })
    expect(naiveTs.subtitle).not.toMatch(/\d{2}\/\d{2}\/\d{4}/)

    // Date-only ISO string is deterministic (UTC midnight -> same date in UTC+7)
    const dateOnly = buildPlatformCardModel({
      stats: { publicCampaignCount: 5 },
      generatedAt: "2026-12-30",
    })
    expect(dateOnly.subtitle).toContain("30/12/2026")

    // BigInt, decimal string, float, negative, and >MAX_VND_BIGINT amount handling
    const hugeAndMalformed = buildPlatformCardModel({
      stats: {
        publicCampaignCount: 4,
        totalVerifiedInflowVnd: 125_000_000_000n,
        totalDisbursedVnd: 100.5,
        totalExplainedOutVnd: -50,
        excludedNonVndCampaignCount: Number.NaN,
      },
    })
    expect(hugeAndMalformed.metrics?.[1].valueText).toBe("125.000.000.000 ₫")
    expect(hugeAndMalformed.metrics?.[2].valueText).toBe("Chưa có")
    expect(hugeAndMalformed.caveatLines.join(" ")).toContain("đơn vị ngoài VND")
    assertCleanInvariants(hugeAndMalformed)

    const overMax = buildPlatformCardModel({
      stats: {
        publicCampaignCount: 4,
        totalVerifiedInflowVnd: "9999999999999999999",
      },
    })
    expect(overMax.metrics?.[1].valueText).toBe("Chưa có")
    assertCleanInvariants(overMax)
  })

  it("discloses isTruncated scan cap and non-VND campaigns accurately (mixed and all-non-VND)", () => {
    const mixed = buildPlatformCardModel({
      stats: {
        publicCampaignCount: 5000,
        liveCampaignCount: 120,
        totalVerifiedInflowVnd: 9_000_000_000,
        totalDisbursedVnd: 5_000_000_000,
        totalExplainedOutVnd: 5_000_000_000,
        totalUnexplainedOutCount: 0,
        disbursementsExplainedPercent: 100,
        totalContributorsCount: 4200,
        excludedNonVndCampaignCount: 3,
        isTruncated: true,
      },
      limit: 5000,
    })
    const mixedCaveats = mixed.caveatLines.join(" ")
    expect(mixedCaveats).toContain("3 chiến dịch dùng đơn vị ngoài VND")
    expect(mixedCaveats).toContain("mới tính 5.000 chiến dịch công khai đầu tiên")
    assertCleanInvariants(mixed)

    const allNonVnd = buildPlatformCardModel({
      stats: {
        publicCampaignCount: 2,
        totalVerifiedInflowVnd: 0,
        totalDisbursedVnd: 0,
        totalExplainedOutVnd: 0,
        excludedNonVndCampaignCount: 2,
        isTruncated: false,
      },
    })
    expect(allNonVnd.metrics?.[1]).toMatchObject({ valueText: "Chưa có", subText: "Không cộng tổng ngoài VND" })
    expect(allNonVnd.metrics?.[2].valueText).toBe("Chưa có")
    expect(allNonVnd.caveatLines.join(" ")).toContain("2 chiến dịch dùng đơn vị ngoài VND không cộng vào tổng VND")
    assertCleanInvariants(allNonVnd)
  })

  it("sanitizes poisoned origins and keeps filename strictly ASCII dashed and Decree-13 safe", () => {
    const model = buildPlatformCardModel({
      stats: { publicCampaignCount: 3 },
      origin: "https://0912345678.evil.example/GVA7K3M9P",
    })
    expect(model.canonicalUrl).toBe("https://give.vn/minh-bach")
    assertCleanInvariants(model)

    expect(PLATFORM_CARD_FILENAME).toBe("give-so-cai-minh-bach.png")
    expect(PLATFORM_CARD_FILENAME).not.toContain("_")
    expect(PLATFORM_CARD_FILENAME).not.toContain(EM_DASH)
    expect(detectTextPiiKinds(PLATFORM_CARD_FILENAME)).toEqual([])
    expect(containsGvCode(PLATFORM_CARD_FILENAME)).toBe(false)
  })

  it("renders both live (with max caveats) and charter cards onto 1080x1080 canvas with unclipped disclaimer and footer", () => {
    const liveModel = buildPlatformCardModel({
      stats: {
        publicCampaignCount: 5000,
        liveCampaignCount: 80,
        totalVerifiedInflowVnd: 12_500_000_000,
        totalDisbursedVnd: 9_000_000_000,
        totalExplainedOutVnd: 8_900_000_000,
        totalUnexplainedOutCount: 4,
        disbursementsExplainedPercent: 100,
        totalContributorsCount: 8500,
        excludedNonVndCampaignCount: 6,
        isTruncated: true,
      },
      generatedAt: "2026-12-30T17:00:00.000Z",
    })

    const liveMock = makeMockCanvas()
    expect(renderPlatformCardCanvas(liveMock.canvas, liveModel)).toBe(true)
    expect(liveMock.canvas.width).toBe(1080)
    expect(liveMock.canvas.height).toBe(1080)
    const liveDrawn = liveMock.fillTextCalls.map((c) => c.text).join("\n")
    expect(liveDrawn).toContain(PLATFORM_CARD_FOOTER_LINE)
    expect(liveDrawn).toContain("98%")
    expect(liveDrawn).not.toContain("100%")
    expect(liveDrawn).toContain("Nghị định 13/2023")
    expect(liveDrawn).toContain("5.000")
    // Geometry non-overlap: caveats strictly above disclaimer (y=868..950), disclaimer strictly above footer divider (y=964)
    const caveatCalls = liveMock.fillTextCalls.filter(
      (c) => c.text.startsWith("Lưu ý:") || c.text.startsWith("Phạm vi")
    )
    const disclaimerCalls = liveMock.fillTextCalls.filter((c) => c.text.includes("Tổng hợp từ sao kê công khai của"))
    const footerCall = liveMock.fillTextCalls.find((c) => c.text === PLATFORM_CARD_FOOTER_LINE)!
    expect(caveatCalls.length).toBeGreaterThan(0)
    expect(disclaimerCalls.length).toBeGreaterThan(0)
    expect(Math.max(...caveatCalls.map((c) => c.y)) + 23).toBeLessThan(868)
    expect(Math.max(...disclaimerCalls.map((c) => c.y)) + 22).toBeLessThan(964)
    expect(footerCall.y).toBeGreaterThan(964)
    expect(footerCall.y).toBeLessThan(1080)
    for (const call of liveMock.fillTextCalls) {
      expect(call.text).not.toContain(EM_DASH)
      expect(detectTextPiiKinds(call.text)).toEqual([])
      expect(containsGvCode(call.text)).toBe(false)
    }

    const charterModel = buildPlatformCardModel({ stats: null })
    const charterMock = makeMockCanvas()
    expect(renderPlatformCardCanvas(charterMock.canvas, charterModel)).toBe(true)
    const charterDrawn = charterMock.fillTextCalls.map((c) => c.text).join("\n")
    expect(charterDrawn).toContain(PLATFORM_CARD_FOOTER_LINE)
    expect(charterDrawn).toContain("Nghị định 93/2021")
    expect(charterDrawn).not.toContain("0 ₫")

    const noCtxCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => null),
    } as unknown as HTMLCanvasElement
    expect(renderPlatformCardCanvas(noCtxCanvas, charterModel)).toBe(false)
  })

  it("stays strictly client-safe with zero server, node, supabase, or AI imports", () => {
    const source = readFileSync(join(HERE, "platform-card-canvas.ts"), "utf8")
    expect(source).not.toMatch(/from\s+["'](?:server-only|node:|ai|@\/server\/|\.\/supabase|@\/lib\/supabase)/)
    expect(source).not.toContain(EM_DASH)
  })
})
