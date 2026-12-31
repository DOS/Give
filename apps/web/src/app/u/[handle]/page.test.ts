import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  tokens: [] as (string | undefined)[],
}))

const notFoundMock = vi.hoisted(() =>
  vi.fn((): never => {
    throw new Error("NEXT_NOT_FOUND")
  })
)

const permanentRedirectMock = vi.hoisted(() =>
  vi.fn((url: string): never => {
    throw new Error(`NEXT_PERMANENT_REDIRECT:${url}`)
  })
)

vi.mock("next/navigation", () => ({ notFound: notFoundMock, permanentRedirect: permanentRedirectMock }))
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))
vi.mock("next/image", () => ({
  default: ({
    priority: _priority,
    fill: _fill,
    unoptimized: _unoptimized,
    ...rest
  }: {
    src: string
    alt: string
    priority?: boolean
    fill?: boolean
    unoptimized?: boolean
  }) => createElement("img", rest),
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.tokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
}))

const { default: OrganizerProfilePage, generateMetadata } = await import("./page")

const LIVE_ID = "22222222-2222-4222-8222-222222222222"
const PAST_ID = "33333333-3333-4333-8333-333333333333"

function defaultHandler(call: Call) {
  if (call.target === "rpc:public_organizer_profile") {
    return {
      data: [
        {
          handle: "quy-ban-may",
          display_name: "Quỹ Bản Mây",
          avatar_url: "https://cdn.dos.me/avatars/ban-may.webp",
          kind: "organization",
          verification_status: "verified",
          bio: "Xây trường cho trẻ em vùng cao.\n<script>alert(1)</script>",
          created_at: "2026-10-01T00:00:00Z",
          // Private fields must never reach rendered HTML even if returned.
          legal_name: "Công ty TNHH Pháp Lý Bí Mật",
          phone: "0909999888",
          email: "private@example.vn",
          user_id: "11111111-1111-4111-8111-111111111111",
        },
      ],
    }
  }
  if (call.target === "rpc:list_organizer_public_campaigns") {
    return {
      data: [
        {
          id: LIVE_ID,
          slug: "xay-truong-ban-may",
          type: "give",
          title: "Xây trường Bản Mây",
          summary: "Tóm tắt",
          goal_amount: 100_000_000,
          ends_at: "2999-12-31T00:00:00Z",
          status: "live",
          display_options: { progress_bar: true, backers_count: true, time_remaining: true },
          cover_storage_path: null,
          cover_alt: null,
          created_at: "2026-11-10T00:00:00Z",
        },
        {
          id: PAST_ID,
          slug: "tu-sach-vung-cao",
          type: "back",
          title: "Tủ sách vùng cao",
          summary: null,
          goal_amount: 50_000_000,
          ends_at: "2026-01-01T00:00:00Z",
          status: "succeeded",
          display_options: { progress_bar: true, backers_count: true, time_remaining: true },
          cover_storage_path: null,
          cover_alt: null,
          created_at: "2026-10-05T00:00:00Z",
        },
      ],
    }
  }
  if (call.target === "public_campaigns") {
    return {
      data: [
        {
          id: LIVE_ID,
          type: "give",
          asset: "VND",
          goal_amount: 100_000_000,
          pledged_amount: 0,
          paid_amount: 70_000_000,
          disbursable_amount: 70_000_000,
          disbursed_amount: 0,
          refunded_amount: 0,
          unexplained_out_amount: 0,
          unexplained_out_count: 0,
          supporters_count: 18,
          other_in_amount: 0,
          refund_owed_amount: 0,
          backers_count: 0,
          payments_stopped_at: null,
          payments_stopped_note: null,
          own_transfer_amount: 0,
        },
        {
          id: PAST_ID,
          type: "back",
          asset: "VND",
          goal_amount: 50_000_000,
          pledged_amount: 55_000_000,
          paid_amount: 55_000_000,
          disbursable_amount: 55_000_000,
          disbursed_amount: 0,
          refunded_amount: 0,
          unexplained_out_amount: 0,
          unexplained_out_count: 0,
          supporters_count: 0,
          other_in_amount: 0,
          refund_owed_amount: 0,
          backers_count: 25,
          payments_stopped_at: null,
          payments_stopped_note: null,
          own_transfer_amount: 0,
        },
      ],
    }
  }
  return undefined
}

