import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { MyAmbassadorLink } from "@/lib/ambassadors"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  tokens: [] as (string | undefined)[],
  serviceCalled: false,
}))

const redirectMock = vi.hoisted(() =>
  vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  })
)

const requireSessionMock = vi.hoisted(() =>
  vi.fn(async () => ({
    user: { id: USER, email: "amb@example.vn", name: "Minh" },
    accessToken: "amb-jwt",
  }))
)

vi.mock("next/navigation", () => ({ redirect: redirectMock }))
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))
vi.mock("@/lib/auth/session", () => ({ requireSession: requireSessionMock }))
vi.mock("@/lib/auth/origin", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/origin")>()
  return {
    ...actual,
    siteOrigin: () => "https://give.vn",
  }
})
vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.tokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.serviceCalled = true
    throw new Error("/quan-ly/dai-su/chung-nhan must NEVER call dbService()")
  },
}))

const { default: AmbassadorCertificatePage, metadata } = await import("./page")

function verifiedLinks(): MyAmbassadorLink[] {
  return [
    {
      campaign_id: "22222222-2222-4222-8222-222222222222",
      campaign_slug: "xay-truong-ban-may",
      campaign_title: "Xây trường Bản Mây",
      campaign_status: "live",
      campaign_type: "give",
      ref_code: "ab23cd45ef",
      display_name: "CLB Sinh viên Xanh",
      show_on_leaderboard: true,
      matched_count: 5,
      matched_total_vnd: 2_500_000,
      created_at: "2026-11-15T04:00:00.000Z",
      updated_at: "2026-11-22T04:00:00.000Z",
    },
    {
      campaign_id: "33333333-3333-4333-8333-333333333333",
      campaign_slug: "chien-dich-tam-dung",
      campaign_title: "Chiến dịch tạm dừng",
      campaign_status: "suspended",
      campaign_type: "back",
      ref_code: "xy98zw76ab",
      display_name: "CLB Sinh viên Xanh",
      show_on_leaderboard: false,
      matched_count: 1,
      matched_total_vnd: 500_000,
      created_at: "2026-11-10T04:00:00.000Z",
      updated_at: "2026-11-12T04:00:00.000Z",
    },
    {
      campaign_id: "44444444-4444-4444-8444-444444444444",
      campaign_slug: "chua-co-luot",
      campaign_title: "Chưa có lượt đối soát",
      campaign_status: "live",
      campaign_type: "give",
      ref_code: "zz11yy22xx",
      display_name: "CLB Sinh viên Xanh",
      show_on_leaderboard: true,
      matched_count: 0,
      matched_total_vnd: 0,
      created_at: "2026-11-25T04:00:00.000Z",
      updated_at: "2026-11-25T04:00:00.000Z",
    },
  ]
}

beforeEach(() => {
  vi.clearAllMocks()
  state.calls.length = 0
  state.tokens.length = 0
  state.serviceCalled = false
  state.handler = (call) => (call.target === "rpc:list_my_ambassador_links" ? { data: verifiedLinks() } : undefined)
})

