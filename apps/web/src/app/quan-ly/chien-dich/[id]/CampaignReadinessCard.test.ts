// @vitest-environment happy-dom
import { Window } from "happy-dom"
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { evaluateCampaignReadiness, MIN_STORY_LENGTH } from "@/lib/campaign-readiness"

import { CampaignReadinessCard, EditorDisclosureAutoOpen } from "./CampaignReadinessCard"

const NOW = new Date("2026-12-01T00:00:00.000Z")

describe("CampaignReadinessCard 4-stage stepper & checklist (DOS/Give#732)", () => {
  it("renders the 4-stage macro stepper with jump links, InfoTip, and item checklist for an owner", () => {
    const readiness = evaluateCampaignReadiness({
      campaign: {
        type: "give",
        title: "Xây thư viện vùng cao",
        category_id: null,
        summary: "Trang bị tủ sách cho học sinh.",
        story: "A".repeat(MIN_STORY_LENGTH),
        beneficiary_name: "Điểm trường Bản Lác",
        goal_amount: 50_000_000,
        min_contribution: 20_000,
        stretch_goal_amount: null,
        starts_at: null,
        ends_at: "2026-12-30T00:00:00.000Z",
        cover_media_id: null,
        cover: null,
      },
      isOwner: true,
      accounts: {
        bound: null,
        boundUnusable: null,
        submitBlocked: "Chưa gắn tài khoản.",
      },
      now: NOW,
    })

    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(createElement(CampaignReadinessCard, { readiness, isOwner: true }))

    const card = doc.querySelector("#readiness")!
    expect(card).not.toBeNull()
    expect(card.querySelector("#readiness_overview_tip")?.getAttribute("data-slot")).toBe("infotip-popover")

    const stages = [...card.querySelectorAll("[data-readiness-stages] > li")]
    expect(stages).toHaveLength(4)
    expect(
      stages.map((li) => ({
        id: li.getAttribute("data-readiness-stage"),
        status: li.getAttribute("data-stage-status"),
        current: li.getAttribute("aria-current"),
        href: li.querySelector("a")?.getAttribute("href"),
      }))
    ).toEqual([
      { id: "profile_verification", status: "complete", current: null, href: "#receiving-account" },
      { id: "vietqr_account", status: "current", current: "step", href: "#receiving-account" },
      { id: "content_milestones", status: "upcoming", current: null, href: "#category_id" },
      { id: "submit_review", status: "upcoming", current: null, href: "#status" },
    ])

    // No nested .card inside .card
    expect(card.querySelectorAll(".card")).toHaveLength(0)

    const itemLinks = [...card.querySelectorAll("[data-readiness-items] a[href^='#']")].map((a) =>
      a.getAttribute("href")
    )
    expect(itemLinks).toEqual(["#category_id", "#receiving-account", "#cover-image"])
  })

  it("renders non-link owner stages for a co-organizer editor so owner-only anchors are never linked", () => {
    const readiness = evaluateCampaignReadiness({
      campaign: {
        type: "give",
        title: "Xây thư viện vùng cao",
        category_id: "cat-1",
        summary: "Trang bị tủ sách cho học sinh.",
        story: "A".repeat(MIN_STORY_LENGTH),
        beneficiary_name: "Điểm trường Bản Lác",
        goal_amount: 50_000_000,
        min_contribution: 20_000,
        stretch_goal_amount: null,
        starts_at: null,
        ends_at: "2026-12-30T00:00:00.000Z",
        cover_media_id: "media-1",
        cover: { storage_path: "campaigns/c1/cover.webp" },
      },
      isOwner: false,
      accounts: null,
      now: NOW,
    })

    const doc = new Window().document
    doc.body.innerHTML = renderToStaticMarkup(createElement(CampaignReadinessCard, { readiness, isOwner: false }))

    const card = doc.querySelector("#readiness")!
    expect(card.querySelector('a[href="#receiving-account"]')).toBeNull()
    expect(card.querySelector('a[href="#status"]')).toBeNull()
    const stageLinks = [...card.querySelectorAll("[data-readiness-stages] a")].map((a) => a.getAttribute("href"))
    expect(stageLinks).toEqual(["#content"])
  })

  it("renders owner-only reconciliation mode guidance when an account is attached, and hides it for #264 co-organizers or unbound drafts (DOS/Give#925)", () => {
    const readyCampaign = {
      type: "give" as const,
      title: "Xây thư viện vùng cao",
      category_id: "cat-1",
      summary: "Trang bị tủ sách cho học sinh.",
      story: "A".repeat(MIN_STORY_LENGTH),
      beneficiary_name: "Điểm trường Bản Lác",
      goal_amount: 50_000_000,
      min_contribution: 20_000,
      stretch_goal_amount: null,
      starts_at: null,
      ends_at: "2026-12-30T00:00:00.000Z",
      cover_media_id: "media-1",
      cover: { storage_path: "campaigns/c1/cover.webp" },
    }
    const boundReadiness = evaluateCampaignReadiness({
      campaign: readyCampaign,
      isOwner: true,
      accounts: {
        bound: { verification_status: "verified" },
        boundUnusable: null,
        submitBlocked: null,
      },
      now: NOW,
    })

    // 1. Owner + Tingee enabled + eligible bank + account realtime ready -> shows <RealtimeReconcileBadge /> & InfoTip, no /quan-ly/tai-khoan link
    const realtimeDoc = new Window().document
    realtimeDoc.body.innerHTML = renderToStaticMarkup(
      createElement(CampaignReadinessCard, {
        readiness: boundReadiness,
        isOwner: true,
        reconciliationHint: {
          isRealtimeEnabled: true,
          isAccountRealtimeReady: true,
          isBankEligibleForRealtime: true,
          isRealtimePending: false,
        },
      })
    )
    const realtimeHint = realtimeDoc.querySelector('[data-readiness-reconciliation-hint="realtime"]')
    expect(realtimeHint).not.toBeNull()
    expect(realtimeHint?.querySelector("[data-realtime-reconcile-badge]")?.textContent).toContain(
      "Đối soát tự động <60 giây"
    )
    expect(realtimeHint?.querySelector("#readiness_reconciliation_tip")?.getAttribute("data-slot")).toBe(
      "infotip-popover"
    )
    expect(realtimeHint?.querySelector("[data-readiness-reconciliation-accounts-link]")).toBeNull()
    expect(realtimeDoc.querySelectorAll("#readiness .card")).toHaveLength(0)
    expect(realtimeDoc.body.innerHTML).not.toContain("rounded-full")
    expect(realtimeDoc.body.innerHTML).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow)-/
    )

    // 1b. Owner + Tingee enabled + eligible bank + pending confirmation -> pending badge + InfoTip + /quan-ly/tai-khoan check CTA
    const pendingDoc = new Window().document
    pendingDoc.body.innerHTML = renderToStaticMarkup(
      createElement(CampaignReadinessCard, {
        readiness: boundReadiness,
        isOwner: true,
        reconciliationHint: {
          isRealtimeEnabled: true,
          isAccountRealtimeReady: false,
          isBankEligibleForRealtime: true,
          isRealtimePending: true,
        },
      })
    )
    const pendingHint = pendingDoc.querySelector('[data-readiness-reconciliation-hint="realtime_pending"]')
    expect(pendingHint).not.toBeNull()
    const pendingBadge = pendingHint?.querySelector("[data-readiness-reconciliation-pending-badge]")
    expect(pendingBadge?.textContent).toContain("Đang chờ xác nhận <60 giây")
    expect(pendingHint?.className.split(/\s+/)).toContain("min-w-0")
    expect(pendingBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(pendingBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(pendingHint?.querySelector("[data-realtime-reconcile-badge]")).toBeNull()
    expect(pendingHint?.querySelector("#readiness_reconciliation_tip")?.getAttribute("data-slot")).toBe(
      "infotip-popover"
    )
    const pendingLink = pendingHint?.querySelector("[data-readiness-reconciliation-accounts-link]")
    expect(pendingLink?.getAttribute("href")).toBe("/quan-ly/tai-khoan")
    expect(pendingLink?.textContent).toContain("Kiểm tra tại Tài khoản nhận tiền →")
    expect(pendingLink?.className.split(/\s+/)).toContain("min-h-11")
    expect(pendingDoc.body.innerHTML).not.toContain("rounded-full")
    expect(pendingDoc.body.innerHTML).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow)-/
    )

    // 2. Owner + Tingee enabled + eligible bank + NOT linked -> 47-bank statement hint + InfoTip + /quan-ly/tai-khoan upgrade link
    const upgradeDoc = new Window().document
    upgradeDoc.body.innerHTML = renderToStaticMarkup(
      createElement(CampaignReadinessCard, {
        readiness: boundReadiness,
        isOwner: true,
        reconciliationHint: {
          isRealtimeEnabled: true,
          isAccountRealtimeReady: false,
          isBankEligibleForRealtime: true,
          isRealtimePending: false,
        },
      })
    )
    const upgradeHint = upgradeDoc.querySelector('[data-readiness-reconciliation-hint="statement_upgradeable"]')
    expect(upgradeHint).not.toBeNull()
    expect(upgradeHint?.textContent).toContain("47 ngân hàng")
    expect(upgradeHint?.querySelector("[data-realtime-reconcile-badge]")).toBeNull()
    expect(upgradeHint?.querySelector("#readiness_reconciliation_tip")?.getAttribute("data-slot")).toBe(
      "infotip-popover"
    )
    const accountsLink = upgradeHint?.querySelector("[data-readiness-reconciliation-accounts-link]")
    expect(accountsLink?.getAttribute("href")).toBe("/quan-ly/tai-khoan")
    expect(accountsLink?.textContent).toContain("Bật tại Tài khoản nhận tiền →")
    expect(accountsLink?.className.split(/\s+/)).toContain("min-h-11")

    // 2b. Owner + Tingee enabled + statement-only bank (outside TINGEE_ENABLED_BANKS, e.g. Techcombank/VietinBank) -> honest 47-bank statement status with NO /quan-ly/tai-khoan CTA (even if stale ready/pending flags passed)
    for (const staleFlags of [
      { isAccountRealtimeReady: false, isRealtimePending: false },
      { isAccountRealtimeReady: true, isRealtimePending: false },
      { isAccountRealtimeReady: false, isRealtimePending: true },
    ]) {
      const statementOnlyBankDoc = new Window().document
      statementOnlyBankDoc.body.innerHTML = renderToStaticMarkup(
        createElement(CampaignReadinessCard, {
          readiness: boundReadiness,
          isOwner: true,
          reconciliationHint: {
            isRealtimeEnabled: true,
            isBankEligibleForRealtime: false,
            ...staleFlags,
          },
        })
      )
      const bankHint = statementOnlyBankDoc.querySelector('[data-readiness-reconciliation-hint="statement_only"]')
      expect(bankHint).not.toBeNull()
      expect(bankHint?.textContent).toContain("47 ngân hàng")
      expect(bankHint?.textContent).not.toContain("<60 giây")
      expect(bankHint?.querySelector("[data-realtime-reconcile-badge]")).toBeNull()
      expect(bankHint?.querySelector("[data-readiness-reconciliation-accounts-link]")).toBeNull()
    }

    // 3. Owner + Safe Mode (!isRealtimeEnabled) -> fails closed to 47-bank statement only, zero <60s or /quan-ly/tai-khoan CTA
    for (const isAccountRealtimeReady of [false, true]) {
      const safeDoc = new Window().document
      safeDoc.body.innerHTML = renderToStaticMarkup(
        createElement(CampaignReadinessCard, {
          readiness: boundReadiness,
          isOwner: true,
          reconciliationHint: {
            isRealtimeEnabled: false,
            isAccountRealtimeReady,
            isBankEligibleForRealtime: true,
            isRealtimePending: true,
          },
        })
      )
      const safeHint = safeDoc.querySelector('[data-readiness-reconciliation-hint="statement_only"]')
      expect(safeHint).not.toBeNull()
      expect(safeHint?.textContent).toContain("47 ngân hàng")
      expect(safeHint?.textContent).not.toContain("<60 giây")
      expect(safeHint?.querySelector("[data-realtime-reconcile-badge]")).toBeNull()
      expect(safeHint?.querySelector("[data-readiness-reconciliation-accounts-link]")).toBeNull()
      expect(safeHint?.querySelector("#readiness_reconciliation_tip")?.getAttribute("data-slot")).toBe(
        "infotip-popover"
      )
    }

    // 4. Owner with NO bound account -> omits reconciliation hint completely
    const unboundReadiness = evaluateCampaignReadiness({
      campaign: readyCampaign,
      isOwner: true,
      accounts: {
        bound: null,
        boundUnusable: null,
        submitBlocked: "Chưa gắn tài khoản.",
      },
      now: NOW,
    })
    const unboundDoc = new Window().document
    unboundDoc.body.innerHTML = renderToStaticMarkup(
      createElement(CampaignReadinessCard, {
        readiness: unboundReadiness,
        isOwner: true,
        reconciliationHint: {
          isRealtimeEnabled: true,
          isAccountRealtimeReady: false,
          isBankEligibleForRealtime: true,
        },
      })
    )
    expect(unboundDoc.querySelector("[data-readiness-reconciliation-hint]")).toBeNull()

    // 5. #264 co-organizer (isOwner === false) -> strictly hides reconciliation hint even if caller passes one
    const editorReadiness = evaluateCampaignReadiness({
      campaign: readyCampaign,
      isOwner: false,
      accounts: null,
      now: NOW,
    })
    const editorDoc = new Window().document
    editorDoc.body.innerHTML = renderToStaticMarkup(
      createElement(CampaignReadinessCard, {
        readiness: editorReadiness,
        isOwner: false,
        reconciliationHint: {
          isRealtimeEnabled: true,
          isAccountRealtimeReady: true,
          isBankEligibleForRealtime: true,
          isRealtimePending: false,
        },
      })
    )
    expect(editorDoc.querySelector("[data-readiness-reconciliation-hint]")).toBeNull()
    expect(editorDoc.querySelector("[data-realtime-reconcile-badge]")).toBeNull()
    expect(editorDoc.querySelector('a[href="/quan-ly/tai-khoan"]')).toBeNull()
  })

  it("keeps incomplete items visible while collapsing completed checks into a native <details> disclosure (DOS/Give#1051)", () => {
    // 1. Partially complete draft: incomplete items in [data-readiness-items], passed items collapsed in [data-readiness-completed]
    const partialReadiness = evaluateCampaignReadiness({
      campaign: {
        type: "give",
        title: "Xây thư viện vùng cao",
        category_id: null,
        summary: "Trang bị tủ sách cho học sinh.",
        story: "A".repeat(MIN_STORY_LENGTH),
        beneficiary_name: "Điểm trường Bản Lác",
        goal_amount: 50_000_000,
        min_contribution: 10_000,
        stretch_goal_amount: null,
        starts_at: null,
        ends_at: "2026-12-30T00:00:00.000Z",
        cover_media_id: null,
        cover: null,
      },
      isOwner: true,
      accounts: {
        bound: null,
        boundUnusable: null,
        submitBlocked: "Chưa gắn tài khoản.",
      },
      now: NOW,
    })

    const partialDoc = new Window().document
    partialDoc.body.innerHTML = renderToStaticMarkup(
      createElement(CampaignReadinessCard, { readiness: partialReadiness, isOwner: true })
    )
    const incompleteRows = [...partialDoc.querySelectorAll("[data-readiness-items] > li")]
    expect(incompleteRows).toHaveLength(3)
    const completedDetails = partialDoc.querySelector("[data-readiness-completed]")
    expect(completedDetails).not.toBeNull()
    expect(completedDetails?.hasAttribute("open")).toBe(false)
    expect(completedDetails?.querySelector("summary")?.textContent).toContain("Đã hoàn tất 5 mục")
    expect(completedDetails?.querySelector("summary h1, summary h2, summary h3, summary h4")).toBeNull()
    expect(completedDetails?.querySelectorAll("ul > li")).toHaveLength(5)
    expect(partialDoc.querySelectorAll("#readiness .card")).toHaveLength(0)

    // 2. Fully complete draft (including cover): omits empty [data-readiness-items] and keeps all passed items collapsible
    const fullReadiness = evaluateCampaignReadiness({
      campaign: {
        type: "give",
        title: "Xây thư viện vùng cao",
        category_id: "cat-1",
        summary: "Trang bị tủ sách cho học sinh.",
        story: "A".repeat(MIN_STORY_LENGTH),
        beneficiary_name: "Điểm trường Bản Lác",
        goal_amount: 50_000_000,
        min_contribution: 10_000,
        stretch_goal_amount: null,
        starts_at: null,
        ends_at: "2026-12-30T00:00:00.000Z",
        cover_media_id: "media-1",
        cover: { storage_path: "campaigns/c1/cover.webp" },
      },
      isOwner: true,
      accounts: {
        bound: { verification_status: "verified" },
        boundUnusable: null,
        submitBlocked: null,
      },
      now: NOW,
    })
    const fullDoc = new Window().document
    fullDoc.body.innerHTML = renderToStaticMarkup(
      createElement(CampaignReadinessCard, { readiness: fullReadiness, isOwner: true })
    )
    expect(fullDoc.querySelector("[data-readiness-items]")).toBeNull()
    const fullCompleted = fullDoc.querySelector("[data-readiness-completed]")
    expect(fullCompleted).not.toBeNull()
    expect(fullCompleted?.hasAttribute("open")).toBe(false)
    expect(fullCompleted?.className).not.toContain("border-t")
    expect(fullCompleted?.querySelectorAll("ul > li")).toHaveLength(8)

    // 3. Zero passed items: omits [data-readiness-completed] and renders all incomplete items directly
    const emptyReadiness = evaluateCampaignReadiness({
      campaign: {
        type: "give",
        title: "Ngắn",
        category_id: null,
        summary: "",
        story: "",
        beneficiary_name: "",
        goal_amount: 5_000,
        min_contribution: 10_000,
        stretch_goal_amount: null,
        starts_at: null,
        ends_at: null,
        cover_media_id: null,
        cover: null,
      },
      isOwner: true,
      accounts: {
        bound: null,
        boundUnusable: null,
        submitBlocked: "Chưa gắn tài khoản.",
      },
      now: NOW,
    })
    const emptyDoc = new Window().document
    emptyDoc.body.innerHTML = renderToStaticMarkup(
      createElement(CampaignReadinessCard, { readiness: emptyReadiness, isOwner: true })
    )
    expect(emptyDoc.querySelector("[data-readiness-completed]")).toBeNull()
    expect(emptyDoc.querySelectorAll("[data-readiness-items] > li")).toHaveLength(8)
  })

  it("auto-opens closed ancestor <details> on anchor clicks, hashchange, programmatic AI-coach input, and constraint-validation invalid events (DOS/Give#1051)", async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const container = document.createElement("div")
    container.innerHTML = `
      <nav>
        <a id="toc-milestones" href="#milestones">Các mốc mục tiêu</a>
        <a id="toc-video" href="#pitch-video">Video giới thiệu</a>
      </nav>
      <details id="advanced-details" data-content-advanced-settings>
        <summary>Cài đặt nâng cao</summary>
        <input id="min_contribution" name="min_contribution" required />
      </details>
      <details id="milestones-details" data-optional-section="milestones">
        <summary>Các mốc mục tiêu</summary>
        <section id="milestones"><input id="milestone_title" /></section>
      </details>
      <details id="video-details" data-optional-section="pitch-video">
        <summary>Video giới thiệu</summary>
        <section id="pitch-video"></section>
      </details>
      <details id="faqs-outer" data-optional-section="faqs">
        <summary>Câu hỏi thường gặp</summary>
        <section id="faqs">
          <details id="faqs-inner">
            <summary>Thêm câu hỏi thường gặp</summary>
            <input id="new_faq_question" />
          </details>
        </section>
      </details>
      <div id="mount-root"></div>
    `
    document.body.append(container)
    const mountNode = container.querySelector("#mount-root")!
    const root = createRoot(mountNode)

    try {
      await act(async () => {
        root.render(createElement(EditorDisclosureAutoOpen))
      })

      const milestonesDetails = container.querySelector<HTMLDetailsElement>("#milestones-details")!
      const videoDetails = container.querySelector<HTMLDetailsElement>("#video-details")!
      const faqsOuter = container.querySelector<HTMLDetailsElement>("#faqs-outer")!
      const faqsInner = container.querySelector<HTMLDetailsElement>("#faqs-inner")!
      const advancedDetails = container.querySelector<HTMLDetailsElement>("#advanced-details")!

      // 1. Clicking a TOC / AI-precheck anchor link synchronously opens its closed ancestor <details>
      expect(milestonesDetails.open).toBe(false)
      container.querySelector<HTMLAnchorElement>("#toc-milestones")!.click()
      expect(milestonesDetails.open).toBe(true)

      // 2. hashchange reveals the closed disclosure target (Safari < 26 / Firefox < 139 fallback)
      expect(videoDetails.open).toBe(false)
      window.location.hash = "#pitch-video"
      window.dispatchEvent(new Event("hashchange"))
      expect(videoDetails.open).toBe(true)

      // 3. Programmatic `input` event (CampaignPreflightAssistant applyFaq) opens BOTH inner and outer <details>
      expect(faqsOuter.open).toBe(false)
      expect(faqsInner.open).toBe(false)
      const faqInput = container.querySelector<HTMLInputElement>("#new_faq_question")!
      faqInput.value = "Tiền đi đâu?"
      faqInput.dispatchEvent(new Event("input", { bubbles: true }))
      expect(faqsInner.open).toBe(true)
      expect(faqsOuter.open).toBe(true)

      // 4. HTML5 constraint-validation `invalid` event opens re-collapsed advanced settings synchronously
      expect(advancedDetails.open).toBe(false)
      const minInput = container.querySelector<HTMLInputElement>("#min_contribution")!
      minInput.dispatchEvent(new Event("invalid", { bubbles: false, cancelable: true }))
      expect(advancedDetails.open).toBe(true)
    } finally {
      window.location.hash = ""
      act(() => root.unmount())
      container.remove()
    }
  })

  it("wraps readiness status badges inside a min-w-0 flex-wrap header row (DOS/Give#1358)", () => {
    const assertWrapped = (
      el: { className: string; parentElement?: { className: string } | null } | undefined | null
    ) => {
      expect(el).toBeDefined()
      expect(el).not.toBeNull()
      const classes = el!.className.split(/\s+/)
      expect(classes).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(classes).not.toContain("whitespace-nowrap")
      expect(el!.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["flex", "min-w-0", "flex-wrap"])
      )
    }

    const incompleteReadiness = evaluateCampaignReadiness({
      campaign: {
        type: "give",
        title: "Xây thư viện vùng cao",
        category_id: null,
        summary: "Trang bị tủ sách cho học sinh.",
        story: "A".repeat(MIN_STORY_LENGTH),
        beneficiary_name: "Điểm trường Bản Lác",
        goal_amount: 50_000_000,
        min_contribution: 20_000,
        stretch_goal_amount: null,
        starts_at: null,
        ends_at: "2026-12-30T00:00:00.000Z",
        cover_media_id: null,
        cover: null,
      },
      isOwner: true,
      accounts: { bound: null, boundUnusable: null, submitBlocked: "Chưa gắn tài khoản." },
      now: NOW,
    })

    const doc1 = new Window().document
    doc1.body.innerHTML = renderToStaticMarkup(
      createElement(CampaignReadinessCard, { readiness: incompleteReadiness, isOwner: true })
    )
    const missingBadge = Array.from(doc1.querySelectorAll("#readiness span.rounded.font-semibold")).find((el) =>
      el.textContent?.includes("mục bắt buộc")
    )
    assertWrapped(missingBadge)

    const readyReadiness = evaluateCampaignReadiness({
      campaign: {
        type: "give",
        title: "Xây thư viện vùng cao",
        category_id: "cat-1",
        summary: "Trang bị tủ sách cho học sinh.",
        story: "A".repeat(MIN_STORY_LENGTH),
        beneficiary_name: "Điểm trường Bản Lác",
        goal_amount: 50_000_000,
        min_contribution: 20_000,
        stretch_goal_amount: null,
        starts_at: null,
        ends_at: "2026-12-30T00:00:00.000Z",
        cover_media_id: "media-1",
        cover: { storage_path: "campaigns/c1/cover.webp" },
      },
      isOwner: false,
      accounts: null,
      now: NOW,
    })

    const doc2 = new Window().document
    doc2.body.innerHTML = renderToStaticMarkup(
      createElement(CampaignReadinessCard, { readiness: readyReadiness, isOwner: false })
    )
    const readyBadge = Array.from(doc2.querySelectorAll("#readiness span.rounded.font-semibold")).find(
      (el) => el.textContent?.trim() === "Nội dung đã đầy đủ"
    )
    assertWrapped(readyBadge)
  })
})
