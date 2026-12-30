import { Window } from "happy-dom"
import { createElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { Organizer } from "@/lib/campaigns"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  tokens: [] as (string | undefined)[],
}))

const redirectMock = vi.hoisted(() =>
  vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  })
)

const requireSessionMock = vi.hoisted(() =>
  vi.fn(async () => ({
    user: { id: USER, email: "org@example.vn", name: "Lan" },
    accessToken: "org-jwt",
  }))
)

vi.mock("next/navigation", () => ({ redirect: redirectMock }))
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))
vi.mock("@/lib/auth/session", () => ({ requireSession: requireSessionMock }))
vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.tokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
}))
vi.mock("./_components/MePage", () => ({
  MePage: ({ section, children }: { section: string; children: ReactNode }) =>
    createElement("main", { "data-section": section }, children),
}))

const { default: MyProfilePage } = await import("./page")

function organizerFixture(overrides: Partial<Organizer> = {}): Organizer {
  return {
    user_id: USER,
    kind: "organization",
    legal_name: "Quỹ Bản Mây TNHH",
    display_name: "Quỹ Bản Mây",
    phone: "0901234567",
    handle: "quy-ban-may",
    bio: "Xây trường học cho trẻ em vùng cao.",
    verification_status: "verified",
    verified_at: "2026-11-01T00:00:00Z",
    created_at: "2026-10-01T00:00:00Z",
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  state.calls.length = 0
  state.tokens.length = 0
  state.handler = () => ({ data: organizerFixture() })
})

