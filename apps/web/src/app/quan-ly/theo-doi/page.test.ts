// @vitest-environment happy-dom
import { Writable } from "node:stream"

import { Window } from "happy-dom"
import { createElement, type ReactNode } from "react"
import { renderToPipeableStream } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { publicCoverUrl } from "@/lib/cover-urls"
import { FOLLOWING_MAX_QUERY_LENGTH } from "@/lib/following-workbench"
import { formatVnd } from "@/lib/format"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const CAMPAIGN_LIVE = "22222222-2222-4222-8222-222222222222"
const CAMPAIGN_PRELAUNCH = "33333333-3333-4333-8333-333333333333"
const CAMPAIGN_SUSPENDED = "44444444-4444-4444-8444-444444444444"
const CAMPAIGN_CLOSING_SOON = "55555555-5555-4555-8555-555555555555"
const CAMPAIGN_CLOSED_IMPACT = "66666666-6666-4666-8666-666666666666"
const UPDATE_PUBLIC = "77777777-7777-4777-8777-777777777777"
const UPDATE_LOCKED = "88888888-8888-4888-8888-888888888888"
const FORBIDDEN_ORG_ID = "99999999-9999-4999-8999-999999999999"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  tokens: [] as (string | undefined)[],
  serviceUsed: false,
}))

const redirectMock = vi.hoisted(() =>
  vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  })
)

const requireSessionMock = vi.hoisted(() =>
  vi.fn(async () => ({
    user: { id: USER, email: "donor@example.vn", name: "Minh" },
    accessToken: "donor-jwt",
  }))
)

vi.mock("next/navigation", () => ({ redirect: redirectMock }))
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))
vi.mock("next/image", () => ({
  default: ({
    fill: _fill,
    unoptimized: _unopt,
    ...rest
  }: {
    src: string
    alt: string
    fill?: boolean
    unoptimized?: boolean
  }) => createElement("img", rest),
}))
vi.mock("@/lib/auth/session", () => ({ requireSession: requireSessionMock }))
vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.tokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.serviceUsed = true
    return fakeDb(() => undefined)
  },
}))
vi.mock("../_components/MePage", () => ({
  MePage: ({ section, children }: { section: string; children: ReactNode }) =>
    createElement("main", { "data-section": section }, children),
}))
vi.mock("./actions", () => ({
  unfollowFollowedCampaign: vi.fn(async () => ({ ok: true, message: "ok" })),
  unfollowFollowedOrganizer: vi.fn(async () => ({ ok: true, message: "ok" })),
}))

const { default: MyFollowingPage, dynamic, metadata } = await import("./page")

function renderAsync(node: ReactNode): Promise<string> {
  return new Promise((resolve, reject) => {
    let html = ""
    let failed = false
    const sink = new Writable({
      write(chunk, _encoding, callback) {
        html += chunk.toString()
        callback()
      },
    })
    const { pipe, abort } = renderToPipeableStream(node, {
      onAllReady() {
        if (!failed) pipe(sink)
      },
      onError(error) {
        failed = true
        abort()
        reject(error)
      },
    })
    sink.on("finish", () => {
      if (!failed) resolve(html)
    })
    sink.on("error", reject)
  })
}

async function render(searchParams?: Record<string, string | string[] | undefined>) {
  const props = searchParams ? { searchParams: Promise.resolve(searchParams) } : undefined
  const html = await renderAsync(await MyFollowingPage(props))
  const doc = new Window().document
  doc.body.innerHTML = html
  return { html, doc }
}

beforeEach(() => {
  vi.clearAllMocks()
  state.calls.length = 0
  state.tokens.length = 0
  state.serviceUsed = false
})

