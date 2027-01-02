// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { ImageScanResponse } from "@/lib/ai-screening/image-scanner-types"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import {
  DOSAFE_ORGANIZATION_VERDICT_NOTE_VI,
  SCREENING_DISCLAIMER_VI,
  VN_BANK_BIN_TO_DOSAFE_CODE,
  type ScreeningReport,
} from "@/lib/ai-screening/types"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

import { AiCheckerClient, isSafeEvidenceUrl, VerificationCardErrorBoundary } from "./AiCheckerClient"
import {
  classifyTrafficLightVerdict,
  detectSmartCheckerInput,
  extractGiveCampaignSlug,
  formatRetryAfterVi,
  type PublicAiCheckAction,
  type PublicAiCheckResult,
} from "./checker-shared"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root
let restorePolyfills: () => void

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  restorePolyfills = installRadixDomPolyfills()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  restorePolyfills()
})

async function waitForVerificationCardModal(): Promise<Element> {
  const start = Date.now()
  let modal = document.body.querySelector("[data-verification-card-modal]")
  while (!modal) {
    if (Date.now() - start > 5000) {
      throw new Error("Timed out waiting for lazy VerificationCardModal chunk")
    }
    await act(async () => {
      await new Promise((resolveFn) => setTimeout(resolveFn, 10))
    })
    modal = document.body.querySelector("[data-verification-card-modal]")
  }
  return modal
}

function setControlValue(el: HTMLTextAreaElement | HTMLInputElement | HTMLSelectElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value")
  act(() => {
    descriptor?.set?.call(el, value)
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }))
  })
}

