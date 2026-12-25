import { beforeEach, describe, expect, it, vi } from "vitest"

import { buildPublicTingeeRealtimeSummary } from "@/lib/tingee-public-copy"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

import {
  CLAIM_BATCH,
  CLAIM_TIMEOUT_MS,
  COMPLETE_TRIES,
  RPC_TIMEOUT_MS,
  RUN_BUDGET_MS,
  RUN_LIMIT_MS,
  SEND_DEADLINE_MS,
  SEND_TIMEOUT_MS,
  sendDueEmails,
} from "./outbox"
import { signStopToken } from "@/server/plans/stop-link"

import type { EmailTransport, OutgoingEmail, SendResult } from "./transport"

const OPTIONS = { origin: "https://give.vn", from: "Give <no-reply@give.vn>", replyTo: "hi@give.vn" }
const UNSUB = "77777777-7777-4777-8777-777777777777"

function row(n: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    kind: "campaign_approved",
    category: "transactional",
    to_email: `org${n}@example.com`,
    payload: { campaign_id: "22222222-2222-4222-8222-222222222222", campaign_title: "Nước sạch" },
    attempt: 1,
    idempotency_key: `campaign_status_event:${n}`,
    unsubscribe_token: null,
    reference_code: null,
    tracking_token: null,
    stop_token: null,
    ...overrides,
  }
}

let calls: Call[]
let claims: unknown[][]
let completeStatus: string
let sent: OutgoingEmail[]
let result: SendResult | Error

const transport: EmailTransport = {
  close: vi.fn(),
  send: vi.fn(async (email: OutgoingEmail) => {
    sent.push(email)
    if (result instanceof Error) throw result
    return result
  }),
}

const handler: Handler = (call) => {
  if (call.target === "rpc:claim_outbox") return { data: claims.shift() ?? [] }
  if (call.target === "rpc:complete_outbox") return { data: completeStatus }
  if (call.target === "rpc:release_outbox") return { data: true }
  return undefined
}

