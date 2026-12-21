import { describe, expect, it } from "vitest"

import {
  buildCampaignCsrProposalHref,
  buildCampaignCsrScenario,
  buildOrganizerLaunchKit,
  isOrganizerLaunchKitEligible,
  isOrganizerLaunchPosterEligible,
  ORGANIZER_LAUNCH_KIT_SECTION_ID,
  organizerLaunchKitHref,
  resolveLaunchKitOrigin,
  sanitizeOutreachTitle,
  type OrganizerLaunchKitCampaignInput,
} from "./organizer-launch-kit"

const NOW = new Date("2026-12-16T10:00:00.000Z")

function sampleCampaign(overrides: Partial<OrganizerLaunchKitCampaignInput> = {}): OrganizerLaunchKitCampaignInput {
  return {
    slug: "hoc-bong-vung-cao-2026",
    title: "Học bổng Tiếp sức đến trường vùng cao 2026",
    type: "give",
    status: "live",
    goal_amount: 150_000_000,
    starts_at: "2026-12-01T00:00:00.000Z",
    ends_at: "2027-01-31T00:00:00.000Z",
    prelaunch_public: false,
    payments_stopped_at: null,
    ...overrides,
  }
}

describe("organizer-launch-kit (DOS/Give#798)", () => {
  it("builds canonical workbench #lan-toa anchor hrefs", () => {
    expect(ORGANIZER_LAUNCH_KIT_SECTION_ID).toBe("lan-toa")
    expect(organizerLaunchKitHref("22222222-2222-4222-8222-222222222222")).toBe(
      "/quan-ly/chien-dich/22222222-2222-4222-8222-222222222222#lan-toa"
    )
  })

  it("resolves canonical display origins matching give.vn and beta.give.vn (#785)", () => {
    expect(resolveLaunchKitOrigin("https://give.vn", "https://beta.give.vn")).toBe("https://give.vn")
    expect(resolveLaunchKitOrigin("https://give-git-dev-metados.vercel.app", "https://beta.give.vn")).toBe(
      "https://beta.give.vn"
    )
    expect(resolveLaunchKitOrigin(undefined, "")).toBe("https://give.vn")
    expect(resolveLaunchKitOrigin("javascript:alert(1)", "ftp://evil.example")).toBe("https://give.vn")
  })

  it("scrubs control chars, HTML brackets, emails, phones, and 9+ digit account numbers from outreach titles", () => {
    const cleaned = sanitizeOutreachTitle("Cầu dân sinh 2026 <script>x</script> a@b.vn 0901234567 STK 0011001234567")
    expect(cleaned).toBe("Cầu dân sinh 2026 scriptx/script STK")
    expect(sanitizeOutreachTitle("Cầu dân sinh STK19034567890123")).toBe("Cầu dân sinh STK")
    expect(sanitizeOutreachTitle("   ")).toBe("Chiến dịch trên Give.vn")
  })

  it("gates kit eligibility strictly on isPublicCampaignVisible and valid slugs", () => {
    for (const status of ["draft", "in_review", "changes_requested", "suspended", "cancelled"] as const) {
      expect(isOrganizerLaunchKitEligible(sampleCampaign({ status }), NOW)).toBe(false)
      expect(buildOrganizerLaunchKit({ campaign: sampleCampaign({ status }), isOwner: true, now: NOW })).toBeNull()
    }

    // Approved without public prelaunch or with past starts_at is NOT publicly visible
    expect(
      isOrganizerLaunchKitEligible(
        sampleCampaign({ status: "approved", prelaunch_public: false, starts_at: "2027-01-10T00:00:00.000Z" }),
        NOW
      )
    ).toBe(false)
    expect(
      isOrganizerLaunchKitEligible(
        sampleCampaign({ status: "approved", prelaunch_public: true, starts_at: "2026-12-01T00:00:00.000Z" }),
        NOW
      )
    ).toBe(false)

    // Approved with prelaunch_public === true and future starts_at IS eligible
    expect(
      isOrganizerLaunchKitEligible(
        sampleCampaign({ status: "approved", prelaunch_public: true, starts_at: "2027-01-10T00:00:00.000Z" }),
        NOW
      )
    ).toBe(true)

    // Invalid slugs fail closed
    expect(isOrganizerLaunchKitEligible(sampleCampaign({ slug: "../evil" }), NOW)).toBe(false)
    expect(isOrganizerLaunchKitEligible(sampleCampaign({ slug: "a".repeat(81) }), NOW)).toBe(false)
  })

  it("gates printable A4/A5 poster links and /sao-ke links so zero rendered or copied URLs can 404", () => {
    // 1. Live active campaign with healthy totals -> both statement & A4/A5 posters enabled
    const liveKit = buildOrganizerLaunchKit({
      campaign: sampleCampaign({ status: "live", type: "give" }),
      totals: { raisedVnd: 60_000_000, supportersCount: 42, payments_stopped_at: null },
      isOwner: true,
      serverOrigin: "https://give-git-dev-metados.vercel.app",
      browserOrigin: "https://beta.give.vn",
      now: NOW,
    })!
    expect(liveKit).not.toBeNull()
    expect(liveKit.stage).toBe("live")
    expect(liveKit.origin).toBe("https://beta.give.vn")
    expect(liveKit.campaignUrl).toBe("https://beta.give.vn/chien-dich/hoc-bong-vung-cao-2026")
    expect(liveKit.statementPath).toBe("/chien-dich/hoc-bong-vung-cao-2026/sao-ke")
    expect(liveKit.statementUrl).toBe("https://beta.give.vn/chien-dich/hoc-bong-vung-cao-2026/sao-ke")
    expect(liveKit.posterA4Href).toBe("/chien-dich/hoc-bong-vung-cao-2026/ap-phich")
    expect(liveKit.posterA5Href).toBe("/chien-dich/hoc-bong-vung-cao-2026/ap-phich?size=a5")
    expect(liveKit.posterIneligibleReason).toBeNull()
    expect(liveKit.csrProposalHref).not.toBeNull()
    const liveCsrParams = new URLSearchParams(liveKit.csrProposalHref!.split("?")[1])
    expect(liveKit.csrProposalHref!.startsWith("/de-xuat-csr?")).toBe(true)
    expect(liveCsrParams.get("cap")).toBe("75000000")
    expect(liveCsrParams.get("goal")).toBe("150000000")
    expect(liveCsrParams.get("ratio")).toBe("1:1")
    expect(liveCsrParams.get("title")).toBe("Học bổng Tiếp sức đến trường vùng cao 2026")
    expect(liveCsrParams.get("days")).toBe("46")

    // 2. Live back campaign is also eligible for printable posters when active and not stopped
    const liveBack = sampleCampaign({ status: "live", type: "back" })
    expect(isOrganizerLaunchPosterEligible(liveBack, { payments_stopped_at: null }, NOW)).toBe(true)

    // 3. Live campaign with payments_stopped_at -> stage transitions to ended, posters disabled, statement still live
    const stoppedKit = buildOrganizerLaunchKit({
      campaign: sampleCampaign({ status: "live" }),
      totals: { raisedVnd: 60_000_000, supportersCount: 42, payments_stopped_at: "2026-12-15T00:00:00.000Z" },
      isOwner: true,
      serverOrigin: "https://give.vn",
      now: NOW,
    })!
    expect(stoppedKit.stage).toBe("ended")
    expect(stoppedKit.posterA4Href).toBeNull()
    expect(stoppedKit.posterA5Href).toBeNull()
    expect(stoppedKit.posterIneligibleReason).toBe("payments_stopped")
    expect(stoppedKit.statementPath).toBe("/chien-dich/hoc-bong-vung-cao-2026/sao-ke")

    // 4. Live campaign with missing totals or expired ends_at -> posters fail closed; expired live transitions to ended
    const missingTotalsKit = buildOrganizerLaunchKit({
      campaign: sampleCampaign({ status: "live" }),
      totals: null,
      isOwner: true,
      now: NOW,
    })!
    expect(missingTotalsKit.stage).toBe("live")
    expect(missingTotalsKit.posterA4Href).toBeNull()
    expect(missingTotalsKit.posterIneligibleReason).toBe("unavailable")

    const expiredLiveKit = buildOrganizerLaunchKit({
      campaign: sampleCampaign({ status: "live", ends_at: "2026-12-10T00:00:00.000Z" }),
      totals: { payments_stopped_at: null },
      isOwner: true,
      now: NOW,
    })!
    expect(expiredLiveKit.stage).toBe("ended")
    expect(expiredLiveKit.posterA4Href).toBeNull()
    expect(expiredLiveKit.posterIneligibleReason).toBe("outside_dates")

    // 5. Approved public pre-launch -> posters AND /sao-ke both suppressed (since /sao-ke 404s pre-launch!)
    const prelaunchKit = buildOrganizerLaunchKit({
      campaign: sampleCampaign({
        status: "approved",
        prelaunch_public: true,
        starts_at: "2027-01-10T00:00:00.000Z",
      }),
      totals: null,
      isOwner: true,
      serverOrigin: "https://give.vn",
      now: NOW,
    })!
    expect(prelaunchKit.stage).toBe("prelaunch")
    expect(prelaunchKit.statementPath).toBeNull()
    expect(prelaunchKit.statementUrl).toBeNull()
    expect(prelaunchKit.posterA4Href).toBeNull()
    expect(prelaunchKit.posterA5Href).toBeNull()
    expect(prelaunchKit.posterIneligibleReason).toBe("prelaunch")
    for (const tpl of prelaunchKit.templates) {
      expect(tpl.body).not.toContain("/sao-ke")
      expect(tpl.body).toContain("https://give.vn/chien-dich/hoc-bong-vung-cao-2026")
    }

    // 6. Ended public statuses (settling, succeeded, failed, closed) -> statement enabled, posters suppressed
    for (const status of ["settling", "succeeded", "failed", "closed"] as const) {
      const endedKit = buildOrganizerLaunchKit({
        campaign: sampleCampaign({ status }),
        totals: { raisedVnd: 150_000_000, supportersCount: 120, payments_stopped_at: null },
        isOwner: true,
        now: NOW,
      })!
      expect(endedKit.stage).toBe("ended")
      expect(endedKit.statementPath).toBe("/chien-dich/hoc-bong-vung-cao-2026/sao-ke")
      expect(endedKit.posterA4Href).toBeNull()
      expect(endedKit.posterA5Href).toBeNull()
      expect(endedKit.posterIneligibleReason).toBe("ended")
    }
  })

  it("generates 3 Vietnamese outreach templates and preserves #264 content_only zero-PII isolation", () => {
    // Owner mode with public aggregates
    const ownerKit = buildOrganizerLaunchKit({
      campaign: sampleCampaign({ status: "live", type: "give", goal_amount: 150_000_000 }),
      totals: { raisedVnd: 75_000_000, supportersCount: 58, payments_stopped_at: null },
      isOwner: true,
      serverOrigin: "https://give.vn",
      now: NOW,
    })!
    expect(ownerKit.scope).toBe("owner")
    expect(ownerKit.templates.map((t) => t.id)).toEqual(["launch_post", "statement_update", "ambassador_invite"])
    expect(ownerKit.templates[0].body).toContain("150.000.000")
    expect(ownerKit.templates[0].body).toContain("GV…")
    expect(ownerKit.templates[1].body).toContain("75.000.000")
    expect(ownerKit.templates[1].body).toContain("(50%)")
    expect(ownerKit.templates[1].body).toContain("58 người ủng hộ")
    expect(ownerKit.templates[1].body).toContain("https://give.vn/chien-dich/hoc-bong-vung-cao-2026/sao-ke")
    expect(ownerKit.templates[2].body).toContain("?ref=")

    // #264 co-organizer content_only mode (zero money query, raisedVnd/supportersCount null)
    const editorKit = buildOrganizerLaunchKit({
      campaign: sampleCampaign({ status: "live", type: "back", goal_amount: 200_000_000 }),
      totals: { payments_stopped_at: null },
      isOwner: false,
      serverOrigin: "https://beta.give.vn",
      now: NOW,
    })!
    expect(editorKit.scope).toBe("content_only")
    expect(editorKit.posterA4Href).toBe("/chien-dich/hoc-bong-vung-cao-2026/ap-phich")
    expect(editorKit.templates[1].body).toContain("200.000.000")
    expect(editorKit.templates[1].body).not.toContain("NaN")
    expect(editorKit.templates[1].body).not.toContain("undefined")
    expect(editorKit.templates[1].body).toContain("https://beta.give.vn/chien-dich/hoc-bong-vung-cao-2026/sao-ke")
  })

  it("transitions expired or payments_stopped live campaigns into ended stage (DOS/Give#810)", () => {
    const expiredAtBoundaryKit = buildOrganizerLaunchKit({
      campaign: sampleCampaign({ status: "live", ends_at: NOW.toISOString() }),
      totals: { raisedVnd: 90_000_000, supportersCount: 70, payments_stopped_at: null },
      isOwner: true,
      serverOrigin: "https://give.vn",
      now: NOW,
    })!
    const campaignStoppedKit = buildOrganizerLaunchKit({
      campaign: sampleCampaign({ status: "live", payments_stopped_at: "2026-12-15T08:00:00.000Z" }),
      totals: { raisedVnd: 90_000_000, supportersCount: 70, payments_stopped_at: null },
      isOwner: true,
      serverOrigin: "https://give.vn",
      now: NOW,
    })!

    for (const kit of [expiredAtBoundaryKit, campaignStoppedKit]) {
      expect(kit.stage).toBe("ended")
      expect(kit.posterA4Href).toBeNull()
      expect(kit.posterA5Href).toBeNull()
      expect(kit.templates[0].title).toBe("Bài tổng kết & đối chiếu công khai")
      expect(kit.templates[0].body).toContain("[Tổng kết & đối chiếu]")
      expect(kit.templates[0].body).not.toContain("[Chiến dịch minh bạch]")
      expect(kit.templates[0].body).not.toContain("GV…")
      expect(kit.templates[1].body).toContain("Kết quả ghi nhận trên sổ cái: 90.000.000")
      expect(kit.templates[2].title).toBe("Tin nhắn chia sẻ tổng kết & sao kê")
      expect(kit.templates[2].channelBadge).not.toContain("?ref=")
      expect(kit.templates[2].body).toContain("chia sẻ bản tổng kết và sao kê minh bạch")
      expect(kit.templates[2].body).not.toContain("?ref=")
    }
  })

  it("enriches launch_post and statement_update with <60s wording strictly when isRealtimeReconciled === true (DOS/Give#925)", () => {
    // Default / Safe Mode (omitted or false): never claims <60s or realtime across any stage or type
    for (const type of ["give", "back"] as const) {
      const stages = [
        sampleCampaign({ status: "live", type }),
        sampleCampaign({ status: "live", type, isRealtimeReconciled: false }),
        sampleCampaign({
          status: "approved",
          type,
          prelaunch_public: true,
          starts_at: "2027-01-10T00:00:00.000Z",
          isRealtimeReconciled: false,
        }),
        sampleCampaign({ status: "closed", type, isRealtimeReconciled: false }),
      ]
      for (const campaign of stages) {
        const kit = buildOrganizerLaunchKit({
          campaign,
          totals: { raisedVnd: 50_000_000, supportersCount: 25, payments_stopped_at: null },
          isOwner: true,
          serverOrigin: "https://give.vn",
          now: NOW,
        })!
        expect(kit.isRealtimeReconciled).toBe(false)
        expect(kit.templates[0].body).not.toContain("<60 giây")
        expect(kit.templates[1].body).not.toContain("<60 giây")
        expect(kit.templates[1].body).not.toContain("theo thời gian thực")
      }
    }

    // Active realtime reconciliation (isRealtimeReconciled === true): enriches both launch_post and statement_update
    for (const type of ["give", "back"] as const) {
      const stages = [
        sampleCampaign({ status: "live", type, isRealtimeReconciled: true }),
        sampleCampaign({
          status: "approved",
          type,
          prelaunch_public: true,
          starts_at: "2027-01-10T00:00:00.000Z",
          isRealtimeReconciled: true,
        }),
        sampleCampaign({ status: "closed", type, isRealtimeReconciled: true }),
      ]
      for (const campaign of stages) {
        for (const isOwner of [true, false]) {
          const kit = buildOrganizerLaunchKit({
            campaign,
            totals: isOwner
              ? { raisedVnd: 50_000_000, supportersCount: 25, payments_stopped_at: null }
              : { payments_stopped_at: null },
            isOwner,
            serverOrigin: "https://give.vn",
            now: NOW,
          })!
          expect(kit.isRealtimeReconciled).toBe(true)
          expect(kit.templates[0].body).toContain("đối soát tự động <60 giây")
          expect(kit.templates[1].body).toContain("đối soát tự động <60 giây")
        }
      }
    }
  })

  it("computes zero-PII BigInt-safe csrProposalHref strictly for live/approved give campaigns and suppresses it for back and ended campaigns (DOS/Give#1053)", () => {
    // BigInt-safe 50% cap at multi-trillion VND scale + days clamping 7..90
    const hugeScenario = buildCampaignCsrScenario(
      {
        title: "Quỹ tái thiết hạ tầng cộng đồng",
        goal_amount: BigInt("999999999999999"),
        ends_at: "2027-08-01T00:00:00.000Z",
      },
      NOW
    )
    expect(hugeScenario.goal).toBe(BigInt("999999999999999"))
    expect(hugeScenario.cap).toBe(BigInt("499999999999999"))
    expect(hugeScenario.ratio).toBe("1:1")
    expect(hugeScenario.days).toBe(90)

    const shortHref = buildCampaignCsrProposalHref(
      {
        title: "Hỗ trợ khẩn cấp 3 ngày",
        goal_amount: 40_000_000,
        ends_at: "2026-12-19T10:00:00.000Z",
      },
      NOW
    )
    const shortParams = new URLSearchParams(shortHref.split("?")[1])
    expect(shortParams.get("cap")).toBe("20000000")
    expect(shortParams.get("goal")).toBe("40000000")
    expect(shortParams.get("days")).toBe("7")

    // Zero-PII defense: title containing email or phone is dropped completely by buildCsrProposalHref()
    const piiHref = buildCampaignCsrProposalHref(
      {
        title: "Ủng hộ gấp liên hệ organizer@example.com 0901234567",
        goal_amount: 100_000_000,
        ends_at: null,
      },
      NOW
    )
    const piiParams = new URLSearchParams(piiHref.split("?")[1])
    expect(piiParams.has("title")).toBe(false)
    expect(piiParams.has("days")).toBe(false)
    expect(piiParams.get("cap")).toBe("50000000")
    expect(piiParams.get("goal")).toBe("100000000")
    expect(piiHref).not.toContain("organizer@example.com")
    expect(piiHref).not.toContain("0901234567")

    // Approved public pre-launch give campaign gets prefilled csrProposalHref (measured from starts_at to ends_at)
    const prelaunchGive = buildOrganizerLaunchKit({
      campaign: sampleCampaign({
        type: "give",
        status: "approved",
        prelaunch_public: true,
        goal_amount: 200_000_000,
        starts_at: "2027-01-10T00:00:00.000Z",
        ends_at: "2027-02-24T00:00:00.000Z",
      }),
      isOwner: false,
      now: NOW,
    })!
    expect(prelaunchGive.csrProposalHref).not.toBeNull()
    const prelaunchParams = new URLSearchParams(prelaunchGive.csrProposalHref!.split("?")[1])
    expect(prelaunchParams.get("cap")).toBe("100000000")
    expect(prelaunchParams.get("goal")).toBe("200000000")
    expect(prelaunchParams.get("ratio")).toBe("1:1")
    expect(prelaunchParams.get("days")).toBe("45")

    // Back campaigns (live, prelaunch, ended) NEVER expose csrProposalHref
    for (const backCampaign of [
      sampleCampaign({ type: "back", status: "live" }),
      sampleCampaign({
        type: "back",
        status: "approved",
        prelaunch_public: true,
        starts_at: "2027-01-10T00:00:00.000Z",
      }),
      sampleCampaign({ type: "back", status: "succeeded" }),
    ]) {
      const kit = buildOrganizerLaunchKit({ campaign: backCampaign, isOwner: true, now: NOW })!
      expect(kit.csrProposalHref).toBeNull()
    }

    // goal_amount = 1 omits cap rather than emitting 0n; PII title is scrubbed directly in buildCampaignCsrScenario
    const tinyGoalScenario = buildCampaignCsrScenario(
      {
        title: "Liên hệ test@example.com 0901234567",
        goal_amount: 1,
        ends_at: null,
      },
      NOW
    )
    expect(tinyGoalScenario.goal).toBe(BigInt(1))
    expect(tinyGoalScenario.cap).toBeUndefined()
    expect(tinyGoalScenario.title).toBeUndefined()

    // Ended / stopped / expired give campaigns NEVER expose csrProposalHref (including stopped/expired approved prelaunch)
    for (const endedCampaign of [
      sampleCampaign({ type: "give", status: "settling" }),
      sampleCampaign({ type: "give", status: "succeeded" }),
      sampleCampaign({ type: "give", status: "failed" }),
      sampleCampaign({ type: "give", status: "closed" }),
      sampleCampaign({ type: "give", status: "live", ends_at: "2026-12-10T00:00:00.000Z" }),
      sampleCampaign({ type: "give", status: "live", payments_stopped_at: "2026-12-15T00:00:00.000Z" }),
      sampleCampaign({
        type: "give",
        status: "approved",
        prelaunch_public: true,
        starts_at: "2027-01-10T00:00:00.000Z",
        payments_stopped_at: "2026-12-15T00:00:00.000Z",
      }),
    ]) {
      const kit = buildOrganizerLaunchKit({ campaign: endedCampaign, isOwner: true, now: NOW })!
      expect(kit.csrProposalHref).toBeNull()
    }
  })
})
