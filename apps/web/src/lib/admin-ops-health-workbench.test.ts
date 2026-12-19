import { describe, expect, it } from "vitest"

import type { Db } from "@/lib/campaigns"
import type { OutboxRow } from "@/lib/email-outbox"
import type { ParkedInboundEvent } from "@/lib/inbound"
import { FINANCE_ROLES } from "@/lib/receiving-accounts"
import { fakeDb, op, type Call } from "@/test/fake-db"

import {
  ADMIN_EMAIL_CSV_HEADERS,
  ADMIN_INBOUND_CSV_HEADERS,
  adminEmailExportFilename,
  adminEmailExportHref,
  adminEmailHref,
  adminInboundExportFilename,
  adminInboundExportHref,
  adminInboundHref,
  buildAdminEmailCsv,
  buildAdminInboundCsv,
  classifyInboundError,
  computeAdminEmailWorkbench,
  computeAdminInboundWorkbench,
  computeOnboardingEmailSummary,
  countActiveAdminEmailFilters,
  countActiveAdminInboundFilters,
  fetchAdminEmailWorkbench,
  fetchAdminInboundWorkbench,
  filterAndSortAdminEmailItems,
  filterAndSortAdminInboundItems,
  formatDurationHoursVi,
  formatMaskedEmailRecipient,
  hasActiveAdminEmailFilters,
  hasActiveAdminInboundFilters,
  isAdminOnlyStrict,
  isFinanceOrAdminStrict,
  maskEmailsInText,
  parseAdminEmailFilters,
  parseAdminInboundFilters,
} from "./admin-ops-health-workbench"

const NOW = new Date("2026-12-09T12:00:00.000Z")
const ACCOUNT_1 = "11111111-1111-4111-8111-111111111111"
const SHA = "ab".repeat(32)

function outboxRow(overrides: Partial<OutboxRow> = {}): OutboxRow {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    kind: "donation_received",
    status: "pending",
    attempts: 0,
    max_attempts: 7,
    last_error: null,
    recipient_email: "alice.secret@example.com",
    recipient_user_id: null,
    campaign_id: null,
    next_attempt_at: "2026-12-09T13:00:00.000Z",
    created_at: "2026-12-09T10:00:00.000Z",
    updated_at: "2026-12-09T10:00:00.000Z",
    dead_at: null,
    deferred_at: null,
    ...overrides,
  }
}

function parkedEvent(overrides: Partial<ParkedInboundEvent> = {}): ParkedInboundEvent {
  return {
    id: "10000000-0000-4000-8000-000000000001",
    channel: "statement_import",
    dedupe_key: `v1:${ACCOUNT_1}:${SHA}:part2of4:2026-12-01..2026-12-02`,
    received_at: "2026-12-07T08:00:00.000Z",
    attempts: 10,
    last_attempt_at: "2026-12-08T08:00:00.000Z",
    last_error: "processing_timeout",
    parked_at: "2026-12-08T08:00:00.000Z",
    ...overrides,
  }
}

describe("strict RBAC helpers", () => {
  it("isAdminOnlyStrict checks ['admin'] and throws on errors", async () => {
    const calls: Call[] = []
    const okDb = fakeDb(() => ({ data: true }), calls) as unknown as Db
    expect(await isAdminOnlyStrict(okDb)).toBe(true)
    expect(op(calls[0], "args")).toEqual([{ p_roles: ["admin"] }])

    const deniedDb = fakeDb(() => ({ data: false })) as unknown as Db
    expect(await isAdminOnlyStrict(deniedDb)).toBe(false)

    const errDb = fakeDb(() => ({ error: { code: "PGRST301", message: "JWT expired" } })) as unknown as Db
    await expect(isAdminOnlyStrict(errDb)).rejects.toMatchObject({ code: "PGRST301" })
  })

  it("isFinanceOrAdminStrict checks FINANCE_ROLES and throws on errors", async () => {
    const calls: Call[] = []
    const okDb = fakeDb(() => ({ data: true }), calls) as unknown as Db
    expect(await isFinanceOrAdminStrict(okDb)).toBe(true)
    expect(op(calls[0], "args")).toEqual([{ p_roles: [...FINANCE_ROLES] }])

    const deniedDb = fakeDb(() => ({ data: false })) as unknown as Db
    expect(await isFinanceOrAdminStrict(deniedDb)).toBe(false)

    const errDb = fakeDb(() => ({ error: { code: "57014", message: "timeout" } })) as unknown as Db
    await expect(isFinanceOrAdminStrict(errDb)).rejects.toMatchObject({ code: "57014" })
  })
})

