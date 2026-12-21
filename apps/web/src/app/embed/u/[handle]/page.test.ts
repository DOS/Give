// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ORGANIZER_SCORECARD_CAMPAIGN_LIMIT } from "@/lib/organizer-scorecard"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const LIVE_ID = "22222222-2222-4222-8222-222222222222"
const PAST_ID = "33333333-3333-4333-8333-333333333333"
const PRELAUNCH_ID = "44444444-4444-4444-8444-444444444444"
const DRAFT_ID = "55555555-5555-4555-8555-555555555555"

const state = vi.hoisted(() => ({
  anonHandler: (() => undefined) as Handler,
  anonCalls: [] as Call[],
  serviceCalls: [] as Call[],
}))

vi.mock("next/navigation", () => ({
  notFound: vi.fn((): never => {
    throw new Error("NEXT_NOT_FOUND")
  }),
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

const getSessionSpy = vi.fn(async () => {
  throw new Error("getSession must NEVER be called by /embed/u/[handle]")
})
vi.mock("@/lib/auth/session", () => ({
  getSession: getSessionSpy,
}))

vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    if (token) throw new Error("embed/u/[handle] must NEVER pass a user token to dbAs()")
    return fakeDb((call) => state.anonHandler(call), state.anonCalls)
  },
  dbService: () => {
    state.serviceCalls.push({ target: "dbService", ops: [] })
    throw new Error("embed/u/[handle] must NEVER use dbService()")
  },
}))

const { default: EmbedOrganizerPage, generateMetadata } = await import("./page")
const { default: EmbedOrganizerRootPage } = await import("../page")
const { default: EmbedOrganizerNestedNotFoundPage } = await import("./[...rest]/page")

function profileRow(overrides: Record<string, unknown> = {}) {
  return {
    handle: "quy-ban-may",
    display_name: "Quỹ Bản Mây",
    avatar_url: "https://cdn.dos.me/avatars/ban-may.webp",
    kind: "organization",
    verification_status: "verified",
    bio: "Tiểu sử công khai nhưng không hiện trong widget",
    created_at: "2026-10-01T00:00:00Z",
    // Private fields must NEVER reach rendered HTML even if present.
    legal_name: "Công ty TNHH Pháp Lý Bí Mật",
    phone: "0909999888",
    email: "private@example.vn",
    user_id: "11111111-1111-4111-8111-111111111111",
    ...overrides,
  }
}

function defaultHandler(call: Call) {
  if (call.target === "rpc:public_organizer_profile") {
    return { data: [profileRow()] }
  }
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
          ends_at: "2099-12-31T00:00:00Z",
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
          disbursed_amount: 50_000_000,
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
          disbursed_amount: 50_000_000,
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
    return { data: [{ campaign_id: PAST_ID }] }
  }
  return undefined
}

