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

  it("renders all 4 risk levels with exact Vietnamese labels", () => {
    const cases: { level: RiskLevel; score: number; expectedLabel: string }[] = [
      { level: "low", score: 12, expectedLabel: "Rủi ro thấp" },
      { level: "medium", score: 38, expectedLabel: "Cần kiểm chứng" },
      { level: "high", score: 64, expectedLabel: "Rủi ro cao" },
      { level: "critical", score: 92, expectedLabel: "Cảnh báo nghiêm trọng" },
    ]

    for (const c of cases) {
      expect(VERIFICATION_RISK_LABELS_VI[c.level]).toBe(c.expectedLabel)
      const model = buildVerificationCardModel({
        report: makeReport({
          overallScore: c.score,
          riskLevel: c.level,
          dosafe: { status: "ok", verdicts: [] },
        }),
        phoneRawOrMasked: "0912345678",
        accountRawOrMasked: "19034567890123",
      })
      const svg = renderVerificationCardSvg(model, "story_9x16")
      expect(svg).toContain(c.expectedLabel)
      expect(svg).toContain(`${c.score}/100`)
      expect(svg).toContain("ĐIỂM RỦI RO THEO 4 LỚP SÀNG LỌC")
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
