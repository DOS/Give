// @vitest-environment happy-dom
/**
 * Covers the public `"Báo cáo chiến dịch"` flow on `/chien-dich/[slug]`
 * (`CampaignPage` + `ReportCampaign`, DOS/Give#98): signed-out login prompt,
 * signed-in report form with all structured reasons and secondary button
 * hierarchy, self-report hiding for the organizer, and hiding on non-public
 * preview statuses.
 */
import { Writable } from "node:stream"

import { Window } from "happy-dom"
import { cloneElement, createElement, isValidElement, type ReactElement, type ReactNode } from "react"
import { renderToPipeableStream, renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { CampaignShareSheet, type CampaignShareSheetProps } from "@/components/campaign/CampaignShareSheet"
import { EmbedWidgetPanel } from "@/components/EmbedWidgetPanel"
import { REPORT_REASON_LABELS, REPORT_REASONS } from "@/lib/campaign-reports"
import type { CampaignStatus, PublicCampaign } from "@/lib/campaigns"
import { fakeDb, type Call, type Handler } from "@/test/fake-db"

import { ReportCampaignForm } from "./ReportCampaignForm"

const VIEWER = "11111111-1111-4111-8111-111111111111"
const OTHER = "22222222-2222-4222-8222-222222222222"
const CAMPAIGN = "33333333-3333-4333-8333-333333333333"
const SLUG = "xay-truong-ban-may"

const state = vi.hoisted(() => ({
  anonHandler: (() => undefined) as Handler,
  userHandler: (() => undefined) as Handler,
  serviceHandler: (() => undefined) as Handler,
  anonCalls: [] as Call[],
  userCalls: [] as Call[],
  serviceCalls: [] as Call[],
  session: null as { user: { id: string; email: string | null; name: string | null }; accessToken: string } | null,
  queryGate: null as ((target: string) => Promise<void> | null) | null,
}))

function withAsyncGate(db: ReturnType<typeof fakeDb>, gate: (target: string) => Promise<void> | null) {
  const wrapBuilder = (target: string, builder: Record<string, unknown>) => {
    const origThen = builder.then as (
      onFulfilled?: (value: unknown) => unknown,
      onRejected?: (reason: unknown) => unknown
    ) => Promise<unknown>
    builder.then = (onFulfilled?: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) => {
      const wait = gate(target)
      if (!wait) return origThen.call(builder, onFulfilled, onRejected)
      return wait
        .then(() => new Promise((resolve, reject) => origThen.call(builder, resolve, reject)))
        .then(onFulfilled, onRejected)
    }
    for (const singleOp of ["maybeSingle", "single"] as const) {
      const origSingle = builder[singleOp] as () => Promise<unknown>
      builder[singleOp] = () => {
        const wait = gate(target)
        return wait ? wait.then(() => origSingle.call(builder)) : origSingle.call(builder)
      }
    }
    return builder
  }
  return {
    ...db,
    from: (table: string) => wrapBuilder(table, db.from(table)),
    rpc: (fn: string, args: unknown) => wrapBuilder(`rpc:${fn}`, db.rpc(fn, args)),
  }
}

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>()
  return { ...actual, cache: <T extends (...args: never[]) => unknown>(fn: T): T => fn }
})
vi.mock("next/navigation", () => ({
  notFound: vi.fn((): never => {
    throw new Error("NEXT_NOT_FOUND")
  }),
  usePathname: () => `/chien-dich/${SLUG}`,
}))
vi.mock("@/lib/auth/session", () => ({
  getSession: vi.fn(async () => state.session),
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    const base = token
      ? fakeDb((call) => state.userHandler(call), state.userCalls)
      : fakeDb((call) => state.anonHandler(call), state.anonCalls)
    return state.queryGate ? withAsyncGate(base, state.queryGate) : base
  },
  dbService: () => fakeDb((call) => state.serviceHandler(call), state.serviceCalls),
}))
vi.mock("./actions", () => ({ reportCampaign: vi.fn(async () => null) }))
vi.mock("./comment-actions", () => ({
  createComment: vi.fn(async () => null),
  editComment: vi.fn(async () => null),
  deleteComment: vi.fn(async () => null),
  hideCommentAsOrganizer: vi.fn(async () => null),
  reportComment: vi.fn(async () => null),
  moderateCommentFromCampaign: vi.fn(async () => null),
}))
vi.mock("./wish-actions", () => ({
  toggleWishHeart: vi.fn(async () => ({ hearted: true, heartCount: 1 })),
  reportWish: vi.fn(async () => null),
  moderateWishFromCampaign: vi.fn(async () => null),
}))
vi.mock("@/app/(public)/donations/actions", () => ({ donate: vi.fn(async () => null) }))
vi.mock("./monthly-actions", () => ({ startMonthlyPlan: vi.fn(async () => null) }))

const { default: CampaignPage, generateMetadata } = await import("./page")

function campaignFixture(status: CampaignStatus = "live"): PublicCampaign {
  return {
    id: CAMPAIGN,
    slug: SLUG,
    type: "give",
    funding_model: "flexible",
    category_id: "cat-1",
    title: "Xây trường Bản Mây",
    summary: "Cùng dựng lớp học mới.",
    story: "Nội dung câu chuyện chi tiết của chiến dịch.",
    beneficiary_name: "Điểm trường Bản Mây",
    beneficiary_relation: "Đơn vị thụ hưởng",
    cover_media_id: null,
    asset: "VND",
    goal_amount: 100_000_000,
    min_contribution: 20_000,
    stretch_goal_amount: null,
    display_options: { progress_bar: true, backers_count: true, time_remaining: true },
    starts_at: null,
    ends_at: "2099-12-31T00:00:00.000Z",
    payment_window_days: 7,
    status,
    submitted_at: "2026-11-10T00:00:00.000Z",
    approved_at: "2026-11-11T00:00:00.000Z",
    outcome_at: null,
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-11-11T00:00:00.000Z",
    category: { id: "cat-1", slug: "giao-duc", name: "Giáo dục", icon: null, color: null },
    cover: null,
  }
}

function parseDoc(html: string) {
  const win = new Window()
  win.document.body.innerHTML = html
  return win.document
}

async function resolveServerTree(node: ReactNode): Promise<ReactNode> {
  if (node === null || node === undefined || typeof node !== "object") {
    return node
  }
  if ("then" in node && typeof node.then === "function") {
    return resolveServerTree(await node)
  }
  if (Array.isArray(node)) {
    return Promise.all(node.map((child) => resolveServerTree(child)))
  }
  if (isValidElement(node)) {
    if (typeof node.type === "function" && node.type.constructor.name === "AsyncFunction") {
      const fn = node.type as (props: unknown) => Promise<ReactNode>
      return resolveServerTree(await fn(node.props))
    }
    const props = node.props as { children?: ReactNode }
    if (props && "children" in props && props.children !== undefined) {
      const children = await resolveServerTree(props.children)
      return cloneElement(node as ReactElement<{ children?: ReactNode }>, { children })
    }
  }
  return node
}

async function renderPageHtml(node: ReactNode): Promise<string> {
  return renderToStaticMarkup(await resolveServerTree(node))
}

beforeEach(() => {
  state.anonCalls.length = 0
  state.userCalls.length = 0
  state.serviceCalls.length = 0
  state.session = null
  state.queryGate = null
  state.anonHandler = (call) => {
    if (call.target === "campaigns") return { data: campaignFixture("live") }
    if (
      call.target === "campaign_milestones" ||
      call.target === "campaign_updates" ||
      call.target === "campaign_media"
    ) {
      return { data: [] }
    }
    if (call.target === "rpc:public_organizer")
      return { data: [{ display_name: "Quỹ Bản Mây", kind: "organization", verification_status: "verified" }] }
    if (call.target === "public_campaigns")
      return {
        data: {
          campaign_id: CAMPAIGN,
          received_amount: 10_000_000,
          spent_amount: 0,
          refunded_amount: 0,
          supporters_count: 5,
          pledged_amount: 0,
          paid_amount: 0,
          refund_owed_amount: 0,
          backers_count: 0,
          payments_stopped_at: null,
          payments_stopped_note: null,
          own_transfer_amount: 0,
        },
      }
    if (call.target === "public_account_changes") return { data: [] }
    if (call.target === "public_statement") return { data: [], count: 0 }
    return undefined
  }
  state.userHandler = (call) => {
    if (call.target === "rpc:managed_campaigns") return { data: { organizer_id: OTHER } }
    return undefined
  }
  state.serviceHandler = (call) => {
    if (call.target === "rpc:payment_account")
      return { data: [{ bank_bin: "970436", account_number: "0123456789", account_name: "QUY BAN MAY" }] }
    return undefined
  }
})

describe("CampaignPage report flow (DOS/Give#98)", () => {
  it("shows the 'Báo cáo chiến dịch' disclosure with a sign-in link for signed-out visitors", async () => {
    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    const summary = [...doc.querySelectorAll("summary")].find((el) => el.textContent?.includes("Báo cáo chiến dịch"))
    expect(summary).toBeDefined()

    const details = summary!.closest("details")!
    expect(details.querySelector('select[name="reason_code"]')).toBeNull()
    const loginLink = details.querySelector('a[href^="/auth/login"]')
    expect(loginLink?.getAttribute("href")).toBe(`/auth/login?return_path=${encodeURIComponent(`/chien-dich/${SLUG}`)}`)
    expect(loginLink?.textContent).toContain("Đăng nhập để báo cáo")
    expect(details.querySelector(`a[href="/chien-dich/${SLUG}/sao-ke?filter=out"]`)).not.toBeNull()
  })

  it("defers the signed-in report form out of initial SSR HTML and preserves secondary button hierarchy when expanded (DOS/Give#98 & #786)", async () => {
    state.session = {
      user: { id: VIEWER, email: "viewer@dos.me", name: "Người xem" },
      accessToken: "viewer-token",
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    const summary = [...doc.querySelectorAll("summary")].find((el) => el.textContent?.includes("Báo cáo chiến dịch"))
    expect(summary).toBeDefined()

    const details = summary!.closest("details")!
    // Closed SSR HTML renders only the lightweight disclosure summary (zero form controls or guest login prompt).
    expect(details.querySelector('select[name="reason_code"]')).toBeNull()
    expect(details.querySelector('textarea[name="details"]')).toBeNull()
    expect(details.querySelector('a[href^="/auth/login"]')).toBeNull()

    // Simulate lazy expansion inside the CampaignPage DOM to verify page-level hierarchy.
    details.insertAdjacentHTML(
      "beforeend",
      renderToStaticMarkup(
        createElement(ReportCampaignForm, {
          action: vi.fn(async () => null),
          statementOutHref: `/chien-dich/${SLUG}/sao-ke?filter=out`,
        })
      )
    )

    const select = details.querySelector('select[name="reason_code"]') as HTMLSelectElement | null
    expect(select).not.toBeNull()
    const values = [...select!.querySelectorAll("option")]
      .map((opt) => opt.getAttribute("value"))
      .filter((v): v is string => Boolean(v))
    expect(values).toEqual([...REPORT_REASONS])
    for (const code of REPORT_REASONS) {
      expect(select!.textContent).toContain(REPORT_REASON_LABELS[code])
    }

    const textarea = details.querySelector('textarea[name="details"]')
    expect(textarea?.getAttribute("maxlength")).toBe("1000")

    const submit = details.querySelector('button[type="submit"]')
    expect(submit?.textContent).toBe("Gửi báo cáo")
    // Funding box keeps 'Ủng hộ' as sole primary CTA; report submit is secondary.
    expect(submit?.className).toContain("btn-secondary")
    expect(submit?.className).not.toContain("btn-primary")
  })

  it("associates report details with unique character-limit and privacy guidance across CampaignPage (DOS/Give#228)", async () => {
    state.session = {
      user: { id: VIEWER, email: "viewer@dos.me", name: "Người xem" },
      accessToken: "viewer-token",
    }
    const doc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    const summary = [...doc.querySelectorAll("summary")].find((el) => el.textContent?.includes("Báo cáo chiến dịch"))!
    summary.closest("details")!.insertAdjacentHTML(
      "beforeend",
      renderToStaticMarkup(
        createElement(ReportCampaignForm, {
          action: vi.fn(async () => null),
          statementOutHref: `/chien-dich/${SLUG}/sao-ke?filter=out`,
        })
      )
    )

    const textarea = doc.querySelector('textarea[name="details"]')!
    const descriptionIds = textarea.getAttribute("aria-describedby")?.split(/\s+/)

    expect(descriptionIds).toEqual(["report-details-hint"])
    for (const id of descriptionIds!) {
      const matches = doc.querySelectorAll(`[id="${id}"]`)
      expect(matches).toHaveLength(1)
      expect(matches[0].textContent).toBe(
        "Tối đa 1000 ký tự. Báo cáo được giữ kín; người tổ chức không biết ai báo cáo."
      )
    }
  })

  it("hides 'Báo cáo chiến dịch' from the campaign's own organizer", async () => {
    state.session = {
      user: { id: VIEWER, email: "org@dos.me", name: "Người tổ chức" },
      accessToken: "org-token",
    }
    state.userHandler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: { organizer_id: VIEWER } }
      return undefined
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(html).not.toContain("Báo cáo chiến dịch")
  })

  it("hides 'Báo cáo chiến dịch' on non-public preview statuses", async () => {
    state.session = {
      user: { id: VIEWER, email: "mod@dos.me", name: "Kiểm duyệt viên" },
      accessToken: "mod-token",
    }
    state.anonHandler = () => ({ data: null })
    state.userHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("in_review") }
      if (
        call.target === "campaign_milestones" ||
        call.target === "campaign_updates" ||
        call.target === "campaign_media"
      )
        return { data: [] }
      return undefined
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(html).toContain("Bản xem trước")
    expect(html).not.toContain("Báo cáo chiến dịch")
    expect(state.userCalls.some((c) => c.target === "rpc:managed_campaigns")).toBe(false)
  })
})

describe("generateMetadata (/chien-dich/[slug], DOS/Give#232, DOS/Give#313, Give v110D, DOS/Give#1494)", () => {
  it("emits canonical URL, explicit 1200x630 OpenGraph image, and Twitter summary_large_image metadata pointing to the dynamic opengraph-image route", async () => {
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: {
            ...campaignFixture("live"),
            cover: { storage_path: "campaigns/3333/cover.jpg", alt: "Ảnh bìa Bản Mây" },
          },
        }
      }
      return undefined
    }

    const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })

    expect(meta).toStrictEqual({
      title: "Xây trường Bản Mây",
      description: "Cùng dựng lớp học mới.",
      alternates: { canonical: `/chien-dich/${SLUG}` },
      openGraph: {
        type: "website",
        siteName: "Give",
        locale: "vi_VN",
        title: "Xây trường Bản Mây",
        description: "Cùng dựng lớp học mới.",
        url: `/chien-dich/${SLUG}`,
        images: [
          {
            url: `/chien-dich/${SLUG}/opengraph-image`,
            width: 1200,
            height: 630,
            alt: "Xây trường Bản Mây",
          },
        ],
      },
      twitter: {
        card: "summary_large_image",
        title: "Xây trường Bản Mây",
        description: "Cùng dựng lớp học mới.",
        images: [`/chien-dich/${SLUG}/opengraph-image`],
      },
    })
  })

  it("emits explicit 1200x630 OpenGraph and Twitter card metadata even without a cover, and omits description when summary is null", async () => {
    const withoutCover = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })

    expect(withoutCover).toStrictEqual({
      title: "Xây trường Bản Mây",
      description: "Cùng dựng lớp học mới.",
      alternates: { canonical: `/chien-dich/${SLUG}` },
      openGraph: {
        type: "website",
        siteName: "Give",
        locale: "vi_VN",
        title: "Xây trường Bản Mây",
        description: "Cùng dựng lớp học mới.",
        url: `/chien-dich/${SLUG}`,
        images: [
          {
            url: `/chien-dich/${SLUG}/opengraph-image`,
            width: 1200,
            height: 630,
            alt: "Xây trường Bản Mây",
          },
        ],
      },
      twitter: {
        card: "summary_large_image",
        title: "Xây trường Bản Mây",
        description: "Cùng dựng lớp học mới.",
        images: [`/chien-dich/${SLUG}/opengraph-image`],
      },
    })

    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: {
            ...campaignFixture("succeeded"),
            slug: "du-an/ban-may",
            summary: null,
          },
        }
      }
      return undefined
    }

    const withoutSummary = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })

    expect(withoutSummary).toStrictEqual({
      title: "Xây trường Bản Mây",
      alternates: { canonical: "/chien-dich/du-an%2Fban-may" },
      openGraph: {
        type: "website",
        siteName: "Give",
        locale: "vi_VN",
        title: "Xây trường Bản Mây",
        url: "/chien-dich/du-an%2Fban-may",
        images: [
          {
            url: "/chien-dich/du-an%2Fban-may/opengraph-image",
            width: 1200,
            height: 630,
            alt: "Xây trường Bản Mây",
          },
        ],
      },
      twitter: {
        card: "summary_large_image",
        title: "Xây trường Bản Mây",
        images: ["/chien-dich/du-an%2Fban-may/opengraph-image"],
      },
    })
  })

  it("sets noindex/nofollow and omits openGraph, twitter, and alternates on preview campaigns even with a cover", async () => {
    state.session = {
      user: { id: VIEWER, email: "org@dos.me", name: "Người tổ chức" },
      accessToken: "org-token",
    }
    state.anonHandler = () => ({ data: null })
    state.userHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: {
            ...campaignFixture("in_review"),
            cover: { storage_path: "campaigns/3333/cover.jpg", alt: "Ảnh bìa" },
          },
        }
      }
      return undefined
    }

    const meta = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })

    expect(meta).toStrictEqual({
      title: "Xây trường Bản Mây",
      description: "Cùng dựng lớp học mới.",
      robots: { index: false, follow: false },
    })
  })

  it("sets noindex/nofollow and omits openGraph and alternates when campaign status is suspended", async () => {
    state.session = {
      user: { id: VIEWER, email: "mod@dos.me", name: "Kiểm duyệt viên" },
      accessToken: "mod-token",
    }
    state.anonHandler = () => ({ data: null })
    state.userHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: {
            ...campaignFixture("suspended"),
            cover: { storage_path: "campaigns/3333/cover.jpg", alt: "Ảnh bìa" },
          },
        }
      }
      return undefined
    }

    const signedInSuspended = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })

    expect(signedInSuspended).toStrictEqual({
      title: "Xây trường Bản Mây",
      description: "Cùng dựng lớp học mới.",
      robots: { index: false, follow: false },
    })

    state.session = null
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("suspended") }
      return undefined
    }

    const signedOutSuspended = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })

    expect(signedOutSuspended).toStrictEqual({
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    })
  })

  it("sets noindex/nofollow and omits openGraph and alternates when the campaign is not found or slug is invalid", async () => {
    state.anonHandler = () => ({ data: null })

    const missing = await generateMetadata({ params: Promise.resolve({ slug: SLUG }) })

    expect(missing).toStrictEqual({
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    })

    state.anonCalls.length = 0
    const invalidSlug = await generateMetadata({ params: Promise.resolve({ slug: "INVALID SLUG" }) })

    expect(invalidSlug).toStrictEqual({
      title: "Không tìm thấy",
      robots: { index: false, follow: false },
    })
    expect(state.anonCalls).toHaveLength(0)
  })
})

describe("CampaignPage halted states, organizer resilience, and stats grid (DOS/Give#240)", () => {
  const TIER_FIXTURE = {
    id: "tier-1",
    campaign_id: CAMPAIGN,
    title: "Mức đồng hành",
    description: "Quà kỷ niệm.",
    min_amount: 200_000,
    quantity_limit: 50,
    quantity_claimed: 3,
    estimated_delivery: "2027-03-01",
    requires_shipping: false,
    shipping_note: null,
    status: "active" as const,
    sort_order: 1,
    retired_at: null,
  }

  it.each(["draft", "in_review", "changes_requested", "approved"] as const)(
    "keeps pre-launch preview banner and closedNote copy on %s campaigns (give and back)",
    async (status) => {
      state.session = {
        user: { id: VIEWER, email: "org@dos.me", name: "Người tổ chức" },
        accessToken: "org-token",
      }
      state.anonHandler = () => ({ data: null })

      state.userHandler = (call) => {
        if (call.target === "campaigns") return { data: campaignFixture(status) }
        if (
          call.target === "campaign_milestones" ||
          call.target === "campaign_updates" ||
          call.target === "campaign_media"
        )
          return { data: [] }
        return undefined
      }
      const giveHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      expect(giveHtml).toContain("Bản xem trước: chiến dịch đang ở trạng thái")
      expect(giveHtml).toContain("và chưa công khai.")
      expect(giveHtml).toContain("Give sắp mở nhận ủng hộ. Tiền sẽ đi thẳng vào tài khoản nhận của chiến dịch.")

      state.userHandler = (call) => {
        if (call.target === "campaigns") {
          return { data: { ...campaignFixture(status), type: "back", funding_model: "all_or_nothing" } }
        }
        if (
          call.target === "campaign_milestones" ||
          call.target === "campaign_updates" ||
          call.target === "campaign_media"
        )
          return { data: [] }
        if (call.target === "reward_tiers") return { data: [TIER_FIXTURE] }
        return undefined
      }
      const backHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      expect(backHtml).toContain("Bản xem trước: chiến dịch đang ở trạng thái")
      expect(backHtml).toContain("Give sắp mở nhận cam kết. Tiền sẽ đi thẳng vào tài khoản nhận của chiến dịch.")
      expect(backHtml).toContain("Bản xem trước: người ủng hộ chọn được mức khi dự án mở gây quỹ.")
    }
  )

  it("renders halted non-public copy instead of pre-launch preview promises on suspended and cancelled campaigns", async () => {
    state.session = {
      user: { id: VIEWER, email: "mod@dos.me", name: "Kiểm duyệt viên" },
      accessToken: "mod-token",
    }
    state.anonHandler = () => ({ data: null })

    for (const { status, badge, giveNote, backNote } of [
      {
        status: "suspended" as const,
        badge: "Tạm dừng",
        giveNote: "Chiến dịch đang tạm dừng nên không nhận ủng hộ.",
        backNote: "Dự án đang tạm dừng nên không nhận cam kết.",
      },
      {
        status: "cancelled" as const,
        badge: "Đã hủy",
        giveNote: "Chiến dịch đã hủy nên không nhận ủng hộ.",
        backNote: "Dự án đã hủy nên không nhận cam kết.",
      },
    ]) {
      state.userHandler = (call) => {
        if (call.target === "campaigns") return { data: campaignFixture(status) }
        if (
          call.target === "campaign_milestones" ||
          call.target === "campaign_updates" ||
          call.target === "campaign_media"
        )
          return { data: [] }
        return undefined
      }
      const giveHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      const giveDoc = parseDoc(giveHtml)
      expect(giveDoc.querySelector(".bg-warning-soft")?.textContent.replace(/\s+/g, " ").trim()).toBe(
        `Chiến dịch đang ở trạng thái ${badge} và không hiển thị công khai.`
      )
      expect(giveHtml).toContain(giveNote)
      expect(giveHtml).not.toContain("Bản xem trước")
      expect(giveHtml).not.toContain("chưa công khai")
      expect(giveHtml).not.toContain("Give sắp mở nhận")

      state.userHandler = (call) => {
        if (call.target === "campaigns") {
          return { data: { ...campaignFixture(status), type: "back", funding_model: "all_or_nothing" } }
        }
        if (
          call.target === "campaign_milestones" ||
          call.target === "campaign_updates" ||
          call.target === "campaign_media"
        )
          return { data: [] }
        if (call.target === "reward_tiers") return { data: [TIER_FIXTURE] }
        return undefined
      }
      const backHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      const backDoc = parseDoc(backHtml)
      expect(backDoc.querySelector(".bg-warning-soft")?.textContent.replace(/\s+/g, " ").trim()).toBe(
        `Chiến dịch đang ở trạng thái ${badge} và không hiển thị công khai.`
      )
      const rewardSection = backDoc.querySelector('section[aria-labelledby="reward-tiers"]')
      expect(rewardSection?.textContent).toContain(backNote)
      expect(backHtml).toContain(backNote)
      expect(backHtml).not.toContain("Bản xem trước")
      expect(backHtml).not.toContain("người ủng hộ chọn được mức khi dự án mở gây quỹ")
      expect(backHtml).not.toContain("Give sắp mở nhận")
    }
  })

  it("links the organizer display name to /u/<handle> when handle is present and keeps plain text otherwise", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:public_organizer") {
        return {
          data: [
            {
              display_name: "Quỹ Bản Mây",
              kind: "organization",
              verification_status: "verified",
              handle: "quy-ban-may",
            },
          ],
        }
      }
      return baseAnon(call)
    }

    const linkedDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    const profileLink = linkedDoc.querySelector('header a[href="/u/quy-ban-may"]')
    expect(profileLink?.textContent).toBe("Quỹ Bản Mây")

    state.anonHandler = (call) => {
      if (call.target === "rpc:public_organizer") {
        return {
          data: [
            {
              display_name: "Quỹ Bản Mây",
              kind: "organization",
              verification_status: "verified",
              handle: null,
            },
          ],
        }
      }
      return baseAnon(call)
    }

    const plainDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(plainDoc.querySelector('header a[href^="/u/"]')).toBeNull()
    expect(plainDoc.querySelector("header")?.textContent).toContain("Quỹ Bản Mây")
  })

  it("omits the organizer block instead of crashing when getPublicOrganizer fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:public_organizer") {
        return { data: null, error: { code: "57014", message: "statement timeout" } }
      }
      return baseAnon(call)
    }

    try {
      const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      const doc = parseDoc(html)

      expect(doc.querySelector("h1")?.textContent).toBe("Xây trường Bản Mây")
      expect(html).not.toContain("Quỹ Bản Mây")
      expect(html).not.toContain("Tổ chức gây quỹ")
      // Beneficiary line on give campaigns still renders cleanly.
      expect(html).toContain("Điểm trường Bản Mây")
      expect(errorSpy).toHaveBeenCalledWith(
        "campaign page: public organizer lookup failed",
        expect.objectContaining({ message: "statement timeout" })
      )
    } finally {
      errorSpy.mockRestore()
    }
  })

  it("extracts organizer initials by Unicode code point without lone UTF-16 surrogates", async () => {
    const baseAnon = state.anonHandler
    for (const [displayName, expectedInitial] of [
      ["  𠀀 Quỹ Mùa Xuân", "𠀀"],
      ["🌱 Bản Xanh", "🌱"],
      ["đồng hành vùng cao", "Đ"],
    ] as const) {
      state.anonHandler = (call) => {
        if (call.target === "rpc:public_organizer") {
          return { data: [{ display_name: displayName, kind: "organization", verification_status: "verified" }] }
        }
        return baseAnon(call)
      }

      const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      const doc = parseDoc(html)
      const tile = doc.querySelector("header span.size-9")
      expect(tile?.textContent).toBe(expectedInitial)
      expect(html).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/)
    }
  })

  it("sizes the funding box <dl> grid tracks dynamically for 3, 2, 1, and 0 stats", async () => {
    const baseAnon = state.anonHandler

    // 3 stats: supporters, days remaining, goal percent
    const threeDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    const threeDl = threeDoc.querySelector('section[aria-label="Ủng hộ chiến dịch"] dl')
    expect(threeDl?.className).toContain("grid-cols-[auto_auto_auto]")
    expect(threeDl?.className).toContain("justify-between")

    // 2 stats: ends_at is null -> supporters + goal percent
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: { ...campaignFixture("live"), ends_at: null } }
      return baseAnon(call)
    }
    const twoDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    const twoDl = twoDoc.querySelector('section[aria-label="Ủng hộ chiến dịch"] dl')
    expect(twoDl?.className).toContain("grid-cols-[auto_auto]")
    expect(twoDl?.className).not.toContain("grid-cols-[auto_auto_auto]")
    expect(twoDl?.className).toContain("justify-between")

    // 1 stat: only progress_bar enabled
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: {
            ...campaignFixture("live"),
            display_options: { progress_bar: true, backers_count: false, time_remaining: false },
          },
        }
      }
      return baseAnon(call)
    }
    const oneDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    const oneDl = oneDoc.querySelector('section[aria-label="Ủng hộ chiến dịch"] dl')
    expect(oneDl?.className).toContain("grid-cols-[auto]")
    expect(oneDl?.className).not.toContain("grid-cols-[auto_auto]")
    expect(oneDl?.className).not.toContain("justify-between")

    // 0 stats: all three disabled -> <dl> omitted
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: {
            ...campaignFixture("live"),
            display_options: { progress_bar: false, backers_count: false, time_remaining: false },
          },
        }
      }
      return baseAnon(call)
    }
    const zeroDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(zeroDoc.querySelector('section[aria-label="Ủng hộ chiến dịch"] dl')).toBeNull()
  })
})

