// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { SCREENING_DISCLAIMER_VI, type ScreeningReport } from "@/lib/ai-screening/types"

import type { OrganizerAiPrecheckResult } from "./ai-precheck-action"
import { AiPrecheckCard } from "./AiPrecheckCard"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

function makeReport(overrides: Partial<ScreeningReport> = {}): ScreeningReport {
  return {
    overallScore: 68,
    riskLevel: "high",
    trustLabelVi: "Có dấu hiệu rủi ro cao",
    summaryVi: "Phát hiện 2 dấu hiệu rủi ro cao và 1 lưu ý (điểm rủi ro 68/100).",
    pillars: {
      phone: { pillar: "phone", labelVi: "Số điện thoại", score: 0, level: "low", checked: true, signals: [] },
      bank_account: {
        pillar: "bank_account",
        labelVi: "Tài khoản nhận tiền",
        score: 38,
        level: "medium",
        checked: true,
        signals: [],
      },
      organizer: {
        pillar: "organizer",
        labelVi: "Người tổ chức",
        score: 0,
        level: "low",
        checked: true,
        signals: [],
      },
      campaign_content: {
        pillar: "campaign_content",
        labelVi: "Nội dung & Nghị định 93",
        score: 68,
        level: "high",
        checked: true,
        signals: [],
      },
    },
    signals: [
      {
        id: "content-decree93-cues-sparse",
        pillar: "campaign_content",
        severity: "warn",
        titleVi: "Thiếu nhiều yếu tố công khai khuyến nghị theo Nghị định 93",
        detailVi: "Chưa thấy rõ thông tin về: phối hợp chính quyền địa phương, kế hoạch sao kê.",
        source: "rules",
      },
      {
        id: "content-offplatform-transfer-trap",
        pillar: "campaign_content",
        severity: "flag",
        titleVi: "Phát hiện dấu hiệu kêu gọi chuyển tiền ngoài nền tảng Give",
        detailVi: "Nội dung có dấu hiệu: kêu gọi chuyển thẳng STK.",
        source: "rules",
      },
      {
        id: "bank-holder-name-mismatch",
        pillar: "bank_account",
        severity: "flag",
        titleVi: "Tên chủ tài khoản KHÔNG trùng tên pháp lý người tổ chức",
        detailVi: "Tài khoản nhận tiền cần đứng tên đúng người tổ chức.",
        source: "rules",
      },
      {
        id: "content-goal-milestone-aligned",
        pillar: "campaign_content",
        severity: "pass",
        titleVi: "Mục tiêu gây quỹ khớp hợp lý với các mốc giải ngân",
        detailVi: "Tổng 2 mốc giải ngân phù hợp với mục tiêu.",
        source: "rules",
      },
    ],
    dosafe: { status: "ok", verdicts: [] },
    ai: {
      status: "ok",
      model: "google/gemini-2.5-flash",
      summaryVi: "Nên bổ sung giấy xác nhận UBND xã.",
      decree93Gaps: ["Bổ sung thời hạn công khai sao kê theo Nghị định 93/2021/NĐ-CP."],
      recommendedChecksVi: ["Xóa lời kêu gọi chuyển thẳng ngoài hệ thống Give."],
    },
    disclaimerVi: SCREENING_DISCLAIMER_VI,
    checkedAt: "2026-12-12T02:00:00.000Z",
    ...overrides,
  }
}

