import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it, vi } from "vitest"

import {
  buildCampaignDossierCardFilename,
  buildCampaignDossierCardModel,
  CAMPAIGN_DOSSIER_CARD_DEFAULT_TITLE,
  CAMPAIGN_DOSSIER_CARD_FILENAME_FALLBACK,
  CAMPAIGN_DOSSIER_CARD_QR_EYEBROW,
  CAMPAIGN_DOSSIER_CARD_SIZE,
  renderCampaignDossierCardCanvas,
  type CampaignDossierCardInput,
  type CampaignDossierCardModel,
} from "./campaign-dossier-card-canvas"
import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"

function baseInput(overrides: Partial<CampaignDossierCardInput> = {}): CampaignDossierCardInput {
  return {
    campaignTitle: "Xây trường Bản Mây",
    slug: "xay-truong-ban-may",
    organizerName: "Quỹ Bản Mây",
    organizerVerified: true,
    organizerKindLabel: "Tổ chức",
    isInterim: false,
    isReconciled: true,
    asset: "VND",
    isNonVndCampaign: false,
    excludedNonVndCount: 0,
    paidVnd: "120000000",
    disbursedVnd: "80000000",
    refundedVnd: "2000000",
    remainingVnd: "38000000",
    explainedOutVnd: "80000000",
    unexplainedOutVnd: "0",
    unexplainedOutCount: 0,
    disbursementsExplainedPercent: 100,
    lastStatementAt: "2026-12-02T09:00:00.000Z",
    generatedAt: "2026-12-31T08:00:00.000Z",
    origin: "https://give.vn",
    ...overrides,
  }
}

function allModelTexts(model: CampaignDossierCardModel): string[] {
  return [
    model.campaignTitle,
    ...(model.organizerLabel ? [model.organizerLabel] : []),
    model.eyebrow,
    model.statusBadgeText,
    model.metaLine,
    ...model.metrics.flatMap((m) => [m.label, m.valueText, m.subText]),
    model.explainedSummary.label,
    model.explainedSummary.valueText,
    model.explainedSummary.subText,
    ...model.caveatLines,
    model.qrEyebrow,
    model.qrCaption,
    model.privacyNote,
    model.disclaimerLine,
    model.footerLine,
    model.footerSubline,
    model.filename,
  ]
}

function makeFakeCanvas() {
  const fillTexts: { text: string; x: number; y: number }[] = []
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
    measureText: (text: string) => ({ width: text.length * 10 }),
    fillText: vi.fn((text: string, x: number, y: number) => {
      fillTexts.push({ text, x, y })
    }),
  }
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement
  return { canvas, ctx, fillTexts }
}

