// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import {
  buildOrganizerFaqs,
  ORGANIZER_FAQS,
  PartnerFaqAccordion,
  SPONSOR_FAQS,
  type PartnerFaqItem,
} from "@/components/partners/PartnerFaqAccordion"
import { TINGEE_ACB_BIN } from "@/lib/tingee-banks"
import {
  ALL_LINKABLE_TINGEE_BANK_BINS,
  buildPublicTingeeRealtimeSummary,
  SAFE_MODE_TINGEE_SUMMARY,
} from "@/lib/tingee-public-copy"
import { installRadixDomPolyfills } from "@/test-utils/radix-dom"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const FORBIDDEN_ENGINEERING_TOKENS = [
  "BigInt",
  "window.print",
  "POST /api/",
  "/api/campaigns/",
  "/quan-ly/chien-dich/[id]",
  "/chien-dich/[slug]",
  "#updates",
  "#impact-report",
  "Canvas 2D",
  "EXIF/GPS",
  "WebP",
  "AI Gateway",
  "mã QR vector",
  "webhook",
  "HMAC-SHA512",
  "sub-merchant",
  "Master Merchant",
  "Zero-Custody",
  "zero-custody",
] as const

function countSentences(paragraph: string): number {
  return paragraph
    .split(/[.!?]+(?:\s+|$)/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0).length
}

function collectFaqCopy(items: readonly PartnerFaqItem[]): string {
  return items.map((i) => [i.question, i.answer, ...(i.bullets ?? [])].join(" ")).join(" ")
}