function parseDoc(html: string) {
  const win = new Window()
  win.document.body.innerHTML = html
  return win.document
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
  state.anonCalls.length = 0
  state.serviceCalls.length = 0
  getSessionSpy.mockClear()
  state.anonHandler = defaultHandler
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("/embed/u fallback routes & metadata (DOS/Give#418)", () => {
  it("calls notFound() on /embed/u root and /embed/u/[handle]/[...rest] nested paths", () => {
    expect(() => EmbedOrganizerRootPage()).toThrow("NEXT_NOT_FOUND")
    expect(() => EmbedOrganizerNestedNotFoundPage()).toThrow("NEXT_NOT_FOUND")
  })

  it("sets noindex/nofollow and canonical /u/[handle] for valid organizers and hides missing/invalid handles", async () => {
    const publicMeta = await generateMetadata({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    expect(publicMeta.title).toBe("Hồ sơ minh bạch Quỹ Bản Mây")
    expect(publicMeta.robots).toEqual({ index: false, follow: false })
    expect(publicMeta.alternates?.canonical).toBe("/u/quy-ban-may")

    state.anonHandler = () => ({ data: [] })
    const missingMeta = await generateMetadata({ params: Promise.resolve({ handle: "khong-ton-tai" }) })
    expect(missingMeta).toEqual({
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    })

    const badMeta = await generateMetadata({ params: Promise.resolve({ handle: 'bad"><script>' }) })
    expect(badMeta).toEqual({
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    })
  })
})

describe("/embed/u/[handle] page (DOS/Give#418)", () => {
  it("renders read-only verified organizer transparency widget with zero forms, zero sessions, and zero PII", async () => {
    const html = renderToStaticMarkup(
      await EmbedOrganizerPage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    ).replace(/\u00a0/g, " ")
    const doc = parseDoc(html)

    expect(getSessionSpy).not.toHaveBeenCalled()
    expect(state.serviceCalls).toEqual([])
    expect(doc.querySelectorAll("form")).toHaveLength(0)

    // Zero PII leaks.
    expect(html).not.toContain("Công ty TNHH Pháp Lý Bí Mật")
    expect(html).not.toContain("0909999888")
    expect(html).not.toContain("private@example.vn")
    expect(html).not.toContain("11111111-1111-4111-8111-111111111111")

    const article = doc.querySelector("article[data-embed-theme]")!
    expect(article.getAttribute("data-embed-theme")).toBe("light")
    expect(article.className).toContain("rounded-md")
    expect(article.className.split(/\s+/)).toContain("@container/card")
    expect(article.firstElementChild?.className.split(/\s+/)).toEqual(expect.arrayContaining(["p-3", "@xs/card:p-4"]))

    // Container-query responsive layout (zero viewport sm: classes, zero raw Tailwind palette classes).
    expect(html).toContain("@xs/card:")
    expect(html).toContain("@sm/card:")
    expect(html).toContain("@md/card:")
    expect(html).not.toMatch(/\bsm:/)
    expect(html).not.toContain("rounded-full")
    expect(html).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow)-/
    )

    expect(doc.querySelector("img")?.getAttribute("src")).toBe("https://cdn.dos.me/avatars/ban-may.webp")
    expect(doc.body.textContent).toContain("Đã xác minh")
    expect(doc.body.textContent).toContain("Tổ chức")
    expect(doc.querySelector("h1")?.textContent).toBe("Quỹ Bản Mây")
    expect(doc.body.textContent).toContain("@quy-ban-may")

    expect(doc.querySelector('[data-embed-metric="verified-raised"]')?.textContent).toBe("125.000.000 ₫")
    const explainedEl = doc.querySelector('[data-embed-metric="disbursements-explained"]')!
    expect(explainedEl.textContent).toBe("100%")
    expect(explainedEl.className).toContain("text-primary")
    expect(doc.querySelector('[data-embed-metric="public-campaigns"]')?.textContent).toBe("2")
    expect(doc.querySelector('[data-embed-metric="impact-reports"]')?.textContent).toBe("1")
    expect(doc.body.textContent).toContain("Số liệu cập nhật từ sao kê công khai trên Give")

    const links = [...doc.querySelectorAll("a")]
    expect(links).toHaveLength(1)
    expect(links[0].getAttribute("href")).toBe("https://give.vn/u/quy-ban-may")
    expect(links[0].getAttribute("target")).toBe("_blank")
    expect(links[0].getAttribute("rel")).toBe("noopener noreferrer")
    expect(links[0].textContent).toContain("Xem hồ sơ minh bạch")
  })

  it("enforces strict query allowlists for theme and compact without CSS or attribute injection", async () => {
    const compactDarkHtml = renderToStaticMarkup(
      await EmbedOrganizerPage({
        params: Promise.resolve({ handle: "quy-ban-may" }),
        searchParams: Promise.resolve({ theme: "dark", compact: "1" }),
      })
    ).replace(/\u00a0/g, " ")
    const compactDarkDoc = parseDoc(compactDarkHtml)

    expect(compactDarkDoc.querySelector("article")?.getAttribute("data-embed-theme")).toBe("dark")
    expect(compactDarkDoc.querySelector("article")?.className.split(/\s+/)).toContain("@container/card")
    expect(compactDarkHtml).toContain("@xs/card:p-4")
    expect(compactDarkHtml).toContain("@sm/card:inline")
    expect(compactDarkHtml).not.toMatch(/\bsm:/)
    expect(compactDarkDoc.querySelector("dl")).toBeNull()
    expect(compactDarkDoc.querySelector('[data-embed-metric="verified-raised"]')?.textContent).toBe("125.000.000 ₫")
    expect(compactDarkDoc.querySelector('[data-embed-metric="disbursements-explained"]')?.textContent).toBe("100%")
    expect(compactDarkDoc.querySelector('[data-embed-metric="public-campaigns"]')?.textContent).toBe("2")
    expect(compactDarkDoc.querySelector('[data-embed-metric="impact-reports"]')?.textContent).toBe("1")
    expect(compactDarkDoc.querySelector("a")?.textContent).toContain("Xem hồ sơ")

    const autoDoc = parseDoc(
      renderToStaticMarkup(
        await EmbedOrganizerPage({
          params: Promise.resolve({ handle: "quy-ban-may" }),
          searchParams: Promise.resolve({ theme: "auto", compact: "0" }),
        })
      )
    )
    expect(autoDoc.querySelector("article")?.getAttribute("data-embed-theme")).toBe("auto")
    expect(autoDoc.querySelector("dl")).not.toBeNull()

    const injectedDoc = parseDoc(
      renderToStaticMarkup(
        await EmbedOrganizerPage({
          params: Promise.resolve({ handle: "quy-ban-may" }),
          searchParams: Promise.resolve({
            theme: 'dark" style="background:red',
            compact: "yes",
          }),
        })
      )
    )
    expect(injectedDoc.querySelector("article")?.getAttribute("data-embed-theme")).toBe("light")
    expect(injectedDoc.querySelector("article")?.getAttribute("style")).toBeNull()
    expect(injectedDoc.querySelector("dl")).not.toBeNull()
  })

  it("matches computeOrganizerScorecard parity: excludes approved/draft rows, excludes other_in, caps explained % at 99% when unexplained outflows exist", async () => {
    state.anonHandler = (call) => {
      if (call.target === "rpc:public_organizer_profile") {
        return { data: [profileRow({ avatar_url: "javascript:alert(1)" })] }
      }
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
              ends_at: "2099-12-31T00:00:00Z",
              status: "live",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: null,
              cover_alt: null,
              created_at: "2026-11-10T00:00:00Z",
            },
            {
              id: PRELAUNCH_ID,
              slug: "sap-mo-ban-may",
              type: "give",
              title: "Sắp mở",
              summary: null,
              goal_amount: 30_000_000,
              starts_at: "2099-01-01T00:00:00Z",
              ends_at: "2099-12-31T00:00:00Z",
              status: "approved",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: null,
              cover_alt: null,
              created_at: "2026-11-11T00:00:00Z",
            },
            {
              id: DRAFT_ID,
              slug: "nhap-bi-mat",
              type: "give",
              title: "Nháp",
              summary: null,
              goal_amount: 500_000_000,
              ends_at: null,
              status: "draft",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: null,
              cover_alt: null,
              created_at: "2026-11-12T00:00:00Z",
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
              paid_amount: 80_000_000,
              disbursable_amount: 80_000_000,
              disbursed_amount: 100_000_000,
              refunded_amount: 0,
              // Even with tiny unexplained amount (0.1%), any unexplained_out_count > 0 caps at 99%.
              unexplained_out_amount: 100_000,
              unexplained_out_count: 1,
              supporters_count: 20,
              other_in_amount: 5_000_000,
              refund_owed_amount: 0,
              backers_count: 0,
              payments_stopped_at: null,
              payments_stopped_note: null,
              own_transfer_amount: 0,
            },
          ],
        }
      }
      if (call.target === "campaign_impact_reports") {
        return { data: [{ campaign_id: LIVE_ID }, { campaign_id: PRELAUNCH_ID }, { campaign_id: DRAFT_ID }] }
      }
      return undefined
    }

    const html = renderToStaticMarkup(
      await EmbedOrganizerPage({ params: Promise.resolve({ handle: "quy-ban-may" }) })
    ).replace(/\u00a0/g, " ")
    const doc = parseDoc(html)

    // Unsafe avatar falls back to initial tile (never <img>).
    expect(doc.querySelector("img")).toBeNull()

    // Only public LIVE_ID queried for money totals and impact reports (never approved or draft).
    expect(
      op(
        state.anonCalls.find((c) => c.target === "public_campaigns"),
        "in"
      )
    ).toEqual(["id", [LIVE_ID]])
    expect(
      op(
        state.anonCalls.find((c) => c.target === "campaign_impact_reports"),
        "in"
      )
    ).toEqual(["campaign_id", [LIVE_ID]])

    // 80M paid - 5M other_in = 75M verified raised.
    expect(doc.querySelector('[data-embed-metric="verified-raised"]')?.textContent).toBe("75.000.000 ₫")
    const explainedEl = doc.querySelector('[data-embed-metric="disbursements-explained"]')!
    expect(explainedEl.textContent).toBe("99%")
    expect(explainedEl.className).toContain("text-warning")
    expect(doc.querySelector('[data-embed-metric="public-campaigns"]')?.textContent).toBe("1")
    expect(doc.querySelector('[data-embed-metric="impact-reports"]')?.textContent).toBe("1")
    expect(doc.body.textContent).toContain("Còn 1 khoản chưa giải trình")
  })

  it("renders graceful zero-campaign state and truncation note at campaign limit", async () => {
    state.anonHandler = (call) => {
      if (call.target === "rpc:public_organizer_profile") {
        return {
          data: [
            profileRow({
              handle: "anh-binh",
              display_name: "Anh Bình",
              avatar_url: null,
              kind: "individual",
              verification_status: "unverified",
            }),
          ],
        }
      }
      if (call.target === "rpc:list_organizer_public_campaigns") return { data: [] }
      return undefined
    }

    const emptyHtml = renderToStaticMarkup(
      await EmbedOrganizerPage({ params: Promise.resolve({ handle: "Anh-Binh" }) })
    ).replace(/\u00a0/g, " ")
    const emptyDoc = parseDoc(emptyHtml)

    // Uppercase handle normalizes cleanly to canonical handle without redirect.
    expect(emptyDoc.body.textContent).toContain("@anh-binh")
    expect(emptyDoc.querySelector("a")?.getAttribute("href")).toBe("https://give.vn/u/anh-binh")
    expect(emptyDoc.body.textContent).toContain("Cá nhân")
    expect(emptyDoc.body.textContent).toContain("Chưa xác minh")
    expect(emptyDoc.querySelector('[data-embed-metric="verified-raised"]')?.textContent).toBe("0 ₫")
    expect(emptyDoc.querySelector('[data-embed-metric="disbursements-explained"]')?.textContent).toBe("—")
    expect(emptyDoc.body.textContent).toContain("Chưa có chiến dịch mở gây quỹ")
    expect(emptyHtml).not.toContain("NaN")
    expect(state.anonCalls.some((c) => c.target === "public_campaigns")).toBe(false)

    // Truncation note when campaign query hits ORGANIZER_SCORECARD_CAMPAIGN_LIMIT.
    state.anonHandler = (call) => {
      if (call.target === "rpc:public_organizer_profile") return { data: [profileRow()] }
      if (call.target === "rpc:list_organizer_public_campaigns") {
        return {
          data: Array.from({ length: ORGANIZER_SCORECARD_CAMPAIGN_LIMIT }, (_, idx) => ({
            id: `00000000-0000-4000-8000-${String(idx).padStart(12, "0")}`,
            slug: `campaign-${idx}`,
            type: "give",
            title: `Chiến dịch ${idx}`,
            summary: null,
            goal_amount: 10_000_000,
            ends_at: "2099-12-31T00:00:00Z",
            status: "live",
            display_options: { progress_bar: true, backers_count: true, time_remaining: true },
            cover_storage_path: null,
            cover_alt: null,
            created_at: "2026-11-10T00:00:00Z",
          })),
        }
      }
      if (call.target === "public_campaigns") return { data: [] }
      if (call.target === "campaign_impact_reports") return { data: [] }
      return undefined
    }

    const truncatedDoc = parseDoc(
      renderToStaticMarkup(await EmbedOrganizerPage({ params: Promise.resolve({ handle: "quy-ban-may" }) }))
    )
    expect(truncatedDoc.body.textContent).toContain(
      `Tổng hợp từ ${ORGANIZER_SCORECARD_CAMPAIGN_LIMIT} chiến dịch gần nhất`
    )
  })

  it.each(["ab", "bad--slug", "admin", "campaigns", " quy-ban-may ", "quy ban", 'bad"><script>', "khong-ton-tai"])(
    "calls notFound() for invalid, reserved, whitespace, or unknown handle: %s",
    async (handle) => {
      state.anonHandler = () => ({ data: [] })
      await expect(EmbedOrganizerPage({ params: Promise.resolve({ handle }) })).rejects.toThrow("NEXT_NOT_FOUND")
    }
  )

  it("short-circuits invalid, reserved, and whitespace handles without querying the database", async () => {
    for (const handle of ["ab", "admin", " quy-ban-may ", 'bad"><script>']) {
      state.anonCalls.length = 0
      await expect(EmbedOrganizerPage({ params: Promise.resolve({ handle }) })).rejects.toThrow("NEXT_NOT_FOUND")
      expect(state.anonCalls).toEqual([])
    }
  })
})