beforeEach(() => {
  vi.clearAllMocks()
  state.calls.length = 0
  state.tokens.length = 0
  state.handler = defaultHandler
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("OrganizerProfilePage (/u/[handle], DOS/Give#251)", () => {
  it("renders profile header, safe avatar, escaped bio, live + past campaign sections with ledger totals, and zero PII", async () => {
    const html = renderToStaticMarkup(
      await OrganizerProfilePage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    ).replace(/\u00a0/g, " ")

    // Uses anonymous client only.
    expect(state.tokens.every((t) => t === undefined)).toBe(true)

    const doc = new Window().document
    doc.body.innerHTML = html

    expect(doc.querySelector("h1")?.textContent).toBe("Quỹ Bản Mây")
    expect(html).toContain("Đã xác minh")
    expect(html).toContain("Tổ chức")
    expect(html).toContain("@quy-ban-may")
    expect(html).toContain("Tham gia từ 01/10/2026")
    expect(doc.querySelector("header img")?.getAttribute("src")).toBe("https://cdn.dos.me/avatars/ban-may.webp")

    // XSS safety: script tag in bio is escaped, never rendered as an executable element.
    expect(doc.querySelector('script:not([type="application/ld+json"])')).toBeNull()
    expect(doc.querySelector("header script")).toBeNull()
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;")

    // Zero PII leaks.
    expect(html).not.toContain("Công ty TNHH Pháp Lý Bí Mật")
    expect(html).not.toContain("0909999888")
    expect(html).not.toContain("private@example.vn")
    expect(html).not.toContain("11111111-1111-4111-8111-111111111111")

    // Grouped campaigns with ledger totals.
    expect(doc.querySelector("#live-campaigns")?.textContent).toContain("Đang gây quỹ")
    expect(doc.querySelector("#past-campaigns")?.textContent).toContain("Đã kết thúc")
    expect(html).toContain('href="/chien-dich/xay-truong-ban-may"')
    expect(html).toContain("70.000.000 ₫")
    expect(html).toContain("18 người ủng hộ")
    expect(html).toContain('href="/chien-dich/tu-sach-vung-cao"')
    expect(html).toContain("55.000.000 ₫")
    expect(html).toContain("25 người đồng hành")
    expect(
      op(
        state.calls.find((c) => c.target === "public_campaigns"),
        "in"
      )
    ).toEqual(["id", [LIVE_ID, PAST_ID]])
  })

  it("lists a campaign past its deadline under 'Đã kết thúc' while its status is still live (DOS/Give#840)", async () => {
    state.handler = (call) => {
      const base = defaultHandler(call)
      if (call.target !== "rpc:list_organizer_public_campaigns") return base
      const rows = (base as { data: { id: string; ends_at: string }[] }).data
      return { data: rows.map((row) => (row.id === LIVE_ID ? { ...row, ends_at: "2026-01-01T00:00:00Z" } : row)) }
    }

    const html = renderToStaticMarkup(
      await OrganizerProfilePage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    ).replace(/\u00a0/g, " ")
    const doc = new Window().document
    doc.body.innerHTML = html

    expect(doc.querySelector("#live-campaigns")).toBeNull()
    expect(doc.querySelector("#past-campaigns")?.textContent).toContain("(2)")
    const past = doc.querySelector('section[aria-labelledby="past-campaigns"]')!
    expect([...past.querySelectorAll("article h3 a")].map((a) => a.getAttribute("href"))).toEqual([
      "/chien-dich/xay-truong-ban-may",
      "/chien-dich/tu-sach-vung-cao",
    ])
    expect(past.textContent).toContain("Đã hết hạn")
    // Its ledger totals stay, and the scorecard no longer counts it as running.
    expect(past.textContent).toContain("70.000.000 ₫")
    expect(html).not.toContain("đang gây quỹ")
  })

  it("falls back to initials tile when avatar_url is missing or unsafe", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:public_organizer_profile") {
        return {
          data: [
            {
              handle: "anh-binh",
              display_name: "Anh Bình",
              avatar_url: "javascript:alert(1)",
              kind: "individual",
              verification_status: "unverified",
              bio: null,
              created_at: "2026-11-01T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "rpc:list_organizer_public_campaigns") return { data: [] }
      return undefined
    }

    const html = renderToStaticMarkup(await OrganizerProfilePage({ params: Promise.resolve({ handle: "anh-binh" }) }))
    const doc = new Window().document
    doc.body.innerHTML = html

    expect(doc.querySelector("header img")).toBeNull()
    expect(doc.querySelector("header span.size-16")?.textContent).toBe("A")
    expect(html).toContain("Cá nhân")
    expect(html).toContain("Chưa có chiến dịch công khai nào.")
    expect(doc.querySelector('a[href="/chien-dich"]')).not.toBeNull()
  })

  it.each(["ab", "bad--slug", "admin", "campaigns", "khong-ton-tai", " quy-ban-may "])(
    "calls notFound() for invalid, reserved, whitespace, or unknown handle: %s",
    async (handle) => {
      state.handler = () => ({ data: [] })
      await expect(OrganizerProfilePage({ params: Promise.resolve({ handle }) })).rejects.toThrow("NEXT_NOT_FOUND")
      expect(notFoundMock).toHaveBeenCalledTimes(1)
    }
  )

  it("permanently redirects non-canonical uppercase handles to their canonical lowercase URL", async () => {
    await expect(OrganizerProfilePage({ params: Promise.resolve({ handle: "Quy-Ban-May" }) })).rejects.toThrow(
      "NEXT_PERMANENT_REDIRECT:/u/quy-ban-may"
    )
    expect(permanentRedirectMock).toHaveBeenCalledWith("/u/quy-ban-may")
  })

  it("builds canonical 1200x630 Open Graph and Twitter metadata and emits noindex without OG/Twitter when not found (Give v110D, DOS/Give#1494)", async () => {
    const foundMeta = await generateMetadata({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(foundMeta.title).toBe("Quỹ Bản Mây")
    expect(foundMeta.description).toBe("Xây trường cho trẻ em vùng cao. <script>alert(1)</script>")
    expect(foundMeta.alternates?.canonical).toBe("/u/quy-ban-may")
    expect(foundMeta.openGraph).toStrictEqual({
      type: "profile",
      siteName: "Give",
      locale: "vi_VN",
      title: "Quỹ Bản Mây",
      description: "Xây trường cho trẻ em vùng cao. <script>alert(1)</script>",
      url: "/u/quy-ban-may",
      images: [
        {
          url: "/u/quy-ban-may/opengraph-image",
          width: 1200,
          height: 630,
          alt: "Quỹ Bản Mây",
        },
      ],
    })
    expect(foundMeta.twitter).toStrictEqual({
      card: "summary_large_image",
      title: "Quỹ Bản Mây",
      description: "Xây trường cho trẻ em vùng cao. <script>alert(1)</script>",
      images: ["/u/quy-ban-may/opengraph-image"],
    })

    state.handler = () => ({ data: [] })
    const missingMeta = await generateMetadata({ params: Promise.resolve({ handle: "khong-ton-tai" }) })
    expect(missingMeta).toStrictEqual({
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    })
  })

  it("shows impact report summary badge in profile header and on campaign cards with published reports (DOS/Give#314)", async () => {
    state.handler = (call) => {
      if (call.target === "campaign_impact_reports") {
        return { data: [{ campaign_id: PAST_ID }] }
      }
      return defaultHandler(call)
    }

    const html = renderToStaticMarkup(
      await OrganizerProfilePage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    )
    expect(html).toContain("1 báo cáo tổng kết")
    expect(html).toContain("Có báo cáo tổng kết")
  })

  it("renders FollowButton with handle-based follower count, guest login return_path, pre-launch section, and zero organizer_id leak (DOS/Give#315)", async () => {
    const PRELAUNCH_ID = "44444444-4444-4444-8444-444444444444"
    state.handler = (call) => {
      if (call.target === "rpc:organizer_follower_count_by_handle") return { data: 27 }
      if (call.target === "rpc:list_organizer_public_campaigns") {
        const base = defaultHandler(call) as { data: unknown[] }
        return {
          data: [
            ...base.data,
            {
              id: PRELAUNCH_ID,
              slug: "sap-ra-mat-ban-may",
              type: "give",
              title: "Thư viện Bản Mây (Sắp ra mắt)",
              summary: null,
              goal_amount: 30_000_000,
              ends_at: "2999-12-31T00:00:00Z",
              status: "approved",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: null,
              cover_alt: null,
              created_at: "2026-11-12T00:00:00Z",
            },
          ],
        }
      }
      return defaultHandler(call)
    }

    const html = renderToStaticMarkup(
      await OrganizerProfilePage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    )
    const doc = new Window().document
    doc.body.innerHTML = html

    expect(doc.querySelector('a[href="/auth/login?return_path=%2Fu%2Fquy-ban-may"]')?.textContent).toContain("Theo dõi")
    const cards = Array.from(doc.querySelectorAll("article"))
    expect(cards.length).toBeGreaterThan(0)
    for (const card of cards) {
      expect(card.parentElement?.className.split(/\s+/)).toContain("grid")
      expect(card.className.split(/\s+/)).toContain("grid-rows-subgrid")
    }
    expect(html).toContain("27 người theo dõi")
    expect(html).toContain("Sắp ra mắt")
    expect(html).toContain("Thư viện Bản Mây (Sắp ra mắt)")
    // Never leaks organizer user_id into HTML or queries organizer_follows / organizer_follower_count(uuid).
    expect(html).not.toContain("11111111-1111-4111-8111-111111111111")
    expect(state.calls.some((c) => c.target === "organizer_follows")).toBe(false)
    expect(state.calls.some((c) => c.target === "rpc:organizer_follower_count")).toBe(false)
    expect(state.calls.some((c) => c.target === "rpc:organizer_follower_count_by_handle")).toBe(true)
    // Excludes pre-launch campaign IDs from both ledger totals and impact report lookups (#314 + #315).
    expect(
      op(
        state.calls.find((c) => c.target === "campaign_impact_reports"),
        "in"
      )
    ).toEqual(["campaign_id", [LIVE_ID, PAST_ID]])
  })

  it("emits safe ProfilePage and BreadcrumbList JSON-LD when siteOrigin() is configured and omits both when unset", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn/ignored")
    const htmlWithOrigin = renderToStaticMarkup(
      await OrganizerProfilePage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    )
    expect(htmlWithOrigin).not.toContain("<script>alert(1)</script>")

    const doc = new Window().document
    doc.body.innerHTML = htmlWithOrigin
    const scripts = doc.querySelectorAll('script[type="application/ld+json"]')
    expect(scripts).toHaveLength(2)
    expect(JSON.parse(scripts[0].textContent ?? "")).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "ProfilePage",
      url: "https://give.vn/u/quy-ban-may",
      dateCreated: "2026-10-01T00:00:00Z",
      mainEntity: {
        "@type": "Organization",
        name: "Quỹ Bản Mây",
        alternateName: "@quy-ban-may",
        url: "https://give.vn/u/quy-ban-may",
        description: "Xây trường cho trẻ em vùng cao. <script>alert(1)</script>",
        image: "https://cdn.dos.me/avatars/ban-may.webp",
      },
    })
    expect(JSON.parse(scripts[1].textContent ?? "")).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
        { "@type": "ListItem", position: 2, name: "Người tổ chức minh bạch", item: "https://give.vn/to-chuc" },
        { "@type": "ListItem", position: 3, name: "Quỹ Bản Mây", item: "https://give.vn/u/quy-ban-may" },
      ],
    })
    // Zero PII in JSON-LD.
    expect(scripts[0].textContent).not.toContain("Công ty TNHH Pháp Lý Bí Mật")
    expect(scripts[0].textContent).not.toContain("0909999888")
    expect(scripts[0].textContent).not.toContain("private@example.vn")

    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "")
    const htmlWithoutOrigin = renderToStaticMarkup(
      await OrganizerProfilePage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    )
    const noOriginDoc = new Window().document
    noOriginDoc.body.innerHTML = htmlWithoutOrigin
    expect(noOriginDoc.querySelector('script[type="application/ld+json"]')).toBeNull()
  })

  it("masks PII and escapes markup in the BreadcrumbList display name (DOS/Give#1539)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    state.handler = (call) => {
      const result = defaultHandler(call)
      if (call.target !== "rpc:public_organizer_profile" || !result) return result
      const rows = result.data as Record<string, unknown>[]
      return { ...result, data: rows.map((row) => ({ ...row, display_name: "Quỹ A 0912345678 </script><b>" })) }
    }
    const html = renderToStaticMarkup(
      await OrganizerProfilePage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    )
    const raw = html.match(/<script type="application\/ld\+json">([^<]*"BreadcrumbList"[^<]*)<\/script>/)?.[1]
    expect(raw).toBeDefined()
    expect(raw).not.toContain("0912345678")
    expect(raw).toContain("\\u003c/script>")
    expect(JSON.parse(raw!).itemListElement[2].name).toBe("Quỹ A ••••678 </script><b>")

    const profileRaw = html.match(/<script type="application\/ld\+json">([^<]*"ProfilePage"[^<]*)<\/script>/)?.[1]
    expect(profileRaw).toBeDefined()
    expect(profileRaw).not.toContain("0912345678")
    expect(JSON.parse(profileRaw!).mainEntity.name).toBe("Quỹ A ••••678 </script><b>")

    // Canonicalizes www origin for ProfilePage + BreadcrumbList alike (Give v115A, DOS/Give#1546)
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.give.vn")
    const wwwHtml = renderToStaticMarkup(
      await OrganizerProfilePage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    )
    const wwwProfile = wwwHtml.match(/<script type="application\/ld\+json">([^<]*"ProfilePage"[^<]*)<\/script>/)?.[1]
    expect(JSON.parse(wwwProfile!).url).toBe("https://give.vn/u/quy-ban-may")

    // Omits both JSON-LD blocks on invalid origin
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "javascript:alert(1)")
    const invalidHtml = renderToStaticMarkup(
      await OrganizerProfilePage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    )
    expect(invalidHtml).not.toContain('type="application/ld+json"')
  })

  it("renders the Organizer Transparency Scorecard with verified public aggregates and graceful zero-disbursement fallback (DOS/Give#359)", async () => {
    const html = renderToStaticMarkup(
      await OrganizerProfilePage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    ).replace(/\u00a0/g, " ")
    const doc = new Window().document
    doc.body.innerHTML = html

    expect(doc.querySelector("section[data-organizer-scorecard]")).not.toBeNull()
    expect(doc.querySelector("#organizer-scorecard-heading")?.textContent).toBe("Hồ sơ minh bạch")
    expect(doc.querySelector('[data-scorecard-metric="verified-raised"]')?.textContent).toBe("125.000.000 ₫")
    expect(doc.querySelector('[data-scorecard-metric="completed-campaigns"]')?.textContent).toBe("1")
    // Both campaigns in defaultHandler have disbursed_amount = 0 -> clean dash, never 0% or NaN.
    expect(doc.querySelector('[data-scorecard-metric="disbursements-explained"]')?.textContent).toBe("—")
    expect(html).toContain("Chưa có khoản chi")
    expect(doc.querySelector('[data-scorecard-metric="impact-reports"]')?.textContent).toBe("0")
    expect(html).not.toContain("NaN")
  })

  it("computes disbursement explained % and impact reports on /u/[handle] while excluding pre-launch and non-public rows (DOS/Give#359)", async () => {
    const DRAFT_ID = "55555555-5555-4555-8555-555555555555"
    state.handler = (call) => {
      if (call.target === "rpc:list_organizer_public_campaigns") {
        const base = defaultHandler(call) as { data: unknown[] }
        return {
          data: [
            ...base.data,
            // Defensive test: even if a draft row appeared in the response, scorecard and past section must exclude it.
            {
              id: DRAFT_ID,
              slug: "chien-dich-nhap-bi-mat",
              type: "give",
              title: "Chiến dịch nháp bí mật",
              summary: null,
              goal_amount: 500_000_000,
              ends_at: null,
              status: "draft",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: null,
              cover_alt: null,
              created_at: "2026-11-15T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "public_campaigns") {
        return {
          data: [
            {
              id: LIVE_ID,
              type: "give",
              asset: "VND",
              goal_amount: 100_000_000,
              pledged_amount: 0,
              paid_amount: 75_000_000,
              disbursable_amount: 75_000_000,
              disbursed_amount: 40_000_000,
              refunded_amount: 0,
              unexplained_out_amount: 10_000_000,
              unexplained_out_count: 1,
              supporters_count: 18,
              other_in_amount: 5_000_000,
              refund_owed_amount: 0,
              backers_count: 0,
              payments_stopped_at: null,
              payments_stopped_note: null,
              own_transfer_amount: 0,
            },
            {
              id: PAST_ID,
              type: "back",
              asset: "VND",
              goal_amount: 50_000_000,
              pledged_amount: 55_000_000,
              paid_amount: 55_000_000,
              disbursable_amount: 55_000_000,
              disbursed_amount: 40_000_000,
              refunded_amount: 0,
              unexplained_out_amount: 0,
              unexplained_out_count: 0,
              supporters_count: 0,
              other_in_amount: 0,
              refund_owed_amount: 0,
              backers_count: 25,
              payments_stopped_at: null,
              payments_stopped_note: null,
              own_transfer_amount: 0,
            },
          ],
        }
      }
      if (call.target === "campaign_impact_reports") {
        return { data: [{ campaign_id: PAST_ID }, { campaign_id: DRAFT_ID }] }
      }
      return defaultHandler(call)
    }

    const html = renderToStaticMarkup(
      await OrganizerProfilePage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    ).replace(/\u00a0/g, " ")
    const doc = new Window().document
    doc.body.innerHTML = html

    // Draft campaign is never rendered and never queried for totals or impact reports.
    expect(html).not.toContain("Chiến dịch nháp bí mật")
    expect(
      op(
        state.calls.find((c) => c.target === "public_campaigns"),
        "in"
      )
    ).toEqual(["id", [LIVE_ID, PAST_ID]])

    // (75M - 5M other_in) + 55M = 125M; explained = (30M + 40M) / 80M = 87.5% -> floored to 87%.
    expect(doc.querySelector('[data-scorecard-metric="verified-raised"]')?.textContent).toBe("125.000.000 ₫")
    expect(doc.querySelector('[data-scorecard-metric="completed-campaigns"]')?.textContent).toBe("1")
    expect(doc.querySelector('[data-scorecard-metric="disbursements-explained"]')?.textContent).toBe("87%")
    expect(html).toContain("Còn 1 khoản chưa giải trình")
    // Draft report ID excluded -> only 1 public impact report counted.
    expect(doc.querySelector('[data-scorecard-metric="impact-reports"]')?.textContent).toBe("1")
  })

  it("excludes uncollected back-campaign pledges from verified-raised and renders graceful zero state for prelaunch-only organizers (DOS/Give#359)", async () => {
    const LIVE_BACK_ID = "66666666-6666-4666-8666-666666666666"
    state.handler = (call) => {
      if (call.target === "rpc:list_organizer_public_campaigns") {
        return {
          data: [
            {
              id: LIVE_BACK_ID,
              slug: "du-an-sach-vung-cao",
              type: "back",
              title: "Dự án sách vùng cao",
              summary: null,
              goal_amount: 80_000_000,
              ends_at: "2999-12-31T00:00:00Z",
              status: "live",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: null,
              cover_alt: null,
              created_at: "2026-11-20T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "public_campaigns") {
        return {
          data: [
            {
              id: LIVE_BACK_ID,
              type: "back",
              asset: "VND",
              goal_amount: 80_000_000,
              pledged_amount: 50_000_000,
              paid_amount: 0,
              disbursable_amount: 0,
              disbursed_amount: 0,
              refunded_amount: 0,
              unexplained_out_amount: 0,
              unexplained_out_count: 0,
              supporters_count: 0,
              other_in_amount: 0,
              refund_owed_amount: 0,
              backers_count: 20,
              payments_stopped_at: null,
              payments_stopped_note: null,
              own_transfer_amount: 0,
            },
          ],
        }
      }
      return defaultHandler(call)
    }

    const backHtml = renderToStaticMarkup(
      await OrganizerProfilePage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    ).replace(/\u00a0/g, " ")
    const backDoc = new Window().document
    backDoc.body.innerHTML = backHtml

    // Card shows pledged amount (50M), while scorecard verified-raised stays 0 ₫ until bank inflows arrive.
    expect(backHtml).toContain("50.000.000 ₫")
    expect(backDoc.querySelector('[data-scorecard-metric="verified-raised"]')?.textContent).toBe("0 ₫")
    expect(backDoc.querySelector('[data-scorecard-metric="disbursements-explained"]')?.textContent).toBe("—")

    // Pre-launch only organizer: "Sắp ra mắt" renders while scorecard shows zero-fundraising state.
    const PRELAUNCH_ONLY_ID = "77777777-7777-4777-8777-777777777777"
    state.handler = (call) => {
      if (call.target === "rpc:list_organizer_public_campaigns") {
        return {
          data: [
            {
              id: PRELAUNCH_ONLY_ID,
              slug: "sap-mo-ban-may",
              type: "give",
              title: "Sắp mở Bản Mây",
              summary: null,
              goal_amount: 30_000_000,
              starts_at: "2999-01-01T00:00:00Z",
              ends_at: "2999-12-31T00:00:00Z",
              status: "approved",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: null,
              cover_alt: null,
              created_at: "2026-11-21T00:00:00Z",
            },
          ],
        }
      }
      return defaultHandler(call)
    }

    const prelaunchHtml = renderToStaticMarkup(
      await OrganizerProfilePage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    ).replace(/\u00a0/g, " ")
    const prelaunchDoc = new Window().document
    prelaunchDoc.body.innerHTML = prelaunchHtml

    expect(prelaunchDoc.querySelector("#prelaunch-campaigns")?.textContent).toContain("Sắp ra mắt")
    expect(prelaunchHtml).toContain("Chưa có chiến dịch nào mở gây quỹ")
    expect(prelaunchDoc.querySelector('[data-scorecard-metric="verified-raised"]')?.textContent).toBe("0 ₫")
    expect(prelaunchDoc.querySelector('[data-scorecard-metric="disbursements-explained"]')?.textContent).toBe("—")
  })

  it("consolidates dossier actions, ShareButtons, and OrganizerEmbedDisclosure into one compact utility strip directly between the scorecard and live campaigns (DOS/Give#418, #799, #821, #1065)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const html = renderToStaticMarkup(
      await OrganizerProfilePage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    )
    const doc = new Window().document
    doc.body.innerHTML = html

    const scorecard = doc.querySelector("section[data-organizer-scorecard]")!
    const utilityStrip = doc.querySelector("div[data-organizer-utility-strip]")!
    const campaignsWrap = doc.querySelector("div[data-organizer-campaigns]")!
    expect(utilityStrip).not.toBeNull()
    expect(campaignsWrap).not.toBeNull()

    // Compact utility strip sits directly below the scorecard and directly above active campaigns (campaign-first layout).
    expect(scorecard.contains(utilityStrip)).toBe(false)
    expect(scorecard.nextElementSibling).toBe(utilityStrip)
    expect(utilityStrip.nextElementSibling).toBe(campaignsWrap)
    expect(doc.querySelector(".card .card")).toBeNull()

    // Dossier toolbar actions live in the compact strip with 44px mobile touch targets via max-sm:min-h-11 (DOS/Give#821).
    const dossierBar = utilityStrip.querySelector("div[data-organizer-dossier-actions]")!
    expect(dossierBar).not.toBeNull()
    const dossierReportBtn = dossierBar.querySelector('a[href="/u/quy-ban-may/report"]')
    expect(dossierReportBtn).not.toBeNull()
    expect(dossierReportBtn?.className).toContain("max-sm:min-h-11")
    const dossierCsvBtn = dossierBar.querySelector('a[href="/u/quy-ban-may/ledger.csv"]')
    expect(dossierCsvBtn).not.toBeNull()
    expect(dossierCsvBtn?.className).toContain("max-sm:min-h-11")

    // Share & embed tools are flattened into two top-level 1-tap sibling <details> disclosures (zero nested <details>, DOS/Give#1202).
    expect(doc.querySelector("details details")).toBeNull()

    const shareDisclosure = utilityStrip.querySelector("details[data-organizer-share-disclosure]")!
    expect(shareDisclosure).not.toBeNull()
    expect(shareDisclosure.hasAttribute("open")).toBe(false)
    expect(shareDisclosure.getAttribute("name")).toBe("organizer-utility-tools")
    const shareSummary = shareDisclosure.querySelector(":scope > summary")!
    expect(shareSummary.textContent).toContain("Chia sẻ")
    expect(shareSummary.className).toContain("max-sm:min-h-11")

    // ShareButtons bar renders inside the 1-tap share disclosure with canonical profile URL and zero PII (DOS/Give#799).
    const shareBar = shareDisclosure.querySelector("div[data-share-buttons]")!
    expect(shareBar).not.toBeNull()
    const fbLink = shareBar.querySelector('a[data-share-action="facebook"]')!
    expect(fbLink).not.toBeNull()
    expect(fbLink.getAttribute("href")).toBe(
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent("https://give.vn/u/quy-ban-may")}`
    )
    expect(shareBar.querySelector('button[data-share-action="zalo"]')).not.toBeNull()
    expect(shareBar.querySelector('button[data-share-action="copy"]')).not.toBeNull()

    // OrganizerEmbedDisclosure renders as a top-level sibling 1-tap disclosure with canonical, HTML-escaped iframe snippet and zero PII (DOS/Give#418, #1202).
    const embedDisclosure = utilityStrip.querySelector("details[data-organizer-embed-disclosure]")!
    expect(embedDisclosure).not.toBeNull()
    expect(embedDisclosure.hasAttribute("open")).toBe(false)
    expect(embedDisclosure.getAttribute("name")).toBe("organizer-utility-tools")
    expect(shareDisclosure.contains(embedDisclosure)).toBe(false)
    expect(embedDisclosure.querySelector(":scope > summary")?.textContent).toContain("Nhúng huy hiệu minh bạch")
    const textarea = embedDisclosure.querySelector("textarea")!
    expect(textarea.textContent).toContain('src="https://give.vn/embed/u/quy-ban-may"')
    expect(textarea.textContent).toContain('title="Hồ sơ minh bạch Quỹ Bản Mây · Give"')
    expect(textarea.textContent).toContain('height="280"')
    expect(textarea.textContent).not.toContain("Công ty TNHH Pháp Lý Bí Mật")
    expect(textarea.textContent).not.toContain("0909999888")
    expect(textarea.textContent).not.toContain("private@example.vn")
  })

  it("displays live CSR 1:1 sponsor match badges only on open give campaigns with active remaining cap and fails open on RPC error (DOS/Give#1202)", async () => {
    const LIVE_EXHAUSTED_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    const LIVE_BACK_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
    const PRELAUNCH_GIVE_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
    const PAST_GIVE_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"

    state.handler = (call) => {
      if (call.target === "rpc:list_organizer_public_campaigns") {
        return {
          data: [
            {
              id: LIVE_ID,
              slug: "xay-truong-ban-may",
              type: "give",
              title: "Xây trường Bản Mây",
              summary: null,
              goal_amount: 100_000_000,
              ends_at: "2999-12-31T00:00:00Z",
              status: "live",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: null,
              cover_alt: null,
              created_at: "2026-11-10T00:00:00Z",
            },
            {
              id: LIVE_EXHAUSTED_ID,
              slug: "bep-an-vung-cao",
              type: "give",
              title: "Bếp ăn vùng cao",
              summary: null,
              goal_amount: 50_000_000,
              ends_at: "2999-12-31T00:00:00Z",
              status: "live",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: null,
              cover_alt: null,
              created_at: "2026-11-09T00:00:00Z",
            },
            {
              id: LIVE_BACK_ID,
              slug: "sach-anh-vung-cao",
              type: "back",
              title: "Sách ảnh vùng cao",
              summary: null,
              goal_amount: 60_000_000,
              ends_at: "2999-12-31T00:00:00Z",
              status: "live",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: null,
              cover_alt: null,
              created_at: "2026-11-08T00:00:00Z",
            },
            {
              id: PRELAUNCH_GIVE_ID,
              slug: "sap-mo-give",
              type: "give",
              title: "Sắp mở Give",
              summary: null,
              goal_amount: 40_000_000,
              ends_at: "2999-12-31T00:00:00Z",
              status: "approved",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: null,
              cover_alt: null,
              created_at: "2026-11-07T00:00:00Z",
            },
            {
              id: PAST_GIVE_ID,
              slug: "da-ket-thuc-give",
              type: "give",
              title: "Đã kết thúc Give",
              summary: null,
              goal_amount: 40_000_000,
              ends_at: "2026-01-01T00:00:00Z",
              status: "live",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: null,
              cover_alt: null,
              created_at: "2026-11-06T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        const campaignId = (op(call, "args")?.[0] as { p_campaign_id?: string } | undefined)?.p_campaign_id
        if (campaignId === LIVE_ID) {
          return {
            data: [
              {
                id: "10000000-0000-4000-8000-000000000001",
                campaign_id: LIVE_ID,
                sponsor_name: "Công ty Minh Bạch",
                sponsor_logo_url: null,
                sponsor_website_url: null,
                ratio_num: 1,
                ratio_den: 1,
                match_cap_vnd: 50_000_000,
                matched_commitment_vnd: 10_000_000,
                verified_amount_vnd: 0,
                remaining_cap_vnd: 40_000_000,
                eligible_community_vnd: 10_000_000,
                status: "active",
                starts_at: "2026-11-01T00:00:00Z",
                ends_at: null,
              },
            ],
          }
        }
        if (campaignId === LIVE_EXHAUSTED_ID) {
          return {
            data: [
              {
                id: "10000000-0000-4000-8000-000000000002",
                campaign_id: LIVE_EXHAUSTED_ID,
                sponsor_name: "Công ty Hết Hạn Mức",
                sponsor_logo_url: null,
                sponsor_website_url: null,
                ratio_num: 1,
                ratio_den: 1,
                match_cap_vnd: 20_000_000,
                matched_commitment_vnd: 20_000_000,
                verified_amount_vnd: 20_000_000,
                remaining_cap_vnd: 0,
                eligible_community_vnd: 20_000_000,
                status: "active",
                starts_at: "2026-11-01T00:00:00Z",
                ends_at: null,
              },
            ],
          }
        }
        return { data: [] }
      }
      return defaultHandler(call)
    }

    const html = renderToStaticMarkup(
      await OrganizerProfilePage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    ).replace(/\u00a0/g, " ")
    const doc = new Window().document
    doc.body.innerHTML = html

    // Only open live `give` campaigns are queried for CSR 1:1 badges (never back, approved, or past/expired).
    const matchRpcIds = state.calls
      .filter((c) => c.target === "rpc:list_public_campaign_sponsor_matches")
      .map((c) => (op(c, "args")?.[0] as { p_campaign_id?: string } | undefined)?.p_campaign_id)
    expect(matchRpcIds).toEqual([LIVE_ID, LIVE_EXHAUSTED_ID])

    // Only the open `give` campaign with active remaining cap renders the CSR 1:1 badge.
    const liveArticles = Array.from(doc.querySelectorAll('section[aria-labelledby="live-campaigns"] article'))
    expect(liveArticles).toHaveLength(3)
    expect(liveArticles[0]?.textContent).toContain("Đối ứng 1:1")
    expect(liveArticles[1]?.textContent).not.toContain("Đối ứng 1:1")
    expect(liveArticles[2]?.textContent).not.toContain("Đối ứng 1:1")

    // Fail-open: when sponsor-match RPC errors, profile page still renders without throwing or showing badges.
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const prevHandler = state.handler
    state.handler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return { data: null, error: { code: "PGRST500", message: "db unavailable" } }
      }
      return prevHandler(call)
    }
    const failOpenHtml = renderToStaticMarkup(
      await OrganizerProfilePage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    )
    expect(failOpenHtml).toContain("Quỹ Bản Mây")
    expect(failOpenHtml).not.toContain("Đối ứng 1:1")
    errorSpy.mockRestore()
  })

  it("marks only the first card (index === 0) of the first visible section as LCP priority (DOS/Give#776)", async () => {
    const LIVE_2_ID = "88888888-8888-4888-8888-888888888888"
    const LIVE_3_ID = "99999999-9999-4999-8999-999999999999"
    state.handler = (call) => {
      if (call.target === "rpc:list_organizer_public_campaigns") {
        return {
          data: [
            {
              id: LIVE_ID,
              slug: "live-1",
              type: "give",
              title: "Chiến dịch 1",
              summary: null,
              goal_amount: 100_000_000,
              ends_at: "2999-12-31T00:00:00Z",
              status: "live",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: "campaigns/live-1.jpg",
              cover_alt: null,
              created_at: "2026-11-10T00:00:00Z",
            },
            {
              id: LIVE_2_ID,
              slug: "live-2",
              type: "give",
              title: "Chiến dịch 2",
              summary: null,
              goal_amount: 100_000_000,
              ends_at: "2999-12-31T00:00:00Z",
              status: "live",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: "campaigns/live-2.jpg",
              cover_alt: null,
              created_at: "2026-11-11T00:00:00Z",
            },
            {
              id: LIVE_3_ID,
              slug: "live-3",
              type: "give",
              title: "Chiến dịch 3",
              summary: null,
              goal_amount: 100_000_000,
              ends_at: "2999-12-31T00:00:00Z",
              status: "live",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: "campaigns/live-3.jpg",
              cover_alt: null,
              created_at: "2026-11-12T00:00:00Z",
            },
            {
              id: PAST_ID,
              slug: "past-1",
              type: "back",
              title: "Chiến dịch cũ",
              summary: null,
              goal_amount: 50_000_000,
              ends_at: "2026-01-01T00:00:00Z",
              status: "succeeded",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: "campaigns/past-1.jpg",
              cover_alt: null,
              created_at: "2026-10-05T00:00:00Z",
            },
          ],
        }
      }
      return defaultHandler(call)
    }

    const html = renderToStaticMarkup(
      await OrganizerProfilePage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    )
    const doc = new Window().document
    doc.body.innerHTML = html

    const cardImgs = Array.from(doc.querySelectorAll("article img"))
    expect(cardImgs).toHaveLength(4)
    expect(cardImgs[0]?.getAttribute("fetchpriority")).toBe("high")
    expect(cardImgs[0]?.getAttribute("loading")).toBeNull()
    for (const img of cardImgs.slice(1)) {
      expect(img.getAttribute("fetchpriority")).toBeNull()
      expect(img.getAttribute("loading")).toBe("lazy")
    }
  })

  it("wires the 1-click organizer portfolio summary CopyButton inside ShareButtons without exposing private PII (Give v111B, DOS/Give#1503)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const html = renderToStaticMarkup(
      await OrganizerProfilePage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    )
    const doc = new Window().document
    doc.body.innerHTML = html

    const shareDisclosure = doc.querySelector("[data-organizer-share-disclosure]")
    expect(shareDisclosure).not.toBeNull()
    const captionBtn = shareDisclosure?.querySelector('[data-share-action="organizer-caption"]')
    expect(captionBtn).not.toBeNull()
    expect(captionBtn?.textContent?.trim()).toBe("Chép tóm tắt hồ sơ Zalo / FB")
    expect(captionBtn?.getAttribute("class")).toContain("min-h-11")
    expect(captionBtn?.getAttribute("class")).toContain("print:hidden")

    // Zero private organizer fields leaked into HTML
    expect(html).not.toContain("Công ty TNHH Pháp Lý Bí Mật")
    expect(html).not.toContain("0909999888")
    expect(html).not.toContain("private@example.vn")
  })
})