describe("PartnerFaqAccordion (DOS/Give#512 & #809)", () => {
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

  it("exports 5 curated executive SPONSOR_FAQS and 8 practical ORGANIZER_FAQS in crisp plain Vietnamese with zero leaked engineering internals", () => {
    expect(SPONSOR_FAQS).toHaveLength(5)
    expect(ORGANIZER_FAQS).toHaveLength(8)

    const allItems = [...SPONSOR_FAQS, ...ORGANIZER_FAQS]
    const allIds = allItems.map((item) => item.id)
    expect(new Set(allIds).size).toBe(13)

    // DESIGN.md v2 zero-text-wall invariant: every FAQ paragraph has <= 2 short sentences,
    // and every supplemental bullet is a single concise sentence.
    for (const item of allItems) {
      expect(countSentences(item.answer), `${item.id} answer sentence count`).toBeLessThanOrEqual(2)
      for (const bullet of item.bullets ?? []) {
        expect(countSentences(bullet), `${item.id} bullet sentence count`).toBeLessThanOrEqual(2)
      }
    }

    const combinedCopy = collectFaqCopy(allItems)
    for (const token of FORBIDDEN_ENGINEERING_TOKENS) {
      expect(combinedCopy).not.toContain(token)
    }
    expect(combinedCopy).not.toMatch(/\bPII\b/)
    expect(combinedCopy).not.toMatch(/\bRAM\b/)
    expect(combinedCopy).not.toMatch(/(?<![A-Za-z0-9._%+-])@give\.vn\b/)

    const sponsorText = collectFaqCopy(SPONSOR_FAQS)
    expect(sponsorText).toContain("không thu hộ")
    expect(sponsorText).toContain("1:1")
    expect(sponsorText).toContain("Nghị định 93")
    expect(sponsorText).toContain("sao kê")
    const sponsorAuditFaq = SPONSOR_FAQS.find((i) => i.id === "sponsor-decree-93-audit")!
    const sponsorAuditFull = [sponsorAuditFaq.answer, ...(sponsorAuditFaq.bullets ?? [])].join(" ")
    expect(sponsorAuditFull).toContain("khổ A4")
    expect(sponsorAuditFull).toContain("không tạo hay lưu tệp PDF trên máy chủ")
    expect(sponsorAuditFull).toContain("mã QR đối chiếu")
    expect(sponsorAuditFull).toContain("sổ cái công khai")
    expect(sponsorAuditFull).toContain("Nghị định 13/2023/NĐ-CP")

    const organizerText = collectFaqCopy(ORGANIZER_FAQS)
    expect(organizerText).toContain("0% phí nền tảng")
    expect(organizerText).toContain("VietQR")
    expect(organizerText).toContain("xác minh")
    expect(organizerText).toContain("Nghị định 93")
    expect(organizerText).toContain("47 ngân hàng Việt Nam")
    expect(organizerText).not.toMatch(/\bNAPAS\b|DOSafe|DOS\s*Claw/i)
    // Default ORGANIZER_FAQS fails closed to Safe Mode (zero unverified realtime claims)
    expect(organizerText).not.toContain("dưới 60 giây")
    expect(organizerText).not.toContain("15 ngân hàng")
    expect(organizerText).not.toMatch(/\b5 ngân hàng\b/)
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
    expect(organizerText).toContain("0–100")
    expect(organizerText).toContain("không gọi mạng")
    expect(organizerText).toContain("Trợ lý AI Give")
    expect(organizerText).toContain("kiểm tra an toàn tự động")
    expect(organizerText).toContain("1 chạm")
    expect(organizerText).toContain("Hoàn tác")
    expect(organizerText).toContain("không tự ghi đè")
    expect(organizerText).toContain("Nghị định 13/2023")
    expect(organizerText).toContain("đồng tổ chức biên tập viên")
    expect(organizerText).toContain("chỉ mở cho chủ chiến dịch")

    const organizerDecree93Faq = ORGANIZER_FAQS.find((i) => i.id === "organizer-decree-93")!
    const organizerDecree93Full = [organizerDecree93Faq.answer, ...(organizerDecree93Faq.bullets ?? [])].join(" ")
    expect(organizerDecree93Full).toContain("khổ A4")
    expect(organizerDecree93Full).toContain("không tạo hay lưu tệp PDF trên máy chủ")
    expect(organizerDecree93Full).toContain("99%")
    expect(organizerDecree93Full).toContain("mã QR đối chiếu")
    expect(organizerDecree93Full).toContain("sổ cái công khai")
    expect(organizerDecree93Full).toContain("Nghị định 13/2023/NĐ-CP")
    expect(organizerDecree93Full).toContain("tóm tắt tri ân")

    const aiControlFaq = ORGANIZER_FAQS.find((i) => i.id === "organizer-ai-control-privacy")!
    const aiControlFull = [aiControlFaq.answer, ...(aiControlFaq.bullets ?? [])].join(" ")
    expect(aiControlFull).toContain("báo cáo tổng kết tác động")
    expect(aiControlFull).toContain("100% cục bộ trên trình duyệt")
    expect(aiControlFull).toContain("không gọi mạng")
    expect(aiControlFull).toContain("mã bệnh nhân")
    expect(aiControlFull).toContain("giữ nguyên các con số tiền VNĐ")
    expect(aiControlFull).toContain("ngày tháng")
    expect(aiControlFull).toContain("Trợ lý AI Give")
    expect(aiControlFull).not.toMatch(/DOS\s*Claw/i)
    expect(aiControlFull).toContain("không tự ghi đè hay tự động đăng")
    expect(aiControlFull).toContain("đồng tổ chức biên tập viên")
    expect(aiControlFull).toContain("không ghi lưu dữ liệu cá nhân")
  })

  it("builds dynamic ORGANIZER_FAQS truthfully for Safe Mode, ACB-only, partial, and full 15-bank configs while preserving <= 2 sentence limit (DOS/Give#886)", () => {
    const configs = [
      { name: "safe-mode", summary: SAFE_MODE_TINGEE_SUMMARY },
      {
        name: "acb-only",
        summary: buildPublicTingeeRealtimeSummary({ configured: true, enabledBankBins: [TINGEE_ACB_BIN] }),
      },
      {
        name: "partial-3",
        summary: buildPublicTingeeRealtimeSummary({
          configured: true,
          enabledBankBins: [TINGEE_ACB_BIN, "970423", "970432"],
        }),
      },
      {
        name: "full-15",
        summary: buildPublicTingeeRealtimeSummary({
          configured: true,
          enabledBankBins: ALL_LINKABLE_TINGEE_BANK_BINS,
        }),
      },
    ]

    for (const { name, summary } of configs) {
      const faqs = buildOrganizerFaqs(summary)
      expect(faqs, name).toHaveLength(8)
      for (const item of faqs) {
        expect(countSentences(item.answer), `${name}:${item.id} answer`).toBeLessThanOrEqual(2)
        for (const bullet of item.bullets ?? []) {
          expect(countSentences(bullet), `${name}:${item.id} bullet`).toBeLessThanOrEqual(2)
        }
      }
      const copy = collectFaqCopy(faqs)
      for (const token of FORBIDDEN_ENGINEERING_TOKENS) {
        expect(copy, `${name} forbidden ${token}`).not.toContain(token)
      }
      expect(copy, `${name} plain-language guard`).not.toMatch(/\bNAPAS\b|DOSafe|DOS\s*Claw/i)
    }

    const acbFaqs = buildOrganizerFaqs(
      buildPublicTingeeRealtimeSummary({ configured: true, enabledBankBins: [TINGEE_ACB_BIN] })
    )
    const acbDirect = acbFaqs.find((i) => i.id === "organizer-direct-bank")!
    const acbDirectText = [acbDirect.answer, ...(acbDirect.bullets ?? [])].join(" ")
    expect(acbDirectText).toContain("dưới 60 giây cho ngân hàng ACB")
    expect(acbDirectText).toContain("ACB (liên kết tài khoản thực)")
    expect(acbDirectText).not.toContain("15 ngân hàng")
    expect(acbDirectText).not.toMatch(/tài khoản định danh|\bVA\b|ShinhanBank|Co-opBank|PGBank/)

    const fullFaqs = buildOrganizerFaqs(
      buildPublicTingeeRealtimeSummary({ configured: true, enabledBankBins: ALL_LINKABLE_TINGEE_BANK_BINS })
    )
    const fullText = collectFaqCopy(fullFaqs)
    expect(fullText).toContain("dưới 60 giây cho 15 ngân hàng")
    expect(fullText).toContain("PGBank")
    expect(fullText).toContain("Co-opBank")
    expect(fullText).toContain("ShinhanBank")
    expect(fullText).toContain("đối soát chéo chống trùng")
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
