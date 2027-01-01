import { createHash } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { Db } from "@/lib/campaigns"
import {
  CONFIRM_TTL_HOURS,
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

const undiciFetchMock = vi.hoisted(() =>
  vi.fn<typeof fetch>(() => Promise.reject(new Error("unmocked undici.fetch in campaign-alerts.test.ts")))
)

vi.mock("next/server", () => ({
  after: afterMock,
}))

vi.mock("undici", async (importOriginal) => {
  const actual = await importOriginal<typeof import("undici")>()
  return {
    ...actual,
    fetch: undiciFetchMock,
  }
})

vi.mock("@/lib/supabase", () => ({
  dbService: () => fakeDb((call) => serviceState.handler(call), serviceState.calls),
}))

const {
  buildCampaignAlertConfirmEmail,
  buildCampaignAlertUpdateEmail,
  campaignAlertExcerpt,
  computeSubscriberEmailHash,
  confirmCampaignEmailSubscription,
  deriveCampaignUnsubscribeToken,
  dispatchCampaignAlertContinuation,
  fanOutCampaignEmailAlert,
  generateConfirmToken,
  hashAlertToken,
  resetCampaignAlertRateLimit,
  resolveCampaignAlertEmailSettings,
  resolveCampaignUnsubscribeToken,
  scheduleActivatedPrelaunchAlerts,
  scheduleCampaignImpactReportEmailAlert,
  scheduleCampaignLaunchedEmailAlert,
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
    expect(confirmEmail.idempotencyKey).not.toContain(confirmToken)
    expect(confirmEmail.headers["Message-ID"]).not.toContain(confirmToken)

    // Privacy & unsubscribe copy aligns with /bao-mat v1.3 (DOS/Give#1495)
    for (const rendered of [confirmEmail.text, confirmEmail.html]) {
      const normalized = rendered.replace(/\s+/g, " ")
      expect(normalized).toContain("hủy nhận email bất cứ lúc nào qua liên kết hủy đăng ký trong mỗi thư")
      expect(normalized).toContain(
        `dữ liệu chưa xác nhận sẽ tự xóa sau 7 ngày kể từ khi liên kết xác nhận (hiệu lực ${CONFIRM_TTL_HOURS} giờ) hết hạn`
      )
      expect(normalized).not.toMatch(/1\s+cú\s+nhấp\s+chuột/i)
      expect(normalized).not.toMatch(/tự\s+xóa\s+sau\s+7\s+ngày(?=[.,;]|$)/i)
    }

    // Resends with a fresh confirm token produce a distinct Message-ID & idempotencyKey
    const confirmEmailResend = buildCampaignAlertConfirmEmail({
      to: "a@example.com",
      from: "Give <no-reply@give.vn>",
      origin: "https://give.vn",
      campaignId: CAMPAIGN_ID,
      campaignTitle: "Xây trường Bản Mây",
      campaignSlug: "xay-truong-ban-may",
      prelaunch: true,
      confirmToken: generateConfirmToken(),
      unsubscribeToken: unsubToken,
      subscriberId: SUBSCRIBER_ID,
    })
    expect(confirmEmailResend.idempotencyKey).not.toBe(confirmEmail.idempotencyKey)
    expect(confirmEmailResend.headers["Message-ID"]).not.toBe(confirmEmail.headers["Message-ID"])

    const impactEmail = buildCampaignAlertUpdateEmail({
      to: "a@example.com",
      from: "Give <no-reply@give.vn>",
      origin: "https://give.vn",
      campaignId: CAMPAIGN_ID,
      campaignTitle: "Xây trường Bản Mây",
      campaignSlug: "xay-truong-ban-may",
      kind: "campaign_impact_report",
      updateExcerpt: "Hoàn thành 2 phòng học cho 60 học sinh vùng cao.",
      eventKey: `impact-report-${CAMPAIGN_ID}`,
      subscriberId: SUBSCRIBER_ID,
      unsubscribeToken: unsubToken,
    })
    expect(impactEmail.subject).toContain("Báo cáo tổng kết")
    expect(impactEmail.html).toContain("https://give.vn/chien-dich/xay-truong-ban-may#bao-cao-tong-ket")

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

  it("renders Markdown bodies as plain text in update and impact report emails (DOS/Give#1474)", () => {
    const body = [
      "## 1. Kết quả đã thực hiện",
      "",
      "- Thời gian thực hiện: 30/12/2026.",
      "- **Kinh phí:** 50.000.000 đ, liên hệ ****1234 và ****5678.",
      "",
      "![Ảnh trao quà](https://img.example/a.png)",
      "Xem [sao kê đầy đủ](https://sheet.example/sao-ke).",
    ].join("\n")
    const plain =
      "1. Kết quả đã thực hiện Thời gian thực hiện: 30/12/2026. Kinh phí: 50.000.000 đ, liên hệ ****1234 và ****5678. Xem sao kê đầy đủ."

    for (const kind of ["campaign_update", "campaign_impact_report"] as const) {
      const build = (updateExcerpt: string | null) =>
        buildCampaignAlertUpdateEmail({
          to: "a@example.com",
          from: "Give <no-reply@give.vn>",
          origin: "https://give.vn",
          campaignId: CAMPAIGN_ID,
          campaignTitle: "Xây trường Bản Mây",
          campaignSlug: "xay-truong-ban-may",
          kind,
          updateExcerpt,
          eventKey: "upd-md",
          subscriberId: SUBSCRIBER_ID,
          unsubscribeToken: "t".repeat(43),
        })

      const rendered = build(campaignAlertExcerpt(body))
      expect(rendered.html).toContain(`>${plain}</p>`)
      expect(rendered.text).toContain(plain)
      for (const part of [rendered.html, rendered.text]) {
        expect(part).not.toContain("img.example")
        expect(part).not.toContain("sheet.example")
        expect(part).not.toContain("](")
      }

      // Plain text on a continuation hop is not stripped a second time.
      const literal = "- 5.000.000 đ *phí* [Sao kê]: đã đăng"
      expect(build(literal).html).toContain(`>${literal}</p>`)

      const imageOnly = build(campaignAlertExcerpt("![Ảnh](https://img.example/a.png)"))
      expect(imageOnly.html).not.toMatch(/<p\b[^>]*>\s*<\/p>/)
      expect(imageOnly.html).not.toContain("img.example")
      expect(imageOnly.html.match(/class="email-text"/g)).toHaveLength(1)
    }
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

  it("rejects RFC 5322 address-parser metacharacters, invalid emails, non-subscribable campaigns, misconfigured secret/prod-DB env before DB mutation, and excessive requests without logging PII", async () => {
    const sent: OutgoingEmail[] = []
    for (const bad of [
      "not-an-email",
      "x1<victim@example.com>",
      "victim@example.com,garbage.com",
      '"quoted"@example.com',
      "a..b@example.com",
      "a@bad_domain.com",
    ]) {
      const badCalls: Call[] = []
      const res = await subscribeToCampaignEmailAlerts({
        campaignId: CAMPAIGN_ID,
        email: bad,
        clientKey: `client-invalid-${bad}`,
        db: mockDb(() => ({ data: prelaunchCampaign }), badCalls),
        transport: makeTransport(sent),
        env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT },
      })
      expect(res, bad).toEqual({ ok: false, message: INVALID_EMAIL_MESSAGE })
      expect(badCalls, bad).toHaveLength(0)
    }

    // Missing signing secret fails closed BEFORE any DB write
    const noSecretCalls: Call[] = []
    const noSecret = await subscribeToCampaignEmailAlerts({
      campaignId: CAMPAIGN_ID,
      email: "donor@example.com",
      clientKey: "client-no-secret",
      db: mockDb(() => ({ data: prelaunchCampaign }), noSecretCalls),
      transport: makeTransport(sent),
      env: { VERCEL_ENV: "production" },
    })
    expect(noSecret.ok).toBe(false)
    expect(noSecretCalls).toHaveLength(0)

    // Non-production deployment pointed at Production Supabase DB fails closed BEFORE any DB write
    const prodDbGuard = resolveCampaignAlertEmailSettings({
      VERCEL_ENV: "preview",
      NEXT_PUBLIC_SUPABASE_URL: "https://gulptwduchsjcsbndmua.supabase.co",
      EMAIL_LINK_ORIGIN: "https://beta.give.vn",
    })
    expect(prodDbGuard).toMatchObject({ ok: false })
    const prodDbCalls: Call[] = []
    const blockedProdDb = await subscribeToCampaignEmailAlerts({
      campaignId: CAMPAIGN_ID,
      email: "donor@example.com",
      clientKey: "client-prod-db",
      db: mockDb(() => ({ data: prelaunchCampaign }), prodDbCalls),
      env: {
        VERCEL_ENV: "preview",
        GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT,
        NEXT_PUBLIC_SUPABASE_URL: "https://gulptwduchsjcsbndmua.supabase.co",
      },
    })
    expect(blockedProdDb.ok).toBe(false)
    expect(prodDbCalls).toHaveLength(0)

    // Never retries when outcomeUnknown is true (prevents duplicate delivery after MAIL FROM)
    let unknownAttempts = 0
    const unknownTransport: EmailTransport = {
      send: vi.fn(async () => {
        unknownAttempts += 1
        return { ok: false as const, permanent: false, outcomeUnknown: true, error: "send_timeout" }
      }),
    }
    const unknownRes = await subscribeToCampaignEmailAlerts({
      campaignId: CAMPAIGN_ID,
      email: "timeout@example.com",
      clientKey: "client-timeout",
      db: mockDb((call) => {
        if (call.target === "campaigns") return { data: prelaunchCampaign }
        return {
          data: [{ subscriber_id: SUBSCRIBER_ID, status: "pending", needs_confirmation: true }],
        }
      }),
      transport: unknownTransport,
      env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT },
      retryDelayMs: 0,
    })
    expect(unknownRes.ok).toBe(false)
    expect(unknownRes.message).toContain("15 phút")
    expect(unknownAttempts).toBe(1)

    // Single transient SMTP retry recovers cleanly
    let sendAttempts = 0
    const flakyTransport: EmailTransport = {
      send: vi.fn(async (email: OutgoingEmail) => {
        sendAttempts += 1
        if (sendAttempts === 1) return { ok: false as const, permanent: false, error: "421 try again" }
        sent.push(email)
        return { ok: true as const, messageId: "recovered-1" }
      }),
    }
    const recovered = await subscribeToCampaignEmailAlerts({
      campaignId: CAMPAIGN_ID,
      email: "retry@example.com",
      clientKey: "client-retry",
      db: mockDb((call) => {
        if (call.target === "campaigns") return { data: prelaunchCampaign }
        return {
          data: [{ subscriber_id: SUBSCRIBER_ID, status: "pending", needs_confirmation: true }],
        }
      }),
      transport: flakyTransport,
      env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT },
      retryDelayMs: 0,
    })
    expect(recovered).toEqual({ ok: true, message: NEUTRAL_SUBSCRIBE_MESSAGE, sentConfirmation: true })
    expect(sendAttempts).toBe(2)

    const draftCampaign = await subscribeToCampaignEmailAlerts({
      campaignId: CAMPAIGN_ID,
      email: "secret.user@example.com",
      clientKey: "client-draft",
      db: mockDb(() => ({ data: { ...prelaunchCampaign, status: "draft", prelaunch_public: false } })),
      transport: makeTransport(sent),
      env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT },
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
        env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT },
      })
      expect(ok.ok).toBe(true)
    }
    const limited = await subscribeToCampaignEmailAlerts({
      campaignId: CAMPAIGN_ID,
      email: "u6@example.com",
      clientKey: "client-rl",
      db: okDb,
      transport: makeTransport(sent),
      env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT },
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

    // Authoritative DB slug overrides any tampered fallbackSlug query param
    const confirmed = await confirmCampaignEmailSubscription(rawToken, { db, fallbackSlug: "other-campaign" })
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

    expect(res).toEqual({
      sent: 2,
      failed: 0,
      skipped: 1,
      pages: 2,
      stoppedReason: "completed",
      nextCursor: SUBSCRIBER_ID_2,
    })
    expect(console.warn).toHaveBeenCalledWith(
      "campaign_alerts.fanout_summary",
      expect.objectContaining({ campaignId: CAMPAIGN_ID, sent: 2, skipped: 1, stoppedReason: "completed" })
    )
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(email1)
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(email2)
    expect(sent.map((m) => m.to)).toEqual([email1, email2])
    expect(sent[0].headers["List-Unsubscribe"]).toContain(encodeURIComponent(unsub1))
    expect(sent[1].headers["List-Unsubscribe"]).toContain(encodeURIComponent(unsub2))
    expect(op(calls[1], "args")).toEqual([
      { p_campaign_id: CAMPAIGN_ID, p_after_id: "22222222-2222-4222-8222-222222222223", p_limit: 2 },
    ])

    // Enforces wall-clock budgetMs, stops cleanly without dropping page 2, and resuming via startAfterId delivers page 2
    const page1Sent: OutgoingEmail[] = []
    let clock = 0
    const budgeted = await fanOutCampaignEmailAlert({
      campaignId: CAMPAIGN_ID,
      campaignSlug: "xay-truong-ban-may",
      campaignTitle: "Xây trường Bản Mây",
      kind: "campaign_launched",
      eventKey: "launch-budget",
      db,
      transport: makeTransport(page1Sent),
      origin: "https://give.vn",
      batchSize: 2,
      budgetMs: 6_000,
      sendTimeoutMs: 1_000,
      now: () => {
        const cur = clock
        clock += 500
        return cur
      },
      env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT },
    })
    expect(budgeted.stoppedReason).toBe("budget_exhausted")
    expect(budgeted.sent).toBe(1)
    expect(budgeted.nextCursor).toBe("22222222-2222-4222-8222-222222222223")

    const page2Sent: OutgoingEmail[] = []
    const resumed = await fanOutCampaignEmailAlert({
      campaignId: CAMPAIGN_ID,
      campaignSlug: "xay-truong-ban-may",
      campaignTitle: "Xây trường Bản Mây",
      kind: "campaign_launched",
      eventKey: "launch-budget",
      startAfterId: budgeted.nextCursor,
      db,
      transport: makeTransport(page2Sent),
      origin: "https://give.vn",
      batchSize: 2,
      env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT, GIVE_RATE_LIMIT_SECRET_PREVIOUS: SECRET_PREVIOUS },
    })
    expect(resumed).toMatchObject({ sent: 1, failed: 0, skipped: 0, stoppedReason: "completed" })
    expect(page2Sent.map((m) => m.to)).toEqual([email2])
  })

  it("handles send timeouts before/after MAIL FROM without reusing aborted transport, transient failures near deadline, hold vs stop, list RPC errors, maxPages full page, and non-2xx continuation responses", async () => {
    const email1 = "s1@example.com"
    const hash1 = computeSubscriberEmailHash(email1)
    const unsub1 = deriveCampaignUnsubscribeToken(CAMPAIGN_ID, hash1, SECRET_CURRENT)
    const email2 = "s2@example.com"
    const hash2 = computeSubscriberEmailHash(email2)
    const unsub2 = deriveCampaignUnsubscribeToken(CAMPAIGN_ID, hash2, SECRET_CURRENT)

    const twoRowDb = mockDb(() => ({
      data: [
        {
          id: SUBSCRIBER_ID,
          email_normalized: email1,
          email_hash: hash1,
          unsubscribe_token_hash: hashAlertToken(unsub1),
        },
        {
          id: SUBSCRIBER_ID_2,
          email_normalized: email2,
          email_hash: hash2,
          unsubscribe_token_hash: hashAlertToken(unsub2),
        },
      ],
    }))

    // 1. Timeout BEFORE MAIL FROM: calls abort(), does NOT reuse transport for row 2, does NOT advance cursor
    const abortBefore = vi.fn()
    const sendBefore = vi.fn(() => new Promise<never>(() => {}))
    const timeoutBefore = await fanOutCampaignEmailAlert({
      campaignId: CAMPAIGN_ID,
      campaignSlug: "xay-truong-ban-may",
      campaignTitle: "Xây trường Bản Mây",
      kind: "campaign_update",
      eventKey: "upd-to-before",
      db: twoRowDb,
      transport: { send: sendBefore, abort: abortBefore, reachedEnvelope: () => false },
      sendTimeoutMs: 15,
      env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT },
    })
    expect(abortBefore).toHaveBeenCalledTimes(1)
    expect(sendBefore).toHaveBeenCalledTimes(1)
    expect(timeoutBefore).toMatchObject({ stoppedReason: "transient_error", nextCursor: null, sent: 0, failed: 1 })

    // 2. Timeout AFTER MAIL FROM: calls abort(), stops immediately, advances cursor past timed-out row
    const abortAfter = vi.fn()
    const sendAfter = vi.fn(() => new Promise<never>(() => {}))
    const timeoutAfter = await fanOutCampaignEmailAlert({
      campaignId: CAMPAIGN_ID,
      campaignSlug: "xay-truong-ban-may",
      campaignTitle: "Xây trường Bản Mây",
      kind: "campaign_update",
      eventKey: "upd-to-after",
      db: twoRowDb,
      transport: { send: sendAfter, abort: abortAfter, reachedEnvelope: () => true },
      sendTimeoutMs: 15,
      env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT },
    })
    expect(abortAfter).toHaveBeenCalledTimes(1)
    expect(sendAfter).toHaveBeenCalledTimes(1)
    expect(timeoutAfter).toMatchObject({
      stoppedReason: "transient_error",
      nextCursor: SUBSCRIBER_ID,
      sent: 0,
      failed: 1,
    })

    // 3. Transient failure near deadline (retry doesn't fit budget): stops with budget_exhausted without advancing cursor
    let clock = 0
    const nearDeadline = await fanOutCampaignEmailAlert({
      campaignId: CAMPAIGN_ID,
      campaignSlug: "xay-truong-ban-may",
      campaignTitle: "Xây trường Bản Mây",
      kind: "campaign_update",
      eventKey: "upd-near-deadline",
      db: twoRowDb,
      transport: { send: vi.fn(async () => ({ ok: false as const, permanent: false, error: "421 busy" })) },
      budgetMs: 8_000,
      sendTimeoutMs: 2_000,
      retryDelayMs: 500,
      now: () => {
        const cur = clock
        clock += 2_000
        return cur
      },
      env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT },
    })
    expect(nearDeadline).toMatchObject({ stoppedReason: "budget_exhausted", nextCursor: null, sent: 0, failed: 1 })

    // 4. SES daily quota hold vs per-second stop: distinct stop reasons, neither advances cursor
    const heldRes = await fanOutCampaignEmailAlert({
      campaignId: CAMPAIGN_ID,
      campaignSlug: "xay-truong-ban-may",
      campaignTitle: "Xây trường Bản Mây",
      kind: "campaign_update",
      eventKey: "upd-hold",
      db: twoRowDb,
      transport: { send: vi.fn(async () => ({ ok: false as const, permanent: false, hold: true, error: "quota" })) },
      env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT },
    })
    expect(heldRes).toMatchObject({ stoppedReason: "held", nextCursor: null, failed: 1 })

    const stopRes = await fanOutCampaignEmailAlert({
      campaignId: CAMPAIGN_ID,
      campaignSlug: "xay-truong-ban-may",
      campaignTitle: "Xây trường Bản Mây",
      kind: "campaign_update",
      eventKey: "upd-stop",
      db: twoRowDb,
      transport: { send: vi.fn(async () => ({ ok: false as const, permanent: false, stop: true, error: "rate" })) },
      retryDelayMs: 0,
      env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT },
    })
    expect(stopRes).toMatchObject({ stoppedReason: "throttled", nextCursor: null, failed: 1 })

    // 5. List RPC error on page 2 preserves page 1 cursor and returns transient_error
    let listPage = 0
    const partialErrDb = mockDb(() => {
      listPage += 1
      if (listPage === 1) {
        return {
          data: [
            {
              id: SUBSCRIBER_ID,
              email_normalized: email1,
              email_hash: hash1,
              unsubscribe_token_hash: hashAlertToken(unsub1),
            },
          ],
        }
      }
      return { error: { code: "57014", message: "timeout" } }
    })
    const listErrRes = await fanOutCampaignEmailAlert({
      campaignId: CAMPAIGN_ID,
      campaignSlug: "xay-truong-ban-may",
      campaignTitle: "Xây trường Bản Mây",
      kind: "campaign_update",
      eventKey: "upd-list-err",
      db: partialErrDb,
      transport: makeTransport([]),
      batchSize: 1,
      env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT },
    })
    expect(listErrRes).toMatchObject({ stoppedReason: "transient_error", nextCursor: SUBSCRIBER_ID, sent: 1 })

    // 6. Hitting maxPages with a full page sets budget_exhausted so continuation runs
    const maxPagesRes = await fanOutCampaignEmailAlert({
      campaignId: CAMPAIGN_ID,
      campaignSlug: "xay-truong-ban-may",
      campaignTitle: "Xây trường Bản Mây",
      kind: "campaign_update",
      eventKey: "upd-max-pages",
      db: twoRowDb,
      transport: makeTransport([]),
      batchSize: 2,
      maxPages: 1,
      env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT },
    })
    expect(maxPagesRes).toMatchObject({ stoppedReason: "budget_exhausted", nextCursor: SUBSCRIBER_ID_2, sent: 2 })

    // 7. dispatchCampaignAlertContinuation NEVER retries HTTP 500 (deliberate route 500s may have already executed work or scheduled hop+1)
    const bad500Fetch = vi.fn(async () => new Response("error", { status: 500 })) as unknown as typeof fetch
    const dispatched500 = await dispatchCampaignAlertContinuation(
      {
        campaignId: CAMPAIGN_ID,
        kind: "campaign_update",
        eventKey: "upd-1",
        startAfterId: SUBSCRIBER_ID,
        hop: 1,
      },
      {
        env: { CRON_SECRET: "secret-1234567890", NEXT_PUBLIC_SITE_URL: "https://give.vn", VERCEL_ENV: "production" },
        fetchImpl: bad500Fetch,
        retryDelayMs: 0,
      }
    )
    expect(dispatched500).toBe(false)
    expect(bad500Fetch).toHaveBeenCalledTimes(1)
    expect(console.error).toHaveBeenCalledWith(
      "campaign_alerts.continuation_dispatch_rejected",
      expect.objectContaining({ campaignId: CAMPAIGN_ID, kind: "campaign_update", hop: 1, status: 500, attempts: 1 })
    )

    // 7a. Route 500 responses for campaign_lookup_failed, update_lookup_failed, error (with handoff), and held are dispatched ONCE;
    //     continuationScheduled: true is treated as accepted handoff while held (continuationScheduled: false) returns false.
    const route500Cases: Array<{ label: string; body: Record<string, unknown>; expected: boolean }> = [
      {
        label: "campaign_lookup_failed",
        body: { error: "campaign_lookup_failed", hop: 1, continuationScheduled: true },
        expected: true,
      },
      {
        label: "update_lookup_failed",
        body: { error: "update_lookup_failed", hop: 1, continuationScheduled: true },
        expected: true,
      },
      {
        label: "error_with_remaining_handoff",
        body: { ok: false, hop: 1, continuationScheduled: true, stoppedReason: "error" },
        expected: true,
      },
      {
        label: "held_daily_quota",
        body: { ok: false, hop: 1, continuationScheduled: false, stoppedReason: "held" },
        expected: false,
      },
    ]
    for (const tc of route500Cases) {
      const routeFetch = vi.fn(
        async () =>
          new Response(JSON.stringify(tc.body), {
            status: 500,
            headers: { "Content-Type": "application/json", "X-Give-Continuation-Handled": "1" },
          })
      ) as unknown as typeof fetch
      const ok = await dispatchCampaignAlertContinuation(
        {
          campaignId: CAMPAIGN_ID,
          kind: "campaign_launched",
          eventKey: `launch-${tc.label}`,
          startAfterId: SUBSCRIBER_ID,
          hop: 1,
        },
        {
          env: { CRON_SECRET: "secret-1234567890", NEXT_PUBLIC_SITE_URL: "https://give.vn", VERCEL_ENV: "production" },
          fetchImpl: routeFetch,
          retryDelayMs: 0,
        }
      )
      expect(ok, tc.label).toBe(tc.expected)
      expect(routeFetch, tc.label).toHaveBeenCalledTimes(1)
    }

    // 7b. Transient pre-handler gateway/rate-limit rejections (503/502/504/429) and pre-delivery connect errors retry up to bounded cap
    const bad503Fetch = vi.fn(async () => new Response("unavailable", { status: 503 })) as unknown as typeof fetch
    const dispatched503 = await dispatchCampaignAlertContinuation(
      {
        campaignId: CAMPAIGN_ID,
        kind: "campaign_update",
        eventKey: "upd-503",
        startAfterId: SUBSCRIBER_ID,
        hop: 1,
      },
      {
        env: { CRON_SECRET: "secret-1234567890", NEXT_PUBLIC_SITE_URL: "https://give.vn", VERCEL_ENV: "production" },
        fetchImpl: bad503Fetch,
        retryDelayMs: 0,
      }
    )
    expect(dispatched503).toBe(false)
    expect(bad503Fetch).toHaveBeenCalledTimes(3)
    expect(console.error).toHaveBeenCalledWith(
      "campaign_alerts.continuation_dispatch_rejected",
      expect.objectContaining({ campaignId: CAMPAIGN_ID, kind: "campaign_update", hop: 1, status: 503, attempts: 3 })
    )

    let flakyAttempt = 0
    const flakyFetch = vi.fn(async () => {
      flakyAttempt += 1
      if (flakyAttempt === 1) {
        throw new TypeError("fetch failed", {
          cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }),
        })
      }
      if (flakyAttempt === 2) return new Response("unavailable", { status: 503 })
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }) as unknown as typeof fetch
    const recovered = await dispatchCampaignAlertContinuation(
      {
        campaignId: CAMPAIGN_ID,
        kind: "campaign_launched",
        eventKey: "launch-retry",
        startAfterId: SUBSCRIBER_ID,
        hop: 1,
      },
      {
        env: { CRON_SECRET: "secret-1234567890", NEXT_PUBLIC_SITE_URL: "https://give.vn", VERCEL_ENV: "production" },
        fetchImpl: flakyFetch,
        retryDelayMs: 0,
      }
    )
    expect(recovered).toBe(true)
    expect(flakyFetch).toHaveBeenCalledTimes(3)

    // 7b-ii. Pre-delivery UND_ERR_CONNECT_TIMEOUT (via cause.code and direct error.code) retries cleanly (DOS/Give#1435)
    let connectTimeoutAttempts = 0
    const connectTimeoutFetch = vi.fn(async () => {
      connectTimeoutAttempts += 1
      if (connectTimeoutAttempts === 1) {
        throw new TypeError("fetch failed", {
          cause: Object.assign(new Error("Connect Timeout Error"), { code: "UND_ERR_CONNECT_TIMEOUT" }),
        })
      }
      if (connectTimeoutAttempts === 2) {
        throw Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }) as unknown as typeof fetch
    const connectTimeoutRecovered = await dispatchCampaignAlertContinuation(
      {
        campaignId: CAMPAIGN_ID,
        kind: "campaign_update",
        eventKey: "upd-connect-timeout",
        startAfterId: SUBSCRIBER_ID,
        hop: 1,
      },
      {
        env: { CRON_SECRET: "secret-1234567890", NEXT_PUBLIC_SITE_URL: "https://give.vn", VERCEL_ENV: "production" },
        fetchImpl: connectTimeoutFetch,
        retryDelayMs: 0,
      }
    )
    expect(connectTimeoutRecovered).toBe(true)
    expect(connectTimeoutFetch).toHaveBeenCalledTimes(3)

    // 7b-ii-b. EAI_AGAIN and homogeneous pre-delivery AggregateError retry cleanly; mixed AggregateError does NOT retry
    let aggAttempts = 0
    const aggFetch = vi.fn(async () => {
      aggAttempts += 1
      if (aggAttempts === 1) {
        throw new TypeError("fetch failed", {
          cause: new AggregateError([
            Object.assign(new Error("connect ECONNREFUSED ::1"), { code: "ECONNREFUSED" }),
            Object.assign(new Error("connect ECONNREFUSED 127.0.0.1"), { code: "ECONNREFUSED" }),
          ]),
        })
      }
      if (aggAttempts === 2) {
        throw new TypeError("fetch failed", {
          cause: Object.assign(new Error("getaddrinfo EAI_AGAIN"), { code: "EAI_AGAIN" }),
        })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }) as unknown as typeof fetch
    const aggRecovered = await dispatchCampaignAlertContinuation(
      {
        campaignId: CAMPAIGN_ID,
        kind: "campaign_update",
        eventKey: "upd-agg-retry",
        startAfterId: SUBSCRIBER_ID,
        hop: 1,
      },
      {
        env: { CRON_SECRET: "secret-1234567890", NEXT_PUBLIC_SITE_URL: "https://give.vn", VERCEL_ENV: "production" },
        fetchImpl: aggFetch,
        retryDelayMs: 0,
      }
    )
    expect(aggRecovered).toBe(true)
    expect(aggFetch).toHaveBeenCalledTimes(3)

    const mixedAggFetch = vi.fn(async () => {
      throw new TypeError("fetch failed", {
        cause: new AggregateError([
          Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }),
          Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }),
        ]),
      })
    }) as unknown as typeof fetch
    const mixedAggRes = await dispatchCampaignAlertContinuation(
      {
        campaignId: CAMPAIGN_ID,
        kind: "campaign_update",
        eventKey: "upd-mixed-agg",
        startAfterId: SUBSCRIBER_ID,
        hop: 1,
      },
      {
        env: { CRON_SECRET: "secret-1234567890", NEXT_PUBLIC_SITE_URL: "https://give.vn", VERCEL_ENV: "production" },
        fetchImpl: mixedAggFetch,
        retryDelayMs: 0,
      }
    )
    expect(mixedAggRes).toBe(false)
    expect(mixedAggFetch).toHaveBeenCalledTimes(1)

    // 7b-iii. Post-send socket drops (ECONNRESET, UND_ERR_SOCKET) and generic TypeError NEVER retry (strictly 1 fetch call, PII-free log, DOS/Give#1435)
    const nonRetryableErrors: Array<{ label: string; err: Error; expectedCode?: string }> = [
      {
        label: "ECONNRESET",
        err: new TypeError("fetch failed for secret@example.com", {
          cause: Object.assign(new Error("read ECONNRESET 0901234567"), { code: "ECONNRESET" }),
        }),
        expectedCode: "ECONNRESET",
      },
      {
        label: "UND_ERR_SOCKET",
        err: new TypeError("fetch failed", {
          cause: Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" }),
        }),
        expectedCode: "UND_ERR_SOCKET",
      },
      {
        label: "generic_TypeError",
        err: new TypeError("fetch failed"),
      },
    ]
    for (const tc of nonRetryableErrors) {
      vi.mocked(console.error).mockClear()
      const postSendFetch = vi.fn(async () => {
        throw tc.err
      }) as unknown as typeof fetch
      const postSendRes = await dispatchCampaignAlertContinuation(
        {
          campaignId: CAMPAIGN_ID,
          kind: "campaign_update",
          eventKey: `upd-${tc.label}`,
          startAfterId: SUBSCRIBER_ID,
          hop: 1,
        },
        {
          env: { CRON_SECRET: "secret-1234567890", NEXT_PUBLIC_SITE_URL: "https://give.vn", VERCEL_ENV: "production" },
          fetchImpl: postSendFetch,
          retryDelayMs: 0,
        }
      )
      expect(postSendRes, tc.label).toBe(false)
      expect(postSendFetch, tc.label).toHaveBeenCalledTimes(1)
      expect(console.error).toHaveBeenCalledWith(
        "campaign_alerts.continuation_dispatch_failed",
        expect.objectContaining({
          campaignId: CAMPAIGN_ID,
          kind: "campaign_update",
          hop: 1,
          error: "TypeError",
          retryable: false,
          attempts: 1,
          ...(tc.expectedCode ? { code: tc.expectedCode } : {}),
        })
      )
      const logged = JSON.stringify(vi.mocked(console.error).mock.calls)
      expect(logged, tc.label).not.toContain("secret@example.com")
      expect(logged, tc.label).not.toContain("0901234567")
    }

    // 7c. dispatchCampaignAlertContinuation does NOT retry non-retryable 401/400 client rejections or timeouts
    const authFailFetch = vi.fn(async () => new Response("unauthorized", { status: 401 })) as unknown as typeof fetch
    const authRejected = await dispatchCampaignAlertContinuation(
      {
        campaignId: CAMPAIGN_ID,
        kind: "campaign_update",
        eventKey: "upd-401",
        startAfterId: null,
        hop: 1,
      },
      {
        env: { CRON_SECRET: "secret-1234567890", NEXT_PUBLIC_SITE_URL: "https://give.vn", VERCEL_ENV: "production" },
        fetchImpl: authFailFetch,
        retryDelayMs: 0,
      }
    )
    expect(authRejected).toBe(false)
    expect(authFailFetch).toHaveBeenCalledTimes(1)

    const timeoutFetch = vi.fn(async () => {
      const err = new Error("timed out")
      err.name = "TimeoutError"
      throw err
    }) as unknown as typeof fetch
    const timedOutOk = await dispatchCampaignAlertContinuation(
      {
        campaignId: CAMPAIGN_ID,
        kind: "campaign_update",
        eventKey: "upd-timeout",
        startAfterId: null,
        hop: 1,
      },
      {
        env: { CRON_SECRET: "secret-1234567890", NEXT_PUBLIC_SITE_URL: "https://give.vn", VERCEL_ENV: "production" },
        fetchImpl: timeoutFetch,
        retryDelayMs: 0,
      }
    )
    expect(timedOutOk).toBe(true)
    expect(timeoutFetch).toHaveBeenCalledTimes(1)

    // 8. Two fast pre-envelope failures (e.g. short SES outage) stop without advancing cursor or attempting row 2
    const preEnvSend = vi.fn(async () => ({ ok: false as const, permanent: false, error: "421 connect failed" }))
    const preEnvRes = await fanOutCampaignEmailAlert({
      campaignId: CAMPAIGN_ID,
      campaignSlug: "xay-truong-ban-may",
      campaignTitle: "Xây trường Bản Mây",
      kind: "campaign_update",
      eventKey: "upd-pre-env",
      db: twoRowDb,
      transport: { send: preEnvSend, reachedEnvelope: () => false },
      retryDelayMs: 0,
      env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT },
    })
    expect(preEnvSend).toHaveBeenCalledTimes(2)
    expect(preEnvRes).toMatchObject({ stoppedReason: "transient_error", nextCursor: null, sent: 0, failed: 1 })
  })

  it("dispatches hop 1 with backoff when a scheduler hits a transient DB lookup error", async () => {
    vi.stubEnv("CRON_SECRET", "cron-secret-1234567890")
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const fetchSpy = undiciFetchMock
    fetchSpy.mockReset().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    try {
      serviceState.handler = () => ({ error: { code: "57014", message: "timeout" } })

      scheduleCampaignUpdateEmailAlert({
        campaignId: CAMPAIGN_ID,
        campaignSlug: "xay-truong-ban-may",
        eventKey: "post-err",
        updateTitle: "Cập nhật",
      })
      scheduleCampaignLaunchedEmailAlert({ campaignId: CAMPAIGN_ID, campaignSlug: "xay-truong-ban-may" })
      scheduleActivatedPrelaunchAlerts([CAMPAIGN_ID, SUBSCRIBER_ID_2])
      scheduleCampaignImpactReportEmailAlert({
        campaignId: CAMPAIGN_ID,
        campaignSlug: "xay-truong-ban-may",
        summary: "Tổng kết",
      })

      expect(afterTasks).toHaveLength(4)
      for (const task of afterTasks) {
        await task()
      }
      expect(fetchSpy).toHaveBeenCalledTimes(4)
      const sweepBody = JSON.parse(String(fetchSpy.mock.calls[2]?.[1]?.body))
      expect(sweepBody).toMatchObject({
        campaignId: CAMPAIGN_ID,
        kind: "campaign_launched",
        startAfterId: null,
        hop: 1,
        remainingCampaignIds: [SUBSCRIBER_ID_2],
        backoffMs: 2_000,
      })
    } finally {
      fetchSpy.mockReset().mockRejectedValue(new Error("unmocked undici.fetch in campaign-alerts.test.ts"))
      vi.unstubAllEnvs()
    }
  })

  it("hands continuation hops a plain-text excerpt, from the lookup failure and from a stopped fan-out (DOS/Give#1474)", async () => {
    vi.stubEnv("CRON_SECRET", "cron-secret-1234567890")
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    vi.stubEnv("GIVE_RATE_LIMIT_SECRET", SECRET_CURRENT)
    const fetchSpy = undiciFetchMock
    fetchSpy.mockReset().mockImplementation(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }))
    const markdown = "## Đợt 1\n\n**- 5.000.000 đ** phí, xem [sao kê](https://sheet.example/s), TK ****1234"
    const plain = "Đợt 1 - 5.000.000 đ phí, xem sao kê, TK ****1234"
    try {
      for (const campaignLookupOk of [false, true]) {
        afterTasks.length = 0
        fetchSpy.mockClear()
        serviceState.handler = (call) =>
          campaignLookupOk && call.target === "campaigns"
            ? { data: { id: CAMPAIGN_ID, slug: "xay-truong-ban-may", title: "Xây trường Bản Mây", status: "live" } }
            : { error: { code: "57014", message: "timeout" } }

        scheduleCampaignUpdateEmailAlert({
          campaignId: CAMPAIGN_ID,
          campaignSlug: "xay-truong-ban-may",
          eventKey: "post-md",
          updateTitle: "Cập nhật",
          updateExcerpt: markdown,
        })
        scheduleCampaignImpactReportEmailAlert({
          campaignId: CAMPAIGN_ID,
          campaignSlug: "xay-truong-ban-may",
          summary: markdown,
        })
        for (const task of afterTasks) await task()

        const payloads = fetchSpy.mock.calls.map((call) => JSON.parse(String(call[1]?.body)))
        expect(payloads.map((p) => [p.kind, p.updateExcerpt])).toEqual([
          ["campaign_update", plain],
          ["campaign_impact_report", plain],
        ])
      }
    } finally {
      fetchSpy.mockReset().mockRejectedValue(new Error("unmocked undici.fetch in campaign-alerts.test.ts"))
      vi.unstubAllEnvs()
    }
  })

  it("skips update alert when campaign is no longer publicly visible and supports asyncDelivery confirmation via after()", async () => {
    // Suspended campaign -> scheduleCampaignUpdateEmailAlert skips fan-out cleanly
    serviceState.handler = (call) => {
      if (call.target === "campaigns") {
        return {
          data: {
            id: CAMPAIGN_ID,
            slug: "xay-truong-ban-may",
            title: "Xây trường Bản Mây",
            status: "suspended",
            prelaunch_public: false,
            starts_at: null,
          },
        }
      }
      return undefined
    }
    scheduleCampaignUpdateEmailAlert({
      campaignId: CAMPAIGN_ID,
      campaignSlug: "xay-truong-ban-may",
      eventKey: "post-suspended",
      updateTitle: "Hidden",
    })
    await afterTasks[0]()
    expect(serviceState.calls.some((c) => c.target === "rpc:list_confirmed_campaign_subscribers")).toBe(false)

    // asyncDelivery=true returns neutral confirmation immediately and sends inside after()
    afterTasks.length = 0
    const asyncSent: OutgoingEmail[] = []
    const asyncRes = await subscribeToCampaignEmailAlerts({
      campaignId: CAMPAIGN_ID,
      email: "async.donor@example.com",
      clientKey: "client-async",
      asyncDelivery: true,
      db: mockDb((call) => {
        if (call.target === "campaigns") {
          return {
            data: {
              id: CAMPAIGN_ID,
              slug: "xay-truong-ban-may",
              title: "Xây trường Bản Mây",
              status: "live",
              prelaunch_public: false,
              starts_at: null,
            },
          }
        }
        return { data: [{ subscriber_id: SUBSCRIBER_ID, status: "pending", needs_confirmation: true }] }
      }),
      transport: makeTransport(asyncSent),
      env: { GIVE_RATE_LIMIT_SECRET: SECRET_CURRENT },
    })
    expect(asyncRes).toEqual({ ok: true, message: NEUTRAL_SUBSCRIBE_MESSAGE, sentConfirmation: true })
    expect(asyncSent).toHaveLength(0)
    expect(afterTasks).toHaveLength(1)
    await afterTasks[0]()
    expect(asyncSent).toHaveLength(1)
  })

  it("schedules update, launch, activated-sweep, and impact-report alerts non-blockingly via after() and fails open outside request scope", async () => {
    serviceState.handler = (call) => {
      if (call.target === "campaigns") {
        if (op(call, "maybeSingle")) {
          return { data: { id: CAMPAIGN_ID, slug: "xay-truong-ban-may", title: "Xây trường Bản Mây", status: "live" } }
        }
        return { data: [{ id: CAMPAIGN_ID, slug: "xay-truong-ban-may", title: "Xây trường Bản Mây" }] }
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
    scheduleCampaignLaunchedEmailAlert({ campaignId: CAMPAIGN_ID, campaignSlug: "xay-truong-ban-may" })
    scheduleActivatedPrelaunchAlerts([CAMPAIGN_ID])
    scheduleCampaignImpactReportEmailAlert({
      campaignId: CAMPAIGN_ID,
      campaignSlug: "xay-truong-ban-may",
      summary: "Tổng kết tác động",
    })
    expect(afterTasks).toHaveLength(4)
    for (const task of afterTasks) {
      await expect(task()).resolves.toBeUndefined()
    }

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

  it("logs structured PII-free handoff diagnostics when scheduler continuation dispatch fails (DOS/Give#1424)", async () => {
    vi.stubEnv("CRON_SECRET", "cron-secret-1234567890")
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.vn")
    const fetchSpy = undiciFetchMock
    fetchSpy.mockReset().mockResolvedValue(new Response("unauthorized", { status: 401 }))
    try {
      serviceState.handler = () => ({ error: { code: "57014", message: "timeout" } })

      scheduleCampaignUpdateEmailAlert({
        campaignId: CAMPAIGN_ID,
        campaignSlug: "xay-truong-ban-may",
        eventKey: "post-handoff-fail",
        updateTitle: "Tiêu đề nhạy cảm 0901234567",
        updateExcerpt: "Nội dung nhạy cảm secret@example.com",
      })

      expect(afterTasks).toHaveLength(1)
      await afterTasks[0]()
      expect(fetchSpy).toHaveBeenCalledTimes(1)
      expect(console.error).toHaveBeenCalledWith(
        "campaign_alerts.continuation_handoff_failed",
        expect.objectContaining({
          source: "schedule_update_campaign_lookup",
          campaignId: CAMPAIGN_ID,
          kind: "campaign_update",
          hop: 1,
          nextCursor: null,
          remainingCount: 0,
        })
      )
      const handoffCall = vi
        .mocked(console.error)
        .mock.calls.find(([event]) => event === "campaign_alerts.continuation_handoff_failed")
      const serialized = JSON.stringify(handoffCall)
      expect(serialized).not.toContain("0901234567")
      expect(serialized).not.toContain("secret@example.com")
    } finally {
      fetchSpy.mockReset().mockRejectedValue(new Error("unmocked undici.fetch in campaign-alerts.test.ts"))
      vi.unstubAllEnvs()
    }
  })
})