describe("shared utilities", () => {
  it("formats durations cleanly in Vietnamese", () => {
    expect(formatDurationHoursVi(null)).toBe("—")
    expect(formatDurationHoursVi(0.4)).toBe("< 1 giờ")
    expect(formatDurationHoursVi(5.8)).toBe("5 giờ")
    expect(formatDurationHoursVi(24)).toBe("1 ngày")
    expect(formatDurationHoursVi(51.2)).toBe("2 ngày 3 giờ")
  })

  it("masks inline emails inside provider errors without corrupting regular codes", () => {
    expect(maskEmailsInText("THROTTLE: Maximum sending rate exceeded")).toBe("THROTTLE: Maximum sending rate exceeded")
    expect(maskEmailsInText("550 5.1.1 <donor.private@bank.vn>: User unknown")).toBe(
      "550 5.1.1 <d•••@bank.vn>: User unknown"
    )
    expect(maskEmailsInText(null)).toBe("")
  })

  it("formats recipients strictly masked", () => {
    expect(formatMaskedEmailRecipient({ recipient_email: "secret.donor@give.vn", recipient_user_id: null })).toBe(
      "s•••@give.vn"
    )
    expect(formatMaskedEmailRecipient({ recipient_email: null, recipient_user_id: "uid-1" })).toBe("Tài khoản DOS.Me")
    expect(formatMaskedEmailRecipient({ recipient_email: null, recipient_user_id: null })).toBe("—")
  })
})