describe("MyFollowingPage (/quan-ly/theo-doi, DOS/Give#337, #408 & #478)", () => {
  it("is force-dynamic with non-indexed metadata", () => {
    expect(dynamic).toBe("force-dynamic")
    expect(metadata).toEqual({ title: "Đang theo dõi", robots: { index: false, follow: false } })
  })

  it.each(["PGRST301", "PGRST303"])(
    "redirects rejected JWT (%s) to /auth/login?return_path=%2Fquan-ly%2Ftheo-doi",
    async (code) => {
      state.handler = () => ({ error: { code, message: "JWT expired" } })
      await expect(renderAsync(await MyFollowingPage())).rejects.toThrow(
        "NEXT_REDIRECT:/auth/login?return_path=%2Fquan-ly%2Ftheo-doi"
      )
      expect(redirectMock).toHaveBeenCalledWith("/auth/login?return_path=%2Fquan-ly%2Ftheo-doi")
    }
  )

  it("keeps requireSession and login redirect safe from open redirects on filter params", async () => {
    state.handler = () => ({ data: [] })

    await render({ status: "closing_soon", type: "give", supported: "yes", sort: "progress_desc" })
    expect(requireSessionMock).toHaveBeenLastCalledWith(
      "/quan-ly/theo-doi?status=closing_soon&type=give&supported=yes&sort=progress_desc"
    )

    await render({ status: "https://evil.test/phish", type: "bad", supported: "nope", sort: "bad" })
    expect(requireSessionMock).toHaveBeenLastCalledWith("/quan-ly/theo-doi")

    state.handler = () => ({ error: { code: "PGRST301", message: "JWT expired" } })
    await expect(
      renderAsync(await MyFollowingPage({ searchParams: Promise.resolve({ status: "ended", type: "back" }) }))
    ).rejects.toThrow(
      `NEXT_REDIRECT:/auth/login?return_path=${encodeURIComponent("/quan-ly/theo-doi?status=ended&type=back")}`
    )
  })

  it("renders empty state linking to /chien-dich without querying updates or impact reports when following nothing", async () => {
    state.handler = () => ({ data: [] })

    const { html, doc } = await render()
    expect(requireSessionMock).toHaveBeenCalledWith("/quan-ly/theo-doi")
    expect(state.tokens).toEqual(["donor-jwt"])
    expect(state.serviceUsed).toBe(false)
    expect(doc.querySelector("main")?.getAttribute("data-section")).toBe("following")
    expect(doc.querySelector("h1")?.textContent).toBe("Đang theo dõi")
    expect(html).toContain("Bạn chưa theo dõi chiến dịch hay người tổ chức nào.")
    expect(doc.querySelector('a[href="/chien-dich"]')?.textContent).toBe("Khám phá chiến dịch")
    expect(doc.querySelector('a[href^="/quan-ly/theo-doi/export"]')).toBeNull()
    expect(state.calls.some((c) => c.target === "rpc:list_campaign_updates_for_viewer")).toBe(false)
    expect(state.calls.some((c) => c.target === "campaign_impact_reports")).toBe(false)
  })

  it("renders KPI summary strip, updates stream, filter bar, quick links, CSV export, and enforces all security/privacy invariants", async () => {
    const liveCover = `campaigns/${CAMPAIGN_LIVE}/cover.webp`
    const prelaunchCover = `campaigns/${CAMPAIGN_PRELAUNCH}/cover.webp`
    const suspendedCover = `campaigns/${CAMPAIGN_SUSPENDED}/cover.webp`
    const soonEndsAt = new Date(Date.now() + 3 * 86_400_000).toISOString()

    state.handler = (call) => {
      if (call.target === "rpc:list_my_followed_campaigns") {
        return {
          data: [
            {
              campaign_id: CAMPAIGN_LIVE,
              slug: "bep-am-vung-cao",
              type: "give",
              title: "Bếp ấm vùng cao",
              summary: "Bữa ăn cho trẻ em",
              status: "live",
              goal_amount: 100_000_000,
              starts_at: "2026-11-01T00:00:00Z",
              ends_at: "2099-12-31T00:00:00Z",
              prelaunch_public: false,
              cover_storage_path: liveCover,
              cover_alt: null,
              organizer_display_name: "Quỹ Bản Mây",
              organizer_handle: "quy-ban-may",
              organizer_verification_status: "verified",
              received_amount: 45_000_000,
              followed_at: "2026-11-22T00:00:00Z",
              has_supported: true,
            },
            {
              campaign_id: CAMPAIGN_CLOSING_SOON,
              slug: "ao-am-mua-dong",
              type: "give",
              title: "Áo ấm mùa đông",
              summary: null,
              status: "live",
              goal_amount: 50_000_000,
              starts_at: "2026-11-01T00:00:00Z",
              ends_at: soonEndsAt,
              prelaunch_public: false,
              cover_storage_path: null,
              cover_alt: null,
              organizer_display_name: "Quỹ Bản Mây",
              organizer_handle: "quy-ban-may",
              organizer_verification_status: "verified",
              received_amount: 40_000_000,
              followed_at: "2026-11-21T00:00:00Z",
              has_supported: false,
            },
            {
              campaign_id: CAMPAIGN_CLOSED_IMPACT,
              slug: "thu-vien-vung-cao",
              type: "back",
              title: "Thư viện vùng cao",
              summary: null,
              status: "closed",
              goal_amount: 60_000_000,
              starts_at: "2026-09-01T00:00:00Z",
              ends_at: "2026-10-01T00:00:00Z",
              prelaunch_public: false,
              cover_storage_path: null,
              cover_alt: null,
              organizer_display_name: "Quỹ Bản Mây",
              organizer_handle: "quy-ban-may",
              organizer_verification_status: "verified",
              received_amount: 65_000_000,
              followed_at: "2026-11-20T00:00:00Z",
              has_supported: true,
            },
            {
              campaign_id: CAMPAIGN_PRELAUNCH,
              slug: "den-hoc-thong-minh",
              type: "back",
              title: "Đèn học thông minh",
              summary: null,
              status: "approved",
              goal_amount: 80_000_000,
              starts_at: "2099-12-15T00:00:00Z",
              ends_at: "2100-01-15T00:00:00Z",
              prelaunch_public: true,
              cover_storage_path: prelaunchCover,
              cover_alt: null,
              organizer_display_name: "Xưởng Ánh Sáng",
              organizer_handle: "admin", // reserved handle -> must NOT link to /u/admin
              organizer_verification_status: "pending",
              received_amount: 9_999_999,
              followed_at: "2026-11-19T00:00:00Z",
              has_supported: false,
            },
            {
              campaign_id: CAMPAIGN_SUSPENDED,
              slug: "tam-dung-test",
              type: "give",
              title: "Chiến dịch tạm dừng",
              summary: null,
              status: "suspended",
              goal_amount: 50_000_000,
              starts_at: "2026-11-01T00:00:00Z",
              ends_at: soonEndsAt, // Even within 7 days, suspended must NOT show Sắp hết hạn
              prelaunch_public: false,
              cover_storage_path: suspendedCover,
              cover_alt: null,
              organizer_display_name: "Tổ chức X",
              organizer_handle: null,
              organizer_verification_status: "unverified",
              received_amount: 12_345_678,
              followed_at: "2026-11-18T00:00:00Z",
              has_supported: false,
            },
          ],
        }
      }
      if (call.target === "rpc:list_my_followed_organizers") {
        return {
          data: [
            {
              handle: "quy-ban-may",
              display_name: "Quỹ Bản Mây",
              avatar_url: "https://cdn.dos.me/avatar.png",
              kind: "organization",
              verification_status: "verified",
              followed_at: "2026-11-18T00:00:00Z",
              organizer_id: FORBIDDEN_ORG_ID,
              user_id: FORBIDDEN_ORG_ID,
            },
            {
              handle: "admin", // reserved handle must be excluded
              display_name: "Admin Fake",
              avatar_url: null,
              kind: "individual",
              verification_status: "unverified",
              followed_at: "2026-11-18T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "rpc:list_campaign_updates_for_viewer") {
        const args = (op(call, "args")?.[0] ?? {}) as { p_campaign_id?: string }
        if (args.p_campaign_id === CAMPAIGN_LIVE) {
          return {
            data: [
              {
                id: UPDATE_PUBLIC,
                campaign_id: CAMPAIGN_LIVE,
                title: "Đã bàn giao bếp ăn đợt 1",
                body: "## Tin vui\n\nChúng tôi đã **hoàn thành** lắp đặt bếp ăn với [sao kê công khai](https://give.vn).",
                visibility: "public",
                published_at: "2026-12-07T09:00:00Z",
                created_at: "2026-12-07T09:00:00Z",
                locked: false,
              },
            ],
          }
        }
        if (args.p_campaign_id === CAMPAIGN_CLOSING_SOON) {
          return {
            data: [
              {
                id: UPDATE_LOCKED,
                campaign_id: CAMPAIGN_CLOSING_SOON,
                title: "Báo cáo riêng cho người ủng hộ",
                body: null,
                visibility: "backers",
                published_at: "2026-12-08T02:00:00Z",
                created_at: "2026-12-08T02:00:00Z",
                locked: true,
              },
            ],
          }
        }
        return { data: [] }
      }
      if (call.target === "campaign_impact_reports") {
        return {
          data: [{ campaign_id: CAMPAIGN_CLOSED_IMPACT }],
        }
      }
      return undefined
    }

    const { html, doc } = await render()
    expect(state.serviceUsed).toBe(false)
    expect(state.tokens).toEqual(["donor-jwt"])
    expect(
      op(
        state.calls.find((c) => c.target === "rpc:list_my_followed_campaigns"),
        "args"
      )
    ).toEqual([{ p_limit: 100, p_offset: 0 }])

    // Non-public & pre-launch protection: updates & impact reports queried ONLY for isPublicStatus campaigns
    const updateCalls = state.calls.filter((c) => c.target === "rpc:list_campaign_updates_for_viewer")
    const queriedUpdateCampaignIds = updateCalls.map(
      (c) => ((op(c, "args")?.[0] ?? {}) as { p_campaign_id?: string }).p_campaign_id
    )
    expect(queriedUpdateCampaignIds).toEqual([CAMPAIGN_LIVE, CAMPAIGN_CLOSING_SOON, CAMPAIGN_CLOSED_IMPACT])
    expect(queriedUpdateCampaignIds).not.toContain(CAMPAIGN_PRELAUNCH)
    expect(queriedUpdateCampaignIds).not.toContain(CAMPAIGN_SUSPENDED)

    const impactCall = state.calls.find((c) => c.target === "campaign_impact_reports")
    expect(impactCall).toBeDefined()
    expect(op(impactCall, "in")).toEqual([
      "campaign_id",
      [CAMPAIGN_LIVE, CAMPAIGN_CLOSING_SOON, CAMPAIGN_CLOSED_IMPACT],
    ])

    // Security invariant: zero organizer_id or user_id anywhere in rendered HTML, URLs, or form inputs.
    expect(html).not.toContain("organizer_id")
    expect(html).not.toContain("user_id")
    expect(html).not.toContain(FORBIDDEN_ORG_ID)
    expect(html).not.toContain("/media/private/")
    expect(doc.querySelector('a[href="/u/admin"]')).toBeNull()

    // CSV export button present in PageHeader
    const exportLink = doc.querySelector('a[href="/quan-ly/theo-doi/export"]')
    expect(exportLink).not.toBeNull()
    expect(exportLink?.textContent).toContain("Tải CSV đang theo dõi")

    // KPI Summary Strip
    const summarySection = doc.querySelector('section[aria-labelledby="following-summary-heading"]')!
    expect(summarySection).not.toBeNull()
    expect(summarySection.textContent).toContain("5 chiến dịch · 1 người tổ chức")
    expect(summarySection.textContent).toContain("Đang gây quỹ")
    expect(summarySection.textContent).toContain("Sắp hết hạn (7 ngày)")
    expect(summarySection.textContent).toContain("Đã ủng hộ")
    expect(summarySection.textContent).toContain("Có báo cáo tổng kết")

    // Live Updates Stream ("Cập nhật mới nhất")
    const updatesSection = doc.querySelector('section[aria-labelledby="following-updates-heading"]')!
    expect(updatesSection.querySelector("h2")?.textContent).toContain("Cập nhật mới nhất")
    const updateItems = [...updatesSection.querySelectorAll("ol > li")]
    expect(updateItems).toHaveLength(2)
    expect(updateItems[0].textContent).toContain("Báo cáo riêng cho người ủng hộ")
    expect(updateItems[0].textContent).toContain("Chỉ dành cho người ủng hộ")
    expect(
      updateItems[0].querySelector(`a[href="/chien-dich/ao-am-mua-dong#cap-nhat-${UPDATE_LOCKED}"]`)
    ).not.toBeNull()
    expect(updateItems[1].textContent).toContain("Đã bàn giao bếp ăn đợt 1")
    expect(updateItems[1].textContent).toContain("Chúng tôi đã hoàn thành lắp đặt bếp ăn với sao kê công khai.")
    expect(
      updateItems[1].querySelector(`a[href="/chien-dich/bep-am-vung-cao#cap-nhat-${UPDATE_PUBLIC}"]`)
    ).not.toBeNull()

    // Status filter tabs (now including closing_soon)
    const filterNav = doc.querySelector('nav[aria-label="Lọc chiến dịch theo trạng thái"]')
    expect(filterNav).not.toBeNull()
    const tabLinks = [...filterNav!.querySelectorAll("a")]
    expect(tabLinks.map((a) => a.getAttribute("href"))).toEqual([
      "/quan-ly/theo-doi",
      "/quan-ly/theo-doi?status=live",
      "/quan-ly/theo-doi?status=closing_soon",
      "/quan-ly/theo-doi?status=prelaunch",
      "/quan-ly/theo-doi?status=ended",
    ])
    expect(tabLinks[0].getAttribute("aria-current")).toBe("page")

    // Followed campaigns list
    const campaignsSection = doc.querySelector('section[aria-labelledby="followed-campaigns-heading"]')!
    const campaignItems = [...campaignsSection.querySelectorAll("ul.card > li")]
    expect(campaignItems).toHaveLength(5)

    // 1) Live supported campaign (>7d away): quick links to /updates and /report
    const liveHtml = campaignItems[0].innerHTML
    const liveText = campaignItems[0].textContent ?? ""
    expect(liveHtml).toContain(`src="${publicCoverUrl(liveCover)}"`)
    expect(liveHtml).toContain(">Từ thiện<")
    expect(liveHtml).toContain(">Đang gây quỹ<")
    expect(liveHtml).toContain(">Đã ủng hộ<")
    expect(liveHtml).not.toContain("Sắp hết hạn")
    expect(liveHtml).not.toContain("Có báo cáo tổng kết")
    expect(campaignItems[0].querySelector('a[href="/chien-dich/bep-am-vung-cao"]')?.textContent).toBe("Bếp ấm vùng cao")
    expect(campaignItems[0].querySelector('a[href="/chien-dich/bep-am-vung-cao/cap-nhat"]')).not.toBeNull()
    expect(campaignItems[0].querySelector('a[href="/chien-dich/bep-am-vung-cao/bao-cao"]')).not.toBeNull()
    const orgLink = campaignItems[0].querySelector('a[href="/u/quy-ban-may"]')
    expect(orgLink?.textContent).toBe("Quỹ Bản Mây")
    expect(orgLink?.className).toContain("hit-area")
    expect(orgLink?.className).not.toContain("truncate")
    expect(orgLink?.querySelector("span")?.className).toContain("truncate")
    expect(liveHtml).toContain('aria-label="Đã xác minh"')
    expect(campaignItems[0].querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("45")
    expect(liveText).toContain(formatVnd(45_000_000))
    expect(liveText).toContain(formatVnd(100_000_000))
    expect(campaignItems[0].querySelector('input[name="campaign_id"]')?.getAttribute("value")).toBe(CAMPAIGN_LIVE)
    expect(campaignItems[0].querySelector('input[name="campaign_slug"]')?.getAttribute("value")).toBe("bep-am-vung-cao")
    expect(campaignItems[0].querySelector('button[type="submit"]')?.className).toBe("btn-secondary")

    // 2) Live campaign closing within 7 days: shows "Sắp hết hạn" badge + quick links
    expect(campaignItems[1].textContent).toContain("Sắp hết hạn")
    expect(campaignItems[1].textContent).not.toContain("Có báo cáo tổng kết")
    expect(campaignItems[1].querySelector('a[href="/chien-dich/ao-am-mua-dong/cap-nhat"]')).not.toBeNull()
    expect(campaignItems[1].querySelector('a[href="/chien-dich/ao-am-mua-dong/bao-cao"]')).not.toBeNull()

    // 3) Closed campaign with published impact report: shows badge + "Báo cáo tổng kết" link
    expect(campaignItems[2].textContent).toContain("Có báo cáo tổng kết")
    expect(campaignItems[2].textContent).not.toContain("Sắp hết hạn")
    expect(campaignItems[2].querySelector('a[href="/chien-dich/thu-vien-vung-cao/bao-cao"]')?.textContent).toContain(
      "Báo cáo tổng kết"
    )

    // 4) Pre-launch teaser: NO /updates or /report links, NO ProgressBar, NO raised totals
    const prelaunchHtml = campaignItems[3].innerHTML
    const prelaunchText = campaignItems[3].textContent ?? ""
    expect(prelaunchHtml).toContain(`src="${publicCoverUrl(prelaunchCover)}"`)
    expect(prelaunchHtml).toContain(">Dự án sáng tạo<")
    expect(prelaunchHtml).toContain(">Sắp ra mắt<")
    expect(prelaunchHtml).not.toContain(">Đã ủng hộ<")
    expect(prelaunchHtml).not.toContain("Sắp hết hạn")
    expect(prelaunchHtml).not.toContain("Có báo cáo tổng kết")
    expect(prelaunchText).toContain("Mở ngày 15/12/2099")
    expect(campaignItems[3].querySelector('[role="progressbar"]')).toBeNull()
    expect(campaignItems[3].querySelector('a[href="/chien-dich/den-hoc-thong-minh/cap-nhat"]')).toBeNull()
    expect(campaignItems[3].querySelector('a[href="/chien-dich/den-hoc-thong-minh/bao-cao"]')).toBeNull()
    expect(prelaunchText).not.toContain("đã nhận")
    expect(prelaunchText).not.toContain("đã cam kết")
    expect(prelaunchText).not.toContain(formatVnd(9_999_999))
    expect(campaignItems[3].querySelector('a[href="/u/admin"]')).toBeNull()

    // 5) Suspended non-public campaign: hides cover URL, raised totals, progress bar, quick links, urgency/impact badges
    const suspendedHtml = campaignItems[4].innerHTML
    const suspendedText = campaignItems[4].textContent ?? ""
    expect(suspendedHtml).not.toContain(`src="${publicCoverUrl(suspendedCover)}"`)
    expect(suspendedHtml).toContain(">Tạm dừng<")
    expect(suspendedHtml).not.toContain("Sắp hết hạn")
    expect(suspendedHtml).not.toContain("Có báo cáo tổng kết")
    expect(campaignItems[4].querySelector('[role="progressbar"]')).toBeNull()
    expect(campaignItems[4].querySelector('a[href="/chien-dich/tam-dung-test/cap-nhat"]')).toBeNull()
    expect(campaignItems[4].querySelector('a[href="/chien-dich/tam-dung-test/bao-cao"]')).toBeNull()
    expect(suspendedText).not.toContain(formatVnd(12_345_678))

    // Followed organizers section: handle-only link, verification badge, kind, follow date, handle-only unfollow input
    const orgSection = doc.querySelector('section[aria-labelledby="followed-organizers-heading"]')!
    const orgItems = [...orgSection.querySelectorAll("li")]
    expect(orgItems).toHaveLength(1)
    expect(orgItems[0].querySelector('a[href="/u/quy-ban-may"]')?.textContent).toBe("Quỹ Bản Mây")
    expect(orgItems[0].innerHTML).toContain("Đã xác minh")
    expect(orgItems[0].innerHTML).toContain("Tổ chức")
    expect(orgItems[0].innerHTML).toContain("Theo dõi từ 18/11/2026")
    expect(orgItems[0].querySelector('input[name="handle"]')?.getAttribute("value")).toBe("quy-ban-may")
    expect(orgItems[0].textContent).toContain("Bỏ theo dõi")
    expect(orgItems[0].querySelector('button[type="submit"]')?.className).toBe("btn-secondary")
  })

  it("filters by status, type, supported, diacritic-insensitive q, sorts campaigns, and carries filters to CSV export", async () => {
    const soonEndsAt = new Date(Date.now() + 2 * 86_400_000).toISOString()
    state.handler = (call) => {
      if (call.target === "rpc:list_my_followed_campaigns") {
        return {
          data: [
            {
              campaign_id: CAMPAIGN_LIVE,
              slug: "bep-am-vung-cao",
              type: "give",
              title: "Bếp ấm vùng cao",
              summary: null,
              status: "live",
              goal_amount: 100_000_000,
              starts_at: "2026-11-01T00:00:00Z",
              ends_at: "2099-12-31T00:00:00Z",
              prelaunch_public: false,
              cover_storage_path: null,
              cover_alt: null,
              organizer_display_name: "Quỹ Bản Mây",
              organizer_handle: "quy-ban-may",
              organizer_verification_status: "verified",
              received_amount: 45_000_000,
              followed_at: "2026-11-20T00:00:00Z",
              has_supported: true,
            },
            {
              campaign_id: CAMPAIGN_CLOSING_SOON,
              slug: "ao-am-mua-dong",
              type: "give",
              title: "Áo ấm mùa đông",
              summary: null,
              status: "live",
              goal_amount: 50_000_000,
              starts_at: "2026-11-01T00:00:00Z",
              ends_at: soonEndsAt,
              prelaunch_public: false,
              cover_storage_path: null,
              cover_alt: null,
              organizer_display_name: "Nhóm Ánh Dương",
              organizer_handle: "anh-duong",
              organizer_verification_status: "verified",
              received_amount: 40_000_000, // 80%
              followed_at: "2026-11-19T00:00:00Z",
              has_supported: false,
            },
            {
              campaign_id: CAMPAIGN_PRELAUNCH,
              slug: "den-hoc-thong-minh",
              type: "back",
              title: "Đèn học thông minh",
              summary: null,
              status: "approved",
              goal_amount: 80_000_000,
              starts_at: "2099-12-15T00:00:00Z",
              ends_at: "2100-01-15T00:00:00Z",
              prelaunch_public: true,
              cover_storage_path: null,
              cover_alt: null,
              organizer_display_name: "Xưởng Ánh Sáng",
              organizer_handle: null,
              organizer_verification_status: "pending",
              received_amount: 0,
              followed_at: "2026-11-21T00:00:00Z",
              has_supported: false,
            },
          ],
        }
      }
      if (call.target === "rpc:list_my_followed_organizers") {
        return {
          data: [
            {
              handle: "quy-ban-may",
              display_name: "Quỹ Bản Mây",
              avatar_url: null,
              kind: "organization",
              verification_status: "verified",
              followed_at: "2026-11-18T00:00:00Z",
            },
            {
              handle: "anh-duong",
              display_name: "Nhóm Ánh Dương",
              avatar_url: null,
              kind: "individual",
              verification_status: "verified",
              followed_at: "2026-11-17T00:00:00Z",
            },
          ],
        }
      }
      return { data: [] }
    }

    // 1) Filter ?status=closing_soon&type=give&sort=progress_desc carries params to export link
    const closing = await render({ status: "closing_soon", type: "give", sort: "progress_desc" })
    const closingSection = closing.doc.querySelector('section[aria-labelledby="followed-campaigns-heading"]')!
    const closingItems = [...closingSection.querySelectorAll("ul.card > li")]
    expect(closingItems).toHaveLength(1)
    expect(closingItems[0].textContent).toContain("Áo ấm mùa đông")
    expect(
      closing.doc.querySelector('a[href="/quan-ly/theo-doi/export?status=closing_soon&type=give&sort=progress_desc"]')
        ?.textContent
    ).toContain("Tải CSV đang lọc")

    // 2) Diacritic-insensitive search across BOTH campaigns & organizers (?q=ban may)
    const searchRes = await render({ q: "ban may" })
    const searchCampaigns = [
      ...searchRes.doc.querySelectorAll('section[aria-labelledby="followed-campaigns-heading"] ul.card > li'),
    ]
    expect(searchCampaigns).toHaveLength(1)
    expect(searchCampaigns[0].textContent).toContain("Bếp ấm vùng cao")

    const searchOrgs = [
      ...searchRes.doc.querySelectorAll('section[aria-labelledby="followed-organizers-heading"] ul.card > li'),
    ]
    expect(searchOrgs).toHaveLength(1)
    expect(searchOrgs[0].textContent).toContain("Quỹ Bản Mây")

    // 3) Sort by progress_desc puts 80% Áo ấm mùa đông ahead of 45% Bếp ấm vùng cao
    const sorted = await render({ sort: "progress_desc" })
    const sortedTitles = [
      ...sorted.doc.querySelectorAll('section[aria-labelledby="followed-campaigns-heading"] ul.card > li h3'),
    ].map((el) => el.textContent)
    expect(sortedTitles).toEqual(["Áo ấm mùa đông", "Bếp ấm vùng cao", "Đèn học thông minh"])

    // 4) Empty filter match shows clear-filters empty state linking back to /quan-ly/theo-doi
    const ended = await render({ status: "ended" })
    const endedSection = ended.doc.querySelector('section[aria-labelledby="followed-campaigns-heading"]')!
    expect(endedSection.querySelector("ul.card")).toBeNull()
    expect(endedSection.textContent).toContain("Không có chiến dịch nào ở mục “Đã kết thúc”.")
    const resetLinks = [...endedSection.querySelectorAll('a[href="/quan-ly/theo-doi"]')]
    expect(resetLinks.some((a) => a.textContent === "Xem tất cả chiến dịch")).toBe(true)
  })

  it("isolates failures in updates and impact report queries so /quan-ly/theo-doi still renders cleanly", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    state.handler = (call) => {
      if (call.target === "rpc:list_my_followed_campaigns") {
        return {
          data: [
            {
              campaign_id: CAMPAIGN_LIVE,
              slug: "bep-am-vung-cao",
              type: "give",
              title: "Bếp ấm vùng cao",
              summary: null,
              status: "live",
              goal_amount: 100_000_000,
              starts_at: "2026-11-01T00:00:00Z",
              ends_at: "2099-12-31T00:00:00Z",
              prelaunch_public: false,
              cover_storage_path: null,
              cover_alt: null,
              organizer_display_name: "Quỹ Bản Mây",
              organizer_handle: "quy-ban-may",
              organizer_verification_status: "verified",
              received_amount: 45_000_000,
              followed_at: "2026-11-20T00:00:00Z",
              has_supported: true,
            },
          ],
        }
      }
      if (call.target === "rpc:list_my_followed_organizers") return { data: [] }
      if (call.target === "rpc:list_campaign_updates_for_viewer") {
        return { error: { code: "57014", message: "statement timeout" } }
      }
      if (call.target === "campaign_impact_reports") {
        return { error: { code: "57014", message: "statement timeout" } }
      }
      return undefined
    }

    const { html, doc } = await render()
    warnSpy.mockRestore()

    expect(html).toContain("Tạm thời không tải được cập nhật mới nhất.")
    expect(doc.querySelector('section[aria-labelledby="followed-campaigns-heading"]')?.textContent).toContain(
      "Bếp ấm vùng cao"
    )
  })

  it("redirects to login when JWT expires during secondary updates or impact-report queries", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:list_my_followed_campaigns") {
        return {
          data: [
            {
              campaign_id: CAMPAIGN_LIVE,
              slug: "bep-am-vung-cao",
              type: "give",
              title: "Bếp ấm vùng cao",
              summary: null,
              status: "live",
              goal_amount: 100_000_000,
              starts_at: "2026-11-01T00:00:00Z",
              ends_at: "2099-12-31T00:00:00Z",
              prelaunch_public: false,
              cover_storage_path: null,
              cover_alt: null,
              organizer_display_name: "Quỹ Bản Mây",
              organizer_handle: "quy-ban-may",
              organizer_verification_status: "verified",
              received_amount: 45_000_000,
              followed_at: "2026-11-20T00:00:00Z",
              has_supported: true,
            },
          ],
        }
      }
      if (call.target === "rpc:list_my_followed_organizers") return { data: [] }
      if (call.target === "rpc:list_campaign_updates_for_viewer") {
        return { error: { code: "PGRST303", message: "JWT expired" } }
      }
      if (call.target === "campaign_impact_reports") return { data: [] }
      return undefined
    }

    await expect(
      renderAsync(await MyFollowingPage({ searchParams: Promise.resolve({ status: "live" }) }))
    ).rejects.toThrow(`NEXT_REDIRECT:/auth/login?return_path=${encodeURIComponent("/quan-ly/theo-doi?status=live")}`)
  })

  it("omits updates stream and issues zero update/impact queries when following only organizers or non-public campaigns", async () => {
    // 1) Following only an organizer
    state.handler = (call) => {
      if (call.target === "rpc:list_my_followed_campaigns") return { data: [] }
      if (call.target === "rpc:list_my_followed_organizers") {
        return {
          data: [
            {
              handle: "quy-ban-may",
              display_name: "Quỹ Bản Mây",
              avatar_url: null,
              kind: "organization",
              verification_status: "verified",
              followed_at: "2026-11-18T00:00:00Z",
            },
          ],
        }
      }
      return undefined
    }

    const orgOnly = await render()
    expect(orgOnly.doc.querySelector("#following-updates-heading")).toBeNull()
    expect(orgOnly.doc.querySelector("#followed-organizers-heading")).not.toBeNull()
    expect(state.calls.some((c) => c.target === "rpc:list_campaign_updates_for_viewer")).toBe(false)
    expect(state.calls.some((c) => c.target === "campaign_impact_reports")).toBe(false)

    // 2) Following only pre-launch / suspended campaigns
    state.calls.length = 0
    state.handler = (call) => {
      if (call.target === "rpc:list_my_followed_campaigns") {
        return {
          data: [
            {
              campaign_id: CAMPAIGN_PRELAUNCH,
              slug: "den-hoc-thong-minh",
              type: "back",
              title: "Đèn học thông minh",
              summary: null,
              status: "approved",
              goal_amount: 80_000_000,
              starts_at: "2099-12-15T00:00:00Z",
              ends_at: "2100-01-15T00:00:00Z",
              prelaunch_public: true,
              cover_storage_path: null,
              cover_alt: null,
              organizer_display_name: "Xưởng Ánh Sáng",
              organizer_handle: null,
              organizer_verification_status: "pending",
              received_amount: 0,
              followed_at: "2026-11-21T00:00:00Z",
              has_supported: false,
            },
            {
              campaign_id: CAMPAIGN_SUSPENDED,
              slug: "tam-dung-test",
              type: "give",
              title: "Chiến dịch tạm dừng",
              summary: null,
              status: "suspended",
              goal_amount: 50_000_000,
              starts_at: "2026-11-01T00:00:00Z",
              ends_at: "2026-12-01T00:00:00Z",
              prelaunch_public: false,
              cover_storage_path: null,
              cover_alt: null,
              organizer_display_name: "Tổ chức X",
              organizer_handle: null,
              organizer_verification_status: "unverified",
              received_amount: 0,
              followed_at: "2026-11-19T00:00:00Z",
              has_supported: false,
            },
          ],
        }
      }
      if (call.target === "rpc:list_my_followed_organizers") return { data: [] }
      return undefined
    }

    const nonPublicOnly = await render()
    expect(nonPublicOnly.doc.querySelector("#following-updates-heading")).toBeNull()
    expect(nonPublicOnly.doc.querySelector("#followed-campaigns-heading")).not.toBeNull()
    expect(state.calls.some((c) => c.target === "rpc:list_campaign_updates_for_viewer")).toBe(false)
    expect(state.calls.some((c) => c.target === "campaign_impact_reports")).toBe(false)
  })
})

