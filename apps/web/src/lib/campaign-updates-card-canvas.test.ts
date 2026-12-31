import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it, vi } from "vitest"

import {
  buildCampaignUpdatesCardFilename,
  buildCampaignUpdatesCardModel,
  CAMPAIGN_UPDATES_CARD_DEFAULT_TITLE,
  CAMPAIGN_UPDATES_CARD_FILENAME_FALLBACK,
  CAMPAIGN_UPDATES_CARD_QR_CAPTION,
  CAMPAIGN_UPDATES_CARD_QR_EYEBROW,
  CAMPAIGN_UPDATES_CARD_SIZE,
  renderCampaignUpdatesCardCanvas,
  type CampaignUpdatesCardInput,
  type CampaignUpdatesCardModel,
} from "./campaign-updates-card-canvas"
import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"

function baseInput(overrides: Partial<CampaignUpdatesCardInput> = {}): CampaignUpdatesCardInput {
  return {
    campaignTitle: "Xây trường Bản Mây",
    slug: "xay-truong-ban-may",
    campaignType: "give",
    statusLabel: "Đang gây quỹ",
    isPrelaunch: false,
    organizerName: "Quỹ Ánh Sáng Vùng Cao",
    organizerVerified: true,
    organizerKindLabel: "Tổ chức gây quỹ",
    moneyStatus: "available",
    asset: "VND",
    goalAmount: 100_000_000,
    raisedVnd: 60_000_000,
    goalProgressPercent: 60,
    disbursedVnd: 30_000_000,
    supportersCount: 118,
    evidenceCount: 6,
    unexplainedOutCount: 0,
    lastStatementAtText: "16/11/2026",
    startsAtText: "01/10/2026",
    endsAtText: "31/01/2027",
    milestoneTotalCount: 3,
    milestoneReachedCount: 1,
    milestoneDisbursedCount: 1,
    nextMilestoneTitle: "Lợp mái và bàn ghế",
    nextMilestoneFundingPercent: 60,
    publishedUpdatesCount: 8,
    latestPublishedAtText: "15/11/2026",
    origin: "https://give.vn",
    ...overrides,
  }
}