beforeEach(() => {
  calls = []
  claims = []
  sent = []
  completeStatus = "sent"
  result = { ok: true, messageId: "ses-1" }
  vi.spyOn(console, "error").mockImplementation(() => {})
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

const completes = () => calls.filter((c) => c.target === "rpc:complete_outbox").map((c) => op(c, "args")?.[0])

describe("sendDueEmails", () => {
  it("sends each leased row and records the result for that attempt", async () => {
    claims = [[row(1)]]
    const outcome = await sendDueEmails(fakeDb(handler, calls) as never, transport, OPTIONS)

    expect(outcome).toEqual({ claimed: 1, sent: 1, retrying: 0, held: 0, dead: 0, stale: 0, released: 0 })
    expect(op(calls[0], "args")).toEqual([{ p_limit: CLAIM_BATCH }])
    expect(sent[0]).toMatchObject({
      from: OPTIONS.from,
      replyTo: "hi@give.vn",
      to: "org1@example.com",
      subject: "Chiến dịch “Nước sạch” đã được duyệt",
      idempotencyKey: "campaign_status_event:1",
    })
    expect(sent[0].headers["Message-ID"]).toBe(`<outbox-${row(1).id}@give.vn>`)
    expect(sent[0].headers["X-Give-Outbox-Id"]).toBe(row(1).id)
    expect(sent[0].headers["List-Unsubscribe"]).toBeUndefined()
    expect(completes()).toEqual([
      {
        p_id: row(1).id,
        p_attempt: 1,
        p_ok: true,
        p_error: null,
        p_provider_message_id: "ses-1",
        p_permanent: false,
        p_outcome_unknown: false,
      },
    ])
  })

  it("adds one-click unsubscribe headers to notification emails", async () => {
    claims = [
      [
        row(2, {
          kind: "campaign_ended",
          category: "notification",
          unsubscribe_token: UNSUB,
          payload: { campaign_title: "Nước sạch", to_status: "closed", raised_amount: 10 },
        }),
      ],
    ]
    await sendDueEmails(fakeDb(handler, calls) as never, transport, OPTIONS)
    expect(sent[0].headers["List-Unsubscribe"]).toBe(`<https://give.vn/api/email/unsubscribe?t=${UNSUB}>`)
    expect(sent[0].headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click")
  })

  it("renders and delivers transactional give_welcome and organizer_welcome without List-Unsubscribe (DOS/Give#962)", async () => {
    claims = [
      [
        row(28, {
          kind: "give_welcome",
          category: "transactional",
          to_email: "donor@example.com",
          payload: {},
          idempotency_key: "give_welcome:user-1",
        }),
        row(29, {
          kind: "organizer_welcome",
          category: "transactional",
          to_email: "organizer@example.com",
          payload: { display_name: "Quỹ Ánh Sáng" },
          idempotency_key: "organizer_welcome:user-1",
        }),
      ],
    ]
    const outcome = await sendDueEmails(fakeDb(handler, calls) as never, transport, OPTIONS)
    expect(outcome).toEqual({ claimed: 2, sent: 2, retrying: 0, held: 0, dead: 0, stale: 0, released: 0 })
    expect(sent).toHaveLength(2)

    expect(sent[0]).toMatchObject({
      from: OPTIONS.from,
      to: "donor@example.com",
      subject: "Chào mừng bạn đến với Give.vn",
      idempotencyKey: "give_welcome:user-1",
    })
    expect(sent[0].headers["List-Unsubscribe"]).toBeUndefined()
    expect(sent[0].headers["List-Unsubscribe-Post"]).toBeUndefined()
    expect(sent[0].text).toContain("https://give.vn/chien-dich")
    expect(sent[0].text).toContain("47 ngân hàng")
    expect(sent[0].text).not.toContain("NAPAS")
    expect(sent[0].text).not.toContain("15 ngân hàng")
    expect(sent[0].text).toContain("Bạn nhận email này một lần duy nhất vì bạn vừa đăng nhập lần đầu vào Give.vn.")

    expect(sent[1]).toMatchObject({
      from: OPTIONS.from,
      to: "organizer@example.com",
      subject: "Hướng dẫn bắt đầu tổ chức chiến dịch trên Give.vn",
      idempotencyKey: "organizer_welcome:user-1",
    })
    expect(sent[1].headers["List-Unsubscribe"]).toBeUndefined()
    expect(sent[1].headers["List-Unsubscribe-Post"]).toBeUndefined()
    expect(sent[1].text).toContain("Xin chào Quỹ Ánh Sáng,")
    expect(sent[1].text).toContain("47 ngân hàng Việt Nam")
    expect(sent[1].text).not.toContain("NAPAS")
    expect(sent[1].text).not.toContain("15 ngân hàng")
    expect(sent[1].text).toContain("https://give.vn/quan-ly/chien-dich")
    expect(sent[1].text).toContain(
      "Bạn nhận email này một lần duy nhất vì bạn vừa bắt đầu tổ chức chiến dịch trên Give.vn."
    )
    expect(completes()).toMatchObject([
      { p_id: row(28).id, p_ok: true },
      { p_id: row(29).id, p_ok: true },
    ])
  })

  it("wires live realtimeSummary into outgoing onboarding emails when configured (DOS/Give#1117)", async () => {
    const acbPilot = buildPublicTingeeRealtimeSummary({ configured: true, enabledBankBins: ["970416"] })
    claims = [
      [
        row(31, {
          kind: "give_welcome",
          category: "transactional",
          to_email: "donor2@example.com",
          payload: {},
          idempotency_key: "give_welcome:user-2",
        }),
        row(32, {
          kind: "organizer_welcome",
          category: "transactional",
          to_email: "organizer2@example.com",
          payload: { display_name: "Quỹ Minh Bạch" },
          idempotency_key: "organizer_welcome:user-2",
        }),
      ],
    ]
    await sendDueEmails(fakeDb(handler, calls) as never, transport, { ...OPTIONS, realtimeSummary: acbPilot })
    expect(sent).toHaveLength(2)
    expect(sent[0].text).toContain("< 60 giây — Đối chiếu tự động (ngân hàng ACB)")
    expect(sent[1].text).toContain("< 60 giây tại ngân hàng ACB")
    expect(sent[0].html).toContain("background-color:#047857")
    expect(sent[0].html).not.toContain("#111827")
  })

  describe("monthly plan reminders (DOS/Give#276)", () => {
    const STOP = "cd".repeat(32)
    const SECRET = "test-secret-at-least-16"
    const reminder = (n: number, overrides: Record<string, unknown> = {}) =>
      row(n, {
        kind: "plan_reminder",
        reference_code: "GVPLAN123",
        stop_token: STOP,
        payload: {
          campaign_title: "Nước sạch",
          campaign_slug: "nuoc-sach",
          amount: 200000,
          intended_amount: 200000,
          plan_period: "2026-11-01",
          reference_code: "GVPLAN123",
        },
        ...overrides,
      })

    beforeEach(() => {
      vi.stubEnv("GIVE_RATE_LIMIT_SECRET", SECRET)
      return () => vi.unstubAllEnvs()
    })

    it("signs the stop token and points List-Unsubscribe at the plan's stop endpoint", async () => {
      claims = [[reminder(20)]]
      await sendDueEmails(fakeDb(handler, calls) as never, transport, OPTIONS)
      const signed = signStopToken(STOP, SECRET)!
      expect(signed).toMatch(new RegExp(`^${STOP}\\.`))
      expect(sent[0].headers["List-Unsubscribe"]).toBe(
        `<https://give.vn/api/plans/stop?t=${encodeURIComponent(signed)}>`
      )
      expect(sent[0].headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click")
      expect(sent[0].text).toContain(`https://give.vn/plans/stop?t=${encodeURIComponent(signed)}`)
    })

    it("marks a reminder without its stop token dead without sending it", async () => {
      claims = [[reminder(21, { stop_token: null })]]
      completeStatus = "dead"
      await sendDueEmails(fakeDb(handler, calls) as never, transport, OPTIONS)
      expect(sent).toHaveLength(0)
      expect(completes()[0]).toMatchObject({ p_permanent: true, p_error: "render: stop_token_missing" })
    })

    it("does not send a reminder when no secret can sign the link", async () => {
      vi.stubEnv("GIVE_RATE_LIMIT_SECRET", "")
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "")
      claims = [[reminder(22, { kind: "plan_followup" })]]
      completeStatus = "dead"
      await sendDueEmails(fakeDb(handler, calls) as never, transport, OPTIONS)
      expect(sent).toHaveLength(0)
      expect(completes()[0]).toMatchObject({ p_error: "render: stop_token_missing" })
    })

    it("sends plan_ended without a stop link", async () => {
      claims = [[reminder(23, { kind: "plan_ended", stop_token: null })]]
      await sendDueEmails(fakeDb(handler, calls) as never, transport, OPTIONS)
      expect(sent).toHaveLength(1)
      expect(sent[0].headers["List-Unsubscribe"]).toBeUndefined()
    })

    it("signs stop_token and includes unsubscribe link for plan_account_swapped (DOS/Give#291)", async () => {
      claims = [
        [
          row(24, {
            kind: "plan_account_swapped",
            category: "notification",
            unsubscribe_token: UNSUB,
            stop_token: STOP,
            payload: {
              campaign_slug: "nuoc-sach",
              campaign_title: "Nước sạch",
              changed_date: "2026-11-22",
              new_channel: "statement_import",
              new_bank_bin: "970422",
              new_account_name: "NGUYEN MINH TAM",
              new_account_last4: "0002",
              new_account_masked: "****0002",
              old_bank_bin: "970436",
              old_account_last4: "0001",
              old_account_masked: "****0001",
            },
          }),
        ],
      ]
      await sendDueEmails(fakeDb(handler, calls) as never, transport, OPTIONS)
      const signed = signStopToken(STOP, SECRET)!
      expect(sent).toHaveLength(1)
      expect(sent[0].headers["List-Unsubscribe"]).toBe(
        `<https://give.vn/api/plans/stop?t=${encodeURIComponent(signed)}>`
      )
      expect(sent[0].headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click")
      expect(sent[0].text).toContain(`https://give.vn/plans/stop?t=${encodeURIComponent(signed)}`)
      expect(sent[0].text).toContain(`https://give.vn/email/unsubscribe?t=${UNSUB}`)
    })

    it("sends transactional pledge_account_swapped without stop or unsubscribe headers (DOS/Give#92)", async () => {
      claims = [
        [
          row(27, {
            kind: "pledge_account_swapped",
            category: "transactional",
            unsubscribe_token: null,
            stop_token: null,
            reference_code: "GV92ABC23",
            payload: {
              campaign_slug: "den-ngu-go",
              campaign_title: "Đèn ngủ gỗ",
              reference_code: "GV92ABC23",
              intended_amount: 500_000,
              received_amount: 0,
              refunded_amount: 0,
              payment_due_at: "2026-11-29T03:00:00Z",
              changed_date: "2026-11-22",
              new_channel: "statement_import",
              new_bank_bin: "970422",
              new_account_name: "NGUYEN THI DAO",
              new_account_last4: "0002",
              new_account_masked: "****0002",
              old_bank_bin: "970436",
              old_account_last4: "0001",
              old_account_masked: "****0001",
            },
          }),
        ],
      ]
      await sendDueEmails(fakeDb(handler, calls) as never, transport, OPTIONS)
      expect(sent).toHaveLength(1)
      expect(sent[0].headers["List-Unsubscribe"]).toBeUndefined()
      expect(sent[0].headers["List-Unsubscribe-Post"]).toBeUndefined()
      expect(sent[0].text).toContain("https://give.vn/quan-ly/ung-ho/GV92ABC23")
      expect(sent[0].text).toContain("•••• 0002")
    })

    it("marks plan_account_swapped dead when stop_token or unsubscribe_token is missing", async () => {
      claims = [
        [
          row(25, {
            kind: "plan_account_swapped",
            category: "notification",
            unsubscribe_token: UNSUB,
            stop_token: null,
            payload: { campaign_title: "Nước sạch" },
          }),
          row(26, {
            kind: "plan_account_swapped",
            category: "notification",
            unsubscribe_token: null,
            stop_token: STOP,
            payload: { campaign_title: "Nước sạch" },
          }),
        ],
      ]
      completeStatus = "dead"
      await sendDueEmails(fakeDb(handler, calls) as never, transport, OPTIONS)
      expect(sent).toHaveLength(0)
      expect(completes()).toMatchObject([
        { p_id: row(25).id, p_permanent: true, p_error: "render: stop_token_missing" },
        { p_id: row(26).id, p_permanent: true, p_error: "render: unsubscribe_token_missing" },
      ])
    })
  })

  it("reports a failure without the recipient's address, as permanent only when the provider says so", async () => {
    claims = [[row(3, { attempt: 4 })]]
    result = { ok: false, permanent: true, error: "SMTP 550: <org3@example.com> mailbox unavailable" }
    completeStatus = "dead"
    const outcome = await sendDueEmails(fakeDb(handler, calls) as never, transport, OPTIONS)
    expect(outcome.dead).toBe(1)
    expect(completes()[0]).toMatchObject({
      p_attempt: 4,
      p_ok: false,
      p_permanent: true,
      p_error: "SMTP 550: <[recipient]> mailbox unavailable",
    })
  })

  it("retries when the transport throws", async () => {
    claims = [[row(4)]]
    result = new Error("connect ETIMEDOUT")
    completeStatus = "pending"
    const outcome = await sendDueEmails(fakeDb(handler, calls) as never, transport, OPTIONS)
    expect(outcome.retrying).toBe(1)
    expect(completes()[0]).toMatchObject({ p_ok: false, p_permanent: false, p_error: "connect ETIMEDOUT" })
  })

  it("marks a row that cannot be rendered dead without sending it", async () => {
    claims = [[row(5, { kind: "marketing" })]]
    completeStatus = "dead"
    await sendDueEmails(fakeDb(handler, calls) as never, transport, OPTIONS)
    expect(sent).toHaveLength(0)
    expect(completes()[0]).toMatchObject({ p_ok: false, p_permanent: true, p_error: "render: unknown_kind:marketing" })
  })

  it("tries again to record a result, then leaves the row to its lease and keeps going", async () => {
    vi.useFakeTimers()
    try {
      claims = [[row(6), row(7), row(9)]]
      const failing = new Set([row(6).id])
      let flaky = 0
      const db = fakeDb((call) => {
        if (call.target === "rpc:complete_outbox") {
          const id = (op(call, "args")?.[0] as { p_id: string }).p_id
          if (failing.has(id)) return { error: { code: "57014", message: "timeout" } }
          if (id === row(9).id && flaky++ === 0) return { error: { code: "08006", message: "reset" } }
          return { data: id === row(7).id ? "stale" : "sent" }
        }
        return handler(call)
      }, calls)
      const run = sendDueEmails(db as never, transport, OPTIONS)
      await vi.runAllTimersAsync()
      const outcome = await run
      expect(outcome).toEqual({ claimed: 3, sent: 1, retrying: 0, held: 0, dead: 0, stale: 1, released: 0 })
      expect(sent).toHaveLength(3)
      const tries = (id: string) => completes().filter((a) => (a as { p_id: string }).p_id === id).length
      expect(tries(row(6).id)).toBe(COMPLETE_TRIES)
      expect(tries(row(9).id)).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it("a send that timed out before MAIL FROM is a plain failure, not outcome unknown", async () => {
    vi.useFakeTimers()
    try {
      const early: EmailTransport = {
        send: () => new Promise(() => {}),
        close: vi.fn(),
        abort: vi.fn(),
        reachedEnvelope: () => false,
      }
      claims = [[row(94)]]
      completeStatus = "pending"
      const run = sendDueEmails(fakeDb(handler, calls) as never, early, { ...OPTIONS, now: () => 0 })
      await vi.advanceTimersByTimeAsync(SEND_TIMEOUT_MS)
      await run
      expect(completes()[0]).toMatchObject({
        p_outcome_unknown: false,
        p_error: "send_timeout: before the message was sent",
      })
      expect(early.abort).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it("does not retry an error a second try cannot fix", async () => {
    claims = [[row(90)]]
    const db = fakeDb((call) => {
      if (call.target === "rpc:complete_outbox") return { error: { code: "P0002", message: "GIVE_OUTBOX_NOT_FOUND" } }
      return handler(call)
    }, calls)
    const outcome = await sendDueEmails(db as never, transport, OPTIONS)
    expect(outcome).toMatchObject({ sent: 0, stale: 0 })
    expect(completes()).toHaveLength(1)
  })

  it("reads the row when a retry finds its earlier try already recorded", async () => {
    vi.useFakeTimers()
    try {
      claims = [[row(91)]]
      let n = 0
      const db = fakeDb((call) => {
        if (call.target === "rpc:complete_outbox") {
          n += 1
          return n === 1 ? { error: { code: "", message: "TypeError: fetch failed" } } : { data: "stale" }
        }
        if (call.target === "outbox") return { data: { status: "sent", attempts: 1 } }
        return handler(call)
      }, calls)
      const run = sendDueEmails(db as never, transport, OPTIONS)
      await vi.runAllTimersAsync()
      expect(await run).toMatchObject({ sent: 1, stale: 0 })
    } finally {
      vi.useRealTimers()
    }
  })

  it("near the function limit, neither retries a result nor releases rows it has no time for", async () => {
    vi.useFakeTimers()
    try {
      const late: EmailTransport = { send: () => new Promise(() => {}), close: vi.fn(), abort: vi.fn() }
      claims = [[row(92), row(93)]]
      const db = fakeDb((call) => {
        if (call.target === "rpc:complete_outbox") return { error: { code: "57014", message: "timeout" } }
        return handler(call)
      }, calls)
      // The send starts in time; after its timeout the clock reads 1 s short of the limit.
      let t = 0
      const run = sendDueEmails(db as never, late, { ...OPTIONS, now: () => t })
      t = 0
      await vi.advanceTimersByTimeAsync(1)
      t = RUN_LIMIT_MS - RPC_TIMEOUT_MS + 1
      await vi.advanceTimersByTimeAsync(SEND_TIMEOUT_MS)
      const outcome = await run
      expect(completes()).toHaveLength(1)
      expect(calls.filter((c) => c.target === "rpc:release_outbox")).toHaveLength(0)
      expect(outcome).toMatchObject({ claimed: 2, released: 0 })
    } finally {
      vi.useRealTimers()
    }
  })

  it("claims again while batches come back full, and stops at the time budget", async () => {
    claims = [Array.from({ length: CLAIM_BATCH }, (_, i) => row(10 + i)), [row(30)]]
    const outcome = await sendDueEmails(fakeDb(handler, calls) as never, transport, OPTIONS)
    expect(outcome.claimed).toBe(CLAIM_BATCH + 1)

    calls = []
    claims = [Array.from({ length: CLAIM_BATCH }, (_, i) => row(40 + i)), [row(60)]]
    const clock = [0, 0, 1000]
    const capped = await sendDueEmails(fakeDb(handler, calls) as never, transport, {
      ...OPTIONS,
      budgetMs: 100,
      now: () => clock.shift() ?? 1000,
    })
    expect(capped.claimed).toBe(CLAIM_BATCH)
    expect(calls.filter((c) => c.target === "rpc:claim_outbox")).toHaveLength(1)
  })

  it("throws when the first claim fails", async () => {
    const db = fakeDb(() => ({ error: { code: "42501", message: "denied" } }), calls)
    await expect(sendDueEmails(db as never, transport, OPTIONS)).rejects.toMatchObject({ code: "42501" })
  })

  it("uses a 15 s claim timeout above PostgREST's 8 s statement timeout and logs aborted claims (DOS/Give#273)", async () => {
    expect(CLAIM_TIMEOUT_MS).toBe(15_000)
    expect(CLAIM_TIMEOUT_MS).toBeLessThan(RUN_BUDGET_MS)

    const errorSpy = vi.mocked(console.error)
    errorSpy.mockClear()
    const abortDb = fakeDb(
      () => ({ error: { code: "", message: "TimeoutError: The operation was aborted due to timeout" } }),
      calls
    )
    await expect(sendDueEmails(abortDb as never, transport, OPTIONS)).rejects.toMatchObject({
      message: expect.stringMatching(/aborted due to timeout/),
    })
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringMatching(/claim_outbox aborted after timeout; DB transaction may still have committed/),
      "",
      expect.stringMatching(/TimeoutError/)
    )

    // Subsequent claim abort logs the committed-lease warning and stops without losing earlier counts.
    errorSpy.mockClear()
    let claimCount = 0
    const secondAbortDb = fakeDb((call) => {
      if (call.target === "rpc:claim_outbox") {
        claimCount += 1
        if (claimCount === 1) return { data: Array.from({ length: CLAIM_BATCH }, (_, i) => row(100 + i)) }
        return { error: { code: "", message: "AbortError: This operation was aborted" } }
      }
      return handler(call)
    }, calls)
    const outcome = await sendDueEmails(secondAbortDb as never, transport, OPTIONS)
    expect(outcome).toMatchObject({ claimed: CLAIM_BATCH, sent: CLAIM_BATCH })
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringMatching(/claim_outbox aborted after timeout; DB transaction may still have committed/),
      "",
      expect.stringMatching(/AbortError/)
    )

    // Server-side Postgres statement_timeout (57014) rolled back cleanly: log ordinary failure, not abort warning.
    errorSpy.mockClear()
    const pgTimeoutDb = fakeDb(
      () => ({ error: { code: "57014", message: "canceling statement due to statement timeout" } }),
      calls
    )
    await expect(sendDueEmails(pgTimeoutDb as never, transport, OPTIONS)).rejects.toMatchObject({ code: "57014" })
    expect(errorSpy).toHaveBeenCalledWith(
      "claim_outbox failed",
      "57014",
      "canceling statement due to statement timeout"
    )
  })

  it("skips a malformed row", async () => {
    claims = [[{ id: "x" }, row(8)]]
    const outcome = await sendDueEmails(fakeDb(handler, calls) as never, transport, OPTIONS)
    expect(outcome.sent).toBe(1)
    expect(sent).toHaveLength(1)
  })

  it("gives back the rows it cannot send before its deadline, and closes the transport", async () => {
    vi.mocked(transport.close!).mockClear()
    claims = [[row(70), row(71, { attempt: 3 }), row(72)]]
    // started at 0; the first send starts at 0, the second would start too late.
    const clock = [0, 0, 0, SEND_DEADLINE_MS - SEND_TIMEOUT_MS + 1]
    const outcome = await sendDueEmails(fakeDb(handler, calls) as never, transport, {
      ...OPTIONS,
      now: () => clock.shift() ?? SEND_DEADLINE_MS,
    })
    expect(outcome).toMatchObject({ claimed: 3, sent: 1, released: 2 })
    expect(sent.map((e) => e.to)).toEqual(["org70@example.com"])
    expect(calls.filter((c) => c.target === "rpc:release_outbox").map((c) => op(c, "args")?.[0])).toEqual([
      { p_id: row(71).id, p_attempt: 3 },
      { p_id: row(72).id, p_attempt: 1 },
    ])
    expect(transport.close).toHaveBeenCalledTimes(1)
  })

  it("after a send times out: cuts the connection first, records outcome unknown, gives back the rest", async () => {
    vi.useFakeTimers()
    try {
      const order: string[] = []
      const stuck: EmailTransport = {
        send: () => new Promise(() => {}),
        close: vi.fn(),
        abort: vi.fn(() => {
          order.push("abort")
        }),
      }
      claims = [[row(80), row(81)]]
      completeStatus = "pending"
      const db = fakeDb((call) => {
        if (call.target === "rpc:complete_outbox") order.push("complete")
        return handler(call)
      }, calls)
      const run = sendDueEmails(db as never, stuck, { ...OPTIONS, now: () => 0 })
      await vi.advanceTimersByTimeAsync(SEND_TIMEOUT_MS)
      const outcome = await run
      expect(outcome).toMatchObject({ claimed: 2, retrying: 1, released: 1 })
      expect(order).toEqual(["abort", "complete"])
      expect(completes()[0]).toMatchObject({
        p_id: row(80).id,
        p_ok: false,
        p_permanent: false,
        p_outcome_unknown: true,
        p_error: expect.stringMatching(/^send_timeout: outcome unknown/),
      })
      expect(calls.filter((c) => c.target === "rpc:claim_outbox")).toHaveLength(1)
      expect(stuck.close).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
  it("when the provider throttles the whole account: holds that row, gives back the rest, claims no more", async () => {
    claims = [[row(60), row(61), row(62)], [row(63)]]
    completeStatus = "held"
    result = {
      ok: false,
      permanent: false,
      hold: true,
      error: "THROTTLE: SMTP 454: Throttling failure: Daily message quota exceeded for org60@example.com",
    }
    const outcome = await sendDueEmails(fakeDb(handler, calls) as never, transport, OPTIONS)

    expect(outcome).toEqual({ claimed: 3, sent: 0, retrying: 0, held: 1, dead: 0, stale: 0, released: 2 })
    expect(sent).toHaveLength(1)
    expect(completes()).toEqual([
      {
        p_id: row(60).id,
        p_attempt: 1,
        p_ok: false,
        p_error: "THROTTLE: SMTP 454: Throttling failure: Daily message quota exceeded for [recipient]",
        p_provider_message_id: null,
        p_permanent: false,
        p_outcome_unknown: false,
        p_hold: true,
      },
    ])
    expect(calls.filter((c) => c.target === "rpc:release_outbox").map((c) => op(c, "args")?.[0])).toEqual([
      { p_id: row(61).id, p_attempt: 1 },
      { p_id: row(62).id, p_attempt: 1 },
    ])
    expect(calls.filter((c) => c.target === "rpc:claim_outbox")).toHaveLength(1)
  })

  it("on a per-second rate limit: counts the failure, gives back the rest, claims no more", async () => {
    claims = [[row(70), row(71)], [row(72)]]
    completeStatus = "pending"
    result = {
      ok: false,
      permanent: false,
      stop: true,
      error: "SMTP 454: Throttling failure: Maximum sending rate exceeded",
    }
    const outcome = await sendDueEmails(fakeDb(handler, calls) as never, transport, OPTIONS)
    expect(outcome).toMatchObject({ claimed: 2, retrying: 1, held: 0, released: 1 })
    expect(completes()[0]).not.toHaveProperty("p_hold")
    expect(calls.filter((c) => c.target === "rpc:claim_outbox")).toHaveLength(1)
  })

  it("against a database from before p_hold, records the hold as an ordinary failure", async () => {
    claims = [[row(66), row(67)]]
    result = { ok: false, permanent: false, hold: true, error: "THROTTLE: SMTP 454" }
    const seen: Record<string, unknown>[] = []
    const db = fakeDb((call) => {
      if (call.target === "rpc:complete_outbox") {
        const args = op(call, "args")?.[0] as Record<string, unknown>
        seen.push({ ...args })
        return "p_hold" in args
          ? { error: { code: "PGRST202", message: "Could not find the function" } }
          : { data: "pending" }
      }
      return handler(call)
    }, calls)
    const outcome = await sendDueEmails(db as never, transport, OPTIONS)
    expect(outcome).toMatchObject({ retrying: 1, held: 0, released: 1 })
    expect(seen.map((a) => "p_hold" in a)).toEqual([true, false])
    expect(seen[1]).toMatchObject({ p_ok: false, p_error: "SMTP 454", p_permanent: false })
  })

  it("reads back a hold whose answer was lost: the row shows the count before the claim", async () => {
    vi.useFakeTimers()
    try {
      claims = [[row(64, { attempt: 3 })]]
      result = { ok: false, permanent: false, hold: true, error: "THROTTLE: SMTP 454" }
      let n = 0
      const db = fakeDb((call) => {
        if (call.target === "rpc:complete_outbox") {
          n += 1
          return n === 1 ? { error: { code: "", message: "TypeError: fetch failed" } } : { data: "stale" }
        }
        if (call.target === "outbox") return { data: { status: "pending", attempts: 2 } }
        return handler(call)
      }, calls)
      const run = sendDueEmails(db as never, transport, OPTIONS)
      await vi.runAllTimersAsync()
      expect(await run).toMatchObject({ held: 1, stale: 0 })
    } finally {
      vi.useRealTimers()
    }
  })
})
