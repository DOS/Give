import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import type { ListedCampaign } from "@/lib/campaigns"
import { publicCoverUrl } from "@/lib/cover-urls"

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))
vi.mock("next/image", () => ({
  default: ({ priority, fill: _fill, ...rest }: { src: string; alt: string; priority?: boolean; fill?: boolean }) =>
    createElement("img", { ...rest, ...(priority ? { "data-priority": "true" } : {}) }),
}))

const { CampaignCard, campaignCoverTransitionName, sanitizeViewTransitionToken } = await import("./CampaignCard")

const campaign = (organizer: ListedCampaign["organizer"], extra: Partial<ListedCampaign> = {}) =>
  ({
    id: "1060c000-0000-4000-8000-000000000001",
    slug: "be-an",
    type: "give",
    title: "Chung tay cùng bé An",
    goal_amount: 100_000_000,
    ends_at: null,
    display_options: {},
    cover: null,
    category: { id: "c1", slug: "y-te", name: "Y tế", icon: null, color: null },
    organizer,
    status: "live",
    ...extra,
  }) as unknown as ListedCampaign

const render = (organizer: ListedCampaign["organizer"]) =>
  renderToStaticMarkup(createElement(CampaignCard, { campaign: campaign(organizer), raised: 70_000_000 }))

const parseArticle = (html: string) => {
  const win = new Window()
  win.document.body.innerHTML = html
  const article = win.document.querySelector("article")
  if (!article) throw new Error("Expected <article> root in CampaignCard output")
  return article
}