describe("Email Deliverability Health Monitor workbench", () => {
  it("computes KPI metrics, failure rate, throttle status, expiring-soon <= 24h count, and strips raw emails", () => {
    // pledge_payment_reminder has max age 2 days: created 2026-12-07T18:00Z -> expires 2026-12-09T18:00Z (6h left <= 24h!)
    const heldExpiring = outboxRow({
      id: "email-held-urgent",
      kind: "pledge_payment_reminder",
      status: "pending",
      attempts: 0,
      last_error: "THROTTLE: Daily sending quota exceeded for victim@secret.vn",
      recipient_email: "urgent.user@secret.vn",
      created_at: "2026-12-07T18:00:00.000Z",
    })
    // donation_received has max age 7 days: created 2026-12-09T08:00Z -> expires 2026-12-16T08:00Z (> 24h)
    const heldLater = outboxRow({
      id: "email-held-later",
      kind: "donation_received",
      status: "pending",
      attempts: 0,
      last_error: "THROTTLE: Rate limit",
      recipient_email: "later.user@example.com",
      created_at: "2026-12-09T08:00:00.000Z",
    })
    const deadRow = outboxRow({
      id: "email-dead-1",
      kind: "campaign_approved",
      status: "dead",
      attempts: 7,
      last_error: "550 Mailbox unavailable",
      recipient_email: "dead.person@domain.org",
      created_at: "2026-12-08T10:00:00.000Z",
      dead_at: "2026-12-09T11:00:00.000Z",
    })
    const retryingRow = outboxRow({
      id: "email-retry-1",
      kind: "plan_reminder",
      status: "pending",
      attempts: 3,
      last_error: "ECONNRESET",
      recipient_email: null,
      recipient_user_id: "user-uuid",
      created_at: "2026-12-09T09:00:00.000Z",
    })

    const wb = computeAdminEmailWorkbench({
      held: { rows: [heldExpiring, heldLater], total: 5 },
      dead: { rows: [deadRow], total: 2 },
      retrying: { rows: [retryingRow], total: 1 },
      counts: { sent: 98, pending: 10, sending: 1, dead: 2, skipped: 4 },
      now: NOW,
    })

    expect(wb.summary.sentCount).toBe(98)
    expect(wb.summary.pendingCount).toBe(10)
    expect(wb.summary.deadCount).toBe(2)
    expect(wb.summary.heldCount).toBe(5)
    expect(wb.summary.retryingCount).toBe(1)
    expect(wb.summary.healthyPendingCount).toBe(4)
    expect(wb.summary.failureRatePercent).toBe(2) // 2 / (98 + 2) = 2.0%
    expect(wb.summary.isThrottled).toBe(true)
    expect(wb.summary.throttleStatus).toBe("critical")
    expect(wb.summary.expiringSoonHeldCount).toBe(1)
    expect(wb.summary.healthStatus).toBe("critical")
    expect(wb.summary.isTruncated).toBe(true)
    expect(wb.summary.actionableTotal).toBe(8)

    // Raw email addresses MUST NOT appear anywhere on normalized items
    const serialized = JSON.stringify(wb.items)
    expect(serialized).not.toContain("urgent.user@secret.vn")
    expect(serialized).not.toContain("victim@secret.vn")
    expect(serialized).not.toContain("later.user@example.com")
    expect(serialized).not.toContain("dead.person@domain.org")
    expect(wb.items.find((i) => i.id === "email-held-urgent")?.maskedRecipient).toBe("u•••@secret.vn")
    expect(wb.items.find((i) => i.id === "email-held-urgent")?.lastError).toContain("v•••@secret.vn")
    expect(wb.items.find((i) => i.id === "email-held-urgent")?.isExpiringSoon).toBe(true)
    expect(wb.items.find((i) => i.id === "email-held-later")?.isExpiringSoon).toBe(false)
  })

  it("handles zero sent/dead without NaN and normal/degraded health states", () => {
    const healthy = computeAdminEmailWorkbench({
      held: { rows: [], total: 0 },
      dead: { rows: [], total: 0 },
      retrying: { rows: [], total: 0 },
      counts: { sent: 0, pending: 0, sending: 0, dead: 0, skipped: 0 },
      now: NOW,
    })
    expect(healthy.summary.failureRatePercent).toBe(0)
    expect(healthy.summary.throttleStatus).toBe("normal")
    expect(healthy.summary.healthStatus).toBe("healthy")
    expect(healthy.summary.isTruncated).toBe(false)

    const degraded = computeAdminEmailWorkbench({
      held: { rows: [], total: 0 },
      dead: { rows: [], total: 0 },
      retrying: { rows: [outboxRow({ id: "r1", attempts: 2 })], total: 1 },
      counts: { sent: 10, pending: 1, sending: 0, dead: 0, skipped: 0 },
      now: NOW,
    })
    expect(degraded.summary.healthStatus).toBe("degraded")
  })

  it("parses URL filters safely, builds clean links/filenames, and filters/sorts deterministically", () => {
    const parsed = parseAdminEmailFilters({
      view: "held",
      kind: "donation_received",
      q: "  THROTTLE  ",
      sort: "expires_asc",
    })
    expect(parsed).toEqual({ view: "held", kind: "donation_received", q: "THROTTLE", sort: "expires_asc" })
    expect(hasActiveAdminEmailFilters(parsed)).toBe(true)
    expect(countActiveAdminEmailFilters(parsed)).toBe(3)
    expect(adminEmailHref(parsed)).toBe("/admin/emails?view=held&kind=donation_received&q=THROTTLE&sort=expires_asc")
    expect(adminEmailExportHref(parsed)).toBe(
      "/admin/emails/export?view=held&kind=donation_received&q=THROTTLE&sort=expires_asc"
    )
    expect(adminEmailExportFilename(parsed)).toBe("give-giam-sat-email-held-donation-received.csv")

    const fallback = parseAdminEmailFilters({
      view: "bogus",
      kind: "../../etc/passwd",
      sort: "drop_table",
    })
    expect(fallback).toEqual({ view: "all", kind: "all", q: "", sort: "newest" })
    expect(hasActiveAdminEmailFilters(fallback)).toBe(false)
    expect(adminEmailHref(fallback)).toBe("/admin/emails")
    expect(adminEmailExportFilename(fallback)).toBe("give-giam-sat-email.csv")

    const wb = computeAdminEmailWorkbench({
      held: {
        rows: [
          outboxRow({
            id: "h1",
            kind: "pledge_payment_reminder",
            attempts: 0,
            last_error: "THROTTLE: SES limit",
            recipient_email: "secret.alice@example.com",
            created_at: "2026-12-08T00:00:00.000Z",
          }),
        ],
        total: 1,
      },
      dead: {
        rows: [
          outboxRow({
            id: "d1",
            kind: "donation_received",
            status: "dead",
            attempts: 7,
            last_error: "550 Hard bounce",
            recipient_email: "bob@vietnam.vn",
            created_at: "2026-12-09T05:00:00.000Z",
            dead_at: "2026-12-09T11:00:00.000Z",
          }),
        ],
        total: 1,
      },
      retrying: {
        rows: [
          outboxRow({
            id: "r1",
            kind: "donation_received",
            attempts: 4,
            last_error: "SMTP timeout",
            recipient_email: "carol@test.org",
            created_at: "2026-12-09T09:00:00.000Z",
          }),
        ],
        total: 1,
      },
      counts: { sent: 50, pending: 2, sending: 0, dead: 1, skipped: 0 },
      now: NOW,
    })

    // Search by masked domain succeeds, but searching the hidden raw local part MUST NOT match
    expect(
      filterAndSortAdminEmailItems(wb.items, { view: "all", kind: "all", q: "example.com", sort: "newest" }).map(
        (i) => i.id
      )
    ).toEqual(["h1"])
    expect(
      filterAndSortAdminEmailItems(wb.items, { view: "all", kind: "all", q: "secret.alice", sort: "newest" })
    ).toEqual([])
    // Diacritic-insensitive Vietnamese kind search ("bien nhan")
    expect(
      filterAndSortAdminEmailItems(wb.items, { view: "all", kind: "all", q: "bien nhan", sort: "newest" }).map(
        (i) => i.id
      )
    ).toEqual(["d1", "r1"])
    // Sort options
    expect(
      filterAndSortAdminEmailItems(wb.items, { view: "all", kind: "all", q: "", sort: "oldest" }).map((i) => i.id)
    ).toEqual(["h1", "r1", "d1"])
    expect(
      filterAndSortAdminEmailItems(wb.items, { view: "all", kind: "all", q: "", sort: "attempts_desc" }).map(
        (i) => i.id
      )
    ).toEqual(["d1", "r1", "h1"])
    expect(
      filterAndSortAdminEmailItems(wb.items, { view: "all", kind: "all", q: "", sort: "expires_asc" }).map((i) => i.id)
    ).toEqual(["h1", "d1", "r1"])
  })

  it("serializes Email CSV with UTF-8 BOM, masked emails only, and neutralization of = + - @ \\t \\r \\n", () => {
    const wb = computeAdminEmailWorkbench({
      held: {
        rows: [
          outboxRow({
            id: "h-formula",
            kind: "donation_received",
            last_error: "=CMD|'calc'!A0 for hidden.person@bank.vn",
            recipient_email: "vip.donor@secret.vn",
            created_at: "2026-12-09T00:00:00.000Z",
          }),
        ],
        total: 1,
      },
      dead: {
        rows: [
          outboxRow({
            id: "d-newline",
            kind: "campaign_approved",
            status: "dead",
            attempts: 7,
            last_error: "\n+1+1",
            recipient_email: "+evil@domain.com",
            created_at: "2026-12-09T01:00:00.000Z",
            dead_at: "2026-12-09T05:00:00.000Z",
          }),
          outboxRow({
            id: "d-triggers",
            kind: "plan_ended",
            status: "dead",
            attempts: 7,
            last_error: "\njust-a-newline",
            recipient_email: "@admin@domain.com",
            created_at: "2026-12-09T02:00:00.000Z",
            dead_at: "2026-12-09T06:00:00.000Z",
          }),
        ],
        total: 2,
      },
      retrying: { rows: [], total: 0 },
      counts: { sent: 10, pending: 1, sending: 0, dead: 2, skipped: 0 },
      now: NOW,
    })

    // Also verify defense-in-depth if an item somehow had a raw email string
    const manuallyInjected = [
      ...wb.items,
      {
        ...wb.items[0],
        id: "manual-raw",
        maskedRecipient: "leaked.raw@private.vn",
        lastError: "\t-2+3",
      },
      {
        ...wb.items[0],
        id: "manual-cr",
        maskedRecipient: "—",
        lastError: "\rcmd",
      },
    ]

    const csv = buildAdminEmailCsv(manuallyInjected)
    expect(csv.startsWith("\uFEFF")).toBe(true)
    const body = csv.slice(1)
    expect(body.split("\r\n")[0]).toBe(ADMIN_EMAIL_CSV_HEADERS.join(","))

    // NEVER leak raw emails
    expect(body).not.toContain("vip.donor@secret.vn")
    expect(body).not.toContain("hidden.person@bank.vn")
    expect(body).not.toContain("leaked.raw@private.vn")
    expect(body).toContain("v•••@secret.vn")
    expect(body).toContain("h•••@bank.vn")
    expect(body).toContain("l•••@private.vn")

    // Formula triggers neutralized (=, +, -, @, \t, \r, \n)
    expect(body).toContain("'=CMD|'calc'!A0 for h•••@bank.vn")
    expect(body).toContain('"\'\n+1+1"')
    expect(body).toContain('"\'\njust-a-newline"')
    expect(body).toContain("'\t-2+3")
    expect(body).toContain('"\'\rcmd"')
    expect(body).toContain("'+•••@domain.com")
    expect(body).toContain("'@•••@domain.com")
  })

  it("fetchAdminEmailWorkbench loads outbox queries via service client", async () => {
    const calls: Call[] = []
    const db = fakeDb(() => ({ data: [], count: 0 }), calls) as unknown as Db
    const wb = await fetchAdminEmailWorkbench(db, NOW)
    expect(wb.summary.totalTrackedCount).toBe(0)
    expect(calls.every((c) => c.target === "outbox")).toBe(true)
  })

  it("computeOnboardingEmailSummary aggregates give_welcome and organizer_welcome stats strictly from loaded items", () => {
    expect(computeOnboardingEmailSummary([])).toMatchObject({
      giveWelcome: {
        kind: "give_welcome",
        label: "Chào mừng Give.vn",
        sent: 0,
        pendingRetrying: 0,
        held: 0,
        retrying: 0,
        dead: 0,
        actionable: 0,
        total: 0,
      },
      organizerWelcome: {
        kind: "organizer_welcome",
        label: "Hướng dẫn Người tổ chức",
        sent: 0,
        pendingRetrying: 0,
        held: 0,
        retrying: 0,
        dead: 0,
        actionable: 0,
        total: 0,
      },
      totalSent: 0,
      totalPendingRetrying: 0,
      totalDead: 0,
      totalActionable: 0,
    })

    const wb = computeAdminEmailWorkbench({
      held: {
        rows: [
          outboxRow({
            id: "onb-held-1",
            kind: "give_welcome",
            status: "pending",
            attempts: 0,
            last_error: "THROTTLE: SES daily quota",
          }),
          outboxRow({
            id: "other-held",
            kind: "donation_received",
            status: "pending",
            last_error: "THROTTLE: SES daily quota",
          }),
        ],
        total: 2,
      },
      dead: {
        rows: [
          outboxRow({
            id: "onb-dead-1",
            kind: "organizer_welcome",
            status: "dead",
            attempts: 7,
            last_error: "550 Hard bounce",
            dead_at: "2026-12-09T11:00:00.000Z",
          }),
          outboxRow({
            id: "onb-dead-2",
            kind: "give_welcome",
            status: "dead",
            attempts: 7,
            last_error: "550 Hard bounce",
            dead_at: "2026-12-09T11:30:00.000Z",
          }),
        ],
        total: 2,
      },
      retrying: {
        rows: [
          outboxRow({
            id: "onb-retry-1",
            kind: "give_welcome",
            status: "pending",
            attempts: 2,
            last_error: "ECONNRESET",
          }),
          outboxRow({
            id: "onb-retry-2",
            kind: "organizer_welcome",
            status: "pending",
            attempts: 1,
            last_error: "SMTP timeout",
          }),
        ],
        total: 2,
      },
      counts: { sent: 40, pending: 4, sending: 0, dead: 2, skipped: 0 },
      now: NOW,
    })

    // Also include synthetic sent / sending / skipped items to verify all status branches
    const summary = computeOnboardingEmailSummary([
      ...wb.items,
      { kind: "give_welcome", status: "sent" },
      { kind: "organizer_welcome", status: "sent" },
      { kind: "organizer_welcome", status: "sending" },
      { kind: "give_welcome", status: "skipped" },
      { kind: "campaign_approved", status: "dead", bucket: "dead" },
    ])

    expect(summary.giveWelcome).toEqual({
      kind: "give_welcome",
      label: "Chào mừng Give.vn",
      sent: 1,
      pendingRetrying: 2, // 1 held + 1 retrying
      held: 1,
      retrying: 1,
      dead: 1,
      actionable: 3,
      total: 4,
    })
    expect(summary.organizerWelcome).toEqual({
      kind: "organizer_welcome",
      label: "Hướng dẫn Người tổ chức",
      sent: 1,
      pendingRetrying: 2, // 1 retrying + 1 sending
      held: 0,
      retrying: 1,
      dead: 1,
      actionable: 3,
      total: 4,
    })
    expect(summary.items).toEqual([summary.giveWelcome, summary.organizerWelcome])
    expect(summary.totalSent).toBe(2)
    expect(summary.totalPendingRetrying).toBe(4)
    expect(summary.totalDead).toBe(2)
    expect(summary.totalActionable).toBe(6)
  })
})