describe("CampaignPage pitch video & milestones (DOS/Give#268)", () => {
  const VIDEO_ID = "dQw4w9WgXcQ"
  const MILESTONES = [
    {
      id: "ms-1",
      campaign_id: CAMPAIGN,
      title: "Đổ móng phòng học",
      description: "Hoàn thành nền móng bê tông.",
      target_amount: 30_000_000,
      unlock_note: "Công bố biên bản nghiệm thu móng\nKèm ảnh công trường tuần 1.",
      sort_order: 1,
    },
    {
      id: "ms-2",
      campaign_id: CAMPAIGN,
      title: "Lợp mái tôn chống nóng",
      description: "Lắp khung kèo thép và mái tôn.",
      target_amount: 60_000_000,
      unlock_note: "Mở đăng ký tình nguyện viên sơn tường.",
      sort_order: 2,
    },
  ]

  it("queries campaign_media for youtube pitch video and renders CampaignVideo poster + MilestoneList reached state on public campaigns", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaign_media") {
        return {
          data: [{ id: "media-1", youtube_id: VIDEO_ID, alt: "Phóng sự Điểm trường Bản Mây", sort_order: 0 }],
        }
      }
      if (call.target === "campaign_milestones") return { data: MILESTONES }
      if (call.target === "public_campaigns") {
        return {
          data: {
            campaign_id: CAMPAIGN,
            paid_amount: 45_000_000,
            other_in_amount: 5_000_000,
            disbursed_amount: 0,
            refunded_amount: 0,
            unexplained_out_amount: 0,
            unexplained_out_count: 0,
            supporters_count: 12,
            pledged_amount: 0,
            refund_owed_amount: 0,
            backers_count: 0,
            payments_stopped_at: null,
            payments_stopped_note: null,
            own_transfer_amount: 0,
          },
        }
      }
      return baseAnon(call)
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    // Exact query shape on campaign_media.
    const mediaCall = state.anonCalls.find((c) => c.target === "campaign_media")
    expect(mediaCall?.ops).toEqual([
      ["select", "id, youtube_id, alt, sort_order"],
      ["eq", "campaign_id", CAMPAIGN],
      ["eq", "kind", "youtube"],
      ["order", "sort_order", { ascending: true }],
      ["order", "created_at", { ascending: true }],
      ["limit", 1],
    ])

    // Story section renders CampaignVideo poster with zero iframe requests.
    const storySection = doc.querySelector('section[aria-labelledby="story-heading"]')!
    expect(storySection.querySelector("iframe")).toBeNull()
    const posterImg = storySection.querySelector("img")
    expect(posterImg?.getAttribute("src")).toContain(
      `/_next/image?url=${encodeURIComponent(`https://i.ytimg.com/vi/${VIDEO_ID}/hqdefault.jpg`)}`
    )
    const playBtn = storySection.querySelector('button[aria-label="Phát video: Phóng sự Điểm trường Bản Mây"]')
    expect(playBtn).not.toBeNull()
    expect(playBtn?.className).toContain("min-h-11")
    expect(storySection.textContent).toContain("Bấm để phát video từ YouTube")
    const watchLink = storySection.querySelector(`a[href="https://www.youtube.com/watch?v=${VIDEO_ID}"]`)
    expect(watchLink?.textContent).toBe("Mở trên YouTube")

    // Raised = paid_amount (45M) - other_in_amount (5M) = 40M: ms-1 (30M) reached, ms-2 (60M) unreached.
    const msItems = [...doc.querySelectorAll('section[aria-labelledby="milestones-heading"] ol > li')]
    expect(msItems).toHaveLength(2)
    expect(msItems[0].textContent).toContain("Đã đạt mốc")
    expect(msItems[0].textContent).toContain("Công bố biên bản nghiệm thu móng")
    expect(msItems[1].textContent).not.toContain("Đã đạt mốc")
    expect(msItems[1].textContent).not.toContain("Mở đăng ký tình nguyện viên sơn tường.")
  })

  it("uses pledged_amount on public back campaigns and switches MilestoneList to preview mode on unpublished previews", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return { data: { ...campaignFixture("live"), type: "back", funding_model: "all_or_nothing" } }
      }
      if (call.target === "campaign_milestones") return { data: MILESTONES }
      if (call.target === "public_campaigns") {
        return {
          data: {
            campaign_id: CAMPAIGN,
            paid_amount: 0,
            other_in_amount: 0,
            disbursed_amount: 0,
            refunded_amount: 0,
            unexplained_out_amount: 0,
            unexplained_out_count: 0,
            supporters_count: 0,
            pledged_amount: 60_000_000,
            refund_owed_amount: 0,
            backers_count: 20,
            payments_stopped_at: null,
            payments_stopped_note: null,
            own_transfer_amount: 0,
          },
        }
      }
      if (call.target === "reward_tiers") return { data: [] }
      return baseAnon(call)
    }

    const backDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    const backItems = [...backDoc.querySelectorAll('section[aria-labelledby="milestones-heading"] ol > li')]
    expect(backItems[0].textContent).toContain("Đã đạt mốc")
    expect(backItems[1].textContent).toContain("Đã đạt mốc")
    expect(backItems[1].textContent).toContain("Mở đăng ký tình nguyện viên sơn tường.")

    // Preview mode: raisedAmount is null -> no 'Đã đạt mốc', unlock_note prefixed with 'Khi đạt mốc:', and pitch video still previews.
    state.session = {
      user: { id: VIEWER, email: "org@dos.me", name: "Người tổ chức" },
      accessToken: "org-token",
    }
    state.anonHandler = () => ({ data: null })
    state.userHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("in_review") }
      if (call.target === "campaign_media") {
        return { data: [{ id: "media-1", youtube_id: VIDEO_ID, alt: null, sort_order: 0 }] }
      }
      if (call.target === "campaign_milestones") return { data: MILESTONES }
      if (call.target === "campaign_updates") return { data: [] }
      return undefined
    }

    const previewHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const previewDoc = parseDoc(previewHtml)
    expect(previewDoc.body.textContent).not.toContain("Đã đạt mốc")
    expect(previewDoc.body.textContent).toContain("Khi đạt mốc: Công bố biên bản nghiệm thu móng")
    expect(previewDoc.body.textContent).toContain("Khi đạt mốc: Mở đăng ký tình nguyện viên sơn tường.")
    expect(previewDoc.querySelector('button[aria-label="Phát video: Xây trường Bản Mây"]')).not.toBeNull()
  })

  it("keeps rendering the campaign page cleanly when campaign_media fails, throws, or returns an invalid youtube_id", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaign_media") {
        return { data: null, error: { code: "57014", message: "statement timeout" } }
      }
      return baseAnon(call)
    }

    const failedHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(failedHtml).toContain("Xây trường Bản Mây")
    expect(failedHtml).not.toContain("Bấm để phát video từ YouTube")
    expect(failedHtml).not.toContain("Mở trên YouTube")

    state.anonHandler = (call) => {
      if (call.target === "campaign_media") {
        throw new Error("network reset")
      }
      return baseAnon(call)
    }

    const thrownHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(thrownHtml).toContain("Xây trường Bản Mây")
    expect(thrownHtml).not.toContain("Bấm để phát video từ YouTube")
    expect(thrownHtml).not.toContain("Mở trên YouTube")

    state.anonHandler = (call) => {
      if (call.target === "campaign_media") {
        return { data: [{ id: "media-bad", youtube_id: "not-valid!!", alt: "Bad", sort_order: 0 }] }
      }
      return baseAnon(call)
    }

    const invalidHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(invalidHtml).toContain("Xây trường Bản Mây")
    expect(invalidHtml).not.toContain("Bấm để phát video từ YouTube")
    expect(invalidHtml).not.toContain("Mở trên YouTube")
  })
})

describe("CampaignPage BreadcrumbList & Campaign JSON-LD (DOS/Give#283 & #778)", () => {
  it("emits absolute schema.org BreadcrumbList and WebPage/Project JSON-LD with category when siteOrigin() is configured", async () => {
    const prevSiteUrl = process.env.NEXT_PUBLIC_SITE_URL
    process.env.NEXT_PUBLIC_SITE_URL = "https://give.vn/ignored-path"
    state.serviceHandler = (call) =>
      call.target === "rpc:payment_account"
        ? {
            data: {
              channel: "statement_import",
              bank_bin: "970436",
              account_number: "0123456789",
              account_name: "QUY BAN MAY",
            },
          }
        : undefined

    try {
      const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      const doc = parseDoc(html)
      const scripts = doc.querySelectorAll('script[type="application/ld+json"]')
      expect(scripts).toHaveLength(2)

      expect(JSON.parse(scripts[0].textContent ?? "")).toStrictEqual({
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
          { "@type": "ListItem", position: 2, name: "Khám phá", item: "https://give.vn/chien-dich" },
          { "@type": "ListItem", position: 3, name: "Từ thiện", item: "https://give.vn/chien-dich?type=give" },
          {
            "@type": "ListItem",
            position: 4,
            name: "Giáo dục",
            item: "https://give.vn/chien-dich?type=give&category=giao-duc",
          },
          { "@type": "ListItem", position: 5, name: "Xây trường Bản Mây" },
        ],
      })

      const expectedOrganizer = {
        "@type": "Organization",
        name: "Quỹ Bản Mây",
      }
      const expectedDonateAction = {
        "@type": "DonateAction",
        target: {
          "@type": "EntryPoint",
          urlTemplate: `https://give.vn/chien-dich/${SLUG}`,
          inLanguage: "vi",
          actionPlatform: ["https://schema.org/DesktopWebPlatform", "https://schema.org/MobileWebPlatform"],
        },
        endTime: "2099-12-31T00:00:00.000Z",
        priceCurrency: "VND",
        recipient: expectedOrganizer,
      }

      expect(JSON.parse(scripts[1].textContent ?? "")).toStrictEqual({
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: "Xây trường Bản Mây",
        description: "Cùng dựng lớp học mới.",
        image: `https://give.vn/chien-dich/${SLUG}/opengraph-image`,
        url: `https://give.vn/chien-dich/${SLUG}`,
        organizer: expectedOrganizer,
        potentialAction: expectedDonateAction,
        mainEntity: {
          "@type": "Project",
          name: "Xây trường Bản Mây",
          description: "Cùng dựng lớp học mới.",
          image: `https://give.vn/chien-dich/${SLUG}/opengraph-image`,
          url: `https://give.vn/chien-dich/${SLUG}`,
          endDate: "2099-12-31T00:00:00.000Z",
          funding: {
            "@type": "MonetaryGrant",
            name: "Mục tiêu gây quỹ",
            amount: {
              "@type": "MonetaryAmount",
              currency: "VND",
              value: 100_000_000,
            },
          },
          organizer: expectedOrganizer,
          potentialAction: expectedDonateAction,
        },
      })
    } finally {
      if (prevSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL
      else process.env.NEXT_PUBLIC_SITE_URL = prevSiteUrl
    }
  })

  it("emits Person organizer with navigable /u/<handle> URL, public cover image, and zero PII in campaign JSON-LD", async () => {
    const prevSiteUrl = process.env.NEXT_PUBLIC_SITE_URL
    process.env.NEXT_PUBLIC_SITE_URL = "https://give.vn"

    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: {
            ...campaignFixture("live"),
            cover_media_id: "55555555-5555-4555-8555-555555555555",
            cover: {
              storage_path: "campaigns/33333333-3333-4333-8333-333333333333/cover.webp",
              alt: "Ảnh bìa lớp học Bản Mây",
            },
          },
        }
      }
      if (call.target === "rpc:public_organizer") {
        return {
          data: [
            {
              display_name: "Anh Bình",
              kind: "individual",
              verification_status: "verified",
              handle: "anh-binh",
            },
          ],
        }
      }
      return baseAnon(call)
    }

    try {
      const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      const doc = parseDoc(html)
      const scripts = doc.querySelectorAll('script[type="application/ld+json"]')
      expect(scripts).toHaveLength(2)

      const campaignLd = JSON.parse(scripts[1].textContent ?? "")
      expect(campaignLd.image).toBe(
        "https://give.vn/media/public/campaigns/33333333-3333-4333-8333-333333333333/cover.webp"
      )
      expect(campaignLd.organizer).toStrictEqual({
        "@type": "Person",
        name: "Anh Bình",
        url: "https://give.vn/u/anh-binh",
      })
      expect(campaignLd.mainEntity.organizer).toStrictEqual({
        "@type": "Person",
        name: "Anh Bình",
        url: "https://give.vn/u/anh-binh",
      })
      // Strictly public fields only (never beneficiary_name, bank account, or PII).
      expect(scripts[1].textContent).not.toContain("Điểm trường Bản Mây")
      expect(scripts[1].textContent).not.toContain("0123456789")

      // Hero cover renders with fetchpriority="high" and shared-element ViewTransition name.
      const heroCover = doc.querySelector(`[data-view-transition="campaign-cover-${SLUG}"]`)
      expect(heroCover).not.toBeNull()
      const heroImg = heroCover?.querySelector("img")
      expect(heroImg?.getAttribute("fetchpriority")).toBe("high")
    } finally {
      if (prevSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL
      else process.env.NEXT_PUBLIC_SITE_URL = prevSiteUrl
    }
  })

  it("omits the category crumb with contiguous positions when category is null and falls back to relative URLs when siteOrigin() is unset", async () => {
    const prevSiteUrl = process.env.NEXT_PUBLIC_SITE_URL
    delete process.env.NEXT_PUBLIC_SITE_URL

    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: {
            ...campaignFixture("succeeded"),
            type: "back",
            funding_model: "all_or_nothing",
            category_id: null,
            category: null,
          },
        }
      }
      if (call.target === "reward_tiers") return { data: [] }
      return baseAnon(call)
    }

    try {
      const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      const doc = parseDoc(html)
      const scripts = doc.querySelectorAll('script[type="application/ld+json"]')
      expect(scripts).toHaveLength(2)

      expect(JSON.parse(scripts[0].textContent ?? "")).toStrictEqual({
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Trang chủ", item: "/" },
          { "@type": "ListItem", position: 2, name: "Khám phá", item: "/chien-dich" },
          { "@type": "ListItem", position: 3, name: "Dự án sáng tạo", item: "/chien-dich?type=back" },
          { "@type": "ListItem", position: 4, name: "Xây trường Bản Mây" },
        ],
      })
      const campaignLd = JSON.parse(scripts[1].textContent ?? "")
      expect(campaignLd.url).toBe(`/chien-dich/${SLUG}`)
      expect("potentialAction" in campaignLd).toBe(false)
      expect("potentialAction" in campaignLd.mainEntity).toBe(false)
    } finally {
      if (prevSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL
      else process.env.NEXT_PUBLIC_SITE_URL = prevSiteUrl
    }
  })

  it("omits DonateAction on live campaigns without a usable payment account, on payment-stopped campaigns, and on ended campaigns even when siteOrigin() is set", async () => {
    const prevSiteUrl = process.env.NEXT_PUBLIC_SITE_URL
    process.env.NEXT_PUBLIC_SITE_URL = "https://give.vn"

    try {
      state.serviceHandler = (call) => (call.target === "rpc:payment_account" ? { data: null } : undefined)
      const noAccountDoc = parseDoc(
        await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      )
      const noAccountLd = JSON.parse(
        noAccountDoc.querySelectorAll('script[type="application/ld+json"]')[1].textContent ?? ""
      )
      expect("potentialAction" in noAccountLd).toBe(false)
      expect("potentialAction" in noAccountLd.mainEntity).toBe(false)
      expect(noAccountLd.mainEntity.endDate).toBe("2099-12-31T00:00:00.000Z")
      expect(noAccountLd.mainEntity.funding).toStrictEqual({
        "@type": "MonetaryGrant",
        name: "Mục tiêu gây quỹ",
        amount: { "@type": "MonetaryAmount", currency: "VND", value: 100_000_000 },
      })

      const baseAnon = state.anonHandler
      state.serviceHandler = (call) =>
        call.target === "rpc:payment_account"
          ? {
              data: {
                channel: "statement_import",
                bank_bin: "970436",
                account_number: "0123456789",
                account_name: "QUY BAN MAY",
              },
            }
          : undefined
      state.anonHandler = (call) =>
        call.target === "campaigns"
          ? { data: { ...campaignFixture("live"), payments_stopped_at: "2026-12-01T00:00:00Z" } }
          : baseAnon(call)
      const stoppedCampaignDoc = parseDoc(
        await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      )
      const stoppedCampaignLd = JSON.parse(
        stoppedCampaignDoc.querySelectorAll('script[type="application/ld+json"]')[1].textContent ?? ""
      )
      expect("potentialAction" in stoppedCampaignLd).toBe(false)
      expect("potentialAction" in stoppedCampaignLd.mainEntity).toBe(false)

      state.anonHandler = (call) => {
        if (call.target === "public_campaigns") {
          return {
            data: {
              campaign_id: CAMPAIGN,
              received_amount: 10_000_000,
              spent_amount: 0,
              refunded_amount: 0,
              supporters_count: 5,
              pledged_amount: 0,
              paid_amount: 0,
              refund_owed_amount: 0,
              backers_count: 0,
              payments_stopped_at: "2026-12-02T00:00:00Z",
              payments_stopped_note: null,
              own_transfer_amount: 0,
            },
          }
        }
        return baseAnon(call)
      }
      const stoppedTotalsDoc = parseDoc(
        await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      )
      const stoppedTotalsLd = JSON.parse(
        stoppedTotalsDoc.querySelectorAll('script[type="application/ld+json"]')[1].textContent ?? ""
      )
      expect("potentialAction" in stoppedTotalsLd).toBe(false)
      expect("potentialAction" in stoppedTotalsLd.mainEntity).toBe(false)

      state.anonHandler = (call) =>
        call.target === "campaigns" ? { data: campaignFixture("succeeded") } : baseAnon(call)
      const endedDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
      const endedLd = JSON.parse(endedDoc.querySelectorAll('script[type="application/ld+json"]')[1].textContent ?? "")
      expect("potentialAction" in endedLd).toBe(false)
      expect("potentialAction" in endedLd.mainEntity).toBe(false)
    } finally {
      if (prevSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL
      else process.env.NEXT_PUBLIC_SITE_URL = prevSiteUrl
    }
  })

  it("escapes < as \\u003c so </script> or <!-- in campaign title or category cannot break out of application/ld+json", async () => {
    const xssTitle = 'Xây trường </script><script>alert("xss")</script> <!-- Bản Mây'
    const xssCategoryName = "Giáo dục </script><!--"

    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        const base = campaignFixture("live")
        return {
          data: {
            ...base,
            title: xssTitle,
            category: { ...base.category!, name: xssCategoryName },
          },
        }
      }
      return baseAnon(call)
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(html).not.toContain('</script><script>alert("xss")</script>')
    expect(html).toContain('\\u003c/script>\\u003cscript>alert(\\"xss\\")\\u003c/script> \\u003c!-- Bản Mây')
    expect(html).toContain("Giáo dục \\u003c/script>\\u003c!--")

    const doc = parseDoc(html)
    const allScripts = doc.querySelectorAll("script")
    expect(allScripts).toHaveLength(2)
    expect(allScripts[0].getAttribute("type")).toBe("application/ld+json")
    expect(allScripts[1].getAttribute("type")).toBe("application/ld+json")

    const parsed = JSON.parse(allScripts[0].textContent ?? "")
    expect(parsed.itemListElement[3].name).toBe(xssCategoryName)
    expect(parsed.itemListElement[4].name).toBe(xssTitle)
    expect(JSON.parse(allScripts[1].textContent ?? "").name).toBe(xssTitle)
  })

  it.each(["draft", "in_review", "changes_requested", "approved", "suspended", "cancelled"] as const)(
    "omits BreadcrumbList JSON-LD on non-public and halted status %s",
    async (status) => {
      const prevSiteUrl = process.env.NEXT_PUBLIC_SITE_URL
      process.env.NEXT_PUBLIC_SITE_URL = "https://give.vn"

      state.session = {
        user: { id: VIEWER, email: "mod@dos.me", name: "Kiểm duyệt viên" },
        accessToken: "mod-token",
      }
      state.anonHandler = () => ({ data: null })
      state.userHandler = (call) => {
        if (call.target === "campaigns") return { data: campaignFixture(status) }
        if (
          call.target === "campaign_milestones" ||
          call.target === "campaign_updates" ||
          call.target === "campaign_media"
        )
          return { data: [] }
        return undefined
      }

      try {
        const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
        const doc = parseDoc(html)
        expect(doc.querySelector('script[type="application/ld+json"]')).toBeNull()
        expect(html).not.toContain("application/ld+json")
        expect(html).not.toContain("BreadcrumbList")
      } finally {
        if (prevSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL
        else process.env.NEXT_PUBLIC_SITE_URL = prevSiteUrl
      }
    }
  )

  it("emits FAQPage JSON-LD via safeJsonLd on public live and pre-launch pages when FAQs exist, sorted by position, and escapes XSS", async () => {
    const xssQuestion = 'Câu hỏi </script><script>alert("xss")</script> <!--\u2028?'
    const xssAnswer = "Trả lời\u2029</script><!-- an toàn."
    const faqs = [
      {
        id: "faq-2",
        campaign_id: CAMPAIGN,
        question: xssQuestion,
        answer: xssAnswer,
        position: 2,
        created_at: "2026-11-22T00:00:00Z",
        updated_at: "2026-11-22T00:00:00Z",
      },
      {
        id: "faq-1",
        campaign_id: CAMPAIGN,
        question: "Câu hỏi đầu tiên?",
        answer: "Câu trả lời đầu tiên.",
        position: 1,
        created_at: "2026-11-22T00:00:00Z",
        updated_at: "2026-11-22T00:00:00Z",
      },
    ]

    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaign_faqs") return { data: faqs }
      return baseAnon(call)
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(html).not.toContain('</script><script>alert("xss")</script>')

    const doc = parseDoc(html)
    const scripts = doc.querySelectorAll('script[type="application/ld+json"]')
    expect(scripts).toHaveLength(3)
    expect(scripts[2].textContent).not.toContain("\u2028")
    expect(scripts[2].textContent).not.toContain("\u2029")
    expect(scripts[2].textContent).toContain("\\u2028")
    expect(scripts[2].textContent).toContain("\\u2029")

    const faqJsonLd = JSON.parse(scripts[2].textContent ?? "")
    expect(faqJsonLd).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: "Câu hỏi đầu tiên?",
          acceptedAnswer: { "@type": "Answer", text: "Câu trả lời đầu tiên." },
        },
        {
          "@type": "Question",
          name: xssQuestion,
          acceptedAnswer: { "@type": "Answer", text: xssAnswer },
        },
      ],
    })

    // Also emitted on opted-in public pre-launch teasers.
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: {
            ...campaignFixture("approved"),
            prelaunch_public: true,
            starts_at: "2099-12-01T00:00:00.000Z",
          },
        }
      }
      if (call.target === "campaign_faqs") return { data: [faqs[1]] }
      return baseAnon(call)
    }
    const prelaunchDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    const prelaunchScripts = prelaunchDoc.querySelectorAll('script[type="application/ld+json"]')
    expect(prelaunchScripts).toHaveLength(3)
    expect(JSON.parse(prelaunchScripts[2].textContent ?? "")["@type"]).toBe("FAQPage")
  })

  it.each(["draft", "in_review", "changes_requested", "approved", "suspended", "cancelled"] as const)(
    "omits FAQPage JSON-LD on non-public and halted status %s even when FAQs exist",
    async (status) => {
      state.session = {
        user: { id: VIEWER, email: "mod@dos.me", name: "Kiểm duyệt viên" },
        accessToken: "mod-token",
      }
      state.anonHandler = () => ({ data: null })
      state.userHandler = (call) => {
        if (call.target === "campaigns") return { data: campaignFixture(status) }
        if (call.target === "campaign_faqs") {
          return {
            data: [
              {
                id: "faq-secret",
                campaign_id: CAMPAIGN,
                question: "Bí mật nội bộ?",
                answer: "Không được lập chỉ mục.",
                position: 0,
                created_at: "2026-11-22T00:00:00Z",
                updated_at: "2026-11-22T00:00:00Z",
              },
            ],
          }
        }
        if (
          call.target === "campaign_milestones" ||
          call.target === "campaign_updates" ||
          call.target === "campaign_media"
        ) {
          return { data: [] }
        }
        return undefined
      }

      const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      const doc = parseDoc(html)
      expect(doc.querySelector('script[type="application/ld+json"]')).toBeNull()
      expect(html).not.toContain("FAQPage")
    }
  )
})