describe("MyFollowingPage — UX Wave 5D mobile-first watchlist declutter (DOS/Give#1076)", () => {
  function setupSampleWatchlist() {
    const soonEndsAt = new Date(Date.now() + 2 * 86_400_000).toISOString()
    state.handler = (call) => {
      if (call.target === "rpc:list_my_followed_campaigns") {
        return {
          data: [
            {
              campaign_id: CAMPAIGN_LIVE,
              slug: "bep-am-vung-cao",
              type: "give",
              title: "Bếp ấm vùng cao",
              summary: null,
              status: "live",
              goal_amount: 100_000_000,
              starts_at: "2026-11-01T00:00:00Z",
              ends_at: "2099-12-31T00:00:00Z",
              prelaunch_public: false,
              cover_storage_path: null,
              cover_alt: null,
              organizer_display_name: "Quỹ Bản Mây",
              organizer_handle: "quy-ban-may",
              organizer_verification_status: "verified",
              received_amount: 45_000_000,
              followed_at: "2026-11-20T00:00:00Z",
              has_supported: true,
            },
            {
              campaign_id: CAMPAIGN_CLOSING_SOON,
              slug: "ao-am-mua-dong",
              type: "give",
              title: "Áo ấm mùa đông",
              summary: null,
              status: "live",
              goal_amount: 50_000_000,
              starts_at: "2026-11-01T00:00:00Z",
              ends_at: soonEndsAt,
              prelaunch_public: false,
              cover_storage_path: null,
              cover_alt: null,
              organizer_display_name: "Quỹ Bản Mây",
              organizer_handle: "quy-ban-may",
              organizer_verification_status: "verified",
              received_amount: 40_000_000,
              followed_at: "2026-11-19T00:00:00Z",
              has_supported: false,
            },
          ],
        }
      }
      if (call.target === "rpc:list_my_followed_organizers") {
        return {
          data: [
            {
              handle: "quy-ban-may",
              display_name: "Quỹ Bản Mây",
              avatar_url: null,
              kind: "organization",
              verification_status: "verified",
              followed_at: "2026-11-18T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "rpc:list_campaign_updates_for_viewer") {
        return {
          data: [
            {
              id: UPDATE_PUBLIC,
              campaign_id: CAMPAIGN_LIVE,
              title: "Cập nhật đợt 1",
              body: "Đã mua đủ gạo.",
              visibility: "public",
              published_at: "2026-12-07T09:00:00Z",
              created_at: "2026-12-07T09:00:00Z",
              locked: false,
            },
          ],
        }
      }
      return { data: [] }
    }
  }

  it("renders compact 1-click summary filter pills, puts campaigns before updates stream, and collapses secondary filters by default", async () => {
    setupSampleWatchlist()
    const { html, doc } = await render()

    // Compact summary strip renders 3 1-click filter pills
    const summaryNav = doc.querySelector(
      'section[data-following-summary-strip] nav[aria-label="Lọc nhanh danh sách đang theo dõi"]'
    )
    expect(summaryNav).not.toBeNull()
    const pillLinks = [...summaryNav!.querySelectorAll("a")]
    expect(pillLinks.map((a) => a.getAttribute("href"))).toEqual([
      "/quan-ly/theo-doi?status=live",
      "/quan-ly/theo-doi?status=closing_soon",
      "/quan-ly/theo-doi?supported=yes",
    ])
    expect(pillLinks.map((a) => a.textContent)).toEqual(["Đang gây quỹ(2)", "Sắp hết hạn (7 ngày)(1)", "Đã ủng hộ(1)"])

    // Campaigns list appears BEFORE updates stream so first followed campaign is near the top on mobile
    expect(html.indexOf('id="followed-campaigns-heading"')).toBeLessThan(html.indexOf('id="following-updates-heading"'))

    // Primary status TabNav is always visible; secondary filters live inside a closed <details>
    expect(doc.querySelector('nav[aria-label="Lọc chiến dịch theo trạng thái"]')).not.toBeNull()
    const details = doc.querySelector("details[data-following-filters-disclosure]")
    expect(details).not.toBeNull()
    expect(details!.hasAttribute("open")).toBe(false)
    expect(details!.querySelector("[data-active-filter-count]")).toBeNull()
  })

  it("keeps secondary <details> closed when only primary status tab is active, and toggles active summary pills cleanly", async () => {
    setupSampleWatchlist()
    const { doc } = await render({ status: "closing_soon" })

    const details = doc.querySelector("details[data-following-filters-disclosure]")!
    expect(details.hasAttribute("open")).toBe(false)
    expect(details.querySelector("[data-active-filter-count]")).toBeNull()

    // Active "Sắp hết hạn" summary pill links back to /quan-ly/theo-doi to toggle off cleanly
    const closingPill = doc.querySelector('section[data-following-summary-strip] nav a[aria-current="page"]')
    expect(closingPill?.textContent).toContain("Sắp hết hạn")
    expect(closingPill?.getAttribute("href")).toBe("/quan-ly/theo-doi")
  })

  it("auto-opens secondary <details> with active-filter count badge when secondary filters are active and preserves zero-JS GET inputs", async () => {
    setupSampleWatchlist()
    const { doc } = await render({ status: "live", type: "give", supported: "yes", sort: "progress_desc", q: "bep" })

    const details = doc.querySelector("details[data-following-filters-disclosure]")!
    expect(details.hasAttribute("open")).toBe(true)
    const badge = details.querySelector("[data-active-filter-count]")
    expect(badge?.getAttribute("data-active-filter-count")).toBe("4")
    expect(badge?.textContent).toBe("Đang lọc (4)")

    // Zero-JS GET form carries hidden inputs for status, type, supported, sort and search value
    const form = details.querySelector('form[method="GET"][action="/quan-ly/theo-doi"]')!
    expect(form).not.toBeNull()
    expect(form.querySelector('input[name="status"]')?.getAttribute("value")).toBe("live")
    expect(form.querySelector('input[name="type"]')?.getAttribute("value")).toBe("give")
    expect(form.querySelector('input[name="supported"]')?.getAttribute("value")).toBe("yes")
    expect(form.querySelector('input[name="sort"]')?.getAttribute("value")).toBe("progress_desc")
    const searchInput = form.querySelector('input#following-search-q[name="q"][type="search"]')
    expect(searchInput?.getAttribute("value")).toBe("bep")
    expect(searchInput?.getAttribute("maxlength")).toBe(String(FOLLOWING_MAX_QUERY_LENGTH))
    expect(form.querySelector('label[for="following-search-q"]')).not.toBeNull()
    expect(form.querySelector('button[type="submit"]')).not.toBeNull()
    expect(form.querySelector('a[href="/quan-ly/theo-doi"]')?.textContent).toBe("Xóa bộ lọc")
  })

  it("adapts summary strip and <details> search disclosure when following only organizers", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:list_my_followed_campaigns") return { data: [] }
      if (call.target === "rpc:list_my_followed_organizers") {
        return {
          data: [
            {
              handle: "quy-ban-may",
              display_name: "Quỹ Bản Mây",
              avatar_url: null,
              kind: "organization",
              verification_status: "verified",
              followed_at: "2026-11-18T00:00:00Z",
            },
          ],
        }
      }
      return undefined
    }

    const unfiltered = await render()
    expect(unfiltered.doc.querySelector("section[data-following-summary-strip] nav")).toBeNull()
    const closedDetails = unfiltered.doc.querySelector("details[data-following-filters-disclosure]")!
    expect(closedDetails.hasAttribute("open")).toBe(false)
    expect(closedDetails.querySelector("summary")?.textContent).toContain("Tìm kiếm người tổ chức")

    const searched = await render({ q: "ban may" })
    const openDetails = searched.doc.querySelector("details[data-following-filters-disclosure]")!
    expect(openDetails.hasAttribute("open")).toBe(true)
    expect(openDetails.querySelector("[data-active-filter-count]")?.getAttribute("data-active-filter-count")).toBe("1")
  })

  it("wraps watchlist campaign, organizer, summary strip, and active filter badges inside min-w-0 flex containers (DOS/Give#1359)", async () => {
    const soonEndsAt = new Date(Date.now() + 2 * 86_400_000).toISOString()
    state.handler = (call) => {
      if (call.target === "rpc:list_my_followed_campaigns") {
        return {
          data: [
            {
              campaign_id: CAMPAIGN_LIVE,
              slug: "bep-am-vung-cao",
              type: "give",
              title: "Bếp ấm vùng cao",
              summary: null,
              status: "live",
              goal_amount: 100_000_000,
              starts_at: "2026-11-01T00:00:00Z",
              ends_at: soonEndsAt,
              prelaunch_public: false,
              cover_storage_path: null,
              cover_alt: null,
              organizer_display_name: "Quỹ Bản Mây",
              organizer_handle: "quy-ban-may",
              organizer_verification_status: "verified",
              received_amount: 45_000_000,
              followed_at: "2026-11-20T00:00:00Z",
              has_supported: true,
            },
            {
              campaign_id: CAMPAIGN_PRELAUNCH,
              slug: "den-hoc-thong-minh",
              type: "back",
              title: "Đèn học thông minh",
              summary: null,
              status: "approved",
              goal_amount: 80_000_000,
              starts_at: "2099-12-15T00:00:00Z",
              ends_at: "2100-01-15T00:00:00Z",
              prelaunch_public: true,
              cover_storage_path: null,
              cover_alt: null,
              organizer_display_name: "Xưởng Ánh Sáng",
              organizer_handle: null,
              organizer_verification_status: "pending",
              received_amount: 0,
              followed_at: "2026-11-21T00:00:00Z",
              has_supported: false,
            },
          ],
        }
      }
      if (call.target === "rpc:list_my_followed_organizers") {
        return {
          data: [
            {
              handle: "quy-ban-may",
              display_name: "Quỹ Bản Mây",
              avatar_url: null,
              kind: "organization",
              verification_status: "verified",
              followed_at: "2026-11-18T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "campaign_impact_reports") {
        return { data: [{ campaign_id: CAMPAIGN_LIVE }] }
      }
      return { data: [] }
    }

    const { doc } = await render({ sort: "progress_desc" })
    for (const label of [
      "Có báo cáo tổng kết (1)",
      "Đang lọc (1)",
      "Đã ủng hộ",
      "Sắp hết hạn",
      "Có báo cáo tổng kết",
      "Sắp ra mắt",
      "Tổ chức",
    ]) {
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
  })

  it("masks phone, email, CCCD, and STK in both empty-state headings while keeping search input value and Vietnamese keywords intact (DOS/Give#1765)", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:list_my_followed_campaigns") {
        return {
          data: [
            {
              campaign_id: CAMPAIGN_LIVE,
              slug: "bep-am-vung-cao",
              type: "give",
              title: "Bếp ấm vùng cao",
              summary: null,
              status: "live",
              goal_amount: 100_000_000,
              starts_at: "2026-11-01T00:00:00Z",
              ends_at: "2099-12-31T00:00:00Z",
              prelaunch_public: false,
              cover_storage_path: null,
              cover_alt: null,
              organizer_display_name: "Quỹ Bản Mây",
              organizer_handle: "quy-ban-may",
              organizer_verification_status: "verified",
              received_amount: 45_000_000,
              followed_at: "2026-11-20T00:00:00Z",
              has_supported: false,
            },
          ],
        }
      }
      if (call.target === "rpc:list_my_followed_organizers") {
        return {
          data: [
            {
              handle: "quy-ban-may",
              display_name: "Quỹ Bản Mây",
              avatar_url: null,
              kind: "organization",
              verification_status: "verified",
              followed_at: "2026-11-18T00:00:00Z",
            },
          ],
        }
      }
      return { data: [] }
    }

    const piiCases = [
      {
        query: "0912345678",
        expected: "(đã ẩn vì có thể chứa thông tin cá nhân)",
        forbidden: ["0912345678", "678"],
      },
      {
        query: "donor@example.vn",
        expected: "(đã ẩn vì có thể chứa thông tin cá nhân)",
        forbidden: ["donor@example.vn", "example.vn"],
      },
      {
        query: "0912345678@example.vn",
        expected: "(đã ẩn vì có thể chứa thông tin cá nhân)",
        forbidden: ["0912345678", "example.vn"],
      },
      {
        query: "CCCD 079095001234",
        expected: "(đã ẩn vì có thể chứa thông tin cá nhân)",
        forbidden: ["079095001234", "0790", "1234"],
      },
      {
        query: "STK 19034567890123",
        expected: "(đã ẩn vì có thể chứa thông tin cá nhân)",
        forbidden: ["19034567890123", "0123"],
      },
    ]

    for (const c of piiCases) {
      const { doc } = await render({ q: c.query })
      const campaignEmpty = doc.querySelector('section[aria-labelledby="followed-campaigns-heading"] h3')
      const organizerEmpty = doc.querySelector('section[aria-labelledby="followed-organizers-heading"] h3')
      const campaignText = campaignEmpty?.textContent?.trim() ?? ""
      const organizerText = organizerEmpty?.textContent?.trim() ?? ""

      expect(campaignText, c.query).toBe(`Không tìm thấy chiến dịch khớp “${c.expected}”.`)
      expect(organizerText, c.query).toBe(`Không tìm thấy người tổ chức khớp “${c.expected}”.`)
      expect(campaignText, c.query).not.toContain("\u2014")
      expect(organizerText, c.query).not.toContain("\u2014")
      for (const secret of c.forbidden) {
        expect(campaignText, `${c.query} campaign`).not.toContain(secret)
        expect(organizerText, `${c.query} organizer`).not.toContain(secret)
      }

      const input = doc.querySelector('input#following-search-q[name="q"][type="search"]')
      expect(input?.getAttribute("value"), c.query).toBe(c.query)
    }

    const { doc: viDoc } = await render({ q: "học bổng vùng cao" })
    expect(viDoc.querySelector('section[aria-labelledby="followed-campaigns-heading"] h3')?.textContent?.trim()).toBe(
      "Không tìm thấy chiến dịch khớp “học bổng vùng cao”."
    )
    expect(viDoc.querySelector('section[aria-labelledby="followed-organizers-heading"] h3')?.textContent?.trim()).toBe(
      "Không tìm thấy người tổ chức khớp “học bổng vùng cao”."
    )
    expect(viDoc.querySelector('input#following-search-q[name="q"][type="search"]')?.getAttribute("value")).toBe(
      "học bổng vùng cao"
    )

    // Invisible-only query must not render empty “” headings.
    const { doc: invisibleDoc } = await render({ q: "\u200b\u200c\uFEFF" })
    const invisibleCampaignEmpty =
      invisibleDoc.querySelector('section[aria-labelledby="followed-campaigns-heading"] h3')?.textContent?.trim() ?? ""
    const invisibleOrganizerEmpty =
      invisibleDoc.querySelector('section[aria-labelledby="followed-organizers-heading"] h3')?.textContent?.trim() ?? ""
    expect(invisibleCampaignEmpty).not.toContain("“”")
    expect(invisibleOrganizerEmpty).not.toContain("“”")
    expect(state.serviceUsed).toBe(false)
  })
})
