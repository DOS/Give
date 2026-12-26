import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import type { CampaignTransparencySummary } from "@/lib/transparency"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))

import { TransparencySummaryBox } from "./TransparencySummaryBox"

function summaryFixture(overrides: Partial<CampaignTransparencySummary> = {}): CampaignTransparencySummary {
  return {
    campaign_id: "33333333-3333-4333-8333-333333333333",
    last_statement_at: "2026-11-20T08:00:00Z",
    matched_incoming_total: 5_000_000,
    disbursable_total: 10_000_000,
    disbursed_total: 6_500_000,
    refunded_total: 0,
    evidence_count: 14,
    unexplained_inbound_count: 0,
    unexplained_out_count: 0,
    has_impact_report: false,
    impact_report_published_at: null,
    milestone_rollups: [],
    ...overrides,
  }
}

describe("TransparencySummaryBox (DOS/Give#314)", () => {
  it("renders statement freshness, disbursed %, evidence count, zero unexplained badge, and statement link", () => {
    const html = renderToStaticMarkup(
      createElement(TransparencySummaryBox, { slug: "xay-truong-ban-may", summary: summaryFixture() })
    )
    expect(html).toContain("Tóm tắt minh bạch sao kê")
    expect(html).toContain("Sao kê cập nhật lúc")
    expect(html).toContain("65%")
    expect(html).toContain("14")
    expect(html).toContain("ảnh hóa đơn / biên nhận")
    expect(html).toContain("0 chưa giải trình")
    expect(html).toContain('href="/kiem-tra?url=https%3A%2F%2Fgive.vn%2Fchien-dich%2Fxay-truong-ban-may"')
    expect(html).toContain("Kiểm tra độ tin cậy (AI) →")
    expect(html).toContain('href="/chien-dich/xay-truong-ban-may/bao-cao"')
    expect(html).toContain("Xem / In báo cáo Nghị định 93 (PDF) →")
    expect(html).toContain('href="/chien-dich/xay-truong-ban-may/sao-ke"')
    expect(html).not.toContain("#bao-cao-tong-ket")
  })

  it("falls back to /kiem-tra when slug is empty or dot-segment and safely encodes special slug characters (DOS/Give#1383)", () => {
    for (const invalidSlug of ["   ", ".", ".."]) {
      const fallbackHtml = renderToStaticMarkup(
        createElement(TransparencySummaryBox, { slug: invalidSlug, summary: summaryFixture() })
      )
      expect(fallbackHtml).toContain('href="/kiem-tra"')
      expect(fallbackHtml).toContain("Kiểm tra độ tin cậy (AI) →")
    }

    const specialSlugHtml = renderToStaticMarkup(
      createElement(TransparencySummaryBox, { slug: "chien-dich/a?b=1", summary: summaryFixture() })
    )
    expect(specialSlugHtml).toContain(
      'href="/kiem-tra?url=https%3A%2F%2Fgive.vn%2Fchien-dich%2Fchien-dich%252Fa%253Fb%253D1"'
    )
  })

  it("renders empty freshness copy, dash for zero disbursable %, unexplained breakdown, and impact report jump link when present", () => {
    const html = renderToStaticMarkup(
      createElement(TransparencySummaryBox, {
        slug: "xay-truong-ban-may",
        summary: summaryFixture({
          last_statement_at: null,
          disbursable_total: 0,
          disbursed_total: 0,
          unexplained_inbound_count: 2,
          unexplained_out_count: 1,
          has_impact_report: true,
          impact_report_published_at: "2026-11-21T00:00:00Z",
        }),
      })
    )
    expect(html).toContain("Chưa có giao dịch sao kê nào được ghi nhận")
    expect(html).toContain(">—<")
    expect(html).not.toContain(">0%<")
    expect(html).toContain("3 chưa giải trình")
    expect(html).toContain("(2 vào · 1 ra)")
    expect(html).toContain('href="#bao-cao-tong-ket"')
    expect(html).toContain("bg-primary-soft")
    expect(html).not.toContain("bg-brand-soft")
  })

  it("omits #bao-cao-tong-ket anchor when showImpactReportLink is false even if summary.has_impact_report is true", () => {
    const html = renderToStaticMarkup(
      createElement(TransparencySummaryBox, {
        slug: "xay-truong-ban-may",
        summary: summaryFixture({ has_impact_report: true }),
        showImpactReportLink: false,
      })
    )
    expect(html).not.toContain("#bao-cao-tong-ket")
  })

  it("gives trust-check, report, statement, and impact report links >= 44px mobile touch targets (DOS/Give#676, #1383)", () => {
    const html = renderToStaticMarkup(
      createElement(TransparencySummaryBox, {
        slug: "xay-truong-ban-may",
        summary: summaryFixture({ has_impact_report: true }),
      })
    )
    const linkMatches = [...html.matchAll(/<a [^>]*class="([^"]*)"[^>]*>/g)]
    expect(linkMatches).toHaveLength(4)
    for (const match of linkMatches) {
      expect(match[1].split(/\s+/)).toContain("min-h-11")
    }
  })

  it("renders RealtimeReconcileBadge with accessible <InfoTip> when isRealtimeReconciled is true and hides it by default (DOS/Give#879)", () => {
    const withoutRealtime = renderToStaticMarkup(
      createElement(TransparencySummaryBox, {
        slug: "xay-truong-ban-may",
        summary: summaryFixture(),
      })
    )
    expect(withoutRealtime).not.toContain("Đối soát tự động")
    expect(withoutRealtime).not.toContain('data-slot="infotip-trigger"')

    const withRealtime = renderToStaticMarkup(
      createElement(TransparencySummaryBox, {
        slug: "xay-truong-ban-may",
        summary: summaryFixture(),
        isRealtimeReconciled: true,
      })
    )
    expect(withRealtime).toContain("Đối soát tự động &lt;60 giây")
    expect(withRealtime).toContain('data-slot="infotip-trigger"')
    expect(withRealtime).toContain('aria-label="Giải thích về đối soát tự động dưới 60 giây"')
    expect(withRealtime).toContain("trong vòng 60 giây, tiền vẫn đi thẳng vào tài khoản ngân hàng của chiến dịch.")
    expect(withRealtime).toContain("before:size-11")
    expect(withRealtime).toContain('class="flex min-w-0 items-start gap-3"')
    expect(withRealtime).toContain('class="mt-1 flex min-w-0 flex-wrap items-center gap-2"')
    const unexplainedMatch = withRealtime.match(/<span class="([^"]*)">0 chưa giải trình<\/span>/)
    expect(unexplainedMatch).not.toBeNull()
    const unexplainedClasses = unexplainedMatch![1].split(/\s+/)
    expect(unexplainedClasses).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(unexplainedClasses).not.toContain("whitespace-nowrap")
  })
})