describe("CampaignPage monthly giving (DOS/Give#276)", () => {
  const ACCOUNT = { channel: "statement_import", bank_bin: "970436", account_number: "0123456789", account_name: "QUY" }

  function withMonthly(row: { allow_monthly: boolean; monthly_supporters: number } | null, fail = false) {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "public_campaign_monthly") {
        return fail ? { error: { code: "42P01", message: "missing" } } : { data: row }
      }
      return baseAnon(call)
    }
    state.serviceHandler = (call) => (call.target === "rpc:payment_account" ? { data: ACCOUNT } : undefined)
  }

  async function render() {
    return parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
  }

  it("shows the monthly supporters count and a sign-in link to a signed-out visitor", async () => {
    withMonthly({ allow_monthly: true, monthly_supporters: 7 })
    const doc = await render()

    expect(doc.body.textContent).toContain("7 người ủng hộ hằng tháng")
    const monthlyCall = state.anonCalls.find((c) => c.target === "public_campaign_monthly")
    expect(monthlyCall?.ops).toContainEqual(["eq", "campaign_id", CAMPAIGN])
    const section = doc.querySelector("#hang-thang")!
    expect(section).not.toBeNull()
    expect(section.textContent).toContain("Give nhắc bạn mỗi tháng. Không tự trừ tiền, dừng lúc nào cũng được.")
    expect(section.querySelector("form")).toBeNull()
    const login = section.querySelector('a[href^="/auth/login"]')
    expect(login?.getAttribute("href")).toBe(`/auth/login?return_path=${encodeURIComponent(`/chien-dich/${SLUG}`)}`)
    expect(login?.textContent).toBe("Đăng nhập để ủng hộ hằng tháng")
    // Monthly giving now lives inside the Donate Sheet toggle instead of a stacked sidebar link.
    expect(doc.querySelector('a[href="#hang-thang"]')).toBeNull()
    // The one-off zero-JS fallback form stays reachable at #ung-ho.
    expect(doc.querySelector("#ung-ho")).not.toBeNull()
  })

  it("renders the monthly form with day 1-28, the anonymity warning and a required consent for a signed-in donor", async () => {
    state.session = { user: { id: VIEWER, email: "lan@dos.me", name: "Lan" }, accessToken: "viewer-token" }
    withMonthly({ allow_monthly: true, monthly_supporters: 0 })
    const doc = await render()

    expect(doc.body.textContent).not.toContain("người ủng hộ hằng tháng")
    const form = doc.querySelector("#hang-thang form")!
    expect(form).not.toBeNull()
    expect(form.querySelector('input[name="amount"]')).not.toBeNull()
    const days = [...form.querySelectorAll('select[name="day_of_month"] option')].map((o) => o.getAttribute("value"))
    expect(days).toEqual(Array.from({ length: 28 }, (_, i) => String(i + 1)))
    expect(form.querySelector('input[name="public_name"]')?.getAttribute("value")).toBe("Lan")
    expect(form.querySelector("#monthly-anonymous-hint")?.textContent).toContain("mỗi tháng một lần")
    const consent = form.querySelector('input[name="consent"]')!
    expect(consent.hasAttribute("required")).toBe(true)
    expect(consent.closest("label")?.textContent).toContain(
      "Tôi đồng ý nhận lời nhắc và mã ủng hộ mỗi tháng qua email và thông báo trên Give; tôi dừng được bất cứ lúc nào."
    )
    expect(form.querySelector('textarea[name="message"]')).not.toBeNull()
    expect(form.querySelector('button[type="submit"]')?.textContent).toBe("Đăng ký ủng hộ hằng tháng")
  })

  it.each([
    ["the campaign does not allow it", { allow_monthly: false, monthly_supporters: 3 }, false],
    ["the lookup fails", null, true],
  ])("hides the monthly form when %s", async (_name, row, fail) => {
    state.session = { user: { id: VIEWER, email: null, name: null }, accessToken: "viewer-token" }
    withMonthly(row, fail)
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    const doc = await render()
    log.mockRestore()

    expect(doc.querySelector("#hang-thang")).toBeNull()
    expect(doc.querySelector('a[href="#hang-thang"]')).toBeNull()
    expect(doc.querySelector("#ung-ho")).not.toBeNull()
    // Existing supporters still count while the campaign takes no new plans.
    expect(doc.body.textContent?.includes("3 người ủng hộ hằng tháng")).toBe(!fail)
  })

  it("hides the monthly form when the campaign takes no donations, and the count when backer counts are hidden", async () => {
    state.session = { user: { id: VIEWER, email: null, name: null }, accessToken: "viewer-token" }
    withMonthly({ allow_monthly: true, monthly_supporters: 4 })
    state.serviceHandler = () => ({ data: null })
    let doc = await render()
    expect(doc.querySelector("#hang-thang")).toBeNull()
    expect(doc.body.textContent).toContain("4 người ủng hộ hằng tháng")

    const baseAnon = state.anonHandler
    state.anonHandler = (call) =>
      call.target === "campaigns"
        ? { data: { ...campaignFixture("live"), display_options: { backers_count: false } } }
        : baseAnon(call)
    doc = await render()
    expect(doc.body.textContent).not.toContain("người ủng hộ hằng tháng")
  })

  it("does not look monthly giving up for back campaigns or previews", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) =>
      call.target === "campaigns" ? { data: { ...campaignFixture("live"), type: "back" } } : baseAnon(call)
    await render()
    expect(state.anonCalls.some((c) => c.target === "public_campaign_monthly")).toBe(false)
  })
})

describe("CampaignPage analytics view beacon (DOS/Give#252)", () => {
  it("fires a view beacon on public campaigns and omits it on non-public previews", async () => {
    const { act } = await import("react")
    const { createRoot } = await import("react-dom/client")
    const { resetViewedMemoryCache } = await import("@/lib/analytics-client")

    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    resetViewedMemoryCache()
    window.localStorage.clear()

    const sendBeacon = vi.fn(() => true)
    const originalBeacon = Object.getOwnPropertyDescriptor(navigator, "sendBeacon")
    Object.defineProperty(navigator, "sendBeacon", { value: sendBeacon, configurable: true, writable: true })

    const container = document.createElement("div")
    document.body.append(container)
    const root = createRoot(container)

    try {
      // Public live campaign fires a single view beacon.
      const livePage = await resolveServerTree(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      await act(async () => {
        root.render(livePage)
      })
      expect(sendBeacon).toHaveBeenCalledTimes(1)
      expect(sendBeacon).toHaveBeenCalledWith("/api/analytics/event", expect.any(Blob))

      // Non-public preview campaign (draft viewed by organizer) does NOT fire a view beacon.
      sendBeacon.mockClear()
      resetViewedMemoryCache()
      window.localStorage.clear()
      state.session = { user: { id: VIEWER, email: null, name: null }, accessToken: "organizer-token" }
      state.anonHandler = (call) => (call.target === "campaigns" ? { data: null } : undefined)
      state.userHandler = (call) => {
        if (call.target === "campaigns") return { data: campaignFixture("draft") }
        return { data: [] }
      }

      const previewPage = await resolveServerTree(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      await act(async () => {
        root.render(previewPage)
      })
      expect(sendBeacon).not.toHaveBeenCalled()
    } finally {
      act(() => root.unmount())
      container.remove()
      if (originalBeacon) {
        Object.defineProperty(navigator, "sendBeacon", originalBeacon)
      } else {
        Reflect.deleteProperty(navigator, "sendBeacon")
      }
    }
  })
})

describe("CampaignPage comments section (DOS/Give#250)", () => {
  const ROOT_OTHER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
  const REPLY_ORG = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
  const ROOT_OWN = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
  const ROOT_HIDDEN = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"

  const COMMENTS_FIXTURE = [
    {
      id: ROOT_OTHER,
      campaign_id: CAMPAIGN,
      parent_id: null,
      body: "Ủng hộ chiến dịch! Xem https://evil.example <script>alert(1)</script>",
      status: "visible",
      author_display_name: "Lan Anh",
      author_avatar_url: null,
      is_organizer: false,
      is_author: false,
      created_at: "2026-11-20T08:00:00.000Z",
      edited_at: "2026-11-20T08:05:00.000Z",
      hidden_role: null,
      hidden_reason: null,
      hidden_at: null,
      hidden_by_display_name: null,
      total_top_level_count: 2,
    },
    {
      id: REPLY_ORG,
      campaign_id: CAMPAIGN,
      parent_id: ROOT_OTHER,
      body: "Cảm ơn bạn đã đồng hành cùng điểm trường!",
      status: "visible",
      author_display_name: "Quỹ Bản Mây",
      author_avatar_url: null,
      is_organizer: true,
      is_author: false,
      created_at: "2026-11-20T09:00:00.000Z",
      edited_at: null,
      hidden_role: null,
      hidden_reason: null,
      hidden_at: null,
      hidden_by_display_name: null,
      total_top_level_count: 2,
    },
    {
      id: ROOT_OWN,
      campaign_id: CAMPAIGN,
      parent_id: null,
      body: "Bình luận của chính mình",
      status: "visible",
      author_display_name: null,
      author_avatar_url: null,
      is_organizer: false,
      is_author: true,
      created_at: "2026-11-20T07:00:00.000Z",
      edited_at: null,
      hidden_role: null,
      hidden_reason: null,
      hidden_at: null,
      hidden_by_display_name: null,
      total_top_level_count: 2,
    },
  ]

  it("renders comments for guests with plain-text XSS safety, organizer badge, edited indicator, and sign-in prompt", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_campaign_comments") return { data: COMMENTS_FIXTURE }
      return baseAnon(call)
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    // Comments live inside a native SSR <details> disclosure with top-level count (TabNav capped to <= 4).
    const commentsDisclosure = doc.querySelector('[data-campaign-disclosure="comments"]')!
    expect(commentsDisclosure).not.toBeNull()
    expect(commentsDisclosure.querySelector("summary")?.textContent).toContain("Bình luận")
    expect(commentsDisclosure.querySelector("summary")?.textContent).toContain("(2)")

    const section = doc.querySelector("section#binh-luan")!
    expect(section).not.toBeNull()
    expect(section.querySelector('textarea[name="body"]')).toBeNull()
    expect(section.querySelector('a[href^="/auth/login"]')?.textContent).toContain("Đăng nhập để bình luận")

    // XSS & plain-text rules: no executable script tag, no clickable link inside comment body.
    expect(section.querySelector("script")).toBeNull()
    expect(section.querySelector('a[href="https://evil.example"]')).toBeNull()
    expect(section.textContent).toContain("Ủng hộ chiến dịch! Xem https://evil.example <script>alert(1)</script>")
    expect(section.textContent).toContain("(đã chỉnh sửa)")
    expect(section.textContent).toContain("Người tổ chức")
    expect(section.textContent).toContain("Người dùng đã xóa tài khoản")
  })

  it("enforces 1-level replies, author edit/delete without self-report, and report form with unique IDs for signed-in users", async () => {
    state.session = {
      user: { id: VIEWER, email: "viewer@dos.me", name: "Người xem" },
      accessToken: "viewer-token",
    }
    const baseUser = state.userHandler
    state.userHandler = (call) => {
      if (call.target === "rpc:list_campaign_comments") return { data: COMMENTS_FIXTURE }
      return baseUser(call)
    }

    const doc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    const section = doc.querySelector("section#binh-luan")!

    // New top-level composer exists.
    expect(section.querySelector("textarea#comment-new-body")).not.toBeNull()

    // Reply form exists on top-level comments ONLY, never on replies (1-level reply rule).
    expect(section.querySelector(`textarea#comment-reply-${ROOT_OTHER}`)).not.toBeNull()
    expect(section.querySelector(`textarea#comment-reply-${ROOT_OWN}`)).not.toBeNull()
    expect(section.querySelector(`textarea#comment-reply-${REPLY_ORG}`)).toBeNull()

    // Own comment has edit + delete and NO report form (self-report blocked).
    expect(section.querySelector(`textarea#comment-edit-${ROOT_OWN}`)).not.toBeNull()
    expect(section.querySelector(`select#comment-report-reason-${ROOT_OWN}`)).toBeNull()

    // Other user's comment has report form and NO edit form.
    expect(section.querySelector(`textarea#comment-edit-${ROOT_OTHER}`)).toBeNull()
    expect(section.querySelector(`select#comment-report-reason-${ROOT_OTHER}`)).not.toBeNull()
    expect(section.querySelector(`select#comment-report-reason-${REPLY_ORG}`)).not.toBeNull()
  })

  it("shows organizer hide control on own campaign and moderator hidden-comments toggle with self-review guard", async () => {
    // 1. Organizer view.
    state.session = {
      user: { id: VIEWER, email: "org@dos.me", name: "Người tổ chức" },
      accessToken: "org-token",
    }
    state.userHandler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: { organizer_id: VIEWER } }
      if (call.target === "rpc:list_campaign_comments") return { data: COMMENTS_FIXTURE }
      return undefined
    }
    const orgDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    const orgSection = orgDoc.querySelector("section#binh-luan")!
    expect(orgSection.querySelector(`textarea#comment-hide-reason-${ROOT_OTHER}`)).not.toBeNull()
    expect(orgSection.querySelector(`textarea#comment-mod-reason-${ROOT_OTHER}`)).toBeNull()
    expect(orgSection.textContent).not.toContain("Hiện bình luận đã ẩn")

    // 2. Moderator view with ?show_hidden=1.
    state.userHandler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: { organizer_id: OTHER } }
      if (call.target === "rpc:is_admin") return { data: true }
      if (call.target === "rpc:list_campaign_comments") {
        return {
          data: [
            ...COMMENTS_FIXTURE,
            {
              id: ROOT_HIDDEN,
              campaign_id: CAMPAIGN,
              parent_id: null,
              body: "Bình luận đã bị ẩn",
              status: "hidden",
              author_display_name: "Tài khoản vi phạm",
              author_avatar_url: null,
              is_organizer: false,
              is_author: false,
              created_at: "2026-11-20T06:00:00.000Z",
              edited_at: null,
              hidden_role: "organizer",
              hidden_reason: "Quảng cáo ngoài lề",
              hidden_at: "2026-11-20T06:30:00.000Z",
              hidden_by_display_name: "Quỹ Bản Mây",
              total_top_level_count: 3,
            },
          ],
        }
      }
      return undefined
    }

    const modDoc = parseDoc(
      await renderPageHtml(
        await CampaignPage({
          params: Promise.resolve({ slug: SLUG }),
          searchParams: Promise.resolve({ show_hidden: "1" }),
        })
      )
    )
    const modSection = modDoc.querySelector("section#binh-luan")!
    expect(modSection.textContent).toContain("Chỉ hiện bình luận công khai")
    expect(modSection.textContent).toContain("Bình luận đã bị ẩn")
    expect(modSection.textContent).toContain("Quảng cáo ngoài lề")
    // Moderator can unhide other user's hidden comment, and cannot staff-moderate own comment (self-review guard).
    expect(modSection.querySelector(`textarea#comment-mod-reason-${ROOT_HIDDEN}`)).not.toBeNull()
    expect(modSection.querySelector(`textarea#comment-mod-reason-${ROOT_OWN}`)).toBeNull()
  })

  it("falls back to anonymous comments read on expired JWT and hides comments on non-public previews", async () => {
    state.session = {
      user: { id: VIEWER, email: "viewer@dos.me", name: "Viewer" },
      accessToken: "expired-jwt",
    }
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_campaign_comments") return { data: COMMENTS_FIXTURE }
      return baseAnon(call)
    }
    state.userHandler = (call) => {
      if (call.target === "rpc:list_campaign_comments") return { error: { code: "PGRST301", message: "JWT expired" } }
      return undefined
    }

    const fallbackDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(fallbackDoc.querySelector("section#binh-luan")?.textContent).toContain("Cảm ơn bạn đã đồng hành")

    // Preview hides comments section and never calls list_campaign_comments.
    state.anonCalls.length = 0
    state.userCalls.length = 0
    state.anonHandler = () => ({ data: null })
    state.userHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("in_review") }
      if (
        call.target === "campaign_milestones" ||
        call.target === "campaign_updates" ||
        call.target === "campaign_media"
      ) {
        return { data: [] }
      }
      return undefined
    }

    const previewDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(previewDoc.querySelector("section#binh-luan")).toBeNull()
    expect(previewDoc.querySelector('a[href="#binh-luan"]')).toBeNull()
    expect(state.userCalls.some((c) => c.target === "rpc:list_campaign_comments")).toBe(false)
  })

  it("shows back-to-page-1 notice when an out-of-range ?comments_page= returns 0 rows, and omits #binh-luan tab when comments lookup fails", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_campaign_comments") return { data: [] }
      return baseAnon(call)
    }
    const outOfRangeDoc = parseDoc(
      await renderPageHtml(
        await CampaignPage({
          params: Promise.resolve({ slug: SLUG }),
          searchParams: Promise.resolve({ comments_page: "9" }),
        })
      )
    )
    const section = outOfRangeDoc.querySelector("section#binh-luan")!
    expect(section.textContent).toContain("Trang này không có bình luận.")
    expect(section.querySelector(`a[href="/chien-dich/${SLUG}#binh-luan"]`)?.textContent).toContain(
      "Về trang bình luận đầu tiên"
    )

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      state.anonHandler = (call) => {
        if (call.target === "rpc:list_campaign_comments") {
          return { data: null, error: { code: "57014", message: "timeout" } }
        }
        return baseAnon(call)
      }
      const failedDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
      expect(failedDoc.querySelector("section#binh-luan")).toBeNull()
      expect(failedDoc.querySelector('a[href="#binh-luan"]')).toBeNull()
    } finally {
      errorSpy.mockRestore()
    }
  })

  it("renders public CampaignTeam block when campaign_public_team returns accepted co-organizers and omits it for solo owner (DOS/Give#253)", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:campaign_public_team") {
        return {
          data: [
            {
              member_role: "owner",
              display_name: "Quỹ Bản Mây",
              avatar_url: null,
              kind: "organization",
              verification_status: "verified",
              joined_at: "2026-11-01T00:00:00Z",
            },
            {
              member_role: "editor",
              display_name: "Minh Anh",
              avatar_url: "https://cdn.example.vn/minh.jpg",
              kind: null,
              verification_status: null,
              joined_at: "2026-11-10T00:00:00Z",
            },
          ],
        }
      }
      return baseAnon(call)
    }

    const withTeam = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    const teamSection = withTeam.querySelector("section#doi-ngu")
    expect(teamSection).not.toBeNull()
    expect(teamSection?.textContent).toContain("Đội ngũ tổ chức")
    expect(teamSection?.textContent).toContain("Quỹ Bản Mây")
    expect(teamSection?.textContent).toContain("Minh Anh")
    expect(teamSection?.textContent).toContain("Đồng tổ chức")

    // Solo owner only -> team section stays omitted.
    state.anonHandler = (call) => {
      if (call.target === "rpc:campaign_public_team") {
        return {
          data: [
            {
              member_role: "owner",
              display_name: "Quỹ Bản Mây",
              avatar_url: null,
              kind: "organization",
              verification_status: "verified",
              joined_at: "2026-11-01T00:00:00Z",
            },
          ],
        }
      }
      return baseAnon(call)
    }
    const soloDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(soloDoc.querySelector("section#doi-ngu")).toBeNull()
  })
})

describe("CampaignPage downloadable QR poster (DOS/Give#313 & #1032)", () => {
  const findShareSheetProps = (node: ReactNode): CampaignShareSheetProps | null => {
    if (!node || typeof node !== "object") return null
    if (Array.isArray(node)) {
      for (const child of node) {
        const hit = findShareSheetProps(child)
        if (hit) return hit
      }
      return null
    }
    if (isValidElement(node)) {
      if (node.type === CampaignShareSheet) return node.props as CampaignShareSheetProps
      const props = node.props as { children?: ReactNode }
      if (props?.children !== undefined) return findShareSheetProps(props.children)
    }
    return null
  }

  it("wires QR poster data into the unified CampaignShareSheet on public campaigns without leaking raw account numbers or holder names", async () => {
    state.serviceHandler = (call) =>
      call.target === "rpc:payment_account"
        ? {
            data: {
              channel: "statement_import",
              bank_bin: "970436",
              account_number: "0011012345678",
              account_name: "NGUYEN VAN SECRET",
            },
          }
        : undefined

    const resolvedTree = await resolveServerTree(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const shareProps = findShareSheetProps(resolvedTree)
    expect(shareProps?.posterData).toMatchObject({ slug: SLUG })
    expect(shareProps?.campaignCaption).toMatchObject({
      slug: SLUG,
      campaignType: "give",
      isDemo: false,
      showProgress: true,
    })
    const html = renderToStaticMarkup(resolvedTree)
    const doc = parseDoc(html)
    expect(doc.querySelector("[data-campaign-share-trigger]")?.textContent?.trim()).toBe("Chia sẻ")
    expect(html).not.toContain("0011012345678")
    expect(html).not.toContain("NGUYEN VAN SECRET")
  })

  it("drops the invite caption for a live give campaign without a usable payment account, and follows the progress-bar option (DOS/Give#1482)", async () => {
    const renderCaption = async () =>
      findShareSheetProps(await resolveServerTree(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
        ?.campaignCaption
    const baseAnon = state.anonHandler

    state.serviceHandler = (call) => (call.target === "rpc:payment_account" ? { data: null } : undefined)
    expect(await renderCaption()).toBeNull()

    state.serviceHandler = (call) =>
      call.target === "rpc:payment_account"
        ? {
            data: {
              channel: "statement_import",
              bank_bin: "970436",
              account_number: "0011012345678",
              account_name: "NGUYEN VAN SECRET",
            },
          }
        : undefined
    state.anonHandler = (call) =>
      call.target === "campaigns"
        ? {
            data: {
              ...campaignFixture("live"),
              display_options: { progress_bar: false, backers_count: true, time_remaining: true },
            },
          }
        : baseAnon(call)
    expect(await renderCaption()).toMatchObject({ slug: SLUG, showProgress: false })
  })

  it("hides 'Tải poster QR' and CampaignShareSheet on non-public preview pages", async () => {
    state.session = {
      user: { id: VIEWER, email: "org@dos.me", name: "Người tổ chức" },
      accessToken: "org-token",
    }
    state.anonHandler = () => ({ data: null })
    state.userHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("draft") }
      if (
        call.target === "campaign_milestones" ||
        call.target === "campaign_updates" ||
        call.target === "campaign_media"
      )
        return { data: [] }
      return undefined
    }

    const resolvedTree = await resolveServerTree(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(findShareSheetProps(resolvedTree)).toBeNull()
    const html = renderToStaticMarkup(resolvedTree)
    expect(html).not.toContain("Tải poster QR")
  })
})

describe("CampaignPage trust moat: transparency summary, milestone evidence & impact report (DOS/Give#314)", () => {
  it("renders TransparencySummaryBox, milestone rollups, and published ClosingImpactReport on public campaigns without raw HTML", async () => {
    const MILESTONE = "44444444-4444-4444-8444-444444444444"
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("succeeded") }
      if (call.target === "campaign_milestones") {
        return {
          data: [
            {
              id: MILESTONE,
              campaign_id: CAMPAIGN,
              title: "Mốc 1: Mua vật tư",
              description: null,
              target_amount: 20_000_000,
              unlock_note: null,
              sort_order: 1,
            },
          ],
        }
      }
      if (call.target === "rpc:campaign_transparency_summary") {
        return {
          data: [
            {
              campaign_id: CAMPAIGN,
              last_statement_at: "2026-11-20T08:00:00Z",
              matched_incoming_total: 10_000_000,
              disbursable_total: 10_000_000,
              disbursed_total: 5_000_000,
              refunded_total: 0,
              evidence_count: 6,
              unexplained_inbound_count: 0,
              unexplained_out_count: 0,
              has_impact_report: true,
              impact_report_published_at: "2026-11-21T00:00:00Z",
              milestone_rollups: [
                {
                  milestone_id: MILESTONE,
                  title: "Mốc 1: Mua vật tư",
                  target_amount: 20_000_000,
                  sort_order: 1,
                  disbursed_total: 5_000_000,
                  disbursement_count: 2,
                  evidence_count: 6,
                },
              ],
            },
          ],
        }
      }
      if (call.target === "campaign_impact_reports") {
        return {
          data: {
            campaign_id: CAMPAIGN,
            summary: "## Tổng kết\n\nĐã bàn giao xong.\n\n<script>alert(1)</script>",
            highlights: [{ label: "Học sinh", value: "120 em" }],
            published_at: "2026-11-21T00:00:00Z",
            created_at: "2026-11-20T00:00:00Z",
            updated_at: "2026-11-21T00:00:00Z",
          },
        }
      }
      return baseAnon(call)
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(html).toContain("Tóm tắt minh bạch sao kê")
    expect(html).toContain("50%")
    expect(html).toContain("0 chưa giải trình")
    expect(html).toContain("6 chứng từ công khai")
    expect(html).toContain('id="bao-cao-tong-ket"')
    expect(html).toContain("120 em")
    expect(html).not.toContain("<script>alert(1)</script>")
  })

  it("hides transparency summary, milestone rollups, and impact report on non-public draft previews", async () => {
    const MILESTONE = "44444444-4444-4444-8444-444444444444"
    state.session = {
      user: { id: VIEWER, email: "org@dos.me", name: "Người tổ chức" },
      accessToken: "org-token",
    }
    state.anonHandler = () => ({ data: null })
    state.userHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("draft") }
      if (call.target === "campaign_milestones") {
        return {
          data: [
            {
              id: MILESTONE,
              campaign_id: CAMPAIGN,
              title: "Mốc 1: Mua vật tư",
              description: null,
              target_amount: 20_000_000,
              unlock_note: null,
              sort_order: 1,
            },
          ],
        }
      }
      if (call.target === "campaign_updates" || call.target === "campaign_media") return { data: [] }
      return undefined
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(html).not.toContain("Tóm tắt minh bạch sao kê")
    expect(html).not.toContain('id="bao-cao-tong-ket"')
    expect(html).not.toContain("chứng từ công khai")
    expect(state.anonCalls.some((c) => c.target === "rpc:campaign_transparency_summary")).toBe(false)
    expect(state.anonCalls.some((c) => c.target === "campaign_impact_reports")).toBe(false)
    expect(state.userCalls.some((c) => c.target === "campaign_impact_reports")).toBe(false)
  })

  it("hides unpublished draft impact reports and avoids dead #bao-cao-tong-ket anchors on public campaigns", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("succeeded") }
      if (call.target === "rpc:campaign_transparency_summary") {
        return {
          data: [
            {
              campaign_id: CAMPAIGN,
              last_statement_at: "2026-11-20T08:00:00Z",
              matched_incoming_total: 10_000_000,
              disbursable_total: 10_000_000,
              disbursed_total: 0,
              refunded_total: 0,
              evidence_count: 0,
              unexplained_inbound_count: 0,
              unexplained_out_count: 0,
              has_impact_report: true,
              impact_report_published_at: null,
              milestone_rollups: [],
            },
          ],
        }
      }
      if (call.target === "campaign_impact_reports") {
        return {
          data: {
            campaign_id: CAMPAIGN,
            summary: "Bản nháp nội bộ chưa công bố",
            highlights: [{ label: "Nháp", value: "99" }],
            published_at: null,
            created_at: "2026-11-20T00:00:00Z",
            updated_at: "2026-11-21T00:00:00Z",
          },
        }
      }
      return baseAnon(call)
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(html).toContain("Tóm tắt minh bạch sao kê")
    expect(html).not.toContain("Bản nháp nội bộ chưa công bố")
    expect(html).not.toContain('id="bao-cao-tong-ket"')
    expect(html).not.toContain('href="#bao-cao-tong-ket"')
  })
})