function collectModelStrings(model: CampaignUpdatesCardModel): string[] {
  return [
    model.campaignTitle,
    ...(model.organizerLabel ? [model.organizerLabel] : []),
    model.eyebrow,
    model.statusBadgeText,
    model.metaLine,
    model.headlineLabel,
    model.headlineValueText,
    ...(model.headlinePercentText ? [model.headlinePercentText] : []),
    model.headlineSubText,
    ...model.metrics.flatMap((m) => [m.label, m.valueText, m.subText]),
    ...(model.nextMilestoneLine ? [model.nextMilestoneLine] : []),
    ...(model.nextMilestonePercentText ? [model.nextMilestonePercentText] : []),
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

function makeMockCanvas() {
  const fillTexts: string[] = []
  const ctx = {
    font: "",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    textAlign: "left",
    textBaseline: "top",
    measureText: (text: string) => ({ width: text.length * 8 }),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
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

describe("campaign-updates-card-canvas (Give v119E, DOS/Give#1592)", () => {
  it("stays purely client-safe with zero server-only, Node, Supabase, React, or AI imports", () => {
    const src = readFileSync(resolve(__dirname, "./campaign-updates-card-canvas.ts"), "utf8")
    expect(src).not.toMatch(/from\s+["'](?:server-only|node:|@supabase\/|react|ai|@ai-sdk)/)
    expect(src).not.toMatch(/\b(?:fetch|XMLHttpRequest|WebSocket)\s*\(|\b(?:localStorage|sessionStorage)\s*\./)
    expect(src).toContain("SPOOFED_VERIFIED_CLAIM_RE")
    expect(src).not.toContain("\u2014")
  })

  it("builds a live VND campaign progress & milestone model with explicit non-VietQR verification QR", () => {
    const model = buildCampaignUpdatesCardModel(baseInput())
    expect(model).not.toBeNull()
    expect(model!.width).toBe(CAMPAIGN_UPDATES_CARD_SIZE)
    expect(model!.height).toBe(CAMPAIGN_UPDATES_CARD_SIZE)
    expect(model!.moneyStatus).toBe("available")
    expect(model!.isPrelaunch).toBe(false)
    expect(model!.isNonVnd).toBe(false)
    expect(model!.progressPercent).toBe(60)
    expect(model!.headlinePercentText).toBe("60%")
    expect(model!.headlineValueText).toContain("60.000.000")
    expect(model!.headlineSubText).toContain("100.000.000")
    expect(model!.statusBadgeText).toBe("Đang gây quỹ")
    expect(model!.metrics[0].valueText).toBe("118")
    expect(model!.metrics[1].valueText).toContain("30.000.000")
    expect(model!.metrics[1].subText).toContain("6 chứng từ công khai")
    expect(model!.metrics[2].valueText).toBe("1 / 3")
    expect(model!.metrics[2].subText).toContain("1 mốc đã giải ngân")
    expect(model!.metrics[3].valueText).toBe("8")
    expect(model!.nextMilestoneLine).toBe("Mốc kế tiếp: Lợp mái và bàn ghế")
    expect(model!.nextMilestonePercentText).toBe("60%")
    expect(model!.canonicalUpdatesUrl).toBe("https://give.vn/chien-dich/xay-truong-ban-may/cap-nhat")
    expect(model!.qrEyebrow).toBe(CAMPAIGN_UPDATES_CARD_QR_EYEBROW)
    expect(model!.qrEyebrow).toContain("KHÔNG PHẢI VIETQR")
    expect(model!.qrCaption).toBe(CAMPAIGN_UPDATES_CARD_QR_CAPTION)
    expect(model!.filename).toBe("give-tien-do-xay-truong-ban-may.png")

    for (const s of collectModelStrings(model!)) {
      expect(s).not.toContain("\u2014")
      expect(detectTextPiiKinds(s)).toEqual([])
      expect(containsGvCode(s)).toBe(false)
    }
  })

  it("handles back (creative project) terminology and settling status cleanly", () => {
    const model = buildCampaignUpdatesCardModel(
      baseInput({
        campaignType: "back",
        statusLabel: "Đang tất toán",
        milestoneTotalCount: 0,
        milestoneReachedCount: null,
        nextMilestoneTitle: null,
      })
    )
    expect(model).not.toBeNull()
    expect(model!.eyebrow).toBe("HÀNH TRÌNH & CẬP NHẬT DỰ ÁN")
    expect(model!.statusBadgeText).toBe("Đang tất toán")
    expect(model!.headlineLabel).toContain("CAM KẾT")
    expect(model!.metrics[0].label).toBe("NGƯỜI ĐỒNG HÀNH")
    expect(model!.metrics[2].valueText).toBe("Không đặt mốc")
    expect(model!.nextMilestoneLine).toBeNull()
  })

  it("does not trigger false-positive #1208 block when legitimate computed progress is 20%", () => {
    const model = buildCampaignUpdatesCardModel(
      baseInput({
        goalAmount: 100_000_000,
        raisedVnd: 20_000_000,
        goalProgressPercent: 20,
        nextMilestoneFundingPercent: 20,
      })
    )
    expect(model).not.toBeNull()
    expect(model!.progressPercent).toBe(20)
    expect(model!.headlinePercentText).toBe("20%")
    expect(model!.nextMilestonePercentText).toBe("20%")
  })

  it("caps progressPercent against exact BigInt raised/goal so caller cannot spoof 100%", () => {
    const model = buildCampaignUpdatesCardModel(
      baseInput({
        goalAmount: 100_000_000,
        raisedVnd: 45_000_000,
        goalProgressPercent: 100,
      })
    )
    expect(model).not.toBeNull()
    expect(model!.progressPercent).toBe(45)
    expect(model!.headlinePercentText).toBe("45%")
  })

  it("strictly masks raised/disbursed/supporters/milestone progress on pre-launch campaigns", () => {
    const model = buildCampaignUpdatesCardModel(
      baseInput({
        isPrelaunch: true,
        moneyStatus: "prelaunch",
        statusLabel: "Đã duyệt, chờ mở",
        raisedVnd: 99_000_000,
        disbursedVnd: 50_000_000,
        supportersCount: 999,
        goalProgressPercent: 99,
        milestoneReachedCount: 2,
        milestoneDisbursedCount: 1,
      })
    )
    expect(model).not.toBeNull()
    expect(model!.isPrelaunch).toBe(true)
    expect(model!.moneyStatus).toBe("prelaunch")
    expect(model!.statusBadgeText).toBe("Sắp ra mắt")
    expect(model!.progressPercent).toBeNull()
    expect(model!.headlinePercentText).toBeNull()
    expect(model!.headlineLabel).toContain("SẮP RA MẮT")
    expect(model!.headlineValueText).toContain("100.000.000")
    expect(model!.headlineSubText).toContain("Dự kiến mở 01/10/2026")
    expect(model!.metrics[0].valueText).toBe("Chưa mở")
    expect(model!.metrics[1].valueText).toBe("Chưa mở")
    expect(model!.metrics[2].valueText).toBe("3 mốc")
    expect(model!.nextMilestoneLine).toBeNull()

    const joined = collectModelStrings(model!).join(" ")
    expect(joined).not.toContain("99.000.000")
    expect(joined).not.toContain("50.000.000")
    expect(joined).not.toContain("999")
    expect(joined).not.toContain("99%")
  })

  it("handles non-VND campaigns honestly without labeling targets as VND or fabricating %", () => {
    const model = buildCampaignUpdatesCardModel(
      baseInput({
        moneyStatus: "non_vnd",
        asset: "USD",
        goalAmount: 10_000,
        raisedVnd: 5_000,
        goalProgressPercent: 50,
        disbursedVnd: 2_000,
        milestoneReachedCount: 1,
      })
    )
    expect(model).not.toBeNull()
    expect(model!.isNonVnd).toBe(true)
    expect(model!.statusBadgeText).toBe("Ngoài VND")
    expect(model!.progressPercent).toBeNull()
    expect(model!.headlinePercentText).toBeNull()
    expect(model!.headlineValueText).toBe("10.000 USD")
    expect(model!.headlineValueText).not.toContain("₫")
    expect(model!.metrics[0].valueText).toBe("Xem gốc")
    expect(model!.metrics[1].valueText).toBe("Xem gốc")
    expect(model!.metrics[2].valueText).toBe("3 mốc")
    expect(model!.nextMilestoneLine).toBeNull()
    expect(model!.caveatLines[0]).toContain("USD")
  })

  it("handles unavailable money totals without fabricating 0 VND or 0%", () => {
    const model = buildCampaignUpdatesCardModel(
      baseInput({
        moneyStatus: "unavailable",
        raisedVnd: null,
        disbursedVnd: null,
        supportersCount: null,
        milestoneReachedCount: null,
      })
    )
    expect(model).not.toBeNull()
    expect(model!.moneyStatus).toBe("unavailable")
    expect(model!.statusBadgeText).toBe("Đang cập nhật")
    expect(model!.progressPercent).toBeNull()
    expect(model!.headlinePercentText).toBeNull()
    expect(model!.metrics[0].valueText).toBe("Chưa có")
    expect(model!.metrics[1].valueText).toBe("Chưa có")
    expect(model!.caveatLines[0]).toContain("tạm ẩn thanh tiến độ")
  })

  it("surfaces unexplained outflows warning caveat when unexplainedOutCount > 0", () => {
    const model = buildCampaignUpdatesCardModel(baseInput({ unexplainedOutCount: 2 }))
    expect(model).not.toBeNull()
    expect(model!.statusBadgeText).toBe("Cần đối chiếu")
    expect(model!.statusBadgeTone).toBe("warning")
    expect(model!.caveatLines[0]).toContain("2 khoản chi chưa giải trình")
  })

  it("strips spoofed verification claims via SPOOFED_VERIFIED_CLAIM_RE, blocks #1208 claims, and rejects PII/GV slugs", () => {
    // Malformed / PII / GV slugs fail closed
    expect(buildCampaignUpdatesCardModel(baseInput({ slug: "INVALID_SLUG" }))).toBeNull()
    expect(buildCampaignUpdatesCardModel(baseInput({ slug: "quy-0912345678" }))).toBeNull()
    expect(buildCampaignUpdatesCardModel(baseInput({ slug: "gv2abcdef-test" }))).toBeNull()
    expect(buildCampaignUpdatesCardFilename("INVALID")).toBe(CAMPAIGN_UPDATES_CARD_FILENAME_FALLBACK)

    // Spoofed verified claims stripped from title, organizer, and next milestone
    const spoofed = buildCampaignUpdatesCardModel(
      baseInput({
        campaignTitle: "Áo ấm vùng cao (Đã xác minh) — đợt 1",
        organizerName: "Nhóm Tình Nguyện (Ðã xác-minh)",
        organizerVerified: false,
        nextMilestoneTitle: "Mua áo (Đã được xác thực)",
      })
    )
    expect(spoofed).not.toBeNull()
    expect(spoofed!.campaignTitle).toBe("Áo ấm vùng cao - đợt 1")
    expect(spoofed!.organizerLabel).toBe("Nhóm Tình Nguyện")
    expect(spoofed!.nextMilestoneLine).toBe("Mốc kế tiếp: Mua áo")

    // #1208 tax/legal claims replaced with safe default title and dropped from organizer/milestone
    const legal = buildCampaignUpdatesCardModel(
      baseInput({
        campaignTitle: "Ủng hộ miễn thuế TT 96/2015",
        organizerName: "Quỹ khấu trừ thuế chắc chắn",
        nextMilestoneTitle: "Hoàn thuế 20%",
      })
    )
    expect(legal).not.toBeNull()
    expect(legal!.campaignTitle).toBe(CAMPAIGN_UPDATES_CARD_DEFAULT_TITLE)
    expect(legal!.organizerLabel).toBeNull()
    expect(legal!.nextMilestoneLine).toBeNull()

    // Non-allowlisted origin canonicalizes to https://give.vn
    const badOrigin = buildCampaignUpdatesCardModel(baseInput({ origin: "https://evil.example.com" }))
    expect(badOrigin!.canonicalUpdatesUrl).toBe("https://give.vn/chien-dich/xay-truong-ban-may/cap-nhat")
  })

  it("renders onto a 1080x1080 HTMLCanvasElement with zero U+2014 and returns false when context is missing", () => {
    const model = buildCampaignUpdatesCardModel(
      baseInput({
        campaignTitle: "Tiêu đề dài hai dòng để kiểm tra bố cục không chồng lấn giữa mốc kế tiếp và cảnh báo",
        unexplainedOutCount: 1,
      })
    )!
    const { canvas, ctx, fillTexts } = makeMockCanvas()
    expect(renderCampaignUpdatesCardCanvas(canvas, model)).toBe(true)
    expect(canvas.width).toBe(1080)
    expect(canvas.height).toBe(1080)
    expect(ctx.fillRect).toHaveBeenCalled()
    expect(fillTexts.some((t) => t.includes("KHÔNG PHẢI VIETQR"))).toBe(true)
    expect(fillTexts.some((t) => t.includes("Mốc kế tiếp"))).toBe(true)
    expect(fillTexts.some((t) => t.includes("chưa giải trình"))).toBe(true)
    for (const t of fillTexts) {
      expect(t).not.toContain("\u2014")
    }

    const noCtxCanvas = {
      width: 0,
      height: 0,
      getContext: () => null,
    } as unknown as HTMLCanvasElement
    expect(renderCampaignUpdatesCardCanvas(noCtxCanvas, model)).toBe(false)
  })

  it("covers review honesty and security edge cases (failed status, funding-only milestones, degraded money, mixed diacritics, Eth, quote-split truncation, TT96 asset, subdomain/slug guard, malformed unexplained count)", () => {
    // failed status preserves honest label & neutral tone
    const failed = buildCampaignUpdatesCardModel(baseInput({ campaignType: "back", statusLabel: "Không đạt mục tiêu" }))
    expect(failed?.statusBadgeText).toBe("Không đạt mục tiêu")
    expect(failed?.statusBadgeTone).toBe("neutral")

    // cancelled status preserved honestly with neutral tone
    const cancelled = buildCampaignUpdatesCardModel(baseInput({ statusLabel: "Đã hủy" }))
    expect(cancelled?.statusBadgeText).toBe("Đã hủy")
    expect(cancelled?.statusBadgeTone).toBe("neutral")

    // reached === total with milestoneDisbursedCount 0 or null uses funding wording, never "hoàn thành"
    for (const disbursedCount of [0, null]) {
      const fundedOnly = buildCampaignUpdatesCardModel(
        baseInput({ milestoneTotalCount: 3, milestoneReachedCount: 3, milestoneDisbursedCount: disbursedCount })
      )
      expect(fundedOnly?.metrics[2].subText).toBe("Đã đạt ngưỡng gây quỹ mọi mốc")
      expect(fundedOnly?.metrics[2].subText).not.toContain("hoàn thành")
    }

    // moneyStatus: "available" with raisedVnd: null degrades to unavailable AND hides milestoneReached/Disbursed
    const degraded = buildCampaignUpdatesCardModel(
      baseInput({
        moneyStatus: "available",
        raisedVnd: null,
        milestoneTotalCount: 3,
        milestoneReachedCount: 2,
        milestoneDisbursedCount: 1,
      })
    )
    expect(degraded?.moneyStatus).toBe("unavailable")
    expect(degraded?.metrics[2].valueText).toBe("3 mốc")
    expect(degraded?.metrics[2].valueText).not.toContain("2 / 3")
    expect(degraded?.metrics[2].subText).toBe("Chưa tải đủ tiến độ mở khóa")

    // disbursedVnd: 0 with unexplainedOutCount > 0 never says "Chưa phát sinh khoản chi"
    const zeroDisbursedWarning = buildCampaignUpdatesCardModel(
      baseInput({ disbursedVnd: 0, evidenceCount: 0, unexplainedOutCount: 1 })
    )
    expect(zeroDisbursedWarning?.metrics[1].subText).toBe("Cần đối chiếu khoản chi")
    expect(zeroDisbursedWarning?.metrics[1].tone).toBe("warning")

    // malformed unexplainedOutCount triggers honest warning instead of defaulting to 0
    const malformedUnexplained = buildCampaignUpdatesCardModel(baseInput({ unexplainedOutCount: null }))
    expect(malformedUnexplained?.statusBadgeText).toBe("Cần đối chiếu")
    expect(malformedUnexplained?.statusBadgeTone).toBe("warning")
    expect(malformedUnexplained?.caveatLines[0]).toContain("chưa xác định đủ số khoản chi chưa giải trình")

    // mixed-diacritic ASCII #1208 / jargon & Latin Eth (Ð) homoglyph
    expect(
      buildCampaignUpdatesCardModel(baseInput({ campaignTitle: "Ủng hộ mien thue cho trẻ em" }))?.campaignTitle
    ).toBe(CAMPAIGN_UPDATES_CARD_DEFAULT_TITLE)
    expect(buildCampaignUpdatesCardModel(baseInput({ campaignTitle: "Dự án bon mat" }))?.campaignTitle).toBe(
      CAMPAIGN_UPDATES_CARD_DEFAULT_TITLE
    )
    expect(
      buildCampaignUpdatesCardModel(baseInput({ campaignTitle: "Quỹ Ðã được duyệt pháp lý" }))?.campaignTitle
    ).toBe(CAMPAIGN_UPDATES_CARD_DEFAULT_TITLE)

    // quote-split spoofed verified claim near 72-char milestone cap never leaks "(Đã xác…"
    const quoteSplit = buildCampaignUpdatesCardModel(
      baseInput({
        nextMilestoneTitle: 'Hoàn thiện mái tôn phòng học điểm trường Bản Mây đợt hai số một (Đ"ã" xác minh)',
      })
    )
    expect(quoteSplit?.nextMilestoneLine).not.toContain("Đã xác")
    expect(quoteSplit?.nextMilestoneLine).not.toContain("xác minh")

    // non-VND unsafe asset "TT96" degrades instead of returning null
    const tt96Asset = buildCampaignUpdatesCardModel(
      baseInput({ moneyStatus: "non_vnd", asset: "TT96", goalAmount: 100 })
    )
    expect(tt96Asset).not.toBeNull()
    expect(tt96Asset?.headlineValueText).toBe("Đơn vị ngoài VND")

    // hyphenated #1208 slug fails closed; unsafe subdomain origin falls back to https://give.vn
    expect(buildCampaignUpdatesCardModel(baseInput({ slug: "quy-mien-thue-cho-tre" }))).toBeNull()
    const badSubdomain = buildCampaignUpdatesCardModel(baseInput({ origin: "https://tt96.give.vn" }))
    expect(badSubdomain?.canonicalUpdatesUrl).toBe("https://give.vn/chien-dich/xay-truong-ban-may/cap-nhat")

    // goalAmount: 0 omits percent and still renders cleanly; nextMilestone 100% renders "100% mục tiêu mốc"
    const zeroGoal = buildCampaignUpdatesCardModel(baseInput({ goalAmount: 0, nextMilestoneFundingPercent: 100 }))
    expect(zeroGoal?.progressPercent).toBeNull()
    expect(zeroGoal?.headlinePercentText).toBeNull()
    const { canvas, fillTexts } = makeMockCanvas()
    expect(renderCampaignUpdatesCardCanvas(canvas, zeroGoal!)).toBe(true)
    expect(fillTexts.some((t) => t === "100% mục tiêu mốc")).toBe(true)

    // back campaign with milestones never attributes unpaid pledges to bank statements ("sao kê")
    const backWithMilestones = buildCampaignUpdatesCardModel(
      baseInput({
        campaignType: "back",
        goalAmount: 0,
        lastStatementAtText: null,
        milestoneTotalCount: 3,
        milestoneReachedCount: 1,
        milestoneDisbursedCount: 0,
      })
    )
    expect(backWithMilestones?.headlineSubText).not.toContain("sao kê")
    expect(backWithMilestones?.headlineSubText).toContain("chưa phải tiền đã nhận")
    expect(backWithMilestones?.metrics[2].subText).toBe("Tính theo tổng cam kết")
    expect(backWithMilestones?.metrics[2].subText).not.toContain("sao kê")
    expect(backWithMilestones?.disclaimerLine).toContain("chưa phải tiền đã nhận")
    expect(backWithMilestones?.disclaimerLine).toContain("khoản giải ngân lấy từ sao kê công khai")

    // failed campaign with unexplained outflow keeps lifecycle status visible in metaLine
    const failedWithWarning = buildCampaignUpdatesCardModel(
      baseInput({
        campaignType: "back",
        statusLabel: "Không đạt mục tiêu",
        unexplainedOutCount: 1,
      })
    )
    expect(failedWithWarning?.statusBadgeText).toBe("Cần đối chiếu")
    expect(failedWithWarning?.statusBadgeTone).toBe("warning")
    expect(failedWithWarning?.metaLine).toContain("Không đạt mục tiêu")
  })

  it("matches dossier card #1208/jargon guards, disambiguates rent slugs via accented title, honors displayOptions, and uses pledge copy for back headline (DOS/Give#1600)", () => {
    // Full dossier-parity #1208 & mixed-diacritic evasion blocking
    for (const badTitle of [
      "Hỗ trợ giảm thuế",
      "Quỹ giảm thue",
      "Quỹ thuế TNDN",
      "Quỹ miễn thuê TNDN",
      "Chương trình 96/2015",
      "Hỗ trợ khấu trừ CIT",
      "Tài trợ khấu trừ thuế",
      "Quỹ tiết kiệm thuế",
      "Quỹ ưu đãi thuế",
      "Ủng hộ miễn thue",
      "Dự án bốn mat",
    ]) {
      const m = buildCampaignUpdatesCardModel(baseInput({ campaignTitle: badTitle }))
      expect(m?.campaignTitle, badTitle).toBe(CAMPAIGN_UPDATES_CARD_DEFAULT_TITLE)
    }

    // Benign accented "miễn thuê" / "hoàn thuê" / "bốn mặt" preserved
    for (const goodTitle of ["Hỗ trợ miễn thuê mặt bằng", "Hoàn thuê rạp cộng đồng", "Lớp học bốn mặt đón nắng"]) {
      const m = buildCampaignUpdatesCardModel(baseInput({ campaignTitle: goodTitle }))
      expect(m?.campaignTitle, goodTitle).toBe(goodTitle)
    }

    // Ambiguous de-hyphenated slug "ho-tro-mien-thue-mat-bang" allowed when accented title confirms rent
    const rentSlugModel = buildCampaignUpdatesCardModel(
      baseInput({
        slug: "ho-tro-mien-thue-mat-bang",
        campaignTitle: "Hỗ trợ miễn thuê mặt bằng cho sinh viên",
      })
    )
    expect(rentSlugModel).not.toBeNull()
    expect(rentSlugModel?.slug).toBe("ho-tro-mien-thue-mat-bang")
    expect(rentSlugModel?.filename).toBe("give-tien-do-ho-tro-mien-thue-mat-bang.png")

    // Unambiguous tax slug still rejected even with benign rent title
    expect(
      buildCampaignUpdatesCardModel(
        baseInput({
          slug: "ho-tro-mien-thue-tt-96",
          campaignTitle: "Hỗ trợ miễn thuê mặt bằng",
        })
      )
    ).toBeNull()
    expect(
      buildCampaignUpdatesCardModel(
        baseInput({
          slug: "ho-tro-mien-thue-tndn",
          campaignTitle: "Hỗ trợ miễn thuê mặt bằng",
        })
      )
    ).toBeNull()
    expect(
      buildCampaignUpdatesCardModel(
        baseInput({
          slug: "ho-tro-mien-thue-mat-bang",
          campaignTitle: "Hỗ trợ miễn thuế mặt bằng",
        })
      )
    ).toBeNull()

    // Honors displayOptions.progress_bar: false & displayOptions.backers_count: false
    const hiddenOpts = buildCampaignUpdatesCardModel(
      baseInput({
        displayOptions: { progress_bar: false, backers_count: false },
      })
    )
    expect(hiddenOpts).not.toBeNull()
    expect(hiddenOpts?.progressPercent).toBeNull()
    expect(hiddenOpts?.headlinePercentText).toBeNull()
    expect(hiddenOpts?.nextMilestoneLine).toBe("Mốc kế tiếp: Lợp mái và bàn ghế")
    expect(hiddenOpts?.nextMilestonePercentText).toBeNull()
    expect(hiddenOpts?.metrics[0].valueText).toBe("Đã ẩn")
    expect(hiddenOpts?.metrics[0].subText).toBe("Theo thiết lập chiến dịch")
    expect(collectModelStrings(hiddenOpts!).join(" ")).not.toContain("118")
    expect(collectModelStrings(hiddenOpts!).join(" ")).not.toContain("60%")
    const hiddenCanvas = makeMockCanvas()
    expect(renderCampaignUpdatesCardCanvas(hiddenCanvas.canvas, hiddenOpts!)).toBe(true)
    expect(hiddenCanvas.fillTexts.some((t) => t.includes("60% mục tiêu mốc"))).toBe(false)

    // Back campaign with BOTH goal and statement date uses pledge copy, never "Sao kê tới …"
    const backBothDates = buildCampaignUpdatesCardModel(
      baseInput({
        campaignType: "back",
        goalAmount: 100_000_000,
        lastStatementAtText: "16/11/2026",
      })
    )
    expect(backBothDates?.headlineSubText).toContain("Mục tiêu 100.000.000 ₫")
    expect(backBothDates?.headlineSubText).toContain("Cam kết, chưa phải tiền đã nhận")
    expect(backBothDates?.headlineSubText).not.toContain("Sao kê tới")

    // Spacing polish: 2-line title + progress bar + nextMilestoneLine + 2-line caveat fits both caveat lines without clipping
    const longCaveat =
      "Lưu ý: còn 2 khoản chi chưa giải trình công khai trong kỳ báo cáo gần nhất; vui lòng đối chiếu trực tiếp từng chứng từ trên sao kê gốc."
    const crowded = {
      ...buildCampaignUpdatesCardModel(
        baseInput({
          campaignTitle: "Tiêu đề rất dài hai dòng để kiểm tra khoảng trống giữa mốc kế tiếp và hộp cảnh báo hai dòng",
          unexplainedOutCount: 2,
        })
      )!,
      caveatLines: [longCaveat],
    }
    const { canvas, fillTexts } = makeMockCanvas()
    expect(renderCampaignUpdatesCardCanvas(canvas, crowded)).toBe(true)
    const renderedCaveat = fillTexts.filter((t) => t.startsWith("Lưu ý:") || t.includes("chứng từ trên sao kê gốc"))
    expect(renderedCaveat.length).toBeGreaterThanOrEqual(2)
    expect(renderedCaveat.join(" ")).not.toContain("…")
  })
})
