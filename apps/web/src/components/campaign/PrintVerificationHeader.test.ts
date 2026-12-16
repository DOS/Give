// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import type { PublicAccountChange } from "@/lib/account-swaps"

import {
  extractLatestDossierReceivingAccount,
  formatLatestPublicAccountTarget,
  maskDecree13Text,
  PRINT_HEADER_TITLE_REPORT,
  PRINT_HEADER_TITLE_STATEMENT,
  PRINT_QR_CAPTION_VI,
  PrintVerificationHeader,
} from "./PrintVerificationHeader"

const COMPONENT_PATH = join(dirname(fileURLToPath(import.meta.url)), "PrintVerificationHeader.tsx")

function parseDoc(html: string) {
  const win = new Window()
  win.document.body.innerHTML = html
  return win.document
}

describe("PrintVerificationHeader (DOS/Give#768)", () => {
  it("is a pure Server Component without 'use client', uses zero raw Tailwind palette classes, and strictly follows the 4px spacing grid", () => {
    const source = readFileSync(COMPONENT_PATH, "utf8")
    expect(source).not.toMatch(/^\s*["']use client["']/m)
    expect(source).not.toMatch(
      /\b(bg|text|border)-(white|black|slate|gray|zinc|neutral|stone|emerald|amber|red)-?\d*\b/
    )
    expect(source).not.toMatch(/\b(p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap|gap-x|gap-y|space-x|space-y)-\d+\.5\b/)
    expect(source).not.toMatch(/\b(p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap|gap-x|gap-y|space-x|space-y)-5\b/)
    expect(source).not.toMatch(/width=\{15\}|height=\{15\}/)
  })

  it("renders official statement Decree 93 header, crisp SVG QR, canonical give.vn URL, verified organizer, masked bank account, and tabular-nums totals", () => {
    const html = renderToStaticMarkup(
      createElement(PrintVerificationHeader, {
        variant: "statement",
        campaignSlug: "xay-truong-ban-may",
        campaignTitle: "Xây trường Bản Mây",
        organizerName: "Quỹ Bản Mây",
        organizerVerified: true,
        organizerMeta: "Tổ chức",
        receivingAccountMasked: "MBBank ****5678",
        printedAtText: "16/12/2026, 11:30",
        printedAtIso: "2026-12-16T04:30:00.000Z",
        contextNote: "Bộ lọc: Tiền ra · Trang 2/3 (50/120 giao dịch)",
        summaryItems: [
          { label: "Đã nhận", value: "2.500.000 ₫" },
          { label: "Đã chi", value: "700.000 ₫" },
          { label: "Còn lại", value: "1.700.000 ₫" },
          { label: "Chưa giải trình", value: "200.000 ₫ (1 khoản)", tone: "warning" },
        ],
      })
    )

    const doc = parseDoc(html)
    const root = doc.querySelector('[data-print-verification-header="statement"]')
    expect(root).not.toBeNull()
    const rootCls = root?.getAttribute("class") ?? ""
    expect(rootCls).toContain("print-only")
    expect(rootCls).toContain("hidden")
    expect(rootCls).toContain("print:block")
    expect(rootCls).toContain("print:break-inside-avoid")

    // Never adds a duplicate <h1> to the page
    expect(doc.querySelectorAll("h1")).toHaveLength(0)

    expect(doc.querySelector("[data-print-header-title]")?.textContent).toBe(PRINT_HEADER_TITLE_STATEMENT)
    expect(doc.querySelector("[data-print-header-campaign-title]")?.textContent).toBe("Xây trường Bản Mây")

    const organizer = doc.querySelector("[data-print-header-organizer]")
    expect(organizer?.textContent).toContain("Quỹ Bản Mây")
    expect(organizer?.textContent).toContain("Đã xác minh")
    expect(organizer?.textContent).toContain("(Tổ chức)")

    const account = doc.querySelector("[data-print-header-account]")
    expect(account?.textContent).toContain("xay-truong-ban-may")
    expect(account?.textContent).toContain("TK MBBank ••••5678")

    const timestamp = doc.querySelector("[data-print-header-timestamp]")
    expect(timestamp?.textContent).toBe("16/12/2026, 11:30")
    expect(timestamp?.querySelector("time")?.getAttribute("datetime")).toBe("2026-12-16T04:30:00.000Z")
    expect(timestamp?.closest(".tabular-nums")).not.toBeNull()

    const canonicalLink = doc.querySelector("[data-print-header-canonical-url]")
    expect(canonicalLink?.getAttribute("href")).toBe("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(canonicalLink?.textContent).toBe("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")

    // Crisp zero-network SVG QR + exact Vietnamese caption
    const qrSvg = doc.querySelector('[data-print-header-qr] svg[role="img"]')
    expect(qrSvg).not.toBeNull()
    expect(qrSvg?.getAttribute("shape-rendering")).toBe("crispEdges")
    expect(qrSvg?.getAttribute("viewBox")).toMatch(/^0 0 \d+ \d+$/)
    expect(qrSvg?.querySelector("rect")?.getAttribute("fill")).toBe("#ffffff")
    expect(qrSvg?.querySelector("path")?.getAttribute("fill")).toBe("#111318")
    expect((qrSvg?.querySelector("path")?.getAttribute("d") ?? "").length).toBeGreaterThan(20)
    expect(qrSvg?.outerHTML).not.toContain("currentColor")
    expect(qrSvg?.outerHTML).not.toContain("var(--")
    expect(doc.querySelector("[data-print-header-qr-caption]")?.textContent).toBe(PRINT_QR_CAPTION_VI)

    // Summary row with tabular-nums and warning tone on unexplained items
    const summary = doc.querySelector("[data-print-header-summary]")
    expect(summary?.getAttribute("class")).toContain("tabular-nums")
    expect(summary?.getAttribute("class")).toContain("print:break-inside-avoid")
    expect(summary?.textContent).toContain("2.500.000 ₫")
    expect(summary?.textContent).toContain("200.000 ₫ (1 khoản)")
  })

  it("renders official Decree 93 closing report variant with canonical /bao-cao URL and secondary statement URL", () => {
    const html = renderToStaticMarkup(
      createElement(PrintVerificationHeader, {
        variant: "report",
        campaignSlug: "xay-truong-ban-may",
        campaignTitle: "Xây trường Bản Mây",
        organizerName: "Quỹ Bản Mây",
        organizerVerified: true,
        printedAtText: "17:05 13/12/2026 (+07:00)",
        origin: "https://give.vn",
        secondaryVerificationLabel: "Sao kê đối chiếu",
        secondaryVerificationUrl: "https://give.vn/chien-dich/xay-truong-ban-may/sao-ke",
      })
    )

    const doc = parseDoc(html)
    expect(doc.querySelector("[data-print-header-title]")?.textContent).toBe(PRINT_HEADER_TITLE_REPORT)
    expect(doc.querySelector("[data-print-header-canonical-url]")?.getAttribute("href")).toBe(
      "https://give.vn/chien-dich/xay-truong-ban-may/bao-cao"
    )
    expect(doc.querySelector("[data-print-header-secondary-url]")?.textContent).toContain(
      "Sao kê đối chiếu: https://give.vn/chien-dich/xay-truong-ban-may/sao-ke"
    )
    expect(doc.querySelector('[data-print-header-qr] svg[role="img"]')).not.toBeNull()
  })

  it("strictly enforces Decree 13 PII masking on spaced/hyphenated CCCD, CMND, bank accounts, 11-digit/(+84) phones, and emails while preserving VND & dates", () => {
    // 10-digit, 11-digit landline, +84, and (+84) phones
    expect(maskDecree13Text("Liên hệ 0912 345 678 hoặc +84987654321")).toBe("Liên hệ ••••678 hoặc ••••321")
    expect(maskDecree13Text("Máy bàn 028 3822 5678")).toBe("Máy bàn ••••678")
    expect(maskDecree13Text("Di động (+84) 912 345 678")).toBe("Di động ••••678")

    // Raw, spaced, and hyphenated 12-digit CCCD & 9-digit CMND (zero prefix or >4-digit leak)
    expect(maskDecree13Text("CCCD 079203001234")).toBe("CCCD ••••1234")
    expect(maskDecree13Text("CCCD 079 203 001 234")).toBe("CCCD ••••1234")
    expect(maskDecree13Text("CCCD 079-203-001-234")).toBe("CCCD ••••1234")
    expect(maskDecree13Text("CMND 123 456 789 · 123-456-789")).toBe("CMND ••••6789 · ••••6789")

    // Raw, spaced, and hyphenated bank accounts (zero prefix leak on mid-string zeros)
    expect(maskDecree13Text("ACB 12345678")).toBe("ACB ••••5678")
    expect(maskDecree13Text("Vietcombank 19036888999012")).toBe("Vietcombank ••••9012")
    expect(maskDecree13Text("Techcombank 1903 6888 9990 12")).toBe("Techcombank ••••9012")
    expect(maskDecree13Text("Techcombank 1903-6888-9990-12")).toBe("Techcombank ••••9012")

    // Email scrubbing
    expect(maskDecree13Text("Email donor@example.com")).toBe("Email [đã ẩn email theo NĐ 13]")

    // Preserves dot-grouped VND amounts (including 1B+ VND), slash dates, ISO dates, year ranges, and quantity ranges
    const vndAndDateSample = "Đã nhận 125.000.000 ₫ / mục tiêu 1.000.000.000 ₫ ngày 16/12/2026 (2026-12-16)"
    expect(maskDecree13Text(vndAndDateSample)).toBe(vndAndDateSample)
    expect(maskDecree13Text("Học bổng năm học 2026-2027")).toBe("Học bổng năm học 2026-2027")
    expect(maskDecree13Text("Xây trường năm 2026 - 2027")).toBe("Xây trường năm 2026 - 2027")
    expect(maskDecree13Text("2026-11-01 - 2026-12-16")).toBe("2026-11-01 - 2026-12-16")
    expect(maskDecree13Text("Hỗ trợ 1500 - 2000 suất quà Tết")).toBe("Hỗ trợ 1500 - 2000 suất quà Tết")

    const html = renderToStaticMarkup(
      createElement(PrintVerificationHeader, {
        variant: "statement",
        campaignSlug: "xay-truong-ban-may",
        campaignTitle: "Xây trường Bản Mây",
        organizerName: "Nguyễn Văn A (+84) 912 345 678 donor@example.com",
        receivingAccountMasked: "MBBank 1903 6888 9990 12",
        printedAtText: "16/12/2026, 11:30",
        contextNote: "CCCD 079 203 001 234 · CMND 123 456 789 · Đã nhận 125.000.000 ₫",
        canonicalUrl: "javascript:alert(1)",
        secondaryVerificationLabel: "Đối chiếu 028 3822 5678",
        secondaryVerificationUrl: "javascript:alert(2)",
      })
    )

    expect(html).not.toContain("912 345 678")
    expect(html).not.toContain("3822 5678")
    expect(html).not.toContain("donor@example.com")
    expect(html).not.toContain("1903")
    expect(html).not.toContain("079")
    expect(html).not.toContain("123 456")
    expect(html).not.toContain("javascript:alert")
    expect(html).toContain("TK MBBank ••••9012")
    expect(html).toContain("125.000.000 ₫")
    expect(html).toContain("16/12/2026, 11:30")
    expect(html).toContain("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")

    const doc = parseDoc(html)
    expect(doc.querySelector("[data-print-header-secondary-url]")).toBeNull()
  })

  it("strips query tokens, hashes, and path overrides from canonicalUrl and secondaryVerificationUrl", () => {
    const html = renderToStaticMarkup(
      createElement(PrintVerificationHeader, {
        variant: "statement",
        campaignSlug: "xay-truong-ban-may",
        campaignTitle: "Xây trường Bản Mây",
        printedAtText: "16/12/2026, 11:30",
        canonicalUrl: "https://give.dos.me/spoofed/path?access_token=topsecret123#frag",
        secondaryVerificationLabel: "Báo cáo 0912 345 678",
        secondaryVerificationUrl: "https://give.dos.me/chien-dich/xay-truong-ban-may/bao-cao?token=leak456#section",
      })
    )

    expect(html).not.toContain("topsecret123")
    expect(html).not.toContain("leak456")
    expect(html).not.toContain("#frag")
    expect(html).not.toContain("#section")
    expect(html).not.toContain("/spoofed/path")
    expect(html).not.toContain("0912 345 678")

    const doc = parseDoc(html)
    const canonicalLink = doc.querySelector("[data-print-header-canonical-url]")
    expect(canonicalLink?.getAttribute("href")).toBe("https://give.dos.me/chien-dich/xay-truong-ban-may/sao-ke")
    expect(canonicalLink?.textContent).toBe("https://give.dos.me/chien-dich/xay-truong-ban-may/sao-ke")

    const secondary = doc.querySelector("[data-print-header-secondary-url]")
    expect(secondary?.textContent).toBe("Báo cáo ••••678: https://give.dos.me/chien-dich/xay-truong-ban-may/bao-cao")
  })

  it("formats latest public account swap targets cleanly and safely", () => {
    const swaps: PublicAccountChange[] = [
      {
        id: "swap-1",
        campaign_id: "c-1",
        changed_at: "2026-10-15T04:00:00.000Z",
        old_channel: "bank_api",
        old_bank_bin: "970436",
        old_chain: null,
        old_account_masked: "****1234",
        new_channel: "bank_api",
        new_bank_bin: "970422",
        new_chain: null,
        new_account_masked: "****5678",
        public_note: null,
      },
    ]
    expect(formatLatestPublicAccountTarget([])).toBeNull()
    expect(formatLatestPublicAccountTarget(swaps)).toBe("MBBank ••••5678")

    expect(extractLatestDossierReceivingAccount([])).toBeNull()
    expect(
      extractLatestDossierReceivingAccount([
        {
          description:
            "Từ 15/10/2026, 11:00, chiến dịch nhận tiền vào tài khoản MBBank ••••5678 thay cho Vietcombank ••••1234.",
        },
      ])
    ).toBe("MBBank ••••5678")
  })
})
