import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it, vi } from "vitest"

import { NON_TAX_INVOICE_DISCLAIMER, VERIFIED_RECEIPT_FOOTER } from "@/lib/donation-receipt"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import {
  buildReceiptCardModel,
  maskReceiptReferenceCode,
  RECEIPT_CARD_DEFAULT_CAMPAIGN_TITLE,
  RECEIPT_CARD_FILENAME_FALLBACK,
  RECEIPT_CARD_MASKED_CODE_NOTE,
  RECEIPT_CARD_PUBLIC_UNAVAILABLE_NOTE,
  RECEIPT_CARD_QR_EYEBROW,
  RECEIPT_CARD_SIZE,
  RECEIPT_CARD_VISIBLE_CODE_NOTE,
  renderReceiptCardCanvas,
  sanitizeReceiptQrUrl,
  type ReceiptCardInput,
} from "@/lib/receipt-card-canvas"

function makeInput(overrides: Partial<ReceiptCardInput> = {}): ReceiptCardInput {
  return {
    receivedAmount: 250_000,
    referenceCode: "GVABCDEFG",
    campaignTitle: "Bữa trưa cho em",
    campaignTypeLabel: "Thiện nguyện",
    organizerName: "Quỹ Bữa Trưa",
    organizerVerified: true,
    planPeriodLabel: "Tháng 11/2026",
    createdAtText: "09:15 10/11/2026",
    issuedAtText: "10:30 10/11/2026",
    statementQrUrl: "https://give.vn/chien-dich/nuoi-em/sao-ke",
    disclaimer: NON_TAX_INVOICE_DISCLAIMER,
    footerNote: VERIFIED_RECEIPT_FOOTER,
    ...overrides,
  }
}

function makeMockCanvas() {
  const fillTexts: string[] = []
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
    setLineDash: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
    fillText: vi.fn((text: string) => {
      fillTexts.push(text)
    }),
  }
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement
  return { canvas, ctx, fillTexts }
}