describe("AiPrecheckCard (DOS/Give#557)", () => {
  it("renders a flat card with a secondary min-h-11 trigger button and aria-live polite region", () => {
    const html = renderToStaticMarkup(
      createElement(AiPrecheckCard, {
        isOwner: true,
        action: async (): Promise<OrganizerAiPrecheckResult> => ({
          ok: true,
          report: makeReport(),
          scope: "full_owner",
        }),
      })
    )

    const doc = new Window().document
    doc.body.innerHTML = html

    const section = doc.querySelector("section#ai-precheck")
    expect(section).not.toBeNull()
    expect(section?.className).toContain("card")
    // DESIGN.md invariant: zero nested bordered cards inside .card
    expect(section?.querySelectorAll(".card")).toHaveLength(0)
    expect(section?.textContent).not.toMatch(/DOSafe|DOS\s*Claw|\bNAPAS\b|4\s*lớp/i)

    const button = section?.querySelector("button")
    expect(button).not.toBeNull()
    expect(button?.textContent).toContain("AI kiểm tra trước khi gửi duyệt")
    expect(button?.className).toContain("btn-secondary")
    expect(button?.className).toContain("min-h-11")
    expect(button?.className).not.toContain("btn-primary")

    const liveRegion = section?.querySelector('[aria-live="polite"]')
    expect(liveRegion).not.toBeNull()
  })

  it("displays full owner screening results, actionable signals (flags first), AI suggestions, and disclaimer", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const action = vi.fn<() => Promise<OrganizerAiPrecheckResult>>(async () => ({
      ok: true,
      report: makeReport(),
      scope: "full_owner",
    }))

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(createElement(AiPrecheckCard, { isOwner: true, action }))
    })

    const button = container.querySelector("button")!
    await act(async () => {
      button.click()
    })

    expect(action).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain("Rủi ro cao")
    expect(container.textContent).toContain("68/100")
    expect(container.textContent).toContain("Đã đối chiếu dữ liệu cảnh báo an toàn")
    expect(container.textContent).not.toMatch(/DOSafe|DOS\s*Claw|\bNAPAS\b|4\s*lớp/i)
    expect(container.textContent).toContain("Cần xem xét trước khi gửi duyệt (3)")
    expect(container.textContent).toContain("Phát hiện dấu hiệu kêu gọi chuyển tiền ngoài nền tảng Give")
    expect(container.textContent).toContain("Thiếu nhiều yếu tố công khai khuyến nghị theo Nghị định 93")
    expect(container.textContent).toContain("Bổ sung thời hạn công khai sao kê theo Nghị định 93/2021/NĐ-CP.")
    expect(container.textContent).toContain("Tín hiệu đã đạt (1)")
    expect(container.textContent).toContain("chỉ mang tính chất tham khảo hỗ trợ kiểm tra nhanh")
    expect(container.textContent).toContain("dữ liệu cảnh báo an toàn")
    expect(container.textContent).toContain("quyết định phê duyệt cuối cùng luôn do kiểm duyệt viên Give thực hiện")
    // Owner gets #receiving-account jump link for bank issues, and does NOT see co-editor scope banner
    expect(container.querySelector('a[href="#receiving-account"]')).not.toBeNull()
    expect(container.textContent).not.toContain("Phạm vi kiểm tra của đồng tổ chức")
    // Bridges top #ai-precheck to #campaign-preflight-assistant when Decree 93 / content gaps exist (#739)
    const coachLink = container.querySelector<HTMLAnchorElement>(
      'a[href="#campaign-preflight-assistant"][data-ai-precheck-coach-link]'
    )
    expect(coachLink).not.toBeNull()
    expect(coachLink?.textContent).toContain("Mở Trợ lý AI gợi ý cột mốc, FAQ & cam kết NĐ 93 (1 chạm)")
    expect(coachLink?.className).toContain("btn-secondary")
    expect(coachLink?.className).not.toContain("btn-primary")
    expect(container.querySelector('[data-slot="infotip-popover"]')).not.toBeNull()
    // Tabular numerals present on score
    expect(container.querySelector(".tabular-nums")).not.toBeNull()
    // Flags sorted ahead of warnings
    const items = [...container.querySelectorAll("ul.divide-y li")]
    expect(items[0]?.textContent).toContain("Phát hiện dấu hiệu kêu gọi chuyển tiền ngoài nền tảng Give")
    expect(items[2]?.textContent).toContain("Thiếu nhiều yếu tố công khai khuyến nghị theo Nghị định 93")

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it("shows co-editor content-only scope notice and omits #receiving-account jump links (#264)", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const action = vi.fn<() => Promise<OrganizerAiPrecheckResult>>(async () => ({
      ok: true,
      report: makeReport({ overallScore: 28, riskLevel: "medium" }),
      scope: "content_only",
    }))

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(createElement(AiPrecheckCard, { isOwner: false, action }))
    })

    const button = container.querySelector("button")!
    await act(async () => {
      button.click()
    })

    expect(container.textContent).toContain("Phạm vi kiểm tra của đồng tổ chức")
    expect(container.textContent).toContain("chỉ hiển thị với người tổ chức chính")
    expect(container.querySelector('a[href="#receiving-account"]')).toBeNull()

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it("renders a danger alert callout when the server action returns an error (e.g., rate limit)", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const action = vi.fn<() => Promise<OrganizerAiPrecheckResult>>(async () => ({
      ok: false,
      errorVi: "Bạn đã dùng hết 10 lượt kiểm tra AI trong 1 giờ. Vui lòng thử lại sau khoảng 15 phút.",
    }))

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(createElement(AiPrecheckCard, { isOwner: true, action }))
    })

    await act(async () => {
      container.querySelector("button")!.click()
    })

    const alert = container.querySelector('[role="alert"]')
    expect(alert).not.toBeNull()
    expect(alert?.textContent).toContain("10 lượt kiểm tra AI trong 1 giờ")

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it("renders neutral info signals in their own section rather than dropping them or marking them as passed (DOS/Give#1009)", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const action = vi.fn<() => Promise<OrganizerAiPrecheckResult>>(async () => ({
      ok: true,
      report: makeReport({
        signals: [
          {
            id: "organizer-kind-organization-unverified",
            pillar: "organizer",
            severity: "info",
            titleVi: "Hồ sơ khai báo tư cách tổ chức — cần đối chiếu MST / giấy phép pháp nhân khi duyệt",
            detailVi: "Người tổ chức tự khai báo là tổ chức nhưng chưa hoàn tất xác minh trên Give.",
            source: "rules",
          },
        ],
      }),
      scope: "full_owner",
    }))

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(createElement(AiPrecheckCard, { isOwner: true, action }))
    })

    await act(async () => {
      container.querySelector("button")!.click()
    })

    const infoSection = container.querySelector("[data-ai-precheck-info-signals]")
    expect(infoSection).not.toBeNull()
    expect(infoSection?.textContent).toContain("Thông tin bổ sung (1)")
    expect(infoSection?.textContent).toContain(
      "Hồ sơ khai báo tư cách tổ chức — cần đối chiếu MST / giấy phép pháp nhân khi duyệt"
    )
    expect(container.textContent).not.toContain("Tín hiệu đã đạt")

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it("wraps the risk level badge inside a min-w-0 flex-wrap header row (DOS/Give#1358)", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const action = vi.fn<() => Promise<OrganizerAiPrecheckResult>>(async () => ({
      ok: true,
      report: makeReport({ riskLevel: "medium" }),
      scope: "full_owner",
    }))

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(createElement(AiPrecheckCard, { isOwner: true, action }))
    })
    await act(async () => {
      container.querySelector("button")!.click()
    })

    const badge = Array.from(container.querySelectorAll("span.rounded.font-semibold")).find(
      (el) => el.textContent?.trim() === "Cần xem thêm"
    )
    expect(badge).toBeDefined()
    const classes = badge!.className.split(/\s+/)
    expect(classes).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(classes).not.toContain("whitespace-nowrap")
    expect(badge!.parentElement?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
    )

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it("renders Give v102D completeness progress bar, missing transparency checklist, cross-field consistency, scam-warning coaching, safe link inspection, and 1-tap anchor jump links for owners (DOS/Give#1385)", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const action = vi.fn<() => Promise<OrganizerAiPrecheckResult>>(async () => ({
      ok: true,
      report: makeReport({
        signals: [
          {
            id: "consistency-high-goal-missing-transparency",
            pillar: "campaign_content",
            severity: "warn",
            titleVi: "Mục tiêu lớn nhưng chưa chia mốc giải ngân rõ ràng",
            detailVi: "Cần bổ sung mốc giải ngân tương ứng với tổng mục tiêu.",
            source: "rules",
          },
        ],
        completeness: {
          score: 65,
          providedCount: 4,
          missingFactsVi: [
            "Chưa có thông tin tài khoản ngân hàng nhận tiền",
            "Kế hoạch minh bạch còn sơ sài (cần nêu rõ đối tượng thụ hưởng, thời hạn và sao kê)",
            "Nội dung bài kêu gọi quá ngắn, chưa đủ bối cảnh để đối chiếu",
          ],
        },
        ai: {
          status: "ok",
          model: "google/gemini-2.5-flash",
          summaryVi: "Hồ sơ cần làm rõ mốc giải ngân.",
          accuracyAssessmentVi:
            "Mục tiêu gây quỹ khớp câu chuyện theo phân tích DOS Claw, nhưng cần bổ sung mốc giải ngân và đối chiếu NAPAS.",
          decree93Gaps: ["Bổ sung lịch công khai sao kê theo Nghị định 93/2021/NĐ-CP."],
          scamIndicatorsVi: [
            "Cách diễn đạt thúc ép chuyển gấp trong 2 giờ dễ bị DOSafe gắn cờ rủi ro.",
            "Chưa nêu rõ các mốc giải ngân tương ứng với số tiền kêu gọi.",
          ],
          recommendedChecksVi: [],
        },
        linkInspection: {
          urlMasked: "facebook.com/posts/12345",
          platform: "facebook",
          platformLabelVi: "Facebook",
          domain: "facebook.com",
          isHttps: true,
          isShortener: false,
          fetchStatus: "login_wall",
          fetchNoteVi: "Facebook yêu cầu đăng nhập nên chưa đọc được toàn bộ bài đăng.",
          extractedPhoneCount: 0,
          extractedBankAccountCount: 0,
        },
      }),
      scope: "full_owner",
    }))

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(createElement(AiPrecheckCard, { isOwner: true, action }))
    })
    await act(async () => {
      container.querySelector("button")!.click()
    })

    // Completeness progress bar & percentage
    const completenessBox = container.querySelector("[data-ai-precheck-completeness]")
    expect(completenessBox).not.toBeNull()
    expect(container.querySelector("[data-ai-precheck-completeness-score]")?.textContent).toBe("65%")
    const progressEl = container.querySelector('[role="progressbar"]')
    expect(progressEl).not.toBeNull()
    expect(progressEl?.getAttribute("aria-valuenow")).toBe("65")
    expect(progressEl?.getAttribute("aria-label")).toContain("65%")

    // Missing transparency checklist with 1-tap anchors (#receiving-account, #milestones, #content)
    const missingBox = container.querySelector("[data-ai-precheck-missing-facts]")
    expect(missingBox).not.toBeNull()
    expect(missingBox?.querySelector('a[href="#receiving-account"]')).not.toBeNull()
    expect(missingBox?.querySelector('a[href="#milestones"]')).not.toBeNull()
    expect(missingBox?.querySelector('a[href="#content"]')).not.toBeNull()

    // Cross-field consistency assessment & constructive scam-warning coaching
    const consistencyBox = container.querySelector("[data-ai-precheck-consistency]")
    expect(consistencyBox).not.toBeNull()
    expect(consistencyBox?.textContent).toContain("Đánh giá tính nhất quán giữa các mục")
    expect(consistencyBox?.textContent).toContain("Mục tiêu gây quỹ khớp câu chuyện")

    const scamBox = container.querySelector("[data-ai-precheck-scam-indicators]")
    expect(scamBox).not.toBeNull()
    expect(scamBox?.textContent).toContain("Câu chữ dễ khiến nhà hảo tâm nghi ngại")
    expect(scamBox?.textContent).toContain("2 điểm nên điều chỉnh")
    expect(scamBox?.querySelector('a[href="#content"]')).not.toBeNull()
    expect(scamBox?.querySelector('a[href="#milestones"]')).not.toBeNull()

    // Progressive-disclosure link inspection summary (no raw external anchor)
    const linkDetails = container.querySelector("[data-ai-precheck-link-inspection]")
    expect(linkDetails).not.toBeNull()
    expect(linkDetails?.textContent).toContain("facebook.com/posts/12345")
    expect(linkDetails?.querySelector('a[href^="http"]')).toBeNull()

    // Consistency signal jumps to #milestones
    const signalMilestoneLink = container.querySelector('ul.divide-y a[href="#milestones"]')
    expect(signalMilestoneLink).not.toBeNull()

    // Zero internal vendor jargon & zero nested .card
    expect(container.textContent).not.toMatch(/DOSafe|DOS\s*Claw|\bNAPAS\b|\bBIN\b|4\s*lớp/i)
    const section = container.querySelector("section#ai-precheck")
    expect(section?.querySelectorAll(".card")).toHaveLength(0)

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it("enforces #264 content_only co-organizer isolation in v102D completeness checklist and coaching jump links (DOS/Give#1385)", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const action = vi.fn<() => Promise<OrganizerAiPrecheckResult>>(async () => ({
      ok: true,
      report: makeReport({
        signals: [],
        completeness: {
          score: 50,
          providedCount: 3,
          missingFactsVi: [
            "Chưa có số điện thoại liên hệ để đối chiếu",
            "Chưa có thông tin tài khoản ngân hàng nhận tiền",
            "Kế hoạch minh bạch còn sơ sài (cần nêu rõ đối tượng thụ hưởng, thời hạn và sao kê)",
          ],
        },
        ai: {
          status: "ok",
          accuracyAssessmentVi: "Câu chuyện rõ ràng nhưng nên bổ sung mốc giải ngân.",
          decree93Gaps: [],
          scamIndicatorsVi: [
            "Cần kiểm tra lại tên chủ tài khoản ngân hàng nhận tiền cho khớp hồ sơ.",
            "Tránh dùng câu từ thúc ép chuyển khoản gấp.",
          ],
          recommendedChecksVi: [],
        },
      }),
      scope: "content_only",
    }))

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(createElement(AiPrecheckCard, { isOwner: false, action }))
    })
    await act(async () => {
      container.querySelector("button")!.click()
    })

    // Completeness renders cleanly with honest content-only note, filtering out owner-private phone/bank items
    const completenessBox = container.querySelector("[data-ai-precheck-completeness]")
    expect(completenessBox).not.toBeNull()
    expect(completenessBox?.textContent).toContain("50%")
    expect(completenessBox?.textContent).toContain("phạm vi nội dung đồng tổ chức quản lý")

    const missingBox = container.querySelector("[data-ai-precheck-missing-facts]")
    expect(missingBox).not.toBeNull()
    expect(missingBox?.textContent).toContain("Kế hoạch minh bạch còn sơ sài")
    expect(missingBox?.textContent).not.toContain("Chưa có số điện thoại liên hệ")
    expect(missingBox?.textContent).not.toContain("Chưa có thông tin tài khoản ngân hàng")

    // Strictly ZERO financial/account or owner-profile jump links for content_only editors
    expect(container.querySelector('a[href="#receiving-account"]')).toBeNull()
    expect(container.querySelector('a[href="/quan-ly"]')).toBeNull()
    // Content & milestone jump links still work
    expect(container.querySelector('a[href="#milestones"]')).not.toBeNull()
    expect(container.querySelector('a[href="#content"]')).not.toBeNull()

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it("shows positive confirmation when completeness is high with zero missing facts and zero actionable signals", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const action = vi.fn<() => Promise<OrganizerAiPrecheckResult>>(async () => ({
      ok: true,
      report: makeReport({
        overallScore: 8,
        riskLevel: "low",
        trustLabelVi: "Tín hiệu minh bạch ổn định",
        summaryVi: "Hồ sơ rõ ràng và đầy đủ thông tin minh bạch.",
        signals: [],
        completeness: {
          score: 100,
          providedCount: 6,
          missingFactsVi: [],
        },
        ai: {
          status: "ok",
          accuracyAssessmentVi: "Mục tiêu, mốc giải ngân và kế hoạch sao kê đồng bộ.",
          decree93Gaps: [],
          scamIndicatorsVi: [],
          recommendedChecksVi: [],
        },
      }),
      scope: "full_owner",
    }))

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(createElement(AiPrecheckCard, { isOwner: true, action }))
    })
    await act(async () => {
      container.querySelector("button")!.click()
    })

    expect(container.querySelector("[data-ai-precheck-completeness-score]")?.textContent).toBe("100%")
    expect(container.querySelector("[data-ai-precheck-completeness-badge]")?.textContent).toBe("Thông tin khá đầy đủ")
    expect(container.querySelector("[data-ai-precheck-missing-facts-clear]")).not.toBeNull()
    expect(container.querySelector("[data-ai-precheck-scam-indicators]")).toBeNull()
    expect(container.textContent).toContain("Chưa phát hiện cảnh báo rủi ro nổi bật")

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it("maps owner phone signals to /quan-ly, impersonation consistency signals to #content, formats Mã BIN cleanly, and renders link redirect & blocked tones (DOS/Give#1385)", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const action = vi.fn<() => Promise<OrganizerAiPrecheckResult>>(async () => ({
      ok: true,
      report: makeReport({
        signals: [
          {
            id: "phone-invalid-vn-format",
            pillar: "phone",
            severity: "warn",
            titleVi: "Số điện thoại chưa đúng định dạng Việt Nam",
            detailVi: "Mã BIN 970436 và số điện thoại cần kiểm tra lại.",
            source: "rules",
          },
          {
            id: "consistency-give-impersonation-claim",
            pillar: "organizer",
            severity: "flag",
            titleVi: "Nội dung tự nhận là tài khoản chính thức của Give nhưng chưa xác minh",
            detailVi: "Cần sửa lại cách diễn đạt trong phần giới thiệu chiến dịch.",
            source: "rules",
          },
        ],
        linkInspection: {
          urlMasked: "bit.ly/abc123",
          platform: "shortener",
          platformLabelVi: "Liên kết rút gọn",
          domain: "bit.ly",
          finalDomain: "dest.example.org",
          isHttps: true,
          isShortener: true,
          fetchStatus: "fetched",
          fetchNoteVi: "Đã mở rộng liên kết rút gọn tới trang đích.",
          extractedPhoneCount: 0,
          extractedBankAccountCount: 0,
        },
        ai: {
          status: "ok",
          decree93Gaps: [],
          recommendedChecksVi: [],
        },
      }),
      scope: "full_owner",
    }))

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(createElement(AiPrecheckCard, { isOwner: true, action }))
    })
    await act(async () => {
      container.querySelector("button")!.click()
    })

    // Owner phone signal links to /quan-ly, and organizer impersonation signal links to #content
    expect(container.querySelector('ul.divide-y a[href="/quan-ly"]')).not.toBeNull()
    expect(container.querySelector('ul.divide-y a[href="#content"]')).not.toBeNull()

    // "Mã BIN 970436" -> "Mã ngân hàng 970436" (no stutter "Mã mã ngân hàng")
    expect(container.textContent).toContain("Mã ngân hàng 970436")
    expect(container.textContent).not.toContain("Mã mã ngân hàng")
    expect(container.textContent).not.toMatch(/\bBIN\b/)

    // Link redirect destination & shortener badge rendered inside progressive disclosure
    const linkDetails = container.querySelector("[data-ai-precheck-link-inspection]")
    expect(linkDetails?.textContent).toContain("dest.example.org")
    expect(linkDetails?.textContent).toContain("Liên kết rút gọn")

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it("omits owner financial copy in completeness InfoTip and suppresses green clear callout when riskLevel is elevated on content_only", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const action = vi.fn<() => Promise<OrganizerAiPrecheckResult>>(async () => ({
      ok: true,
      report: makeReport({
        overallScore: 40,
        riskLevel: "medium",
        signals: [],
        completeness: {
          score: 100,
          providedCount: 4,
          missingFactsVi: [],
        },
        ai: {
          status: "ok",
          decree93Gaps: [],
          recommendedChecksVi: [],
        },
      }),
      scope: "content_only",
    }))

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(createElement(AiPrecheckCard, { isOwner: false, action }))
    })
    await act(async () => {
      container.querySelector("button")!.click()
    })

    const completenessTip = container.querySelector('[data-ai-precheck-completeness] [data-slot="infotip-popover"]')
    expect(completenessTip?.textContent).not.toContain("tài khoản nhận tiền")
    expect(container.textContent).not.toContain("Chưa phát hiện cảnh báo rủi ro nổi bật")

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })

  it("shows a warning 'Chỉ đọc phần đầu' badge (never green 'Đã đọc được nguồn') for truncated links (DOS/Give#1398)", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const action = vi.fn<() => Promise<OrganizerAiPrecheckResult>>(async () => ({
      ok: true,
      report: makeReport({
        overallScore: 10,
        riskLevel: "low",
        signals: [],
        linkInspection: {
          urlMasked: "large-charity.example/campaign",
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
        },
        ai: {
          status: "ok",
          decree93Gaps: [],
          recommendedChecksVi: [],
        },
      }),
      scope: "full_owner",
    }))

    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)

    await act(async () => {
      root.render(createElement(AiPrecheckCard, { isOwner: true, action }))
    })
    await act(async () => {
      container.querySelector("button")!.click()
    })

    const linkDetails = container.querySelector("[data-ai-precheck-link-inspection]")
    expect(linkDetails?.textContent).toContain("Chỉ đọc phần đầu")
    expect(linkDetails?.textContent).not.toContain("Đã đọc được nguồn")
    expect(linkDetails?.textContent).toContain("mới đọc phần đầu trang")

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })
})
