// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest"

import { SCREENING_DISCLAIMER_VI, type RiskLevel, type ScreeningReport } from "./ai-screening/types"
import {
  buildVerificationCardModel,
  buildVerificationShareCaptions,
  escapeSvgXml,
  GIVE_AI_CHECKER_URL,
  maskBankAccountForCard,
  maskPhoneForCard,
  renderVerificationCardPngBlob,
  renderVerificationCardSvg,
  renderVerificationCardToCanvas,
  scrubPiiInText,
  VERIFICATION_NEUTRAL_LABEL_VI,
  VERIFICATION_NON_CUSTODY_FOOTER,
  VERIFICATION_RISK_LABELS_VI,
} from "./verification-card"

function makeReport(overrides: Partial<ScreeningReport> = {}): ScreeningReport {
  return {
    overallScore: 78,
    riskLevel: "critical",
    trustLabelVi: "Phát hiện tín hiệu cảnh báo nghiêm trọng",
    summaryVi: "Liên hệ 0912345678 hoặc chuyển khoản 19034567890123 có nhiều dấu hiệu bất thường.",
    pillars: {
      phone: {
        pillar: "phone",
        labelVi: "Số điện thoại",
        score: 85,
        level: "critical",
        checked: true,
        signals: [
          {
            id: "dosafe-phone-1",
            pillar: "phone",
            severity: "flag",
            titleVi: "Số điện thoại 0912345678 có cảnh báo cộng đồng trên DOSafe",
            detailVi: "Trùng khớp dữ liệu cảnh báo lừa đảo.",
            source: "dosafe",
          },
        ],
      },
      bank_account: {
        pillar: "bank_account",
        labelVi: "Tài khoản nhận tiền",
        score: 70,
        level: "high",
        checked: true,
        signals: [
          {
            id: "bank-1",
            pillar: "bank_account",
            severity: "warn",
            titleVi: "Tài khoản 19034567890123 chưa khớp tên pháp lý tổ chức",
            detailVi: "Nên yêu cầu sao kê tài khoản chuyên biệt.",
            source: "rules",
          },
        ],
      },
      organizer: {
        pillar: "organizer",
        labelVi: "Người tổ chức",
        score: 40,
        level: "medium",
        checked: true,
        signals: [],
      },
      campaign_content: {
        pillar: "campaign_content",
        labelVi: "Nội dung & Nghị định 93",
        score: 65,
        level: "high",
        checked: true,
        signals: [
          {
            id: "content-1",
            pillar: "campaign_content",
            severity: "flag",
            titleVi: "Kêu gọi chuyển gấp mục tiêu 50.000.000 VNĐ vào tài khoản cá nhân",
            detailVi: "Thiếu thời hạn tiếp nhận theo Nghị định 93.",
            source: "rules",
          },
        ],
      },
    },
    signals: [],
    dosafe: {
      status: "ok",
      verdicts: [
        {
          entityType: "phone",
          entityIdMasked: "0912345678",
          riskScore: 88,
          riskLevel: "critical",
          flagged: true,
          categories: ["charity_impersonation"],
          sources: ["DOSafe Community"],
          signals: ["multiple_reports"],
          clusterLinked: true,
          summary: "Báo cáo giả mạo kêu gọi từ thiện qua số 0912345678.",
        },
      ],
    },
    ai: {
      status: "ok",
      summaryVi: "Cần xác minh trực tiếp trước khi ủng hộ.",
      decree93Gaps: ["Thiếu xác nhận UBND cấp xã."],
      recommendedChecksVi: ["Đối chiếu sao kê ngân hàng."],
    },
    disclaimerVi: SCREENING_DISCLAIMER_VI,
    checkedAt: "2026-12-12T08:30:00.000Z",
    ...overrides,
  }
}