describe("CampaignPage pre-launch 'Sắp ra mắt' teaser & FollowButton (DOS/Give#315)", () => {
  it("renders public pre-launch teaser with 'Nhận thông báo khi mở' CTA and ZERO payment/VietQR/donate/pledge/poster/statement/transparency surfaces", async () => {
    const prelaunchRow = {
      ...campaignFixture("approved"),
      prelaunch_public: true,
      starts_at: "2099-12-01T00:00:00Z",
      ends_at: "2099-12-31T00:00:00Z",
    }
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: prelaunchRow }
      if (call.target === "rpc:public_organizer") {
        return {
          data: [
            {
              display_name: "Quỹ Bản Mây",
              kind: "organization",
              verification_status: "verified",
              handle: "quy-ban-may",
            },
          ],
        }
      }
      if (call.target === "rpc:campaign_follower_count") return { data: 18 }
      if (call.target === "rpc:campaign_public_team") return { data: [] }
      if (
        call.target === "campaign_milestones" ||
        call.target === "campaign_updates" ||
        call.target === "campaign_media"
      ) {
        return { data: [] }
      }
      return undefined
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    expect(html).toContain("Sắp ra mắt")
    expect(html).toContain("Nhận thông báo khi mở")
    expect(html).toContain("18 người đang chờ")
    expect(doc.querySelector(`a[href="/auth/login?return_path=%2Fchien-dich%2F${SLUG}"]`)).not.toBeNull()
    expect(doc.querySelector('[data-slot="campaign-email-alert-box"][data-variant="prelaunch"]')).not.toBeNull()

    // ZERO money/QR/donation/pledge/poster/statement/transparency/impact leakage on pre-launch!
    expect(state.serviceCalls.some((c) => c.target === "rpc:payment_account")).toBe(false)
    expect(state.anonCalls.some((c) => c.target === "rpc:campaign_transparency_summary")).toBe(false)
    expect(state.anonCalls.some((c) => c.target === "campaign_impact_reports")).toBe(false)
    expect(html).not.toContain("Tóm tắt minh bạch sao kê")
    expect(html).not.toContain('id="bao-cao-tong-ket"')
    expect(html).not.toContain("Tải poster QR")
    expect(html).not.toContain("VietQR")
    expect(doc.querySelector("section#ung-ho")).toBeNull()
    expect(doc.querySelector("section#hang-thang")).toBeNull()
    expect(doc.querySelector(`a[href="/chien-dich/${SLUG}/dong-hanh"]`)).toBeNull()
    expect(doc.querySelector(`a[href="/chien-dich/${SLUG}/sao-ke"]`)).toBeNull()
    expect(html).not.toContain("Bản xem trước")
  })
})

describe("CampaignPage FAQ accordion (DOS/Give#316)", () => {
  const FAQS = [
    {
      id: "faq-1",
      campaign_id: CAMPAIGN,
      question: "Tiền ủng hộ có công khai sao kê không?",
      answer: "Có, toàn bộ giao dịch được công khai tại mục Sao kê.",
      position: 0,
      created_at: "2026-11-22T00:00:00Z",
      updated_at: "2026-11-22T00:00:00Z",
    },
  ]

  it("renders FAQ accordion inside a native SSR <details> disclosure on public live campaigns, public pre-launch teasers (#315), and previews", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaign_faqs") return { data: FAQS }
      return baseAnon(call)
    }

    const publicDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(publicDoc.querySelector('[data-campaign-disclosure="faq"] summary')?.textContent).toContain(
      "Câu hỏi thường gặp"
    )
    expect(publicDoc.querySelector("section#hoi-dap h2")?.textContent).toBe("Câu hỏi thường gặp")
    expect(publicDoc.querySelector('section#hoi-dap [data-slot="accordion-trigger"]')?.textContent).toContain(
      "Tiền ủng hộ có công khai sao kê không?"
    )

    // Public pre-launch teaser (approved + prelaunch_public + future starts_at) renders FAQs for anon without money leaks.
    const prelaunchRow = {
      ...campaignFixture("approved"),
      prelaunch_public: true,
      starts_at: "2099-12-01T00:00:00Z",
      ends_at: "2099-12-31T00:00:00Z",
    }
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: prelaunchRow }
      if (call.target === "campaign_faqs") return { data: FAQS }
      if (call.target === "rpc:public_organizer") return { data: [] }
      if (call.target === "rpc:campaign_follower_count") return { data: 5 }
      if (call.target === "rpc:campaign_public_team") return { data: [] }
      if (
        call.target === "campaign_milestones" ||
        call.target === "campaign_updates" ||
        call.target === "campaign_media"
      )
        return { data: [] }
      return undefined
    }

    const prelaunchDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(prelaunchDoc.querySelector('a[href="#hoi-dap"]')?.textContent).toContain("Hỏi đáp")
    expect(prelaunchDoc.querySelector('section#hoi-dap [data-slot="accordion-trigger"]')?.textContent).toContain(
      "Tiền ủng hộ có công khai sao kê không?"
    )
    expect(prelaunchDoc.querySelector(`a[href="/chien-dich/${SLUG}/sao-ke"]`)).toBeNull()

    // Organizer preview also renders FAQs.
    state.session = {
      user: { id: VIEWER, email: "org@dos.me", name: "Người tổ chức" },
      accessToken: "org-token",
    }
    state.anonHandler = () => ({ data: null })
    state.userHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("approved") }
      if (call.target === "campaign_faqs") return { data: FAQS }
      if (
        call.target === "campaign_milestones" ||
        call.target === "campaign_updates" ||
        call.target === "campaign_media"
      )
        return { data: [] }
      return undefined
    }

    const previewDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(previewDoc.querySelector('a[href="#hoi-dap"]')?.textContent).toContain("Hỏi đáp")
    expect(previewDoc.querySelector('section#hoi-dap [data-slot="accordion-trigger"]')?.textContent).toContain(
      "Tiền ủng hộ có công khai sao kê không?"
    )
  })

  it("omits FAQ section and 'Hỏi đáp' tab when no FAQs exist or when the FAQ query fails", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaign_faqs") return { data: null, error: { code: "57014", message: "timeout" } }
      return baseAnon(call)
    }

    const doc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(doc.querySelector("section#hoi-dap")).toBeNull()
    expect(doc.querySelector('a[href="#hoi-dap"]')).toBeNull()
  })
})

describe("CampaignPage ambassador referral links & opt-in leaderboard (DOS/Give#319)", () => {
  it("shows attribution note, passes hidden ambassador_ref to DonateForm, and renders leaderboard on live campaign", async () => {
    state.serviceHandler = (call) => {
      if (call.target === "rpc:payment_account") {
        return {
          data: {
            channel: "statement_import",
            bank_bin: "970436",
            account_number: "0123456789",
            account_name: "QUY BAN MAY",
          },
        }
      }
      return undefined
    }
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:public_ambassador_ref") {
        return { data: [{ ref_code: "ab23cd45ef", display_name: "CLB Sinh viên Xanh" }] }
      }
      if (call.target === "rpc:campaign_ambassador_leaderboard") {
        return {
          data: [
            {
              ref_code: "ab23cd45ef",
              display_name: "CLB Sinh viên Xanh",
              matched_count: 3,
              matched_total_vnd: 900_000,
            },
          ],
        }
      }
      return baseAnon(call)
    }

    const resolvedLiveTree = await resolveServerTree(
      await CampaignPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ ref: "AB23CD45EF" }),
      })
    )
    const html = renderToStaticMarkup(resolvedLiveTree)
    const doc = parseDoc(html)

    expect(doc.body.textContent).toContain("Bạn đang ủng hộ qua lời kêu gọi của CLB Sinh viên Xanh.")
    expect(doc.querySelector('input[name="ambassador_ref"]')?.getAttribute("value")).toBe("ab23cd45ef")
    expect(doc.querySelector("section#nguoi-dong-hanh-lan-toa h2")?.textContent).toBe("Người đồng hành lan tỏa")
    expect(doc.querySelector("section#nguoi-dong-hanh-lan-toa")?.textContent).toContain("900.000")
    // Unified CampaignShareSheet receives guest login link preserving ?ref= for creating an ambassador link.
    const findShareProps = (node: ReactNode): CampaignShareSheetProps | null => {
      if (!node || typeof node !== "object") return null
      if (Array.isArray(node)) {
        for (const child of node) {
          const hit = findShareProps(child)
          if (hit) return hit
        }
        return null
      }
      if (isValidElement(node)) {
        if (node.type === CampaignShareSheet) return node.props as CampaignShareSheetProps
        const props = node.props as { children?: ReactNode }
        if (props?.children !== undefined) return findShareProps(props.children)
      }
      return null
    }
    const liveShareProps = findShareProps(resolvedLiveTree)
    expect(liveShareProps?.ambassador).toMatchObject({
      eligible: true,
      signedIn: false,
      loginHref: `/auth/login?return_path=${encodeURIComponent(`/chien-dich/${SLUG}?ref=ab23cd45ef`)}`,
    })
  })

  it("preserves valid ?ref= into back campaign pledge links and RewardTiers, and fails open on invalid ?ref=", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return { data: { ...campaignFixture("live"), type: "back", funding_model: "all_or_nothing" } }
      }
      if (call.target === "public_reward_tiers") {
        return {
          data: [
            {
              id: "44444444-4444-4444-8444-444444444444",
              campaign_id: CAMPAIGN,
              title: "Gói Đồng Hành",
              description: null,
              min_amount: 200_000,
              quantity_limit: 50,
              quantity_claimed: 0,
              quantity_remaining: 50,
              estimated_delivery: null,
              requires_shipping: false,
              shipping_note: null,
              sort_order: 0,
            },
          ],
        }
      }
      if (call.target === "rpc:public_ambassador_ref") {
        return { data: [{ ref_code: "ab23cd45ef", display_name: "Minh Anh" }] }
      }
      return baseAnon(call)
    }

    const validDoc = parseDoc(
      await renderPageHtml(
        await CampaignPage({
          params: Promise.resolve({ slug: SLUG }),
          searchParams: Promise.resolve({ ref: "ab23cd45ef" }),
        })
      )
    )
    expect(validDoc.querySelector(`a[href="/chien-dich/${SLUG}/dong-hanh?ref=ab23cd45ef"]`)).not.toBeNull()
    expect(
      validDoc.querySelector(
        `a[href="/chien-dich/${SLUG}/dong-hanh?tier=44444444-4444-4444-8444-444444444444&ref=ab23cd45ef"]`
      )
    ).not.toBeNull()

    // Malformed ?ref= never queries public_ambassador_ref and never blocks rendering.
    state.anonCalls.length = 0
    const badDoc = parseDoc(
      await renderPageHtml(
        await CampaignPage({
          params: Promise.resolve({ slug: SLUG }),
          searchParams: Promise.resolve({ ref: "bad!!ref" }),
        })
      )
    )
    expect(state.anonCalls.some((c) => c.target === "rpc:public_ambassador_ref")).toBe(false)
    expect(badDoc.querySelector(`a[href="/chien-dich/${SLUG}/dong-hanh"]`)).not.toBeNull()
  })

  it("shows ambassador link trigger on public pre-launch, NEVER queries/renders leaderboard on pre-launch or preview, and hides link trigger on ended/draft", async () => {
    // 1. Public pre-launch: ambassador trigger shown, leaderboard NEVER queried/rendered.
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: {
            ...campaignFixture("approved"),
            prelaunch_public: true,
            starts_at: "2099-06-01T00:00:00.000Z",
          },
        }
      }
      return baseAnon(call)
    }
    const findShareProps = (node: ReactNode): CampaignShareSheetProps | null => {
      if (!node || typeof node !== "object") return null
      if (Array.isArray(node)) {
        for (const child of node) {
          const hit = findShareProps(child)
          if (hit) return hit
        }
        return null
      }
      if (isValidElement(node)) {
        if (node.type === CampaignShareSheet) return node.props as CampaignShareSheetProps
        const props = node.props as { children?: ReactNode }
        if (props?.children !== undefined) return findShareProps(props.children)
      }
      return null
    }

    const preTree = await resolveServerTree(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const preDoc = parseDoc(renderToStaticMarkup(preTree))
    expect(findShareProps(preTree)?.ambassador?.eligible).toBe(true)
    expect(preDoc.querySelector("section#nguoi-dong-hanh-lan-toa")).toBeNull()
    expect(state.anonCalls.some((c) => c.target === "rpc:campaign_ambassador_leaderboard")).toBe(false)

    // 2. Ended (succeeded) campaign: leaderboard renders, ambassador link creation hidden in share sheet.
    state.anonCalls.length = 0
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("succeeded") }
      if (call.target === "rpc:campaign_ambassador_leaderboard") {
        return {
          data: [{ ref_code: "ended12345", display_name: "Đại Sứ Cũ", matched_count: 2, matched_total_vnd: 500_000 }],
        }
      }
      return baseAnon(call)
    }
    const endedTree = await resolveServerTree(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const endedDoc = parseDoc(renderToStaticMarkup(endedTree))
    expect(findShareProps(endedTree)?.ambassador).toBeUndefined()
    expect(endedDoc.querySelector("section#nguoi-dong-hanh-lan-toa")?.textContent).toContain("Đại Sứ Cũ")

    // 3. Draft preview: neither ambassador trigger nor leaderboard queried/rendered.
    state.anonCalls.length = 0
    state.userCalls.length = 0
    state.session = { user: { id: VIEWER, email: "owner@dos.me", name: "Chủ chiến dịch" }, accessToken: "owner-jwt" }
    state.anonHandler = (call) => (call.target === "campaigns" ? { data: null } : baseAnon(call))
    state.userHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("draft") }
      if (
        call.target === "campaign_milestones" ||
        call.target === "campaign_updates" ||
        call.target === "campaign_media" ||
        call.target === "campaign_faqs"
      ) {
        return { data: [] }
      }
      return undefined
    }
    const draftDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(draftDoc.body.textContent).not.toContain("Tạo link kêu gọi giúp chiến dịch")
    expect(draftDoc.querySelector("section#nguoi-dong-hanh-lan-toa")).toBeNull()
    expect(state.anonCalls.some((c) => c.target === "rpc:campaign_ambassador_leaderboard")).toBe(false)
    expect(state.userCalls.some((c) => c.target === "rpc:get_my_campaign_ambassador")).toBe(false)
  })
})

describe("DonorWishesWall on /chien-dich/[slug] (DOS/Give#320)", () => {
  it("renders Tường lời chúc on live public campaign, passes caller JWT when signed in, and enables hidden wishes drawer for accepted editor", async () => {
    const baseAnon = state.anonHandler
    state.session = { user: { id: VIEWER, email: "editor@dos.me", name: "Đồng tổ chức" }, accessToken: "editor-jwt" }
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("live") }
      return baseAnon(call)
    }
    state.userHandler = (call) => {
      if (call.target === "rpc:my_campaign_roles") {
        return { data: [{ campaign_id: CAMPAIGN, role: "editor" }] }
      }
      if (call.target === "rpc:list_campaign_wishes") {
        return {
          data: [
            {
              contribution_id: "3200d000-0000-4000-8000-000000000001",
              display_name: "Nguyễn An",
              is_anonymous: false,
              amount: 500_000,
              message: "Chúc chiến dịch sớm đạt mục tiêu!",
              created_at: "2026-11-22T09:00:00.000Z",
              heart_count: 3,
              viewer_hearted: true,
              total_count: 1,
            },
          ],
        }
      }
      if (call.target === "rpc:list_hidden_campaign_wishes") {
        return {
          data: [
            {
              contribution_id: "3200d000-0000-4000-8000-000000000002",
              display_name: null,
              is_anonymous: true,
              amount: 100_000,
              message: "Lời chúc đã ẩn bởi biên tập viên",
              created_at: "2026-11-22T08:00:00.000Z",
              message_hidden_at: "2026-11-22T08:30:00.000Z",
              message_hidden_role: "editor",
              message_hide_reason: "Quảng cáo",
              can_restore: true,
            },
          ],
        }
      }
      return undefined
    }

    const doc = parseDoc(
      await renderPageHtml(
        await CampaignPage({
          params: Promise.resolve({ slug: SLUG }),
          searchParams: Promise.resolve({ show_hidden_wishes: "1" }),
        })
      )
    )
    const section = doc.querySelector("section#tuong-loi-chuc")
    expect(section).not.toBeNull()
    expect(section?.textContent).toContain("Tường lời chúc")
    expect(section?.textContent).toContain("Chúc chiến dịch sớm đạt mục tiêu!")
    expect(section?.textContent).toContain("Lời chúc đã ẩn bởi biên tập viên")
    expect(section?.textContent).toContain("Khôi phục lời chúc")
    expect(state.userCalls.some((c) => c.target === "rpc:list_campaign_wishes")).toBe(true)
    expect(state.userCalls.some((c) => c.target === "rpc:list_hidden_campaign_wishes")).toBe(true)
    expect(state.serviceCalls.some((c) => c.target === "rpc:list_campaign_wishes")).toBe(false)
  })

  it("NEVER queries or renders Tường lời chúc on public pre-launch or draft preview", async () => {
    const baseAnon = state.anonHandler
    // 1. Public pre-launch
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: {
            ...campaignFixture("approved"),
            prelaunch_public: true,
            starts_at: "2099-06-01T00:00:00.000Z",
          },
        }
      }
      return baseAnon(call)
    }
    const preDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(preDoc.querySelector("section#tuong-loi-chuc")).toBeNull()
    expect(state.anonCalls.some((c) => c.target === "rpc:list_campaign_wishes")).toBe(false)

    // 2. Draft preview as signed-in owner
    state.anonCalls.length = 0
    state.userCalls.length = 0
    state.session = { user: { id: VIEWER, email: "owner@dos.me", name: "Owner" }, accessToken: "owner-jwt" }
    state.anonHandler = (call) => (call.target === "campaigns" ? { data: null } : baseAnon(call))
    state.userHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("draft") }
      if (
        call.target === "campaign_milestones" ||
        call.target === "campaign_updates" ||
        call.target === "campaign_media" ||
        call.target === "campaign_faqs"
      ) {
        return { data: [] }
      }
      return undefined
    }
    const draftDoc = parseDoc(
      await renderPageHtml(
        await CampaignPage({
          params: Promise.resolve({ slug: SLUG }),
          searchParams: Promise.resolve({ show_hidden_wishes: "1" }),
        })
      )
    )
    expect(draftDoc.querySelector("section#tuong-loi-chuc")).toBeNull()
    expect(state.anonCalls.some((c) => c.target === "rpc:list_campaign_wishes")).toBe(false)
    expect(state.userCalls.some((c) => c.target === "rpc:list_campaign_wishes")).toBe(false)
    expect(state.userCalls.some((c) => c.target === "rpc:list_hidden_campaign_wishes")).toBe(false)
  })
})

describe("EmbedWidgetDisclosure inside CampaignShareSheet on /chien-dich/[slug] (DOS/Give#335 & #1032)", () => {
  it("enables embed widget inside CampaignShareSheet on public live and pre-launch campaigns, and hides it on draft/suspended previews", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:public_ambassador_ref") {
        return { data: [{ ref_code: "ab23cd45ef", display_name: "CLB Sinh viên Xanh" }] }
      }
      return baseAnon(call)
    }

    const findShareSheetProps = (node: ReactNode): CampaignShareSheetProps | null => {
      if (!node || typeof node !== "object") return null
      if (Array.isArray(node)) {
        for (const child of node) {
          const hit = findShareSheetProps(child)
          if (hit) return hit
        }
        return null
      }
      if (isValidElement(node)) {
        if (node.type === CampaignShareSheet) return node.props as CampaignShareSheetProps
        const props = node.props as { children?: ReactNode }
        if (props?.children !== undefined) return findShareSheetProps(props.children)
      }
      return null
    }

    const resolvedLiveTree = await resolveServerTree(
      await CampaignPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ ref: "AB23CD45EF" }),
      })
    )
    const liveShareProps = findShareSheetProps(resolvedLiveTree)
    expect(liveShareProps).toMatchObject({ slug: SLUG, showEmbed: true, showBadge: true, ambassadorRef: "ab23cd45ef" })
    const expandedEmbedDoc = parseDoc(
      renderToStaticMarkup(
        createElement(EmbedWidgetPanel, {
          slug: liveShareProps!.slug,
          title: liveShareProps!.title,
          origin: liveShareProps!.origin,
          campaignId: liveShareProps!.campaignId,
          ambassadorRef: liveShareProps!.ambassadorRef,
        })
      )
    )
    expect(expandedEmbedDoc.querySelector("textarea")?.textContent).toContain(`/embed/${SLUG}?ref=ab23cd45ef`)

    // Public pre-launch teaser also offers embed snippet inside CampaignShareSheet without money leakage.
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: {
            ...campaignFixture("approved"),
            prelaunch_public: true,
            starts_at: "2099-06-01T00:00:00.000Z",
          },
        }
      }
      return baseAnon(call)
    }
    const preTree = await resolveServerTree(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const preShareProps = findShareSheetProps(preTree)
    expect(preShareProps?.showEmbed).toBe(true)
    expect(preShareProps?.showBadge).toBe(false)
    expect(preShareProps?.campaignCaption).toBeNull()

    // Closed give, failed back, and payments-stopped campaigns suppress the live fundraising invite caption (Give v108C).
    for (const [label, override] of [
      ["closed give", { ...campaignFixture("closed"), type: "give" as const }],
      ["failed back", { ...campaignFixture("failed"), type: "back" as const }],
      ["payments-stopped live give", { ...campaignFixture("live"), payments_stopped_at: "2026-12-01T00:00:00.000Z" }],
    ] as const) {
      state.anonHandler = (call) => {
        if (call.target === "campaigns") return { data: override }
        return baseAnon(call)
      }
      const tree = await resolveServerTree(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      expect(findShareSheetProps(tree)?.campaignCaption, label).toBeNull()
    }

    // Suspended preview hides CampaignShareSheet and embed disclosure.
    state.session = { user: { id: VIEWER, email: "mod@dos.me", name: "Kiểm duyệt viên" }, accessToken: "mod-jwt" }
    state.anonHandler = () => ({ data: null })
    state.userHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("suspended") }
      if (
        call.target === "campaign_milestones" ||
        call.target === "campaign_updates" ||
        call.target === "campaign_media" ||
        call.target === "campaign_faqs"
      ) {
        return { data: [] }
      }
      return undefined
    }
    const suspendedTree = await resolveServerTree(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(findShareSheetProps(suspendedTree)).toBeNull()
    const suspendedHtml = renderToStaticMarkup(suspendedTree)
    expect(suspendedHtml).not.toContain("Nhúng vào website / báo chí")
  })
})

describe("CampaignPage multi-photo gallery visibility (DOS/Give#356)", () => {
  const GALLERY_1 = "77777777-7777-4777-8777-777777777777"
  const GALLERY_2 = "88888888-8888-4888-8888-888888888888"
  const galleryRows = [
    {
      id: GALLERY_1,
      storage_path: `campaigns/${CAMPAIGN}/${GALLERY_1}.webp`,
      alt: "Phòng học hiện tại",
      sort_order: 1,
      created_at: "2026-12-01T00:00:01Z",
    },
    {
      id: GALLERY_2,
      storage_path: `campaigns/${CAMPAIGN}/${GALLERY_2}.webp`,
      alt: null,
      sort_order: 2,
      created_at: "2026-12-01T00:00:02Z",
    },
  ]

  it("renders public gallery photos with /media/public URLs inside the story section on live campaigns", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaign_media") {
        const isImage = call.ops.some(([name, col, val]) => name === "eq" && col === "kind" && val === "image")
        return { data: isImage ? galleryRows : [] }
      }
      return baseAnon(call)
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(html).toContain('id="thu-vien-anh"')
    expect(html).toContain("Thư viện ảnh")
    expect(html).toContain("Phòng học hiện tại")
    const doc = parseDoc(html)
    const galleryImgs = [...doc.querySelectorAll("#thu-vien-anh img")].map((img) =>
      decodeURIComponent(img.getAttribute("src") ?? "")
    )
    expect(galleryImgs).toHaveLength(2)
    expect(galleryImgs[0]).toContain(`/media/public/campaigns/${CAMPAIGN}/${GALLERY_1}.webp`)
    expect(galleryImgs[1]).toContain(`/media/public/campaigns/${CAMPAIGN}/${GALLERY_2}.webp`)
    expect(galleryImgs.some((src) => src.includes("/media/private/"))).toBe(false)
  })

  it("uses /media/private URLs on draft preview and never leaks /media/public URLs", async () => {
    state.session = { user: { id: VIEWER, email: "org@dos.me", name: "Người tổ chức" }, accessToken: "org-jwt" }
    state.anonHandler = () => ({ data: null })
    state.userHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("draft") }
      if (call.target === "campaign_media") {
        const isImage = call.ops.some(([name, col, val]) => name === "eq" && col === "kind" && val === "image")
        return { data: isImage ? galleryRows : [] }
      }
      if (
        call.target === "campaign_milestones" ||
        call.target === "campaign_updates" ||
        call.target === "campaign_faqs"
      ) {
        return { data: [] }
      }
      return undefined
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(html).toContain('id="thu-vien-anh"')
    expect(html).toContain("Phòng học hiện tại")
    const doc = parseDoc(html)
    const galleryImgs = [...doc.querySelectorAll("#thu-vien-anh img")].map((img) =>
      decodeURIComponent(img.getAttribute("src") ?? "")
    )
    expect(galleryImgs).toHaveLength(2)
    expect(galleryImgs[0]).toContain(`/media/private/campaigns/${CAMPAIGN}/${GALLERY_1}.webp`)
    expect(galleryImgs[1]).toContain(`/media/private/campaigns/${CAMPAIGN}/${GALLERY_2}.webp`)
    expect(galleryImgs.some((src) => src.includes("/media/public/"))).toBe(false)
  })
})

describe("CampaignPage DonateForm min_contribution quick-pick filtering (DOS/Give#357)", () => {
  const ACCOUNT = {
    channel: "statement_import",
    bank_bin: "970436",
    account_number: "0123456789",
    account_name: "QUY BAN MAY",
  }

  function withMinContribution(minContribution: number) {
    state.serviceHandler = (call) => (call.target === "rpc:payment_account" ? { data: ACCOUNT } : undefined)
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return { data: { ...campaignFixture("live"), min_contribution: minContribution } }
      }
      return baseAnon(call)
    }
  }

  it("hides quick-pick chips below campaign.min_contribution while keeping valid chips visible", async () => {
    withMinContribution(200_000)

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)
    const donateSection = doc.querySelector("section#ung-ho")!
    expect(donateSection).not.toBeNull()

    const chipLabels = [
      ...donateSection.querySelectorAll('[role="group"][aria-label="Chọn nhanh số tiền ủng hộ"] button[type="button"]'),
    ].map((btn) => btn.textContent)
    expect(chipLabels).toEqual(["200.000\u00a0₫", "500.000\u00a0₫", "1.000.000\u00a0₫"])
    expect(chipLabels).not.toContain("50.000\u00a0₫")
    expect(chipLabels).not.toContain("100.000\u00a0₫")
  })

  it("omits quick-pick chips when campaign.min_contribution exceeds all presets while keeping the amount input", async () => {
    withMinContribution(2_000_000)

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)
    const donateSection = doc.querySelector("section#ung-ho")!
    expect(donateSection).not.toBeNull()
    expect(donateSection.querySelector('[role="group"][aria-label="Chọn nhanh số tiền ủng hộ"]')).toBeNull()
    expect(donateSection.querySelector('input#donate-amount[name="amount"]')).not.toBeNull()
  })
})