describe("campaign-dossier-card-canvas (Give v118D, DOS/Give#1579)", () => {
  it("builds a complete 1080x1080 reconciled closing dossier card with exact BigInt separation, non-payment QR, and zero PII/U+2014", () => {
    const model = buildCampaignDossierCardModel(baseInput())
    expect(model).not.toBeNull()
    expect(model?.width).toBe(CAMPAIGN_DOSSIER_CARD_SIZE)
    expect(model?.height).toBe(CAMPAIGN_DOSSIER_CARD_SIZE)
    expect(model?.eyebrow).toBe("HỒ SƠ QUYẾT TOÁN NĐ 93")
    expect(model?.statusBadgeText).toBe("Tổ chức đã xác minh")
    expect(model?.statusBadgeTone).toBe("brand")
    expect(model?.metrics.map((m) => m.valueText)).toEqual([
      "120.000.000 ₫",
      "80.000.000 ₫",
      "2.000.000 ₫",
      "38.000.000 ₫",
    ])
    expect(model?.explainedSummary.valueText).toBe("100%")
    expect(model?.explainedSummary.tone).toBe("brand")
    expect(model?.caveatLines).toEqual([])
    expect(model?.canonicalReportUrl).toBe("https://give.vn/chien-dich/xay-truong-ban-may/bao-cao")
    expect(model?.qrEyebrow).toBe(CAMPAIGN_DOSSIER_CARD_QR_EYEBROW)
    expect(model?.qr.size).toBeGreaterThan(0)
    expect(model?.filename).toBe("give-ho-so-nd93-xay-truong-ban-may.png")

    for (const text of allModelTexts(model!)) {
      const cleaned = text.replaceAll(model!.canonicalReportUrl, "").replaceAll(model!.shortReportUrl, "")
      expect(text).not.toContain("\u2014")
      expect(detectTextPiiKinds(cleaned)).toEqual([])
      expect(containsGvCode(cleaned)).toBe(false)
    }
  })

  it("preserves exact BigInt precision above Number.MAX_SAFE_INTEGER and caps explained % at <= 99% when unexplained outflows remain", () => {
    const model = buildCampaignDossierCardModel(
      baseInput({
        paidVnd: "9007199254740995",
        disbursedVnd: "9007199254740993",
        refundedVnd: "1",
        remainingVnd: "1",
        explainedOutVnd: "9007199254740992",
        unexplainedOutVnd: "1",
        unexplainedOutCount: 1,
        disbursementsExplainedPercent: 100, // caller lies with 100 -> must cap at 99%
      })
    )
    expect(model).not.toBeNull()
    expect(model?.metrics[0].valueText).toBe("9.007.199.254.740.995 ₫")
    expect(model?.metrics[1].valueText).toBe("9.007.199.254.740.993 ₫")
    expect(model?.metrics[2].valueText).toBe("1 ₫")
    expect(model?.metrics[3].valueText).toBe("1 ₫")
    expect(model?.explainedSummary.valueText).toBe("99%")
    expect(model?.explainedSummary.tone).toBe("warning")
    expect(model?.statusBadgeTone).toBe("warning")
    expect(model?.caveatLines.join(" ")).toContain("1 khoản chi chưa giải trình")
    expect(model?.caveatLines.join(" ")).toContain("99%")
  })

  it("caps explained % at <= 99% when unexplainedOutCount is missing, null, or malformed while disbursedVnd > 0", () => {
    for (const badCount of [undefined, null, -1, Number.NaN]) {
      const model = buildCampaignDossierCardModel(
        baseInput({
          unexplainedOutCount: badCount as number | null | undefined,
          disbursementsExplainedPercent: 100,
        })
      )
      expect(model).not.toBeNull()
      expect(model?.explainedSummary.valueText).toBe("99%")
      expect(model?.explainedSummary.tone).toBe("warning")
      expect(model?.statusBadgeTone).toBe("warning")
    }
  })

  it("never fabricates 0 VND when ledger amounts are missing, malformed, or declared non-VND", () => {
    const missing = buildCampaignDossierCardModel(
      baseInput({
        paidVnd: null,
        disbursedVnd: undefined,
        refundedVnd: "12.5",
        remainingVnd: -5,
        unexplainedOutCount: 0,
        disbursementsExplainedPercent: null,
      })
    )
    expect(missing).not.toBeNull()
    expect(missing?.metrics.map((m) => m.valueText)).toEqual(["Chưa có", "Chưa có", "Chưa có", "Chưa có"])
    expect(missing?.metrics.every((m) => !m.valueText.includes("0 ₫"))).toBe(true)

    const nonVnd = buildCampaignDossierCardModel(
      baseInput({
        asset: "USDC",
        isNonVndCampaign: true,
        excludedNonVndCount: 3,
      })
    )
    expect(nonVnd).not.toBeNull()
    expect(nonVnd?.isNonVndCampaign).toBe(true)
    expect(nonVnd?.statusBadgeText).toBe("Cần đối chiếu")
    expect(nonVnd?.statusBadgeTone).toBe("warning")
    expect(nonVnd?.metrics.map((m) => m.valueText)).toEqual(["Chưa có", "Chưa có", "Chưa có", "Chưa có"])
    expect(nonVnd?.explainedSummary.valueText).toBe("Chưa có")
    expect(nonVnd?.caveatLines.join(" ")).toContain("USDC")
    expect(nonVnd?.caveatLines.join(" ")).toContain("3 giao dịch ngoài VND")

    // Banned asset acronyms (e.g. RAM / PII) degrade safely instead of failing the card
    const ramAsset = buildCampaignDossierCardModel(
      baseInput({
        asset: "RAM",
        isNonVndCampaign: true,
      })
    )
    expect(ramAsset).not.toBeNull()
    expect(ramAsset?.metrics[0].subText).toBe("Đơn vị ngoài VND")
    expect(ramAsset?.caveatLines.join(" ")).not.toContain("RAM")

    // Missing disbursedVnd with 100% caller-supplied explained percent never claims 100%
    const missingDisbursed = buildCampaignDossierCardModel(
      baseInput({
        disbursedVnd: null,
        unexplainedOutCount: 0,
        disbursementsExplainedPercent: 100,
      })
    )
    expect(missingDisbursed?.explainedSummary.valueText).toBe("Chưa có")
    expect(missingDisbursed?.explainedSummary.valueText).not.toBe("100%")
  })

  it("shows interim eyebrow and honest reconciliation mismatch caveat", () => {
    const interim = buildCampaignDossierCardModel(
      baseInput({
        isInterim: true,
        organizerVerified: false,
      })
    )
    expect(interim?.eyebrow).toBe("HỒ SƠ MINH BẠCH NĐ 93")
    expect(interim?.statusBadgeText).toBe("Đang cập nhật")

    const mismatch = buildCampaignDossierCardModel(
      baseInput({
        paidVnd: "100000000",
        disbursedVnd: "80000000",
        refundedVnd: "10000000",
        remainingVnd: "5000000", // should be 10000000
      })
    )
    expect(mismatch?.metrics[3].tone).toBe("warning")
    expect(mismatch?.statusBadgeTone).toBe("warning")
    expect(mismatch?.caveatLines.join(" ")).toContain("cần đối chiếu bổ sung")
  })

  it("handles zero-disbursement campaigns honestly as 'Chưa chi' and warns when contradictory unexplained rows exist", () => {
    const cleanZero = buildCampaignDossierCardModel(
      baseInput({
        disbursedVnd: "0",
        explainedOutVnd: "0",
        remainingVnd: "118000000",
        unexplainedOutCount: 0,
        unexplainedOutVnd: "0",
        disbursementsExplainedPercent: null,
      })
    )
    expect(cleanZero?.explainedSummary.valueText).toBe("Chưa chi")
    expect(cleanZero?.explainedSummary.tone).toBe("neutral")

    const contradictory = buildCampaignDossierCardModel(
      baseInput({
        disbursedVnd: "0",
        explainedOutVnd: "0",
        remainingVnd: "118000000",
        unexplainedOutCount: 2,
        unexplainedOutVnd: "500000",
        disbursementsExplainedPercent: null,
      })
    )
    expect(contradictory?.explainedSummary.valueText).toBe("Chưa có")
    expect(contradictory?.explainedSummary.tone).toBe("warning")

    const malformedZero = buildCampaignDossierCardModel(
      baseInput({
        disbursedVnd: "0",
        explainedOutVnd: "0",
        remainingVnd: "118000000",
        unexplainedOutCount: 0,
        unexplainedOutVnd: "abc",
        disbursementsExplainedPercent: null,
      })
    )
    expect(malformedZero?.explainedSummary.valueText).toBe("Chưa có")
    expect(malformedZero?.explainedSummary.tone).toBe("warning")
  })

  it("preserves legitimate organizer acronyms and Vietnamese titles without false positives", () => {
    const binOrg = buildCampaignDossierCardModel(
      baseInput({
        organizerName: "Quỹ Bé BIN",
        organizerVerified: true,
        organizerKindLabel: "Cá nhân",
        campaignTitle: "Xây 4 lớp học vùng cao miễn thuê mặt bằng",
      })
    )
    expect(binOrg).not.toBeNull()
    expect(binOrg?.organizerLabel).toBe("Quỹ Bé BIN (Đã xác minh)")
    expect(binOrg?.statusBadgeText).toBe("Người tổ chức đã xác minh")
    expect(binOrg?.campaignTitle).toBe("Xây 4 lớp học vùng cao miễn thuê mặt bằng")

    const twentyFour = buildCampaignDossierCardModel(
      baseInput({
        campaignTitle: "Xây 24 lớp học ở miền núi bốn mặt đón nắng",
      })
    )
    expect(twentyFour?.campaignTitle).toBe("Xây 24 lớp học ở miền núi bốn mặt đón nắng")

    const datedSlug = buildCampaignDossierCardModel(
      baseInput({
        slug: "trung-thu-05-09-2026-50-suat-qua",
      })
    )
    expect(datedSlug).not.toBeNull()
    expect(datedSlug?.filename).toBe("give-ho-so-nd93-trung-thu-05-09-2026-50-suat-qua.png")
  })

  it("fails closed on invalid, PII-tainted, or GV-tainted slugs and sanitizes unsafe origins", () => {
    expect(buildCampaignDossierCardModel(baseInput({ slug: "INVALID_SLUG" }))).toBeNull()
    expect(buildCampaignDossierCardModel(baseInput({ slug: "quy-0912345678" }))).toBeNull()
    expect(buildCampaignDossierCardModel(baseInput({ slug: "ung-ho-gvabc2345" }))).toBeNull()
    expect(buildCampaignDossierCardFilename("BAD SLUG")).toBe(CAMPAIGN_DOSSIER_CARD_FILENAME_FALLBACK)
    expect(buildCampaignDossierCardFilename("quy-0912345678")).toBe(CAMPAIGN_DOSSIER_CARD_FILENAME_FALLBACK)

    const safeOrigin = buildCampaignDossierCardModel(baseInput({ origin: "https://evil.example.com" }))
    expect(safeOrigin?.canonicalReportUrl).toBe("https://give.vn/chien-dich/xay-truong-ban-may/bao-cao")
  })

  it("enforces Decree 13 zero-PII, zero-GV, and #1208 tax neutrality on raw and ASCII-folded campaign title/organizer text", () => {
    // Raw Vietnamese tax claim
    const rawTax = buildCampaignDossierCardModel(
      baseInput({
        campaignTitle: "Gây quỹ xây trường miễn thuế 20%",
        organizerName: "Quỹ được cấp phép TT 96",
      })
    )
    expect(rawTax?.campaignTitle).toBe(CAMPAIGN_DOSSIER_CARD_DEFAULT_TITLE)
    expect(rawTax?.organizerLabel).toBeNull()

    // ASCII-folded tax claim & NBSP/tab/newline whitespace bypasses
    const foldedTax = buildCampaignDossierCardModel(
      baseInput({
        campaignTitle: "Chien dich khau\ttru\nthue chac chan",
        organizerName: "To chuc chung\u00a0nhan chinh thuc",
      })
    )
    expect(foldedTax?.campaignTitle).toBe(CAMPAIGN_DOSSIER_CARD_DEFAULT_TITLE)
    expect(foldedTax?.organizerLabel).toBeNull()

    const nbspTax = buildCampaignDossierCardModel(
      baseInput({
        campaignTitle: "Gây quỹ miễn\u00a0thuế 20％",
        organizerName: "Quỹ Thông\u00a0tư\n96",
      })
    )
    expect(nbspTax?.campaignTitle).toBe(CAMPAIGN_DOSSIER_CARD_DEFAULT_TITLE)
    expect(nbspTax?.organizerLabel).toBeNull()

    // Full #1208 tax/legal pattern set aligned with csr-certificate-card-canvas
    for (const badTitle of [
      "Hỗ trợ giáo dục giảm thuế",
      "Quỹ ưu đãi thuế cho doanh nghiệp",
      "Chương trình tiết kiệm thuế",
      "Hỗ trợ khấu trừ thuế TNDN",
      "Chứng từ theo 96/2015",
      "Tài trợ khấu trừ CIT",
      "Khấu trừ khi đồng hành",
    ]) {
      const m = buildCampaignDossierCardModel(baseInput({ campaignTitle: badTitle }))
      expect(m?.campaignTitle, badTitle).toBe(CAMPAIGN_DOSSIER_CARD_DEFAULT_TITLE)
    }

    // Mixed-diacritic ASCII evasions (both cross-phrase and intra-phrase) must be caught
    // even when other words have Vietnamese diacritics, while benign accented
    // "miễn thuê" / "hoàn thuê" / "bốn mặt" / "4 lớp học" stay preserved.
    for (const mixedTitle of [
      "Quỹ Bản Mây mien thue",
      "Quỹ Bản Mây miễn thue",
      "Quỹ Bản Mây hoan thuế",
      "Quỹ Bản Mây giảm thue",
      "Quỹ Bản Mây ưu đãi thue",
      "Chiến dịch duoc cap phep",
      "Chiến dịch được cap phep",
      "Quỹ Bản Mây chứng nhận chinh thuc",
      "Quỹ 0% giu ho tien",
      "Quỹ 0% giữ ho tien",
      "Quỹ bon mat",
      "Quỹ bốn mat",
      "Quỹ 4 lớp kiem tra",
    ]) {
      const m = buildCampaignDossierCardModel(baseInput({ campaignTitle: mixedTitle }))
      expect(m?.campaignTitle, mixedTitle).toBe(CAMPAIGN_DOSSIER_CARD_DEFAULT_TITLE)
    }
    const benignMixed = buildCampaignDossierCardModel(
      baseInput({
        campaignTitle: "Quỹ Bản Mây miễn thuê mặt bằng và hoàn thuê rạp",
        organizerName: "Quỹ Cửa Khẩu Xanh",
      })
    )
    expect(benignMixed?.campaignTitle).toBe("Quỹ Bản Mây miễn thuê mặt bằng và hoàn thuê rạp")
    expect(benignMixed?.organizerLabel).toBe("Quỹ Cửa Khẩu Xanh (Đã xác minh)")

    // Reuses SPOOFED_VERIFIED_CLAIM_RE with bounded multi-pass stripping against nested claims
    const spoofed = buildCampaignDossierCardModel(
      baseInput({
        campaignTitle: "Gây quỹ Bản Mây Ðã được xác thực",
        organizerName: "Quỹ Mùa Xuân đã xác minh",
        organizerVerified: false,
      })
    )
    expect(spoofed?.campaignTitle).toBe("Gây quỹ Bản Mây")
    expect(spoofed?.organizerLabel).toBe("Quỹ Mùa Xuân")

    for (const nestedTitle of [
      "Gây quỹ Bản Mây Đã Đã xác minh xác minh",
      "Gây quỹ Bản Mây Đã (Đã xác minh) xác minh",
      "Gây quỹ Bản Mây Đã đã xác minh được xác thực",
      "Gây quỹ Bản Mây ((Đã xác minh))",
    ]) {
      const nested = buildCampaignDossierCardModel(baseInput({ campaignTitle: nestedTitle }))
      expect(nested?.campaignTitle, nestedTitle).toBe("Gây quỹ Bản Mây")
    }

    // "miễn thuê TNDN" fails closed even with accented "thuê"
    const rentTndn = buildCampaignDossierCardModel(baseInput({ campaignTitle: "Quỹ Bản Mây miễn thuê TNDN" }))
    expect(rentTndn?.campaignTitle).toBe(CAMPAIGN_DOSSIER_CARD_DEFAULT_TITLE)

    // PII, GV code, NFD spoofed verified badge, em-dash
    const pii = buildCampaignDossierCardModel(
      baseInput({
        campaignTitle: `Gây quỹ Bản Mây ${"(đã xác minh)".normalize("NFD")} — LH 0912345678 GV234567AB`,
        organizerName: `Nguyễn Văn A ${"(Đã xác minh)".normalize("NFD")} email@example.com`,
        organizerVerified: false,
      })
    )
    expect(pii).not.toBeNull()
    for (const text of allModelTexts(pii!)) {
      const cleaned = text.replaceAll(pii!.canonicalReportUrl, "").replaceAll(pii!.shortReportUrl, "")
      expect(text).not.toContain("\u2014")
      expect(text).not.toContain("0912345678")
      expect(text).not.toContain("email@example.com")
      expect(text).not.toContain("GV234567AB")
      expect(text).not.toContain("(Đã xác minh)")
      expect(detectTextPiiKinds(cleaned)).toEqual([])
      expect(containsGvCode(cleaned)).toBe(false)
    }

    // Allows legitimate bare computed 20% in explainedSummary
    const twentyPct = buildCampaignDossierCardModel(
      baseInput({
        paidVnd: "100000000",
        disbursedVnd: "100000000",
        refundedVnd: "0",
        remainingVnd: "0",
        explainedOutVnd: "20000000",
        unexplainedOutVnd: "80000000",
        unexplainedOutCount: 4,
        disbursementsExplainedPercent: 20,
      })
    )
    expect(twentyPct?.explainedSummary.valueText).toBe("20%")
  })

  it("renders onto a 1080x1080 canvas with zero U+2014 and returns false when 2D context is unavailable", () => {
    const model = buildCampaignDossierCardModel(
      baseInput({
        unexplainedOutCount: 1,
        unexplainedOutVnd: "5000000",
        explainedOutVnd: "75000000",
        disbursementsExplainedPercent: 93,
      })
    )!
    const { canvas, fillTexts } = makeFakeCanvas()
    expect(renderCampaignDossierCardCanvas(canvas, model)).toBe(true)
    expect(canvas.width).toBe(CAMPAIGN_DOSSIER_CARD_SIZE)
    expect(canvas.height).toBe(CAMPAIGN_DOSSIER_CARD_SIZE)

    const drawn = fillTexts.map((entry) => entry.text).join("\n")
    expect(drawn).toContain("120.000.000 ₫")
    expect(drawn).toContain("80.000.000 ₫")
    expect(drawn).toContain("2.000.000 ₫")
    expect(drawn).toContain("38.000.000 ₫")
    expect(drawn).toContain("93%")
    expect(drawn).toContain(CAMPAIGN_DOSSIER_CARD_QR_EYEBROW)
    expect(drawn).not.toContain("\u2014")

    const noCtxCanvas = { width: 0, height: 0, getContext: () => null } as unknown as HTMLCanvasElement
    expect(renderCampaignDossierCardCanvas(noCtxCanvas, model)).toBe(false)
  })

  it("keeps QR module size >= 3px even for max-length 80-char slugs with caveat layout", () => {
    const longSlug = `chien-dich-${"a".repeat(69)}`
    expect(longSlug).toHaveLength(80)
    const model = buildCampaignDossierCardModel(
      baseInput({
        slug: longSlug,
        unexplainedOutCount: 1,
        unexplainedOutVnd: "1000",
        explainedOutVnd: "79999000",
        disbursementsExplainedPercent: 99,
      })
    )!
    expect(model.caveatLines.length).toBeGreaterThan(0)
    const fillRectCalls: [number, number, number, number][] = []
    const ctx = {
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      font: "",
      textAlign: "left",
      textBaseline: "top",
      fillRect: vi.fn((x: number, y: number, w: number, h: number) => fillRectCalls.push([x, y, w, h])),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      measureText: (text: string) => ({ width: text.length * 10 }),
      fillText: vi.fn(),
    }
    const canvas = { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement
    expect(renderCampaignDossierCardCanvas(canvas, model)).toBe(true)
    const qrModules = fillRectCalls.filter(([, , w, h]) => w === h && w >= 1 && w <= 10)
    expect(qrModules.length).toBeGreaterThan(0)
    expect(Math.min(...qrModules.map(([, , w]) => w))).toBeGreaterThanOrEqual(3)
  })

  it("keeps module pure, client-safe, and free of U+2014 em-dashes and forbidden jargon", () => {
    const source = readFileSync(resolve(__dirname, "./campaign-dossier-card-canvas.ts"), "utf8")
    expect(source).not.toMatch(/import\s+["']server-only["']/)
    expect(source).not.toMatch(/from\s+["']node:/)
    expect(source).not.toMatch(/from\s+["']@\/server\//)
    expect(source).not.toMatch(/from\s+["']@\/lib\/supabase["']/)
    expect(source).not.toMatch(/from\s+["']react["']/)
    expect(source).not.toMatch(/from\s+["']ai["']/)
    expect(source).not.toContain("\u2014")
  })
})