describe("AmbassadorCertificatePage (/quan-ly/dai-su/chung-nhan, DOS/Give#443)", () => {
  it("sets noindex, nofollow robots metadata", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false })
  })

  it("redirects expired JWT errors to /auth/login?return_path=%2Fquan-ly%2Fdai-su%2Fchung-nhan", async () => {
    state.handler = () => ({ error: { code: "PGRST301", message: "JWT expired" } })
    await expect(AmbassadorCertificatePage()).rejects.toThrow(
      "NEXT_REDIRECT:/auth/login?return_path=%2Fquan-ly%2Fdai-su%2Fchung-nhan"
    )
    expect(redirectMock).toHaveBeenCalledWith("/auth/login?return_path=%2Fquan-ly%2Fdai-su%2Fchung-nhan")
    expect(state.serviceCalled).toBe(false)
  })

  it("fails closed on non-auth DB errors instead of rendering a locked state", async () => {
    state.handler = () => ({ error: { code: "57014", message: "timeout" } })
    await expect(AmbassadorCertificatePage()).rejects.toMatchObject({ code: "57014" })
    expect(state.serviceCalled).toBe(false)
  })

  it("stays strictly locked when totalMatchedVnd === 0 or totalMatchedCount === 0 (never shows print button)", async () => {
    state.handler = (call) =>
      call.target === "rpc:list_my_ambassador_links"
        ? {
            data: [
              {
                ...verifiedLinks()[2],
                matched_count: 0,
                matched_total_vnd: 0,
              },
            ],
          }
        : undefined

    const html = renderToStaticMarkup(await AmbassadorCertificatePage())
    const doc = new Window().document
    doc.body.innerHTML = html

    expect(doc.querySelector("[data-ambassador-certificate-locked]")).not.toBeNull()
    expect(doc.querySelector("[data-ambassador-certificate-unlocked]")).toBeNull()
    expect(doc.querySelector("[data-verification-qr-card]")).toBeNull()
    expect(doc.querySelector("[data-verification-qr]")).toBeNull()
    expect(html).toContain("Chứng nhận Đại sứ Lan tỏa chưa mở khóa")
    expect(html).not.toContain("In / Lưu PDF (A4)")
    expect(html).not.toContain("Tải ảnh chứng nhận Đại sứ")
    expect(doc.querySelector("[data-export-ambassador-cert-card]")).toBeNull()
    expect(html).toContain("Nghị định 93/2021/NĐ-CP")

    // Plain-Vietnamese copy in locked state (DOS/Give#1108)
    expect(html).toContain("mở ngay khi có lượt ủng hộ đầu tiên đã đối soát")
    expect(html).toContain("liên kết chia sẻ")
    expect(html).not.toContain("max(0,")
    expect(html).not.toContain("(?ref=)")
    expect(html).not.toContain("PII")
    expect(html).not.toContain("(Give)")
    expect(html).not.toContain("(Back)")
    expect(html).not.toContain("&gt; 0")
    expect(html).not.toContain("> 0")
  })

  it("stays strictly locked when totalMatchedCount > 0 but net totalMatchedVnd === 0", async () => {
    state.handler = (call) =>
      call.target === "rpc:list_my_ambassador_links"
        ? {
            data: [
              {
                ...verifiedLinks()[2],
                matched_count: 2,
                matched_total_vnd: 0,
              },
            ],
          }
        : undefined

    const html = renderToStaticMarkup(await AmbassadorCertificatePage())
    const doc = new Window().document
    doc.body.innerHTML = html

    expect(doc.querySelector("[data-ambassador-certificate-locked]")).not.toBeNull()
    expect(doc.querySelector("[data-ambassador-certificate-unlocked]")).toBeNull()
  })

  it("renders printable A4 certificate with route-scoped @page CSS, overflow-visible multi-page table (no .card), gated statement links, and Decree 93 disclaimer", async () => {
    const html = renderToStaticMarkup(await AmbassadorCertificatePage())
    expect(requireSessionMock).toHaveBeenCalledWith("/quan-ly/dai-su/chung-nhan")
    expect(state.tokens).toEqual(["amb-jwt"])
    expect(state.serviceCalled).toBe(false)

    const doc = new Window().document
    doc.body.innerHTML = html

    expect(doc.querySelector("[data-ambassador-certificate-unlocked]")).not.toBeNull()
    expect(html).toContain("@page")
    expect(html).toContain("size: A4 portrait")
    expect(html).toContain("In / Lưu PDF (A4)")
    expect(html).toContain("Tải ảnh chứng nhận Đại sứ")
    expect(doc.querySelector("[data-export-ambassador-cert-card]")).not.toBeNull()
    expect(html).toContain("CLB Sinh viên Xanh")
    expect(html).toContain("3.000.000")
    expect(html).toContain("Nghị định 93/2021/NĐ-CP")
    expect(html).toContain("không phải hóa đơn tài chính")

    // Multi-page table safety: NO `.card` on table section, ALWAYS `overflow-x-auto print:overflow-visible`, and accessible scroll region (DOS/Give#675)
    const tableSection = doc.querySelector("[data-ambassador-certificate-table]")!
    expect(tableSection).not.toBeNull()
    expect(tableSection.className).not.toContain("card")
    expect(tableSection.innerHTML).toContain("overflow-x-auto print:overflow-visible")
    const tableContainer = tableSection.querySelector('[data-slot="table-container"]')!
    expect(tableContainer).not.toBeNull()
    expect(tableContainer.getAttribute("role")).toBe("region")
    expect(tableContainer.getAttribute("tabindex")).toBe("0")
    expect(tableContainer.getAttribute("aria-label")).toBe("Bảng chi tiết tác động đại sứ lan tỏa theo chiến dịch")
    expect(tableSection.querySelector('[data-slot="table-scroll-hint"]')).not.toBeNull()
    const numericHeaders = Array.from(tableSection.querySelectorAll("thead th.tabular-nums.text-right"))
    expect(numericHeaders).toHaveLength(3)

    // Zero-matched campaign is omitted from verified certificate table
    expect(tableSection.textContent).toContain("Xây trường Bản Mây")
    expect(tableSection.textContent).toContain("Chiến dịch tạm dừng")
    expect(tableSection.textContent).not.toContain("Chưa có lượt đối soát")

    // Statement verification links strictly gated on public status
    expect(doc.querySelector('a[href="/chien-dich/xay-truong-ban-may/sao-ke"]')).not.toBeNull()
    expect(doc.querySelector('a[href*="/chien-dich/chien-dich-tam-dung/sao-ke"]')).toBeNull()
    expect(tableSection.textContent).toContain("Không công khai")

    // SSR zero-JS VerificationQrCard parity (DOS/Give#1251): points strictly to top public campaign /sao-ke
    const qrCard = doc.querySelector("[data-verification-qr-card]")
    expect(qrCard).not.toBeNull()
    expect(qrCard!.className).toContain("print:break-inside-avoid")
    const qrSvg = qrCard!.querySelector('[data-verification-qr="statement"] svg')
    expect(qrSvg).not.toBeNull()
    expect(qrSvg!.querySelector('rect[fill="#ffffff"]')).not.toBeNull()
    expect(qrSvg!.querySelector('path[fill="#111318"]')).not.toBeNull()
    const qrUrl = qrCard!.querySelector('[data-verification-qr-url="statement"]')?.textContent?.trim()
    expect(qrUrl).toBe("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(qrUrl).not.toContain("/quan-ly/")
    expect(qrUrl).not.toContain("?q=")
    expect(qrCard!.querySelector('[data-verification-qr="report"]')).toBeNull()
    expect(qrCard!.querySelector("[data-verification-qr-non-payment]")?.textContent).toContain(
      "không phải mã QR chuyển tiền"
    )

    // Plain-Vietnamese copy in unlocked state (DOS/Give#1108)
    expect(html).toContain("Không hiển thị thông tin cá nhân người ủng hộ")
    expect(html).toContain("liên kết chia sẻ")
    expect(html).toContain("Chiến dịch từ thiện")
    expect(html).toContain("Dự án sáng tạo")
    expect(html).toContain("Tải bảng tính (CSV)")
    expect(html).not.toContain("max(0,")
    expect(html).not.toContain("(?ref=)")
    expect(html).not.toContain("PII")
    expect(html).not.toContain("(Give)")
    expect(html).not.toContain("(Back)")
    expect(html).not.toContain("&gt; 0")
    expect(html).not.toContain("> 0")
  })

  it("falls back VerificationQrCard to public /minh-bach when no verified campaign is currently public (DOS/Give#1251)", async () => {
    state.handler = (call) =>
      call.target === "rpc:list_my_ambassador_links" ? { data: [verifiedLinks()[1]!] } : undefined

    const html = renderToStaticMarkup(await AmbassadorCertificatePage())
    const doc = new Window().document
    doc.body.innerHTML = html

    expect(doc.querySelector("[data-ambassador-certificate-unlocked]")).not.toBeNull()
    const qrCard = doc.querySelector("[data-verification-qr-card]")
    expect(qrCard).not.toBeNull()
    const qrUrl = qrCard!.querySelector('[data-verification-qr-url="statement"]')?.textContent?.trim()
    expect(qrUrl).toBe("https://give.vn/minh-bach")
    expect(qrUrl).not.toContain("/quan-ly/")
    expect(qrUrl).not.toContain("chien-dich-tam-dung")
    expect(qrCard!.querySelector("[data-verification-qr-non-payment]")?.textContent).toContain(
      "không phải mã QR chuyển tiền"
    )
  })

  it("wraps certificate header seal and campaign type badges inside min-w-0 containers (DOS/Give#1359)", async () => {
    const html = renderToStaticMarkup(await AmbassadorCertificatePage())
    const doc = new Window().document
    doc.body.innerHTML = html

    for (const label of ["Đã đối soát sổ cái Give", "Chỉ tính số liệu ròng sau hoàn tiền"]) {
      const badge = [...doc.querySelectorAll("header span.rounded.font-semibold")].find(
        (el) => el.textContent?.trim() === label
      )
      expect(badge, `expected wrapped badge "${label}"`).toBeDefined()
      expect(badge!.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
    }

    const typeBadges = [...doc.querySelectorAll("[data-ambassador-certificate-table] tbody span.rounded.font-semibold")]
    expect(typeBadges.length).toBeGreaterThan(0)
    for (const badge of typeBadges) {
      expect(badge.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    }
  })
})
