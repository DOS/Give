import { Window } from "happy-dom"
import { createElement, type ReactNode } from "react"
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
vi.mock("@/lib/auth/origin", () => ({ siteOrigin: () => "https://give.vn" }))
vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.tokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.serviceCalled = true
    throw new Error("/quan-ly/dai-su must NEVER call dbService()")
  },
}))
vi.mock("../_components/MePage", () => ({
  MeDetail: ({ children }: { children: ReactNode }) => createElement("main", { "data-me-detail": "true" }, children),
}))

const { default: AmbassadorsHubPage, metadata } = await import("./page")

function sampleLinks(): MyAmbassadorLink[] {
  return [
    {
      campaign_id: "22222222-2222-4222-8222-222222222222",
      campaign_slug: "xay-truong-ban-may",
      campaign_title: 'Xây trường "Bản Mây" <script>x</script>',
      campaign_status: "live",
      campaign_type: "give",
      ref_code: "ab23cd45ef",
      display_name: "CLB Sinh viên Xanh",
      show_on_leaderboard: true,
      matched_count: 4,
      matched_total_vnd: 1_500_000,
      created_at: "2026-11-22T04:00:00.000Z",
      updated_at: "2026-11-24T04:00:00.000Z",
    },
    {
      campaign_id: "33333333-3333-4333-8333-333333333333",
      campaign_slug: "den-go-thu-cong",
      campaign_title: "Đèn gỗ thủ công",
      campaign_status: "succeeded",
      campaign_type: "back",
      ref_code: "xy98zw76ab",
      display_name: "Minh Lan Tỏa",
      show_on_leaderboard: false,
      matched_count: 2,
      matched_total_vnd: 600_000,
      created_at: "2026-11-18T04:00:00.000Z",
      updated_at: "2026-11-19T04:00:00.000Z",
    },
    {
      campaign_id: "44444444-4444-4444-8444-444444444444",
      campaign_slug: "chien-dich-tam-dung",
      campaign_title: "Chiến dịch tạm dừng",
      campaign_status: "suspended",
      campaign_type: "give",
      ref_code: "zz11yy22xx",
      display_name: "CLB Sinh viên Xanh",
      show_on_leaderboard: false,
      matched_count: 0,
      matched_total_vnd: 0,
      created_at: "2026-11-10T04:00:00.000Z",
      updated_at: "2026-11-10T04:00:00.000Z",
    },
  ]
}

beforeEach(() => {
  vi.clearAllMocks()
  state.calls.length = 0
  state.tokens.length = 0
  state.serviceCalled = false
  state.handler = (call) => (call.target === "rpc:list_my_ambassador_links" ? { data: sampleLinks() } : undefined)
})

