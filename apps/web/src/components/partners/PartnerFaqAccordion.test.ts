// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import {
  ORGANIZER_FAQS,
  PartnerFaqAccordion,
  SPONSOR_FAQS,
  type PartnerFaqItem,
} from "@/components/partners/PartnerFaqAccordion"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

describe("PartnerFaqAccordion (DOS/Give#512)", () => {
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
    restorePolyfills()
  })

  it("exports 5 curated executive SPONSOR_FAQS and 8 practical ORGANIZER_FAQS with unique IDs", () => {
    expect(SPONSOR_FAQS).toHaveLength(5)
    expect(ORGANIZER_FAQS).toHaveLength(8)

    const allIds = [...SPONSOR_FAQS, ...ORGANIZER_FAQS].map((item) => item.id)
    expect(new Set(allIds).size).toBe(13)

    const sponsorText = SPONSOR_FAQS.map((i) => `${i.question} ${i.answer}`).join(" ")
    expect(sponsorText).toContain("không thu hộ")
    expect(sponsorText).toContain("1:1")
    expect(sponsorText).toContain("Nghị định 93")
    expect(sponsorText).toContain("sao kê")
    const sponsorAuditFaq = SPONSOR_FAQS.find((i) => i.id === "sponsor-decree-93-audit")
    expect(sponsorAuditFaq?.answer).toContain("/chien-dich/[slug]/bao-cao")
    expect(sponsorAuditFaq?.answer).toContain("khổ A4")
    expect(sponsorAuditFaq?.answer).toContain("window.print()")
    expect(sponsorAuditFaq?.answer).toContain("không tạo hay lưu tệp PDF trên máy chủ")
    expect(sponsorAuditFaq?.answer).toContain("BigInt")
    expect(sponsorAuditFaq?.answer).toContain("mã QR vector")
    expect(sponsorAuditFaq?.answer).toContain("/sao-ke")
    expect(sponsorAuditFaq?.answer).toContain("/bao-cao")
    expect(sponsorAuditFaq?.answer).toContain("Nghị định 13/2023/NĐ-CP")

    const organizerText = ORGANIZER_FAQS.map((i) => `${i.question} ${i.answer}`).join(" ")
    expect(organizerText).toContain("0% phí nền tảng")
    expect(organizerText).toContain("VietQR")
    expect(organizerText).toContain("xác minh")
    expect(organizerText).toContain("Nghị định 93")
    expect(organizerText).toContain("47 ngân hàng NAPAS")
    expect(organizerText).not.toContain("5 ngân hàng")
    expect(organizerText).not.toContain("9 ngân hàng phổ biến")
    for (const bank of [
      "MB Bank",
      "Vietcombank",
      "BIDV",
      "ACB",
      "Techcombank",
      "VPBank",
      "TPBank",
      "VietinBank",
      "Sacombank",
    ]) {
      expect(organizerText).toContain(bank)
    }
    expect(organizerText).toContain("1:1")
    expect(organizerText).toContain("/tao-chien-dich")
    expect(organizerText).toContain("/me/campaigns")
    expect(organizerText).toContain("0–100")
    expect(organizerText).toContain("không gọi mạng")
    expect(organizerText).toContain("DOS Claw")
    expect(organizerText).toContain("DOSafe")
    expect(organizerText).toContain("1 chạm")
    expect(organizerText).toContain("Hoàn tác")
    expect(organizerText).toContain("không tự ghi đè")
    expect(organizerText).toContain("Nghị định 13/2023")
    expect(organizerText).toContain("đồng tổ chức biên tập viên")
    expect(organizerText).toContain("/me/campaigns/[id]/disbursements")
    expect(organizerText).toContain("Canvas 2D")
    expect(organizerText).toContain("EXIF/GPS")
    expect(organizerText).toContain("WebP")
    expect(organizerText).toContain("BigInt")
    expect(organizerText).toContain("RAM")
    expect(organizerText).toContain("chỉ mở cho chủ chiến dịch")
    const organizerDecree93Faq = ORGANIZER_FAQS.find((i) => i.id === "organizer-decree-93")
    expect(organizerDecree93Faq?.answer).toContain("/chien-dich/[slug]/bao-cao")
    expect(organizerDecree93Faq?.answer).toContain("khổ A4")
    expect(organizerDecree93Faq?.answer).toContain("window.print()")
    expect(organizerDecree93Faq?.answer).toContain("không tạo hay lưu tệp PDF trên máy chủ")
    expect(organizerDecree93Faq?.answer).toContain("BigInt")
    expect(organizerDecree93Faq?.answer).toContain("99%")
    expect(organizerDecree93Faq?.answer).toContain("mã QR vector")
    expect(organizerDecree93Faq?.answer).toContain("/sao-ke")
    expect(organizerDecree93Faq?.answer).toContain("/bao-cao")
    expect(organizerDecree93Faq?.answer).toContain("Nghị định 13/2023/NĐ-CP")
    expect(organizerDecree93Faq?.answer).toContain("/me/campaigns/[id]#impact-report")
    expect(organizerDecree93Faq?.answer).toContain("tóm tắt tri ân")

    const aiControlFaq = ORGANIZER_FAQS.find((i) => i.id === "organizer-ai-control-privacy")
    expect(aiControlFaq?.answer).toContain("/me/campaigns/[id]")
    expect(aiControlFaq?.answer).toContain("#updates")
    expect(aiControlFaq?.answer).toContain("/me/campaigns/[id]#impact-report")
    expect(aiControlFaq?.answer).toContain("báo cáo tổng kết tác động")
    expect(aiControlFaq?.answer).toContain("100% cục bộ trên trình duyệt")
    expect(aiControlFaq?.answer).toContain("không gọi mạng")
    expect(aiControlFaq?.answer).toContain("mã bệnh nhân")
    expect(aiControlFaq?.answer).toContain("giữ nguyên các con số tiền VNĐ")
    expect(aiControlFaq?.answer).toContain("ngày tháng")
    expect(aiControlFaq?.answer).toContain("@give.vn")
    expect(aiControlFaq?.answer).toContain("POST /api/campaigns/update-ai-check")
    expect(aiControlFaq?.answer).toContain("POST /api/campaigns/impact-report-ai-check")
    expect(aiControlFaq?.answer).toContain("DOS Claw / AI Gateway")
    expect(aiControlFaq?.answer).toContain("không tự ghi đè hay tự động đăng")
    expect(aiControlFaq?.answer).toContain("đồng tổ chức biên tập viên")
    expect(aiControlFaq?.answer).toContain("không ghi nhật ký PII")
  })

  it("renders nothing when items is empty", () => {
    expect(renderToStaticMarkup(createElement(PartnerFaqAccordion, { heading: "Câu hỏi thường gặp", items: [] }))).toBe(
      ""
    )
  })

  it("renders SSR-crawlable forceMount answers with print:block and escapes raw HTML safely", () => {
    const unsafeItems: PartnerFaqItem[] = [
      {
        id: "xss-1",
        question: "Câu hỏi <script>alert(1)</script>?",
        answer: '<img src=x onerror="alert(1)">Nội dung an toàn',
      },
    ]

    const html = renderToStaticMarkup(
      createElement(PartnerFaqAccordion, {
        id: "hoi-dap-doanh-nghiep",
        heading: "Câu hỏi thường gặp cho doanh nghiệp",
        description: "Giải đáp về cơ chế đối ứng 1:1 và chứng từ CSR.",
        items: unsafeItems,
      })
    )

    expect(html).toContain('id="hoi-dap-doanh-nghiep"')
    expect(html).toContain('aria-labelledby="hoi-dap-doanh-nghiep-heading"')
    expect(html).toContain('data-slot="accordion"')
    expect(html).toContain('data-slot="accordion-trigger"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain("print:block")
    expect(html).toContain("Nội dung an toàn")
    expect(html).not.toContain("<script>")
    expect(html).not.toContain("<img ")
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;")
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;")
  })

  it("allows expanding multiple FAQ items simultaneously and supports keyboard navigation", () => {
    act(() => {
      root.render(
        createElement(PartnerFaqAccordion, {
          id: "hoi-dap-to-chuc",
          heading: "Câu hỏi thường gặp cho ban tổ chức",
          items: ORGANIZER_FAQS,
        })
      )
    })

    const triggers = [...container.querySelectorAll<HTMLButtonElement>('[data-slot="accordion-trigger"]')]
    expect(triggers).toHaveLength(ORGANIZER_FAQS.length)
    expect(triggers.every((t) => t.getAttribute("aria-expanded") === "false")).toBe(true)

    // Multiple items can remain open simultaneously (type="multiple")
    act(() => {
      triggers[0].click()
      triggers[2].click()
    })
    expect(triggers[0].getAttribute("aria-expanded")).toBe("true")
    expect(triggers[1].getAttribute("aria-expanded")).toBe("false")
    expect(triggers[2].getAttribute("aria-expanded")).toBe("true")

    // Keyboard ArrowDown moves focus from trigger 0 to trigger 1
    act(() => {
      triggers[0].focus()
      triggers[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
    })
    expect(document.activeElement).toBe(triggers[1])
  })
})
