import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { NEW_CODE_EVERY_MONTH } from "@/lib/plans"

import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const TOKEN = "0123456789abcdef".repeat(4)
const TOKEN_SHA256 = "4884fdaafea47c29fea7159d0daddd9c085d6200e1359e85bb81736af6b7c837"

const state = vi.hoisted(() => ({
  session: null as { user: { id: string; email: null; name: string | null }; accessToken: string } | null,
  cookieMap: new Map<string, string>(),
  host: "give.dos.me",
  userHandler: (() => undefined) as Handler,
  serviceHandler: (() => undefined) as Handler,
  userCalls: [] as Call[],
  serviceCalls: [] as Call[],
}))

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND")
  }),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`)
  }),
}))
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: state.host }),
  cookies: async () => ({
    get: (name: string) => {
      const value = state.cookieMap.get(name)
      return value === undefined ? undefined : { value }
    },
  }),
}))
vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn(async () => state.session) }))
vi.mock("@/lib/supabase", () => ({
  dbAs: () => fakeDb((call) => state.userHandler(call), state.userCalls),
  dbService: () => fakeDb((call) => state.serviceHandler(call), state.serviceCalls),
}))

const { default: DonationPage, metadata } = await import("./page")

function guestRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    campaign_id: CAMPAIGN,
    intended_amount: 250000,
    received_amount: 250000,
    reference_code: "GVABCDEFG",
    status: "received",
    created_at: "2026-11-10T00:00:00.000Z",
    status_token_hash: `\\x${TOKEN_SHA256}`,
    status_token_expires_at: "2999-11-17T00:00:00.000Z",
    guest_name: "Secret Donor",
    guest_email: "donor@example.com",
    public_name: "Minh",
    message: "Private donor message",
    ...overrides,
  }
}

function campaignRow() {
  return {
    id: CAMPAIGN,
    slug: "nuoi-em",
    title: "Bữa trưa cho em",
    type: "give",
    status: "live",
    starts_at: null,
    ends_at: null,
    payments_stopped_at: null,
    payments_stopped_note: null,
  }
}

beforeEach(() => {
  state.session = null
  state.cookieMap = new Map()
  state.host = "give.dos.me"
  state.userHandler = () => undefined
  state.serviceHandler = (call) => {
    if (call.target === "contributions") return { data: guestRow() }
    if (call.target === "campaigns") return { data: campaignRow() }
    if (call.target === "rpc:payment_account") {
      return {
        data: { channel: "statement_import", bank_bin: "970436", account_number: "0123456789", account_name: "QUY A" },
      }
    }
    return undefined
  }
  state.userCalls.length = 0
  state.serviceCalls.length = 0
})

describe("DonationPage (/donations/[code], DOS/Give#50)", () => {
  it("forbids search indexing", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false })
  })

  it("shows status and the copyable tracking link to a guest holding the valid cookie, with no personal data", async () => {
    state.cookieMap.set("__Host-give_dn_GVABCDEFG", TOKEN)
    const html = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))

    expect(html).toContain("Bữa trưa cho em")
    expect(html).toContain("GVABCDEFG")
    expect(html).toContain("Đã nhận")
    expect(html).toContain("Tải thẻ “Tôi đã chung tay”")
    expect(html).toContain("Sao chép đường dẫn")
    expect(html).toContain("Lưu đường dẫn theo dõi")
    // Neither the SSR DOM attributes/text nor the DB select list exposes personal data or raw token.
    expect(html).not.toContain(TOKEN)
    for (const pii of ["Secret Donor", "donor@example.com", "Minh", "Private donor message"]) {
      expect(html).not.toContain(pii)
    }
    const contributionCall = state.serviceCalls.find((c) => c.target === "contributions")!
    const selected = String(op(contributionCall, "select")?.[0])
    for (const piiCol of ["guest_name", "guest_email", "public_name", "message", "is_anonymous"]) {
      expect(selected).not.toContain(piiCol)
    }
  })

  it("shows no guest tracking link to a signed-in donor viewing their own donation", async () => {
    state.session = { user: { id: USER, email: null, name: null }, accessToken: "jwt" }
    state.userHandler = (call) => (call.target === "contributions" ? { data: guestRow() } : undefined)
    const html = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))

    expect(html).toContain("Bữa trưa cho em")
    expect(html).not.toContain("Sao chép đường dẫn")
    expect(html).not.toContain("Lưu đường dẫn theo dõi")
  })

  it("returns 404 without rendering or minting a link for an unauthorized visitor, wrong token, or expired token", async () => {
    await expect(DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) })).rejects.toThrow("NEXT_NOT_FOUND")

    state.cookieMap.set("__Host-give_dn_GVABCDEFG", "f".repeat(64))
    await expect(DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) })).rejects.toThrow("NEXT_NOT_FOUND")

    state.cookieMap.set("__Host-give_dn_GVABCDEFG", TOKEN)
    state.serviceHandler = (call) =>
      call.target === "contributions"
        ? { data: guestRow({ status_token_expires_at: "2000-01-01T00:00:00.000Z" }) }
        : undefined
    await expect(DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) })).rejects.toThrow("NEXT_NOT_FOUND")
  })
})

describe("DonationPage for a monthly plan's donation (DOS/Give#276)", () => {
  const PLAN = "44444444-4444-4444-8444-444444444444"
  // 10:00 on 20/11/2026 in Vietnam.
  const NOW = new Date("2026-11-20T03:00:00.000Z")

  function ownRow(overrides: Record<string, unknown> = {}) {
    return {
      id: "33333333-3333-4333-8333-333333333333",
      campaign_id: CAMPAIGN,
      intended_amount: 200000,
      received_amount: 0,
      reference_code: "GVABCDEFG",
      status: "awaiting_transfer",
      // Days ago: a one-off donation's 24 hours would be over.
      created_at: "2026-11-05T01:00:00.000Z",
      plan_id: PLAN,
      plan_period: "2026-11-01",
      ...overrides,
    }
  }

  function setUp(row: Record<string, unknown>, campaign: Record<string, unknown> = {}) {
    state.session = { user: { id: USER, email: null, name: null }, accessToken: "jwt" }
    state.userHandler = (call) => (call.target === "contributions" ? { data: row } : undefined)
    const base = state.serviceHandler
    state.serviceHandler = (call) =>
      call.target === "campaigns"
        ? { data: { ...campaignRow(), ends_at: "2027-06-30T17:00:00.000Z", ...campaign } }
        : base(call)
  }

  async function render() {
    return renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(NOW)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it("shows the QR for the whole month, the plan month and the new-code rule", async () => {
    setUp(ownRow())
    const html = await render()

    expect(html).toContain("Ủng hộ hằng tháng · tháng 11/2026")
    expect(html).toContain(NEW_CODE_EVERY_MONTH)
    expect(html).toContain('href="/quan-ly/dong-gop"')
    expect(html).toContain("0123456789")
    expect(html).toContain("Mã hiển thị tới hết ngày 30/11/2026.")
    const select = String(
      op(
        state.userCalls.find((c) => c.target === "contributions"),
        "select"
      )?.[0]
    )
    expect(select).toContain("plan_period")
  })

  it("stops the QR at the campaign's end when it comes before the month's end", async () => {
    setUp(ownRow(), { ends_at: "2026-11-25T10:00:00.000Z" })
    const html = await render()

    expect(html).toContain("0123456789")
    expect(html).toMatch(/Mã hiển thị tới 17:00,? 25\/11\/2026\./)
  })

  it("shows no payment details for a past month and points to the plan overview", async () => {
    setUp(ownRow({ plan_period: "2026-10-01", created_at: "2026-10-05T01:00:00.000Z" }))
    const html = await render()

    expect(html).toContain("Ủng hộ hằng tháng · tháng 10/2026")
    expect(html).toContain("Tháng 10/2026 đã qua nên Give không còn hiển thị mã QR của khoản này")
    // The plan may have stopped since: the next code is promised only while it is active.
    expect(html).toContain("Nếu kế hoạch ủng hộ hằng tháng của bạn còn hoạt động, mã của tháng mới")
    expect(html).toMatch(
      /<a class="inline-flex min-h-11 items-center link" href="\/quan-ly\/dong-gop">\s*Xem ủng hộ hằng tháng/
    )
    expect(html).not.toContain("0123456789")
    for (const word of ["quá hạn", "nợ", "còn thiếu"]) expect(html).not.toContain(word)
  })

  it("keeps the 24-hour rule for a one-off donation", async () => {
    setUp(ownRow({ plan_id: null, plan_period: null }))
    const html = await render()

    expect(html).toContain("Ủng hộ chiến dịch")
    expect(html).not.toContain("Ủng hộ hằng tháng")
    expect(html).not.toContain(NEW_CODE_EVERY_MONTH)
    expect(html).toContain("Mã QR của khoản này đã hết hạn hiển thị")
    // 44px touch targets for the recovery link and the header campaign link (DOS/Give#840).
    expect(html).toMatch(
      /<a class="inline-flex min-h-11 items-center link" href="\/chien-dich\/nuoi-em">\s*Ủng hộ khoản mới/
    )
    expect(html).toMatch(/<h1[^>]*><a class="inline-flex [^"]*max-sm:min-h-11" href="\/chien-dich\/nuoi-em">/)
    expect(html).not.toContain("0123456789")
  })

  it("shows the closed-campaign note instead of the QR when the campaign stopped taking donations", async () => {
    setUp(ownRow(), { status: "suspended" })
    const html = await render()

    expect(html).toContain("Chiến dịch hiện không nhận chuyển khoản")
    expect(html).not.toContain("0123456789")
    expect(html).not.toContain("Tải thẻ “Tôi đã chung tay”")
  })

  it("hides the thank-you card button while awaiting transfer and shows it once received (DOS/Give#313)", async () => {
    setUp(ownRow({ status: "awaiting_transfer", received_amount: 0 }))
    const awaitingHtml = await render()
    expect(awaitingHtml).not.toContain("Tải thẻ “Tôi đã chung tay”")

    setUp(ownRow({ status: "received", received_amount: 200000, public_name: "Nguyễn Minh", is_anonymous: false }))
    const receivedHtml = await render()
    expect(receivedHtml).toContain("Tải thẻ “Tôi đã chung tay”")
  })
})

describe("DonationPage printable verified reconciliation receipt (DOS/Give#395)", () => {
  it("unlocks the verified receipt for a guest with valid cookie, using anon public_organizer and leaking zero PII or bank secrets", async () => {
    state.cookieMap.set("__Host-give_dn_GVABCDEFG", TOKEN)
    state.userHandler = (call) =>
      call.target === "rpc:public_organizer"
        ? { data: [{ display_name: "Quỹ Bữa Trưa", kind: "organization", verification_status: "verified" }] }
        : undefined

    const html = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))

    expect(html).toContain("Biên nhận đối soát minh bạch")
    expect(html).toContain("In / Lưu biên nhận PDF")
    expect(html).toContain("Quỹ Bữa Trưa")
    expect(html).toContain("Đã xác minh")
    expect(html).toContain("/chien-dich/nuoi-em/sao-ke")
    expect(html).toContain("không phải hóa đơn tài chính")
    expect(html).toContain("khấu trừ thuế")
    expect(html).toContain("data-verified-receipt")
    // Strict guest privacy & zero bank secrets boundary.
    expect(html).not.toContain("Người ủng hộ")
    expect(html).not.toContain("0123456789")
    expect(html).not.toContain(TOKEN)
    for (const pii of ["Secret Donor", "donor@example.com", "Minh", "Private donor message"]) {
      expect(html).not.toContain(pii)
    }
    // Public organizer lookup runs via dbAs() (anon), never dbService().
    expect(state.userCalls.some((c) => c.target === "rpc:public_organizer")).toBe(true)
    expect(state.serviceCalls.some((c) => c.target === "rpc:public_organizer" || c.target === "organizers")).toBe(false)
    expect(state.serviceCalls.some((c) => c.target === "rpc:payment_account")).toBe(false)
  })

  it("shows donor display name for signed-in non-anonymous donations and hides name when anonymous", async () => {
    state.session = { user: { id: USER, email: null, name: "Tài khoản Minh" }, accessToken: "jwt" }
    state.userHandler = (call) => {
      if (call.target === "contributions") {
        return { data: guestRow({ public_name: "Nguyễn Minh", is_anonymous: false }) }
      }
      if (call.target === "rpc:public_organizer") {
        return { data: [{ display_name: "Quỹ Bữa Trưa", kind: "organization", verification_status: "verified" }] }
      }
      return undefined
    }

    const publicDonorHtml = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
    expect(publicDonorHtml).toContain("Biên nhận đối soát minh bạch")
    expect(publicDonorHtml).toContain("Người ủng hộ")
    expect(publicDonorHtml).toContain("Nguyễn Minh")
    expect(publicDonorHtml).not.toContain("0123456789")

    state.userHandler = (call) => {
      if (call.target === "contributions") {
        return { data: guestRow({ public_name: "Secret Public Name", is_anonymous: true }) }
      }
      if (call.target === "rpc:public_organizer") {
        return { data: [{ display_name: "Quỹ Bữa Trưa", kind: "organization", verification_status: "verified" }] }
      }
      return undefined
    }

    const anonHtml = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
    expect(anonHtml).toContain("Biên nhận đối soát minh bạch")
    expect(anonHtml).toContain("Ẩn danh")
    expect(anonHtml).not.toContain("Secret Public Name")
    expect(anonHtml).not.toContain("Tài khoản Minh")
    expect(anonHtml).not.toContain("donor@example.com")

    // Fail-closed privacy boundary: omitted is_anonymous must never expose donor name.
    state.userHandler = (call) => {
      if (call.target === "contributions") {
        return { data: guestRow({ public_name: "Omitted Flag Name" }) }
      }
      return undefined
    }
    const omittedFlagHtml = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
    expect(omittedFlagHtml).toContain("Ẩn danh")
    expect(omittedFlagHtml).not.toContain("Omitted Flag Name")
    expect(omittedFlagHtml).not.toContain("Tài khoản Minh")
  })

  it("never unlocks the verified receipt for awaiting, expired, or zero-amount received donations", async () => {
    state.cookieMap.set("__Host-give_dn_GVABCDEFG", TOKEN)

    for (const overrides of [
      { status: "awaiting_transfer", received_amount: 0 },
      { status: "expired", received_amount: 0 },
      { status: "received", received_amount: 0 },
    ]) {
      const base = state.serviceHandler
      state.serviceHandler = (call) => (call.target === "contributions" ? { data: guestRow(overrides) } : base(call))

      const html = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
      expect(html).not.toContain("Biên nhận đối soát minh bạch")
      expect(html).not.toContain("In / Lưu biên nhận PDF")
      expect(html).not.toContain('data-verified-receipt=""')
    }
  })

  it("omits public statement links and skips public organizer lookup for non-public campaigns", async () => {
    state.cookieMap.set("__Host-give_dn_GVABCDEFG", TOKEN)
    state.serviceHandler = (call) => {
      if (call.target === "contributions") return { data: guestRow() }
      if (call.target === "campaigns") return { data: { ...campaignRow(), status: "suspended" } }
      return undefined
    }

    const html = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
    expect(html).toContain("Biên nhận đối soát minh bạch")
    expect(html).toContain("In / Lưu biên nhận PDF")
    expect(html).not.toContain("/chien-dich/nuoi-em/sao-ke")
    expect(html).not.toContain('href="/chien-dich/nuoi-em"')
    expect(html).toContain("Sao kê công khai hiện không khả dụng")
    expect(state.userCalls.some((c) => c.target === "rpc:public_organizer")).toBe(false)
  })

  it("hides web chrome on print when received and keeps awaiting-transfer print chrome conditional", async () => {
    state.cookieMap.set("__Host-give_dn_GVABCDEFG", TOKEN)
    const receivedHtml = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
    expect(receivedHtml).toContain('<header class="min-w-0 print:hidden">')
    expect(receivedHtml).toContain("print:static print:hidden")

    const base = state.serviceHandler
    state.serviceHandler = (call) =>
      call.target === "contributions"
        ? { data: guestRow({ status: "awaiting_transfer", received_amount: 0 }) }
        : base(call)
    const awaitingHtml = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
    expect(awaitingHtml).toContain('<header class="min-w-0 group-has-[[data-verified-receipt]]/donation:print:hidden">')
    expect(awaitingHtml).toContain("print:static group-has-[[data-verified-receipt]]/donation:print:hidden")
  })

  it("routes donor VietQR and transfer instructions to the active Tingee VA receiving number with plain-Vietnamese InfoTip (DOS/Give#863)", async () => {
    state.session = { user: { id: USER, email: null, name: null }, accessToken: "jwt" }
    const freshRow = guestRow({
      status: "awaiting_transfer",
      received_amount: 0,
      created_at: new Date().toISOString(),
      plan_id: null,
      plan_period: null,
    })
    state.userHandler = (call) => (call.target === "contributions" ? { data: freshRow } : undefined)
    state.serviceHandler = (call) => {
      if (call.target === "campaigns") return { data: campaignRow() }
      if (call.target === "rpc:payment_account") {
        return {
          data: {
            channel: "statement_import",
            bank_bin: "970422",
            account_number: "0123456789",
            account_name: "QUY A",
            tingee_va_account_number: "VQR963388001",
            tingee_link_mode: "va",
          },
        }
      }
      return undefined
    }

    const html = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
    expect(html).toContain("VQR963388001")
    expect(html).not.toContain("0123456789")
    expect(html).toContain("Giải thích số tài khoản nhận xác nhận tự động")
    expect(html).toContain("QUY A")
    expect(html).toContain("Give không giữ tiền")
    expect(html).not.toMatch(/\bVA\b/)
  })
})

describe("DonationPage Safe-Mode <60s auto-reconcile & public ledger verify link (DOS/Give#924)", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it("stays in Safe Mode with zero Tingee DB queries, honest statement copy while awaiting, and public verify link once received", async () => {
    state.cookieMap.set("__Host-give_dn_GVABCDEFG", TOKEN)
    const freshRow = guestRow({
      status: "awaiting_transfer",
      received_amount: 0,
      created_at: new Date().toISOString(),
    })
    const base = state.serviceHandler
    state.serviceHandler = (call) => (call.target === "contributions" ? { data: freshRow } : base(call))

    const awaitingHtml = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
    expect(awaitingHtml).not.toContain("data-realtime-reconcile-badge")
    expect(awaitingHtml).not.toContain("Đối soát tự động &lt;60 giây")
    expect(awaitingHtml).toContain("nhập sao kê ngân hàng")
    expect(awaitingHtml).not.toContain("Xem trên sao kê công khai →")
    expect(state.serviceCalls.some((c) => c.target === "account_bindings" || c.target === "tingee_links")).toBe(false)

    state.serviceCalls.length = 0
    state.serviceHandler = base
    const receivedHtml = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
    expect(receivedHtml).not.toContain("data-realtime-reconcile-badge")
    expect(receivedHtml).toContain('href="/chien-dich/nuoi-em/sao-ke?q=GVABCDEFG"')
    expect(receivedHtml).toContain("Xem trên sao kê công khai →")
    expect(receivedHtml).toMatch(
      /<a[^>]*min-h-11[^>]*print:hidden[^>]*href="\/chien-dich\/nuoi-em\/sao-ke\?q=GVABCDEFG"/
    )
    expect(state.serviceCalls.some((c) => c.target === "account_bindings" || c.target === "tingee_links")).toBe(false)
  })

  it("renders print:hidden RealtimeReconcileBadge with InfoTip and <60s guidance when Tingee realtime is active, leaking zero IDs or PII", async () => {
    const ACC_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    const MERCHANT_ID = "987654321"
    vi.stubEnv("TINGEE_CLIENT_ID", "client-test")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-test")
    vi.stubEnv("TINGEE_MERCHANT_ID", MERCHANT_ID)
    state.cookieMap.set("__Host-give_dn_GVABCDEFG", TOKEN)

    const freshRow = guestRow({
      status: "awaiting_transfer",
      received_amount: 0,
      created_at: new Date().toISOString(),
    })
    const base = state.serviceHandler
    state.serviceHandler = (call) => {
      if (call.target === "contributions") return { data: freshRow }
      if (call.target === "account_bindings") {
        return { data: [{ campaign_id: CAMPAIGN, receiving_account_id: ACC_ID }] }
      }
      if (call.target === "tingee_links") {
        return { data: [{ receiving_account_id: ACC_ID, bank_bin: "970416", status: "active" }] }
      }
      return base(call)
    }

    const awaitingHtml = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
    expect(awaitingHtml).toContain('<div class="mb-3 print:hidden">')
    expect(awaitingHtml).toContain("data-realtime-reconcile-badge")
    expect(awaitingHtml).toContain("Đối soát tự động &lt;60 giây")
    expect(awaitingHtml).toContain('aria-label="Giải thích về đối soát tự động dưới 60 giây"')
    expect(awaitingHtml).toContain("xác nhận tự động trong &lt;60 giây")
    expect(awaitingHtml).not.toContain("nhập sao kê ngân hàng")
    expect(awaitingHtml).not.toContain("Xem trên sao kê công khai →")
    // Zero internal IDs, merchant IDs, raw token, or guest PII exposed.
    for (const secret of [
      ACC_ID,
      MERCHANT_ID,
      TOKEN,
      "Secret Donor",
      "donor@example.com",
      "Minh",
      "Private donor message",
    ]) {
      expect(awaitingHtml).not.toContain(secret)
    }

    // Confirmed public donation keeps badge inside print:hidden wrapper and exposes the public ledger link.
    state.serviceHandler = (call) => {
      if (call.target === "account_bindings") {
        return { data: [{ campaign_id: CAMPAIGN, receiving_account_id: ACC_ID }] }
      }
      if (call.target === "tingee_links") {
        return { data: [{ receiving_account_id: ACC_ID, bank_bin: "970416", status: "active" }] }
      }
      return base(call)
    }
    const receivedHtml = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
    expect(receivedHtml).toContain('<div class="mb-3 print:hidden">')
    expect(receivedHtml).toContain("data-realtime-reconcile-badge")
    expect(receivedHtml).toContain('href="/chien-dich/nuoi-em/sao-ke?q=GVABCDEFG"')
    expect(receivedHtml).toContain("Xem trên sao kê công khai →")
    expect(receivedHtml).toContain("data-verified-receipt")
    expect(receivedHtml).not.toContain(ACC_ID)
    expect(receivedHtml).not.toContain(MERCHANT_ID)
  })

  it("fails closed to statement-import wording when Tingee lookup errors or has no active link", async () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "client-test")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-test")
    vi.spyOn(console, "warn").mockImplementation(() => {})
    state.cookieMap.set("__Host-give_dn_GVABCDEFG", TOKEN)

    const freshRow = guestRow({
      status: "awaiting_transfer",
      received_amount: 0,
      created_at: new Date().toISOString(),
    })
    const base = state.serviceHandler
    state.serviceHandler = (call) => {
      if (call.target === "contributions") return { data: freshRow }
      if (call.target === "account_bindings") {
        return { data: [{ campaign_id: CAMPAIGN, receiving_account_id: "acc-1" }] }
      }
      if (call.target === "tingee_links") {
        return { error: { code: "42P01", message: "missing table" } }
      }
      return base(call)
    }

    const html = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
    expect(html).not.toContain("data-realtime-reconcile-badge")
    expect(html).toContain("nhập sao kê ngân hàng")
    expect(html).not.toContain("&lt;60 giây")
  })

  it("omits the public ledger verify link and skips realtime lookup for non-public or closed awaiting donations (DOS/Give#934)", async () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "client-test")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-test")
    state.cookieMap.set("__Host-give_dn_GVABCDEFG", TOKEN)

    // 1. Non-public (suspended) campaign even when received -> skips account_bindings / tingee_links completely
    state.serviceCalls.length = 0
    state.serviceHandler = (call) => {
      if (call.target === "contributions") return { data: guestRow() }
      if (call.target === "campaigns") return { data: { ...campaignRow(), status: "suspended" } }
      return undefined
    }

    const suspendedHtml = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
    expect(suspendedHtml).not.toContain("Xem trên sao kê công khai →")
    expect(suspendedHtml).not.toContain("/chien-dich/nuoi-em/sao-ke")
    expect(suspendedHtml).not.toContain("data-realtime-reconcile-badge")
    expect(state.serviceCalls.some((c) => c.target === "account_bindings" || c.target === "tingee_links")).toBe(false)

    // 2. Public closed campaign with awaiting_transfer donation (neither open nor received) -> skips realtime lookup
    state.serviceCalls.length = 0
    const awaitingRow = guestRow({
      status: "awaiting_transfer",
      received_amount: 0,
      created_at: new Date().toISOString(),
    })
    state.serviceHandler = (call) => {
      if (call.target === "contributions") return { data: awaitingRow }
      if (call.target === "campaigns") return { data: { ...campaignRow(), status: "closed" } }
      return undefined
    }

    const closedHtml = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
    expect(closedHtml).not.toContain("data-realtime-reconcile-badge")
    expect(state.serviceCalls.some((c) => c.target === "account_bindings" || c.target === "tingee_links")).toBe(false)

    // 3. Public live campaign with active Tingee link whose bank_bin is excluded from TINGEE_ENABLED_BANKS -> fails closed
    vi.stubEnv("TINGEE_ENABLED_BANKS", "970416")
    state.serviceCalls.length = 0
    state.serviceHandler = (call) => {
      if (call.target === "contributions") return { data: awaitingRow }
      if (call.target === "campaigns") return { data: campaignRow() }
      if (call.target === "rpc:payment_account") {
        return {
          data: {
            channel: "statement_import",
            bank_bin: "970422",
            account_number: "0123456789",
            account_name: "QUY A",
          },
        }
      }
      if (call.target === "account_bindings") {
        return { data: [{ campaign_id: CAMPAIGN, receiving_account_id: "acc-excluded" }] }
      }
      if (call.target === "tingee_links") {
        return { data: [{ receiving_account_id: "acc-excluded", bank_bin: "970422", status: "active" }] }
      }
      return undefined
    }

    const excludedHtml = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
    expect(excludedHtml).not.toContain("data-realtime-reconcile-badge")
    expect(excludedHtml).toContain("nhập sao kê ngân hàng")
  })
})

describe("DonationPage UX Wave 3A mobile-first layout & friendly bank copy (DOS/Give#1049)", () => {
  it("renders the VietQR + DonationStatus column first (order-1) before the summary aside (order-2) while keeping desktop 8/4 grid", async () => {
    state.cookieMap.set("__Host-give_dn_GVABCDEFG", TOKEN)
    const freshRow = guestRow({
      status: "awaiting_transfer",
      received_amount: 0,
      created_at: new Date().toISOString(),
    })
    const base = state.serviceHandler
    state.serviceHandler = (call) => (call.target === "contributions" ? { data: freshRow } : base(call))

    const html = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))

    // Primary column comes first (order-1, lg:col-span-8) and <aside> second (order-2, lg:col-span-4 lg:col-start-9).
    const primaryIdx = html.indexOf("order-1 min-w-0 lg:col-span-8")
    const asideIdx = html.indexOf('<aside aria-label="Khoản ủng hộ" class="order-2 min-w-0 lg:sticky')
    expect(primaryIdx).toBeGreaterThan(-1)
    expect(asideIdx).toBeGreaterThan(primaryIdx)
    expect(html).toContain("lg:col-span-4 lg:col-start-9 lg:row-start-1")

    // Friendly Vietnamese bank name only, zero technical BIN suffix, 3-step QR guide + 3-step tracker + instant check CTA.
    expect(html).toContain(">Vietcombank</span>")
    expect(html).not.toMatch(/\bBIN\b/)
    expect(html).toContain("data-mobile-qr-guide")
    expect(html).toContain("data-donation-progress-steps")
    expect(html).toContain("Chờ chuyển khoản")
    expect(html).toContain("Đang đối chiếu sao kê")
    expect(html).toContain("Đã ghi nhận công khai")
    expect(html).toContain("Tôi đã chuyển khoản — kiểm tra ngay")
  })
})

describe("DonationPage Give v92C — A4 @page print CSS & sidebar 1-tap GV CopyButton (DOS/Give#1273)", () => {
  function extractAsideHtml(html: string): string {
    const match = /<aside aria-label="Khoản ủng hộ"[^>]*>[\s\S]*?<\/aside>/.exec(html)
    return match ? match[0] : ""
  }

  function extractPrintStyleCss(html: string): string {
    const match = /<style data-donation-print-style(?:="[^"]*")?>([\s\S]*?)<\/style>/.exec(html)
    return match ? match[1] : ""
  }

  it("emits route-scoped A4 @page portrait CSS and print break protection in received and awaiting states without leaking guest PII", async () => {
    const prevSiteUrl = process.env.NEXT_PUBLIC_SITE_URL
    process.env.NEXT_PUBLIC_SITE_URL = "https://give.vn"
    try {
      state.cookieMap.set("__Host-give_dn_GVABCDEFG", TOKEN)
      const receivedHtml = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))

      expect(receivedHtml).toContain('data-donation-page-root="true"')
      const receivedCss = extractPrintStyleCss(receivedHtml)
      expect(receivedCss).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
      expect(receivedCss).toContain("@media print {")
      expect(receivedCss).toContain("[data-donation-page-root]")
      expect(receivedCss).toContain("-webkit-print-color-adjust: exact;")
      expect(receivedCss).toContain("print-color-adjust: exact;")
      expect(receivedCss).toContain("break-after: avoid;")
      expect(receivedCss).toContain("break-inside: avoid;")
      expect(receivedCss).toContain("[data-verified-receipt]")
      expect(receivedCss).toContain("[data-receipt-verification-qr]")
      // Preserves guest zero-PII & QR verification card invariants.
      expect(receivedHtml).toContain('data-verified-receipt=""')
      expect(receivedHtml).toContain('data-receipt-verification-qr=""')
      for (const pii of [TOKEN, "Secret Donor", "donor@example.com", "Minh", "Private donor message"]) {
        expect(receivedHtml).not.toContain(pii)
      }

      // Awaiting-transfer state also emits the route-scoped A4 print stylesheet cleanly.
      const base = state.serviceHandler
      state.serviceHandler = (call) =>
        call.target === "contributions"
          ? {
              data: guestRow({
                status: "awaiting_transfer",
                received_amount: 0,
                created_at: new Date().toISOString(),
              }),
            }
          : base(call)
      const awaitingHtml = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
      expect(extractPrintStyleCss(awaitingHtml)).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    } finally {
      if (prevSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL
      else process.env.NEXT_PUBLIC_SITE_URL = prevSiteUrl
    }
  })

  it("renders a screen-only min-h-11 1-tap CopyButton next to the GV RefCode in the summary <aside> with disambiguated Vietnamese accessible name", async () => {
    state.cookieMap.set("__Host-give_dn_GVABCDEFG", TOKEN)
    const html = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
    const asideHtml = extractAsideHtml(html)

    expect(asideHtml).not.toBe("")
    expect(asideHtml).toContain("GVABCDEFG")
    expect(asideHtml).toMatch(
      /<button[^>]*type="button"[^>]*min-h-11[^>]*print:hidden[^>]*>[\s\S]*?Sao chép<span class="sr-only"> mã ủng hộ GVABCDEFG<\/span>/
    )
    // Distinct from VerifiedReceiptCard's "mã đối chiếu" CopyButton.
    expect(asideHtml).not.toContain("mã đối chiếu")
  })

  it("trims surrounding whitespace on both visible RefCode and sidebar CopyButton, and omits CopyButton when reference_code is blank (Give v93E, DOS/Give#1286)", async () => {
    state.cookieMap.set("__Host-give_dn_GVABCDEFG", TOKEN)
    const base = state.serviceHandler

    state.serviceHandler = (call) =>
      call.target === "contributions" ? { data: guestRow({ reference_code: "  GVABCDEFG  " }) } : base(call)
    const paddedHtml = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
    const paddedAside = extractAsideHtml(paddedHtml)
    expect(paddedAside).toContain(">GVABCDEFG</span>")
    expect(paddedAside).not.toContain(">  GVABCDEFG  </span>")
    expect(paddedAside).toContain('<span class="sr-only"> mã ủng hộ GVABCDEFG</span>')
    // Preserves guest zero-PII & A4 print invariants.
    expect(paddedHtml).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    for (const pii of [TOKEN, "Secret Donor", "donor@example.com", "Minh", "Private donor message"]) {
      expect(paddedHtml).not.toContain(pii)
    }

    state.serviceHandler = (call) =>
      call.target === "contributions" ? { data: guestRow({ reference_code: "   " }) } : base(call)
    const blankHtml = renderToStaticMarkup(await DonationPage({ params: Promise.resolve({ code: "GVABCDEFG" }) }))
    const blankAside = extractAsideHtml(blankHtml)
    expect(blankAside).not.toBe("")
    expect(blankAside).toContain(">   </span>")
    expect(blankAside).not.toContain("mã ủng hộ")
    expect(blankAside).not.toMatch(/<button[^>]*min-h-11[^>]*print:hidden/)
  })
})