describe("CampaignPage supporters-only updates & permalinks (DOS/Give#377)", () => {
  const PUBLIC_UPDATE_ID = "3770a000-0000-4000-8000-000000000001"
  const BACKERS_UPDATE_ID = "3770a000-0000-4000-8000-000000000002"

  it("reads updates via anon rpc:list_campaign_updates_for_viewer, renders locked teaser without leaking body, and never touches dbService", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_campaign_updates_for_viewer") {
        return {
          data: [
            {
              id: BACKERS_UPDATE_ID,
              campaign_id: CAMPAIGN,
              title: "Báo cáo chi tiết cho người ủng hộ",
              body: null,
              visibility: "backers",
              published_at: "2026-12-07T09:00:00.000Z",
              created_at: "2026-12-07T08:30:00.000Z",
              locked: true,
            },
            {
              id: PUBLIC_UPDATE_ID,
              campaign_id: CAMPAIGN,
              title: "Tiến độ công khai",
              body: "Đã hoàn tất giai đoạn 1.",
              visibility: "public",
              published_at: "2026-12-07T08:00:00.000Z",
              created_at: "2026-12-07T07:30:00.000Z",
              locked: false,
            },
          ],
        }
      }
      return baseAnon(call)
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    expect(state.anonCalls.some((c) => c.target === "rpc:list_campaign_updates_for_viewer")).toBe(true)
    expect(state.serviceCalls.some((c) => c.target === "rpc:list_campaign_updates_for_viewer")).toBe(false)
    expect(state.serviceCalls.some((c) => c.target === "campaign_updates")).toBe(false)

    const backersCard = doc.getElementById(`cap-nhat-${BACKERS_UPDATE_ID}`)!
    expect(backersCard).not.toBeNull()
    expect(backersCard.textContent).toContain("Chỉ dành cho người ủng hộ")
    expect(backersCard.textContent).toContain("Đăng nhập để xem")
    expect(backersCard.querySelector("button")?.textContent).toContain("Sao chép liên kết")

    const publicCard = doc.getElementById(`cap-nhat-${PUBLIC_UPDATE_ID}`)!
    expect(publicCard).not.toBeNull()
    expect(publicCard.textContent).toContain("Đã hoàn tất giai đoạn 1.")
  })

  it("uses caller JWT via dbAs(session.accessToken) to unlock backers updates for verified supporters and falls back to anon on PGRST301", async () => {
    state.session = { user: { id: VIEWER, email: "backer@dos.me", name: "Người ủng hộ" }, accessToken: "backer-jwt" }
    state.userHandler = (call) => {
      if (call.target === "rpc:list_campaign_updates_for_viewer") {
        return {
          data: [
            {
              id: BACKERS_UPDATE_ID,
              campaign_id: CAMPAIGN,
              title: "Báo cáo chi tiết cho người ủng hộ",
              body: "Ảnh biên lai đầy đủ đã xác minh.",
              visibility: "backers",
              published_at: "2026-12-07T09:00:00.000Z",
              created_at: "2026-12-07T08:30:00.000Z",
              locked: false,
            },
          ],
        }
      }
      return undefined
    }

    const unlockedHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(state.userCalls.some((c) => c.target === "rpc:list_campaign_updates_for_viewer")).toBe(true)
    expect(unlockedHtml).toContain("Dành cho người ủng hộ")
    expect(unlockedHtml).toContain("Ảnh biên lai đầy đủ đã xác minh.")
    expect(unlockedHtml).not.toContain("Nội dung dành riêng cho người ủng hộ")

    // Expired JWT (PGRST301) falls back cleanly to anon redacted view instead of crashing the page.
    state.anonCalls.length = 0
    state.userCalls.length = 0
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_campaign_updates_for_viewer") {
        return {
          data: [
            {
              id: BACKERS_UPDATE_ID,
              campaign_id: CAMPAIGN,
              title: "Báo cáo chi tiết cho người ủng hộ",
              body: null,
              visibility: "backers",
              published_at: "2026-12-07T09:00:00.000Z",
              created_at: "2026-12-07T08:30:00.000Z",
              locked: true,
            },
          ],
        }
      }
      return baseAnon(call)
    }
    state.userHandler = (call) => {
      if (call.target === "rpc:list_campaign_updates_for_viewer") {
        return { error: { code: "PGRST301", message: "JWT expired" } }
      }
      return undefined
    }

    const fallbackHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(state.anonCalls.some((c) => c.target === "rpc:list_campaign_updates_for_viewer")).toBe(true)
    expect(fallbackHtml).toContain("Chỉ dành cho người ủng hộ")
    expect(fallbackHtml).toContain("Đăng nhập để xem")
    expect(fallbackHtml).not.toContain("Ảnh biên lai đầy đủ")
  })
})

describe("CampaignPage related live campaigns (DOS/Give#394)", () => {
  const REL_1 = "44444444-4444-4444-8444-444444444441"
  const REL_2 = "44444444-4444-4444-8444-444444444442"
  const REL_3 = "44444444-4444-4444-8444-444444444443"

  function relatedCampaignRow(
    id: string,
    slug: string,
    title: string,
    categoryId: string,
    status: CampaignStatus = "live"
  ) {
    return {
      id,
      slug,
      type: "give" as const,
      category_id: categoryId,
      title,
      goal_amount: 100_000_000,
      starts_at: null,
      ends_at: "2099-12-31T00:00:00.000Z",
      status,
      prelaunch_public: false,
      display_options: { progress_bar: true, backers_count: true, time_remaining: true },
      approved_at: "2026-12-05T00:00:00.000Z",
      created_at: "2026-12-01T00:00:00.000Z",
      cover: null,
    }
  }

  function installRelatedAnonHandler(currentStatus: CampaignStatus = "live", paymentsStoppedAt: string | null = null) {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        // Single-campaign lookup uses eq("slug", ...) with PUBLIC_CAMPAIGN_WITH_REFS
        // (which omits payments_stopped_at in Postgres); related batch uses in("id", ...).
        const hasSlugEq = call.ops.some(([name, col]) => name === "eq" && col === "slug")
        if (hasSlugEq) {
          return { data: campaignFixture(currentStatus) }
        }
        return {
          data: [
            relatedCampaignRow(REL_1, "lop-hoc-vung-cao", "Lớp học vùng cao", "cat-1", "live"),
            relatedCampaignRow(REL_2, "bua-an-cho-em", "Bữa ăn cho em", "cat-1", "live"),
            relatedCampaignRow(REL_3, "nuoc-sach-mien-tay", "Nước sạch miền Tây", "cat-2", "live"),
          ],
        }
      }
      if (call.target === "rpc:discover_campaigns") {
        return {
          data: [{ campaign_id: CAMPAIGN }, { campaign_id: REL_1 }, { campaign_id: REL_2 }, { campaign_id: REL_3 }],
        }
      }
      if (call.target === "public_campaigns") {
        const hasIn = call.ops.some(([name]) => name === "in")
        if (hasIn) {
          return {
            data: [
              {
                id: REL_1,
                type: "give",
                asset: "VND",
                goal_amount: 100_000_000,
                paid_amount: 80_000_000,
                other_in_amount: 0,
                supporters_count: 14,
                pledged_amount: 0,
                backers_count: 0,
                disbursable_amount: 80_000_000,
                disbursed_amount: 0,
                refunded_amount: 0,
                unexplained_out_amount: 0,
                unexplained_out_count: 0,
                refund_owed_amount: 0,
                payments_stopped_at: null,
                payments_stopped_note: null,
                own_transfer_amount: 0,
              },
            ],
          }
        }
        return {
          data: {
            id: CAMPAIGN,
            type: "give",
            asset: "VND",
            goal_amount: 100_000_000,
            paid_amount: 10_000_000,
            other_in_amount: 0,
            supporters_count: 5,
            pledged_amount: 0,
            backers_count: 0,
            disbursable_amount: 10_000_000,
            disbursed_amount: 0,
            refunded_amount: 0,
            unexplained_out_amount: 0,
            unexplained_out_count: 0,
            refund_owed_amount: 0,
            payments_stopped_at: paymentsStoppedAt,
            payments_stopped_note: paymentsStoppedAt ? "Tạm dừng để xác minh" : null,
            own_transfer_amount: 0,
          },
        }
      }
      if (call.target === "rpc:public_campaign_organizers") {
        return {
          data: [
            {
              campaign_id: REL_1,
              display_name: "Quỹ Ánh Sáng",
              kind: "organization",
              verification_status: "verified",
              handle: "quy-anh-sang",
            },
          ],
        }
      }
      return baseAnon(call)
    }
  }

  it("renders related live campaigns via strictly anonymous dbAs() even when a signed-in organizer views the page", async () => {
    state.session = {
      user: { id: VIEWER, email: "org@dos.me", name: "Người tổ chức" },
      accessToken: "org-jwt",
    }
    installRelatedAnonHandler("live")

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    const section = doc.querySelector("section#chien-dich-lien-quan")
    expect(section).not.toBeNull()
    expect(section?.closest("article")).toBeNull()
    expect(section?.querySelector("h2")?.textContent).toBe("Chiến dịch liên quan đang gây quỹ")
    expect(section?.querySelector('a[href="/chien-dich"]')?.textContent).toBe("Khám phá thêm chiến dịch →")
    expect(section?.querySelectorAll("article")).toHaveLength(3)
    expect(section?.textContent).toContain("Lớp học vùng cao")
    expect(section?.textContent).toContain("Bữa ăn cho em")
    expect(section?.textContent).toContain("Nước sạch miền Tây")

    // Strictly anonymous dbAs(): discover_campaigns must NEVER run with the caller's session token or dbService().
    expect(state.anonCalls.some((c) => c.target === "rpc:discover_campaigns")).toBe(true)
    expect(state.userCalls.some((c) => c.target === "rpc:discover_campaigns")).toBe(false)
    expect(state.serviceCalls.some((c) => c.target === "rpc:discover_campaigns")).toBe(false)
    expect(state.serviceCalls.some((c) => c.target === "campaigns")).toBe(false)
  })

  it("uses ended-campaign retention heading on succeeded/closed/failed campaigns", async () => {
    installRelatedAnonHandler("succeeded")

    const doc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    const section = doc.querySelector("section#chien-dich-lien-quan")
    expect(section).not.toBeNull()
    expect(section?.querySelector("h2")?.textContent).toBe("Các chiến dịch đang gây quỹ khác")
    expect(section?.textContent).toContain("Chiến dịch này không còn nhận ủng hộ.")
  })

  it("suppresses related campaigns in preview mode (unpublished draft and ?preview=1) and on halted/stopped campaigns", async () => {
    // 1) Explicit ?preview=1 on a live campaign
    installRelatedAnonHandler("live")
    const previewParamDoc = parseDoc(
      await renderPageHtml(
        await CampaignPage({
          params: Promise.resolve({ slug: SLUG }),
          searchParams: Promise.resolve({ preview: "1" }),
        })
      )
    )
    expect(previewParamDoc.querySelector("section#chien-dich-lien-quan")).toBeNull()
    expect(state.anonCalls.some((c) => c.target === "rpc:discover_campaigns")).toBe(false)

    // 2) Unpublished draft preview viewed by organizer
    state.anonCalls.length = 0
    state.userCalls.length = 0
    state.session = {
      user: { id: VIEWER, email: "org@dos.me", name: "Người tổ chức" },
      accessToken: "org-jwt",
    }
    state.anonHandler = () => ({ data: null })
    state.userHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("draft") }
      if (
        call.target === "campaign_milestones" ||
        call.target === "campaign_updates" ||
        call.target === "campaign_media"
      )
        return { data: [] }
      return undefined
    }
    const draftDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(draftDoc.querySelector("section#chien-dich-lien-quan")).toBeNull()
    expect(state.anonCalls.some((c) => c.target === "rpc:discover_campaigns")).toBe(false)
    expect(state.userCalls.some((c) => c.target === "rpc:discover_campaigns")).toBe(false)

    // 3) Halted (suspended / cancelled) viewed by staff
    for (const haltedStatus of ["suspended", "cancelled"] as const) {
      state.anonCalls.length = 0
      state.userCalls.length = 0
      state.userHandler = (call) => {
        if (call.target === "campaigns") return { data: campaignFixture(haltedStatus) }
        if (
          call.target === "campaign_milestones" ||
          call.target === "campaign_updates" ||
          call.target === "campaign_media"
        )
          return { data: [] }
        return undefined
      }
      const haltedDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
      expect(haltedDoc.querySelector("section#chien-dich-lien-quan")).toBeNull()
      expect(state.anonCalls.some((c) => c.target === "rpc:discover_campaigns")).toBe(false)
    }

    // 4) Succeeded campaign with payments_stopped_at set ONLY on public_campaigns (real PostgREST shape)
    state.session = null
    state.anonCalls.length = 0
    installRelatedAnonHandler("succeeded", "2026-12-01T00:00:00.000Z")
    const stoppedDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(stoppedDoc.querySelector("section#chien-dich-lien-quan")).toBeNull()
    expect(state.anonCalls.some((c) => c.target === "rpc:discover_campaigns")).toBe(false)

    // 5) Public campaign whose public_campaigns totals row is null -> fails closed without querying related campaigns
    state.anonCalls.length = 0
    const prevHandler = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "public_campaigns") return { data: null }
      return prevHandler(call)
    }
    const nullTotalsDoc = parseDoc(
      await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    )
    expect(nullTotalsDoc.querySelector("section#chien-dich-lien-quan")).toBeNull()
    expect(state.anonCalls.some((c) => c.target === "rpc:discover_campaigns")).toBe(false)
  })

  it("fails open and still renders the campaign page when related campaigns lookup errors", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:discover_campaigns") {
        return { error: { code: "57014", message: "related query timeout" } }
      }
      return baseAnon(call)
    }

    try {
      const doc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
      expect(doc.querySelector("h1")?.textContent).toBe("Xây trường Bản Mây")
      expect(doc.querySelector("section#chien-dich-lien-quan")).toBeNull()
    } finally {
      errorSpy.mockRestore()
    }
  })
})

describe("CampaignPage public corporate sponsor matching (DOS/Give#490)", () => {
  const ACTIVE_MATCH_ROW = {
    id: "77777777-7777-4777-8777-777777777771",
    campaign_id: CAMPAIGN,
    sponsor_name: "Công ty Cổ phần Ánh Dương",
    sponsor_tagline: "Cùng cộng đồng xây trường vùng cao",
    sponsor_website_url: "https://anhduong.vn/csr",
    sponsor_logo_url: "https://cdn.anhduong.vn/logo.png",
    ratio_num: 1,
    ratio_den: 1,
    match_cap_vnd: 50_000_000,
    starts_at: "2026-11-01T00:00:00.000Z",
    ends_at: "2099-12-31T23:59:59.000Z",
    status: "active",
    eligible_community_vnd: 20_000_000,
    matched_commitment_vnd: 20_000_000,
    remaining_cap_vnd: 30_000_000,
    verified_amount_vnd: null,
    eligible_at_fulfillment_vnd: null,
    fulfilled_at: null,
    settlement_booked_at: null,
  }

  it("renders SponsorMatchCard below TransparencySummaryBox, adds aside pill, and keeps raised totals untouched", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "public_campaigns") {
        return {
          data: {
            id: CAMPAIGN,
            type: "give",
            asset: "VND",
            goal_amount: 100_000_000,
            pledged_amount: 0,
            paid_amount: 25_000_000,
            disbursable_amount: 25_000_000,
            disbursed_amount: 0,
            refunded_amount: 0,
            unexplained_out_amount: 0,
            unexplained_out_count: 0,
            supporters_count: 15,
            other_in_amount: 0,
            refund_owed_amount: 0,
            backers_count: 0,
            payments_stopped_at: null,
            payments_stopped_note: null,
            own_transfer_amount: 0,
          },
        }
      }
      if (call.target === "rpc:campaign_transparency_summary") {
        return {
          data: [
            {
              campaign_id: CAMPAIGN,
              last_statement_at: "2026-11-20T09:00:00.000Z",
              matched_incoming_total: 25_000_000,
              disbursable_total: 25_000_000,
              disbursed_total: 0,
              refunded_total: 0,
              evidence_count: 0,
              unexplained_inbound_count: 0,
              unexplained_out_count: 0,
              has_impact_report: false,
              impact_report_published_at: null,
              milestone_rollups: [],
            },
          ],
        }
      }
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return { data: [ACTIVE_MATCH_ROW] }
      }
      return baseAnon(call)
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    // Called via anonymous dbAs() only, never service role
    expect(state.anonCalls.some((c) => c.target === "rpc:list_public_campaign_sponsor_matches")).toBe(true)
    expect(state.serviceCalls.some((c) => c.target === "rpc:list_public_campaign_sponsor_matches")).toBe(false)

    // Card sits right below TransparencySummaryBox and above TabNav
    const transparencyIdx = html.indexOf("data-transparency-summary")
    const sponsorIdx = html.indexOf('id="tai-tro-doi-ung"')
    const tabNavIdx = html.indexOf('aria-label="Nội dung chiến dịch"')
    expect(transparencyIdx).toBeGreaterThan(-1)
    expect(sponsorIdx).toBeGreaterThan(transparencyIdx)
    expect(tabNavIdx).toBeGreaterThan(sponsorIdx)

    // Sticky aside pill links to #tai-tro-doi-ung and shows remaining cap
    const pill = doc.querySelector("[data-sponsor-match-pill]")
    expect(pill?.getAttribute("href")).toBe("#tai-tro-doi-ung")
    expect(pill?.textContent).toContain("Đang có tài trợ đối ứng 1:1")
    expect(pill?.textContent).toContain("30.000.000")

    // Primary community raised total (25M, 25%) is NOT inflated by sponsor match (20M/50M)
    const fundingBox = doc.querySelector('section[aria-label="Ủng hộ chiến dịch"]')!
    expect(fundingBox.textContent).toContain("25.000.000")
    expect(fundingBox.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("25")
  })

  it("formats non-1:1 sponsor-match ratios dynamically in the Funding Box pill (DOS/Give#1039)", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return {
          data: [
            {
              ...ACTIVE_MATCH_ROW,
              ratio_num: 2,
              ratio_den: 1,
              remaining_cap_vnd: 40_000_000,
            },
          ],
        }
      }
      return baseAnon(call)
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)
    const pill = doc.querySelector("[data-sponsor-match-pill]")
    expect(pill).not.toBeNull()
    expect(pill?.textContent).toContain("Đang có tài trợ đối ứng 2:1")
    expect(pill?.textContent).not.toContain("1:1")
    expect(pill?.textContent).toContain("40.000.000")
  })

  it("skips sponsor matching on back campaigns and unpublished previews, and degrades cleanly on RPC error", async () => {
    const baseAnon = state.anonHandler

    // Back campaign -> never queries sponsor matches
    state.anonCalls.length = 0
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: { ...campaignFixture("live"), type: "back" } }
      return baseAnon(call)
    }
    const backHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(backHtml).not.toContain('id="tai-tro-doi-ung"')
    expect(state.anonCalls.some((c) => c.target === "rpc:list_public_campaign_sponsor_matches")).toBe(false)

    // RPC error on live give campaign -> degrades cleanly
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      state.anonHandler = (call) => {
        if (call.target === "rpc:list_public_campaign_sponsor_matches") {
          return { error: { code: "57014", message: "timeout" } }
        }
        return baseAnon(call)
      }
      const fallbackHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      expect(fallbackHtml).toContain("Xây trường Bản Mây")
      expect(fallbackHtml).not.toContain('id="tai-tro-doi-ung"')
      expect(fallbackHtml).not.toContain("data-sponsor-match-pill")
    } finally {
      errorSpy.mockRestore()
    }
  })

  it("hides MobileActionBar in print stylesheets via print:hidden (DOS/Give#751)", async () => {
    state.serviceHandler = (call) => {
      if (call.target === "rpc:payment_account") {
        return {
          data: {
            channel: "statement_import",
            bank_bin: "970436",
            account_number: "0123456789",
            account_name: "QUY BAN MAY",
          },
        }
      }
      return undefined
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)
    const actionBar = doc.querySelector("[data-action-bar]")
    expect(actionBar).not.toBeNull()
    expect(actionBar?.className.split(/\s+/)).toEqual(expect.arrayContaining(["sticky", "lg:hidden", "print:hidden"]))
  })
})

function parseStreamedDoc(html: string) {
  const doc = new Window().document
  doc.documentElement.innerHTML = html.replace(/^<!DOCTYPE html>/i, "")
  return doc
}

function startStreamingRender(node: ReactNode) {
  const chunks: Buffer[] = []
  const readHtml = () => Buffer.concat(chunks).toString("utf8")
  let resolveShell!: (shellHtml: string) => void
  let rejectShell!: (error: unknown) => void
  const shellReady = new Promise<string>((resolve, reject) => {
    resolveShell = resolve
    rejectShell = reject
  })
  const sink = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      callback()
    },
  })
  let settled = false
  const bodyNode = createElement("body", null, node)
  const documentNode = createElement("html", { lang: "vi" }, createElement("head"), bodyNode)
  const allReady = new Promise<string>((resolve, reject) => {
    const stream = renderToPipeableStream(documentNode, {
      onShellReady() {
        stream.pipe(sink)
        resolveShell(readHtml())
      },
      onShellError(error) {
        settled = true
        rejectShell(error)
        reject(error)
      },
      onError(error) {
        if (!settled) {
          settled = true
          stream.abort()
          rejectShell(error)
          reject(error)
        }
      },
    })
    sink.on("finish", () => {
      if (!settled) {
        settled = true
        resolve(readHtml())
      }
    })
    sink.on("error", (error) => {
      if (!settled) {
        settled = true
        reject(error)
      }
    })
  })
  return { shellReady, allReady }
}

