// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it, vi } from "vitest"

import { SCREENING_DISCLAIMER_VI, type RiskLevel, type ScreeningReport } from "./ai-screening/types"
import {
  buildVerificationCardModel,
  buildVerificationShareCaptions,
  escapeSvgXml,
  GIVE_AI_CHECKER_URL,
  GIVE_CHECKER_SHORT_URL,
  maskBankAccountForCard,
  maskDomainForCard,
  maskPhoneForCard,
  renderVerificationCardSvg,
  scrubPiiInText,
  stripCardVendorJargonVi,
  VERIFICATION_NEUTRAL_LABEL_VI,
  VERIFICATION_NON_CUSTODY_FOOTER,
  VERIFICATION_RISK_LABELS_VI,
} from "./verification-card"
import { renderVerificationCardPngBlob, renderVerificationCardToCanvas } from "./verification-card-canvas"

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
      expect(output).not.toMatch(/DOSafe|DOS\s*Claw|AI\s*Vision|\bNAPAS\b|\bBIN\b|4\s*lớp/i)
      expect(output).toContain("09****678")
      expect(output).toContain("****0123")
      expect(output).toContain("Techcombank")
      expect(output).toContain("Give không giữ tiền")
      expect(output).toContain("give.vn/kiem-tra")
      expect(output).toContain("78/100")
      expect(output).toContain("Cảnh báo nghiêm trọng")
    }

    expect(captions.zalo).toContain(GIVE_CHECKER_SHORT_URL)
    expect(captions.zalo).toContain(GIVE_AI_CHECKER_URL)
    expect(captions.facebook).toContain(GIVE_CHECKER_SHORT_URL)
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
      expect(svg).toContain("MỨC RỦI RO THEO TỪNG TIÊU CHÍ")
      expect(svg).not.toMatch(/DOSafe|4\s*lớp/i)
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

