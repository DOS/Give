import { createHash } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { Db } from "@/lib/campaigns"
import {
  INVALID_EMAIL_MESSAGE,
  isCampaignAlertToken,
  NEUTRAL_SUBSCRIBE_MESSAGE,
  NOT_SUBSCRIBABLE_MESSAGE,
  RATE_LIMITED_MESSAGE,
} from "@/lib/campaign-email-alerts"
import type { EmailTransport, OutgoingEmail } from "@/server/email/transport"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const afterTasks = vi.hoisted(() => [] as Array<() => Promise<unknown> | unknown>)
const afterMock = vi.hoisted(() =>
  vi.fn((task: () => Promise<unknown> | unknown) => {
    afterTasks.push(task)
  })
)

const serviceState = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
}))

vi.mock("next/server", () => ({
  after: afterMock,
}))

vi.mock("@/lib/supabase", () => ({
  dbService: () => fakeDb((call) => serviceState.handler(call), serviceState.calls),
}))

const {
  buildCampaignAlertConfirmEmail,
  buildCampaignAlertUpdateEmail,
  computeSubscriberEmailHash,
  confirmCampaignEmailSubscription,
  deriveCampaignUnsubscribeToken,
  fanOutCampaignEmailAlert,
  generateConfirmToken,
  hashAlertToken,
  resetCampaignAlertRateLimit,
  resolveCampaignUnsubscribeToken,
  scheduleCampaignUpdateEmailAlert,
  subscribeToCampaignEmailAlerts,
  unsubscribeCampaignEmailAlert,
} = await import("./campaign-alerts")

const CAMPAIGN_ID = "11111111-1111-4111-8111-111111111111"
const SUBSCRIBER_ID = "22222222-2222-4222-8222-222222222222"
const SUBSCRIBER_ID_2 = "33333333-3333-4333-8333-333333333333"
const SECRET_CURRENT = "give-rate-limit-secret-current-32-chars-minimum-key"
const SECRET_PREVIOUS = "give-rate-limit-secret-previous-32-chars-minimum-key"

function mockDb(handler: Handler, calls?: Call[]): Db {
  return fakeDb(handler, calls) as unknown as Db
}

function makeTransport(
  sent: OutgoingEmail[],
  result: { ok: true; messageId: string } | { ok: false; permanent: boolean; error: string; hold?: boolean } = {
    ok: true,
    messageId: "ses-msg-1",
  }
): EmailTransport {
  return {
    send: vi.fn(async (email: OutgoingEmail) => {
      sent.push(email)
      return result
    }),
  }
}