describe("CampaignPage Wave 2A Suspense streaming & shimmer skeletons (DOS/Give#758)", () => {
  const REL_STREAM = "75800000-0000-4000-8000-000000000001"
  const MILESTONE_STREAM = "75800000-0000-4000-8000-000000000002"
  const UPDATE_STREAM = "75800000-0000-4000-8000-000000000003"
  const WISH_STREAM = "75800000-0000-4000-8000-000000000004"
  const COMMENT_STREAM = "75800000-0000-4000-8000-000000000005"
  const STATEMENT_STREAM = "75800000-0000-4000-8000-000000000006"

  const SECONDARY_TARGETS = new Set([
    "public_statement",
    "public_account_changes",
    "rpc:campaign_transparency_summary",
    "campaign_impact_reports",
    "campaign_faqs",
    "rpc:list_campaign_updates_for_viewer",
    "rpc:campaign_ambassador_leaderboard",
    "rpc:list_campaign_public_team",
    "rpc:list_campaign_wishes",
    "rpc:list_campaign_comments",
    "rpc:discover_campaigns",
  ])

  function installStreamingFixtures() {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        const hasSlugEq = call.ops.some(([name, col]) => name === "eq" && col === "slug")
        if (hasSlugEq) return { data: campaignFixture("live") }
        return {
          data: [
            {
              id: REL_STREAM,
              slug: "thu-vien-ban-hoa",
              type: "give",
              funding_model: "flexible",
              category_id: "cat-1",
              title: "Thư viện Bản Hoa",
              summary: "Sách mới cho vùng cao.",
              asset: "VND",
              goal_amount: 80_000_000,
              starts_at: null,
              ends_at: "2099-12-31T00:00:00.000Z",
              status: "live",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              approved_at: "2026-12-05T00:00:00.000Z",
              created_at: "2026-12-01T00:00:00.000Z",
              cover: null,
            },
          ],
        }
      }
      if (call.target === "public_campaigns") {
        const hasIn = call.ops.some(([name]) => name === "in")
        if (hasIn) {
          return {
            data: [
              {
                id: REL_STREAM,
                type: "give",
                asset: "VND",
                goal_amount: 80_000_000,
                paid_amount: 20_000_000,
                other_in_amount: 0,
                supporters_count: 9,
                pledged_amount: 0,
                backers_count: 0,
                disbursable_amount: 20_000_000,
                disbursed_amount: 0,
                refunded_amount: 0,
                unexplained_out_amount: 0,
                unexplained_out_count: 0,
                refund_owed_amount: 0,
                payments_stopped_at: null,
                payments_stopped_note: null,
                own_transfer_amount: 0,
              },
            ],
          }
        }
        return {
          data: {
            id: CAMPAIGN,
            type: "give",
            asset: "VND",
            goal_amount: 100_000_000,
            paid_amount: 45_000_000,
            other_in_amount: 0,
            supporters_count: 128,
            pledged_amount: 0,
            backers_count: 0,
            disbursable_amount: 45_000_000,
            disbursed_amount: 15_000_000,
            refunded_amount: 0,
            unexplained_out_amount: 0,
            unexplained_out_count: 0,
            refund_owed_amount: 0,
            payments_stopped_at: null,
            payments_stopped_note: null,
            own_transfer_amount: 0,
          },
        }
      }
      if (call.target === "campaign_milestones") {
        return {
          data: [
            {
              id: MILESTONE_STREAM,
              title: "Mốc 1: Khởi công nền móng",
              description: "Đổ bê tông móng lớp học.",
              target_amount: 40_000_000,
              sort_order: 1,
            },
          ],
        }
      }
      if (call.target === "public_statement") {
        return {
          data: [
            {
              id: STATEMENT_STREAM,
              direction: "in",
              asset: "VND",
              amount: 500_000,
              booked_at: "2026-12-15T09:00:00.000Z",
              booked_date_only: false,
              after_close: false,
              matched: true,
              counterparty_account_masked: null,
              explained: null,
              purpose: null,
              category: null,
              recipient: null,
              is_refund: null,
              explained_at: null,
              donor_name: "Minh Anh",
              donor_anonymous: false,
              in_explanation: null,
              in_explained_at: null,
              own_transfer_id: null,
              own_transfer_at: null,
              own_transfer_label: null,
              return_of: null,
              returned_by: null,
              returned_at: null,
              return_bank_fee: null,
              milestone_id: null,
            },
          ],
          count: 1,
        }
      }
      if (call.target === "rpc:campaign_transparency_summary") {
        return {
          data: [
            {
              campaign_id: CAMPAIGN,
              last_statement_at: "2026-12-15T09:00:00Z",
              matched_incoming_total: 45_000_000,
              disbursable_total: 45_000_000,
              disbursed_total: 15_000_000,
              refunded_total: 0,
              evidence_count: 4,
              unexplained_inbound_count: 0,
              unexplained_out_count: 0,
              has_impact_report: false,
              impact_report_published_at: null,
              milestone_rollups: [],
            },
          ],
        }
      }
      if (call.target === "campaign_faqs") {
        return {
          data: [
            {
              id: "faq-stream-1",
              campaign_id: CAMPAIGN,
              question: "Tiền giải ngân thế nào?",
              answer: "Giải ngân trực tiếp kèm hóa đơn công khai.",
              position: 1,
              created_at: "2026-12-10T00:00:00Z",
              updated_at: "2026-12-10T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "rpc:list_campaign_updates_for_viewer") {
        return {
          data: [
            {
              id: UPDATE_STREAM,
              campaign_id: CAMPAIGN,
              title: "Tiến độ đợt 1 hoàn thành",
              body: "Đã tập kết vật liệu tại điểm trường.",
              visibility: "public",
              published_at: "2026-12-14T08:00:00.000Z",
              created_at: "2026-12-14T07:30:00.000Z",
              locked: false,
            },
          ],
        }
      }
      if (call.target === "rpc:campaign_ambassador_leaderboard") {
        return {
          data: [
            {
              ref_code: "ab23cd45ef",
              display_name: "Đại Sứ Lan",
              matched_count: 4,
              matched_total_vnd: 2_000_000,
            },
          ],
        }
      }
      if (call.target === "rpc:list_campaign_wishes") {
        return {
          data: [
            {
              contribution_id: WISH_STREAM,
              display_name: "Trần Bình",
              is_anonymous: false,
              amount: 300_000,
              message: "Chúc các em nhỏ Bản Mây học thật tốt!",
              created_at: "2026-12-15T08:00:00.000Z",
              heart_count: 2,
              viewer_hearted: false,
              total_count: 1,
            },
          ],
        }
      }
      if (call.target === "rpc:list_campaign_comments") {
        return {
          data: [
            {
              id: COMMENT_STREAM,
              campaign_id: CAMPAIGN,
              parent_id: null,
              body: "Sao kê chiến dịch rất minh bạch!",
              status: "visible",
              author_display_name: "Hoàng Nam",
              author_avatar_url: null,
              is_organizer: false,
              is_author: false,
              created_at: "2026-12-15T07:00:00.000Z",
              edited_at: null,
              hidden_role: null,
              hidden_reason: null,
              hidden_at: null,
              hidden_by_display_name: null,
              total_top_level_count: 1,
            },
          ],
        }
      }
      if (call.target === "rpc:discover_campaigns") {
        return { data: [{ campaign_id: CAMPAIGN }, { campaign_id: REL_STREAM }] }
      }
      if (call.target === "rpc:public_campaign_organizers") {
        return {
          data: [
            {
              campaign_id: REL_STREAM,
              display_name: "Quỹ Hoa Rừng",
              kind: "organization",
              verification_status: "verified",
              handle: "quy-hoa-rung",
            },
          ],
        }
      }
      return baseAnon(call)
    }
    state.serviceHandler = (call) => {
      if (call.target === "rpc:payment_account") {
        return {
          data: {
            channel: "statement_import",
            bank_bin: "970436",
            account_number: "0123456789",
            account_name: "QUY BAN MAY",
          },
        }
      }
      return undefined
    }
  }

  it("flushes the above-the-fold hero, funding CTA, and semantic shimmer skeletons onShellReady before secondary queries resolve", async () => {
    installStreamingFixtures()

    let releaseSecondary!: () => void
    const secondaryGate = new Promise<void>((resolve) => {
      releaseSecondary = resolve
    })
    state.queryGate = (target) => (SECONDARY_TARGETS.has(target) ? secondaryGate : null)

    // CampaignPage resolves immediately without waiting on any secondary DB read.
    const page = await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })
    expect(state.anonCalls.some((c) => SECONDARY_TARGETS.has(c.target))).toBe(false)

    const { shellReady, allReady } = startStreamingRender(page)
    const shellHtml = await shellReady
    const shellDoc = parseStreamedDoc(shellHtml)

    // Above-the-fold critical data is immediately present in the initial shell.
    expect(shellDoc.querySelector("h1")?.textContent).toBe("Xây trường Bản Mây")
    expect(shellDoc.querySelector('header [aria-label="Đã xác minh"]')).not.toBeNull()
    expect(shellDoc.querySelector("header")?.textContent).toContain("Quỹ Bản Mây")
    const fundingBox = shellDoc.querySelector('section[aria-label="Ủng hộ chiến dịch"]')
    expect(fundingBox?.textContent).toContain("45.000.000")
    expect(fundingBox?.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("45")
    expect(fundingBox?.querySelector('a[href="#ung-ho"]')?.textContent).toBe("Ủng hộ")
    expect(shellDoc.querySelector("section#ung-ho")).not.toBeNull()
    expect(shellDoc.querySelector('script[type="application/ld+json"]')?.textContent).toContain("BreadcrumbList")
    expect(shellDoc.querySelector("[data-action-bar]")?.className).toContain("print:hidden")

    // Every deferred below-the-fold boundary renders Wave 1A semantic shimmer Skeleton fallbacks.
    for (const slot of [
      "campaign-supporters-skeleton",
      "campaign-transparency-skeleton",
      "campaign-tabs-skeleton",
      "campaign-milestones-skeleton",
      "campaign-faq-skeleton",
      "campaign-statement-skeleton",
      "campaign-community-skeleton",
      "campaign-updates-skeleton",
      "campaign-wishes-skeleton",
      "campaign-comments-skeleton",
      "campaign-related-skeleton",
    ]) {
      expect(shellDoc.querySelector(`[data-slot="${slot}"]`), `missing skeleton slot ${slot}`).not.toBeNull()
    }
    const skeletons = [...shellDoc.querySelectorAll('[data-slot="skeleton"]')]
    expect(skeletons.length).toBeGreaterThan(10)
    for (const el of skeletons) {
      expect(el.className).toContain("bg-surface")
      expect(el.className).toContain("animate-shimmer")
      expect(el.className).toContain("motion-reduce:animate-none")
      expect(el.className).not.toMatch(/\b(gray|slate|zinc|neutral|stone|emerald)-\d+\b/)
    }

    // Secondary below-the-fold records have not resolved yet.
    expect(shellHtml).not.toContain("Chúc các em nhỏ Bản Mây học thật tốt!")
    expect(shellHtml).not.toContain("Sao kê chiến dịch rất minh bạch!")
    expect(shellHtml).not.toContain("Thư viện Bản Hoa")
    expect(shellHtml).not.toContain("Đại Sứ Lan")

    // Releasing the secondary queries streams the full below-the-fold sections cleanly.
    releaseSecondary()
    const fullHtml = await allReady
    expect(fullHtml).toContain("Chúc các em nhỏ Bản Mây học thật tốt!")
    expect(fullHtml).toContain("Sao kê chiến dịch rất minh bạch!")
    expect(fullHtml).toContain("Thư viện Bản Hoa")
    expect(fullHtml).toContain("Đại Sứ Lan")
    expect(fullHtml).toContain("Tiền giải ngân thế nào?")
    expect(fullHtml).toContain("FAQPage")
    expect(fullHtml).toContain("Tiến độ đợt 1 hoàn thành")
    expect(fullHtml).toContain("Tóm tắt minh bạch sao kê")
    expect(fullHtml).toContain("Minh Anh")
  })

  it("never serializes session.accessToken into streamed HTML chunks for signed-in viewers", async () => {
    installStreamingFixtures()
    const secretJwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.wave2a-secret-access-token"
    state.session = {
      user: { id: VIEWER, email: "donor@dos.me", name: "Người Ủng Hộ" },
      accessToken: secretJwt,
    }
    state.userHandler = (call) => {
      if (call.target === "rpc:managed_campaigns") return { data: { organizer_id: OTHER } }
      if (call.target === "rpc:list_campaign_wishes" || call.target === "rpc:list_campaign_comments") {
        return { data: [] }
      }
      if (call.target === "rpc:list_campaign_updates_for_viewer") return { data: [] }
      return { data: [] }
    }

    const page = await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })
    const { allReady } = startStreamingRender(page)
    const fullHtml = await allReady
    expect(fullHtml).not.toContain(secretJwt)
    expect(fullHtml).not.toContain("wave2a-secret-access-token")
  })

  it("degrades updates cleanly without rejecting streamed HTML when updates RPC fails", async () => {
    installStreamingFixtures()
    const baseStreamingAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_campaign_updates_for_viewer") {
        return { error: { code: "57014", message: "canceling statement due to statement timeout" } }
      }
      return baseStreamingAnon(call)
    }

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const page = await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })
      const { shellReady, allReady } = startStreamingRender(page)

      const shellDoc = parseStreamedDoc(await shellReady)
      expect(shellDoc.querySelector("h1")?.textContent).toBe("Xây trường Bản Mây")
      expect(shellDoc.querySelector("section#ung-ho")).not.toBeNull()

      const fullHtml = await allReady
      const fullDoc = parseStreamedDoc(fullHtml)
      expect(fullDoc.querySelector("h1")?.textContent).toBe("Xây trường Bản Mây")
      expect(fullDoc.querySelector("section#ung-ho")).not.toBeNull()
      expect(fullDoc.querySelector("section#cap-nhat")).not.toBeNull()
      expect(fullHtml).toContain("Chúc các em nhỏ Bản Mây học thật tốt!")
      expect(errorSpy).toHaveBeenCalledWith(
        "campaign page: updates lookup failed",
        expect.objectContaining({ code: "57014" })
      )
    } finally {
      errorSpy.mockRestore()
    }
  })

  it("omits CampaignImpactReportSection above #sao-ke on active live campaigns and streams a sized skeleton on ended statuses (DOS/Give#778)", async () => {
    installStreamingFixtures()

    // Active live campaign: zero impact-report Suspense boundary above #sao-ke.
    const livePage = await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })
    const liveShellDoc = parseStreamedDoc(await startStreamingRender(livePage).shellReady)
    expect(liveShellDoc.querySelector('[data-slot="campaign-impact-report-skeleton"]')).toBeNull()

    // Ended succeeded campaign: streams sized shimmer skeleton instead of fallback={null}, then resolves report.
    const baseStreamingAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        const hasSlugEq = call.ops.some(([name, col]) => name === "eq" && col === "slug")
        if (hasSlugEq) return { data: campaignFixture("succeeded") }
      }
      if (call.target === "campaign_impact_reports") {
        return {
          data: {
            campaign_id: CAMPAIGN,
            summary: "Đã hoàn thành bàn giao điểm trường.",
            highlights: [{ label: "Lớp học", value: "3 phòng" }],
            published_at: "2026-12-15T00:00:00Z",
            created_at: "2026-12-14T00:00:00Z",
            updated_at: "2026-12-15T00:00:00Z",
          },
        }
      }
      return baseStreamingAnon(call)
    }

    let releaseSecondary!: () => void
    const secondaryGate = new Promise<void>((resolve) => {
      releaseSecondary = resolve
    })
    state.queryGate = (target) => (SECONDARY_TARGETS.has(target) ? secondaryGate : null)

    const endedPage = await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })
    const { shellReady, allReady } = startStreamingRender(endedPage)
    const endedShellDoc = parseStreamedDoc(await shellReady)
    expect(endedShellDoc.querySelector('[data-slot="campaign-impact-report-skeleton"]')).not.toBeNull()

    releaseSecondary()
    const endedFullHtml = await allReady
    expect(endedFullHtml).toContain('id="bao-cao-tong-ket"')
    expect(endedFullHtml).toContain("3 phòng")
  })
})

describe("CampaignPage ?amount= prefill & sponsor match DonateForm bridge (DOS/Give#796)", () => {
  const ACTIVE_MATCH = {
    id: "79600000-0000-4000-8000-000000000001",
    campaign_id: CAMPAIGN,
    sponsor_name: "Công ty Cổ phần Ánh Dương",
    sponsor_tagline: "Đồng hành cùng trẻ em vùng cao",
    sponsor_website_url: "https://anhduong.vn",
    sponsor_logo_url: null,
    ratio_num: 1,
    ratio_den: 1,
    match_cap_vnd: 50_000_000,
    starts_at: "2026-11-01T00:00:00.000Z",
    ends_at: "2099-12-31T00:00:00.000Z",
    status: "active",
    eligible_community_vnd: 10_000_000,
    matched_commitment_vnd: 10_000_000,
    remaining_cap_vnd: 40_000_000,
    verified_amount_vnd: null,
    eligible_at_fulfillment_vnd: null,
    fulfilled_at: null,
    settlement_booked_at: null,
  }

  beforeEach(() => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return { data: [ACTIVE_MATCH] }
      }
      if (call.target === "campaign_milestones") {
        return {
          data: [
            {
              id: "79600000-0000-4000-8000-000000000002",
              campaign_id: CAMPAIGN,
              title: "Hoàn thành mái trường",
              description: "Lợp mái tôn chống nóng.",
              target_amount: 10_500_000,
              unlock_note: "Bắt đầu nghiệm thu mái.",
              sort_order: 1,
            },
          ],
        }
      }
      return baseAnon(call)
    }
    state.serviceHandler = (call) => {
      if (call.target === "rpc:payment_account") {
        return {
          data: {
            channel: "statement_import",
            bank_bin: "970436",
            account_number: "0123456789",
            account_name: "QUY BAN MAY",
          },
        }
      }
      return undefined
    }
  })

  it("prefills DonateForm and renders SSR 1:1 sponsor match & milestone preview when ?amount= is valid", async () => {
    const html = await renderPageHtml(
      await CampaignPage({
        params: Promise.resolve({ slug: SLUG }),
        searchParams: Promise.resolve({ amount: "250000" }),
      })
    )
    const doc = parseDoc(html)

    // SponsorMatchCard default calculator preset (200.000 ₫) links directly to ?amount=200000#ung-ho
    const calcCta = doc.querySelector("[data-sponsor-match-calculator] a")
    expect(calcCta?.getAttribute("href")).toBe("?amount=200000#ung-ho")

    const donateSection = doc.querySelector("section#ung-ho")!
    expect(donateSection).not.toBeNull()
    const amountInput = donateSection.querySelector("input#donate-amount")!
    expect(amountInput.getAttribute("value")).toBe("250.000")

    // Live impact preview strip renders above submit button with +250.000 ₫ match and milestone progress
    const previewStrip = donateSection.querySelector("[data-donate-impact-preview]")!
    expect(previewStrip.getAttribute("data-active")).toBe("true")
    const liveParagraph = previewStrip.querySelector('p[aria-live="polite"]')!
    expect(liveParagraph.textContent).toContain("+250.000")
    expect(liveParagraph.textContent).toContain("500.000")
    expect(liveParagraph.textContent).toContain("Hoàn thành mái trường")

    // Unreached milestone unlock_note is never leaked into DonateForm client props or SSR preview
    expect(donateSection.innerHTML).not.toContain("Bắt đầu nghiệm thu mái.")
  })

  it("omits 1:1 match chips, calculator, and DonateForm preview when round is expired or not yet started, while keeping exact ends_at and open secondary rounds active (DOS/Give#1410)", async () => {
    const startsAt = "2026-01-01T00:00:00.000Z"
    const endsAt = "2026-01-31T23:59:59.000Z"
    const endsAtMs = Date.parse(endsAt)
    const boundedMatch = {
      ...ACTIVE_MATCH,
      id: "14100000-0000-4000-8000-000000000001",
      starts_at: startsAt,
      ends_at: endsAt,
      remaining_cap_vnd: 40_000_000,
    }
    const baseAnon = state.anonHandler

    vi.useFakeTimers()
    try {
      // 1. After ends_at -> NO pills, NO calculator, NO DonateForm match preview, neutral expired badge
      vi.setSystemTime(new Date(endsAtMs + 1))
      state.anonHandler = (call) => {
        if (call.target === "rpc:list_public_campaign_sponsor_matches") return { data: [boundedMatch] }
        return baseAnon(call)
      }
      const expiredHtml = await renderPageHtml(
        await CampaignPage({
          params: Promise.resolve({ slug: SLUG }),
          searchParams: Promise.resolve({ amount: "250000" }),
        })
      )
      const expiredDoc = parseDoc(expiredHtml)
      expect(expiredDoc.querySelector("[data-sponsor-match-pill]")).toBeNull()
      expect(expiredDoc.querySelector("[data-mobile-sponsor-pill]")).toBeNull()
      expect(expiredDoc.querySelector("[data-sponsor-match-calculator]")).toBeNull()
      expect(expiredDoc.querySelector("[data-sponsor-status-badge]")?.textContent?.trim()).toBe(
        "Đã hết thời gian đối ứng"
      )
      expect(expiredHtml).not.toContain("Ủng hộ ngay để kích hoạt đối ứng")
      expect(expiredDoc.querySelector("section#ung-ho [data-donate-impact-preview]")?.textContent ?? "").not.toContain(
        "đối ứng"
      )

      // 2. Before starts_at -> NO pills, NO calculator, NO DonateForm match preview, "Sắp mở đối ứng" badge
      vi.setSystemTime(new Date(Date.parse(startsAt) - 1))
      const notStartedHtml = await renderPageHtml(
        await CampaignPage({
          params: Promise.resolve({ slug: SLUG }),
          searchParams: Promise.resolve({ amount: "250000" }),
        })
      )
      const notStartedDoc = parseDoc(notStartedHtml)
      expect(notStartedDoc.querySelector("[data-sponsor-match-pill]")).toBeNull()
      expect(notStartedDoc.querySelector("[data-mobile-sponsor-pill]")).toBeNull()
      expect(notStartedDoc.querySelector("[data-sponsor-match-calculator]")).toBeNull()
      expect(notStartedDoc.querySelector("[data-sponsor-status-badge]")?.textContent?.trim()).toBe("Sắp mở đối ứng")
      expect(
        notStartedDoc.querySelector("section#ung-ho [data-donate-impact-preview]")?.textContent ?? ""
      ).not.toContain("đối ứng")

      // 3. Exactly at ends_at -> STILL open everywhere (matching SQL <= p_ends_at)
      vi.setSystemTime(new Date(endsAtMs))
      const exactEndHtml = await renderPageHtml(
        await CampaignPage({
          params: Promise.resolve({ slug: SLUG }),
          searchParams: Promise.resolve({ amount: "250000" }),
        })
      )
      const exactEndDoc = parseDoc(exactEndHtml)
      expect(exactEndDoc.querySelector("[data-sponsor-match-pill]")).not.toBeNull()
      expect(exactEndDoc.querySelector("[data-mobile-sponsor-pill]")).not.toBeNull()
      expect(exactEndDoc.querySelector("[data-sponsor-match-calculator]")).not.toBeNull()
      expect(exactEndDoc.querySelector("section#ung-ho [data-donate-impact-preview]")?.textContent).toContain(
        "+250.000"
      )

      // 4. 1 expired + 1 open -> open round is chosen as primary for pills, card, and DonateForm
      vi.setSystemTime(new Date("2026-02-05T00:00:00.000Z"))
      const openSecondMatch = {
        ...ACTIVE_MATCH,
        id: "14100000-0000-4000-8000-000000000002",
        sponsor_name: "Tập đoàn Đối Ứng Thứ Hai",
        ratio_num: 2,
        ratio_den: 1,
        starts_at: "2026-02-01T00:00:00.000Z",
        ends_at: "2026-02-28T23:59:59.000Z",
        remaining_cap_vnd: 15_000_000,
      }
      state.anonHandler = (call) => {
        if (call.target === "rpc:list_public_campaign_sponsor_matches") {
          return { data: [boundedMatch, openSecondMatch] }
        }
        return baseAnon(call)
      }
      const mixedHtml = await renderPageHtml(
        await CampaignPage({
          params: Promise.resolve({ slug: SLUG }),
          searchParams: Promise.resolve({ amount: "250000" }),
        })
      )
      const mixedDoc = parseDoc(mixedHtml)
      expect(mixedDoc.querySelector("[data-sponsor-match-pill]")?.textContent).toContain("15.000.000")
      expect(mixedDoc.querySelector("#sponsor-match-heading")?.textContent?.trim()).toBe("Tập đoàn Đối Ứng Thứ Hai")
      const mixedPreview = mixedDoc.querySelector("section#ung-ho [data-donate-impact-preview]")?.textContent ?? ""
      expect(mixedPreview).toContain("+500.000")
      expect(mixedPreview).toContain("đối ứng 2:1")
    } finally {
      vi.useRealTimers()
    }
  })

  it("ignores malformed or out-of-bounds ?amount= query parameters cleanly", async () => {
    for (const invalidAmount of ["5000", "10000000000000", "-200000", "200.000", ["200000", "300000"]]) {
      const html = await renderPageHtml(
        await CampaignPage({
          params: Promise.resolve({ slug: SLUG }),
          searchParams: Promise.resolve({ amount: invalidAmount }),
        })
      )
      const doc = parseDoc(html)
      const donateSection = doc.querySelector("section#ung-ho")!
      const amountInput = donateSection.querySelector("input#donate-amount")!
      expect(amountInput.getAttribute("value")).toBe("")
      expect(donateSection.querySelector("[data-donate-impact-preview]")?.getAttribute("data-active")).toBeNull()
    }
  })
})

describe("CampaignPage realtime (<60s) reconciliation badge (DOS/Give#879)", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  function setupTransparencySummary() {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:campaign_transparency_summary") {
        return {
          data: [
            {
              campaign_id: CAMPAIGN,
              last_statement_at: "2026-11-20T08:00:00Z",
              matched_incoming_total: 10_000_000,
              disbursable_total: 10_000_000,
              disbursed_total: 5_000_000,
              refunded_total: 0,
              evidence_count: 6,
              unexplained_inbound_count: 0,
              unexplained_out_count: 0,
              has_impact_report: false,
              impact_report_published_at: null,
              milestone_rollups: [],
            },
          ],
        }
      }
      return baseAnon(call)
    }
  }

  it("derives realtime badge directly from paymentAccount().tingee_link_mode with zero extra DB calls and zero PII leakage", async () => {
    setupTransparencySummary()
    vi.stubEnv("TINGEE_CLIENT_ID", "client-test")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-test")
    state.serviceHandler = (call) => {
      if (call.target === "rpc:payment_account") {
        return {
          data: {
            channel: "bank",
            bank_bin: "970416",
            account_number: "9988776655",
            account_name: "QUY BAN MAY",
            tingee_va_account_number: "VA9988776655",
            tingee_link_mode: "va",
          },
        }
      }
      return undefined
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)
    const box = doc.querySelector("[data-transparency-summary]")
    expect(box).not.toBeNull()
    expect(box?.querySelector("[data-realtime-reconcile-badge]")?.textContent).toBe("Đối soát tự động <60 giây")
    expect(box?.querySelector('button[data-slot="infotip-trigger"]')).not.toBeNull()
    expect(box?.textContent).toContain("trong vòng 60 giây, tiền vẫn đi thẳng vào tài khoản ngân hàng của chiến dịch.")
    // Zero extra DB calls: only rpc:payment_account ran on service client
    expect(state.serviceCalls.map((c) => c.target)).toEqual(["rpc:payment_account"])
    // Zero PII or raw account numbers inside TransparencySummaryBox
    expect(box?.innerHTML).not.toContain("9988776655")
    expect(box?.innerHTML).not.toContain("VA9988776655")
  })

  it("hides realtime badge in Safe Mode (!isTingeeConfigured()) and when account has no tingee_link_mode", async () => {
    setupTransparencySummary()
    state.serviceHandler = (call) => {
      if (call.target === "rpc:payment_account") {
        return {
          data: {
            channel: "bank",
            bank_bin: "970416",
            account_number: "9988776655",
            account_name: "QUY BAN MAY",
            tingee_link_mode: "real_account",
          },
        }
      }
      return undefined
    }

    // Safe Mode: Tingee env unset -> badge hidden even if payment_account carries tingee_link_mode
    vi.stubEnv("TINGEE_CLIENT_ID", "")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "")
    const safeHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(safeHtml).not.toContain("Đối soát tự động")

    // Tingee configured, but unlinked account -> badge hidden
    vi.stubEnv("TINGEE_CLIENT_ID", "client-test")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-test")
    state.serviceHandler = (call) => {
      if (call.target === "rpc:payment_account") {
        return {
          data: {
            channel: "bank",
            bank_bin: "970436",
            account_number: "0123456789",
            account_name: "QUY BAN MAY",
            tingee_link_mode: null,
          },
        }
      }
      return undefined
    }
    const unlinkedHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(unlinkedHtml).not.toContain("Đối soát tự động")
  })

  it("enforces TINGEE_ENABLED_BANKS BIN filtering and trims account.bank_bin fail-closed (DOS/Give#943)", async () => {
    setupTransparencySummary()
    vi.stubEnv("TINGEE_CLIENT_ID", "client-test")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-test")
    vi.stubEnv("TINGEE_ENABLED_BANKS", "970416")

    const renderWithAccount = async (bankBin: string, linkMode: "va" | "real_account" = "va") => {
      state.serviceCalls.length = 0
      state.serviceHandler = (call) => {
        if (call.target === "rpc:payment_account") {
          return {
            data: {
              channel: "bank",
              bank_bin: bankBin,
              account_number: "9988776655",
              account_name: "QUY BAN MAY",
              tingee_va_account_number: linkMode === "va" ? "VA9988776655" : null,
              tingee_link_mode: linkMode,
            },
          }
        }
        return undefined
      }
      const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      expect(state.serviceCalls.map((c) => c.target)).toEqual(["rpc:payment_account"])
      return parseDoc(html)
    }

    // Enabled BIN with surrounding whitespace -> trimmed & shows <60s badge with zero extra DB calls
    const trimmedDoc = await renderWithAccount(" 970416 ", "va")
    expect(trimmedDoc.querySelector("[data-realtime-reconcile-badge]")?.textContent).toBe("Đối soát tự động <60 giây")

    // BIN excluded from TINGEE_ENABLED_BANKS subset (MB 970422) -> fails closed even with active tingee_link_mode
    const excludedSubsetDoc = await renderWithAccount("970422", "va")
    expect(excludedSubsetDoc.querySelector("[data-realtime-reconcile-badge]")).toBeNull()
    expect(excludedSubsetDoc.body.textContent).not.toContain("Đối soát tự động")

    // Whitespace-only bank_bin -> fails closed
    const blankBinDoc = await renderWithAccount("   ", "va")
    expect(blankBinDoc.querySelector("[data-realtime-reconcile-badge]")).toBeNull()

    // Non-linkable bank (Techcombank 970407) even under default TINGEE_ENABLED_BANKS -> fails closed
    vi.stubEnv("TINGEE_ENABLED_BANKS", "")
    const techcombankDoc = await renderWithAccount("970407", "real_account")
    expect(techcombankDoc.querySelector("[data-realtime-reconcile-badge]")).toBeNull()
    expect(techcombankDoc.body.textContent).not.toContain("Đối soát tự động")
  })
})