describe("MyProfilePage (/quan-ly, DOS/Give#251)", () => {
  it("redirects expired JWT errors to /auth/login?return_path=%2Fquan-ly", async () => {
    state.handler = () => ({ error: { code: "PGRST303", message: "JWT expired" } })
    await expect(MyProfilePage()).rejects.toThrow("NEXT_REDIRECT:/auth/login?return_path=%2Fquan-ly")
    expect(redirectMock).toHaveBeenCalledWith("/auth/login?return_path=%2Fquan-ly")
  })

  it("renders an empty state pointing to /tao-chien-dich when the signed-in user has no organizer profile", async () => {
    state.handler = () => ({ data: null })
    const html = renderToStaticMarkup(await MyProfilePage())
    expect(requireSessionMock).toHaveBeenCalledWith("/quan-ly")
    expect(html).toContain('data-section="profile"')
    expect(html).toContain("Bạn chưa có hồ sơ người tổ chức.")
    expect(html).toContain('href="/tao-chien-dich"')
    expect(html).toContain('aria-label="Lối tắt quản lý"')
    expect(html).toContain('href="/quan-ly/chien-dich"')
    expect(html).toContain('href="/quan-ly/sao-ke"')
    expect(html).toContain('href="/quan-ly/dong-gop"')
    expect(html).toContain('href="/quan-ly/thong-bao"')
    expect(html).not.toContain('name="handle"')
  })

  it("renders the handle/bio editor, URL preview, direct /u/<handle> link, and verification summary", async () => {
    const html = renderToStaticMarkup(await MyProfilePage())
    expect(state.tokens).toEqual(["org-jwt"])
    expect(op(state.calls[0], "eq")).toEqual(["user_id", USER])

    const doc = new Window().document
    doc.body.innerHTML = html

    expect(doc.querySelector("h1")?.textContent).toBe("Hồ sơ người tổ chức")
    expect(html).toContain("Đã xác minh")
    expect(doc.querySelector('a[href="/u/quy-ban-may"]')).not.toBeNull()
    expect(html).toContain("give.vn/u/quy-ban-may")
    expect(doc.querySelector('input[name="handle"]')?.getAttribute("value")).toBe("quy-ban-may")
    expect(doc.querySelector('textarea[name="bio"]')?.textContent).toBe("Xây trường học cho trẻ em vùng cao.")
    expect(html).toContain("không làm mất trạng thái xác minh")
    expect(html).toContain("Quỹ Bản Mây")
    expect(doc.querySelector('a[href="/tao-chien-dich"]')?.textContent).toBe("Cập nhật thông tin xác minh")
    expect(html).not.toContain("Chỉnh sửa tại Tạo chiến dịch")

    const quickNav = doc.querySelector('nav[aria-label="Lối tắt quản lý"]')
    expect(quickNav).not.toBeNull()
    expect(quickNav?.querySelector('a[href="/quan-ly/chien-dich"]')?.textContent).toContain("Chiến dịch của tôi")
    expect(quickNav?.querySelector('a[href="/quan-ly/sao-ke"]')?.textContent).toContain("Sao kê & giải ngân")
    expect(quickNav?.querySelector('a[href="/quan-ly/dong-gop"]')?.textContent).toContain("Khoản ủng hộ")
    expect(quickNav?.querySelector('a[href="/quan-ly/thong-bao"]')?.textContent).toContain("Thông báo")
  })

  it("omits the public profile link when the organizer has not set a handle yet", async () => {
    state.handler = () => ({ data: organizerFixture({ handle: null, bio: null }) })
    const html = renderToStaticMarkup(await MyProfilePage())
    expect(html).not.toContain('href="/u/')
    expect(html).not.toContain("Xem trang công khai")
    expect(html).not.toContain("Báo cáo minh bạch (A4)")
    expect(html).not.toContain("đường dẫn hồ sơ công khai")
    expect(html).not.toContain("data-trust-badge-kit")
    expect(html).not.toContain("Huy hiệu minh bạch Give.vn (Bio &amp; Website)")
  })

  it("renders collapsed OrganizerTrustBadgeKit with 0 extra DB queries when organizer has a public handle (DOS/Give#1437)", async () => {
    const prevSiteUrl = process.env.NEXT_PUBLIC_SITE_URL
    process.env.NEXT_PUBLIC_SITE_URL = "https://give.vn"
    try {
      const html = renderToStaticMarkup(await MyProfilePage())
      const doc = new Window().document
      doc.body.innerHTML = html

      expect(state.calls.map((c) => c.target)).toEqual(["organizers", "rpc:list_my_ambassador_links"])

      const kit = doc.querySelector("[data-trust-badge-kit]")
      expect(kit).not.toBeNull()
      expect(kit?.hasAttribute("open")).toBe(false)
      expect(kit?.querySelector("summary")?.textContent).toContain("Huy hiệu minh bạch Give.vn (Bio & Website)")
      expect(kit?.querySelector('[data-trust-badge-snippet="social-bio"]')?.textContent).toContain(
        "https://give.vn/u/quy-ban-may"
      )
      expect(kit?.querySelector('[data-trust-badge-snippet="email-signature"]')?.textContent).toContain(
        "https://give.vn/u/quy-ban-may/report"
      )
      expect(kit?.querySelector('[data-trust-badge-snippet="website-html"]')?.textContent).toContain(
        'rel="noopener noreferrer"'
      )
      expect(doc.querySelector(".card .card")).toBeNull()
      expect(doc.querySelectorAll(".btn-primary")).toHaveLength(1)
    } finally {
      if (prevSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL
      else process.env.NEXT_PUBLIC_SITE_URL = prevSiteUrl
    }
  })

  it("renders 1-tap copy shortcut, A4 transparency report link, and live public card preview with 0 extra DB queries (DOS/Give#1228)", async () => {
    const prevSiteUrl = process.env.NEXT_PUBLIC_SITE_URL
    process.env.NEXT_PUBLIC_SITE_URL = "https://give.vn"
    try {
      const html = renderToStaticMarkup(await MyProfilePage())
      const doc = new Window().document
      doc.body.innerHTML = html

      // 0 extra DB queries: only organizers + list_my_ambassador_links.
      expect(state.calls.map((c) => c.target)).toEqual(["organizers", "rpc:list_my_ambassador_links"])

      // 1-tap CopyButton + A4 report link with min-h-11 touch target.
      const copyButton = Array.from(doc.querySelectorAll("button")).find((btn) =>
        btn.textContent?.includes("đường dẫn hồ sơ công khai")
      )
      expect(copyButton).toBeDefined()
      expect(copyButton?.className).toContain("min-h-11")
      expect(copyButton?.textContent).toContain("Sao chép liên kết")

      const reportLink = doc.querySelector('a[href="/u/quy-ban-may/report"]')
      expect(reportLink).not.toBeNull()
      expect(reportLink?.textContent).toContain("Báo cáo minh bạch (A4)")
      expect(reportLink?.className).toContain("min-h-11")

      // Live public profile card preview receives organizer props and is borderless bg-surface (no nested .card .card).
      const preview = doc.querySelector("[data-public-profile-preview]")
      expect(preview).not.toBeNull()
      expect(preview?.className).toContain("bg-surface")
      expect(preview?.className).not.toContain("card")
      expect(preview?.textContent).toContain("Quỹ Bản Mây")
      expect(preview?.textContent).toContain("Tổ chức")
      expect(preview?.textContent).toContain("Đã xác minh")
      expect(preview?.textContent).toContain("@quy-ban-may")
      expect(preview?.textContent).toContain("Xây trường học cho trẻ em vùng cao.")
      expect(doc.querySelector(".card .card")).toBeNull()
      expect(doc.querySelector("[data-verification-callout]")).toBeNull()

      // Zero raw Tailwind palette classes.
      expect(html).not.toMatch(
        /\b(?:bg|text|border)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)(?:-\d+)?\b/
      )
    } finally {
      if (prevSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL
      else process.env.NEXT_PUBLIC_SITE_URL = prevSiteUrl
    }
  })

  it.each([
    {
      status: "unverified" as const,
      title: "Chưa xác minh danh tính",
      toneClass: "bg-surface",
    },
    {
      status: "pending" as const,
      title: "Hồ sơ đang chờ xét duyệt",
      toneClass: "bg-warning-soft",
    },
    {
      status: "rejected" as const,
      title: "Hồ sơ xác minh cần bổ sung",
      toneClass: "bg-danger-soft",
    },
  ])(
    "renders status-aware verification callout for $status state (DOS/Give#1228)",
    async ({ status, title, toneClass }) => {
      state.handler = () => ({ data: organizerFixture({ verification_status: status }) })
      const html = renderToStaticMarkup(await MyProfilePage())
      const doc = new Window().document
      doc.body.innerHTML = html

      const callout = doc.querySelector(`[data-verification-callout="${status}"]`)
      expect(callout).not.toBeNull()
      expect(callout?.className).toContain(toneClass)
      expect(callout?.textContent).toContain(title)
      expect(callout?.closest(".card")).toBeNull()
      expect(doc.querySelector('a[href="/tao-chien-dich"]')?.textContent).toBe("Cập nhật thông tin xác minh")
    }
  )

  it("renders 'Liên kết đồng hành của tôi' from list_my_ambassador_links under user JWT for non-organizers and organizers (DOS/Give#319)", async () => {
    state.handler = (call) => {
      if (call.target === "organizers") return { data: null }
      if (call.target === "rpc:list_my_ambassador_links") {
        return {
          data: [
            {
              campaign_id: "22222222-2222-4222-8222-222222222222",
              campaign_slug: "xay-truong-ban-may",
              campaign_title: "Xây trường Bản Mây",
              campaign_status: "live",
              campaign_type: "give",
              ref_code: "ab23cd45ef",
              display_name: "CLB Sinh viên Xanh",
              show_on_leaderboard: true,
              matched_count: 3,
              matched_total_vnd: 900_000,
              created_at: "2026-11-22T00:00:00Z",
              updated_at: "2026-11-22T00:00:00Z",
            },
          ],
        }
      }
      return undefined
    }
    const html = renderToStaticMarkup(await MyProfilePage())
    expect(state.tokens).toEqual(["org-jwt"])
    expect(state.calls.some((c) => c.target === "rpc:list_my_ambassador_links")).toBe(true)
    expect(html).toContain("Liên kết đồng hành của tôi")
    expect(html).toContain("Xây trường Bản Mây")
    expect(html).toContain("?ref=ab23cd45ef")
    expect(html).toContain("900.000")
    expect(html).toContain("Sao chép liên kết")
    expect(html).toContain("Ẩn khỏi bảng xếp hạng")
  })
})