describe("Give v102E verification-card enrichment: platform pill, completeness %, plain Vietnamese & zero-false-green (DOS/Give#1386)", () => {
  it("masks URL domains cleanly without leaking query params, credentials, phones, bank accounts, or javascript: schemes", () => {
    expect(maskDomainForCard("https://www.facebook.com/groups/123?fbclid=secret&phone=0912345678")).toBe("facebook.com")
    expect(maskDomainForCard("https://user:pass@threads.net/@charity?stk=19034567890123")).toBe("threads.net")
    expect(maskDomainForCard("bit.ly", "phishing-give.xyz", "https://bit.ly/abc?token=1", true)).toBe(
      "bit.ly → phishing-give.xyz"
    )
    expect(maskDomainForCard("0912345678.evil.xyz")).toBe("09****678.evil.xyz")
    expect(maskDomainForCard("javascript:alert(1)")).toBeNull()
    expect(maskDomainForCard("<script>alert(1)</script>")).toBeNull()

    const urlText = scrubPiiInText(
      "Xem bài https://user:secret@zalo.me/0912345678?stk=19034567890123&email=scam@evil.com#frag ngay"
    )
    expect(urlText).not.toContain("secret")
    expect(urlText).not.toContain("0912345678")
    expect(urlText).not.toContain("19034567890123")
    expect(urlText).not.toContain("scam@evil.com")
    expect(urlText).not.toContain("?stk=")
    expect(urlText).toContain("zalo.me/09****678")

    // Clean, PII-free URLs stay intact in scrubPiiInText so prefill-link guards (`scrubPiiInText(s) === s`) pass
    const cleanUrlMessage = "Xem bài https://example.org/post"
    expect(scrubPiiInText(cleanUrlMessage)).toBe(cleanUrlMessage)

    // Unparseable credentialed URLs must NEVER leak userinfo in catch fallback
    const malformedCredUrl = "Kiểm tra https://admin:MySecretPass@127.0.0.1:99999/post?q=1"
    const scrubbedMalformed = scrubPiiInText(malformedCredUrl)
    expect(scrubbedMalformed).not.toContain("MySecretPass")
    expect(scrubbedMalformed).not.toContain("admin:")
    expect(scrubbedMalformed).toContain("[liên kết]")

    // Emoji across 28-char URL path boundary & %00/%01 encoded control chars must stay valid SVG/URI
    const emojiControlReport = makeReport({
      summaryVi: "Xem https://example.org/chien-dich-tu-thien-1234567🔥🎉%00%01end",
      ai: {
        status: "ok",
        decree93Gaps: [],
        scamIndicatorsVi: ["Liên kết https://example.org/chien-dich-tu-thien-1234567🔥🎉%00%01end đáng ngờ"],
        recommendedChecksVi: [],
      },
    })
    const emojiSvg = renderVerificationCardSvg(buildVerificationCardModel({ report: emojiControlReport }), "square_1x1")
    expect(() => encodeURIComponent(emojiSvg)).not.toThrow()
    expect(emojiSvg).not.toContain("\u0000")
    expect(emojiSvg).not.toContain("\u0001")
  })

  it("strips all internal/vendor jargon (DOSafe, DOS Claw, AI Vision, BIN, NAPAS, Tingee, 4 lớp, gemini-*) cleanly", () => {
    const raw =
      "DOS Claw dùng AI Vision (gemini-2.5-flash) kiểm tra 4 lớp qua DOSafe, Ngân hàng Minh họa (BIN 970436), chuẩn NAPAS và Tingee."
    const plain = stripCardVendorJargonVi(raw)
    expect(plain).not.toMatch(/DOSafe|DOS\s*Claw|AI\s*Vision|\bNAPAS\b|\bBIN\b|Tingee|4\s*lớp|gemini-/i)
    expect(plain).toContain("Ngân hàng Minh họa")
  })

  it("renders v101 platform pill, masked domain, completeness % badge, and scamIndicatorsVi across 1:1 SVG, 9:16 SVG, Canvas, and Zalo/Facebook captions with zero raw PII or vendor jargon", () => {
    const report = makeReport({
      overallScore: 82,
      riskLevel: "critical",
      linkInspection: {
        urlMasked: "https://facebook.com/groups/cuutro?phone=0912345678&stk=19034567890123",
        platform: "facebook",
        platformLabelVi: "Facebook",
        domain: "www.facebook.com",
        isHttps: true,
        isShortener: false,
        fetchStatus: "fetched",
        fetchNoteVi: "Đã đọc bài viết công khai",
        pageTitle: "Kêu gọi chuyển gấp cho 0912345678 (email bad@scam.vn)",
        extractedPhoneCount: 1,
        extractedBankAccountCount: 1,
      },
      completeness: {
        score: 72,
        providedCount: 5,
        missingFactsVi: ["Thiếu sao kê tài khoản chuyên biệt theo tuần."],
      },
      ai: {
        status: "ok",
        model: "gemini-2.5-flash",
        summaryVi: "DOS Claw phát hiện dấu hiệu lừa đảo qua AI Vision và DOSafe.",
        accuracyAssessmentVi: "Thông tin người kêu gọi mâu thuẫn với tên chủ tài khoản BIN 970407 NAPAS.",
        decree93Gaps: ["Thiếu xác nhận của UBND địa phương."],
        scamIndicatorsVi: [
          "DOS Claw / AI Vision cảnh báo ép chuyển khoản gấp vào STK 19034567890123 (CCCD 079095001234, email lua@example.com).",
        ],
        recommendedChecksVi: ["Gọi xác minh trực tiếp bệnh viện."],
      },
    })

    const model = buildVerificationCardModel({
      report,
      phoneRawOrMasked: "0912345678",
      accountRawOrMasked: "19034567890123",
      bankName: "Techcombank (BIN 970407)",
    })

    expect(model.linkContext).toEqual({
      platform: "facebook",
      platformLabelVi: "Facebook",
      maskedDomain: "facebook.com",
      fetchStatus: "fetched",
      isShortener: false,
      isHttps: true,
    })
    expect(model.completenessScore).toBe(72)
    expect(model.bankName).toBe("Techcombank")

    const squareSvg = renderVerificationCardSvg(model, "square_1x1")
    const storySvg = renderVerificationCardSvg(model, "story_9x16")
    const captions = buildVerificationShareCaptions(model)

    const fillTexts: string[] = []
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
        fillTexts.push(text)
      }),
    }
    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => fakeCtx),
    } as unknown as HTMLCanvasElement
    renderVerificationCardToCanvas(fakeCanvas, model, "square_1x1")
    const canvasText = fillTexts.join(" | ")

    for (const output of [squareSvg, storySvg, canvasText, captions.zalo, captions.facebook]) {
      // Must include v101 context + memorable short URL + non-custody disclaimer
      expect(output).toContain("Facebook")
      expect(output).toContain("facebook.com")
      expect(output).toContain("72%")
      expect(output).toContain("give.vn/kiem-tra")
      expect(output).toContain("Give không giữ tiền")

      // Must include scrubbed v101 scam indicator (note SVG wraps long bullets across <text> lines)
      expect(output).toContain("chuyển khoản gấp")

      // Zero raw PII (phone, bank account, CCCD, email, raw query string)
      expect(output).not.toContain("0912345678")
      expect(output).not.toContain("19034567890123")
      expect(output).not.toContain("079095001234")
      expect(output).not.toContain("lua@example.com")
      expect(output).not.toContain("bad@scam.vn")
      expect(output).not.toContain("?phone=")

      // Zero internal/vendor jargon
      expect(output).not.toMatch(/DOSafe|DOS\s*Claw|AI\s*Vision|\bNAPAS\b|\bBIN\b|Tingee|4\s*lớp|gemini-/i)
    }

    expect(squareSvg).toContain("Facebook · facebook.com")
    expect(squareSvg).toContain("Đủ thông tin: 72%")
    expect(storySvg).toContain("Facebook · facebook.com")
    expect(storySvg).toContain("Đủ thông tin: 72%")
    expect(captions.zalo).toContain(GIVE_CHECKER_SHORT_URL)
    expect(captions.facebook).toContain(GIVE_CHECKER_SHORT_URL)
  })

  it("supports all 10 v101 link platforms and XML-escapes adversarial payloads in linkInspection and scamIndicatorsVi", () => {
    const platforms: Array<{
      platform: NonNullable<ScreeningReport["linkInspection"]>["platform"]
      label: string
      domain: string
    }> = [
      { platform: "facebook", label: "Facebook", domain: "facebook.com" },
      { platform: "threads", label: "Threads", domain: "threads.net" },
      { platform: "x", label: "X (Twitter)", domain: "x.com" },
      { platform: "tiktok", label: "TikTok", domain: "tiktok.com" },
      { platform: "youtube", label: "YouTube", domain: "youtube.com" },
      { platform: "telegram", label: "Telegram", domain: "t.me" },
      { platform: "zalo", label: "Zalo", domain: "zalo.me" },
      { platform: "shortener", label: "Link rút gọn", domain: "bit.ly" },
      { platform: "website", label: "Trang web", domain: "example.org" },
      { platform: "give", label: "Give.vn", domain: "give.vn" },
    ]

    for (const entry of platforms) {
      const model = buildVerificationCardModel({
        report: makeReport({
          linkInspection: {
            urlMasked: `https://${entry.domain}/post?secret=123`,
            platform: entry.platform,
            platformLabelVi: entry.label,
            domain: entry.domain,
            isHttps: true,
            isShortener: entry.platform === "shortener",
            fetchStatus: "fetched",
            fetchNoteVi: "OK",
            extractedPhoneCount: 0,
            extractedBankAccountCount: 0,
          },
        }),
      })
      const svg = renderVerificationCardSvg(model, "square_1x1")
      expect(svg).toContain(`${entry.label} · ${entry.domain}`)
      expect(svg).not.toContain("?secret=123")
    }

    // Adversarial XML injection inside linkInspection & scamIndicatorsVi
    const xssModel = buildVerificationCardModel({
      report: makeReport({
        linkInspection: {
          urlMasked: "https://example.org/?q=<script>alert(1)</script>",
          platform: "website",
          platformLabelVi: `Web <img src=x onerror="1">`,
          domain: "example.org",
          isHttps: true,
          isShortener: false,
          fetchStatus: "fetched",
          fetchNoteVi: "OK",
          pageTitle: `Bài kêu gọi & "<svg onload=alert(1)>"`,
          extractedPhoneCount: 0,
          extractedBankAccountCount: 0,
        },
        ai: {
          status: "ok",
          decree93Gaps: [],
          scamIndicatorsVi: [`<script>evil()</script> & 'quoted'`],
          recommendedChecksVi: [],
        },
      }),
    })
    const xssSvg = renderVerificationCardSvg(xssModel, "story_9x16")
    expect(xssSvg).not.toContain("<script>")
    expect(xssSvg).not.toContain("<img ")
    expect(xssSvg).not.toContain("<svg onload")
    expect(xssSvg).toContain("&lt;script&gt;")
    expect(xssSvg).toContain("&amp;")
  })

  it("enforces zero-false-green invariant on login_wall, SSRF-blocked, timeout, error, and severely incomplete (<40%) reports", () => {
    const verifiedLowBase = makeReport({
      overallScore: 8,
      riskLevel: "low",
      trustLabelVi: "Tín hiệu minh bạch ổn định",
      summaryVi: "Thông tin cơ bản ổn định.",
      dosafe: { status: "ok", verdicts: [] },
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
      ai: { status: "ok", decree93Gaps: [], recommendedChecksVi: [] },
    })

    const unsafeScenarios: Array<{
      label: string
      report: ScreeningReport
      expectedTone: "neutral" | "warning"
    }> = [
      {
        label: "login_wall",
        expectedTone: "neutral",
        report: {
          ...verifiedLowBase,
          linkInspection: {
            urlMasked: "https://facebook.com/posts/123",
            platform: "facebook",
            platformLabelVi: "Facebook",
            domain: "facebook.com",
            isHttps: true,
            isShortener: false,
            fetchStatus: "login_wall",
            fetchNoteVi: "Cần đăng nhập",
            extractedPhoneCount: 0,
            extractedBankAccountCount: 0,
          },
          completeness: { score: 80, providedCount: 4, missingFactsVi: [] },
        },
      },
      {
        label: "blocked (SSRF)",
        expectedTone: "warning",
        report: {
          ...verifiedLowBase,
          linkInspection: {
            urlMasked: "https://internal.example.org/secret",
            platform: "website",
            platformLabelVi: "Trang web",
            domain: "internal.example.org",
            isHttps: true,
            isShortener: false,
            fetchStatus: "blocked",
            fetchNoteVi: "Bị chặn SSRF",
            extractedPhoneCount: 0,
            extractedBankAccountCount: 0,
          },
          completeness: { score: 80, providedCount: 4, missingFactsVi: [] },
        },
      },
      {
        label: "timeout",
        expectedTone: "neutral",
        report: {
          ...verifiedLowBase,
          linkInspection: {
            urlMasked: "https://threads.net/@demo",
            platform: "threads",
            platformLabelVi: "Threads",
            domain: "threads.net",
            isHttps: true,
            isShortener: false,
            fetchStatus: "timeout",
            fetchNoteVi: "Hết thời gian chờ",
            extractedPhoneCount: 0,
            extractedBankAccountCount: 0,
          },
        },
      },
      {
        label: "error",
        expectedTone: "neutral",
        report: {
          ...verifiedLowBase,
          linkInspection: {
            urlMasked: "https://x.com/demo/status/1",
            platform: "x",
            platformLabelVi: "X (Twitter)",
            domain: "x.com",
            isHttps: true,
            isShortener: false,
            fetchStatus: "error",
            fetchNoteVi: "Lỗi kết nối",
            extractedPhoneCount: 0,
            extractedBankAccountCount: 0,
          },
        },
      },
      {
        label: "fetched truncated link (> 256 KB bounded prefix)",
        expectedTone: "neutral",
        report: {
          ...verifiedLowBase,
          linkInspection: {
            urlMasked: "https://large-charity.example/campaign",
            platform: "website",
            platformLabelVi: "Trang web",
            domain: "large-charity.example",
            isHttps: true,
            isShortener: false,
            fetchStatus: "fetched",
            fetchNoteVi:
              "Trang dài hơn giới hạn đọc nhanh — Give mới đọc phần đầu trang để trích xuất thông tin; các thông tin nằm sâu hơn có thể chưa được quét hết.",
            truncated: true,
            extractedPhoneCount: 1,
            extractedBankAccountCount: 1,
            dosafeVerifiedExact: true,
          },
        },
      },
      {
        label: "severely incomplete (<40%) with empty missingFactsVi",
        expectedTone: "neutral",
        report: {
          ...verifiedLowBase,
          completeness: { score: 25, providedCount: 1, missingFactsVi: [] },
        },
      },
      {
        label: "safe base with AI scamIndicatorsVi",
        expectedTone: "warning",
        report: {
          ...verifiedLowBase,
          ai: {
            status: "ok",
            decree93Gaps: [],
            scamIndicatorsVi: ["Nội dung yêu cầu chuyển khoản gấp sang ví cá nhân không rõ nguồn gốc."],
            recommendedChecksVi: [],
          },
        },
      },
      {
        label: "neutral base with SSRF-blocked link elevates to warning",
        expectedTone: "warning",
        report: {
          ...verifiedLowBase,
          pillars: {
            ...verifiedLowBase.pillars,
            organizer: {
              pillar: "organizer",
              labelVi: "Người tổ chức",
              score: 0,
              level: "low",
              checked: true,
              signals: [],
            },
          },
          linkInspection: {
            urlMasked: "https://internal.example.org/secret",
            platform: "website",
            platformLabelVi: "Trang web",
            domain: "internal.example.org",
            isHttps: true,
            isShortener: false,
            fetchStatus: "blocked",
            fetchNoteVi: "Bị chặn",
            extractedPhoneCount: 0,
            extractedBankAccountCount: 0,
          },
        },
      },
    ]

    for (const scenario of unsafeScenarios) {
      const model = buildVerificationCardModel({ report: scenario.report })
      expect(model.verdictTone, scenario.label).toBe(scenario.expectedTone)
      expect(model.riskBadgeLabel, scenario.label).not.toBe("Rủi ro thấp")
      expect(model.trustLabel, scenario.label).not.toContain("Tín hiệu minh bạch ổn định")
      expect(model.summary, scenario.label).not.toContain("Tín hiệu minh bạch ổn định")
      expect(model.summary, scenario.label).not.toContain("danh tính và minh bạch ổn định")

      const squareSvg = renderVerificationCardSvg(model, "square_1x1")
      const storySvg = renderVerificationCardSvg(model, "story_9x16")
      expect(squareSvg, scenario.label).not.toContain('<rect x="0" y="0" width="1080" height="14" fill="#34D399" />')
      expect(squareSvg, scenario.label).not.toContain("Rủi ro thấp")
      // Story 9:16 low-risk pillar tiles must never render emerald green on warning/neutral cards
      expect(storySvg, scenario.label).not.toContain('fill="#34D399">0/100</text>')

      const captions = buildVerificationShareCaptions(model)
      expect(captions.zalo, scenario.label).not.toContain("Rủi ro thấp")
      expect(captions.facebook, scenario.label).not.toContain("Rủi ro thấp")
    }

    // Explicitly verify scamIndicatorsVi surfaces on downgraded safe-with-scam-indicator card
    const scamIndicatorModel = buildVerificationCardModel({
      report: unsafeScenarios.find((s) => s.label === "safe base with AI scamIndicatorsVi")!.report,
    })
    expect(scamIndicatorModel.findings.some((f) => f.text.includes("chuyển khoản gấp"))).toBe(true)

    // Explicitly verify downgraded severely incomplete card never leaks suppressed safe positive reason
    const incompleteModel = buildVerificationCardModel({
      report: unsafeScenarios.find((s) => s.label === "severely incomplete (<40%) with empty missingFactsVi")!.report,
    })
    expect(incompleteModel.findings.some((f) => f.text.includes("đã xác minh danh tính"))).toBe(false)
  })

  it("keeps verification-card.ts free of static canvas-cards and verification-card-canvas imports (DOS/Give#1795)", () => {
    const src = readFileSync(resolve(__dirname, "verification-card.ts"), "utf8")
    const staticFrom = [
      ...src.matchAll(/^\s*(?:import|export)\s+(?!type\b)[\w$*{},\s]*?from\s+["']([^"']+)["']/gm),
    ].map((m) => m[1])
    const sideEffectImports = [...src.matchAll(/^\s*import\s+["']([^"']+)["']/gm)].map((m) => m[1])
    const staticSpecifiers = [...staticFrom, ...sideEffectImports]
    expect(staticSpecifiers).not.toContain("./canvas-cards")
    expect(staticSpecifiers).not.toContain("@/lib/canvas-cards")
    expect(staticSpecifiers).not.toContain("./verification-card-canvas")
    expect(staticSpecifiers).not.toContain("@/lib/verification-card-canvas")
  })
})