describe("CampaignPage StretchGoalProgressCard (DOS/Give#895)", () => {
  function setupBackCampaign(overrides: Partial<PublicCampaign>, pledgedAmount: number) {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: {
            ...campaignFixture("live"),
            type: "back",
            funding_model: "all_or_nothing",
            beneficiary_name: null,
            beneficiary_relation: null,
            goal_amount: 100_000_000,
            stretch_goal_amount: 150_000_000,
            ...overrides,
          },
        }
      }
      if (call.target === "public_campaigns") {
        return {
          data: {
            campaign_id: CAMPAIGN,
            received_amount: 0,
            spent_amount: 0,
            refunded_amount: 0,
            supporters_count: 0,
            pledged_amount: pledgedAmount,
            paid_amount: 0,
            refund_owed_amount: 0,
            backers_count: 42,
            payments_stopped_at: null,
            payments_stopped_note: null,
            own_transfer_amount: 0,
          },
        }
      }
      if (call.target === "public_reward_tiers") return { data: [] }
      return baseAnon(call)
    }
  }

  it("renders pre-100% preview strip, 100%-stretch momentum card, and unlocked card for back campaigns", async () => {
    // 1. Pre-100% preview strip
    setupBackCampaign({ stretch_goal_amount: 150_000_000 }, 60_000_000)
    const previewDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    const previewCard = previewDoc.querySelector("[data-stretch-goal-card]")
    expect(previewCard?.getAttribute("data-stretch-goal-state")).toBe("preview")
    expect(previewCard?.textContent?.replace(/\u00a0/g, " ")).toContain(
      "Mục tiêu mở rộng: 150.000.000 ₫ — mở khóa sau khi đạt 100% mục tiêu gốc"
    )
    expect(previewCard?.querySelector('[role="progressbar"]')).toBeNull()

    // 2. At or above 100% base goal -> active momentum card
    setupBackCampaign({ stretch_goal_amount: 150_000_000 }, 120_000_000)
    const activeDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    const activeCard = activeDoc.querySelector("[data-stretch-goal-card]")
    expect(activeCard?.getAttribute("data-stretch-goal-state")).toBe("active")
    expect(activeCard?.querySelector("[data-stretch-goal-percent]")?.textContent?.trim()).toBe("40%")
    expect(activeCard?.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("40")
    expect(activeCard?.querySelector("[data-stretch-goal-remaining]")?.textContent?.replace(/\u00a0/g, " ")).toContain(
      "30.000.000 ₫"
    )

    // 3. At or above stretch goal -> reached card
    setupBackCampaign({ stretch_goal_amount: 150_000_000 }, 165_000_000)
    const reachedDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    const reachedCard = reachedDoc.querySelector("[data-stretch-goal-card]")
    expect(reachedCard?.getAttribute("data-stretch-goal-state")).toBe("reached")
    expect(reachedCard?.textContent).toContain("Đã vượt mục tiêu mở rộng")
    expect(reachedCard?.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("100")
  })

  it("omits StretchGoalProgressCard for give campaigns and for back campaigns without stretch_goal_amount > goal_amount", async () => {
    // 1. Give campaign (even if fixture carries a stretch_goal_amount) -> NEVER shown
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return { data: { ...campaignFixture("live"), type: "give", stretch_goal_amount: 150_000_000 } }
      }
      return baseAnon(call)
    }
    const giveDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(giveDoc.querySelector("[data-stretch-goal-card]")).toBeNull()
    expect(giveDoc.body.textContent).not.toContain("Mục tiêu mở rộng")

    // 2. Back campaign with stretch_goal_amount <= goal_amount -> omitted
    setupBackCampaign({ stretch_goal_amount: 100_000_000 }, 120_000_000)
    const equalDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(equalDoc.querySelector("[data-stretch-goal-card]")).toBeNull()

    // 3. Back campaign with null stretch_goal_amount -> omitted
    setupBackCampaign({ stretch_goal_amount: null }, 120_000_000)
    const nullDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(nullDoc.querySelector("[data-stretch-goal-card]")).toBeNull()

    // 4. Failed back campaigns omit stretch goal; unreached succeeded keeps static target text without future-tense card; surpassed succeeded keeps reached celebration
    setupBackCampaign({ status: "failed", stretch_goal_amount: 150_000_000 }, 60_000_000)
    const failedDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(failedDoc.querySelector("[data-stretch-goal-card]")).toBeNull()
    expect(failedDoc.body.textContent).not.toContain("Mục tiêu mở rộng")

    setupBackCampaign({ status: "succeeded", stretch_goal_amount: 150_000_000 }, 120_000_000)
    const unreachedEndedDoc = parseDoc(
      await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    )
    expect(unreachedEndedDoc.querySelector("[data-stretch-goal-card]")).toBeNull()
    expect(unreachedEndedDoc.body.textContent).toContain("Mục tiêu mở rộng")
    expect(unreachedEndedDoc.body.textContent).toContain("150.000.000")
    expect(unreachedEndedDoc.body.textContent).not.toContain("để đạt mục tiêu mở rộng")

    setupBackCampaign({ status: "succeeded", stretch_goal_amount: 150_000_000 }, 160_000_000)
    const reachedEndedDoc = parseDoc(
      await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    )
    expect(reachedEndedDoc.querySelector("[data-stretch-goal-card]")?.getAttribute("data-stretch-goal-state")).toBe(
      "reached"
    )
  })
})

describe("CampaignPage Kickstarter & GoFundMe layout upgrade (DOS/Give#986)", () => {
  it("renders desktop sticky Story TOC for stories with >= 2 headings and keeps short stories single-column", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: {
            ...campaignFixture("live"),
            story: [
              "## Mục tiêu chiến dịch",
              "Dựng 2 phòng học kiên cố.",
              "",
              "### Tiến độ dự kiến",
              "Hoàn thành trước mùa mưa.",
              "",
              "## Minh bạch sao kê",
              "Công khai toàn bộ chứng từ.",
            ].join("\n"),
          },
        }
      }
      return baseAnon(call)
    }

    const longDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    const tocNav = longDoc.querySelector('nav[aria-label="Mục lục câu chuyện"]')
    expect(tocNav).not.toBeNull()
    expect(longDoc.querySelector('[data-slot="story-with-toc"]')?.className).toContain(
      "lg:grid-cols-[200px_minmax(0,1fr)]"
    )
    expect(longDoc.getElementById("cau-chuyen-muc-tieu-chien-dich")?.className).toContain("scroll-mt-28")
    expect(longDoc.getElementById("cau-chuyen-tien-do-du-kien")?.className).toContain("scroll-mt-28")
    expect(longDoc.getElementById("cau-chuyen-minh-bach-sao-ke")?.className).toContain("scroll-mt-28")

    // Short story (< 2 headings) renders cleanly without an empty TOC column.
    state.anonHandler = baseAnon
    const shortDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(shortDoc.querySelector('nav[aria-label="Mục lục câu chuyện"]')).toBeNull()
    expect(shortDoc.querySelector('[data-slot="story-with-toc"]')).toBeNull()
  })

  it("renders sticky campaign TabNav with backdrop blur and includes 'Phần thưởng' tab on Back campaigns with tiers", async () => {
    const baseAnon = state.anonHandler
    const giveDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    const giveTabs = giveDoc.querySelector('nav[aria-label="Nội dung chiến dịch"]')!
    expect(giveTabs.className).toContain("sticky")
    expect(giveTabs.className).toContain("top-16")
    expect(giveTabs.className).toContain("z-20")
    expect(giveTabs.className).toContain("bg-bg/95")
    expect(giveTabs.className).toContain("backdrop-blur-sm")
    expect(giveTabs.querySelector('a[href="#reward-tiers"]')).toBeNull()

    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return { data: { ...campaignFixture("live"), type: "back", funding_model: "all_or_nothing" } }
      }
      if (call.target === "public_reward_tiers") {
        return {
          data: [
            {
              id: "tier-1",
              campaign_id: CAMPAIGN,
              title: "Gói Đồng Hành",
              description: "Sách ảnh kỷ niệm",
              min_amount: 200_000,
              quantity_limit: 50,
              quantity_claimed: 3,
              estimated_delivery: "2027-03-01",
              requires_shipping: false,
              shipping_note: null,
              sort_order: 1,
              is_early_bird: false,
              early_bird_ends_at: null,
            },
          ],
        }
      }
      return baseAnon(call)
    }

    const backDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    const rewardsTab = backDoc.querySelector('nav[aria-label="Nội dung chiến dịch"] a[href="#reward-tiers"]')
    expect(rewardsTab?.textContent).toContain("Phần thưởng")
    expect(rewardsTab?.textContent).toContain("(1)")
  })

  it("renders FundingRailSupporters in the sticky right rail when reconciled donations exist and omits it when empty or in preview", async () => {
    const baseAnon = state.anonHandler
    // Empty statement rows -> card omitted cleanly.
    const emptyDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(emptyDoc.querySelector('[data-slot="funding-rail-supporters"]')).toBeNull()

    // Populated reconciled donations -> renders card with Top ủng hộ & Xem tất cả while preserving anonymity.
    state.anonHandler = (call) => {
      if (call.target === "public_statement") {
        return {
          data: [
            {
              id: "tx-1",
              direction: "in",
              asset: "VND",
              amount: 2_500_000,
              booked_at: "2026-12-19T08:00:00Z",
              booked_date_only: false,
              after_close: false,
              matched: true,
              counterparty_account_masked: null,
              explained: null,
              purpose: null,
              category: null,
              recipient: null,
              is_refund: null,
              explained_at: null,
              donor_name: "HIDDEN DONOR NAME",
              donor_anonymous: true,
              in_explanation: null,
              in_explained_at: null,
              own_transfer_id: null,
              own_transfer_at: null,
              own_transfer_label: null,
              return_of: null,
              returned_by: null,
              returned_at: null,
              return_bank_fee: null,
            },
            {
              id: "tx-2",
              direction: "in",
              asset: "VND",
              amount: 500_000,
              booked_at: "2026-12-20T08:00:00Z",
              booked_date_only: false,
              after_close: false,
              matched: true,
              counterparty_account_masked: null,
              explained: null,
              purpose: null,
              category: null,
              recipient: null,
              is_refund: null,
              explained_at: null,
              donor_name: "Anh Tuấn",
              donor_anonymous: false,
              in_explanation: null,
              in_explained_at: null,
              own_transfer_id: null,
              own_transfer_at: null,
              own_transfer_label: null,
              return_of: null,
              returned_by: null,
              returned_at: null,
              return_bank_fee: null,
            },
          ],
          count: 2,
        }
      }
      return baseAnon(call)
    }

    const callsBeforePopulated = state.anonCalls.filter((c) => c.target === "public_statement").length
    const populatedHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const populatedDoc = parseDoc(populatedHtml)
    const rail = populatedDoc.querySelector('[data-slot="funding-rail-supporters"]')!
    expect(rail).not.toBeNull()
    expect(rail.textContent).toContain("Top ủng hộ")
    expect(rail.textContent).toContain("Xem tất cả")
    expect(rail.textContent).toContain("Anh Tuấn")
    expect(rail.textContent).toContain("Ẩn danh")
    expect(populatedHtml).not.toContain("HIDDEN DONOR NAME")

    // Single memoized public_statement query per request (no N+1 extra query for right rail).
    expect(state.anonCalls.filter((c) => c.target === "public_statement").length - callsBeforePopulated).toBe(1)

    // Unpublished draft preview suppresses the right-rail supporters card cleanly.
    state.session = {
      user: { id: VIEWER, email: "org@dos.me", name: "Người tổ chức" },
      accessToken: "org-jwt",
    }
    state.anonHandler = () => ({ data: null })
    state.userHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("draft") }
      if (
        call.target === "campaign_milestones" ||
        call.target === "campaign_updates" ||
        call.target === "campaign_media"
      ) {
        return { data: [] }
      }
      return undefined
    }
    const previewDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(previewDoc.querySelector('[data-slot="funding-rail-supporters"]')).toBeNull()
  })
})

describe("CampaignPage UX Wave 2A — minimal Funding Box, calm flow & 4-tab cap (DOS/Give#1032)", () => {
  it("strips the Funding Box down to primary CTA + unified Share button + Follow toggle, moves ReportCampaign to the story section, and removes duplicate verified text", async () => {
    state.serviceHandler = (call) =>
      call.target === "rpc:payment_account"
        ? {
            data: {
              channel: "statement_import",
              bank_bin: "970436",
              account_number: "0123456789",
              account_name: "QUY BAN MAY",
            },
          }
        : undefined

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    // Organizer attribution: single CheckIcon indicator with aria-label="Đã xác minh", zero duplicate "· Đã xác minh" text
    const header = doc.querySelector("article header")!
    expect(header.querySelector('[aria-label="Đã xác minh"]')).not.toBeNull()
    expect(header.textContent).not.toContain("· Đã xác minh")

    // Minimal Funding Box: 1 primary Ủng hộ CTA (href=#ung-ho) + Chia sẻ trigger + Theo dõi, no ReportCampaign or stacked share widgets
    const fundingBox = doc.querySelector('section[aria-label="Ủng hộ chiến dịch"]')!
    expect(fundingBox.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(fundingBox.querySelector('a[href="#ung-ho"]')?.textContent?.trim()).toBe("Ủng hộ")
    expect(fundingBox.querySelector("[data-campaign-share-trigger]")?.textContent?.trim()).toBe("Chia sẻ")
    expect(fundingBox.textContent).toContain("Theo dõi")
    expect(fundingBox.textContent).not.toContain("Báo cáo chiến dịch")
    expect(fundingBox.textContent).not.toContain("Nhúng vào website / báo chí")
    expect(fundingBox.textContent).not.toContain("Tải poster QR")
    expect(fundingBox.textContent).not.toContain("Hoặc ủng hộ hằng tháng")

    // ReportCampaign sits quietly inside the story section
    const storySection = doc.querySelector('section[aria-labelledby="story-heading"]')!
    expect(storySection.textContent).toContain("Báo cáo chiến dịch")
  })

  it("caps sticky TabNav to <= 4 anchors, preserves Story -> Statement -> Updates order, and wraps secondary sections in native <details> disclosures with FAQPage JSON-LD intact", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaign_milestones") {
        return {
          data: [
            {
              id: "ms-1",
              campaign_id: CAMPAIGN,
              title: "Mốc 1",
              description: null,
              target_amount: 50_000_000,
              unlock_note: null,
              sort_order: 0,
            },
          ],
        }
      }
      if (call.target === "campaign_faqs") {
        return {
          data: [
            {
              id: "faq-1",
              campaign_id: CAMPAIGN,
              question: "Tiền giải ngân ra sao?",
              answer: "Công khai trên sao kê.",
              position: 0,
              created_at: "2026-12-01T00:00:00Z",
              updated_at: "2026-12-01T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "rpc:list_campaign_updates_for_viewer") {
        return {
          data: [
            {
              id: "upd-1",
              title: "Khởi công",
              body: "Đã nhận vật tư.",
              visibility: "public",
              published_at: "2026-12-10T00:00:00Z",
              created_at: "2026-12-10T00:00:00Z",
              locked: false,
            },
          ],
        }
      }
      if (call.target === "rpc:list_campaign_wishes") {
        return {
          data: [
            {
              contribution_id: "w-1",
              amount: 100_000,
              public_name: "Lan",
              anonymous: false,
              message: "Chúc thành công!",
              confirmed_at: "2026-12-11T00:00:00Z",
              heart_count: 1,
              viewer_hearted: false,
              total_count: 1,
            },
          ],
        }
      }
      if (call.target === "rpc:list_campaign_comments") {
        return {
          data: [
            {
              id: "c-1",
              parent_id: null,
              author_id: OTHER,
              author_name: "An",
              is_organizer: false,
              body: "Ủng hộ dự án!",
              created_at: "2026-12-11T00:00:00Z",
              updated_at: "2026-12-11T00:00:00Z",
              deleted_at: null,
              hidden_at: null,
              hidden_by_role: null,
              total_top_level: 1,
            },
          ],
        }
      }
      return baseAnon(call)
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    // Sticky TabNav capped at <= 4 anchors
    const navLinks = [...doc.querySelectorAll('nav[aria-label="Nội dung chiến dịch"] a')]
    expect(navLinks.length).toBeGreaterThanOrEqual(3)
    expect(navLinks.length).toBeLessThanOrEqual(4)

    // Calm core SSR reading order: Câu chuyện -> Sao kê tóm tắt -> Cập nhật
    const storyIdx = html.indexOf('id="story-heading"')
    const statementIdx = html.indexOf('id="sao-ke"')
    const updatesIdx = html.indexOf('id="cap-nhat"')
    expect(storyIdx).toBeGreaterThan(-1)
    expect(statementIdx).toBeGreaterThan(storyIdx)
    expect(updatesIdx).toBeGreaterThan(statementIdx)

    // Secondary sections live cleanly inside native SSR <details> disclosures
    expect(doc.querySelector('details[data-campaign-disclosure="milestones"]')).not.toBeNull()
    expect(doc.querySelector('details[data-campaign-disclosure="faq"]')).not.toBeNull()
    expect(doc.querySelector('details[data-campaign-disclosure="wishes"]')).not.toBeNull()
    expect(doc.querySelector('details[data-campaign-disclosure="comments"]')).not.toBeNull()

    // SSR FAQPage JSON-LD remains intact
    const jsonLdScripts = [...doc.querySelectorAll('script[type="application/ld+json"]')].map(
      (s) => s.textContent ?? ""
    )
    expect(jsonLdScripts.some((text) => text.includes('"@type":"FAQPage"'))).toBe(true)

    // Zero nested bordered cards (.card .card)
    expect(doc.querySelector(".card .card")).toBeNull()
  })

  it("omits the community disclosure on solo campaigns when campaign_public_team only returns the owner and there are zero ambassadors", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:campaign_public_team") {
        return {
          data: [{ user_id: VIEWER, display_name: "Chủ chiến dịch", member_role: "owner" }],
        }
      }
      if (call.target === "rpc:campaign_ambassador_leaderboard") {
        return { data: [] }
      }
      return baseAnon(call)
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)
    expect(doc.querySelector('[data-campaign-disclosure="community"]')).toBeNull()
  })
})

describe("CampaignPage Growth & CSR Bridge in CampaignShareSheet (DOS/Give#1053)", () => {
  const findShareSheetProps = (node: ReactNode): CampaignShareSheetProps | null => {
    if (!node || typeof node !== "object") return null
    if (Array.isArray(node)) {
      for (const child of node) {
        const found = findShareSheetProps(child)
        if (found) return found
      }
      return null
    }
    if (isValidElement(node)) {
      if (node.type === CampaignShareSheet) return node.props as CampaignShareSheetProps
      return findShareSheetProps((node.props as { children?: ReactNode }).children)
    }
    return null
  }

  it("passes a zero-PII prefilled csrProposalHref to CampaignShareSheet for live public give campaigns without an active sponsor match", async () => {
    const tree = await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })
    const props = findShareSheetProps(tree)
    expect(props).not.toBeNull()
    expect(props?.csrProposalHref?.startsWith("/de-xuat-csr?")).toBe(true)

    const params = new URLSearchParams(props!.csrProposalHref!.split("?")[1])
    expect(params.get("cap")).toBe("50000000")
    expect(params.get("goal")).toBe("100000000")
    expect(params.get("ratio")).toBe("1:1")
    expect(params.get("title")).toBe("Xây trường Bản Mây")
    expect(params.get("days")).toBe("90")
    // Strictly zero organizer/beneficiary/bank PII in query string
    expect(props!.csrProposalHref).not.toContain("Quỹ Bản Mây")
    expect(props!.csrProposalHref).not.toContain("Điểm trường Bản Mây")
    expect(props!.csrProposalHref).not.toContain("0123456789")
  })

  it("omits csrProposalHref when the live give campaign already has an active sponsor match with remaining cap, and re-enables when exhausted", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return {
          data: [
            {
              id: "match-active-1",
              campaign_id: CAMPAIGN,
              sponsor_name: "Công ty Ánh Dương",
              sponsor_tagline: null,
              sponsor_website_url: null,
              sponsor_logo_url: null,
              ratio_num: 1,
              ratio_den: 1,
              match_cap_vnd: "50000000",
              starts_at: "2026-11-01T00:00:00Z",
              ends_at: "2099-12-31T00:00:00Z",
              status: "active",
              eligible_community_vnd: "10000000",
              matched_commitment_vnd: "10000000",
              remaining_cap_vnd: "40000000",
              verified_amount_vnd: null,
              eligible_at_fulfillment_vnd: null,
              fulfilled_at: null,
              settlement_booked_at: null,
            },
          ],
        }
      }
      return baseAnon(call)
    }

    const activeMatchProps = findShareSheetProps(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(activeMatchProps?.csrProposalHref).toBeNull()

    // Exhausted active match (remaining_cap_vnd = 0) -> no active sponsor match remaining -> eligible again
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return {
          data: [
            {
              id: "match-exhausted-1",
              campaign_id: CAMPAIGN,
              sponsor_name: "Công ty Ánh Dương",
              sponsor_tagline: null,
              sponsor_website_url: null,
              sponsor_logo_url: null,
              ratio_num: 1,
              ratio_den: 1,
              match_cap_vnd: "50000000",
              starts_at: "2026-11-01T00:00:00Z",
              ends_at: "2099-12-31T00:00:00Z",
              status: "active",
              eligible_community_vnd: "50000000",
              matched_commitment_vnd: "50000000",
              remaining_cap_vnd: "0",
              verified_amount_vnd: null,
              eligible_at_fulfillment_vnd: null,
              fulfilled_at: null,
              settlement_booked_at: null,
            },
          ],
        }
      }
      return baseAnon(call)
    }
    const exhaustedMatchProps = findShareSheetProps(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(exhaustedMatchProps?.csrProposalHref?.startsWith("/de-xuat-csr?")).toBe(true)
  })

  it("never passes csrProposalHref for back campaigns, ended/stopped give campaigns, or pre-launch teasers", async () => {
    const baseAnon = state.anonHandler

    // 1. Live back campaign
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return { data: { ...campaignFixture("live"), type: "back", funding_model: "all_or_nothing" } }
      }
      return baseAnon(call)
    }
    expect(
      findShareSheetProps(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))?.csrProposalHref
    ).toBeNull()

    // 2. Ended give campaigns (succeeded, closed, expired ends_at)
    for (const overrides of [
      { status: "succeeded" as const },
      { status: "closed" as const },
      { status: "live" as const, ends_at: "2020-01-01T00:00:00.000Z" },
    ]) {
      state.anonHandler = (call) => {
        if (call.target === "campaigns") {
          return { data: { ...campaignFixture("live"), ...overrides } }
        }
        return baseAnon(call)
      }
      expect(
        findShareSheetProps(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))?.csrProposalHref
      ).toBeNull()
    }

    // 3. Live give campaign with payments_stopped_at (on totals OR directly on campaign row)
    state.anonHandler = (call) => {
      if (call.target === "public_campaigns") {
        const res = baseAnon(call) as { data: Record<string, unknown> }
        return { data: { ...res.data, payments_stopped_at: "2026-12-01T00:00:00.000Z" } }
      }
      return baseAnon(call)
    }
    expect(
      findShareSheetProps(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))?.csrProposalHref
    ).toBeNull()

    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return { data: { ...campaignFixture("live"), payments_stopped_at: "2026-12-01T00:00:00.000Z" } }
      }
      return baseAnon(call)
    }
    expect(
      findShareSheetProps(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))?.csrProposalHref
    ).toBeNull()

    // 3b. Sponsor-match RPC failure fails closed (hides CSR bridge link so we never invite a sponsor onto a campaign whose active match failed to load)
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      state.anonHandler = (call) => {
        if (call.target === "rpc:list_public_campaign_sponsor_matches") {
          return { error: { code: "57014", message: "timeout" } }
        }
        return baseAnon(call)
      }
      expect(
        findShareSheetProps(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))?.csrProposalHref
      ).toBeNull()
    } finally {
      errorSpy.mockRestore()
    }

    // 4. Approved public pre-launch teaser (not live)
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: {
            ...campaignFixture("approved"),
            prelaunch_public: true,
            starts_at: "2099-01-01T00:00:00.000Z",
          },
        }
      }
      return baseAnon(call)
    }
    const prelaunchProps = findShareSheetProps(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    expect(prelaunchProps).not.toBeNull()
    expect(prelaunchProps?.csrProposalHref).toBeUndefined()
  })
})

describe("CampaignPage MobileActionBar progress strip (DOS/Give#1190)", () => {
  beforeEach(() => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "public_campaigns") {
        return {
          data: {
            campaign_id: CAMPAIGN,
            paid_amount: 25_000_000,
            other_in_amount: 0,
            disbursed_amount: 0,
            refunded_amount: 0,
            unexplained_out_amount: 0,
            unexplained_out_count: 0,
            supporters_count: 12,
            pledged_amount: 0,
            refund_owed_amount: 0,
            backers_count: 0,
            payments_stopped_at: null,
            payments_stopped_note: null,
            own_transfer_amount: 0,
          },
        }
      }
      return baseAnon(call)
    }
    state.serviceHandler = (call) => {
      if (call.target === "rpc:payment_account") {
        return {
          data: {
            channel: "statement_import",
            bank_bin: "970436",
            account_number: "0123456789",
            account_name: "QUY BAN MAY",
          },
        }
      }
      return undefined
    }
  })

  it("renders compact single-line tabular-nums progress strip above [Share] / [Ủng hộ] on live give campaigns", async () => {
    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    const actionBar = doc.querySelector("[data-action-bar]")!
    expect(actionBar).not.toBeNull()
    expect(actionBar.className).toContain("print:hidden")

    const strip = actionBar.querySelector("[data-mobile-progress-strip]")!
    expect(strip).not.toBeNull()
    expect(strip.className).toContain("tabular-nums")
    const stripText = strip.textContent?.replace(/\s+/g, " ").trim() ?? ""
    expect(stripText).toContain("Đã nhận")
    expect(stripText).toContain("25.000.000")
    expect(stripText).toContain("25%")
    expect(strip.querySelector("[data-mobile-sponsor-pill]")).toBeNull()

    // Action row keeps Share trigger and primary DonateSheetTrigger intact
    expect(actionBar.querySelector('[data-donate-sheet-trigger="once"]')?.textContent?.trim()).toBe("Ủng hộ")
  })

  it("shows compact Đối ứng 1:1 pill in MobileActionBar when an active sponsor match has remaining cap", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "rpc:list_public_campaign_sponsor_matches") {
        return {
          data: [
            {
              id: "11111111-1111-4111-8111-111111111111",
              campaign_id: CAMPAIGN,
              sponsor_name: "Quỹ Ánh Dương",
              sponsor_tagline: null,
              sponsor_website_url: null,
              sponsor_logo_url: null,
              ratio_num: 1,
              ratio_den: 1,
              match_cap_vnd: 50_000_000,
              starts_at: "2026-11-01T00:00:00.000Z",
              ends_at: null,
              status: "active",
              eligible_community_vnd: 10_000_000,
              matched_commitment_vnd: 10_000_000,
              remaining_cap_vnd: 40_000_000,
              verified_amount_vnd: null,
              eligible_at_fulfillment_vnd: null,
              fulfilled_at: null,
              settlement_booked_at: null,
            },
          ],
        }
      }
      return baseAnon(call)
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    const pill = doc.querySelector("[data-action-bar] [data-mobile-sponsor-pill]")!
    expect(pill).not.toBeNull()
    expect(pill.textContent?.replace(/\s+/g, " ").trim()).toBe("Đối ứng 1:1")
  })

  it("omits percentage in MobileActionBar when display_options.progress_bar is false", async () => {
    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: {
            ...campaignFixture("live"),
            display_options: { progress_bar: false, backers_count: true, time_remaining: true },
          },
        }
      }
      return baseAnon(call)
    }

    const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const doc = parseDoc(html)

    const strip = doc.querySelector("[data-action-bar] [data-mobile-progress-strip]")!
    const stripText = strip.textContent?.replace(/\s+/g, " ").trim() ?? ""
    expect(stripText).toContain("Đã nhận")
    expect(stripText).toContain("25.000.000")
    expect(stripText).not.toContain("%")
  })
})

