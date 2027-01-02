import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

import {
  TRANSPARENT_PRODUCTION_MOAT,
  TRANSPARENT_PRODUCTION_MOAT_DEMO,
  TransparentProductionTrustBlock,
} from "./TransparentProductionTrustBlock"

describe("TransparentProductionTrustBlock (DOS/Give#1809)", () => {
  it("renders honest real-campaign wording without falsely guaranteeing every expense has proofs", () => {
    const html = renderToStaticMarkup(
      createElement(TransparentProductionTrustBlock, {
        goalAmount: 120_000_000,
        endsAt: "2026-12-10T10:00:00.000Z",
        paymentWindowDays: 7,
        customRiskNote: "Đổi mới 1-đổi-1 trong 14 ngày nếu lỗi in ấn.",
      })
    )

    expect(html).toContain("Cam kết &amp; Minh bạch sản xuất")
    expect(html).toContain("Chống bùng hàng")
    expect(html).toContain(TRANSPARENT_PRODUCTION_MOAT.replace("&", "&amp;"))
    expect(html).toContain("chưa đủ chứng từ sẽ được gắn nhãn")
    expect(html).toContain("120.000.000")
    expect(html).toContain("7 ngày")
    expect(html).toContain("Đổi mới 1-đổi-1 trong 14 ngày nếu lỗi in ấn.")
    expect(html).toContain('href="/huong-dan/nguoi-ung-ho-goi-von"')
    expect(html).toContain("Cách gọi vốn cộng đồng hoạt động an toàn?")
    expect(html).toContain("data-backer-safety-guide-link")
    expect(html).toContain("min-h-11")
    expect(html).toContain("print:hidden")
    expect(html).not.toContain("rounded-full")
    expect(html).not.toContain("\u2014")
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
  })

  it("renders curated demo wording when isDemo is true", () => {
    const html = renderToStaticMarkup(
      createElement(TransparentProductionTrustBlock, {
        goalAmount: 120_000_000,
        isDemo: true,
      })
    )

    expect(html).toContain(TRANSPARENT_PRODUCTION_MOAT_DEMO.replace("&", "&amp;"))
    expect(html).toContain("Trong dự án mẫu này")
  })
})
