import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it, vi } from "vitest"

import { containsGvCode } from "./give-share-origin"
import {
  buildOrganizerDossierCardFilename,
  buildOrganizerDossierCardModel,
  ORGANIZER_DOSSIER_CARD_DEFAULT_DISPLAY_NAME,
  ORGANIZER_DOSSIER_CARD_FILENAME_FALLBACK,
  ORGANIZER_DOSSIER_CARD_QR_EYEBROW,
  ORGANIZER_DOSSIER_CARD_SIZE,
  renderOrganizerDossierCardCanvas,
  type OrganizerDossierCardInput,
  type OrganizerDossierCardModel,
} from "./organizer-dossier-card-canvas"
import { detectTextPiiKinds } from "./pii-guard"

function baseInput(overrides: Partial<OrganizerDossierCardInput> = {}): OrganizerDossierCardInput {
  return {
    displayName: "Quỹ Bản Mây",
    handle: "quy-ban-may",
    isVerified: true,
    kindLabel: "Tổ chức",
    publicCampaignCount: 2,
    liveCampaignCount: 1,
    completedCampaignCount: 1,
    publishedImpactReportCount: 1,
    totalVerifiedRaisedVnd: 125_000_000,
    totalDisbursedVnd: 80_000_000,
    totalExplainedOutVnd: 80_000_000,
    totalUnexplainedOutCount: 0,
    totalUnexplainedOutVnd: 0,
    disbursementsExplainedPercent: 100,
    excludedNonVndCampaignCount: 0,
    isTruncated: false,
    limit: 1_000,
    latestStatementAt: "2026-12-08T10:30:00.000Z",
    generatedAt: "2026-12-30T10:30:00.000Z",
    origin: "https://give.vn",
    ...overrides,
  }
}