function makeSampleReport(overrides: Partial<ScreeningReport> = {}): ScreeningReport {
  return {
    overallScore: 84,
    riskLevel: "critical",
    trustLabelVi: "Phát hiện tín hiệu cảnh báo nghiêm trọng",
    summaryVi: "Phát hiện 2 cờ cảnh báo nghiêm trọng (điểm rủi ro 84/100).",
    pillars: {
      phone: {
        pillar: "phone",
        labelVi: "Số điện thoại",
        score: 80,
        level: "critical",
        checked: true,
        signals: [
          {
            id: "dosafe-phone-flagged",
            pillar: "phone",
            severity: "flag",
            titleVi: "Số điện thoại có cảnh báo trên DOSafe",
            detailVi: "Thực thể ****8899 xuất hiện trong danh sách cảnh báo cộng đồng.",
            source: "dosafe",
            evidenceUrl: "https://dosafe.vn/report/demo",
          },
        ],
      },
      bank_account: {
        pillar: "bank_account",
        labelVi: "Tài khoản nhận tiền",
        score: 65,
        level: "high",
        checked: true,
        signals: [
          {
            id: "bank-name-mismatch",
            pillar: "bank_account",
            severity: "warn",
            titleVi: "Tên chủ tài khoản khác tên nhóm kêu gọi",
            detailVi: "Cần xác minh giấy ủy quyền hoặc quyết định thành lập quỹ.",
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
        score: 70,
        level: "high",
        checked: true,
        signals: [
          {
            id: "content-offplatform",
            pillar: "campaign_content",
            severity: "flag",
            titleVi: "Kêu gọi chuyển thẳng ví/tài khoản cá nhân",
            detailVi: "Phát hiện cụm từ dụ chuyển khoản gấp ngoài hệ thống sao kê.",
            source: "rules",
            evidenceQuote: "inbox nhận stk nhanh kẻo không kịp",
            evidenceUrl: "javascript:alert(1)",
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
          entityIdMasked: "****8899",
          riskScore: 88,
          riskLevel: "critical",
          flagged: true,
          categories: ["charity_impersonation", "scam_transfer"],
          sources: ["DOSafe Community", "AntiFraud Feed"],
          signals: ["multiple_reports"],
          clusterLinked: true,
          summary: "Liên quan nhiều báo cáo kêu gọi từ thiện giả mạo.",
        },
      ],
    },
    ai: {
      status: "ok",
      model: "google/gemini-2.5-flash",
      summaryVi: "Bài đăng có dấu hiệu tạo áp lực thời gian và thiếu công khai đơn vị phối hợp.",
      decree93Gaps: [
        "Chưa nêu rõ thời gian kết thúc tiếp nhận tối đa 90 ngày.",
        "Thiếu thông tin UBND cấp xã phối hợp.",
      ],
      recommendedChecksVi: ["Yêu cầu sao kê tài khoản riêng trước khi chuyển tiền.", "Xác minh qua UBND địa phương."],
    },
    disclaimerVi: SCREENING_DISCLAIMER_VI,
    checkedAt: "2026-12-12T02:10:00.000Z",
    ...overrides,
  }
}

function makeVerifiedTransparentReport(): ScreeningReport {
  return makeSampleReport({
    overallScore: 6,
    riskLevel: "low",
    trustLabelVi: "Tín hiệu minh bạch ổn định",
    summaryVi: "Các lớp kiểm tra chính cho thấy tín hiệu minh bạch ổn định.",
    pillars: {
      phone: {
        pillar: "phone",
        labelVi: "Số điện thoại",
        score: 0,
        level: "low",
        checked: true,
        signals: [
          {
            id: "phone-valid-vn-carrier",
            pillar: "phone",
            severity: "pass",
            titleVi: "Định dạng số điện thoại Việt Nam hợp lệ",
            detailVi: "Khớp thuê bao di động Việt Nam.",
            source: "rules",
          },
        ],
      },
      bank_account: {
        pillar: "bank_account",
        labelVi: "Tài khoản nhận tiền",
        score: 0,
        level: "low",
        checked: true,
        signals: [
          {
            id: "bank-holder-name-match",
            pillar: "bank_account",
            severity: "pass",
            titleVi: "Tên chủ tài khoản trùng khớp tên pháp lý người tổ chức",
            detailVi: "Khớp hoàn toàn sau khi chuẩn hóa dấu.",
            source: "rules",
          },
        ],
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
            detailVi: "Đã hoàn tất quy trình xác minh pháp lý.",
            source: "rules",
          },
          {
            id: "organizer-statement-fresh",
            pillar: "organizer",
            severity: "pass",
            titleVi: "Sao kê ngân hàng được cập nhật gần đây",
            detailVi: "Cập nhật trong vòng 14 ngày.",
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
    dosafe: { status: "skipped", verdicts: [] },
    ai: { status: "skipped", decree93Gaps: [], recommendedChecksVi: [] },
  })
}

function makeInsufficientDataReport(overrides: Partial<ScreeningReport> = {}): ScreeningReport {
  return makeSampleReport({
    overallScore: 0,
    riskLevel: "low",
    trustLabelVi: "Tín hiệu minh bạch ổn định",
    summaryVi: "Chưa ghi nhận cảnh báo.",
    pillars: {
      phone: {
        pillar: "phone",
        labelVi: "Số điện thoại",
        score: 0,
        level: "low",
        checked: true,
        signals: [
          {
            id: "phone-valid-vn-carrier",
            pillar: "phone",
            severity: "pass",
            titleVi: "Định dạng số điện thoại Việt Nam hợp lệ",
            detailVi: "Khớp thuê bao di động Việt Nam.",
            source: "rules",
          },
          {
            id: "phone-dosafe-clean",
            pillar: "phone",
            severity: "pass",
            titleVi: "Chưa ghi nhận cảnh báo lừa đảo trên DOSafe",
            detailVi: "Không thấy báo cáo trùng khớp.",
            source: "dosafe",
          },
        ],
      },
      bank_account: {
        pillar: "bank_account",
        labelVi: "Tài khoản nhận tiền",
        score: 0,
        level: "low",
        checked: false,
        signals: [],
      },
      organizer: { pillar: "organizer", labelVi: "Người tổ chức", score: 0, level: "low", checked: false, signals: [] },
      campaign_content: {
        pillar: "campaign_content",
        labelVi: "Nội dung",
        score: 0,
        level: "low",
        checked: false,
        signals: [],
      },
    },
    dosafe: { status: "ok", verdicts: [] },
    ai: { status: "skipped", decree93Gaps: [], recommendedChecksVi: [] },
    ...overrides,
  })
}

function makeSampleImageScanResponse(): ImageScanResponse {
  return {
    ok: true,
    extraction: {
      sourceKind: "fundraising_post",
      phones: [{ phone: "0912345678", phoneMasked: "****5678" }],
      bankAccounts: [
        {
          accountNumber: "19034567890123",
          accountMasked: "****0123",
          bankName: "Techcombank",
          bankBin: "970407",
          accountHolderName: "NGUYEN VAN A",
        },
      ],
      organizerName: "Nhóm Thiện Nguyện Khẩn Cấp",
      campaignTitle: "Kêu gọi hỗ trợ ca mổ khẩn cấp",
      storyExcerpt: "Mọi người chuyển gấp trong hôm nay giúp gia đình qua số tài khoản trên.",
      amountMentionedVnd: "50000000",
      visualRedFlags: ["Phông chữ số tiền trên ảnh có dấu hiệu lệch so với dòng văn bản xung quanh."],
      confidence: "high",
      containsNoFundraisingData: false,
    },
    report: makeSampleReport(),
    message: "Đã trích xuất thông tin từ ảnh và hoàn tất đối chiếu tự động qua Give & DOSafe.",
  }
}

describe("checker-shared helpers (DOS/Give#1034)", () => {
  it("hardens isSafeEvidenceUrl against protocol-relative, backslash, and control-char URLs while allowing safe relative and https URLs (DOS/Give#1039, #1043)", () => {
    expect(isSafeEvidenceUrl("/chien-dich/hoc-bong-2026")).toBe(true)
    expect(isSafeEvidenceUrl("/sao-ke?filter=in#top")).toBe(true)
    expect(isSafeEvidenceUrl("https://dosafe.vn/report/demo")).toBe(true)

    expect(isSafeEvidenceUrl("//evil.example/phish")).toBe(false)
    expect(isSafeEvidenceUrl("/\\evil.example/phish")).toBe(false)
    expect(isSafeEvidenceUrl("/path\\evil")).toBe(false)
    expect(isSafeEvidenceUrl("/\t/evil.example")).toBe(false)
    expect(isSafeEvidenceUrl("/\n/evil.example")).toBe(false)
    expect(isSafeEvidenceUrl("/\r/evil.example")).toBe(false)
    expect(isSafeEvidenceUrl("/\u0000/evil.example")).toBe(false)
    expect(isSafeEvidenceUrl("/\u007f/evil.example")).toBe(false)
    expect(isSafeEvidenceUrl("https://dosafe.vn/report\n/phish")).toBe(false)
    expect(isSafeEvidenceUrl("https://dosafe.vn\\evil")).toBe(false)
    expect(isSafeEvidenceUrl("http://insecure.example/report")).toBe(false)
    expect(isSafeEvidenceUrl("javascript:alert(1)")).toBe(false)
    expect(isSafeEvidenceUrl("data:text/html,<script>alert(1)</script>")).toBe(false)
    expect(isSafeEvidenceUrl("")).toBe(false)
    expect(isSafeEvidenceUrl(undefined)).toBe(false)
  })

  it("extracts valid Give campaign slugs and rejects untrusted hosts", () => {
    expect(extractGiveCampaignSlug("https://give.vn/chien-dich/hoc-bong-2026")).toBe("hoc-bong-2026")
    expect(extractGiveCampaignSlug("https://www.give.vn/chien-dich/hoc-bong-2026/?ref=fb#top")).toBe("hoc-bong-2026")
    expect(extractGiveCampaignSlug("/chien-dich/ao-am-vung-cao")).toBe("ao-am-vung-cao")
    expect(extractGiveCampaignSlug("give.vn/chien-dich/xay-truong-moi")).toBe("xay-truong-moi")
    expect(extractGiveCampaignSlug("hoc-bong-vung-cao")).toBe("hoc-bong-vung-cao")

    expect(extractGiveCampaignSlug("https://evil.example/chien-dich/hoc-bong-2026")).toBeNull()
    expect(extractGiveCampaignSlug("https://give.vn/nghi-dinh-93")).toBeNull()
    expect(extractGiveCampaignSlug("a")).toBeNull()
    expect(extractGiveCampaignSlug("")).toBeNull()
  })

  it("formats Vietnamese rate-limit cooldowns clearly", () => {
    expect(formatRetryAfterVi(45)).toBe("45 giây")
    expect(formatRetryAfterVi(125)).toBe("3 phút")
  })

  it("auto-detects links, VN phones, bare bank accounts (revealing bank selector), bank-prefixed accounts, and free text", () => {
    // Give campaign link
    const giveUrl = detectSmartCheckerInput("https://give.vn/chien-dich/hoc-bong-2026")
    expect(giveUrl.kind).toBe("give_campaign")
    expect(giveUrl.campaignSlug).toBe("hoc-bong-2026")
    expect(giveUrl.needsBankSelector).toBe(false)
    expect(giveUrl.echoVi).toContain("chiến dịch Give.vn")

    // External Facebook / Telegram / web links — never reveal bank selector
    const fbUrl = detectSmartCheckerInput("https://facebook.com/keu-goi-tu-thien")
    expect(fbUrl.kind).toBe("url")
    expect(fbUrl.needsBankSelector).toBe(false)
    expect(fbUrl.echoVi).toBe("Đang kiểm tra: đường dẫn Facebook")

    const tgUrl = detectSmartCheckerInput("t.me/charity_group")
    expect(tgUrl.kind).toBe("url")
    expect(tgUrl.normalizedUrl).toBe("https://t.me/charity_group")
    expect(tgUrl.needsBankSelector).toBe(false)
    expect(tgUrl.echoVi).toBe("Đang kiểm tra: đường dẫn Telegram")

    const webUrl = detectSmartCheckerInput("https://example.org/bai-viet/123")
    expect(webUrl.kind).toBe("url")
    expect(webUrl.needsBankSelector).toBe(false)
    expect(webUrl.echoVi).toContain("đường dẫn bài đăng")

    // VN mobile phone — masked echo, never reveals bank selector
    const phone = detectSmartCheckerInput("0901 234 545")
    expect(phone.kind).toBe("phone")
    expect(phone.normalizedPhone).toBe("0901234545")
    expect(phone.needsBankSelector).toBe(false)
    expect(phone.echoVi).toBe("Đang kiểm tra: SĐT 090***45")

    const phoneIntl = detectSmartCheckerInput("+84 912.345.678")
    expect(phoneIntl.kind).toBe("phone")
    expect(phoneIntl.normalizedPhone).toBe("0912345678")
    expect(phoneIntl.echoVi).toBe("Đang kiểm tra: SĐT 091***78")

    // Bare bank account number — reveals bank selector & updates echo once bank selected
    const bareBank = detectSmartCheckerInput("19034567891234")
    expect(bareBank.kind).toBe("bank_account")
    expect(bareBank.accountNumber).toBe("19034567891234")
    expect(bareBank.needsBankSelector).toBe(true)
    expect(bareBank.echoVi).toContain("số tài khoản …1234")
    expect(bareBank.checkedEchoVi).toBe("Đã kiểm tra định dạng: số tài khoản …1234 (chưa chọn ngân hàng)")

    const bareBankWithSelected = detectSmartCheckerInput("19034567891234", "970416")
    expect(bareBankWithSelected.kind).toBe("bank_account")
    expect(bareBankWithSelected.bankBin).toBe("970416")
    expect(bareBankWithSelected.needsBankSelector).toBe(true)
    expect(bareBankWithSelected.echoVi).toBe("Đang kiểm tra: số tài khoản ACB …1234")

    // Bank name + account number in text — auto-resolves bank BIN directly
    const prefixedBank = detectSmartCheckerInput("ACB 19034567891234")
    expect(prefixedBank.kind).toBe("bank_account")
    expect(prefixedBank.bankBin).toBe("970416")
    expect(prefixedBank.accountNumber).toBe("19034567891234")
    expect(prefixedBank.needsBankSelector).toBe(false)
    expect(prefixedBank.echoVi).toBe("Đang kiểm tra: số tài khoản ACB …1234")

    // Explicit STK prefix preserves bank_account even for 09... 10-digit account numbers
    const stkPrefix = detectSmartCheckerInput("STK 0912345678")
    expect(stkPrefix.kind).toBe("bank_account")
    expect(stkPrefix.needsBankSelector).toBe(true)

    // Explicit STK prefix + bank token with punctuation (e.g. "STK: ACB 19034567891234")
    const stkBankPrefix = detectSmartCheckerInput("STK: ACB 19034567891234")
    expect(stkBankPrefix.kind).toBe("bank_account")
    expect(stkBankPrefix.bankBin).toBe("970416")
    expect(stkBankPrefix.needsBankSelector).toBe(false)

    // Realistic long Facebook URL (450+ chars, within 2048-char cap) is detected as a link
    const mediumLongUrl = `https://facebook.com/posts/${"a".repeat(410)}`
    const detectedMediumLongUrl = detectSmartCheckerInput(mediumLongUrl)
    expect(detectedMediumLongUrl.kind).toBe("url")
    expect(detectedMediumLongUrl.needsBankSelector).toBe(false)

    // Oversized >2048-char URL falls back to free text so socialUrl MAX_LINK_URL_CHARS Zod cap never rejects it
    const oversizedUrl = `https://facebook.com/posts/${"a".repeat(2050)}`
    const detectedOversizedUrl = detectSmartCheckerInput(oversizedUrl)
    expect(detectedOversizedUrl.kind).toBe("text")
    expect(detectedOversizedUrl.needsBankSelector).toBe(false)

    // Free-text campaign callout — never reveals bank selector
    const freeText = detectSmartCheckerInput("Mọi người ơi chuyển khoản gấp giúp bé mổ tim hôm nay nhé")
    expect(freeText.kind).toBe("text")
    expect(freeText.needsBankSelector).toBe(false)
    expect(freeText.echoVi).toBe("Đang kiểm tra: nội dung bài kêu gọi")
  })

  it("enforces the critical Traffic-Light safety rule: insufficient/unverified/degraded data ALWAYS returns neutral grey, NEVER green", () => {
    // 1. Unknown phone not in scam list (only 1 pillar checked, zero verified identity) -> MUST be neutral
    const singleUnknownPhone = classifyTrafficLightVerdict(makeInsufficientDataReport())
    expect(singleUnknownPhone.tone).toBe("neutral")
    expect(singleUnknownPhone.badgeTone).toBe("neutral")
    expect(singleUnknownPhone.headlineVi).toBe("Chưa đủ dữ liệu để kết luận")

    // 2. Zero checked pillars -> MUST be neutral
    const zeroChecked = classifyTrafficLightVerdict(
      makeInsufficientDataReport({
        pillars: {
          phone: { pillar: "phone", labelVi: "SĐT", score: 0, level: "low", checked: false, signals: [] },
          bank_account: { pillar: "bank_account", labelVi: "TK", score: 0, level: "low", checked: false, signals: [] },
          organizer: { pillar: "organizer", labelVi: "TC", score: 0, level: "low", checked: false, signals: [] },
          campaign_content: {
            pillar: "campaign_content",
            labelVi: "ND",
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
        },
        dosafe: { status: "skipped", verdicts: [] },
      })
    )
    expect(zeroChecked.tone).toBe("neutral")
    expect(zeroChecked.headlineVi).toBe("Chưa đủ dữ liệu để kết luận")

    // 3. Self-reported matching accountName === organizerName (`bank-holder-name-match`) with ZERO Give DB verification -> MUST stay neutral (never false green!)
    const selfReportedMatch = classifyTrafficLightVerdict(
      makeInsufficientDataReport({
        pillars: {
          phone: { pillar: "phone", labelVi: "SĐT", score: 0, level: "low", checked: false, signals: [] },
          bank_account: {
            pillar: "bank_account",
            labelVi: "TK",
            score: 0,
            level: "low",
            checked: true,
            signals: [
              {
                id: "bank-holder-name-match",
                pillar: "bank_account",
                severity: "pass",
                titleVi: "Tên chủ tài khoản trùng khớp tên pháp lý người tổ chức",
                detailVi: "Khớp tên nhập tay.",
                source: "rules",
              },
            ],
          },
          organizer: {
            pillar: "organizer",
            labelVi: "TC",
            score: 0,
            level: "low",
            checked: true,
            signals: [],
          },
          campaign_content: {
            pillar: "campaign_content",
            labelVi: "ND",
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
        },
        dosafe: { status: "skipped", verdicts: [] },
      })
    )
    expect(selfReportedMatch.tone).toBe("neutral")
    expect(selfReportedMatch.headlineVi).toBe("Chưa đủ dữ liệu để kết luận")

    // 4. Degraded DOSafe (unavailable / rate_limited / partial) even on verified low-risk -> MUST be neutral, expose dosafeDegraded=true, and lead with degradation reason
    for (const status of ["unavailable", "rate_limited", "partial"] as const) {
      const degraded = classifyTrafficLightVerdict({
        ...makeVerifiedTransparentReport(),
        dosafe: { status, verdicts: [] },
      })
      expect(degraded.tone).toBe("neutral")
      expect(degraded.dosafeDegraded).toBe(true)
      expect(degraded.headlineVi).toBe("Chưa đủ dữ liệu để kết luận")
      expect(degraded.reasonsVi[0]).toContain("tạm thời chưa phản hồi đầy đủ")
    }

    // 5. DOSafe verdict with riskLevel="high" (even if flagged=false, riskScore=20) MUST elevate to danger
    const dosafeHighRiskLevel = classifyTrafficLightVerdict(
      makeInsufficientDataReport({
        dosafe: {
          status: "ok",
          verdicts: [
            {
              entityType: "phone",
              entityIdMasked: "****5678",
              riskScore: 20,
              riskLevel: "high",
              flagged: false,
              categories: [],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
          ],
        },
      })
    )
    expect(dosafeHighRiskLevel.tone).toBe("danger")
    expect(dosafeHighRiskLevel.dosafeDegraded).toBe(false)

    // 6. Verified multi-pillar transparent report -> green (`safe`)
    const verifiedSafe = classifyTrafficLightVerdict(makeVerifiedTransparentReport())
    expect(verifiedSafe.tone).toBe("safe")
    expect(verifiedSafe.dosafeDegraded).toBe(false)
    expect(verifiedSafe.badgeTone).toBe("brand")
    expect(verifiedSafe.reasonsVi.length).toBeGreaterThanOrEqual(1)
    expect(verifiedSafe.reasonsVi.length).toBeLessThanOrEqual(3)

    // 7. Suspicious / critical report -> red (`danger`), top 3 bullets free of internal jargon (including "NĐ 93")
    const danger = classifyTrafficLightVerdict(makeSampleReport())
    expect(danger.tone).toBe("danger")
    expect(danger.badgeTone).toBe("danger")
    expect(danger.reasonsVi).toHaveLength(3)
    const internalJargonRe = /DOSafe|Give DB|Nghị định 93|NĐ\s*93|4 lớp/i
    expect(danger.headlineVi).not.toMatch(internalJargonRe)
    expect(danger.guidanceVi).not.toMatch(internalJargonRe)
    for (const reason of [...danger.reasonsVi, ...verifiedSafe.reasonsVi, ...singleUnknownPhone.reasonsVi]) {
      expect(reason).not.toMatch(internalJargonRe)
    }
  })
})

describe("AiCheckerClient interactive behavior (DOS/Give#1034 UX Wave 2C)", () => {
  it("renders Zalo-style 1-box input, reveals bank picker ONLY for bare bank accounts, submits normalized payloads, and renders Traffic-Light verdict + collapsed details", async () => {
    const receivedFormDatas: FormData[] = []
    const actionMock = vi.fn<PublicAiCheckAction>(async (_prev, formData) => {
      receivedFormDatas.push(formData)
      const presetId = formData.get("presetId")
      if (presetId === "suspicious_sample") {
        return {
          ok: true,
          status: "demo",
          presetId: "suspicious_sample",
          report: makeSampleReport(),
          submittedAt: 1001,
        } satisfies PublicAiCheckResult
      }
      if (presetId === "transparent_sample") {
        return {
          ok: true,
          status: "demo",
          presetId: "transparent_sample",
          report: makeVerifiedTransparentReport(),
          submittedAt: 1002,
        } satisfies PublicAiCheckResult
      }
      return {
        ok: true,
        status: "completed",
        report: makeInsufficientDataReport(),
        submittedAt: 1003,
      } satisfies PublicAiCheckResult
    })

    act(() => {
      root.render(createElement(AiCheckerClient, { action: actionMock }))
    })

    // Zero old 3-tab strip; strictly 1 primary button; zero nested cards
    expect(container.querySelector("[data-checker-tab]")).toBeNull()
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)

    // Accessible polite live region and honeypot
    expect(container.querySelector('[data-checker-results][aria-live="polite"]')).not.toBeNull()
    const honeypot = container.querySelector<HTMLInputElement>('input[name="website"]')
    expect(honeypot).not.toBeNull()
    expect(honeypot?.tabIndex).toBe(-1)

    const smartTextarea = container.querySelector<HTMLTextAreaElement>("[data-smart-input]")!
    expect(smartTextarea).not.toBeNull()

    // 1. Typing a Facebook URL shows echo and does NOT reveal bank picker
    setControlValue(smartTextarea, "https://facebook.com/keu-goi-khan")
    expect(container.querySelector('[data-smart-detection-echo="url"]')?.textContent).toContain("đường dẫn Facebook")
    expect(container.querySelector("[data-smart-bank-picker]")).toBeNull()

    // 2. Typing a VN phone number shows masked echo and does NOT reveal bank picker
    setControlValue(smartTextarea, "0901234545")
    expect(container.querySelector('[data-smart-detection-echo="phone"]')?.textContent).toContain("SĐT 090***45")
    expect(container.querySelector("[data-smart-bank-picker]")).toBeNull()

    // 3. Typing a bare bank account reveals the 47-bank selector!
    setControlValue(smartTextarea, "19034567891234")
    expect(container.querySelector('[data-smart-detection-echo="bank_account"]')?.textContent).toContain("…1234")
    const smartBankSelect = container.querySelector<HTMLSelectElement>("[data-smart-bank-picker] select")!
    expect(smartBankSelect).not.toBeNull()
    const optionValues = Array.from(smartBankSelect.options)
      .map((opt) => opt.value)
      .filter(Boolean)
    expect(optionValues.length).toBe(Object.keys(VN_BANK_BIN_TO_DOSAFE_CODE).length)
    expect(optionValues).toContain("970436")
    expect(optionValues).toContain("970416")

    // Selecting ACB updates live echo to "Đang kiểm tra: số tài khoản ACB …1234"
    setControlValue(smartBankSelect, "970416")
    expect(container.querySelector('[data-smart-detection-echo="bank_account"]')?.textContent).toBe(
      "Đang kiểm tra: số tài khoản ACB …1234"
    )

    // Submitting sends normalized accountNumber + bankBin and renders NEUTRAL grey verdict (NEVER green) for insufficient data
    const submitBtn = container.querySelector<HTMLButtonElement>("[data-submit-check]")!
    await act(async () => {
      submitBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn })
      )
    })

    expect(receivedFormDatas).toHaveLength(1)
    expect(receivedFormDatas[0].get("mode")).toBe("manual")
    expect(receivedFormDatas[0].get("accountNumber")).toBe("19034567891234")
    expect(receivedFormDatas[0].get("bankBin")).toBe("970416")

    const neutralVerdict = container.querySelector('[data-traffic-light-verdict="neutral"]')!
    expect(neutralVerdict).not.toBeNull()
    expect(neutralVerdict.textContent).toContain("Chưa đủ dữ liệu để kết luận")
    expect(neutralVerdict.textContent).toContain("Đã kiểm tra: số tài khoản ACB …1234")
    expect(neutralVerdict.className).not.toContain("bg-primary-soft")

    // Trigger subtle suspicious demo chip below the smart box
    const suspiciousBtn = container.querySelector<HTMLButtonElement>('[data-demo-preset="suspicious_sample"]')!
    expect(suspiciousBtn.className).toContain("min-h-11")
    await act(async () => {
      suspiciousBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: suspiciousBtn })
      )
    })

    const dangerVerdict = container.querySelector('[data-traffic-light-verdict="danger"]')!
    expect(dangerVerdict).not.toBeNull()
    expect(dangerVerdict.querySelector("[data-verdict-headline]")?.textContent).not.toMatch(
      /DOSafe|Give DB|Nghị định 93|4 lớp/i
    )
    expect(dangerVerdict.querySelectorAll("[data-verdict-reasons] li")).toHaveLength(3)
    expect(container.querySelector("[data-demo-banner]")).not.toBeNull()
    expect(container.querySelector("[data-open-verification-card]")).not.toBeNull()

    // Full technical breakdown is collapsed inside a native <details> with named group/technical-breakdown
    const breakdownDetails = container.querySelector<HTMLDetailsElement>("[data-technical-breakdown]")!
    expect(breakdownDetails).not.toBeNull()
    expect(breakdownDetails.open).toBe(false)
    expect(breakdownDetails.className).toContain("group/technical-breakdown")
    expect(breakdownDetails.className).not.toMatch(/(?:^|\s)group(?:\s|$)/)
    expect(breakdownDetails.querySelector("summary")?.textContent).toContain("Xem chi tiết các hạng mục kiểm tra")
    const breakdownChevron = breakdownDetails.querySelector("summary svg")
    expect(breakdownChevron?.getAttribute("class")).toContain("group-open/technical-breakdown:rotate-180")
    expect(breakdownChevron?.getAttribute("class")).toContain("motion-reduce:transition-none")
    expect(breakdownDetails.querySelector("[data-overall-score]")?.textContent).toBe("84/100")

    // Inside breakdown: DOSafe verdicts, AI synthesis, 4 pillars, safe https link, blocked javascript: link
    const dosafeSection = breakdownDetails.querySelector('[data-dosafe-status="ok"]')!
    expect(dosafeSection.textContent).toContain("****8899")
    expect(dosafeSection.textContent).toContain("Liên kết cụm cảnh báo")
    expect(dosafeSection.textContent).toContain("DOSafe Community")
    expect(dosafeSection.textContent).toContain("charity_impersonation")

    const aiSection = breakdownDetails.querySelector('[data-ai-synthesis="ok"]')!
    expect(aiSection.textContent).toContain("tối đa 90 ngày")
    expect(aiSection.textContent).toContain("Yêu cầu sao kê tài khoản riêng")

    expect(breakdownDetails.querySelectorAll("[data-pillar-row]")).toHaveLength(4)
    expect(breakdownDetails.textContent).toContain("inbox nhận stk nhanh kẻo không kịp")
    expect(breakdownDetails.querySelector('a[href="https://dosafe.vn/report/demo"]')).not.toBeNull()
    expect(breakdownDetails.querySelector('a[href^="javascript:"]')).toBeNull()

    // Zero nested cards and zero raw Tailwind palette classes even after rendering full report
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)
    expect(container.innerHTML).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue)-/
    )
  })

  it("uploads/pastes a PNG to POST /api/ai-checker/scan-image, renders masked extraction + verdict, prefills advanced details, and opens VerificationCardModal", async () => {
    const sampleScan = makeSampleImageScanResponse()
    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(JSON.stringify(sampleScan), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    })
    vi.stubGlobal("fetch", fetchMock)

    const writeTextMock = vi.fn<(text: string) => Promise<void>>(async () => {})
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    })

    const noopAction = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "ignored",
      submittedAt: 1,
    }))

    act(() => {
      root.render(createElement(AiCheckerClient, { action: noopAction }))
    })

    // Simulate pasting a PNG image on window
    const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "fb-post.png", { type: "image/png" })
    const pasteEvent = new Event("paste", { bubbles: true, cancelable: true })
    Object.defineProperty(pasteEvent, "clipboardData", {
      value: {
        files: [pngFile],
        items: [],
      },
    })

    await act(async () => {
      window.dispatchEvent(pasteEvent)
    })

    // Verify POST /api/ai-checker/scan-image called with FormData (`image`)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [requestUrl, requestInit] = fetchMock.mock.calls[0]!
    expect(requestUrl).toBe("/api/ai-checker/scan-image")
    expect(requestInit?.method).toBe("POST")
    expect(requestInit?.body).toBeInstanceOf(FormData)
    const sentImage = (requestInit?.body as FormData).get("image")
    expect(sentImage).toBeInstanceOf(File)

    // Verify privacy banner, preview image, and zero jargon
    const decree13Banner = container.querySelector("[data-decree-13-banner]")!
    expect(decree13Banner).not.toBeNull()
    expect(decree13Banner.textContent).toContain("Xử lý tạm thời để phân tích, không lưu trữ")
    expect(decree13Banner.textContent).toContain("hoàn toàn không lưu lại trên máy chủ hay cơ sở dữ liệu")
    const previewImg = container.querySelector<HTMLImageElement>("img[data-image-scan-preview]")!
    expect(previewImg).not.toBeNull()
    expect(previewImg.alt).toBe("Xem trước ảnh chụp đang chọn trên trình duyệt")
    expect(container.textContent).toContain("Ảnh xem trước tạm thời ngay trên trình duyệt (không lưu trữ)")

    const renderedCopy = [
      container.textContent ?? "",
      ...Array.from(container.querySelectorAll("[aria-label], [alt], [placeholder], [title]")).flatMap((el) => [
        el.getAttribute("aria-label") ?? "",
        el.getAttribute("alt") ?? "",
        el.getAttribute("placeholder") ?? "",
        el.getAttribute("title") ?? "",
      ]),
    ].join(" ")
    expect(renderedCopy).not.toMatch(
      /(?<![\p{L}\p{N}_])(?:BigInt|RAM|PII)(?![\p{L}\p{N}_])|zero-PII|Web\s*Crypto|UTF-8\s*BOM/iu
    )

    // Verify extracted Decree 13 summary card + visual red flags + Traffic-Light verdict
    const extractionCard = container.querySelector("[data-image-extraction-card]")!
    expect(extractionCard).not.toBeNull()
    expect(extractionCard.textContent).toContain("09****678")
    expect(extractionCard.textContent).toContain("****0123")
    expect(extractionCard.textContent).toContain("Techcombank")
    expect(extractionCard.textContent).toContain("970407")
    // Raw unmasked phone/account MUST NEVER appear inside the displayed extraction card
    expect(extractionCard.textContent).not.toContain("0912345678")
    expect(extractionCard.textContent).not.toContain("19034567890123")

    const redFlags = container.querySelector("[data-visual-red-flags]")!
    expect(redFlags).not.toBeNull()
    expect(redFlags.textContent).toContain("Phông chữ số tiền trên ảnh có dấu hiệu lệch")

    expect(container.querySelector('[data-traffic-light-verdict="danger"]')).not.toBeNull()
    expect(container.querySelector("[data-overall-score]")?.textContent).toBe("84/100")

    // Open VerificationCardModal and verify Decree 13 masked Zalo caption copy + PNG export button
    expect(document.body.querySelector("[data-verification-card-modal]")).toBeNull()
    const openModalBtn = container.querySelector<HTMLButtonElement>("[data-open-verification-card]")!
    await act(async () => {
      openModalBtn.click()
    })

    const modal = await waitForVerificationCardModal()
    expect(modal).not.toBeNull()
    expect(modal.textContent).toContain("SĐT & số tài khoản trên thẻ và bài đăng đã được tự động che theo Nghị định 13")
    expect(modal.querySelector("img[data-verification-card-preview]")).not.toBeNull()
    expect(modal.querySelector("[data-download-card-png]")).not.toBeNull()

    const copyZaloBtn = modal.querySelector<HTMLButtonElement>("[data-copy-zalo-caption]")!
    await act(async () => {
      copyZaloBtn.click()
    })
    expect(writeTextMock).toHaveBeenCalledTimes(1)
    const copiedZalo = writeTextMock.mock.calls[0]?.[0] ?? ""
    expect(copiedZalo).toContain("09****678")
    expect(copiedZalo).toContain("****0123")
    expect(copiedZalo).toContain("https://give.vn/kiem-tra")
    expect(copiedZalo).not.toContain("https://give.vn/kiem-tra-ai")
    expect(copiedZalo).not.toContain("0912345678")
    expect(copiedZalo).not.toContain("19034567890123")
    expect(modal.querySelector("[data-card-copy-status]")?.textContent).toContain("Đã sao chép bài đăng Zalo")

    // Close modal via close button
    const closeBtn = modal.querySelector<HTMLButtonElement>('[data-slot="dialog-close"]')!
    act(() => {
      closeBtn.click()
    })

    // Click "Chỉnh sửa & kiểm tra lại thủ công" and confirm advanced <details> opens with prefilled values
    const editManualBtn = container.querySelector<HTMLButtonElement>("[data-edit-extracted-manual]")!
    act(() => {
      editManualBtn.click()
    })

    const advDetails = container.querySelector<HTMLDetailsElement>("[data-advanced-details]")!
    expect(advDetails.open).toBe(true)
    expect(container.querySelector<HTMLInputElement>('input[name="phone"]')?.value).toBe("0912345678")
    expect(container.querySelector<HTMLSelectElement>('select[name="bankBin"]')?.value).toBe("970407")
    expect(container.querySelector<HTMLInputElement>('input[name="accountNumber"]')?.value).toBe("19034567890123")
    expect(container.querySelector<HTMLInputElement>('input[name="accountName"]')?.value).toBe("NGUYEN VAN A")
    expect(container.querySelector<HTMLInputElement>('input[name="organizerName"]')?.value).toBe(
      "Nhóm Thiện Nguyện Khẩn Cấp"
    )
    expect(container.querySelector<HTMLInputElement>('input[name="campaignTitle"]')?.value).toBe(
      "Kêu gọi hỗ trợ ca mổ khẩn cấp"
    )
    expect(container.querySelector<HTMLInputElement>('input[name="goalAmountVnd"]')?.value).toBe("50000000")
  })

  it("handles 503 AI_UNAVAILABLE and 429 RATE_LIMITED scan errors with 1-tap advanced details fallback", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: false,
            code: "AI_UNAVAILABLE",
            error: "Dịch vụ quét ảnh AI tạm thời chưa sẵn sàng.",
          }),
          { status: 503, headers: { "content-type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: false,
            code: "RATE_LIMITED",
            error: "Bạn đã dùng hết 5 lượt quét ảnh AI trong 15 phút qua.",
            retryAfterSeconds: 120,
          }),
          { status: 429, headers: { "content-type": "application/json" } }
        )
      )
    vi.stubGlobal("fetch", fetchMock)

    const noopAction = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "ignored",
      submittedAt: 1,
    }))

    act(() => {
      root.render(createElement(AiCheckerClient, { action: noopAction }))
    })

    const fileInput = container.querySelector<HTMLInputElement>("[data-image-scan-input]")!
    const file1 = new File([new Uint8Array([0xff, 0xd8, 0xff])], "receipt.jpg", { type: "image/jpeg" })
    Object.defineProperty(fileInput, "files", { value: [file1], configurable: true })

    // 503 error
    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }))
    })
    const err503 = container.querySelector("[data-image-scan-error]")!
    expect(err503).not.toBeNull()
    expect(err503.textContent).toContain("Dịch vụ quét ảnh AI tạm thời chưa sẵn sàng")

    // 429 error + click manual fallback button opens advanced <details>
    const file2 = new File([new Uint8Array([0xff, 0xd8, 0xff])], "receipt2.jpg", { type: "image/jpeg" })
    Object.defineProperty(fileInput, "files", { value: [file2], configurable: true })
    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }))
    })
    const err429 = container.querySelector("[data-image-scan-error]")!
    expect(err429.textContent).toContain("5 lượt quét ảnh AI")

    const fallbackBtn = container.querySelector<HTMLButtonElement>("[data-image-scan-manual-fallback]")!
    act(() => {
      fallbackBtn.click()
    })
    expect(container.querySelector<HTMLDetailsElement>("[data-advanced-details]")?.open).toBe(true)
  })

  it("renders rate-limited alerts cleanly inside the polite live region", async () => {
    const rateLimitedAction = vi.fn<PublicAiCheckAction>(async () => ({
      ok: false,
      status: "rate_limited",
      retryAfterSeconds: 180,
      limit: 6,
      message: "Bạn đã sử dụng hết 6 lượt kiểm tra trực tiếp trong 15 phút qua. Vui lòng thử lại sau 3 phút.",
      submittedAt: 2001,
    }))

    act(() => {
      root.render(createElement(AiCheckerClient, { action: rateLimitedAction }))
    })

    const smartTextarea = container.querySelector<HTMLTextAreaElement>("[data-smart-input]")!
    setControlValue(smartTextarea, "https://give.vn/chien-dich/hoc-bong-2026")

    const submitBtn = container.querySelector<HTMLButtonElement>("[data-submit-check]")!
    await act(async () => {
      submitBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn })
      )
    })

    const alertBox = container.querySelector("[data-checker-error]")
    expect(alertBox).not.toBeNull()
    expect(alertBox?.textContent).toContain("6 lượt")
    expect(alertBox?.textContent).toContain("3 phút")
  })

  it("renders non-flagged safe organization verdicts as neutral grey traffic-light and preserves #1009 caveat note inside details", async () => {
    const safeOrgAction = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "completed",
      report: makeInsufficientDataReport({
        overallScore: 15,
        riskLevel: "low",
        dosafe: {
          status: "ok",
          verdicts: [
            {
              entityType: "organization",
              entityIdMasked: "Công ty TNHH DOS",
              riskScore: 15,
              riskLevel: "safe",
              flagged: false,
              categories: [],
              sources: ["dosafe"],
              signals: [],
              clusterLinked: false,
            },
          ],
        },
      }),
      submittedAt: 3001,
    }))

    act(() => {
      root.render(createElement(AiCheckerClient, { action: safeOrgAction }))
    })

    const smartTextarea = container.querySelector<HTMLTextAreaElement>("[data-smart-input]")!
    setControlValue(smartTextarea, "Công ty TNHH DOS")

    const submitBtn = container.querySelector<HTMLButtonElement>("[data-submit-check]")!
    await act(async () => {
      submitBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn })
      )
    })

    // Top-level verdict MUST be neutral grey ("Chưa đủ dữ liệu để kết luận"), NEVER green!
    const verdictCard = container.querySelector('[data-traffic-light-verdict="neutral"]')!
    expect(verdictCard).not.toBeNull()
    expect(verdictCard.textContent).toContain("Chưa đủ dữ liệu để kết luận")
    expect(verdictCard.innerHTML).not.toContain("bg-primary-soft")

    // Inside technical breakdown details, #1009 organization caveat & neutral tone remain intact
    const verdictRow = container.querySelector("[data-dosafe-verdict]")!
    expect(verdictRow).not.toBeNull()
    expect(verdictRow.textContent).toContain("Tên tổ chức (nhập tay)")
    expect(verdictRow.textContent).toContain("Chưa thấy cảnh báo")
    expect(verdictRow.textContent).toContain(DOSAFE_ORGANIZATION_VERDICT_NOTE_VI)
    expect(verdictRow.innerHTML).not.toContain("bg-primary-soft")
  })

  it("snapshots submitted entity metadata for VerificationCardModal, resets smartBankBin on account switch, and auto-opens advanced details on field validation error", async () => {
    const actionMock = vi
      .fn<PublicAiCheckAction>()
      .mockResolvedValueOnce({
        ok: true,
        status: "completed",
        report: makeSampleReport(),
        submittedAt: 4001,
      })
      .mockResolvedValueOnce({
        ok: false,
        status: "validation_error",
        message: "Vui lòng kiểm tra lại các trường thông tin được đánh dấu bên dưới.",
        fieldErrors: {
          goalAmountVnd: "Mục tiêu kêu gọi chỉ nên gồm chữ số VNĐ.",
        },
        submittedAt: 4002,
      })

    const writeTextMock = vi.fn<(text: string) => Promise<void>>(async () => {})
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    })

    act(() => {
      root.render(createElement(AiCheckerClient, { action: actionMock }))
    })

    const smartTextarea = container.querySelector<HTMLTextAreaElement>("[data-smart-input]")!
    const submitBtn = container.querySelector<HTMLButtonElement>("[data-submit-check]")!

    // Submit Scammer A bare bank account + ACB
    setControlValue(smartTextarea, "19034567891234")
    const bankSelect = container.querySelector<HTMLSelectElement>("[data-smart-bank-picker] select")!
    setControlValue(bankSelect, "970416")
    await act(async () => {
      submitBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn })
      )
    })

    // Type Innocent Person B's phone number WITHOUT submitting — share card must still keep Scammer A's submitted snapshot!
    setControlValue(smartTextarea, "0988777666")
    // Typing a new bare bank account resets stale ACB selection
    setControlValue(smartTextarea, "888899990000")
    expect(container.querySelector<HTMLSelectElement>("[data-smart-bank-picker] select")?.value).toBe("")

    const openModalBtn = container.querySelector<HTMLButtonElement>("[data-open-verification-card]")!
    await act(async () => {
      openModalBtn.click()
    })
    const modal = await waitForVerificationCardModal()
    const copyZaloBtn = modal.querySelector<HTMLButtonElement>("[data-copy-zalo-caption]")!
    await act(async () => {
      copyZaloBtn.click()
    })
    const copiedZalo = writeTextMock.mock.calls[0]?.[0] ?? ""
    expect(copiedZalo).toContain("****1234")
    expect(copiedZalo).not.toContain("0000")
    expect(copiedZalo).not.toContain("666")

    // Close modal and trigger hidden advanced field validation error -> <details> auto-opens!
    act(() => {
      modal.querySelector<HTMLButtonElement>('[data-slot="dialog-close"]')?.click()
    })
    expect(container.querySelector<HTMLDetailsElement>("[data-advanced-details]")?.open).toBe(false)
    await act(async () => {
      submitBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn })
      )
    })
    expect(container.querySelector<HTMLDetailsElement>("[data-advanced-details]")?.open).toBe(true)

    // Pasting a Give campaign URL still submits mode="campaign" even when advanced details hold prior text
    const orgInput = container.querySelector<HTMLInputElement>('input[name="organizerName"]')!
    setControlValue(orgInput, "CLB Cũ")
    setControlValue(smartTextarea, "https://give.vn/chien-dich/hoc-bong-2026")
    actionMock.mockResolvedValueOnce({
      ok: true,
      status: "completed",
      report: makeVerifiedTransparentReport(),
      submittedAt: 4003,
    })
    await act(async () => {
      submitBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn })
      )
    })
    const lastFormData = actionMock.mock.calls[2]?.[1]
    expect(lastFormData?.get("mode")).toBe("campaign")
    expect(lastFormData?.get("campaignQuery")).toBe("https://give.vn/chien-dich/hoc-bong-2026")
  })

  it("blocks protocol-relative // and /\\ evidenceUrl links in rendered breakdown while keeping internal relative links (DOS/Give#1039)", async () => {
    const report = makeSampleReport({
      pillars: {
        ...makeSampleReport().pillars,
        organizer: {
          pillar: "organizer",
          labelVi: "Người tổ chức",
          score: 40,
          level: "medium",
          checked: true,
          signals: [
            {
              id: "proto-rel-slash",
              pillar: "organizer",
              severity: "warn",
              titleVi: "Liên kết protocol-relative //",
              detailVi: "Không được render thành thẻ a.",
              source: "rules",
              evidenceUrl: "//evil.example/phish",
            },
            {
              id: "proto-rel-backslash",
              pillar: "organizer",
              severity: "warn",
              titleVi: "Liên kết protocol-relative /\\",
              detailVi: "Không được render thành thẻ a.",
              source: "rules",
              evidenceUrl: "/\\evil.example/phish",
            },
            {
              id: "safe-internal-path",
              pillar: "organizer",
              severity: "info",
              titleVi: "Liên kết nội bộ hợp lệ",
              detailVi: "Được phép render thành thẻ Link nội bộ.",
              source: "give_db",
              evidenceUrl: "/chien-dich/hoc-bong-2026",
            },
          ],
        },
      },
    })

    const actionMock = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "completed",
      report,
      submittedAt: 5001,
    }))

    act(() => {
      root.render(createElement(AiCheckerClient, { action: actionMock }))
    })

    const smartTextarea = container.querySelector<HTMLTextAreaElement>("[data-smart-input]")!
    setControlValue(smartTextarea, "0901234545")
    const submitBtn = container.querySelector<HTMLButtonElement>("[data-submit-check]")!
    await act(async () => {
      submitBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn })
      )
    })

    const breakdownDetails = container.querySelector<HTMLDetailsElement>("[data-technical-breakdown]")!
    expect(breakdownDetails.querySelector('a[href="//evil.example/phish"]')).toBeNull()
    expect(breakdownDetails.querySelector('a[href="/\\\\evil.example/phish"]')).toBeNull()
    expect(breakdownDetails.querySelector('a[href="/chien-dich/hoc-bong-2026"]')).not.toBeNull()
  })

  it("uses plain Vietnamese across bank selector, breakdown chrome, and status variants with zero DOSafe/DOS Claw/NAPAS/4 lớp jargon (DOS/Give#1128)", async () => {
    const jargonRe = /DOSafe|DOS\s*Claw|\bNAPAS\b|4\s*lớp/i
    const statuses: ScreeningReport["dosafe"]["status"][] = ["ok", "partial", "rate_limited", "unavailable", "skipped"]
    let callCount = 0
    const actionMock = vi.fn<PublicAiCheckAction>(async () => {
      const status = statuses[callCount % statuses.length]
      callCount += 1
      return {
        ok: true,
        status: "completed",
        report: makeInsufficientDataReport({
          overallScore: 22,
          riskLevel: "low",
          dosafe: {
            status,
            verdicts:
              status === "ok"
                ? [
                    {
                      entityType: "phone",
                      entityIdMasked: "090****45",
                      riskScore: 10,
                      riskLevel: "safe",
                      flagged: false,
                      categories: [],
                      sources: ["Cộng đồng"],
                      signals: [],
                      clusterLinked: false,
                    },
                  ]
                : [],
          },
          ai: {
            status: callCount % 2 === 0 ? "skipped_no_key" : "timeout",
            decree93Gaps: [],
            recommendedChecksVi: [],
          },
          pillars: {
            ...makeInsufficientDataReport().pillars,
            phone: {
              pillar: "phone",
              labelVi: "Số điện thoại",
              score: 10,
              level: "low",
              checked: true,
              signals: [
                {
                  id: "phone-clean-signal",
                  pillar: "phone",
                  severity: "pass",
                  titleVi: "Chưa ghi nhận cảnh báo lừa đảo",
                  detailVi: "Chưa thấy báo cáo rủi ro trùng khớp.",
                  source: "dosafe",
                },
              ],
            },
          },
        }),
        submittedAt: 6000 + callCount,
      }
    })

    act(() => {
      root.render(createElement(AiCheckerClient, { action: actionMock }))
    })

    // Trigger bare bank account input so the bank selector option renders
    const smartTextarea = container.querySelector<HTMLTextAreaElement>("[data-smart-input]")!
    setControlValue(smartTextarea, "12345678")
    expect(container.querySelector("[data-smart-bank-picker]")?.textContent).toContain("47 ngân hàng Việt Nam")
    expect(container.textContent).not.toMatch(jargonRe)

    const submitBtn = container.querySelector<HTMLButtonElement>("[data-submit-check]")!
    for (let i = 0; i < statuses.length; i += 1) {
      await act(async () => {
        submitBtn.form?.dispatchEvent(
          new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn })
        )
      })
      expect(container.textContent).not.toMatch(jargonRe)
    }
  })

  it("lazy-loads VerificationCardModal via next/dynamic (ssr: false) and mounts only when opened (DOS/Give#1155)", () => {
    const clientSrc = readFileSync(resolve(__dirname, "./AiCheckerClient.tsx"), "utf8")
    expect(clientSrc).toContain('import dynamic from "next/dynamic"')
    expect(clientSrc).toContain("ssr: false")
    expect(clientSrc).not.toMatch(/^import\s+\{\s*VerificationCardModal\b/m)
    expect(clientSrc).toContain('import("./VerificationCardModal")')
    expect(clientSrc).toContain('import("./VerificationCardModal").catch(() => {})')
    expect(clientSrc).toContain("<VerificationCardErrorBoundary>")

    const noopAction = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "ignored",
      submittedAt: 1,
    }))
    act(() => {
      root.render(createElement(AiCheckerClient, { action: noopAction }))
    })
    expect(document.body.querySelector("[data-verification-card-modal]")).toBeNull()
  })

  it("isolates VerificationCardModal chunk errors in a local error boundary without wiping check results (DOS/Give#1162)", () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    function ThrowingModalChunk(): never {
      throw new Error("ChunkLoadError: Loading verification card chunk failed")
    }

    act(() => {
      root.render(
        createElement(
          "div",
          null,
          createElement("div", { "data-preserved-verdict": "true" }, "Kết quả kiểm tra vẫn giữ nguyên"),
          createElement(VerificationCardErrorBoundary, null, createElement(ThrowingModalChunk))
        )
      )
    })

    const alert = container.querySelector("[data-verification-card-error]")
    expect(alert).not.toBeNull()
    expect(alert?.getAttribute("role")).toBe("alert")
    expect(alert?.textContent).toContain("Công cụ tạm thời chưa tải được — hãy tải lại trang.")
    expect(container.querySelector("[data-preserved-verdict]")?.textContent).toBe("Kết quả kiểm tra vẫn giữ nguyên")
    consoleErrorSpy.mockRestore()
  })

  it("supports ?q= initialQuery prefill without auto-submitting, copies prefill share link, and records clearable in-session comparison history (max 5, client memory only)", async () => {
    const writeTextMock = vi.fn<(text: string) => Promise<void>>(async () => {})
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    })

    let submitSeq = 0
    const actionMock = vi.fn<PublicAiCheckAction>(async () => {
      submitSeq += 1
      return {
        ok: true,
        status: "completed",
        report: makeSampleReport({ overallScore: 60 + submitSeq }),
        submittedAt: 1_770_000_000_000 + submitSeq,
      }
    })

    act(() => {
      root.render(
        createElement(AiCheckerClient, { action: actionMock, initialQuery: "https://give.vn/chien-dich/hoc-bong-2026" })
      )
    })

    // Prefills input cleanly and NEVER auto-fires action on mount
    const textarea = container.querySelector<HTMLTextAreaElement>("[data-smart-input]")!
    expect(textarea.value).toBe("https://give.vn/chien-dich/hoc-bong-2026")
    expect(actionMock).not.toHaveBeenCalled()

    // 1-tap copy share link copies clean https://give.vn/kiem-tra?url=... and announces via polite status
    const copyBtn = container.querySelector<HTMLButtonElement>("[data-copy-prefill-link]")!
    expect(copyBtn).not.toBeNull()
    await act(async () => {
      copyBtn.click()
    })
    expect(writeTextMock).toHaveBeenCalledTimes(1)
    expect(writeTextMock.mock.calls[0]?.[0]).toBe(
      "https://give.vn/kiem-tra?url=https%3A%2F%2Fgive.vn%2Fchien-dich%2Fhoc-bong-2026"
    )
    expect(container.querySelector("[data-copy-prefill-status]")?.textContent).toContain("Đã sao chép đường dẫn")

    // Decree 13 privacy: copy-link button is hidden for raw phone, bank account, free text with PII, or phone URLs
    setControlValue(textarea, "0912345678")
    expect(container.querySelector("[data-copy-prefill-link]")).toBeNull()

    setControlValue(textarea, "STK 0123456789 Vietcombank NGUYEN VAN A")
    expect(container.querySelector("[data-copy-prefill-link]")).toBeNull()

    setControlValue(textarea, "https://zalo.me/0912345678")
    expect(container.querySelector("[data-copy-prefill-link]")).toBeNull()

    setControlValue(textarea, "https://zalo.me/091-234-5678")
    expect(container.querySelector("[data-copy-prefill-link]")).toBeNull()

    setControlValue(textarea, "https://zalo.me/091.234.5678")
    expect(container.querySelector("[data-copy-prefill-link]")).toBeNull()

    // Public social post URL with numeric post ID (not a VN phone) stays shareable
    setControlValue(textarea, "https://facebook.com/groups/thiennguyen/posts/1234567890123456")
    expect(container.querySelector("[data-copy-prefill-link]")).not.toBeNull()

    // Run 6 checks -> in-session comparison strip keeps at most 5 recent items in client memory
    const form = container.querySelector<HTMLFormElement>("[data-checker-form]")!
    for (let i = 0; i < 6; i += 1) {
      setControlValue(textarea, `091234567${i}`)
      await act(async () => {
        form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
      })
    }

    const strip = container.querySelector("[data-session-comparison-strip]")!
    expect(strip).not.toBeNull()
    expect(strip.querySelectorAll("[data-comparison-item]")).toHaveLength(5)
    expect(strip.querySelector("[data-session-comparison-count]")?.textContent).toContain("5/5")

    // Clearable in 1 tap
    const clearHistoryBtn = strip.querySelector<HTMLButtonElement>("[data-clear-session-history]")!
    act(() => {
      clearHistoryBtn.click()
    })
    expect(container.querySelector("[data-session-comparison-strip]")).toBeNull()
  })

  it("renders DOSafe forgery findings, tamper regions, scrubbed extractedHints, and handles 504 SCAN_TIMEOUT gracefully", async () => {
    const forgeryScanResponse: ImageScanResponse = {
      ok: true,
      extraction: {
        sourceKind: "transfer_receipt",
        phones: [],
        bankAccounts: [
          {
            accountNumber: "",
            accountMasked: "****4321",
            bankName: "Vietcombank",
            bankBin: "970436",
            accountHolderName: null,
          },
        ],
        organizerName: null,
        campaignTitle: null,
        storyExcerpt: "Phát hiện vùng chữ số tiền có dấu hiệu chỉnh sửa.",
        amountMentionedVnd: "50000000",
        visualRedFlags: ["Phông chữ số tiền lệch."],
        confidence: "high",
        containsNoFundraisingData: false,
      },
      report: makeSampleReport({ overallScore: 91, riskLevel: "critical" }),
      forgery: {
        verdict: "REJECT",
        finalScore: 0.91,
        layerScores: { classical: 0.88, vlmSemantic: 0.94, ruleBased: 0.72, ttd: 0.9 },
        tamperRegions: [{ x: 100, y: 200, w: 220, h: 50, score: 0.93 }],
        extractedHints: {
          amountVnd: "50000000",
          dateVn: "2026-12-21",
          bankHint: "Vietcombank",
          accountLast4: "4321",
          referenceCodes: ["GV2026ABCD"],
        },
        reasoningVi: "Phát hiện vùng chữ số tiền có dấu hiệu chỉnh sửa.",
        reasons: ["Phông chữ số tiền lệch."],
        fieldChecks: { font_consistency: false },
        disclaimerVi: SCREENING_DISCLAIMER_VI,
        checkedAt: "2026-12-23T11:00:00.000Z",
        zeroAiGatewaySpend: true,
      },
      message: "Phát hiện dấu hiệu nghi chỉnh sửa trên ảnh chứng từ.",
    }

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(forgeryScanResponse), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: false,
            code: "SCAN_TIMEOUT",
            degradedReason: "timeout",
            error: "Hệ thống kiểm tra ảnh chứng từ phản hồi quá thời gian chờ.",
          }),
          { status: 504, headers: { "content-type": "application/json" } }
        )
      )
    vi.stubGlobal("fetch", fetchMock)

    const noopAction = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "ignored",
      submittedAt: 1,
    }))

    act(() => {
      root.render(createElement(AiCheckerClient, { action: noopAction }))
    })

    const fileInput = container.querySelector<HTMLInputElement>("[data-image-scan-input]")!
    const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "receipt.png", { type: "image/png" })
    Object.defineProperty(fileInput, "files", { value: [pngFile], configurable: true })

    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }))
    })

    const forgeryPanel = container.querySelector('[data-image-forgery-panel][data-forgery-verdict="REJECT"]')!
    expect(forgeryPanel).not.toBeNull()
    const forgeryBadge = forgeryPanel.querySelector('[data-forgery-verdict-badge="REJECT"]')!
    expect(forgeryBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(forgeryBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(forgeryBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")

    // Verify overall verdict, extracted image, DOSafe status, AI synthesis, pillar, signal, and comparison strip badges all wrap inside min-w-0 rows (DOS/Give#1348)
    const overallBadge = container.querySelector("[data-overall-risk-badge]")!
    expect(overallBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-7", "py-0.75", "max-w-full", "whitespace-normal"])
    )
    expect(overallBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(overallBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")

    const sessionCountBadge = container.querySelector("[data-session-comparison-count]")!
    expect(sessionCountBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(sessionCountBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")

    for (const selector of [
      "[data-image-extraction-card] span.rounded.font-semibold",
      "[data-dosafe-status] span.rounded.font-semibold",
      "[data-ai-synthesis] span.rounded.font-semibold",
      "[data-pillars-breakdown] span.rounded.font-semibold",
      "[data-comparison-item] span.rounded.font-semibold",
    ]) {
      const badges = Array.from(container.querySelectorAll(selector))
      expect(badges.length).toBeGreaterThan(0)
      for (const badge of badges) {
        const classes = badge.className.split(/\s+/)
        expect(classes).toEqual(expect.arrayContaining(["h-auto", "max-w-full", "whitespace-normal"]))
        expect(classes).not.toContain("whitespace-nowrap")
        expect(badge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
      }
    }

    expect(forgeryPanel.querySelector("[data-forgery-reasoning]")?.textContent).toContain("dấu hiệu chỉnh sửa")
    expect(forgeryPanel.querySelector("[data-forgery-tamper-regions]")?.textContent).toContain("1 vùng nghi vấn")
    expect(forgeryPanel.querySelector("[data-forgery-extracted-hints]")?.textContent).toContain("50.000.000 ₫")
    expect(forgeryPanel.querySelector("[data-forgery-extracted-hints]")?.textContent).toContain("21/12/2026")
    expect(forgeryPanel.querySelector("[data-forgery-extracted-hints]")?.textContent).toContain("****4321")
    expect(forgeryPanel.querySelector("[data-forgery-extracted-hints]")?.textContent).toContain("GV2026ABCD")
    expect(forgeryPanel.querySelector("[data-forgery-disclaimer]")?.textContent).not.toContain("DOSafe")

    // Second upload hits 504 SCAN_TIMEOUT -> shows graceful degraded warning with manual fallback
    Object.defineProperty(fileInput, "files", { value: [pngFile], configurable: true })
    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }))
    })
    expect(container.querySelector("[data-image-scan-error]")?.textContent).toContain("quá thời gian chờ")
  })

  it("renders live platform pills, honest login-wall fallback with 1-tap paste/screenshot actions, and 4-block Decree-13 masked donor report (Give v101E, DOS/Give#1371)", async () => {
    const receivedFormDatas: FormData[] = []
    const loginWallReport = makeSampleReport({
      linkInspection: {
        urlMasked: "facebook.com/groups/tu-thien/posts/998877",
        platform: "facebook",
        platformLabelVi: "Facebook",
        domain: "facebook.com",
        isHttps: true,
        isShortener: false,
        fetchStatus: "login_wall",
        fetchNoteVi: "Facebook yêu cầu đăng nhập nên máy chủ không thể đọc nội dung bài đăng.",
        extractedPhoneCount: 0,
        extractedBankAccountCount: 0,
      },
      completeness: {
        score: 48,
        providedCount: 2,
        missingFactsVi: ["Chưa có nội dung bài đăng để phân tích văn bản kêu gọi."],
      },
      ai: {
        status: "ok",
        model: "google/gemini-2.5-flash",
        summaryVi: "Bài đăng có dấu hiệu tạo áp lực thời gian và thiếu công khai đơn vị phối hợp.",
        accuracyAssessmentVi:
          "Thiếu xác minh tổ chức và tên chủ tài khoản Nguyễn Văn An chưa khớp tổ chức kêu gọi 0912345678.",
        decree93Gaps: ["Chưa nêu rõ thời gian kết thúc tiếp nhận."],
        scamIndicatorsVi: ["Thúc giục chuyển khoản gấp vào tài khoản cá nhân 19034567891234."],
        recommendedChecksVi: ["Đối chiếu sao kê tài khoản riêng trước khi chuyển tiền."],
      },
    })

    const actionMock = vi.fn<PublicAiCheckAction>(async (_prev, formData) => {
      receivedFormDatas.push(formData)
      if (formData.get("presetId") === "transparent_sample") {
        return {
          ok: true,
          status: "demo",
          presetId: "transparent_sample",
          report: makeVerifiedTransparentReport(),
          submittedAt: 9002,
        }
      }
      return {
        ok: true,
        status: "completed",
        report: loginWallReport,
        submittedAt: 9001,
      }
    })

    act(() => {
      root.render(createElement(AiCheckerClient, { action: actionMock }))
    })

    const smartTextarea = container.querySelector<HTMLTextAreaElement>("[data-smart-input]")!

    // 1. Live platform pill detection for scheme-less Facebook, Threads, X, TikTok, shortener, and lookalike links
    setControlValue(smartTextarea, "threads.net/@quy_abc/post/abc123")
    const threadsPill = container.querySelector('[data-smart-platform-pill="threads"]')!
    expect(threadsPill).not.toBeNull()
    expect(threadsPill.textContent).toBe("Threads")
    expect(threadsPill.className.split(/\s+/)).toEqual(expect.arrayContaining(["whitespace-normal", "max-w-full"]))
    expect(threadsPill.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(container.querySelector("[data-smart-link-hint]")?.textContent).toContain("Threads")

    setControlValue(smartTextarea, "x.com/charity_vn/status/123456")
    expect(container.querySelector('[data-smart-platform-pill="x"]')?.textContent).toBe("X (Twitter)")

    setControlValue(smartTextarea, "bit.ly/ung-ho-khan")
    expect(container.querySelector('[data-smart-platform-pill="shortener"]')?.textContent).toBe("Link rút gọn")
    expect(container.querySelector("[data-smart-link-hint]")?.textContent).toContain("ẩn địa chỉ đích")

    setControlValue(smartTextarea, "facebook.com/groups/tu-thien/posts/998877")
    expect(container.querySelector('[data-smart-platform-pill="facebook"]')?.textContent).toBe("Facebook")

    // Add personal PII in advanced details to verify zero raw PII leaks into the 4-block breakdown
    const advDetails = container.querySelector<HTMLDetailsElement>("[data-advanced-details]")!
    const phoneInput = container.querySelector<HTMLInputElement>('input[name="phone"]')!
    const acctInput = container.querySelector<HTMLInputElement>('input[name="accountNumber"]')!
    const holderInput = container.querySelector<HTMLInputElement>('input[name="accountName"]')!
    const orgInput = container.querySelector<HTMLInputElement>('input[name="organizerName"]')!
    setControlValue(phoneInput, "0912345678")
    setControlValue(acctInput, "19034567891234")
    setControlValue(holderInput, "Nguyễn Văn An")
    setControlValue(orgInput, "Nguyễn Văn An")

    // Submit scheme-less Facebook link -> normalizes to https:// in socialUrl
    const submitBtn = container.querySelector<HTMLButtonElement>("[data-submit-check]")!
    await act(async () => {
      submitBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn })
      )
    })

    expect(receivedFormDatas).toHaveLength(1)
    expect(receivedFormDatas[0].get("socialUrl")).toBe("https://facebook.com/groups/tu-thien/posts/998877")

    // 2. Honest Unreadable / Login-Wall Fallback Card + 1-tap actions
    const fallbackCard = container.querySelector('[data-link-fallback-card][data-link-fetch-status="login_wall"]')!
    expect(fallbackCard).not.toBeNull()
    expect(fallbackCard.textContent).toContain("Facebook")
    expect(fallbackCard.textContent).toContain("facebook.com")

    // 1-tap "Dán nội dung bài đăng" expands advanced details and focuses campaignStory textarea via requestAnimationFrame
    const pasteContentBtn = fallbackCard.querySelector<HTMLButtonElement>("[data-fallback-paste-content]")!
    expect(advDetails.open).toBe(false)
    await act(async () => {
      pasteContentBtn.click()
      await new Promise<void>((resolveFrame) => {
        requestAnimationFrame(() => resolveFrame())
      })
    })
    expect(advDetails.open).toBe(true)
    const storyTextarea = container.querySelector<HTMLTextAreaElement>('textarea[name="campaignStory"]')!
    expect(document.activeElement).toBe(storyTextarea)

    // 1-tap "Dán / tải ảnh chụp màn hình" triggers hidden file input click
    const fileInput = container.querySelector<HTMLInputElement>("[data-image-scan-input]")!
    const fileClickSpy = vi.spyOn(fileInput, "click").mockImplementation(() => {})
    const uploadShotBtn = fallbackCard.querySelector<HTMLButtonElement>("[data-fallback-upload-screenshot]")!
    act(() => {
      uploadShotBtn.click()
    })
    expect(fileClickSpy).toHaveBeenCalledTimes(1)

    // 3. 4-Block Executive Donor Risk Report
    const breakdownRoot = container.querySelector("[data-donor-risk-breakdown]")!
    expect(breakdownRoot).not.toBeNull()

    // Block 1: Accuracy & Completeness
    const block1 = breakdownRoot.querySelector('[data-breakdown-block="accuracy"]')!
    expect(block1.querySelector("[data-completeness-score]")?.textContent).toBe("48%")
    expect(block1.querySelector('[role="progressbar"]')).not.toBeNull()
    expect(block1.querySelector("[data-ai-accuracy-assessment]")?.textContent).toContain("N*** V*** A***")
    expect(block1.querySelector("[data-accuracy-missing-points]")?.textContent).toContain("nội dung bài đăng")

    // Block 2: Scam Red Flags with 3 distinct source tags (Code tự động, Cảnh báo cộng đồng, Nhận định AI)
    const block2 = breakdownRoot.querySelector('[data-breakdown-block="red-flags"]')!
    const originBadges = Array.from(block2.querySelectorAll("[data-red-flag-origin]")).map((el) => el.textContent)
    expect(originBadges).toContain("Code tự động")
    expect(originBadges).toContain("Cảnh báo cộng đồng")
    expect(originBadges).toContain("Nhận định AI")

    // Block 3: Per-item risk cards (all 5 items)
    const block3 = breakdownRoot.querySelector('[data-breakdown-block="item-risks"]')!
    for (const key of ["link", "bank_account", "phone", "organizer", "content"] as const) {
      const row = block3.querySelector(`[data-item-risk-row="${key}"]`)
      expect(row, `missing item risk row ${key}`).not.toBeNull()
      expect(row?.querySelector("[data-item-risk-badge]")).not.toBeNull()
      expect(row?.querySelector("[data-item-risk-value]")).not.toBeNull()
    }

    // Block 4: Prioritized action suggestions + Verification Card button
    const block4 = breakdownRoot.querySelector('[data-breakdown-block="suggestions"]')!
    const suggestionItems = block4.querySelectorAll("[data-action-suggestions] li")
    expect(suggestionItems.length).toBeGreaterThanOrEqual(3)
    expect(block4.querySelector("[data-open-verification-card]")).not.toBeNull()

    // STRICT Decree 13 zero raw PII inside 4-block breakdown
    const breakdownText = breakdownRoot.textContent ?? ""
    expect(breakdownText).not.toContain("0912345678")
    expect(breakdownText).not.toContain("19034567891234")
    expect(breakdownText).not.toContain("Nguyễn Văn An")
    expect(breakdownText).not.toMatch(/DOSafe/i)

    // Every Badge inside the 4-block breakdown wraps cleanly inside a min-w-0 parent
    const breakdownBadges = Array.from(
      breakdownRoot.querySelectorAll(
        "[data-completeness-tier], [data-red-flags-count], [data-red-flag-origin], [data-item-risks-provided-count], [data-item-risk-badge]"
      )
    )
    expect(breakdownBadges.length).toBeGreaterThanOrEqual(8)
    for (const badge of breakdownBadges) {
      const classes = badge.className.split(/\s+/)
      expect(classes).toEqual(expect.arrayContaining(["h-auto", "max-w-full", "whitespace-normal"]))
      expect(classes).not.toContain("whitespace-nowrap")
      expect(badge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    }

    // 4. Transparent demo preset renders crisp green reassurance state when verdict is safe and 0 red flags exist, with zero BIN/NAPAS jargon
    const transparentBtn = container.querySelector<HTMLButtonElement>('[data-demo-preset="transparent_sample"]')!
    await act(async () => {
      transparentBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: transparentBtn })
      )
    })
    expect(container.querySelector("[data-link-fallback-card]")).toBeNull()
    expect(container.querySelector("[data-red-flags-clear]")?.textContent).toContain("Chưa phát hiện dấu hiệu lừa đảo")
    expect(container.querySelector("[data-donor-risk-breakdown]")?.textContent).not.toMatch(
      /DOSafe|\bNAPAS\b|\bBIN\b|4\s*lớp/i
    )
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)
    expect(container.innerHTML).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue)-/
    )
  })

  it("never shows false green in Block 2 when verdict is neutral (insufficient data or degraded safety check), suppresses fallback after content is pasted, and scrubs NAPAS/BIN jargon (Give v101E)", async () => {
    const degradedReport = makeInsufficientDataReport({
      dosafe: { status: "unavailable", verdicts: [] },
      linkInspection: {
        urlMasked: "facebook.com/groups/demo/posts/42",
        platform: "facebook",
        platformLabelVi: "Facebook",
        domain: "facebook.com",
        isHttps: true,
        isShortener: false,
        fetchStatus: "login_wall",
        fetchNoteVi: "Facebook yêu cầu đăng nhập.",
        extractedPhoneCount: 0,
        extractedBankAccountCount: 0,
      },
      pillars: {
        ...makeInsufficientDataReport().pillars,
        bank_account: {
          pillar: "bank_account",
          labelVi: "Tài khoản nhận tiền",
          score: 0,
          level: "low",
          checked: true,
          signals: [
            {
              id: "bank-valid-napas-bin",
              pillar: "bank_account",
              severity: "pass",
              titleVi: "Ngân hàng NAPAS hợp lệ (VCB)",
              detailVi: "Mã BIN 970436 khớp danh sách NAPAS chuẩn.",
              source: "rules",
            },
          ],
        },
      },
    })

    const actionMock = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "completed",
      report: degradedReport,
      submittedAt: 9101,
    }))

    act(() => {
      root.render(createElement(AiCheckerClient, { action: actionMock }))
    })

    // Advanced socialUrl input uses type="text" + inputMode="url" so scheme-less URLs never block submission
    const advSocialUrl = container.querySelector<HTMLInputElement>('input[name="socialUrl"]')!
    expect(advSocialUrl.type).toBe("text")
    expect(advSocialUrl.inputMode).toBe("url")

    // Submit with link + campaignTitle ONLY (no post story yet) -> fallback card STILL shows and honestly discloses incomplete lookup, Block 2 stays NEUTRAL (never green!)
    const smartTextarea = container.querySelector<HTMLTextAreaElement>("[data-smart-input]")!
    const titleInput = container.querySelector<HTMLInputElement>('input[name="campaignTitle"]')!
    setControlValue(smartTextarea, "facebook.com/groups/demo/posts/42")
    setControlValue(titleInput, "Xây 4 lớp học vùng cao")
    const submitBtn = container.querySelector<HTMLButtonElement>("[data-submit-check]")!
    await act(async () => {
      submitBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn })
      )
    })

    expect(container.querySelector('[data-traffic-light-verdict="neutral"]')).not.toBeNull()
    const fallbackCard = container.querySelector("[data-link-fallback-card]")!
    expect(fallbackCard).not.toBeNull()
    expect(fallbackCard.textContent).toContain("cấu trúc tên miền")
    expect(fallbackCard.textContent).toContain("chưa hoàn tất đối chiếu cảnh báo riêng")

    const block2 = container.querySelector('[data-breakdown-block="red-flags"]')!
    expect(block2.querySelector("[data-red-flags-clear]")).toBeNull()
    expect(block2.querySelector("[data-red-flags-neutral]")).not.toBeNull()
    expect(block2.innerHTML).not.toContain("bg-primary-soft")
    expect(block2.textContent).toContain("chưa đủ dữ liệu")

    // Zero NAPAS / BIN / DOSafe jargon in rendered 4-block breakdown
    const breakdownText = container.querySelector("[data-donor-risk-breakdown]")?.textContent ?? ""
    expect(breakdownText).toContain("Ngân hàng Việt Nam hợp lệ")
    expect(breakdownText).not.toMatch(/DOSafe|\bNAPAS\b|\bBIN\b|4\s*lớp/i)

    // Follow-up submit AFTER pasting post content suppresses BOTH the login-wall prompt AND the redundant "Dán thêm nội dung bài đăng" suggestion
    const storyTextarea = container.querySelector<HTMLTextAreaElement>('textarea[name="campaignStory"]')!
    setControlValue(storyTextarea, "Nội dung kêu gọi ủng hộ xây 4 lớp học đã dán đầy đủ.")
    await act(async () => {
      submitBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn })
      )
    })
    expect(container.querySelector("[data-link-fallback-card]")).toBeNull()
    expect(container.querySelector("[data-action-suggestions]")?.textContent).not.toContain(
      "Dán thêm nội dung bài đăng"
    )

    // SSRF-blocked link + successful phone lookup (dosafe.status="ok") MUST still show danger refusal copy, never claiming link safety check
    const ssrfBlockedAction = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "completed",
      report: makeSampleReport({
        dosafe: {
          status: "ok",
          verdicts: [
            {
              entityType: "phone",
              entityIdMasked: "****5678",
              riskScore: 0,
              riskLevel: "safe",
              flagged: false,
              categories: [],
              sources: ["Cộng đồng"],
              signals: [],
              clusterLinked: false,
            },
          ],
        },
        linkInspection: {
          urlMasked: "redirect.example/hop",
          platform: "website",
          platformLabelVi: "Trang web",
          domain: "redirect.example",
          isHttps: true,
          isShortener: false,
          fetchStatus: "blocked",
          fetchNoteVi: "Liên kết bị chặn do trỏ tới địa chỉ nội bộ hoặc không hợp lệ.",
          extractedPhoneCount: 0,
          extractedBankAccountCount: 0,
        },
      }),
      submittedAt: 9102,
    }))

    act(() => {
      root.render(createElement(AiCheckerClient, { action: ssrfBlockedAction }))
    })
    const blockedInput = container.querySelector<HTMLTextAreaElement>("[data-smart-input]")!
    setControlValue(blockedInput, "https://redirect.example/hop")
    const blockedStory = container.querySelector<HTMLTextAreaElement>('textarea[name="campaignStory"]')!
    setControlValue(blockedStory, "")
    const blockedSubmit = container.querySelector<HTMLButtonElement>("[data-submit-check]")!
    await act(async () => {
      blockedSubmit.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: blockedSubmit })
      )
    })

    const blockedCard = container.querySelector('[data-link-fallback-card][data-link-fetch-status="blocked"]')!
    expect(blockedCard).not.toBeNull()
    expect(blockedCard.className).toContain("bg-danger-soft")
    expect(blockedCard.textContent).toContain("địa chỉ đích không hợp lệ hoặc nội bộ")
    expect(blockedCard.textContent).toContain("không nên bấm mở liên kết này")
    expect(blockedCard.textContent).not.toContain("đã kiểm tra độ an toàn")
  })

  it("schedules focus & scroll via requestAnimationFrame after expanding advanced details (with queueMicrotask fallback when RAF is unavailable) (DOS/Give#1379)", async () => {
    const loginWallReport = makeSampleReport({
      linkInspection: {
        urlMasked: "facebook.com/groups/tu-thien/posts/555",
        platform: "facebook",
        platformLabelVi: "Facebook",
        domain: "facebook.com",
        isHttps: true,
        isShortener: false,
        fetchStatus: "login_wall",
        fetchNoteVi: "Facebook yêu cầu đăng nhập.",
        extractedPhoneCount: 0,
        extractedBankAccountCount: 0,
      },
    })
    const actionMock = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "completed",
      report: loginWallReport,
      submittedAt: 9201,
    }))

    act(() => {
      root.render(createElement(AiCheckerClient, { action: actionMock }))
    })

    const smartTextarea = container.querySelector<HTMLTextAreaElement>("[data-smart-input]")!
    setControlValue(smartTextarea, "https://facebook.com/groups/tu-thien/posts/555")
    const submitBtn = container.querySelector<HTMLButtonElement>("[data-submit-check]")!
    await act(async () => {
      submitBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn })
      )
    })

    const scheduledFrames: FrameRequestCallback[] = []
    const rafSpy = vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
      scheduledFrames.push(cb)
      return scheduledFrames.length
    })
    const storyTextarea = container.querySelector<HTMLTextAreaElement>('textarea[name="campaignStory"]')!
    const scrollSpy = vi.fn()
    storyTextarea.scrollIntoView = scrollSpy

    const pasteContentBtn = container.querySelector<HTMLButtonElement>("[data-fallback-paste-content]")!
    await act(async () => {
      pasteContentBtn.click()
      await Promise.resolve()
    })

    // Focus/scroll must NOT run prematurely in microtask before the RAF callback fires
    expect(rafSpy).toHaveBeenCalledTimes(1)
    expect(scrollSpy).not.toHaveBeenCalled()
    expect(document.activeElement).not.toBe(storyTextarea)

    act(() => {
      scheduledFrames.shift()?.(16)
    })
    expect(scrollSpy).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(storyTextarea)
    rafSpy.mockRestore()

    // Fallback path when requestAnimationFrame is unavailable (e.g. non-browser test harness)
    const originalRaf = globalThis.requestAnimationFrame
    try {
      ;(globalThis as unknown as { requestAnimationFrame?: typeof requestAnimationFrame }).requestAnimationFrame =
        undefined
      smartTextarea.focus()
      expect(document.activeElement).toBe(smartTextarea)
      await act(async () => {
        pasteContentBtn.click()
        await Promise.resolve()
      })
      expect(document.activeElement).toBe(storyTextarea)
    } finally {
      globalThis.requestAnimationFrame = originalRaf
    }
  })

  it("shows live Facebook pill immediately from ?url= deep-link initialQuery without auto-submitting, copies clean /kiem-tra?url=... link, and classifies verified vs unverified Give.vn campaigns accurately in Block 3 (Give v102A, DOS/Give#1382)", async () => {
    const writeTextMock = vi.fn<(text: string) => Promise<void>>(async () => {})
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    })

    const actionMock = vi
      .fn<PublicAiCheckAction>()
      .mockResolvedValueOnce({
        ok: true,
        status: "completed",
        campaign: {
          slug: "hoc-bong-2026",
          title: "Học bổng vùng cao 2026",
          type: "give",
          status: "live",
          organizerName: "Quỹ Học Bổng Vùng Cao",
          organizerVerified: true,
        },
        report: makeVerifiedTransparentReport(),
        submittedAt: 9301,
      })
      .mockResolvedValueOnce({
        ok: true,
        status: "completed",
        campaign: {
          slug: "chien-dich-chua-xac-minh",
          title: "Chiến dịch chưa xác minh",
          type: "give",
          status: "live",
          organizerName: "Nguyễn Văn An",
          organizerVerified: false,
        },
        report: makeInsufficientDataReport(),
        submittedAt: 9302,
      })
      .mockResolvedValueOnce({
        ok: true,
        status: "completed",
        campaign: {
          slug: "chien-dich-nhap",
          title: "Chiến dịch bản nháp",
          type: "give",
          status: "draft",
          organizerName: "Quỹ Học Bổng Vùng Cao",
          organizerVerified: true,
        },
        report: makeVerifiedTransparentReport(),
        submittedAt: 9303,
      })
      .mockResolvedValueOnce({
        ok: true,
        status: "completed",
        campaign: {
          slug: "du-an-back-dung-thanh-toan",
          title: "Dự án Back đã đạt mục tiêu (chưa xác nhận trạng thái thanh toán)",
          type: "back",
          status: "succeeded",
          organizerName: "Quỹ Học Bổng Vùng Cao",
          organizerVerified: true,
        },
        report: makeVerifiedTransparentReport(),
        submittedAt: 9304,
      })
      .mockResolvedValueOnce({
        ok: true,
        status: "completed",
        campaign: {
          slug: "du-an-back-hop-le",
          title: "Dự án Back đã đạt mục tiêu (đã xác nhận không bị dừng thanh toán)",
          type: "back",
          status: "succeeded",
          organizerName: "Quỹ Học Bổng Vùng Cao",
          organizerVerified: true,
          paymentsStopped: false,
        },
        report: makeVerifiedTransparentReport(),
        submittedAt: 9305,
      })

    // 1. Deep-link prefill with Facebook URL shows live Facebook pill immediately and NEVER auto-submits
    act(() => {
      root.render(
        createElement(AiCheckerClient, {
          action: actionMock,
          initialQuery: "https://www.facebook.com/share/p/test",
        })
      )
    })

    const smartTextarea = container.querySelector<HTMLTextAreaElement>("[data-smart-input]")!
    expect(smartTextarea.value).toBe("https://www.facebook.com/share/p/test")
    expect(container.querySelector('[data-smart-platform-pill="facebook"]')?.textContent).toBe("Facebook")
    expect(actionMock).not.toHaveBeenCalled()

    const copyBtn = container.querySelector<HTMLButtonElement>("[data-copy-prefill-link]")!
    expect(copyBtn).not.toBeNull()
    await act(async () => {
      copyBtn.click()
    })
    expect(writeTextMock).toHaveBeenCalledWith(
      "https://give.vn/kiem-tra?url=https%3A%2F%2Fwww.facebook.com%2Fshare%2Fp%2Ftest"
    )

    // 2. Submit a real verified Give.vn campaign (mode="campaign", no external linkInspection) -> Block 3 Link row is verified ("low")
    setControlValue(smartTextarea, "https://give.vn/chien-dich/hoc-bong-2026")
    const submitBtn = container.querySelector<HTMLButtonElement>("[data-submit-check]")!
    await act(async () => {
      submitBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn })
      )
    })
    const verifiedLinkRow = container.querySelector('[data-item-risk-row="link"]')!
    expect(verifiedLinkRow).not.toBeNull()
    expect(verifiedLinkRow.getAttribute("data-item-risk-level")).toBe("low")
    expect(verifiedLinkRow.querySelector('[data-item-risk-badge="low"]')?.textContent).toBe("Đã xác minh trên Give.vn")

    // 3. Submit an unverified Give.vn campaign -> Block 3 Link row stays honest "unverified" (never false green)
    setControlValue(smartTextarea, "https://give.vn/chien-dich/chien-dich-chua-xac-minh")
    await act(async () => {
      submitBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn })
      )
    })
    const unverifiedLinkRow = container.querySelector('[data-item-risk-row="link"]')!
    expect(unverifiedLinkRow.getAttribute("data-item-risk-level")).toBe("unverified")

    // 4. Draft/non-public Give.vn campaign status MUST NOT earn verified green badge even when organizerVerified is true
    setControlValue(smartTextarea, "https://give.vn/chien-dich/chien-dich-nhap")
    await act(async () => {
      submitBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn })
      )
    })
    const draftLinkRow = container.querySelector('[data-item-risk-row="link"]')!
    expect(draftLinkRow.getAttribute("data-item-risk-level")).toBe("unverified")

    // 4b. Succeeded back campaign fails closed unless paymentsStopped === false is explicitly confirmed
    setControlValue(smartTextarea, "https://give.vn/chien-dich/du-an-back-dung-thanh-toan")
    await act(async () => {
      submitBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn })
      )
    })
    expect(container.querySelector('[data-item-risk-row="link"]')?.getAttribute("data-item-risk-level")).toBe(
      "unverified"
    )

    setControlValue(smartTextarea, "https://give.vn/chien-dich/du-an-back-hop-le")
    await act(async () => {
      submitBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn })
      )
    })
    expect(container.querySelector('[data-item-risk-row="link"]')?.getAttribute("data-item-risk-level")).toBe("low")

    // 5. Unsafe initialQuery (javascript:, private IP, phone-in-URL, or scheme-less internal/phone URL) is ignored on mount
    for (const badInit of [
      "javascript:alert(1)",
      "http://127.0.0.1/admin",
      "https://zalo.me/0903814275",
      "zalo.me/0903814275",
      "metadata.google.internal/computeMetadata/v1/",
    ]) {
      act(() => {
        root.unmount()
      })
      root = createRoot(container)
      act(() => {
        root.render(createElement(AiCheckerClient, { action: actionMock, initialQuery: badInit }))
      })
      expect(container.querySelector<HTMLTextAreaElement>("[data-smart-input]")?.value, badInit).toBe("")
      expect(container.querySelector("[data-smart-platform-pill]"), badInit).toBeNull()
    }
  })

  it("populates input cleanly from 1-click quick-test chips without auto-submitting and shares https://give.vn/kiem-tra via Web Share / clipboard fallback (Give v103B, DOS/Give#1412)", async () => {
    const actionMock = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "completed",
      report: makeVerifiedTransparentReport(),
      submittedAt: 9401,
    }))

    const writeTextMock = vi.fn<(text: string) => Promise<void>>(async () => {})
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    })
    Object.defineProperty(navigator, "share", {
      value: undefined,
      configurable: true,
    })

    act(() => {
      root.render(createElement(AiCheckerClient, { action: actionMock }))
    })

    const smartTextarea = container.querySelector<HTMLTextAreaElement>("[data-smart-input]")!
    const advPhoneInput = container.querySelector<HTMLInputElement>('input[name="phone"]')!
    const advStoryInput = container.querySelector<HTMLTextAreaElement>('textarea[name="campaignStory"]')!
    setControlValue(advPhoneInput, "0912345678")
    setControlValue(advStoryInput, "Thông tin cũ người dùng đã nhập trước đó")

    // 1. Click verified Give.vn sample link chip -> prefills URL, clears stale advanced fields, shows Give.vn badge & hint, NEVER calls action
    const giveChip = container.querySelector<HTMLButtonElement>('[data-quick-test-preset="give_verified_sample"]')!
    expect(giveChip).not.toBeNull()
    act(() => {
      giveChip.click()
    })
    expect(smartTextarea.value).toBe("https://give.vn/trai-nghiem/nuoc-sach-ban-may")
    expect(advPhoneInput.value).toBe("")
    expect(advStoryInput.value).toBe("")
    expect(giveChip.getAttribute("aria-pressed")).toBe("true")
    expect(container.querySelector('[data-smart-platform-pill="give"]')?.textContent).toBe("Give.vn")
    expect(container.querySelector("[data-quick-test-hint]")?.textContent).toContain("Kiểm tra ngay")
    expect(actionMock).not.toHaveBeenCalled()

    // 1b. Submitting the prefilled Give.vn sample URL routes to zero-quota transparent_sample demo and renders safe verdict
    const submitBtn = container.querySelector<HTMLButtonElement>("[data-submit-check]")!
    await act(async () => {
      submitBtn.form?.dispatchEvent(
        new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitBtn })
      )
    })
    expect(actionMock).toHaveBeenCalledTimes(1)
    const submittedFormData = actionMock.mock.calls[0]?.[1]
    expect(submittedFormData?.get("presetId")).toBe("transparent_sample")
    expect(container.querySelector('[data-traffic-light-verdict="safe"]')).not.toBeNull()
    actionMock.mockClear()

    // 2. Click synthetic red-flag urgency chip -> prefills red-flag text cleanly without auto-submit
    const redFlagChip = container.querySelector<HTMLButtonElement>(
      '[data-quick-test-preset="red_flag_urgency_sample"]'
    )!
    act(() => {
      redFlagChip.click()
    })
    expect(smartTextarea.value).toContain("KHẨN CẤP TRONG 2 GIỜ")
    expect(redFlagChip.getAttribute("aria-pressed")).toBe("true")
    expect(giveChip.getAttribute("aria-pressed")).toBe("false")
    expect(container.querySelector('[data-smart-detection-echo="text"]')).not.toBeNull()
    expect(actionMock).not.toHaveBeenCalled()

    // 3. Click missing-statement chip -> prefills text cleanly without auto-submit
    const missingChip = container.querySelector<HTMLButtonElement>(
      '[data-quick-test-preset="missing_statement_sample"]'
    )!
    act(() => {
      missingChip.click()
    })
    expect(smartTextarea.value).toContain("Nhóm thiện nguyện tự phát")
    expect(actionMock).not.toHaveBeenCalled()

    // 4. Click "Chia sẻ công cụ kiểm tra" without Web Share -> copies https://give.vn/kiem-tra via Clipboard API
    const shareBtn = container.querySelector<HTMLButtonElement>("[data-share-checker-tool]")!
    expect(shareBtn).not.toBeNull()
    await act(async () => {
      shareBtn.click()
    })
    expect(writeTextMock).toHaveBeenCalledWith("https://give.vn/kiem-tra")
    expect(shareBtn.getAttribute("data-copied")).toBe("true")
    expect(shareBtn.textContent).toContain("Đã chép link /kiem-tra")
    expect(container.querySelector("[data-share-checker-status]")?.textContent).toContain("give.vn/kiem-tra")

    // 5. When Web Share API is available, uses navigator.share with canonical URL
    const webShareMock = vi.fn(async () => {})
    Object.defineProperty(navigator, "share", {
      value: webShareMock,
      configurable: true,
    })
    await act(async () => {
      shareBtn.click()
    })
    expect(webShareMock).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "https://give.vn/kiem-tra",
      })
    )
    expect(shareBtn.getAttribute("data-shared")).toBe("true")
    expect(shareBtn.textContent).toContain("Đã chia sẻ /kiem-tra")

    // 6. User cancelling native Web Share (AbortError) resets prior shared state cleanly without clipboard fallback
    const abortError = new DOMException("User cancelled", "AbortError")
    webShareMock.mockRejectedValueOnce(abortError)
    writeTextMock.mockClear()
    await act(async () => {
      shareBtn.click()
    })
    expect(writeTextMock).not.toHaveBeenCalled()
    expect(shareBtn.getAttribute("data-shared")).toBeNull()
    expect(shareBtn.getAttribute("data-failed")).toBeNull()
    expect(shareBtn.textContent).toContain("Chia sẻ công cụ kiểm tra")

    // 7. When Web Share is absent and clipboard write rejects, calls clipboard once and reports failure cleanly
    Object.defineProperty(navigator, "share", {
      value: undefined,
      configurable: true,
    })
    writeTextMock.mockRejectedValueOnce(new Error("Permission denied"))
    await act(async () => {
      shareBtn.click()
    })
    expect(writeTextMock).toHaveBeenCalledTimes(1)
    expect(shareBtn.getAttribute("data-failed")).toBe("true")
    expect(shareBtn.textContent).toContain("Chép link thất bại")
  })

  it("mounts the 1-click neutral community comment reply CopyButton + InfoTip in result actions and copies PII-free, non-defamatory text (Give v106C, DOS/Give#1448)", async () => {
    const writeTextMock = vi.fn(async () => {})
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    })

    const externalActionMock = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "completed",
      report: makeSampleReport(),
      submittedAt: 1735550001000,
    }))

    act(() => {
      root.render(createElement(AiCheckerClient, { action: externalActionMock }))
    })

    const smartTextarea = container.querySelector<HTMLTextAreaElement>("[data-smart-input]")!
    setControlValue(
      smartTextarea,
      "https://www.facebook.com/groups/thiennguyen/posts/1234567890123456?phone=0912345678&utm_source=zalo"
    )

    const form = container.querySelector<HTMLFormElement>("form")!
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })

    // Result actions row renders both the share card trigger and the secondary community reply CopyButton + InfoTip
    const actionsRow = container.querySelector("[data-result-share-actions]")
    expect(actionsRow).not.toBeNull()
    expect(actionsRow?.className).toContain("print:hidden")

    const replyWrapper = container.querySelector("[data-community-reply-action]")
    expect(replyWrapper).not.toBeNull()
    expect(replyWrapper?.className).toContain("print:hidden")

    const copyBtn = replyWrapper?.querySelector<HTMLButtonElement>("button:not([data-slot='infotip-trigger'])")
    expect(copyBtn).not.toBeNull()
    expect(copyBtn?.textContent).toContain("Chép nhận xét đăng bình luận")
    expect(copyBtn?.className).toContain("btn-secondary")
    expect(copyBtn?.className).not.toContain("btn-primary")
    expect(copyBtn?.className).toContain("min-h-11")
    expect(copyBtn?.className).toContain("print:hidden")

    const infoTipTrigger = replyWrapper?.querySelector<HTMLButtonElement>("[data-slot='infotip-trigger']")
    expect(infoTipTrigger).not.toBeNull()
    expect(infoTipTrigger?.getAttribute("aria-label")).toContain("nhận xét đăng bình luận")

    // DESIGN.md invariants still hold on rendered result view: single .btn-primary, zero nested .card .card, zero raw Tailwind palette classes
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)
    expect(container.innerHTML).not.toMatch(
      /\b(?:bg|text|border|ring)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow|rose|teal|indigo)-/
    )

    await act(async () => {
      copyBtn?.click()
    })

    expect(writeTextMock).toHaveBeenCalledTimes(1)
    const copiedText = (writeTextMock.mock.calls[0] as unknown[] | undefined)?.[0] as string
    const lines = copiedText.split("\n").filter((l) => l.trim().length > 0)
    expect(lines.length).toBeGreaterThanOrEqual(3)
    expect(lines.length).toBeLessThanOrEqual(4)
    expect(detectTextPiiKinds(copiedText)).toEqual([])
    expect(copiedText).not.toMatch(/lừa\s*đảo|\bscam\b|kẻ\s*gian|gian\s*lận|giả\s*mạo|DOSafe|DOS\s*Claw/iu)
    expect(copiedText).not.toContain("0912345678")
    expect(copiedText).toContain(
      "https://give.vn/kiem-tra?url=https%3A%2F%2Fwww.facebook.com%2Fgroups%2Fthiennguyen%2Fposts%2F1234567890123456%3Futm_source%3Dzalo"
    )
    expect(copyBtn?.textContent).toContain("Đã chép")

    // Raw text check falls back cleanly to https://give.vn/kiem-tra (no ?url=)
    writeTextMock.mockClear()
    setControlValue(smartTextarea, "Cần giúp đỡ khẩn cấp liên hệ 0912345678 STK 19034567890123")
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    const rawTextCopyBtn = container.querySelector<HTMLButtonElement>(
      "[data-community-reply-action] button:not([data-slot='infotip-trigger'])"
    )!
    await act(async () => {
      rawTextCopyBtn.click()
    })
    expect(writeTextMock).toHaveBeenCalledTimes(1)
    const rawCopied = (writeTextMock.mock.calls[0] as unknown[] | undefined)?.[0] as string
    expect(detectTextPiiKinds(rawCopied)).toEqual([])
    expect(rawCopied).toContain("https://give.vn/kiem-tra")
    expect(rawCopied).not.toContain("?url=")
    expect(rawCopied).not.toContain("0912345678")
    expect(rawCopied).not.toContain("19034567890123")

    // Synthetic demo preset results MUST NOT render the community comment copy button
    const demoActionMock = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "demo",
      presetId: "suspicious_sample",
      report: makeSampleReport(),
      submittedAt: 1735550009000,
    }))
    act(() => {
      root.render(createElement(AiCheckerClient, { action: demoActionMock }))
    })
    const demoBtn = container.querySelector<HTMLButtonElement>('[data-demo-preset="suspicious_sample"]')!
    await act(async () => {
      demoBtn.click()
    })
    expect(container.querySelector("[data-demo-banner]")).not.toBeNull()
    expect(container.querySelector("[data-open-verification-card]")).not.toBeNull()
    expect(container.querySelector("[data-community-reply-action]")).toBeNull()
  })

  it("ignores Cmd/Ctrl+Enter during IME composition (isComposing or Safari keyCode 229)", async () => {
    const actionMock = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "completed",
      report: makeSampleReport(),
      submittedAt: 1735550010000,
    }))
    act(() => {
      root.render(createElement(AiCheckerClient, { action: actionMock }))
    })

    const textarea = container.querySelector<HTMLTextAreaElement>("[data-smart-input]")!
    const form = container.querySelector<HTMLFormElement>("[data-checker-form]")!
    const requestSubmitSpy = vi.spyOn(form, "requestSubmit").mockImplementation(() => undefined)
    setControlValue(textarea, "Kiểm tra phím tắt IME 0912345678")

    await act(async () => {
      const composingEvent = new KeyboardEvent("keydown", {
        key: "Enter",
        ctrlKey: true,
        isComposing: true,
        bubbles: true,
        cancelable: true,
      })
      textarea.dispatchEvent(composingEvent)
      expect(composingEvent.defaultPrevented).toBe(false)

      const safariImeEvent = new KeyboardEvent("keydown", {
        key: "Enter",
        metaKey: true,
        isComposing: false,
        keyCode: 229,
        bubbles: true,
        cancelable: true,
      })
      textarea.dispatchEvent(safariImeEvent)
      expect(safariImeEvent.defaultPrevented).toBe(false)
    })
    expect(requestSubmitSpy).not.toHaveBeenCalled()
    expect(actionMock).not.toHaveBeenCalled()

    await act(async () => {
      const submitEvent = new KeyboardEvent("keydown", {
        key: "Enter",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      })
      textarea.dispatchEvent(submitEvent)
      expect(submitEvent.defaultPrevented).toBe(true)
    })
    expect(requestSubmitSpy).toHaveBeenCalledTimes(1)
  })

  it("renders 1-tap PII-safe /tao-chien-dich handoff CTA for low/medium/unknown verdicts and hides it for high-risk/scam verdicts", async () => {
    const makeSafeVerifiedReport = (): ScreeningReport => {
      const base = makeSampleReport({ overallScore: 12, riskLevel: "low", signals: [] })
      return {
        ...base,
        dosafe: { status: "ok", verdicts: [] },
        pillars: {
          phone: { pillar: "phone", labelVi: "SĐT", score: 0, level: "low", checked: true, signals: [] },
          bank_account: {
            pillar: "bank_account",
            labelVi: "TK",
            score: 0,
            level: "low",
            checked: true,
            signals: [
              {
                id: "bank-db-verified-dedicated",
                pillar: "bank_account",
                severity: "pass",
                titleVi: "Tài khoản chuyên biệt đã xác minh",
                detailVi: "Hợp lệ",
                source: "give_db",
              },
            ],
          },
          organizer: {
            pillar: "organizer",
            labelVi: "Người gây quỹ",
            score: 0,
            level: "low",
            checked: true,
            signals: [
              {
                id: "organizer-verified",
                pillar: "organizer",
                severity: "pass",
                titleVi: "Đã xác minh danh tính",
                detailVi: "Hợp lệ",
                source: "give_db",
              },
            ],
          },
          campaign_content: {
            pillar: "campaign_content",
            labelVi: "Nội dung",
            score: 0,
            level: "low",
            checked: true,
            signals: [],
          },
        },
      }
    }

    const makeNeutralReport = (): ScreeningReport => {
      const base = makeSampleReport({ overallScore: 18, riskLevel: "low", signals: [] })
      return {
        ...base,
        dosafe: { status: "ok", verdicts: [] },
        pillars: {
          phone: { pillar: "phone", labelVi: "SĐT", score: 10, level: "low", checked: true, signals: [] },
          bank_account: { pillar: "bank_account", labelVi: "TK", score: 0, level: "low", checked: false, signals: [] },
          organizer: {
            pillar: "organizer",
            labelVi: "Người gây quỹ",
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
          campaign_content: {
            pillar: "campaign_content",
            labelVi: "Nội dung",
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
        },
      }
    }

    const makeMediumReport = (): ScreeningReport => {
      const base = makeSampleReport({ overallScore: 48, riskLevel: "medium", signals: [] })
      return {
        ...base,
        dosafe: { status: "ok", verdicts: [] },
        pillars: {
          phone: { pillar: "phone", labelVi: "SĐT", score: 20, level: "low", checked: true, signals: [] },
          bank_account: { pillar: "bank_account", labelVi: "TK", score: 0, level: "low", checked: false, signals: [] },
          organizer: {
            pillar: "organizer",
            labelVi: "Người gây quỹ",
            score: 45,
            level: "medium",
            checked: true,
            signals: [
              {
                id: "organizer-unverified",
                pillar: "organizer",
                severity: "warn",
                titleVi: "Chưa xác minh danh tính",
                detailVi: "Cần bổ sung",
                source: "rules",
              },
            ],
          },
          campaign_content: {
            pillar: "campaign_content",
            labelVi: "Nội dung",
            score: 0,
            level: "low",
            checked: false,
            signals: [],
          },
        },
      }
    }

    // 1. High-risk / critical verdict MUST hide the handoff CTA completely
    const dangerAction = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "completed",
      report: makeSampleReport({ overallScore: 88, riskLevel: "high" }),
      submittedAt: 1735550020000,
    }))
    act(() => {
      root.render(createElement(AiCheckerClient, { action: dangerAction }))
    })
    setControlValue(container.querySelector<HTMLTextAreaElement>("[data-smart-input]")!, "0912345678")
    await act(async () => {
      container
        .querySelector<HTMLFormElement>("[data-checker-form]")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(container.querySelector('[data-traffic-light-verdict="danger"]')).not.toBeNull()
    expect(container.querySelector("[data-tao-chien-dich-handoff]")).toBeNull()

    // 2. Neutral/unknown verdict renders bare /tao-chien-dich href (CWE-598) and stages scrubbed title into sessionStorage on click
    window.sessionStorage.clear()
    const neutralAction = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "completed",
      report: makeNeutralReport(),
      submittedAt: 1735550021000,
    }))
    act(() => {
      root.render(createElement(AiCheckerClient, { action: neutralAction }))
    })
    const toggleBtn = container.querySelector<HTMLButtonElement>("[data-toggle-advanced]")
    if (toggleBtn) {
      await act(async () => {
        toggleBtn.click()
      })
    }
    const titleInput = container.querySelector<HTMLInputElement>('input[name="campaignTitle"]')!
    setControlValue(
      titleInput,
      "Học bổng vùng cao - SĐT 0912345678 - STK 19034567890123 - GV2A3B4C5 - test@example.com https://bit.ly/abc"
    )
    await act(async () => {
      container
        .querySelector<HTMLFormElement>("[data-checker-form]")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(container.querySelector('[data-traffic-light-verdict="neutral"]')).not.toBeNull()
    const neutralLink = container.querySelector<HTMLAnchorElement>("[data-tao-chien-dich-handoff-link]")
    expect(neutralLink).not.toBeNull()
    expect(neutralLink!.textContent).toContain("Tạo chiến dịch minh bạch trên Give")
    expect(neutralLink!.className).toContain("min-h-11")
    expect(neutralLink!.getAttribute("href")).toBe("/tao-chien-dich")
    expect(neutralLink!.getAttribute("href")).not.toContain("?")
    expect(neutralLink!.getAttribute("href")).not.toContain("title=")
    expect(container.querySelector("[data-tao-chien-dich-handoff]")!.textContent).not.toContain("\u2014")
    // Clicking CTA with empty sessionStorage writes scrubbed charity draft
    act(() => {
      neutralLink!.addEventListener("click", (e) => e.preventDefault(), { once: true })
      neutralLink!.click()
    })
    const stagedDraft = JSON.parse(window.sessionStorage.getItem("give_launch_draft_v1") ?? "{}") as {
      kind?: string
      title?: string
    }
    expect(stagedDraft.kind).toBe("charity")
    expect(stagedDraft.title).toBe("Học bổng vùng cao")

    // Clicking CTA when an existing creative draft is already present preserves it untouched
    const existingCreative = JSON.stringify({
      kind: "creative",
      title: "Dự án sách ảnh đang soạn",
      goalVnd: 80_000_000,
      updatedAt: Date.now(),
    })
    window.sessionStorage.setItem("give_launch_draft_v1", existingCreative)
    act(() => {
      neutralLink!.addEventListener("click", (e) => e.preventDefault(), { once: true })
      neutralLink!.click()
    })
    expect(window.sessionStorage.getItem("give_launch_draft_v1")).toBe(existingCreative)

    // Clicking CTA when sessionStorage throws does not throw
    const origGetItem = Storage.prototype.getItem
    Storage.prototype.getItem = () => {
      throw new Error("SecurityError")
    }
    try {
      expect(() => {
        act(() => {
          neutralLink!.addEventListener("click", (e) => e.preventDefault(), { once: true })
          neutralLink!.click()
        })
      }).not.toThrow()
    } finally {
      Storage.prototype.getItem = origGetItem
    }
    window.sessionStorage.clear()

    // 3. Organizer name alone MUST NOT be staged into sessionStorage or URL
    setControlValue(titleInput, "")
    setControlValue(container.querySelector<HTMLInputElement>('input[name="organizerName"]')!, "Nguyễn Văn A")
    const neutralOrgAction = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "completed",
      report: makeNeutralReport(),
      submittedAt: 1735550022000,
    }))
    act(() => {
      root.render(createElement(AiCheckerClient, { action: neutralOrgAction }))
    })
    await act(async () => {
      container
        .querySelector<HTMLFormElement>("[data-checker-form]")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    const orgLink = container.querySelector<HTMLAnchorElement>("[data-tao-chien-dich-handoff-link]")
    expect(orgLink).not.toBeNull()
    expect(orgLink!.getAttribute("href")).toBe("/tao-chien-dich")
    act(() => {
      orgLink!.addEventListener("click", (e) => e.preventDefault(), { once: true })
      orgLink!.click()
    })
    expect(window.sessionStorage.getItem("give_launch_draft_v1")).toBeNull()

    // 4. Medium verdict renders CTA cleanly
    const mediumAction = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "completed",
      report: makeMediumReport(),
      submittedAt: 1735550023000,
    }))
    act(() => {
      root.render(createElement(AiCheckerClient, { action: mediumAction }))
    })
    await act(async () => {
      container
        .querySelector<HTMLFormElement>("[data-checker-form]")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(container.querySelector('[data-traffic-light-verdict="warning"]')).not.toBeNull()
    expect(container.querySelector("[data-tao-chien-dich-handoff-link]")).not.toBeNull()

    // 5. Safe verdict on an existing live Give.vn campaign MUST NOT clone that campaign's title
    const liveGiveAction = vi.fn<PublicAiCheckAction>(async () => ({
      ok: true,
      status: "completed",
      campaign: {
        slug: "hoc-bong-vung-cao-2026",
        title: "Học bổng vùng cao 2026 của Quỹ A",
        type: "give",
        status: "live",
        organizerVerified: true,
      },
      report: makeSafeVerifiedReport(),
      submittedAt: 1735550024000,
    }))
    act(() => {
      root.render(createElement(AiCheckerClient, { action: liveGiveAction }))
    })
    setControlValue(
      container.querySelector<HTMLTextAreaElement>("[data-smart-input]")!,
      "https://give.vn/chien-dich/hoc-bong-vung-cao-2026"
    )
    await act(async () => {
      container
        .querySelector<HTMLFormElement>("[data-checker-form]")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(container.querySelector('[data-traffic-light-verdict="safe"]')).not.toBeNull()
    const liveCampaignLink = container.querySelector<HTMLAnchorElement>("[data-tao-chien-dich-handoff-link]")
    expect(liveCampaignLink).not.toBeNull()
    expect(liveCampaignLink!.getAttribute("href")).toBe("/tao-chien-dich")
    act(() => {
      liveCampaignLink!.addEventListener("click", (e) => e.preventDefault(), { once: true })
      liveCampaignLink!.click()
    })
    expect(window.sessionStorage.getItem("give_launch_draft_v1")).toBeNull()

    // 6. Image scan with forgery REJECT MUST hide CTA even if report riskLevel is low
    const rejectScanResponse: ImageScanResponse = {
      ok: true,
      message: "Đã kiểm tra ảnh",
      extraction: {
        sourceKind: "fundraising_post",
        confidence: "high",
        phones: [],
        bankAccounts: [],
        organizerName: null,
        campaignTitle: "Bài đăng có ảnh nghi chỉnh sửa",
        amountMentionedVnd: null,
        storyExcerpt: "Nội dung mẫu",
        visualRedFlags: [],
        containsNoFundraisingData: false,
      },
      forgery: {
        verdict: "REJECT",
        finalScore: 0.91,
        layerScores: { classical: 0.88 },
        tamperRegions: [],
        extractedHints: {
          amountVnd: null,
          dateVn: null,
          bankHint: null,
          accountLast4: null,
          referenceCodes: [],
        },
        reasons: ["Phát hiện vùng chỉnh sửa số tiền"],
        reasoningVi: "Phát hiện vùng chỉnh sửa số tiền",
        fieldChecks: {},
        disclaimerVi: "Kết quả chỉ mang tính tham khảo",
        checkedAt: "2027-01-01T00:00:00.000Z",
        zeroAiGatewaySpend: true,
      },
      report: makeNeutralReport(),
    }
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => rejectScanResponse,
      }))
    )
    const fileInput = container.querySelector<HTMLInputElement>("[data-image-scan-input]")!
    const fakeFile = new File([new Uint8Array([137, 80, 78, 71])], "receipt.png", { type: "image/png" })
    Object.defineProperty(fileInput, "files", { value: [fakeFile], configurable: true })
    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }))
    })
    await act(async () => {
      await new Promise((resolveFn) => setTimeout(resolveFn, 25))
    })
    expect(container.querySelector('[data-forgery-verdict="REJECT"]')).not.toBeNull()
    expect(container.querySelector("[data-tao-chien-dich-handoff]")).toBeNull()

    // 7. transfer_receipt image scan (PASS verdict) MUST NOT pre-fill campaignTitle
    const receiptScanResponse: ImageScanResponse = {
      ok: true,
      message: "Đã kiểm tra ảnh",
      extraction: {
        sourceKind: "transfer_receipt",
        confidence: "high",
        phones: [],
        bankAccounts: [],
        organizerName: null,
        campaignTitle: "Biên nhận chuyển khoản của Nguyễn Văn A",
        amountMentionedVnd: null,
        storyExcerpt: null,
        visualRedFlags: [],
        containsNoFundraisingData: false,
      },
      report: makeNeutralReport(),
    }
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => receiptScanResponse,
      }))
    )
    Object.defineProperty(fileInput, "files", {
      value: [new File([new Uint8Array([137, 80, 78, 71])], "receipt-pass.png", { type: "image/png" })],
      configurable: true,
    })
    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }))
    })
    await act(async () => {
      await new Promise((resolveFn) => setTimeout(resolveFn, 25))
    })
    const receiptLink = container.querySelector<HTMLAnchorElement>("[data-tao-chien-dich-handoff-link]")
    expect(receiptLink).not.toBeNull()
    expect(receiptLink!.getAttribute("href")).toBe("/tao-chien-dich")
    act(() => {
      receiptLink!.addEventListener("click", (e) => e.preventDefault(), { once: true })
      receiptLink!.click()
    })
    expect(window.sessionStorage.getItem("give_launch_draft_v1")).toBeNull()
  })
})