beforeEach(() => {
  resetCampaignAlertRateLimit()
  afterTasks.length = 0
  afterMock.mockClear()
  afterMock.mockImplementation((task: () => Promise<unknown> | unknown) => {
    afterTasks.push(task)
  })
  serviceState.calls.length = 0
  serviceState.handler = () => undefined
  vi.spyOn(console, "warn").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("campaign-alerts token & email hash primitives (DOS/Give#1178)", () => {
  it("matches Postgres pg_catalog.encode(give.email_hash(v_email), 'hex') (SHA-256 hex of UTF-8 lowercased email)", () => {
    const expected = createHash("sha256").update("donor@give.vn", "utf8").digest("hex")
    expect(computeSubscriberEmailHash("donor@give.vn")).toBe(expected)
    expect(computeSubscriberEmailHash("donor@give.vn")).toMatch(/^[a-f0-9]{64}$/)
  })

  it("generates 43-char URL-safe base64url confirm tokens disjoint from UUIDs and hashes them to 64-hex", () => {
    const tokenA = generateConfirmToken()
    const tokenB = generateConfirmToken()
    expect(tokenA).toHaveLength(43)
    expect(tokenA).not.toBe(tokenB)
    expect(isCampaignAlertToken(tokenA)).toBe(true)
    expect(isCampaignAlertToken("11111111-2222-4333-8444-555555555555")).toBe(false)
    expect(hashAlertToken(tokenA)).toMatch(/^[a-f0-9]{64}$/)
  })

  it("derives & verifies HMAC unsubscribe tokens across current and previous secrets while failing closed on mismatch", () => {
    const emailHash = computeSubscriberEmailHash("lan@example.com")
    const tokenPrev = deriveCampaignUnsubscribeToken(CAMPAIGN_ID, emailHash, SECRET_PREVIOUS)
    const hashPrev = hashAlertToken(tokenPrev)

    expect(resolveCampaignUnsubscribeToken(CAMPAIGN_ID, emailHash, hashPrev, [SECRET_CURRENT, SECRET_PREVIOUS])).toBe(
      tokenPrev
    )
    expect(resolveCampaignUnsubscribeToken(CAMPAIGN_ID, emailHash, hashPrev, [SECRET_CURRENT])).toBeNull()
    expect(
      resolveCampaignUnsubscribeToken("99999999-9999-4999-8999-999999999999", emailHash, hashPrev, [
        SECRET_CURRENT,
        SECRET_PREVIOUS,
      ])
    ).toBeNull()
  })
})

describe("branded Give #047857 email rendering (DOS/Give#1178)", () => {
  it("renders confirmation and update emails with #047857 chrome, escaped HTML, zero remote images/tracking pixels, and RFC 8058 headers", () => {
    const confirmToken = generateConfirmToken()
    const unsubToken = deriveCampaignUnsubscribeToken(
      CAMPAIGN_ID,
      computeSubscriberEmailHash("a@example.com"),
      SECRET_CURRENT
    )

    const confirmEmail = buildCampaignAlertConfirmEmail({
      to: "a@example.com",
      from: "Give <no-reply@give.vn>",
      origin: "https://give.vn",
      campaignId: CAMPAIGN_ID,
      campaignTitle: 'Xây <script>alert("x")</script> trường Bản Mây\r\nBcc: evil@attacker.test',
      campaignSlug: "xay-truong-ban-may",
      prelaunch: true,
      confirmToken,
      unsubscribeToken: unsubToken,
      subscriberId: SUBSCRIBER_ID,
    })

    expect(confirmEmail.subject).not.toMatch(/[\r\n]/)
    expect(confirmEmail.html).toContain("#047857")
    expect(confirmEmail.html).toContain("&lt;script&gt;")
    expect(confirmEmail.html).not.toContain("<script>")
    expect(confirmEmail.html).not.toMatch(/<img\b/i)
    expect(confirmEmail.html).not.toMatch(/url\(/i)
    expect(confirmEmail.html).toContain(`/email/confirm?token=${encodeURIComponent(confirmToken)}`)
    expect(confirmEmail.html).toContain(`/email/unsubscribe?t=${encodeURIComponent(unsubToken)}`)
    expect(confirmEmail.headers["List-Unsubscribe"]).toBe(
      `<https://give.vn/api/email/unsubscribe?t=${encodeURIComponent(unsubToken)}>`
    )
    expect(confirmEmail.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click")

    const updateEmail = buildCampaignAlertUpdateEmail({
      to: "a@example.com",
      from: "Give <no-reply@give.vn>",
      origin: "https://give.vn",
      campaignId: CAMPAIGN_ID,
      campaignTitle: "Xây trường Bản Mây",
      campaignSlug: "xay-truong-ban-may",
      kind: "campaign_update",
      updateTitle: "Giải ngân đợt 1 <b>120 triệu</b>",
      updateExcerpt: "Đã hoàn tất mua vật liệu xây dựng cho điểm trường.",
      eventKey: "upd-1",
      subscriberId: SUBSCRIBER_ID,
      unsubscribeToken: unsubToken,
    })

    expect(updateEmail.html).toContain("#047857")
    expect(updateEmail.html).toContain("&lt;b&gt;120 triệu&lt;/b&gt;")
    expect(updateEmail.html).not.toContain("<b>120 triệu</b>")
    expect(updateEmail.html).not.toMatch(/<img\b/i)
    expect(updateEmail.html).toContain("https://give.vn/chien-dich/xay-truong-ban-may/cap-nhat")
    expect(updateEmail.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click")
  })
})

describe("subscribeToCampaignEmailAlerts (DOS/Give#1178)", () => {
  const prelaunchCampaign = {
    id: CAMPAIGN_ID,
    slug: "xay-truong-ban-may",
    title: "Xây trường Bản Mây",
    status: "approved",
    prelaunch_public: true,
    starts_at: "2099-12-01T00:00:00Z",
  }

  it("hashes email + tokens, calls give.subscribe_campaign_email, sends branded confirmation email, and returns neutral Vietnamese copy", async () => {
    const calls: Call[] = []
    const db = mockDb((call) => {
      if (call.target === "campaigns") return { data: prelaunchCampaign }
      if (call.target === "rpc:subscribe_campaign_email") {
        return {
          data: [
            {
              subscriber_id: SUBSCRIBER_ID,
              status: "pending",
              needs_confirmation: true,
              confirm_expires_at: "2099-01-03T00:00:00Z",
            },
          ],
        }
      }
      return undefined
    }, calls)
    const sent: OutgoingEmail[] = []

    const res = await subscribeToCampaignEmailAlerts({
      campaignId: CAMPAIGN_ID,
      email: "  Lan.Nguyen@Example.COM ",
      clientKey: "client-1",
      db,
      transport: makeTransport(sent),
      origin: "https://give.vn",
      env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT },
    })

    expect(res).toEqual({ ok: true, message: NEUTRAL_SUBSCRIBE_MESSAGE, sentConfirmation: true })
    expect(sent).toHaveLength(1)
    expect(sent[0].to).toBe("lan.nguyen@example.com")

    const rpcCall = calls.find((c) => c.target === "rpc:subscribe_campaign_email")
    expect(rpcCall).toBeDefined()
    const [args] = op(rpcCall, "args") as [Record<string, unknown>]
    expect(args.p_campaign_id).toBe(CAMPAIGN_ID)
    expect(args.p_email_normalized).toBe("lan.nguyen@example.com")
    expect(args.p_email_hash).toBe(computeSubscriberEmailHash("lan.nguyen@example.com"))
    expect(args.p_confirm_token_hash).toMatch(/^[a-f0-9]{64}$/)
    expect(args.p_unsubscribe_token_hash).toMatch(/^[a-f0-9]{64}$/)
    expect(args.p_confirm_token_hash).not.toBe(args.p_unsubscribe_token_hash)
    expect(args.p_confirm_ttl_hours).toBe(48)

    // Confirm URL token in email must hash to p_confirm_token_hash
    const match = /\/email\/confirm\?token=([A-Za-z0-9_-]+)/.exec(sent[0].text)
    expect(match?.[1]).toBeTruthy()
    expect(hashAlertToken(match![1])).toBe(args.p_confirm_token_hash)
  })

  it("anti-enumeration: returns the exact same neutral message without sending email when needs_confirmation=false (already confirmed or in cooldown)", async () => {
    const db = mockDb((call) => {
      if (call.target === "campaigns") return { data: { ...prelaunchCampaign, status: "live" } }
      if (call.target === "rpc:subscribe_campaign_email") {
        return {
          data: [
            {
              subscriber_id: SUBSCRIBER_ID,
              status: "confirmed",
              needs_confirmation: false,
              confirm_expires_at: null,
            },
          ],
        }
      }
      return undefined
    })
    const sent: OutgoingEmail[] = []

    const res = await subscribeToCampaignEmailAlerts({
      campaignId: CAMPAIGN_ID,
      email: "already@example.com",
      clientKey: "client-2",
      db,
      transport: makeTransport(sent),
      env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT },
    })

    expect(res).toEqual({ ok: true, message: NEUTRAL_SUBSCRIBE_MESSAGE, sentConfirmation: false })
    expect(sent).toHaveLength(0)
  })

  it("rejects invalid emails, non-subscribable campaigns, and excessive requests, and never logs PII on failures", async () => {
    const sent: OutgoingEmail[] = []
    const badEmail = await subscribeToCampaignEmailAlerts({
      campaignId: CAMPAIGN_ID,
      email: "not-an-email",
      clientKey: "client-invalid",
      db: mockDb(() => ({ data: prelaunchCampaign })),
      transport: makeTransport(sent),
    })
    expect(badEmail).toEqual({ ok: false, message: INVALID_EMAIL_MESSAGE })

    const draftCampaign = await subscribeToCampaignEmailAlerts({
      campaignId: CAMPAIGN_ID,
      email: "secret.user@example.com",
      clientKey: "client-draft",
      db: mockDb(() => ({ data: { ...prelaunchCampaign, status: "draft", prelaunch_public: false } })),
      transport: makeTransport(sent),
    })
    expect(draftCampaign).toEqual({ ok: false, message: NOT_SUBSCRIBABLE_MESSAGE })

    // DB failure must NEVER log the raw email or token
    const failDb = mockDb((call) => {
      if (call.target === "campaigns") return { data: prelaunchCampaign }
      return { error: { code: "57014", message: "timeout for secret.user@example.com" } }
    })
    const failRes = await subscribeToCampaignEmailAlerts({
      campaignId: CAMPAIGN_ID,
      email: "secret.user@example.com",
      clientKey: "client-fail",
      db: failDb,
      transport: makeTransport(sent),
      env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT },
    })
    expect(failRes.ok).toBe(false)
    const logged = JSON.stringify([vi.mocked(console.warn).mock.calls, vi.mocked(console.error).mock.calls])
    expect(logged).not.toContain("secret.user@example.com")

    // Rate limit after 5 requests per (client, campaign)
    const okDb = mockDb((call) => {
      if (call.target === "campaigns") return { data: prelaunchCampaign }
      return { data: [{ subscriber_id: SUBSCRIBER_ID, status: "confirmed", needs_confirmation: false }] }
    })
    for (let i = 0; i < 5; i++) {
      const ok = await subscribeToCampaignEmailAlerts({
        campaignId: CAMPAIGN_ID,
        email: `u${i}@example.com`,
        clientKey: "client-rl",
        db: okDb,
        transport: makeTransport(sent),
      })
      expect(ok.ok).toBe(true)
    }
    const limited = await subscribeToCampaignEmailAlerts({
      campaignId: CAMPAIGN_ID,
      email: "u6@example.com",
      clientKey: "client-rl",
      db: okDb,
      transport: makeTransport(sent),
    })
    expect(limited).toEqual({ ok: false, rateLimited: true, message: RATE_LIMITED_MESSAGE })
  })
})

describe("confirmCampaignEmailSubscription & unsubscribeCampaignEmailAlert (DOS/Give#1178)", () => {
  it("confirms valid tokens via hash and handles expired, not_found, invalid, and DB errors without logging tokens", async () => {
    const rawToken = generateConfirmToken()
    const calls: Call[] = []
    const db = mockDb((call) => {
      if (call.target === "rpc:confirm_campaign_email_subscription") {
        return {
          data: [{ confirmed: true, subscriber_id: SUBSCRIBER_ID, campaign_id: CAMPAIGN_ID, status: "confirmed" }],
        }
      }
      if (call.target === "campaigns") return { data: { slug: "xay-truong-ban-may" } }
      return undefined
    }, calls)

    const confirmed = await confirmCampaignEmailSubscription(rawToken, { db })
    expect(confirmed).toEqual({ status: "confirmed", campaignSlug: "xay-truong-ban-may" })
    expect(op(calls[0], "args")).toEqual([{ p_confirm_token_hash: hashAlertToken(rawToken) }])

    expect(
      await confirmCampaignEmailSubscription(rawToken, {
        db: mockDb(() => ({ data: [{ confirmed: false, status: "expired" }] })),
      })
    ).toEqual({ status: "expired", campaignSlug: null })

    expect(
      await confirmCampaignEmailSubscription(rawToken, {
        db: mockDb(() => ({ data: [{ confirmed: false, status: "not_found" }] })),
      })
    ).toEqual({ status: "not_found", campaignSlug: null })

    const invalidCalls: Call[] = []
    expect(await confirmCampaignEmailSubscription("short", { db: mockDb(() => undefined, invalidCalls) })).toEqual({
      status: "invalid",
      campaignSlug: null,
    })
    expect(invalidCalls).toHaveLength(0)

    const errRes = await confirmCampaignEmailSubscription(rawToken, {
      db: mockDb(() => ({ error: { code: "57014", message: `db err ${rawToken}` } })),
    })
    expect(errRes.status).toBe("error")
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(rawToken)
  })

  it("unsubscribes idempotently via SHA-256 hash and rejects malformed tokens before hitting DB", async () => {
    const rawToken = generateConfirmToken()
    const calls: Call[] = []
    const db = mockDb(
      () => ({
        data: [{ unsubscribed: true, subscriber_id: SUBSCRIBER_ID, campaign_id: CAMPAIGN_ID, status: "unsubscribed" }],
      }),
      calls
    )
    expect(await unsubscribeCampaignEmailAlert(rawToken, { db })).toEqual({ status: "done" })
    expect(op(calls[0], "args")).toEqual([{ p_unsubscribe_token_hash: hashAlertToken(rawToken) }])

    const noDbCalls: Call[] = []
    expect(await unsubscribeCampaignEmailAlert("bad", { db: mockDb(() => undefined, noDbCalls) })).toEqual({
      status: "invalid",
    })
    expect(noDbCalls).toHaveLength(0)
  })
})

describe("fanOutCampaignEmailAlert & scheduleCampaignUpdateEmailAlert (DOS/Give#1178)", () => {
  it("keyset-paginates confirmed subscribers, verifies unsubscribe token hashes, skips unverified rows, and logs zero PII", async () => {
    const email1 = "donor1@example.com"
    const hash1 = computeSubscriberEmailHash(email1)
    const unsub1 = deriveCampaignUnsubscribeToken(CAMPAIGN_ID, hash1, SECRET_CURRENT)

    const email2 = "donor2@example.com"
    const hash2 = computeSubscriberEmailHash(email2)
    const unsub2 = deriveCampaignUnsubscribeToken(CAMPAIGN_ID, hash2, SECRET_PREVIOUS)

    const calls: Call[] = []
    const db = mockDb((call) => {
      if (call.target === "rpc:list_confirmed_campaign_subscribers") {
        const [args] = op(call, "args") as [{ p_after_id: string | null }]
        if (args.p_after_id === null) {
          return {
            data: [
              {
                id: SUBSCRIBER_ID,
                email_normalized: email1,
                email_hash: hash1,
                unsubscribe_token_hash: hashAlertToken(unsub1),
              },
              {
                id: "22222222-2222-4222-8222-222222222223",
                email_normalized: "tampered@example.com",
                email_hash: computeSubscriberEmailHash("tampered@example.com"),
                unsubscribe_token_hash: "f".repeat(64),
              },
            ],
          }
        }
        return {
          data: [
            {
              id: SUBSCRIBER_ID_2,
              email_normalized: email2,
              email_hash: hash2,
              unsubscribe_token_hash: hashAlertToken(unsub2),
            },
          ],
        }
      }
      return undefined
    }, calls)

    const sent: OutgoingEmail[] = []
    const res = await fanOutCampaignEmailAlert({
      campaignId: CAMPAIGN_ID,
      campaignSlug: "xay-truong-ban-may",
      campaignTitle: "Xây trường Bản Mây",
      kind: "campaign_update",
      eventKey: "upd-42",
      updateTitle: "Đã hoàn thành móng trường",
      updateExcerpt: "Đội thi công đã hoàn thành phần móng.",
      db,
      transport: makeTransport(sent),
      origin: "https://give.vn",
      batchSize: 2,
      env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT, GIVE_RATE_LIMIT_SECRET_PREVIOUS: SECRET_PREVIOUS },
    })

    expect(res).toEqual({ sent: 2, failed: 0, skipped: 1, pages: 2 })
    expect(sent.map((m) => m.to)).toEqual([email1, email2])
    expect(sent[0].headers["List-Unsubscribe"]).toContain(encodeURIComponent(unsub1))
    expect(sent[1].headers["List-Unsubscribe"]).toContain(encodeURIComponent(unsub2))
    expect(op(calls[1], "args")).toEqual([
      { p_campaign_id: CAMPAIGN_ID, p_after_id: "22222222-2222-4222-8222-222222222223", p_limit: 2 },
    ])
  })

  it("schedules update alerts non-blockingly via after() and fails open outside request scope", async () => {
    serviceState.handler = (call) => {
      if (call.target === "campaigns") {
        return { data: { id: CAMPAIGN_ID, slug: "xay-truong-ban-may", title: "Xây trường Bản Mây" } }
      }
      if (call.target === "rpc:list_confirmed_campaign_subscribers") return { data: [] }
      return undefined
    }

    scheduleCampaignUpdateEmailAlert({
      campaignId: CAMPAIGN_ID,
      campaignSlug: "xay-truong-ban-may",
      eventKey: "post-1",
      updateTitle: "Cập nhật mới",
      updateExcerpt: "Nội dung cập nhật",
    })
    expect(afterTasks).toHaveLength(1)
    await expect(afterTasks[0]()).resolves.toBeUndefined()

    afterMock.mockImplementationOnce(() => {
      throw new Error("outside request scope")
    })
    expect(() =>
      scheduleCampaignUpdateEmailAlert({
        campaignId: CAMPAIGN_ID,
        campaignSlug: "xay-truong-ban-may",
        eventKey: "post-2",
        updateTitle: "Cập nhật 2",
      })
    ).not.toThrow()
  })
})