function allModelTexts(model: OrganizerDossierCardModel): string[] {
  return [
    model.displayName,
    model.eyebrow,
    model.statusBadgeText,
    model.metaLine,
    ...model.metrics.flatMap((m) => [m.label, m.valueText, m.subText]),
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

describe("organizer-dossier-card-canvas (Give v117D, DOS/Give#1570)", () => {
  it("builds a complete 1080x1080 live verified scorecard with non-payment QR and zero PII/U+2014", () => {
    const model = buildOrganizerDossierCardModel(baseInput())
    expect(model).not.toBeNull()
    expect(model?.width).toBe(ORGANIZER_DOSSIER_CARD_SIZE)
    expect(model?.height).toBe(ORGANIZER_DOSSIER_CARD_SIZE)
    expect(model?.mode).toBe("live")
    expect(model?.statusBadgeText).toBe("Đã xác minh")
    expect(model?.statusBadgeTone).toBe("brand")
    expect(model?.metrics[0].valueText).toBe("2")
    expect(model?.metrics[1].valueText).toBe("125.000.000 ₫")
    expect(model?.metrics[2].valueText).toBe("80.000.000 ₫")
    expect(model?.metrics[3].valueText).toBe("100%")
    expect(model?.metrics[3].tone).toBe("brand")
    expect(model?.metaLine).toContain("@quy-ban-may")
    expect(model?.metaLine).toContain("Tổ chức")
    expect(model?.metaLine).toContain("1 báo cáo tổng kết")
    expect(model?.metaLine).toContain("08/12/2026")
    expect(model?.canonicalReportUrl).toBe("https://give.vn/u/quy-ban-may/report")
    expect(model?.qrEyebrow).toBe(ORGANIZER_DOSSIER_CARD_QR_EYEBROW)
    expect(model?.qrEyebrow).toContain("KHÔNG PHẢI VIETQR")
    expect(model?.qrCaption).toContain("không phải mã chuyển tiền")
    expect(model?.qr.size).toBeGreaterThan(0)
    expect(model?.filename).toBe("give-ho-so-minh-bach-quy-ban-may.png")
    expect(model?.disclaimerLine).toContain("Give không giữ tiền")
    expect(model?.disclaimerLine).toContain("0% phí nền tảng")
    expect(model?.disclaimerLine).toContain("Nghị định 93/2021/NĐ-CP")

    const joined = allModelTexts(model!).join("\n")
    expect(joined).not.toContain("\u2014")
    expect(detectTextPiiKinds(joined)).toEqual([])
    expect(containsGvCode(joined)).toBe(false)
  })

  it("caps explained percentage at <= 99% whenever unexplained outflows remain or ledger delta exists", () => {
    const byCount = buildOrganizerDossierCardModel(
      baseInput({
        totalDisbursedVnd: 100_000_000,
        totalExplainedOutVnd: 100_000_000,
        totalUnexplainedOutCount: 1,
        totalUnexplainedOutVnd: 0,
        disbursementsExplainedPercent: 100,
      })
    )
    expect(byCount?.metrics[3].valueText).toBe("99%")
    expect(byCount?.metrics[3].tone).toBe("warning")
    expect(byCount?.statusBadgeTone).toBe("warning")
    expect(byCount?.caveatLines.join(" ")).toContain("tối đa 99%")

    const byDelta = buildOrganizerDossierCardModel(
      baseInput({
        totalDisbursedVnd: 100_000_000,
        totalExplainedOutVnd: 99_999_999,
        totalUnexplainedOutCount: 0,
        totalUnexplainedOutVnd: 1,
        disbursementsExplainedPercent: 100,
      })
    )
    expect(byDelta?.metrics[3].valueText).toBe("99%")
    expect(byDelta?.metrics[3].tone).toBe("warning")
  })

  it("discloses isTruncated scan cap and excluded non-VND campaigns honestly", () => {
    const model = buildOrganizerDossierCardModel(
      baseInput({
        publicCampaignCount: 1000,
        isTruncated: true,
        limit: 1000,
        excludedNonVndCampaignCount: 3,
      })
    )
    expect(model?.caveatLines.some((line) => line.includes("1.000 chiến dịch"))).toBe(true)
    expect(model?.caveatLines.some((line) => line.includes("3 chiến dịch dùng đơn vị ngoài VND"))).toBe(true)
  })

  it("never fabricates 0 ₫ or 0% in unavailable, empty, malformed, or all-non-VND states", () => {
    const unavailable = buildOrganizerDossierCardModel(
      baseInput({
        publicCampaignCount: null,
        totalVerifiedRaisedVnd: null,
        totalDisbursedVnd: null,
        disbursementsExplainedPercent: null,
      })
    )
    expect(unavailable?.mode).toBe("unavailable")
    unavailable?.metrics.forEach((m) => {
      expect(m.valueText).toBe("Chưa có")
      expect(m.valueText).not.toContain("0 ₫")
      expect(m.valueText).not.toBe("0%")
    })

    // Minimal omitted optional fields must NOT falsely trigger unexplained warning
    const minimalUnavailable = buildOrganizerDossierCardModel({
      displayName: "Quỹ Bản Mây",
      handle: "quy-ban-may",
      publicCampaignCount: null,
    })
    expect(minimalUnavailable?.mode).toBe("unavailable")
    expect(minimalUnavailable?.statusBadgeText).toBe("Dữ liệu tạm thiếu")
    expect(minimalUnavailable?.statusBadgeTone).toBe("neutral")
    expect(minimalUnavailable?.caveatLines.join(" ")).not.toContain("chưa giải trình")

    const minimalEmpty = buildOrganizerDossierCardModel({
      displayName: "Quỹ Bản Mây",
      handle: "quy-ban-may",
      publicCampaignCount: 0,
    })
    expect(minimalEmpty?.mode).toBe("empty")
    expect(minimalEmpty?.statusBadgeTone).toBe("neutral")
    expect(minimalEmpty?.caveatLines).toEqual([])

    const minimalNonVnd = buildOrganizerDossierCardModel({
      displayName: "Quỹ Bản Mây",
      handle: "quy-ban-may",
      publicCampaignCount: 2,
      excludedNonVndCampaignCount: 2,
    })
    expect(minimalNonVnd?.statusBadgeTone).toBe("neutral")
    expect(minimalNonVnd?.caveatLines.join(" ")).not.toContain("chưa giải trình")

    const empty = buildOrganizerDossierCardModel(
      baseInput({
        publicCampaignCount: 0,
        liveCampaignCount: 0,
        completedCampaignCount: 0,
        totalVerifiedRaisedVnd: 0,
        totalDisbursedVnd: 0,
        disbursementsExplainedPercent: null,
      })
    )
    expect(empty?.mode).toBe("empty")
    expect(empty?.metrics[0].valueText).toBe("0")
    expect(empty?.metrics[1].valueText).toBe("Chưa có")
    expect(empty?.metrics[2].valueText).toBe("Chưa có")
    expect(empty?.metrics[3].valueText).toBe("Chưa có")

    const malformed = buildOrganizerDossierCardModel(
      baseInput({
        totalVerifiedRaisedVnd: "-100",
        totalDisbursedVnd: "invalid",
        disbursementsExplainedPercent: 50,
      })
    )
    expect(malformed?.metrics[1].valueText).toBe("Chưa có")
    expect(malformed?.metrics[2].valueText).toBe("Chưa có")
    expect(malformed?.metrics[3].valueText).toBe("Chưa có")

    const allNonVnd = buildOrganizerDossierCardModel(
      baseInput({
        publicCampaignCount: 2,
        excludedNonVndCampaignCount: 2,
        totalVerifiedRaisedVnd: 0,
        totalDisbursedVnd: 0,
        disbursementsExplainedPercent: 0,
      })
    )
    expect(allNonVnd?.metrics[1].valueText).toBe("Chưa có")
    expect(allNonVnd?.metrics[2].valueText).toBe("Chưa có")
    expect(allNonVnd?.metrics[3].valueText).toBe("Chưa có")

    const allMissingTotals = buildOrganizerDossierCardModel(
      baseInput({
        publicCampaignCount: 2,
        missingTotalsCampaignCount: 2,
        totalVerifiedRaisedVnd: 0,
        totalDisbursedVnd: 0,
        disbursementsExplainedPercent: null,
      })
    )
    expect(allMissingTotals?.metrics[1].valueText).toBe("Chưa có")
    expect(allMissingTotals?.metrics[2].valueText).toBe("Chưa có")
    expect(allMissingTotals?.metrics[3].valueText).toBe("Chưa có")
    expect(allMissingTotals?.caveatLines.join(" ")).toContain("2 chiến dịch chưa có dữ liệu sổ cái VND")

    const partialMissingTotals = buildOrganizerDossierCardModel(
      baseInput({
        publicCampaignCount: 3,
        missingTotalsCampaignCount: 1,
      })
    )
    expect(partialMissingTotals?.metrics[1].valueText).toBe("125.000.000 ₫")
    expect(partialMissingTotals?.caveatLines.join(" ")).toContain("chưa gồm 1 chiến dịch thiếu dữ liệu sổ cái")

    const zeroInflowLive = buildOrganizerDossierCardModel(
      baseInput({
        publicCampaignCount: 1,
        totalVerifiedRaisedVnd: 0,
        totalDisbursedVnd: 0,
        disbursementsExplainedPercent: null,
      })
    )
    expect(zeroInflowLive?.metrics[1].valueText).toBe("0 ₫")
    expect(zeroInflowLive?.metrics[1].tone).toBe("neutral")
  })

  it("preserves ordinary Vietnamese organizer names and valid handles containing ram, bin, or gemini-", () => {
    const trangRam = buildOrganizerDossierCardModel(
      baseInput({ displayName: "Quỹ Trăng Rằm", handle: "quy-trang-ram" })
    )
    expect(trangRam).not.toBeNull()
    expect(trangRam?.displayName).toBe("Quỹ Trăng Rằm")
    expect(trangRam?.filename).toBe("give-ho-so-minh-bach-quy-trang-ram.png")
    expect(buildOrganizerDossierCardFilename("quy-trang-ram")).toBe("give-ho-so-minh-bach-quy-trang-ram.png")

    const beBin = buildOrganizerDossierCardModel(baseInput({ displayName: "Quỹ Bé Bin", handle: "quy-be-bin" }))
    expect(beBin).not.toBeNull()
    expect(beBin?.displayName).toBe("Quỹ Bé Bin")
    expect(beBin?.filename).toBe("give-ho-so-minh-bach-quy-be-bin.png")

    const geminiFund = buildOrganizerDossierCardModel(baseInput({ displayName: "Quỹ Gemini", handle: "gemini-fund" }))
    expect(geminiFund).not.toBeNull()
    expect(geminiFund?.filename).toBe("give-ho-so-minh-bach-gemini-fund.png")
  })

  it("allows legitimate 20% explained ratio without tripping tax-saving guard", () => {
    const model = buildOrganizerDossierCardModel(
      baseInput({
        totalDisbursedVnd: 100_000_000,
        totalExplainedOutVnd: 20_000_000,
        totalUnexplainedOutCount: 2,
        totalUnexplainedOutVnd: 80_000_000,
        disbursementsExplainedPercent: 20,
      })
    )
    expect(model?.metrics[3].valueText).toBe("20%")
    expect(model?.metrics[3].tone).toBe("warning")
  })

  it("fails closed on invalid, reserved, whitespace, PII, or GV-coded handles", () => {
    for (const badHandle of [
      "",
      "ab",
      "admin",
      " quy-ban-may ",
      "bad--slug",
      "quy-0909888777",
      "gv2345678",
      "gv-demo-204",
    ]) {
      expect(buildOrganizerDossierCardModel(baseInput({ handle: badHandle }))).toBeNull()
      expect(buildOrganizerDossierCardFilename(badHandle)).toBe(ORGANIZER_DOSSIER_CARD_FILENAME_FALLBACK)
    }
  })

  it("screens PII, GV codes, spoofed verified claims, #1208 phrases, and U+2014 from displayName and origin", () => {
    const tainted = buildOrganizerDossierCardModel(
      baseInput({
        displayName: "Quỹ Bản Mây 0909888777 secret@example.vn GV2345678 (Đã xác minh) — Hà Nội",
        isVerified: false,
        kindLabel: "Đơn vị 0909888777",
        origin: "https://evil.example.com",
      })
    )
    expect(tainted).not.toBeNull()
    expect(tainted?.canonicalReportUrl).toBe("https://give.vn/u/quy-ban-may/report")
    expect(tainted?.statusBadgeText).toBe("Hồ sơ công khai")
    expect(tainted?.metaLine).not.toContain("0909888777")
    const joined = allModelTexts(tainted!).join("\n")
    expect(joined).not.toContain("0909888777")
    expect(joined).not.toContain("secret@example.vn")
    expect(joined).not.toContain("GV2345678")
    expect(joined).not.toContain("Đã xác minh")
    expect(joined).not.toContain("\u2014")
    expect(detectTextPiiKinds(joined)).toEqual([])
    expect(containsGvCode(joined)).toBe(false)

    const onlyPii = buildOrganizerDossierCardModel(baseInput({ displayName: "0909888777 GV2345678" }))
    expect(onlyPii?.displayName).toBe(ORGANIZER_DOSSIER_CARD_DEFAULT_DISPLAY_NAME)

    const taxSpoof = buildOrganizerDossierCardModel(baseInput({ displayName: "Quỹ Miễn Thuế TT 96/2015" }))
    expect(taxSpoof?.displayName).toBe(ORGANIZER_DOSSIER_CARD_DEFAULT_DISPLAY_NAME)
  })

  it("renders onto a 1080x1080 canvas cleanly with zero network calls and handles missing 2D context", () => {
    const model = buildOrganizerDossierCardModel(
      baseInput({
        totalUnexplainedOutCount: 1,
        totalUnexplainedOutVnd: 10_000_000,
        disbursementsExplainedPercent: 87,
        isTruncated: true,
        excludedNonVndCampaignCount: 1,
      })
    )!
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    const { canvas, fillTexts } = makeFakeCanvas()
    expect(renderOrganizerDossierCardCanvas(canvas, model)).toBe(true)
    expect(canvas.width).toBe(1080)
    expect(canvas.height).toBe(1080)
    const drawn = fillTexts.map((entry) => entry.text).join("\n")
    expect(drawn).toContain("Quỹ Bản Mây")
    expect(drawn).toContain("125.000.000 ₫")
    expect(drawn).toContain("87%")
    expect(drawn).toContain("KHÔNG PHẢI VIETQR")
    expect(drawn).not.toContain("\u2014")
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()

    const noCtxCanvas = { width: 0, height: 0, getContext: () => null } as unknown as HTMLCanvasElement
    expect(renderOrganizerDossierCardCanvas(noCtxCanvas, model)).toBe(false)

    // 4+ simultaneous caveats emit an explicit overflow line instead of silently dropping disclosures
    const manyCaveats = buildOrganizerDossierCardModel(
      baseInput({
        publicCampaignCount: 1000,
        totalUnexplainedOutCount: 1,
        totalUnexplainedOutVnd: 10_000_000,
        disbursementsExplainedPercent: 87,
        isTruncated: true,
        missingTotalsCampaignCount: 2,
        excludedNonVndCampaignCount: 1,
        totalVerifiedRaisedVnd: "bad",
      })
    )!
    expect(manyCaveats.caveatLines.length).toBeGreaterThanOrEqual(4)
    const overflowDraw = makeFakeCanvas()
    expect(renderOrganizerDossierCardCanvas(overflowDraw.canvas, manyCaveats)).toBe(true)
    const overflowText = overflowDraw.fillTexts.map((entry) => entry.text).join("\n")
    expect(overflowText).toContain("lưu ý phạm vi khác")
  })

  it("stays strictly pure and free of U+2014 em-dashes in source", () => {
    const source = readFileSync(resolve(__dirname, "./organizer-dossier-card-canvas.ts"), "utf8")
    expect(source).not.toContain("\u2014")
    expect(source).not.toMatch(/["']server-only["']/)
    expect(source).not.toContain("@/lib/supabase")
  })
})