describe("Inbound Bank Feeds Health Monitor workbench", () => {
  it("classifies all inbound error codes accurately", () => {
    expect(classifyInboundError("processing_timeout")).toBe("timeout")
    expect(classifyInboundError("processing_failed")).toBe("processing_failure")
    expect(classifyInboundError("processing_unfinished; before: processing_timeout")).toBe("processing_failure")
    expect(classifyInboundError("STATEMENT_PART_WAITING")).toBe("part_waiting")
    expect(classifyInboundError("STATEMENT_PAYLOAD_INVALID")).toBe("payload_invalid")
    expect(classifyInboundError("GIVE_NOT_ALLOWED")).toBe("account_or_permission")
    expect(classifyInboundError("GIVE_ACCOUNT_NOT_FOUND")).toBe("account_or_permission")
    expect(classifyInboundError("GIVE_ACCOUNT_OWNER_MISMATCH")).toBe("account_or_permission")
    expect(classifyInboundError(null)).toBe("other")
    expect(classifyInboundError("unknown_vendor_error")).toBe("other")
  })

  it("computes KPI metrics, oldest parked age, channel & error breakdowns, and filters/sorts", () => {
    const e1 = parkedEvent({
      id: "ev-oldest",
      channel: "statement_import",
      attempts: 10,
      last_error: "processing_timeout",
      parked_at: "2026-12-07T12:00:00.000Z", // 48h ago -> critical
    })
    const e2 = parkedEvent({
      id: "ev-mid",
      channel: "payos",
      dedupe_key: "payos:order-99",
      attempts: 12,
      last_error: "processing_unfinished",
      parked_at: "2026-12-09T02:00:00.000Z", // 10h ago -> warning
    })
    const e3 = parkedEvent({
      id: "ev-fresh",
      channel: "bank_api",
      dedupe_key: "bank:tx-12",
      attempts: 5,
      last_error: "STATEMENT_PART_WAITING",
      parked_at: "2026-12-09T10:00:00.000Z", // 2h ago -> fresh
    })

    const wb = computeAdminInboundWorkbench({
      events: [e1, e2, e3],
      total: 120,
      accountLabelsById: new Map([[ACCOUNT_1, "VCB · ****1234 · Quỹ Minh Bạch"]]),
      now: NOW,
    })

    expect(wb.summary.parkedTotal).toBe(120)
    expect(wb.summary.loadedCount).toBe(3)
    expect(wb.summary.isTruncated).toBe(true)
    expect(wb.summary.oldestParkedAt).toBe("2026-12-07T12:00:00.000Z")
    expect(wb.summary.oldestParkedAgeHours).toBe(48)
    expect(wb.summary.overdue24hCount).toBe(1)
    expect(wb.summary.healthStatus).toBe("critical")
    expect(wb.summary.channelCounts).toMatchObject({
      statement_import: 1,
      payos: 1,
      bank_api: 1,
      crypto: 0,
    })
    expect(wb.summary.errorCategoryCounts).toMatchObject({
      timeout: 1,
      processing_failure: 1,
      part_waiting: 1,
      payload_invalid: 0,
      account_or_permission: 0,
      other: 0,
    })

    expect(wb.items[0]).toMatchObject({
      accountLabel: "VCB · ****1234 · Quỹ Minh Bạch",
      part: { number: 2, count: 4 },
      ageSeverity: "critical",
    })
    expect(wb.items[1].ageSeverity).toBe("warning")
    expect(wb.items[2].ageSeverity).toBe("fresh")

    // URL parsing & hrefs
    const filters = parseAdminInboundFilters({
      channel: "statement_import",
      error: "timeout",
      q: "minh bach",
      sort: "attempts_desc",
    })
    expect(hasActiveAdminInboundFilters(filters)).toBe(true)
    expect(countActiveAdminInboundFilters(filters)).toBe(3)
    expect(adminInboundHref(filters)).toBe(
      "/admin/inbound?channel=statement_import&error=timeout&q=minh+bach&sort=attempts_desc"
    )
    expect(adminInboundExportHref(filters)).toBe(
      "/admin/inbound/export?channel=statement_import&error=timeout&q=minh+bach&sort=attempts_desc"
    )
    expect(adminInboundExportFilename(filters)).toBe("give-su-kien-tien-vao-bi-dung-statement-import-timeout.csv")

    // Filtering & sorting
    expect(filterAndSortAdminInboundItems(wb.items, filters).map((i) => i.id)).toEqual(["ev-oldest"])
    expect(
      filterAndSortAdminInboundItems(wb.items, { channel: "all", error: "all", q: "", sort: "newest" }).map((i) => i.id)
    ).toEqual(["ev-fresh", "ev-mid", "ev-oldest"])
    expect(
      filterAndSortAdminInboundItems(wb.items, { channel: "all", error: "all", q: "", sort: "attempts_desc" }).map(
        (i) => i.id
      )
    ).toEqual(["ev-mid", "ev-oldest", "ev-fresh"])
    expect(
      filterAndSortAdminInboundItems(wb.items, { channel: "all", error: "all", q: "", sort: "oldest" }).map((i) => i.id)
    ).toEqual(["ev-oldest", "ev-mid", "ev-fresh"])
  })

  it("serializes Inbound CSV with UTF-8 BOM, RFC-4180 escaping, and formula neutralization for all 7 triggers", () => {
    const wb = computeAdminInboundWorkbench({
      events: [
        parkedEvent({ id: "ev-eq", last_error: '=HYPERLINK("http://evil","click")' }),
        parkedEvent({ id: "ev-plus", channel: "payos", dedupe_key: "payos:1", last_error: "+1+1" }),
        parkedEvent({ id: "ev-minus", channel: "payos", dedupe_key: "payos:2", last_error: "-1+1" }),
        parkedEvent({ id: "ev-at", channel: "payos", dedupe_key: "payos:3", last_error: "@SUM(A1)" }),
        parkedEvent({ id: "ev-tab", channel: "payos", dedupe_key: "payos:4", last_error: "\tcmd" }),
        parkedEvent({ id: "ev-cr", channel: "payos", dedupe_key: "payos:5", last_error: "\rcmd" }),
        parkedEvent({ id: "ev-lf", channel: "payos", dedupe_key: "payos:6", last_error: "\ncmd" }),
      ],
      total: 7,
      accountLabelsById: new Map([[ACCOUNT_1, "=SUM(1,2) VCB · ****1234"]]),
      now: NOW,
    })

    const csv = buildAdminInboundCsv(wb.items)
    expect(csv.startsWith("\uFEFF")).toBe(true)
    const body = csv.slice(1)
    expect(body.split("\r\n")[0]).toBe(ADMIN_INBOUND_CSV_HEADERS.join(","))
    expect(body).toContain('"\'=SUM(1,2) VCB · ****1234"')
    expect(body).toContain('"\'=HYPERLINK(""http://evil"",""click"")"')
    expect(body).toContain("'+1+1")
    expect(body).toContain("'-1+1")
    expect(body).toContain("'@SUM(A1)")
    expect(body).toContain("'\tcmd")
    expect(body).toContain('"\'\rcmd"')
    expect(body).toContain('"\'\ncmd"')
  })

  it("fetchAdminInboundWorkbench queries only parked_inbound_events and receiving_accounts (never audit_log)", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "parked_inbound_events") {
        return { data: [parkedEvent()], count: 1 }
      }
      if (call.target === "receiving_accounts") {
        return {
          data: [{ id: ACCOUNT_1, bank_bin: "970436", account_number: "0011001234567", account_name: "QUY GIVE" }],
        }
      }
      return { data: [] }
    }, calls) as unknown as Db

    const wb = await fetchAdminInboundWorkbench(db, NOW)
    expect(wb.summary.parkedTotal).toBe(1)
    expect(wb.items[0].accountLabel).toContain("****4567")
    expect(calls.map((c) => c.target)).toEqual(["parked_inbound_events", "receiving_accounts"])
  })
})