describe("CampaignPage zero-login email alert box visibility (DOS/Give#1178)", () => {
  it("shows live email alert box on public live campaigns and hides it on ended or draft preview campaigns", async () => {
    const liveHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const liveDoc = parseDoc(liveHtml)
    expect(liveDoc.querySelector('[data-slot="campaign-email-alert-box"][data-variant="live"]')).not.toBeNull()

    const baseAnon = state.anonHandler
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("closed") }
      return baseAnon(call)
    }
    const closedHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const closedDoc = parseDoc(closedHtml)
    expect(closedDoc.querySelector('[data-slot="campaign-email-alert-box"]')).toBeNull()

    state.anonHandler = () => ({ data: null })
    state.session = { user: { id: VIEWER, email: "org@dos.me", name: "Người tổ chức" }, accessToken: "org-token" }
    state.userHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignFixture("draft") }
      if (call.target === "campaign_milestones" || call.target === "campaign_media") return { data: [] }
      return undefined
    }
    const draftHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
    const draftDoc = parseDoc(draftHtml)
    expect(draftDoc.querySelector('[data-slot="campaign-email-alert-box"]')).toBeNull()
  })

  it("wires server-computed pre-launch countdown badge and 1-click invite share button on prelaunch_public campaigns only (DOS/Give#1426)", async () => {
    vi.useFakeTimers()
    // 2026-12-30 10:00:00 Asia/Ho_Chi_Minh (UTC+7)
    vi.setSystemTime(new Date("2026-12-30T03:00:00.000Z"))
    try {
      const prelaunchRow = {
        ...campaignFixture("approved"),
        prelaunch_public: true,
        starts_at: "2027-01-03T03:00:00.000Z", // 2027-01-03 10:00 VN -> +4 VN calendar days
        ends_at: "2027-02-02T03:00:00.000Z",
      }
      const baseAnon = state.anonHandler
      state.anonHandler = (call) => {
        if (call.target === "campaigns") return { data: prelaunchRow }
        if (call.target === "rpc:campaign_follower_count") return { data: 12 }
        if (call.target === "rpc:campaign_public_team") return { data: [] }
        return baseAnon(call)
      }

      const prelaunchHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      const prelaunchDoc = parseDoc(prelaunchHtml)
      expect(prelaunchDoc.querySelector('[data-slot="prelaunch-countdown-badge"]')?.textContent).toContain(
        "Mở sau 4 ngày"
      )
      expect(prelaunchDoc.querySelector('[data-slot="prelaunch-invite-share-button"]')?.textContent).toContain(
        "Mời bạn bè đặt lịch nhận thông báo"
      )

      // Same Vietnam calendar day (2026-12-30 21:00 VN) shows "Sắp mở trong hôm nay"
      state.anonHandler = (call) => {
        if (call.target === "campaigns") {
          return { data: { ...prelaunchRow, starts_at: "2026-12-30T14:00:00.000Z" } }
        }
        if (call.target === "rpc:campaign_follower_count") return { data: 12 }
        if (call.target === "rpc:campaign_public_team") return { data: [] }
        return baseAnon(call)
      }
      const sameDayHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      const sameDayDoc = parseDoc(sameDayHtml)
      expect(sameDayDoc.querySelector('[data-slot="prelaunch-countdown-badge"]')?.textContent).toContain(
        "Sắp mở trong hôm nay"
      )

      // Crosses Vietnam midnight (2026-12-31 00:30 VN, 14.5h away) shows "Mở sau 1 ngày" matching formatDate
      state.anonHandler = (call) => {
        if (call.target === "campaigns") {
          return { data: { ...prelaunchRow, starts_at: "2026-12-30T17:30:00.000Z" } }
        }
        if (call.target === "rpc:campaign_follower_count") return { data: 12 }
        if (call.target === "rpc:campaign_public_team") return { data: [] }
        return baseAnon(call)
      }
      const tomorrowHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      const tomorrowDoc = parseDoc(tomorrowHtml)
      expect(tomorrowDoc.querySelector('[data-slot="prelaunch-countdown-badge"]')?.textContent).toContain(
        "Mở sau 1 ngày"
      )

      // Live campaigns do NOT show the pre-launch countdown badge or pre-launch invite button
      state.anonHandler = baseAnon
      const liveHtml = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      const liveDoc = parseDoc(liveHtml)
      expect(liveDoc.querySelector('[data-slot="prelaunch-countdown-badge"]')).toBeNull()
      expect(liveDoc.querySelector('[data-slot="prelaunch-invite-share-button"]')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe("CampaignPage momentum strip (DOS/Give#1636)", () => {
  it("renders urgent countdown and verified ledger goal gap strictly excluding unfulfilled sponsor match pledges", async () => {
    vi.useFakeTimers()
    // 2026-12-30 10:00:00 Asia/Ho_Chi_Minh (UTC+7)
    vi.setSystemTime(new Date("2026-12-30T03:00:00.000Z"))
    const prevService = state.serviceHandler
    state.serviceHandler = (call) =>
      call.target === "rpc:payment_account"
        ? {
            data: {
              channel: "statement_import",
              bank_bin: "970436",
              account_number: "0123456789",
              account_name: "QUY BAN MAY",
            },
          }
        : undefined
    try {
      const baseAnon = state.anonHandler
      state.anonHandler = (call) => {
        if (call.target === "campaigns") {
          return {
            data: {
              ...campaignFixture("live"),
              goal_amount: 100_000_000,
              ends_at: "2027-01-02T03:00:00.000Z", // +3 VN calendar days
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
            },
          }
        }
        if (call.target === "public_campaigns") {
          return {
            data: {
              campaign_id: CAMPAIGN,
              received_amount: 20_000_000,
              spent_amount: 0,
              refunded_amount: 0,
              supporters_count: 8,
              pledged_amount: 0,
              paid_amount: 20_000_000,
              other_in_amount: 0,
              disbursed_amount: 0,
              refund_owed_amount: 0,
              backers_count: 0,
              payments_stopped_at: null,
              payments_stopped_note: null,
              own_transfer_amount: 0,
            },
          }
        }
        if (call.target === "rpc:list_public_campaign_sponsor_matches") {
          return {
            data: [
              {
                id: "match-1",
                campaign_id: CAMPAIGN,
                sponsor_name: "Quỹ Đối Ứng Mẫu",
                ratio_num: 1,
                ratio_den: 1,
                match_cap_vnd: 50_000_000,
                matched_vnd: 0,
                remaining_cap_vnd: 50_000_000,
                starts_at: "2026-12-01T00:00:00.000Z",
                ends_at: "2027-01-30T00:00:00.000Z",
                status: "active",
                is_verified_escrow: true,
              },
            ],
          }
        }
        return baseAnon(call)
      }

      const html = await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      const doc = parseDoc(html)
      const strip = doc.querySelector('[data-slot="campaign-momentum-strip"]')!
      expect(strip).not.toBeNull()
      expect(strip.getAttribute("data-phase")).toBe("active")
      expect(strip.getAttribute("data-urgent")).toBe("true")
      expect(strip.textContent).toContain("Còn 3 ngày cuối")
      // Goal gap is 100M - 20M = 80M (NEVER subtracts the 50M unfulfilled sponsor match pledge!)
      expect(strip.textContent).toContain("80.000.000")
      expect(strip.textContent).not.toContain("30.000.000")
      expect(strip.textContent).toContain("Kết thúc 02/01/2027")
    } finally {
      state.serviceHandler = prevService
      vi.useRealTimers()
    }
  })

  it("renders pre-launch upcoming countdown and hides goal gap when progress_bar is false", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-30T03:00:00.000Z"))
    try {
      const baseAnon = state.anonHandler
      state.anonHandler = (call) => {
        if (call.target === "campaigns") {
          return {
            data: {
              ...campaignFixture("approved"),
              prelaunch_public: true,
              starts_at: "2027-01-01T03:00:00.000Z",
              ends_at: "2027-01-31T03:00:00.000Z",
            },
          }
        }
        if (call.target === "rpc:campaign_follower_count") return { data: 5 }
        if (call.target === "rpc:campaign_public_team") return { data: [] }
        return baseAnon(call)
      }
      const prelaunchDoc = parseDoc(
        await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      )
      const prelaunchStrip = prelaunchDoc.querySelector('[data-slot="campaign-momentum-strip"]')!
      expect(prelaunchStrip.getAttribute("data-phase")).toBe("upcoming")
      expect(prelaunchStrip.textContent).toContain("Sắp mở sau 2 ngày")
      expect(prelaunchDoc.querySelector('[data-slot="momentum-goal-gap"]')).toBeNull()

      state.anonHandler = (call) => {
        if (call.target === "campaigns") {
          return {
            data: {
              ...campaignFixture("live"),
              ends_at: "2027-01-02T03:00:00.000Z",
              display_options: { progress_bar: false, backers_count: true, time_remaining: true },
            },
          }
        }
        return baseAnon(call)
      }
      const hiddenProgressDoc = parseDoc(
        await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      )
      const hiddenStrip = hiddenProgressDoc.querySelector('[data-slot="campaign-momentum-strip"]')!
      expect(hiddenStrip.textContent).toContain("Còn 3 ngày cuối")
      expect(hiddenProgressDoc.querySelector('[data-slot="momentum-goal-gap"]')).toBeNull()
      expect(hiddenStrip.textContent).not.toContain("Còn thiếu")
    } finally {
      vi.useRealTimers()
    }
  })

  it("hides goal gap on live campaigns when verified ledger totals lookup fails (null)", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-30T03:00:00.000Z"))
    try {
      const baseAnon = state.anonHandler
      state.anonHandler = (call) => {
        if (call.target === "campaigns") {
          return {
            data: {
              ...campaignFixture("live"),
              ends_at: "2027-01-02T03:00:00.000Z",
            },
          }
        }
        if (call.target === "public_campaigns") return { data: null }
        return baseAnon(call)
      }
      const doc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
      const strip = doc.querySelector('[data-slot="campaign-momentum-strip"]')!
      expect(strip.textContent).toContain("Còn 3 ngày cuối")
      expect(doc.querySelector('[data-slot="momentum-goal-gap"]')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it("matches the 'ngày còn lại' stat on 23:59 VN deadlines and avoids urgent countdowns on unpublished previews", async () => {
    vi.useFakeTimers()
    // 2026-12-30 10:00:00 Asia/Ho_Chi_Minh (UTC+7)
    vi.setSystemTime(new Date("2026-12-30T03:00:00.000Z"))
    try {
      const baseAnon = state.anonHandler
      state.anonHandler = (call) => {
        if (call.target === "campaigns") {
          return {
            data: {
              ...campaignFixture("live"),
              ends_at: "2027-01-02T16:59:00.000Z", // 23:59 VN -> ceil(85h59m/24h) = 4 days
            },
          }
        }
        return baseAnon(call)
      }
      const liveDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
      const statItem = [...liveDoc.querySelectorAll('section[aria-label="Ủng hộ chiến dịch"] dl > div')].find((el) =>
        el.querySelector("dt")?.textContent?.includes("ngày còn lại")
      )
      const strip = liveDoc.querySelector('[data-slot="campaign-momentum-strip"]')!
      expect(statItem?.querySelector("dd")?.textContent?.trim()).toBe("4")
      expect(strip.textContent).toContain("Còn 4 ngày")
      expect(strip.getAttribute("data-urgent")).toBeNull()

      // Unpublished organizer preview with future ends_at and null starts_at must NOT show urgent warning countdown
      state.session = { user: { id: VIEWER, email: "org@dos.me", name: "Người tổ chức" }, accessToken: "org-token" }
      state.anonHandler = () => ({ data: null })
      state.userHandler = (call) => {
        if (call.target === "campaigns") {
          return {
            data: {
              ...campaignFixture("draft"),
              starts_at: null,
              ends_at: "2027-01-01T03:00:00.000Z",
            },
          }
        }
        if (
          call.target === "campaign_milestones" ||
          call.target === "campaign_updates" ||
          call.target === "campaign_media"
        )
          return { data: [] }
        return undefined
      }
      const draftDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
      const draftStrip = draftDoc.querySelector('[data-slot="campaign-momentum-strip"]')!
      expect(draftStrip.getAttribute("data-phase")).toBe("upcoming")
      expect(draftStrip.getAttribute("data-urgent")).toBeNull()
      expect(draftStrip.textContent).not.toContain("ngày cuối")
      expect(draftDoc.querySelector('[data-slot="momentum-goal-gap"]')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe("CampaignPage calendar reminder button (DOS/Give#1677, Give v127B)", () => {
  it("mounts launch reminder directly under CampaignMomentumStrip on pre-launch campaigns and deadline reminder on active campaigns", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-30T03:00:00.000Z"))
    try {
      const baseAnon = state.anonHandler

      // 1. Public pre-launch teaser with future starts_at
      state.anonHandler = (call) => {
        if (call.target === "campaigns") {
          return {
            data: {
              ...campaignFixture("approved"),
              prelaunch_public: true,
              starts_at: "2027-01-05T02:00:00.000Z",
              ends_at: "2027-02-05T16:59:00.000Z",
            },
          }
        }
        if (call.target === "rpc:campaign_follower_count") return { data: 5 }
        if (call.target === "rpc:campaign_public_team") return { data: [] }
        return baseAnon(call)
      }
      const prelaunchDoc = parseDoc(
        await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      )
      const prelaunchStrip = prelaunchDoc.querySelector('[data-slot="campaign-momentum-strip"]')!
      const prelaunchButton = prelaunchStrip.nextElementSibling
      expect(prelaunchButton?.getAttribute("data-slot")).toBe("campaign-calendar-reminder-button")
      expect(prelaunchButton?.getAttribute("data-kind")).toBe("launch")
      expect(prelaunchButton?.textContent).toContain("Thêm lịch nhắc (.ics)")

      // 2. Active live campaign with future ends_at
      state.anonHandler = (call) => {
        if (call.target === "campaigns") {
          return {
            data: {
              ...campaignFixture("live"),
              ends_at: "2027-01-02T03:00:00.000Z",
            },
          }
        }
        return baseAnon(call)
      }
      const liveDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
      const liveStrip = liveDoc.querySelector('[data-slot="campaign-momentum-strip"]')!
      const liveButton = liveStrip.nextElementSibling
      expect(liveButton?.getAttribute("data-slot")).toBe("campaign-calendar-reminder-button")
      expect(liveButton?.getAttribute("data-kind")).toBe("deadline")
    } finally {
      vi.useRealTimers()
    }
  })

  it("omits calendar reminder button on ended, stopped, or draft preview campaigns", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-30T03:00:00.000Z"))
    try {
      const baseAnon = state.anonHandler

      // Closed campaign
      state.anonHandler = (call) => {
        if (call.target === "campaigns") return { data: campaignFixture("closed") }
        return baseAnon(call)
      }
      const closedDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
      expect(closedDoc.querySelector('[data-slot="campaign-calendar-reminder-button"]')).toBeNull()

      // Live campaign with payments_stopped_at
      state.anonHandler = (call) => {
        if (call.target === "campaigns") {
          return {
            data: {
              ...campaignFixture("live"),
              ends_at: "2027-01-02T03:00:00.000Z",
              payments_stopped_at: "2026-12-29T00:00:00.000Z",
            },
          }
        }
        return baseAnon(call)
      }
      const stoppedDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
      expect(stoppedDoc.querySelector('[data-slot="campaign-calendar-reminder-button"]')).toBeNull()

      // Organizer draft preview
      state.session = { user: { id: VIEWER, email: "org@dos.me", name: "Người tổ chức" }, accessToken: "org-token" }
      state.anonHandler = () => ({ data: null })
      state.userHandler = (call) => {
        if (call.target === "campaigns") {
          return {
            data: {
              ...campaignFixture("draft"),
              starts_at: "2027-01-05T02:00:00.000Z",
              ends_at: "2027-02-05T16:59:00.000Z",
            },
          }
        }
        if (
          call.target === "campaign_milestones" ||
          call.target === "campaign_updates" ||
          call.target === "campaign_media"
        )
          return { data: [] }
        return undefined
      }
      const draftDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
      expect(draftDoc.querySelector('[data-slot="campaign-calendar-reminder-button"]')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe("CampaignPage Crowdfunding Pro blocks gating (DOS/Give#1809)", () => {
  const TIER_ID = "18090000-0000-4000-8000-000000000001"
  const backTierRow = {
    id: TIER_ID,
    campaign_id: CAMPAIGN,
    title: "Gói Đồng Hành Mẫu",
    description: "Quà tri ân",
    min_amount: 500_000,
    quantity_limit: 50,
    quantity_claimed: 10,
    quantity_remaining: 40,
    estimated_delivery: "2027-06-01",
    requires_shipping: true,
    shipping_note: null,
    sort_order: 0,
    is_early_bird: false,
    available_until: null,
  }

  it("renders timeline, comparison matrix, and trust block on live back campaigns, gates pre-launch/failed/halted, and hides on give", async () => {
    const baseAnon = state.anonHandler

    // 1. Live `back` campaign -> renders all 3 blocks
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: { ...campaignFixture("live"), type: "back" } }
      if (call.target === "public_reward_tiers") return { data: [backTierRow] }
      return baseAnon(call)
    }
    const liveBackDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(liveBackDoc.querySelector("[data-production-timeline]")).not.toBeNull()
    expect(liveBackDoc.querySelector("[data-reward-comparison-matrix]")).not.toBeNull()
    expect(liveBackDoc.querySelector("[data-transparent-production-trust]")).not.toBeNull()
    const backerSafetyLink = liveBackDoc.querySelector("[data-backer-safety-guide-link]")
    expect(backerSafetyLink?.getAttribute("href")).toBe("/huong-dan/nguoi-ung-ho-goi-von")
    expect(backerSafetyLink?.textContent?.trim()).toBe("Cách gọi vốn cộng đồng hoạt động an toàn?")

    // 2. Public pre-launch `back` campaign (`approved`, `prelaunch_public: true`) -> hides comparison matrix
    state.anonHandler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: {
            ...campaignFixture("approved"),
            type: "back",
            prelaunch_public: true,
            starts_at: "2027-06-01T00:00:00.000Z",
          },
        }
      }
      if (call.target === "public_reward_tiers") return { data: [backTierRow] }
      return baseAnon(call)
    }
    const prelaunchDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(prelaunchDoc.querySelector("[data-production-timeline]")).not.toBeNull()
    expect(prelaunchDoc.querySelector("[data-reward-comparison-matrix]")).toBeNull()
    expect(prelaunchDoc.querySelector("[data-transparent-production-trust]")).not.toBeNull()

    // 3. Failed `back` campaign -> hides timeline
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: { ...campaignFixture("failed"), type: "back" } }
      if (call.target === "public_reward_tiers") return { data: [backTierRow] }
      return baseAnon(call)
    }
    const failedDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(failedDoc.querySelector("[data-production-timeline]")).toBeNull()
    expect(failedDoc.querySelector("[data-transparent-production-trust]")).not.toBeNull()

    // 4. Suspended & cancelled `back` campaigns (organizer preview) -> hide timeline & comparison matrix
    for (const status of ["suspended", "cancelled"] as const) {
      state.session = { user: { id: VIEWER, email: "org@dos.me", name: "Người tổ chức" }, accessToken: "org-token" }
      state.anonHandler = () => ({ data: null })
      state.userHandler = (call) => {
        if (call.target === "campaigns") return { data: { ...campaignFixture(status), type: "back" } }
        if (call.target === "reward_tiers") return { data: [backTierRow] }
        if (
          call.target === "campaign_milestones" ||
          call.target === "campaign_updates" ||
          call.target === "campaign_media"
        )
          return { data: [] }
        return undefined
      }
      const haltedDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
      expect(haltedDoc.querySelector("[data-production-timeline]"), status).toBeNull()
      expect(haltedDoc.querySelector("[data-reward-comparison-matrix]"), status).toBeNull()
    }
    state.session = null
    state.userHandler = () => undefined

    // 5. Live `give` campaign -> renders none of the 3 crowdfunding blocks
    state.anonHandler = (call) => {
      if (call.target === "campaigns") return { data: { ...campaignFixture("live"), type: "give" } }
      return baseAnon(call)
    }
    const liveGiveDoc = parseDoc(await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })))
    expect(liveGiveDoc.querySelector("[data-production-timeline]")).toBeNull()
    expect(liveGiveDoc.querySelector("[data-reward-comparison-matrix]")).toBeNull()
    expect(liveGiveDoc.querySelector("[data-transparent-production-trust]")).toBeNull()
    expect(liveGiveDoc.querySelector("[data-backer-safety-guide-link]")).toBeNull()
  })
})

describe("CampaignPage pre-launch VIP panel & live group-buy share booster (DOS/Give#1812, Give v139E)", () => {
  const findSharePropsDeep = (node: ReactNode): CampaignShareSheetProps | null => {
    if (!node || typeof node !== "object") return null
    if (Array.isArray(node)) {
      for (const child of node) {
        const hit = findSharePropsDeep(child)
        if (hit) return hit
      }
      return null
    }
    if (isValidElement(node)) {
      if (node.type === CampaignShareSheet) return node.props as CampaignShareSheetProps
      const props = node.props as { children?: ReactNode; secondaryActions?: ReactNode }
      if (props?.secondaryActions !== undefined) {
        const hit = findSharePropsDeep(props.secondaryActions)
        if (hit) return hit
      }
      if (props?.children !== undefined) return findSharePropsDeep(props.children)
    }
    return null
  }

  it("renders CampaignPrelaunchVipPanel with Early Bird tier preview for pre-launch back campaigns and wires groupBuy only for live back campaigns", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-30T03:00:00.000Z"))
    try {
      const baseAnon = state.anonHandler
      const earlyBirdRow = {
        id: "eb-tier-1",
        campaign_id: CAMPAIGN,
        title: "Super Early Bird",
        description: "Ưu đãi mở bán",
        min_amount: 399_000,
        quantity_limit: 25,
        quantity_claimed: 0,
        quantity_remaining: 25,
        estimated_delivery: "2027-06-01",
        requires_shipping: true,
        shipping_note: null,
        sort_order: 0,
        is_early_bird: true,
        available_until: "2027-01-15T16:59:00.000Z",
      }

      // 1. Public pre-launch `back` campaign -> VIP panel + read-only Early Bird preview, NO groupBuy
      state.anonHandler = (call) => {
        if (call.target === "campaigns") {
          return {
            data: {
              ...campaignFixture("approved"),
              type: "back",
              prelaunch_public: true,
              starts_at: "2027-01-03T03:00:00.000Z",
              ends_at: "2027-02-02T03:00:00.000Z",
            },
          }
        }
        if (call.target === "public_reward_tiers") return { data: [earlyBirdRow] }
        if (call.target === "rpc:campaign_follower_count") return { data: 9 }
        if (call.target === "rpc:campaign_public_team") return { data: [] }
        return baseAnon(call)
      }
      const prelaunchBackTree = await CampaignPage({ params: Promise.resolve({ slug: SLUG }) })
      const prelaunchBackDoc = parseDoc(await renderPageHtml(prelaunchBackTree))
      expect(prelaunchBackDoc.querySelector('[data-slot="campaign-prelaunch-vip-panel"]')).not.toBeNull()
      expect(prelaunchBackDoc.querySelector('[data-slot="prelaunch-vip-countdown"]')?.textContent).toContain(
        "Mở sau 4 ngày"
      )
      expect(prelaunchBackDoc.body.textContent).toContain("Đặt gạch nhận thông báo mở suất Early Bird")
      expect(prelaunchBackDoc.querySelector('[data-slot="prelaunch-vip-tiers"]')?.textContent).toContain(
        "Super Early Bird"
      )
      expect(prelaunchBackDoc.querySelector('[data-slot="campaign-calendar-reminder-button"]')).not.toBeNull()
      expect(prelaunchBackDoc.querySelector(`a[href="/chien-dich/${SLUG}/dong-hanh"]`)).toBeNull()
      // Avoid dead #reward-tiers tab link when RewardTiers is hidden on pre-launch
      expect(prelaunchBackDoc.querySelector('a[href="#reward-tiers"]')).toBeNull()
      const prelaunchShareProps = findSharePropsDeep(prelaunchBackTree)
      expect(prelaunchShareProps).not.toBeNull()
      expect(prelaunchShareProps?.groupBuy).toBeNull()

      // 1b. Pre-launch `back` campaign with empty public_reward_tiers (current DB view behavior) renders cleanly
      state.anonHandler = (call) => {
        if (call.target === "campaigns") {
          return {
            data: {
              ...campaignFixture("approved"),
              type: "back",
              prelaunch_public: true,
              starts_at: "2027-01-03T03:00:00.000Z",
              ends_at: "2027-02-02T03:00:00.000Z",
            },
          }
        }
        if (call.target === "public_reward_tiers") return { data: [] }
        if (call.target === "rpc:campaign_follower_count") return { data: 9 }
        if (call.target === "rpc:campaign_public_team") return { data: [] }
        return baseAnon(call)
      }
      const emptyTierPrelaunchDoc = parseDoc(
        await renderPageHtml(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      )
      expect(emptyTierPrelaunchDoc.querySelector('[data-slot="campaign-prelaunch-vip-panel"]')).not.toBeNull()
      expect(emptyTierPrelaunchDoc.querySelector('[data-slot="prelaunch-vip-tiers"]')).toBeNull()
      expect(emptyTierPrelaunchDoc.querySelector('a[href="#reward-tiers"]')).toBeNull()

      // 2. Live `back` campaign -> wires groupBuy with earlyBirdAvailable=true
      state.anonHandler = (call) => {
        if (call.target === "campaigns") {
          return {
            data: {
              ...campaignFixture("live"),
              type: "back",
              ends_at: "2027-02-02T03:00:00.000Z",
            },
          }
        }
        if (call.target === "public_reward_tiers") return { data: [earlyBirdRow] }
        return baseAnon(call)
      }
      const liveBackShareProps = findSharePropsDeep(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      expect(liveBackShareProps?.groupBuy).toMatchObject({
        slug: SLUG,
        campaignType: "back",
        earlyBirdAvailable: true,
      })

      // 3. Live `give` campaign -> groupBuy is null
      state.anonHandler = (call) => {
        if (call.target === "campaigns") {
          return { data: { ...campaignFixture("live"), type: "give" } }
        }
        return baseAnon(call)
      }
      const liveGiveShareProps = findSharePropsDeep(await CampaignPage({ params: Promise.resolve({ slug: SLUG }) }))
      expect(liveGiveShareProps?.groupBuy).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