describe("verification-card Decree 13 PII masking & XSS helpers", () => {
  it("masks Vietnamese phone numbers to 09****678 and preserves already-masked values", () => {
    expect(maskPhoneForCard("0912345678")).toBe("09****678")
    expect(maskPhoneForCard("0912 345 678")).toBe("09****678")
    expect(maskPhoneForCard("+84 912.345.678")).toBe("09****678")
    expect(maskPhoneForCard("09****678")).toBe("09****678")
    expect(maskPhoneForCard("****8899")).toBe("****8899")
    expect(maskPhoneForCard("")).toBeNull()
  })

  it("masks bank accounts to ****XXXX and preserves already-masked values", () => {
    expect(maskBankAccountForCard("19034567890123")).toBe("****0123")
    expect(maskBankAccountForCard("1903 4567 8901 23")).toBe("****0123")
    expect(maskBankAccountForCard("****0123")).toBe("****0123")
    expect(maskBankAccountForCard("")).toBeNull()
  })

  it("scrubs raw phones, bank accounts, CCCDs, and emails in free text while preserving VND amounts", () => {
    const raw =
      "Liên hệ 0912345678 hoặc +84 987 654 321, STK 19034567890123, CCCD 079095001234, email scammer@example.com, mục tiêu 50.000.000 VNĐ."
    const scrubbed = scrubPiiInText(raw)

    expect(scrubbed).not.toContain("0912345678")
    expect(scrubbed).not.toContain("987 654 321")
    expect(scrubbed).not.toContain("19034567890123")
    expect(scrubbed).not.toContain("079095001234")
    expect(scrubbed).not.toContain("scammer@example.com")

    expect(scrubbed).toContain("09****678")
    expect(scrubbed).toContain("09****321")
    expect(scrubbed).toContain("****0123")
    expect(scrubbed).toContain("****1234")
    expect(scrubbed).toContain("s***@example.com")
    expect(scrubbed).toContain("50.000.000 VNĐ")
  })

  it("escapes all XML special characters safely", () => {
    expect(escapeSvgXml(`<script>alert("xss" & '1')</script>`)).toBe(
      "&lt;script&gt;alert(&quot;xss&quot; &amp; &#39;1&#39;)&lt;/script&gt;"
    )
  })
})