describe("receipt-card-canvas (Give v124D, DOS/Give#1650)", () => {
  it("contains zero Safari < 16.4 lookbehind regexes and zero U+2014 em-dashes in source", () => {
    const source = readFileSync(resolve(__dirname, "./receipt-card-canvas.ts"), "utf8")
    expect(source).not.toMatch(/\(\?<[!=]/)
    expect(source).not.toContain("\u2014")
    expect(source).not.toMatch(/from\s+["'](?:server-only|react|node:|@supabase)/)
    expect(source).not.toMatch(/fetch\s*\(/)
  })

  it("masks GV... reference code by default and never puts it in the filename", () => {
    const model = buildReceiptCardModel(makeInput())!
    expect(model).not.toBeNull()
    expect(model.width).toBe(RECEIPT_CARD_SIZE)
    expect(model.height).toBe(RECEIPT_CARD_SIZE)
    expect(model.isReferenceCodeMasked).toBe(true)
    expect(model.referenceCodeDisplay).toBe("GV•••••FG")
    expect(model.referenceCodeDisplay).not.toContain("GVABCDEFG")
    expect(model.referenceCodeNote).toBe(RECEIPT_CARD_MASKED_CODE_NOTE)
    expect(model.filename).toBe("give-bien-nhan-nuoi-em.png")
    expect(model.filename).not.toContain("GVABCDEFG")
    expect(model.disclaimer).toBe(NON_TAX_INVOICE_DISCLAIMER)
    expect(model.qrTarget?.url).toBe("https://give.vn/chien-dich/nuoi-em/sao-ke")
    expect(model.qr).not.toBeNull()
  })

  it("reveals reference code only when includeReferenceCode is explicitly true", () => {
    const model = buildReceiptCardModel(makeInput(), { includeReferenceCode: true })!
    expect(model.isReferenceCodeMasked).toBe(false)
    expect(model.referenceCodeDisplay).toBe("GVABCDEFG")
    expect(model.referenceCodeNote).toBe(RECEIPT_CARD_VISIBLE_CODE_NOTE)
    expect(model.filename).toBe("give-bien-nhan-nuoi-em.png")
    expect(model.filename).not.toContain("GVABCDEFG")
  })

  it("maskReceiptReferenceCode handles GV, demo, and short codes cleanly", () => {
    expect(maskReceiptReferenceCode("GVABCDEFG")).toBe("GV•••••FG")
    expect(maskReceiptReferenceCode("GV-DEMO-123")).toBe("GV•••••••23")
    expect(maskReceiptReferenceCode("GV12")).toBe("GV••••")
    expect(maskReceiptReferenceCode("")).toBe("GV••••")
  })

  it("fails closed on invalid amounts or blank/malformed reference codes", () => {
    expect(buildReceiptCardModel(makeInput({ receivedAmount: 0 }))).toBeNull()
    expect(buildReceiptCardModel(makeInput({ receivedAmount: -100 }))).toBeNull()
    expect(buildReceiptCardModel(makeInput({ receivedAmount: 100.5 }))).toBeNull()
    expect(buildReceiptCardModel(makeInput({ receivedAmount: "abc" }))).toBeNull()
    expect(buildReceiptCardModel(makeInput({ referenceCode: "   " }))).toBeNull()
    expect(buildReceiptCardModel(makeInput({ referenceCode: "GV<script>" }))).toBeNull()
  })

  it("scrubs PII, bank accounts, GV... codes, and spoofed tax claims from text fields", () => {
    const model = buildReceiptCardModel(
      makeInput({
        campaignTitle: "Chiến dịch 0912345678 STK 19034567890123",
        organizerName: "Quỹ khấu trừ thuế CIT",
        createdAtText: "—",
        issuedAtText: "0912345678",
        disclaimer: "Chứng từ khấu trừ thuế 20%",
        footerNote: "GVABCDEFG",
      })
    )!

    expect(model.campaignTitle).toBe(RECEIPT_CARD_DEFAULT_CAMPAIGN_TITLE)
    expect(model.organizerLabel).toBeNull()
    expect(model.createdAtText).toBeNull()
    expect(model.issuedAtText).toBeNull()
    expect(model.disclaimer).toBe(NON_TAX_INVOICE_DISCLAIMER)
    expect(model.footerNote).toBe(VERIFIED_RECEIPT_FOOTER)
    expect(detectTextPiiKinds(`${model.campaignTitle} ${model.disclaimer} ${model.footerNote}`)).toEqual([])
  })

  it("strictly enforces public /chien-dich/<slug>/sao-ke allowlist for QR URLs", () => {
    expect(sanitizeReceiptQrUrl("https://give.vn/chien-dich/nuoi-em/sao-ke")).toEqual({
      url: "https://give.vn/chien-dich/nuoi-em/sao-ke",
      shortUrl: "give.vn/chien-dich/nuoi-em/sao-ke",
      slug: "nuoi-em",
    })
    expect(sanitizeReceiptQrUrl("https://www.give.vn/chien-dich/nuoi-em/sao-ke")?.url).toBe(
      "https://give.vn/chien-dich/nuoi-em/sao-ke"
    )
    expect(sanitizeReceiptQrUrl("https://beta.give.vn/chien-dich/nuoi-em/sao-ke")?.url).toBe(
      "https://beta.give.vn/chien-dich/nuoi-em/sao-ke"
    )

    // Rejects query strings, hash, non-https, untrusted domains, preview aliases, and non-statement paths
    for (const bad of [
      "https://give.vn/chien-dich/nuoi-em/sao-ke?q=GVABCDEFG",
      "https://give.vn/chien-dich/nuoi-em/sao-ke#top",
      "http://give.vn/chien-dich/nuoi-em/sao-ke",
      "https://evil.com/chien-dich/nuoi-em/sao-ke",
      "https://give-git-dev-metados.vercel.app/chien-dich/nuoi-em/sao-ke",
      "https://give.vn/donations/GVABCDEFG",
      "https://give.vn/chien-dich/nuoi-em",
      "https://give.vn/chien-dich/../admin/sao-ke",
      "https://0912345678.give.vn/chien-dich/nuoi-em/sao-ke",
      "https://xn--give-123.give.vn/chien-dich/nuoi-em/sao-ke",
      "https://user:pass@give.vn/chien-dich/nuoi-em/sao-ke",
      "https://give.vn:8443/chien-dich/nuoi-em/sao-ke",
      "javascript:alert(1)",
      "",
      null,
    ]) {
      expect(sanitizeReceiptQrUrl(bad)).toBeNull()
    }

    const noQrModel = buildReceiptCardModel(makeInput({ statementQrUrl: "https://evil.com/chien-dich/a/sao-ke" }))!
    expect(noQrModel.qrTarget).toBeNull()
    expect(noQrModel.qr).toBeNull()
    expect(noQrModel.filename).toBe(RECEIPT_CARD_FILENAME_FALLBACK)
  })

  it("renders a 1080x1080 canvas with masked code, non-VietQR eyebrow, disclaimer, and zero em-dashes", () => {
    const model = buildReceiptCardModel(makeInput())!
    const { canvas, fillTexts } = makeMockCanvas()

    expect(renderReceiptCardCanvas(canvas, model)).toBe(true)
    expect(canvas.width).toBe(1080)
    expect(canvas.height).toBe(1080)

    const joined = fillTexts.join(" ")
    expect(joined).toContain("250.000")
    expect(joined).toContain("GV•••••FG")
    expect(joined).not.toContain("GVABCDEFG")
    expect(joined).toContain(RECEIPT_CARD_QR_EYEBROW)
    expect(joined).toContain("give.vn/chien-dich/nuoi-em/sao-ke")
    expect(joined).toContain("không phải hóa đơn tài chính")
    expect(joined).not.toContain("\u2014")
  })

  it("renders non-public text-only notice when QR is null and returns false without 2D context", () => {
    const model = buildReceiptCardModel(makeInput({ statementQrUrl: null }))!
    const { canvas, fillTexts } = makeMockCanvas()
    expect(renderReceiptCardCanvas(canvas, model)).toBe(true)
    expect(fillTexts.join(" ")).toContain(RECEIPT_CARD_PUBLIC_UNAVAILABLE_NOTE)
    expect(fillTexts.join(" ")).not.toContain(RECEIPT_CARD_QR_EYEBROW)

    const brokenCanvas = { width: 0, height: 0, getContext: () => null } as unknown as HTMLCanvasElement
    expect(renderReceiptCardCanvas(brokenCanvas, model)).toBe(false)
  })
})