describe("CampaignCard", () => {
  it("shows the organizer with the verified check after the title, and no category", () => {
    const html = render({ display_name: "Quỹ Nhịp Tim Việt", kind: "organization", verification_status: "verified" })
    expect(html).toContain("Quỹ Nhịp Tim Việt")
    // The check is a named image that screen readers do not skip, whatever the attribute order.
    const check = html.match(/<svg(?=[^>]*aria-label="Đã xác minh")[^>]*>/)?.[0]
    expect(check).toMatch(/role="img"/)
    expect(check).not.toMatch(/aria-hidden="true"/)
    expect(html.indexOf("Chung tay cùng bé An")).toBeLessThan(html.indexOf("Quỹ Nhịp Tim Việt"))
    expect(html).not.toContain("Y tế")
  })

  it("shows an unverified organizer without the check", () => {
    const html = render({ display_name: "Anh Bình", kind: "individual", verification_status: "pending" })
    expect(html).toContain("Anh Bình")
    expect(html).not.toContain("Đã xác minh")
  })

  it("links the organizer name to /u/<handle> when a valid handle is present, and stays plain text otherwise", () => {
    const linked = render({
      display_name: "Quỹ Nhịp Tim Việt",
      kind: "organization",
      verification_status: "verified",
      handle: "quy-nhip-tim",
    })
    expect(linked).toContain('href="/u/quy-nhip-tim"')
    expect(linked).toContain(">Quỹ Nhịp Tim Việt</a>")

    const unlinked = render({
      display_name: "Quỹ Chưa Có Handle",
      kind: "organization",
      verification_status: "verified",
      handle: null,
    })
    expect(unlinked).not.toContain('href="/u/')
    expect(unlinked).toContain('<span class="truncate">Quỹ Chưa Có Handle</span>')

    const reserved = render({
      display_name: "Admin Giả",
      kind: "individual",
      verification_status: "unverified",
      handle: "admin",
    })
    expect(reserved).not.toContain('href="/u/admin"')
  })

  it("leaves the organizer line out when there is no organizer", () => {
    const html = render(null)
    expect(html).not.toContain("Đã xác minh")
    // Track 2 (header) ends right after the title with no organizer paragraph before Track 3.
    const article = parseArticle(html)
    const headerTrack = article.children[1]
    expect(headerTrack.querySelector("p")).toBeNull()
    expect(headerTrack.lastElementChild?.tagName).toBe("H3")
  })

  it("shows an ended campaign's status instead of the time left", () => {
    const ended = (status: string, ends_at: string) =>
      renderToStaticMarkup(
        createElement(CampaignCard, {
          campaign: campaign(null, { status, ends_at } as Partial<ListedCampaign>),
          raised: 0,
          people: 8,
        })
      )
    const past = "2026-01-01T00:00:00Z"
    expect(ended("succeeded", past)).toContain("8 người ủng hộ · Thành công")
    expect(ended("closed", past)).toContain("8 người ủng hộ · Đã kết thúc")
    expect(ended("settling", past)).toContain("Đang tất toán")
    expect(ended("failed", past)).toContain("Không đạt mục tiêu")
    for (const status of ["succeeded", "closed", "settling", "failed"])
      expect(ended(status, past)).not.toContain("Đã hết hạn")
    // A live campaign past its end date (before the closing job runs) still says so.
    expect(ended("live", past)).toContain("Đã hết hạn")
    expect(ended("live", "2999-01-01T00:00:00Z")).toMatch(/Còn \d+ ngày/)
  })

  it("renders back campaign copy ('Dự án sáng tạo', 'đã cam kết', 'người đồng hành') and headingLevel={2}", () => {
    const html = renderToStaticMarkup(
      createElement(CampaignCard, {
        campaign: campaign(null, {
          type: "back",
          slug: "sach-anh",
          title: "Sách ảnh thiếu nhi",
          ends_at: "2999-01-01T00:00:00Z",
        }),
        raised: 35_000_000,
        people: 14,
        headingLevel: 2,
      })
    )
    expect(html).toContain(">Dự án sáng tạo<")
    const backArticle = parseArticle(html)
    const backHeadingLink = backArticle.querySelector('h2 > a[href="/chien-dich/sach-anh"]')
    expect(backHeadingLink?.textContent).toBe("Sách ảnh thiếu nhi")
    expect(html).not.toContain("<h3")
    expect(html).toContain("đã cam kết · 35%")
    expect(html).toMatch(/14 người đồng hành · Còn \d+ ngày/)
  })

  it("renders public cover image with priority/fetchPriority=high above the fold, lazy below the fold, and CoverPlaceholder otherwise", () => {
    const path = "campaigns/1060c000-0000-4000-8000-000000000001/cover.webp"
    const withCover = renderToStaticMarkup(
      createElement(CampaignCard, {
        campaign: campaign(null, { cover: { storage_path: path, alt: "Ảnh bìa" } }),
        priority: true,
      })
    )
    expect(withCover).toContain(`src="${publicCoverUrl(path)}"`)
    expect(withCover).toContain('alt=""')
    expect(withCover).toContain('data-priority="true"')
    expect(withCover).toMatch(/fetchpriority="high"/i)
    expect(withCover).not.toContain('loading="lazy"')
    expect(withCover).toContain(
      'sizes="(min-width: 1024px) 384px, (min-width: 640px) calc(50vw - 36px), calc(100vw - 32px)"'
    )

    const belowFold = renderToStaticMarkup(
      createElement(CampaignCard, {
        campaign: campaign(null, { cover: { storage_path: path, alt: "Ảnh bìa" } }),
      })
    )
    expect(belowFold).toContain('loading="lazy"')
    expect(belowFold).not.toMatch(/fetchpriority/i)
    expect(belowFold).not.toContain('data-priority="true"')

    // v40 Wave 1B (DOS/Give#751): inside focus ring, CSS-var hover elevation fallback, motion-safe cover zoom,
    // and diacritic-safe title hover color transition (never group-hover:underline slicing Vietnamese under-dots).
    expect(belowFold).toContain("data-ring-box")
    expect(belowFold).toContain("hover:border-[var(--border-strong,var(--text-muted))]")
    expect(belowFold).toContain("hover:shadow-[var(--shadow-card-hover,0_8px_24px_-6px_rgb(15_23_42/0.08))]")
    expect(belowFold).toContain("motion-safe:hover:-translate-y-0.5")
    expect(belowFold).toContain("motion-safe:group-hover:scale-[1.02]")
    expect(belowFold).toContain("group-hover:text-primary")
    expect(belowFold).not.toContain("group-hover:underline")
    expect(belowFold).toContain("focus-visible:after:outline-solid")
    expect(belowFold).toContain(
      "focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-primary"
    )

    const withNullPath = renderToStaticMarkup(
      createElement(CampaignCard, {
        campaign: campaign(null, { cover: { storage_path: null, alt: null } }),
      })
    )
    expect(withNullPath).not.toContain("<img")
    expect(withNullPath).toContain("<svg")
  })

  it("guards null display_options and keeps 5 subgrid tracks with an empty Track 3 when progress_bar is false", () => {
    const nullOptions = renderToStaticMarkup(
      createElement(CampaignCard, {
        campaign: campaign(null, {
          display_options: null as never,
          ends_at: "2999-01-01T00:00:00Z",
        }),
        raised: 50_000_000,
        people: 6,
      })
    )
    expect(nullOptions).toContain("h-1.5")
    expect(nullOptions).toContain("đã nhận · 50%")
    expect(nullOptions).toMatch(/6 người ủng hộ · Còn \d+ ngày/)

    const hiddenProgress = renderToStaticMarkup(
      createElement(CampaignCard, {
        campaign: campaign(null, {
          display_options: { progress_bar: false, backers_count: false, time_remaining: false },
          ends_at: "2999-01-01T00:00:00Z",
        }),
        raised: 50_000_000,
        people: 6,
      })
    )
    expect(hiddenProgress).not.toContain("h-1.5")
    expect(hiddenProgress).not.toContain("mt-3")
    expect(hiddenProgress).toContain("đã nhận</span>")
    expect(hiddenProgress).not.toContain("50%")
    expect(hiddenProgress).not.toContain("6 người ủng hộ")
    expect(hiddenProgress).not.toContain("Còn ")

    const hiddenArticle = parseArticle(hiddenProgress)
    expect(hiddenArticle.children).toHaveLength(5)
    expect(hiddenArticle.children[2].getAttribute("aria-hidden")).toBe("true")
    expect(hiddenArticle.children[2].className).toContain("min-h-0")
    expect(hiddenArticle.children[3].textContent).toContain("đã nhận")

    // Ended status still renders in meta even when time_remaining is false.
    const endedHiddenTime = renderToStaticMarkup(
      createElement(CampaignCard, {
        campaign: campaign(null, {
          status: "succeeded",
          ends_at: "2026-01-01T00:00:00Z",
          display_options: { progress_bar: false, backers_count: false, time_remaining: false },
        }),
        raised: 100_000_000,
        people: 6,
      })
    )
    expect(endedHiddenTime).toContain("Thành công")
    expect(endedHiddenTime).not.toContain("6 người ủng hộ")
  })

  it("renders 'Sắp ra mắt' teaser badge, goal amount, and launch date without raised totals or progress bar (DOS/Give#315)", () => {
    const html = renderToStaticMarkup(
      createElement(CampaignCard, {
        campaign: campaign(null, {
          status: "approved",
          prelaunch_public: true,
          starts_at: "2099-12-15T00:00:00Z",
          ends_at: "2100-01-15T00:00:00Z",
        }),
        raised: 0,
      })
    )

    expect(html).toContain("Sắp ra mắt")
    expect(html).toContain("Mục tiêu")
    expect(html).toContain("Mở ngày")
    expect(html).not.toContain("đã nhận")
    expect(html).not.toContain("h-1.5")

    // Pre-launch card without a valid starts_at does not throw, does not repeat "Sắp ra mắt",
    // and suppresses hasImpactReport badge (#314 + #315).
    const withoutDate = renderToStaticMarkup(
      createElement(CampaignCard, {
        campaign: campaign(null, {
          status: "approved",
          prelaunch_public: true,
          starts_at: "not-a-date",
        }),
        hasImpactReport: true,
      })
    )
    expect(withoutDate.match(/Sắp ra mắt/g)).toHaveLength(1)
    expect(withoutDate).not.toContain("Mở ngày")
    expect(withoutDate).not.toContain("Có báo cáo tổng kết")
  })

  it("omits redundant green 'Sao kê mới nhất:' footer clutter even when lastStatementAt is passed (DOS/Give#1027)", () => {
    const auditedLive = renderToStaticMarkup(
      createElement(CampaignCard, {
        campaign: campaign(null, { status: "live" }),
        raised: 60_000_000,
        lastStatementAt: "2026-11-20T10:00:00Z",
      })
    )
    expect(auditedLive).not.toContain("Sao kê mới nhất:")

    const auditedClosed = renderToStaticMarkup(
      createElement(CampaignCard, {
        campaign: campaign(null, { status: "closed" }),
        raised: 100_000_000,
        lastStatementAt: "2026-11-18T18:00:00Z",
      })
    )
    expect(auditedClosed).not.toContain("Sao kê mới nhất:")
  })

  it("uses 5-track CSS subgrid (row-span-5 grid-rows-subgrid gap-y-0) across live, prelaunch, and hidden-progress variants (DOS/Give#601)", () => {
    const liveArticle = parseArticle(
      renderToStaticMarkup(
        createElement(CampaignCard, {
          id: "chien-dich-1",
          className: "scroll-mt-24 sm:max-lg:hidden",
          campaign: campaign({
            display_name: "Quỹ Nhịp Tim Việt",
            kind: "organization",
            verification_status: "verified",
            handle: "quy-nhip-tim",
          }),
          raised: 70_000_000,
          people: 12,
          lastStatementAt: "2026-11-20T10:00:00Z",
        })
      )
    )

    expect(liveArticle.id).toBe("chien-dich-1")
    const classes = liveArticle.className.split(/\s+/)
    expect(classes).toContain("grid")
    expect(classes).toContain("row-span-5")
    expect(classes).toContain("grid-rows-subgrid")
    expect(classes).toContain("gap-y-0")
    expect(classes).toContain("min-w-0")
    expect(classes).toContain("scroll-mt-24")
    expect(classes).toContain("sm:max-lg:hidden")

    // Exact 5 direct children: Cover, Header, ProgressBar, Figures, Meta
    expect(liveArticle.children).toHaveLength(5)
    expect(liveArticle.children[0].className).toContain("aspect-video")
    // Header track must not establish a relative containing block so stretched-link covers full <article>
    expect(liveArticle.children[1].className.split(/\s+/)).not.toContain("relative")
    expect(liveArticle.children[1].querySelector("h3 a")?.className).toContain("after:absolute")
    const organizerLink = liveArticle.children[1].querySelector("[data-organizer-link]")!
    expect(organizerLink.className.split(/\s+/)).toEqual(
      expect.arrayContaining([
        "relative",
        "z-10",
        "outline-none",
        "focus:outline-none",
        "focus-visible:outline-solid",
        "focus-visible:outline-2",
      ])
    )
    // Track 3: ProgressBar
    expect(liveArticle.children[2].querySelector('[role="progressbar"]')).not.toBeNull()
    // Track 4: Figures
    expect(liveArticle.children[3].textContent).toContain("đã nhận · 70%")
    // Track 5: Meta only (no redundant green statement freshness footer clutter)
    expect(liveArticle.children[4].textContent).toContain("12 người ủng hộ")
    expect(liveArticle.children[4].textContent).not.toContain("Sao kê mới nhất:")

    // Pre-launch card also emits exactly 5 direct children with empty Track 3 placeholder
    const prelaunchArticle = parseArticle(
      renderToStaticMarkup(
        createElement(CampaignCard, {
          campaign: campaign(null, {
            status: "approved",
            prelaunch_public: true,
            starts_at: "2099-12-15T00:00:00Z",
          }),
        })
      )
    )
    expect(prelaunchArticle.children).toHaveLength(5)
    expect(prelaunchArticle.children[2].getAttribute("aria-hidden")).toBe("true")
    expect(prelaunchArticle.children[2].querySelector('[role="progressbar"]')).toBeNull()
    expect(prelaunchArticle.children[3].textContent).toContain("Mục tiêu")
    expect(prelaunchArticle.children[4].textContent).toContain("Mở ngày")
  })

  it("supports @container/card responsive tracks and globally unique sanitized ViewTransition cover names (DOS/Give#759)", () => {
    expect(sanitizeViewTransitionToken("  Ánh sáng / học đường!  ")).toBe("Anh-sang-hoc-duong")
    expect(sanitizeViewTransitionToken("none")).toBe("item")
    expect(sanitizeViewTransitionToken("...")).toBe("item")
    expect(campaignCoverTransitionName("be-an")).toBe("campaign-cover-be-an")

    // Default / discovery card keeps <article> free of @container/card so grid-rows-subgrid stays active,
    // keeps Track 2 / Heading / Link free of @container/card so Link::after covers the full <article>,
    // places @container/card on non-ancestor wrappers & Tracks 3-5 with strict 4px-grid tokens,
    // and assigns sanitized campaign-cover-<slug> on Track 1 cover:
    const primaryHtml = renderToStaticMarkup(
      createElement(CampaignCard, {
        id: "chien-dich-4",
        priority: false,
        campaign: campaign(
          {
            display_name: "Quỹ Nhịp Tim Việt",
            kind: "organization",
            verification_status: "verified",
            handle: "quy-nhip-tim",
          },
          { slug: "xay-truong-ban-may" }
        ),
        raised: 50_000_000,
        people: 9,
      })
    )
    const primaryArticle = parseArticle(primaryHtml)
    expect(primaryArticle.className.split(/\s+/)).toContain("grid-rows-subgrid")
    expect(primaryArticle.className.split(/\s+/)).not.toContain("@container/card")
    expect(primaryArticle.children).toHaveLength(5)
    expect(primaryArticle.children[0].getAttribute("data-view-transition")).toBe("campaign-cover-xay-truong-ban-may")

    const headerTrack = primaryArticle.children[1]
    const headingEl = headerTrack.querySelector("h3")!
    const stretchedLink = headingEl.querySelector("a")!
    for (const ancestor of [headerTrack, headingEl, stretchedLink]) {
      const tokens = ancestor.className.split(/\s+/)
      expect(tokens).not.toContain("@container/card")
      expect(tokens).not.toContain("relative")
    }
    expect(stretchedLink.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["block", "after:absolute", "after:inset-0", "after:z-[1]"])
    )
    expect(stretchedLink.querySelector("span")?.className.split(/\s+/)).toContain("@container/card")
    expect(stretchedLink.textContent).toBe("Chung tay cùng bé An")
    expect(headerTrack.innerHTML).toContain("@2xs/card:text-h3")
    expect(headerTrack.innerHTML).toContain("@xs/card:px-4")

    for (const trackIndex of [2, 3, 4]) {
      expect(primaryArticle.children[trackIndex].className.split(/\s+/)).toContain("@container/card")
    }
    // Never self-query @container/card on the same element, and never emit fractional .5 spacing tokens:
    for (const el of [primaryArticle, ...primaryArticle.querySelectorAll("*")]) {
      const tokens = el.className.split(/\s+/)
      if (tokens.includes("@container/card")) {
        expect(tokens.some((t) => t.includes("/card:"))).toBe(false)
      }
    }
    expect(primaryHtml).not.toMatch(/\b(?:p|px|py|pt|pr|pb|pl|gap)-\d+\.5\b/)

    // Secondary multi-strip card (priority={false} without id, e.g. Homepage extra strips) opts out automatically
    // so duplicate campaign-cover-<slug> names never appear on the same page:
    const secondaryStripArticle = parseArticle(
      renderToStaticMarkup(
        createElement(CampaignCard, {
          priority: false,
          campaign: campaign(null, { slug: "xay-truong-ban-may" }),
          raised: 50_000_000,
        })
      )
    )
    expect(secondaryStripArticle.children[0].getAttribute("data-view-transition")).toBeNull()

    // Explicit viewTransition override works for boolean and custom CSS ident strings:
    const forcedOnArticle = parseArticle(
      renderToStaticMarkup(
        createElement(CampaignCard, {
          priority: false,
          viewTransition: true,
          campaign: campaign(null, { slug: "xay-truong-ban-may" }),
        })
      )
    )
    expect(forcedOnArticle.children[0].getAttribute("data-view-transition")).toBe("campaign-cover-xay-truong-ban-may")

    const customNamedArticle = parseArticle(
      renderToStaticMarkup(
        createElement(CampaignCard, {
          viewTransition: "99 custom/cover",
          campaign: campaign(null, { slug: "xay-truong-ban-may" }),
        })
      )
    )
    expect(customNamedArticle.children[0].getAttribute("data-view-transition")).toBe("vt-99-custom-cover")

    const forcedOffArticle = parseArticle(
      renderToStaticMarkup(
        createElement(CampaignCard, {
          id: "chien-dich-1",
          viewTransition: false,
          campaign: campaign(null, { slug: "xay-truong-ban-may" }),
        })
      )
    )
    expect(forcedOffArticle.children[0].getAttribute("data-view-transition")).toBeNull()
  })

  it("shows non-interactive realtime (<60s) reconciliation badge on public cards, preserves 5 subgrid tracks, and suppresses it on pre-launch/non-public cards (DOS/Give#879)", () => {
    const html = renderToStaticMarkup(
      createElement(CampaignCard, {
        campaign: campaign({
          display_name: "Quỹ Nhịp Tim Việt",
          kind: "organization",
          verification_status: "verified",
        }),
        raised: 60_000_000,
        isRealtimeReconciled: true,
      })
    )
    const article = parseArticle(html)
    expect(article.children).toHaveLength(5)
    expect(article.className.split(/\s+/)).toContain("grid-rows-subgrid")

    const badge = article.querySelector("[data-realtime-reconcile-badge]")
    expect(badge).not.toBeNull()
    expect(badge?.textContent).toBe("Đối soát tự động <60 giây")
    expect(badge?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    // Strictly non-interactive on cards: zero <button> or <InfoTip> inside clickable card
    expect(article.querySelector("button")).toBeNull()
    expect(article.querySelector('[role="tooltip"]')).toBeNull()
    // Forbids half-step spacing on card layout (allowing Badge `wrap`'s official `py-0.5` only)
    expect(html).not.toMatch(/\b(?:p|px|pt|pr|pb|pl|gap)-\d+\.5\b/)
    expect(html).not.toMatch(/\bpy-[1-9]\d*\.5\b/)

    // Suppressed on pre-launch approved and non-public statuses
    for (const status of ["approved", "draft", "in_review", "changes_requested", "suspended", "cancelled"] as const) {
      const suppressed = renderToStaticMarkup(
        createElement(CampaignCard, {
          campaign: campaign(null, { status }),
          isRealtimeReconciled: true,
        })
      )
      expect(suppressed, status).not.toContain("Đối soát tự động")
    }
  })

  it("caps badges per card at max 2 (TypeBadge + at most 1 trust/match badge), prioritizing Sponsor Match > Impact Report > Realtime (DOS/Give#901 & #1027)", () => {
    const activeBadge = {
      ratioLabel: "1:1",
      maxCapVnd: 50_000_000,
      sponsorCount: 1,
      isActive: true,
    }

    const html = renderToStaticMarkup(
      createElement(CampaignCard, {
        campaign: campaign({
          display_name: "Quỹ Nhịp Tim Việt",
          kind: "organization",
          verification_status: "verified",
        }),
        raised: 60_000_000,
        hasImpactReport: true,
        isRealtimeReconciled: true,
        sponsorMatch: activeBadge,
      })
    )
    const article = parseArticle(html)
    // Exact 5 direct subgrid tracks preserved (0px row drift)
    expect(article.children).toHaveLength(5)
    expect(article.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["row-span-5", "grid-rows-subgrid", "gap-y-0"])
    )

    // Strictly capped at max 2 badges (TypeBadge + Sponsor Match wins over Impact Report & Realtime)
    const badgeRow = article.querySelector("[data-card-badges]")!
    expect(badgeRow.children).toHaveLength(2)
    const sponsorBadge = article.querySelector("[data-sponsor-match-badge]")
    expect(sponsorBadge).not.toBeNull()
    expect(sponsorBadge?.textContent).toBe("Đối ứng 1:1")
    expect(article.querySelector("[data-realtime-reconcile-badge]")).toBeNull()
    expect(html).not.toContain("Có báo cáo tổng kết")
    // Strictly non-interactive & semantic tokens only
    expect(article.querySelector("button")).toBeNull()
    expect(article.querySelector('[role="tooltip"]')).toBeNull()
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
    expect(html).not.toMatch(/\b(?:p|px|pt|pr|pb|pl|gap)-\d+\.5\b/)
    expect(html).not.toMatch(/\bpy-[1-9]\d*\.5\b/)

    // When Sponsor Match is absent, Impact Report takes the single secondary badge slot over Realtime (max 2)
    const impactAndRealtimeArticle = parseArticle(
      renderToStaticMarkup(
        createElement(CampaignCard, {
          campaign: campaign(null, { status: "live" }),
          hasImpactReport: true,
          isRealtimeReconciled: true,
        })
      )
    )
    expect(impactAndRealtimeArticle.querySelector("[data-card-badges]")?.children).toHaveLength(2)
    expect(impactAndRealtimeArticle.textContent).toContain("Có báo cáo tổng kết")
    expect(impactAndRealtimeArticle.querySelector("[data-realtime-reconcile-badge]")).toBeNull()

    // Suppressed when sponsor match is inactive (e.g. fulfilled/paused)
    const inactiveHtml = renderToStaticMarkup(
      createElement(CampaignCard, {
        campaign: campaign(null, { status: "live" }),
        sponsorMatch: { ...activeBadge, isActive: false },
      })
    )
    expect(inactiveHtml).not.toContain("data-sponsor-match-badge")
    expect(inactiveHtml).not.toContain("Đối ứng 1:1")

    // Suppressed on reward (`back`) campaigns
    const backHtml = renderToStaticMarkup(
      createElement(CampaignCard, {
        campaign: campaign(null, { type: "back", status: "live" }),
        sponsorMatch: activeBadge,
      })
    )
    expect(backHtml).not.toContain("data-sponsor-match-badge")
    expect(backHtml).not.toContain("Đối ứng 1:1")

    // Suppressed on ended/settling public statuses and pre-launch/non-public statuses (DOS/Give#914)
    for (const status of [
      "settling",
      "succeeded",
      "failed",
      "closed",
      "approved",
      "draft",
      "in_review",
      "changes_requested",
      "suspended",
      "cancelled",
    ] as const) {
      const suppressed = renderToStaticMarkup(
        createElement(CampaignCard, {
          campaign: campaign(null, { status, ends_at: "2999-01-01T00:00:00Z" }),
          sponsorMatch: activeBadge,
        })
      )
      expect(suppressed, status).not.toContain("data-sponsor-match-badge")
      expect(suppressed, status).not.toContain("Đối ứng 1:1")
    }

    // Suppressed on live give campaigns that have already expired (ends_at in the past) or have unparseable ends_at (DOS/Give#914)
    for (const ends_at of ["2026-01-01T00:00:00Z", "not-a-date"] as const) {
      const expiredHtml = renderToStaticMarkup(
        createElement(CampaignCard, {
          campaign: campaign(null, { status: "live", ends_at }),
          sponsorMatch: activeBadge,
        })
      )
      expect(expiredHtml, ends_at).not.toContain("data-sponsor-match-badge")
      expect(expiredHtml, ends_at).not.toContain("Đối ứng 1:1")
    }

    // Shown on live give campaign with a future end date (days > 0)
    const liveFutureHtml = renderToStaticMarkup(
      createElement(CampaignCard, {
        campaign: campaign(null, { status: "live", ends_at: "2999-01-01T00:00:00Z" }),
        sponsorMatch: activeBadge,
      })
    )
    expect(liveFutureHtml).toContain("data-sponsor-match-badge")
    expect(liveFutureHtml).toContain("Đối ứng 1:1")
  })

  it("wraps secondary multi-word badges inside a min-w-0 badge row on narrow mobile cards (DOS/Give#1336)", () => {
    const impactArticle = parseArticle(
      renderToStaticMarkup(
        createElement(CampaignCard, {
          campaign: campaign(null, { status: "live" }),
          hasImpactReport: true,
        })
      )
    )
    const badgeRow = impactArticle.querySelector("[data-card-badges]")!
    expect(badgeRow.className.split(/\s+/)).toEqual(expect.arrayContaining(["flex", "min-w-0", "flex-wrap"]))
    const impactBadge = Array.from(badgeRow.querySelectorAll("span")).find(
      (el) => el.textContent?.trim() === "Có báo cáo tổng kết"
    )!
    expect(impactBadge).toBeDefined()
    expect(impactBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(impactBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")

    const sponsorArticle = parseArticle(
      renderToStaticMarkup(
        createElement(CampaignCard, {
          campaign: campaign(null, { status: "live", ends_at: "2999-01-01T00:00:00Z" }),
          sponsorMatch: { ratioLabel: "1:1", maxCapVnd: 50_000_000, sponsorCount: 1, isActive: true },
        })
      )
    )
    const sponsorBadge = sponsorArticle.querySelector("[data-sponsor-match-badge]")!
    expect(sponsorBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
  })
})