describe("verification-card SVG, Canvas & Caption rendering", () => {
  it("strictly masks raw phone 0912345678 and bank account 19034567890123 across Square 1:1 SVG, Story 9:16 SVG, and Zalo/Facebook captions", () => {
    const model = buildVerificationCardModel({
      report: makeReport(),
      subjectLabel: "Bài kêu gọi khẩn cấp của 0912345678 (STK 19034567890123)",
      phoneRawOrMasked: "0912345678",
      accountRawOrMasked: "19034567890123",
      bankName: "Techcombank",
      sourceLabel: "Quét ảnh bài kêu gọi",
    })

    const squareSvg = renderVerificationCardSvg(model, "square_1x1")
    const storySvg = renderVerificationCardSvg(model, "story_9x16")
    const captions = buildVerificationShareCaptions(model)

    expect(squareSvg).toContain('viewBox="0 0 1080 1080"')
    expect(storySvg).toContain('viewBox="0 0 1080 1920"')

    for (const output of [squareSvg, storySvg, captions.zalo, captions.facebook]) {
      expect(output).not.toContain("0912345678")
      expect(output).not.toContain("19034567890123")
      expect(output).toContain("09****678")
      expect(output).toContain("****0123")
      expect(output).toContain("Techcombank")
      expect(output).toContain("Give.vn không thu hộ / không giữ tiền")
      expect(output).toContain("give.vn/kiem-tra-ai")
      expect(output).toContain("78/100")
      expect(output).toContain("Cảnh báo nghiêm trọng")
    }

    expect(captions.zalo).toContain(GIVE_AI_CHECKER_URL)
    expect(captions.facebook).toContain(GIVE_AI_CHECKER_URL)
    expect(captions.zalo).toContain(VERIFICATION_NON_CUSTODY_FOOTER)
    expect(captions.facebook).toContain(VERIFICATION_NON_CUSTODY_FOOTER)
  })

  it("strictly XML-escapes adversarial XSS payloads inside SVG output", () => {
    const xssPayload = `<script>alert("pwned")</script> & <img src=x onerror='1'>`
    const model = buildVerificationCardModel({
      report: makeReport({
        trustLabelVi: xssPayload,
        summaryVi: xssPayload,
      }),
      subjectLabel: xssPayload,
      bankName: `Bank & "<Test>"`,
    })

    const svg = renderVerificationCardSvg(model, "square_1x1")
    expect(svg).not.toContain("<script>")
    expect(svg).not.toContain("<img ")
    expect(svg).toContain("&lt;script&gt;")
    expect(svg).toContain("&amp;")
    expect(svg).toContain("&quot;")
  })

  it("renders all 4 risk levels with exact Vietnamese labels when backed by matching verification signals", () => {
    const verifiedLowPillars: ScreeningReport["pillars"] = {
      phone: { pillar: "phone", labelVi: "Số điện thoại", score: 0, level: "low", checked: true, signals: [] },
      bank_account: {
        pillar: "bank_account",
        labelVi: "Tài khoản nhận tiền",
        score: 0,
        level: "low",
        checked: true,
        signals: [],
      },
      organizer: {
        pillar: "organizer",
        labelVi: "Người tổ chức",
        score: 0,
        level: "low",
        checked: true,
        signals: [
          {
            id: "organizer-verified",
            pillar: "organizer",
            severity: "pass",
            titleVi: "Người tổ chức đã xác minh danh tính trên Give",
            detailVi: "Đã hoàn tất xác minh.",
            source: "give_db",
          },
        ],
      },
      campaign_content: {
        pillar: "campaign_content",
        labelVi: "Nội dung & Nghị định 93",
        score: 0,
        level: "low",
        checked: true,
        signals: [],
      },
    }

    const mediumWarnPillars: ScreeningReport["pillars"] = {
      ...verifiedLowPillars,
      bank_account: {
        pillar: "bank_account",
        labelVi: "Tài khoản nhận tiền",
        score: 38,
        level: "medium",
        checked: true,
        signals: [
          {
            id: "bank-1",
            pillar: "bank_account",
            severity: "warn",
            titleVi: "Cần đối chiếu thêm sao kê tài khoản nhận tiền",
            detailVi: "Chưa có sao kê gần đây.",
            source: "rules",
          },
        ],
      },
    }

    const cases: {
      level: RiskLevel
      score: number
      expectedLabel: string
      expectedTone: "safe" | "warning" | "danger"
      pillars?: ScreeningReport["pillars"]
    }[] = [
      { level: "low", score: 12, expectedLabel: "Rủi ro thấp", expectedTone: "safe", pillars: verifiedLowPillars },
      {
        level: "medium",
        score: 38,
        expectedLabel: "Cần kiểm chứng",
        expectedTone: "warning",
        pillars: mediumWarnPillars,
      },
      { level: "high", score: 64, expectedLabel: "Rủi ro cao", expectedTone: "danger" },
      { level: "critical", score: 92, expectedLabel: "Cảnh báo nghiêm trọng", expectedTone: "danger" },
    ]

    for (const c of cases) {
      expect(VERIFICATION_RISK_LABELS_VI[c.level]).toBe(c.expectedLabel)
      const model = buildVerificationCardModel({
        report: makeReport({
          overallScore: c.score,
          riskLevel: c.level,
          dosafe: { status: "ok", verdicts: [] },
          ...(c.pillars ? { pillars: c.pillars } : {}),
        }),
        phoneRawOrMasked: "0912345678",
        accountRawOrMasked: "19034567890123",
      })
      expect(model.verdictTone).toBe(c.expectedTone)
      const svg = renderVerificationCardSvg(model, "story_9x16")
      expect(svg).toContain(c.expectedLabel)
      expect(svg).toContain(`${c.score}/100`)
      expect(svg).toContain("ĐIỂM RỦI RO THEO 4 LỚP SÀNG LỌC")
    }
  })

  it("aligns badge and accent-bar palette with riskBadgeLabel so 'Rủi ro cao' uses accent (#FB923C) and only 'Cảnh báo nghiêm trọng' uses danger (#F97066) (DOS/Give#1043)", () => {
    const criticalModel = buildVerificationCardModel({
      report: makeReport({ overallScore: 90, riskLevel: "critical" }),
    })
    expect(criticalModel.verdictTone).toBe("danger")
    expect(criticalModel.riskBadgeLabel).toBe("Cảnh báo nghiêm trọng")
    const criticalSvg = renderVerificationCardSvg(criticalModel, "square_1x1")
    expect(criticalSvg).toContain('<rect x="0" y="0" width="1080" height="14" fill="#F97066" />')
    expect(criticalSvg).toContain('fill="#2D1412" />')
    expect(criticalSvg).toContain('fill="#F97066">Cảnh báo nghiêm trọng</text>')

    // High riskLevel -> "Rủi ro cao" uses accent palette (#FB923C / #2A1A0E)
    const highModel = buildVerificationCardModel({
      report: makeReport({ overallScore: 62, riskLevel: "high" }),
    })
    expect(highModel.verdictTone).toBe("danger")
    expect(highModel.riskBadgeLabel).toBe("Rủi ro cao")
    const highSvg = renderVerificationCardSvg(highModel, "square_1x1")
    expect(highSvg).toContain('<rect x="0" y="0" width="1080" height="14" fill="#FB923C" />')
    expect(highSvg).toContain('fill="#2A1A0E" />')
    expect(highSvg).toContain('fill="#FB923C">Rủi ro cao</text>')

    // Non-critical overall riskLevel ("low" or "medium") elevated to verdictTone="danger" by a flagged signal
    // MUST also render "Rủi ro cao" with accent palette (#FB923C / #2A1A0E), never critical-only danger (#F97066)
    const elevatedMediumModel = buildVerificationCardModel({
      report: makeReport({ overallScore: 30, riskLevel: "medium" }),
    })
    expect(elevatedMediumModel.verdictTone).toBe("danger")
    expect(elevatedMediumModel.riskBadgeLabel).toBe("Rủi ro cao")
    const elevatedMediumSvg = renderVerificationCardSvg(elevatedMediumModel, "square_1x1")
    expect(elevatedMediumSvg).toContain('<rect x="0" y="0" width="1080" height="14" fill="#FB923C" />')
    expect(elevatedMediumSvg).toContain('fill="#2A1A0E" />')
    expect(elevatedMediumSvg).toContain('fill="#FB923C">Rủi ro cao</text>')
    expect(elevatedMediumSvg).not.toContain('fill="#F97066">Rủi ro cao</text>')
  })

  it("aligns exported SVG, Canvas & Captions with classifyTrafficLightVerdict neutral grey safety rule (never green 'Rủi ro thấp' on insufficient/unverified/degraded checks, DOS/Give#1039)", () => {
    const baseInsufficient = makeReport({
      overallScore: 0,
      riskLevel: "low",
      trustLabelVi: "Tín hiệu minh bạch ổn định",
      summaryVi: "Chưa phát hiện cảnh báo.",
      pillars: {
        phone: {
          pillar: "phone",
          labelVi: "Số điện thoại",
          score: 0,
          level: "low",
          checked: true,
          signals: [],
        },
        bank_account: {
          pillar: "bank_account",
          labelVi: "Tài khoản nhận tiền",
          score: 0,
          level: "low",
          checked: false,
          signals: [],
        },
        organizer: {
          pillar: "organizer",
          labelVi: "Người tổ chức",
          score: 0,
          level: "low",
          checked: false,
          signals: [],
        },
        campaign_content: {
          pillar: "campaign_content",
          labelVi: "Nội dung & Nghị định 93",
          score: 0,
          level: "low",
          checked: false,
          signals: [],
        },
      },
      dosafe: { status: "ok", verdicts: [] },
      ai: { status: "skipped", decree93Gaps: [], recommendedChecksVi: [] },
    })

    const degradedVerified = makeReport({
      overallScore: 6,
      riskLevel: "low",
      trustLabelVi: "Tín hiệu minh bạch ổn định",
      summaryVi: "Đang chờ DOSafe phản hồi.",
      pillars: {
        phone: { pillar: "phone", labelVi: "Số điện thoại", score: 0, level: "low", checked: true, signals: [] },
        bank_account: {
          pillar: "bank_account",
          labelVi: "Tài khoản nhận tiền",
          score: 0,
          level: "low",
          checked: true,
          signals: [],
        },
        organizer: {
          pillar: "organizer",
          labelVi: "Người tổ chức",
          score: 0,
          level: "low",
          checked: true,
          signals: [
            {
              id: "organizer-verified",
              pillar: "organizer",
              severity: "pass",
              titleVi: "Người tổ chức đã xác minh danh tính",
              detailVi: "Đã xác minh.",
              source: "give_db",
            },
          ],
        },
        campaign_content: {
          pillar: "campaign_content",
          labelVi: "Nội dung & Nghị định 93",
          score: 0,
          level: "low",
          checked: true,
          signals: [],
        },
      },
      dosafe: { status: "unavailable", verdicts: [] },
      ai: { status: "skipped", decree93Gaps: [], recommendedChecksVi: [] },
    })

    for (const report of [baseInsufficient, degradedVerified]) {
      const model = buildVerificationCardModel({
        report,
        phoneRawOrMasked: "0912345678",
      })
      expect(model.verdictTone).toBe("neutral")
      expect(model.riskBadgeLabel).toBe(VERIFICATION_NEUTRAL_LABEL_VI)
      expect(model.riskBadgeLabel).not.toBe("Rủi ro thấp")
      expect(model.trustLabel).not.toContain("Tín hiệu minh bạch ổn định")

      const squareSvg = renderVerificationCardSvg(model, "square_1x1")
      const storySvg = renderVerificationCardSvg(model, "story_9x16")
      const captions = buildVerificationShareCaptions(model)

      for (const output of [squareSvg, storySvg, captions.zalo, captions.facebook]) {
        expect(output).toContain("Chưa đủ dữ liệu để kết luận")
        expect(output).not.toContain("Rủi ro thấp")
        expect(output).not.toContain("Tín hiệu minh bạch ổn định")
      }

      // Top accent bar and verdict badge MUST be neutral grey (#A3AAB8 / #1E222A), NEVER emerald (#34D399 / #0B2A21)
      expect(squareSvg).toContain('<rect x="0" y="0" width="1080" height="14" fill="#A3AAB8" />')
      expect(squareSvg).toContain('fill="#1E222A" />')
      expect(squareSvg).toContain('fill="#A3AAB8">Chưa đủ dữ liệu để kết luận</text>')
      expect(storySvg).toContain('<rect x="0" y="0" width="1080" height="14" fill="#A3AAB8" />')
      // Checked low-risk pillar tiles in Story 9:16 must stay neutral grey (#A3AAB8), never emerald green (#34D399)
      expect(storySvg).not.toContain('fill="#34D399">0/100</text>')

      // Canvas renderer also uses neutral grey top bar & label
      const fillStyles: string[] = []
      const fillTexts: string[] = []
      const fakeCtx = {
        _fillStyle: "",
        get fillStyle() {
          return this._fillStyle
        },
        set fillStyle(val: string) {
          this._fillStyle = val
          fillStyles.push(val)
        },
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
        arc: vi.fn(),
        measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
        fillText: vi.fn((text: string) => {
          fillTexts.push(text)
        }),
      }
      const fakeCanvas = {
        width: 0,
        height: 0,
        getContext: vi.fn(() => fakeCtx),
      } as unknown as HTMLCanvasElement

      renderVerificationCardToCanvas(fakeCanvas, model, "square_1x1")
      expect(fillTexts).toContain("Chưa đủ dữ liệu để kết luận")
      expect(fillTexts).not.toContain("Rủi ro thấp")
      expect(fillStyles[1]).toBe("#A3AAB8")
    }
  })

  it("draws to HTMLCanvasElement and produces a PNG Blob via renderVerificationCardPngBlob", async () => {
    const fillTextCalls: string[] = []
    const fakeCtx = {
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
      arc: vi.fn(),
      measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
      fillText: vi.fn((text: string) => {
        fillTextCalls.push(text)
      }),
    }

    const origCreateElement = document.createElement.bind(document)
    vi.spyOn(document, "createElement").mockImplementation(((tagName: string) => {
      const el = origCreateElement(tagName)
      if (tagName.toLowerCase() === "canvas") {
        Object.defineProperty(el, "getContext", {
          value: vi.fn(() => fakeCtx),
        })
        Object.defineProperty(el, "toBlob", {
          value: vi.fn((cb: (blob: Blob | null) => void) => {
            cb(new Blob(["png-bytes"], { type: "image/png" }))
          }),
        })
      }
      return el
    }) as typeof document.createElement)

    const model = buildVerificationCardModel({
      report: makeReport(),
      phoneRawOrMasked: "0912345678",
      accountRawOrMasked: "19034567890123",
      bankName: "Vietcombank",
    })

    const canvas = document.createElement("canvas")
    renderVerificationCardToCanvas(canvas, model, "square_1x1")
    expect(canvas.width).toBe(1080)
    expect(canvas.height).toBe(1080)

    const joined = fillTextCalls.join(" | ")
    expect(joined).not.toContain("0912345678")
    expect(joined).not.toContain("19034567890123")
    expect(joined).toContain("09****678")
    expect(joined).toContain("****0123")

    const blob = await renderVerificationCardPngBlob(model, "story_9x16")
    expect(blob.type).toBe("image/png")
    expect(blob.size).toBeGreaterThan(0)

    vi.restoreAllMocks()
  })
})
