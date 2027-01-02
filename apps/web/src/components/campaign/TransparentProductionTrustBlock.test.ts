import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { TRANSPARENT_PRODUCTION_MOAT, TransparentProductionTrustBlock } from "./TransparentProductionTrustBlock"

describe("TransparentProductionTrustBlock (DOS/Give#1809)", () => {
  it("renders Give Vietnam crowdfunding trust moat, goal details, and creator risk note cleanly", () => {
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
    expect(html).toContain("120.000.000")
    expect(html).toContain("7 ngày")
    expect(html).toContain("Đổi mới 1-đổi-1 trong 14 ngày nếu lỗi in ấn.")
    expect(html).not.toContain("rounded-full")
    expect(html).not.toContain("\u2014")
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
  })
})