describe("AmbassadorsHubPage (/quan-ly/dai-su, DOS/Give#443)", () => {
  it("sets noindex, nofollow robots metadata", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false })
  })

  it("redirects expired JWT (PGRST301/PGRST303) cleanly to /auth/login?return_path=...", async () => {
    state.handler = () => ({ error: { code: "PGRST303", message: "JWT expired" } })
    await expect(
      AmbassadorsHubPage({ searchParams: Promise.resolve({ status: "live", type: "give" }) })
    ).rejects.toThrow("NEXT_REDIRECT:/auth/login?return_path=%2Fquan-ly%2Fdai-su%3Fstatus%3Dlive%26type%3Dgive")
    expect(redirectMock).toHaveBeenCalledWith(
      "/auth/login?return_path=%2Fquan-ly%2Fdai-su%3Fstatus%3Dlive%26type%3Dgive"
    )
    expect(state.serviceCalled).toBe(false)
  })

  it("fails closed on non-auth DB errors instead of rendering fake 0 VND stats", async () => {
    state.handler = () => ({ error: { code: "57014", message: "statement timeout" } })
    await expect(AmbassadorsHubPage()).rejects.toMatchObject({ code: "57014" })
    expect(state.serviceCalled).toBe(false)
  })

  it("renders verified KPIs, Growth Kit cards with strict live poster & public statement gating, XSS-escaped iframe, and inline edit form", async () => {
    const html = renderToStaticMarkup(await AmbassadorsHubPage())
    expect(requireSessionMock).toHaveBeenCalledWith("/quan-ly/dai-su")
    expect(state.tokens).toEqual(["amb-jwt"])
    expect(state.serviceCalled).toBe(false)

    const doc = new Window().document
    doc.body.innerHTML = html

    expect(doc.querySelector("h1")?.textContent).toBe("Trung tâm Đại sứ lan tỏa")
    expect(html).toContain("2.100.000")
    expect(html).toContain("6")
    expect(html).toContain("Đủ điều kiện mở Chứng nhận A4")
    expect(doc.querySelector('a[href="/quan-ly/dai-su/chung-nhan"]')).not.toBeNull()
    const exportLink = doc.querySelector('a[href="/quan-ly/dai-su/export"]')
    expect(exportLink).not.toBeNull()
    expect(exportLink?.textContent).toContain("Xuất báo cáo lan tỏa")
    expect(html).not.toContain("Tải CSV")

    // Zero raw (?ref=) / (?ref) query-syntax jargon in UI copy (DOS/Give#1087)
    expect(html).not.toContain("(?ref=)")
    expect(html).not.toContain("(?ref)")
    expect(html).not.toContain("(gắn sẵn ?ref=)")

    // Progressive disclosure InfoTips for attribution & KPI details (DOS/Give#1087)
    expect(doc.querySelectorAll('[data-slot="infotip"]').length).toBeGreaterThanOrEqual(4)

    // Wrapped filter TagLink pills use gap-x-2 gap-y-4 for 44px touch target separation (DOS/Give#1087)
    const quickFilterGroup = doc.querySelector('[aria-label="Lọc nhanh theo trạng thái chiến dịch"]')
    expect(quickFilterGroup?.getAttribute("class")).toContain("gap-x-2")
    expect(quickFilterGroup?.getAttribute("class")).toContain("gap-y-4")

    // Live campaign gets A4/A5 poster links, statement link, and XSS-escaped embed code
    expect(doc.querySelector('a[href="/chien-dich/xay-truong-ban-may/ap-phich?ref=ab23cd45ef"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/chien-dich/xay-truong-ban-may/ap-phich?ref=ab23cd45ef&size=a5"]')).not.toBeNull()
    expect(doc.querySelector('a[href="/chien-dich/xay-truong-ban-may/sao-ke"]')).not.toBeNull()
    expect(html).not.toContain("<script>x</script>")

    // Ended public campaign keeps statement link, NEVER gets poster links
    expect(doc.querySelector('a[href="/chien-dich/den-go-thu-cong/sao-ke"]')).not.toBeNull()
    expect(doc.querySelector('a[href*="/chien-dich/den-go-thu-cong/ap-phich"]')).toBeNull()

    // Suspended campaign NEVER gets campaign, statement, poster, or embed URLs
    expect(doc.querySelector('a[href*="/chien-dich/chien-dich-tam-dung"]')).toBeNull()
    expect(html).not.toContain("https://give.vn/chien-dich/chien-dich-tam-dung")
    expect(html).not.toContain("/embed/chien-dich-tam-dung")

    // Inline profile editing inputs exist
    expect(doc.querySelectorAll('input[name="display_name"]').length).toBe(3)
    expect(doc.querySelectorAll('input[name="show_on_leaderboard"]').length).toBe(3)

    // Personal QR & 1080x1080 Story Card trigger renders only on public campaigns (live + ended, never suspended)
    expect(doc.querySelectorAll("[data-open-ambassador-card]").length).toBe(2)
    expect(doc.querySelector('[data-open-ambassador-card="ab23cd45ef"]')).not.toBeNull()
    expect(doc.querySelector('[data-open-ambassador-card="xy98zw76ab"]')).not.toBeNull()
    expect(doc.querySelector('[data-open-ambassador-card="zz11yy22xx"]')).toBeNull()

    // Summary disclosures satisfy >= 44px mobile touch targets and keyboard focus ring (DOS/Give#676)
    const summaries = [...doc.querySelectorAll("details > summary")]
    expect(summaries.length).toBeGreaterThanOrEqual(5)
    for (const summary of summaries) {
      const classes = (summary.getAttribute("class") ?? "").split(/\s+/)
      expect(classes).toEqual(
        expect.arrayContaining([
          "min-h-11",
          "focus-visible:outline-2",
          "focus-visible:outline-offset-2",
          "focus-visible:outline-primary",
        ])
      )
    }
  })

  it("filters by status & type and provides clean 'Tất cả' reset pill clearing all filters", async () => {
    const html = renderToStaticMarkup(
      await AmbassadorsHubPage({
        searchParams: Promise.resolve({ status: "ended", type: "back", sort: "newest" }),
      })
    )
    const doc = new Window().document
    doc.body.innerHTML = html

    expect(html).toContain("Đèn gỗ thủ công")
    expect(html).not.toContain("xay-truong-ban-may")
    expect(html).not.toContain("Chiến dịch tạm dừng")
    expect(doc.querySelector('a[href="/quan-ly/dai-su/export?status=ended&type=back&sort=newest"]')).not.toBeNull()

    // Clean "Tất cả" reset pills point directly to /quan-ly/dai-su (clearing all filters)
    const resetLinks = [...doc.querySelectorAll('a[href="/quan-ly/dai-su"]')]
    expect(resetLinks.length).toBeGreaterThanOrEqual(2)
    expect(resetLinks.some((a) => a.textContent?.includes("Tất cả"))).toBe(true)

    const activeFilterGroup = doc.querySelector('[aria-label="Bộ lọc đang áp dụng"]')
    expect(activeFilterGroup?.getAttribute("class")).toContain("gap-x-2")
    expect(activeFilterGroup?.getAttribute("class")).toContain("gap-y-4")
  })

  it("renders a calm empty state pointing to /chien-dich when caller has no ambassador links", async () => {
    state.handler = (call) => (call.target === "rpc:list_my_ambassador_links" ? { data: [] } : undefined)
    const html = renderToStaticMarkup(await AmbassadorsHubPage())
    const doc = new Window().document
    doc.body.innerHTML = html

    expect(html).toContain("Bạn chưa có liên kết đồng hành nào.")
    expect(html).toContain("Chưa mở khóa Chứng nhận A4")
    expect(doc.querySelector('a[href="/chien-dich"]')).not.toBeNull()
  })

  it("wraps certificate eligibility and leaderboard visibility badges inside min-w-0 rows while keeping count badge crisp (DOS/Give#1359)", async () => {
    const html = renderToStaticMarkup(await AmbassadorsHubPage())
    const doc = new Window().document
    doc.body.innerHTML = html

    for (const label of ["Đủ điều kiện mở Chứng nhận A4", "Hiện trên bảng lan tỏa", "Ẩn khỏi bảng lan tỏa"]) {
      const badge = [...doc.querySelectorAll("span.rounded.font-semibold")].find(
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

    const kitHeading = doc.querySelector("#ambassador-kit-heading")
    expect(kitHeading?.className.split(/\s+/)).toContain("min-w-0")
    const countBadge = kitHeading?.querySelector("span.rounded.font-semibold")
    expect(countBadge?.textContent?.trim()).toBe("3")
    expect(countBadge?.className.split(/\s+/)).toContain("whitespace-nowrap")
  })
})
