import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { selectDisplayTingeeLinks, type OrganizerTingeeLink } from "@/lib/tingee-links"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const OTHER = "99999999-9999-4999-8999-999999999999"
const ACCOUNT = "44444444-4444-4444-8444-444444444444"
const OTHER_ACCOUNT = "55555555-5555-4555-8555-555555555555"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"

const afterTasks = vi.hoisted(() => [] as Array<() => Promise<unknown> | unknown>)
const state = vi.hoisted(() => ({
  userHandler: (() => undefined) as Handler,
  serviceHandler: (() => undefined) as Handler,
  userCalls: [] as Call[],
  serviceCalls: [] as Call[],
}))

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>()
  return {
    ...actual,
    after: vi.fn((task: () => Promise<unknown> | unknown) => {
      afterTasks.push(task)
    }),
  }
})
vi.mock("@/lib/auth/session", () => ({
  getSession: vi.fn(async () => ({ user: { id: USER, email: null, name: null }, accessToken: "token" })),
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: () => fakeDb((call) => state.userHandler(call), state.userCalls),
  dbService: () => fakeDb((call) => state.serviceHandler(call), state.serviceCalls),
}))

const { bindAccount, registerAccount, releaseAccount, startTingeeBankLink, unlinkTingeeBankLink } =
  await import("./actions")

function registerForm(overrides: Record<string, string> = {}) {
  const form = new FormData()
  const values: Record<string, string> = {
    bank_bin: "970436",
    account_number: "0011 0123 45678",
    account_name: "nguyen thi dao",
    account_kind: "standard",
    public_statement_url: "",
    ...overrides,
  }
  for (const [key, value] of Object.entries(values)) form.set(key, value)
  return form
}

function bindForm(campaignId = CAMPAIGN) {
  const form = new FormData()
  form.set("campaign_id", campaignId)
  return form
}

const organizer = { user_id: USER, legal_name: "Nguyễn Thị Đào", verification_status: "verified" }

function account(overrides: Record<string, unknown> = {}) {
  return {
    id: ACCOUNT,
    owner_user_id: USER,
    verification_status: "verified",
    account_name: "NGUYEN THI DAO",
    bindings: [],
    ...overrides,
  }
}

function campaign(overrides: Record<string, unknown> = {}) {
  return { id: CAMPAIGN, organizer_id: USER, status: "in_review", title: "Quỹ học bổng", ...overrides }
}

/** User-token reads for registerAccount: the organizer and the pending accounts. */
function registerReads(org: unknown = organizer, pending: unknown[] = []): Handler {
  return (call) => {
    if (call.target === "organizers") return { data: org }
    if (call.target === "receiving_accounts") return { data: pending }
    return undefined
  }
}

/** User-token reads for bindAccount: the account, the campaign and its active bindings. */
function bindReads({
  acc = account(),
  camp = campaign(),
  bindings = [] as unknown[],
  org = { ...organizer, legal_name: "Nguyễn Thị Đào", verification_status: "verified" } as unknown,
}: { acc?: unknown; camp?: unknown; bindings?: unknown[]; org?: unknown } = {}): Handler {
  return (call) => {
    if (call.target === "receiving_accounts") return { data: acc }
    if (call.target === "rpc:managed_campaigns") return { data: camp }
    if (call.target === "account_bindings") return { data: bindings }
    if (call.target === "organizers") return { data: org }
    return undefined
  }
}

beforeEach(() => {
  afterTasks.length = 0
  state.userCalls.length = 0
  state.serviceCalls.length = 0
  state.userHandler = () => undefined
  state.serviceHandler = () => undefined
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("registerAccount", () => {
  it("registers through the service-role RPC with the verified user's id and normalised fields", async () => {
    state.userHandler = registerReads()
    state.serviceHandler = () => ({ data: [{ receiving_account_id: ACCOUNT, verification_code: "XM2345678" }] })

    const result = await registerAccount(null, registerForm())

    expect(result?.ok).toBe(true)
    const rpc = state.serviceCalls.find((c) => c.target === "rpc:register_receiving_account")
    expect(op(rpc, "args")).toEqual([
      {
        p_owner_user_id: USER,
        p_channel: "statement_import",
        p_bank_bin: "970436",
        p_account_number: "0011012345678",
        p_account_name: "NGUYEN THI DAO",
        p_account_kind: "standard",
        p_public_statement_url: null,
      },
    ])
  })

  it("maps unchecked optional account_kind checkbox to standard without inferring from public_statement_url, and accepts checked transparent_charity (DOS/Give#1028)", async () => {
    state.userHandler = registerReads()
    state.serviceHandler = () => ({ data: [{ receiving_account_id: ACCOUNT, verification_code: "XM2345678" }] })

    // 1. Unchecked checkbox (account_kind omitted) + pasted Google Sheet URL -> MUST stay "standard" (never infer transparent_charity)
    const uncheckedWithUrl = registerForm({
      public_statement_url: "https://docs.google.com/spreadsheets/d/123456",
    })
    uncheckedWithUrl.delete("account_kind")
    const uncheckedResult = await registerAccount(null, uncheckedWithUrl)
    expect(uncheckedResult?.ok).toBe(true)
    expect(op(state.serviceCalls.at(-1), "args")).toEqual([
      {
        p_owner_user_id: USER,
        p_channel: "statement_import",
        p_bank_bin: "970436",
        p_account_number: "0011012345678",
        p_account_name: "NGUYEN THI DAO",
        p_account_kind: "standard",
        p_public_statement_url: "https://docs.google.com/spreadsheets/d/123456",
      },
    ])

    // 2. Checked checkbox (account_kind = "transparent_charity") -> submits "transparent_charity"
    const checkedResult = await registerAccount(null, registerForm({ account_kind: "transparent_charity" }))
    expect(checkedResult?.ok).toBe(true)
    expect(op(state.serviceCalls.at(-1), "args")).toEqual([
      {
        p_owner_user_id: USER,
        p_channel: "statement_import",
        p_bank_bin: "970436",
        p_account_number: "0011012345678",
        p_account_name: "NGUYEN THI DAO",
        p_account_kind: "transparent_charity",
        p_public_statement_url: null,
      },
    ])

    // 3. Invalid non-empty account_kind values still fail closed before touching DB/service role
    const callsBeforeInvalid = state.serviceCalls.length
    const invalidResult = await registerAccount(null, registerForm({ account_kind: "crypto" }))
    expect(invalidResult).toEqual({ ok: false, message: "Chọn loại tài khoản" })
    expect(state.serviceCalls).toHaveLength(callsBeforeInvalid)
  })

  it("stops before the service role when the user's token is rejected", async () => {
    state.userHandler = () => ({ error: { code: "PGRST301", message: "JWT invalid" } })

    const result = await registerAccount(null, registerForm())

    expect(result).toEqual({ ok: false, message: "Phiên đăng nhập đã hết. Hãy đăng nhập lại." })
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("asks for an organizer profile first", async () => {
    state.userHandler = registerReads(null)
    const result = await registerAccount(null, registerForm())
    expect(result?.ok).toBe(false)
    expect(result?.message).toContain("hồ sơ người tổ chức")
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("explains a holder name that does not match the legal name", async () => {
    state.userHandler = registerReads()
    const result = await registerAccount(null, registerForm({ account_name: "TRAN VAN B" }))
    expect(result?.ok).toBe(false)
    expect(result?.message).toContain("Nguyễn Thị Đào")
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("caps the accounts waiting for verification", async () => {
    state.userHandler = registerReads(organizer, [{ id: "a" }, { id: "b" }, { id: "c" }])
    const result = await registerAccount(null, registerForm())
    expect(result?.ok).toBe(false)
    expect(result?.message).toContain("3 tài khoản chờ xác minh")
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("rejects a bank that is not in the list", async () => {
    const result = await registerAccount(null, registerForm({ bank_bin: "123456" }))
    expect(result).toEqual({ ok: false, message: "Chọn ngân hàng" })
    expect(state.userCalls).toHaveLength(0)
  })

  it("maps database errors to Vietnamese messages", async () => {
    state.userHandler = registerReads()
    state.serviceHandler = () => ({ error: { code: "23505", message: "GIVE_ACCOUNT_ALREADY_REGISTERED" } })
    const result = await registerAccount(null, registerForm())
    expect(result).toEqual({ ok: false, message: "Tài khoản ngân hàng này đã được khai báo trên Give." })
  })

  it("explains the database's pending cap when a registration raced past the app check", async () => {
    state.userHandler = registerReads()
    state.serviceHandler = () => ({ error: { code: "23514", message: "GIVE_TOO_MANY_PENDING_ACCOUNTS: at most 3" } })
    const result = await registerAccount(null, registerForm())
    expect(result?.ok).toBe(false)
    expect(result?.message).toContain("3 tài khoản chờ xác minh")
  })

  it("schedules non-blocking organizer_welcome via after() and dbAs() on registerAccount success without touching dbService (DOS/Give#962)", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    try {
      state.userHandler = (call) => {
        if (call.target === "rpc:enqueue_organizer_welcome_email") {
          return { error: { code: "PGRST202", message: "not yet migrated" } }
        }
        return registerReads()(call)
      }
      state.serviceHandler = () => ({ data: [{ receiving_account_id: ACCOUNT, verification_code: "XM2345678" }] })

      const result = await registerAccount(null, registerForm())
      expect(result?.ok).toBe(true)
      expect(afterTasks).toHaveLength(1)
      expect(state.userCalls.some((c) => c.target === "rpc:enqueue_organizer_welcome_email")).toBe(false)

      const serviceCountBefore = state.serviceCalls.length
      await afterTasks[0]()
      expect(state.serviceCalls).toHaveLength(serviceCountBefore)
      const welcomeCall = state.userCalls.find((c) => c.target === "rpc:enqueue_organizer_welcome_email")
      expect(welcomeCall).toBeDefined()
      expect(op(welcomeCall, "abortSignal")?.[0]).toBeInstanceOf(AbortSignal)
      expect(warnSpy).not.toHaveBeenCalled()

      // Failed registration never schedules organizer_welcome.
      afterTasks.length = 0
      state.serviceHandler = () => ({ error: { code: "23505", message: "GIVE_ACCOUNT_ALREADY_REGISTERED" } })
      const failed = await registerAccount(null, registerForm())
      expect(failed?.ok).toBe(false)
      expect(afterTasks).toHaveLength(0)
    } finally {
      warnSpy.mockRestore()
    }
  })
})

describe("bindAccount", () => {
  it("binds a verified account to the organizer's submitted campaign", async () => {
    state.userHandler = bindReads()
    state.serviceHandler = () => ({ data: "binding-id" })

    const result = await bindAccount(ACCOUNT, null, bindForm())

    expect(result).toEqual({ ok: true, message: 'Đã gắn tài khoản với chiến dịch "Quỹ học bổng".' })
    const rpc = state.serviceCalls.find((c) => c.target === "rpc:bind_receiving_account")
    expect(op(rpc, "args")).toEqual([{ p_receiving_account_id: ACCOUNT, p_campaign_id: CAMPAIGN, p_actor_id: USER }])
  })

  it("binds an account to the organizer's draft", async () => {
    state.userHandler = bindReads({ camp: campaign({ status: "draft" }) })
    state.serviceHandler = () => ({ data: "binding-id" })
    const result = await bindAccount(ACCOUNT, null, bindForm())
    expect(result?.ok).toBe(true)
    expect(state.serviceCalls.some((c) => c.target === "rpc:bind_receiving_account")).toBe(true)
  })

  it("refuses a closed campaign before calling the database", async () => {
    state.userHandler = bindReads({ camp: campaign({ status: "closed" }) })
    const result = await bindAccount(ACCOUNT, null, bindForm())
    expect(result?.ok).toBe(false)
    expect(result?.message).toContain("bản nháp")
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("passes the database's refusal through when the campaign took another account meanwhile", async () => {
    state.userHandler = bindReads()
    state.serviceHandler = () => ({ error: { code: "23505", message: "GIVE_CAMPAIGN_ALREADY_BOUND" } })
    const result = await bindAccount(ACCOUNT, null, bindForm())
    expect(result).toEqual({ ok: false, message: "Chiến dịch này đã có tài khoản nhận khác." })
  })

  it("explains when the account is still bound to another campaign", async () => {
    const elsewhere = { id: "b", campaign_id: OTHER, bound_at: "2026-10-01", released_at: null }
    state.userHandler = bindReads({ acc: account({ bindings: [elsewhere] }) })
    const result = await bindAccount(ACCOUNT, null, bindForm())
    expect(result?.ok).toBe(false)
    expect(result?.message).toContain("đang gắn với một chiến dịch khác")
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("passes the database's refusal through when the account was bound meanwhile", async () => {
    state.userHandler = bindReads()
    state.serviceHandler = () => ({ error: { code: "23505", message: "GIVE_ACCOUNT_ALREADY_BOUND" } })
    const result = await bindAccount(ACCOUNT, null, bindForm())
    expect(result?.message).toContain("đang gắn với một chiến dịch khác")
  })

  it("refuses a second account on a campaign that already has one", async () => {
    state.userHandler = bindReads({ bindings: [{ id: "b", receiving_account_id: OTHER_ACCOUNT }] })
    const result = await bindAccount(ACCOUNT, null, bindForm())
    expect(result).toEqual({ ok: false, message: "Chiến dịch này đã có tài khoản nhận khác." })
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("refuses accounts that are not verified", async () => {
    state.userHandler = bindReads({ acc: account({ verification_status: "pending" }) })
    const result = await bindAccount(ACCOUNT, null, bindForm())
    expect(result?.ok).toBe(false)
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("refuses a verified account once the organizer's identity changed", async () => {
    state.userHandler = bindReads({ org: { ...organizer, verification_status: "pending" } })
    const reset = await bindAccount(ACCOUNT, null, bindForm())
    expect(reset?.message).toContain("Hồ sơ người tổ chức chưa được xác minh")
    state.userHandler = bindReads({ org: { ...organizer, legal_name: "Trần Văn B" } })
    const renamed = await bindAccount(ACCOUNT, null, bindForm())
    expect(renamed?.message).toContain("không còn trùng tên pháp lý")
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("refuses staff binding someone else's account or campaign", async () => {
    state.userHandler = bindReads({ acc: account({ owner_user_id: OTHER }) })
    expect((await bindAccount(ACCOUNT, null, bindForm()))?.ok).toBe(false)
    state.userHandler = bindReads({ camp: campaign({ organizer_id: OTHER }) })
    expect((await bindAccount(ACCOUNT, null, bindForm()))?.ok).toBe(false)
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("stops before the service role when the user's token is rejected", async () => {
    state.userHandler = () => ({ error: { code: "PGRST301", message: "JWT invalid" } })
    const result = await bindAccount(ACCOUNT, null, bindForm())
    expect(result).toEqual({ ok: false, message: "Phiên đăng nhập đã hết. Hãy đăng nhập lại." })
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("rejects tampered ids", async () => {
    expect((await bindAccount("x", null, bindForm()))?.ok).toBe(false)
    expect((await bindAccount(ACCOUNT, null, bindForm("nope")))?.ok).toBe(false)
    expect(state.userCalls).toHaveLength(0)
  })
})

describe("releaseAccount", () => {
  const bound = { id: "b", campaign_id: CAMPAIGN, bound_at: "2026-11-01", released_at: null }

  it("releases the account of the organizer's draft through the service-role RPC", async () => {
    state.userHandler = bindReads({ acc: account({ bindings: [bound] }), camp: campaign({ status: "draft" }) })
    state.serviceHandler = () => ({ data: "b" })

    const result = await releaseAccount(ACCOUNT, null, new FormData())

    expect(result?.ok).toBe(true)
    const rpc = state.serviceCalls.find((c) => c.target === "rpc:release_account_binding")
    expect(op(rpc, "args")).toEqual([{ p_receiving_account_id: ACCOUNT, p_actor_id: USER, p_reason: null }])
  })

  it("releases the account of a give campaign sent back for changes (DOS/Give#38)", async () => {
    state.userHandler = bindReads({
      acc: account({ bindings: [bound] }),
      camp: campaign({ status: "changes_requested", type: "give" }),
    })
    state.serviceHandler = () => ({ data: "b" })
    expect((await releaseAccount(ACCOUNT, null, new FormData()))?.ok).toBe(true)
    expect(state.serviceCalls.some((c) => c.target === "rpc:release_account_binding")).toBe(true)
  })

  it("explains why a give campaign sent back for changes keeps an account that received money", async () => {
    state.userHandler = bindReads({
      acc: account({ bindings: [bound] }),
      camp: campaign({ status: "changes_requested", type: "give" }),
    })
    state.serviceHandler = () => ({
      error: { code: "23514", message: "GIVE_BINDING_NOT_RELEASABLE: campaign changes_requested since " },
    })
    const result = await releaseAccount(ACCOUNT, null, new FormData())
    expect(result?.ok).toBe(false)
    expect(result?.message).toContain("Giao dịch đã vào tài khoản là lịch sử tiền")
  })

  it("releases the account of a back project sent back for changes too (DOS/Give#85)", async () => {
    state.userHandler = bindReads({
      acc: account({ bindings: [bound] }),
      camp: campaign({ status: "changes_requested", type: "back" }),
    })
    state.serviceHandler = () => ({ data: "b" })
    expect((await releaseAccount(ACCOUNT, null, new FormData()))?.ok).toBe(true)
    expect(state.serviceCalls.some((c) => c.target === "rpc:release_account_binding")).toBe(true)
  })

  it("does not ask while the campaign is in review or live", async () => {
    state.userHandler = bindReads({ acc: account({ bindings: [bound] }), camp: campaign({ status: "live" }) })
    const result = await releaseAccount(ACCOUNT, null, new FormData())
    expect(result?.ok).toBe(false)
    expect(result?.message).toContain("Chưa nhả được tài khoản")
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("refuses someone else's account and an account with no binding", async () => {
    state.userHandler = bindReads({ acc: account({ owner_user_id: OTHER, bindings: [bound] }) })
    expect((await releaseAccount(ACCOUNT, null, new FormData()))?.message).toContain("Không tìm thấy tài khoản nhận")
    state.userHandler = bindReads()
    expect((await releaseAccount(ACCOUNT, null, new FormData()))?.message).toContain("không gắn với chiến dịch nào")
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("explains the database's refusal for an ended campaign", async () => {
    state.userHandler = bindReads({ acc: account({ bindings: [bound] }), camp: campaign({ status: "closed" }) })
    state.serviceHandler = () => ({ error: { code: "23514", message: "GIVE_BINDING_HAS_OPEN_TRANSACTIONS" } })
    const result = await releaseAccount(ACCOUNT, null, new FormData())
    expect(result?.message).toContain("chưa được đối chiếu")
  })
})

describe("startTingeeBankLink (DOS/Give#25 Phase 2)", () => {
  const LINK_ID = "77777777-7777-4777-8777-777777777777"

  function acbAccount(overrides: Record<string, unknown> = {}) {
    return account({
      channel: "statement_import",
      bank_bin: "970416",
      account_number: "1234567890",
      ...overrides,
    })
  }

  function stubTingeeEnv(extra: Record<string, string> = {}) {
    vi.stubEnv("TINGEE_CLIENT_ID", "client-test")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-test-token")
    vi.stubEnv("TINGEE_MERCHANT_ID", "1042")
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.dos.me")
    for (const [key, value] of Object.entries(extra)) {
      vi.stubEnv(key, value)
    }
  }

  it("refuses another user's receiving account (staff/co-organizer boundary) with zero service calls", async () => {
    stubTingeeEnv()
    state.userHandler = bindReads({ acc: acbAccount({ owner_user_id: OTHER }) })

    const result = await startTingeeBankLink(ACCOUNT, "personal-account")

    expect(result.ok).toBe(false)
    expect(result.message).toContain("Không tìm thấy tài khoản nhận")
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("stops before the service role when the user's JWT is rejected", async () => {
    stubTingeeEnv()
    state.userHandler = () => ({ error: { code: "PGRST301", message: "JWT invalid" } })

    const result = await startTingeeBankLink(ACCOUNT, "personal-account")

    expect(result).toEqual({ ok: false, message: "Phiên đăng nhập đã hết. Hãy đăng nhập lại." })
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("refuses unverified accounts, crypto accounts, invalid account types, and invalid ids", async () => {
    stubTingeeEnv()
    expect((await startTingeeBankLink("bad-id", "personal-account")).ok).toBe(false)
    expect((await startTingeeBankLink(ACCOUNT, "invalid-type" as never)).ok).toBe(false)

    state.userHandler = bindReads({ acc: acbAccount({ verification_status: "pending" }) })
    expect((await startTingeeBankLink(ACCOUNT, "personal-account")).message).toContain("chưa được xác minh")

    state.userHandler = bindReads({ acc: acbAccount({ channel: "crypto", bank_bin: null, account_number: null }) })
    expect((await startTingeeBankLink(ACCOUNT, "personal-account")).message).toContain("ngân hàng nội địa")

    expect(state.serviceCalls).toHaveLength(0)
  })

  it("degrades calmly when Tingee is unconfigured or when the bank is Techcombank / not enabled", async () => {
    state.userHandler = bindReads({ acc: acbAccount() })
    const unconfigured = await startTingeeBankLink(ACCOUNT, "personal-account")
    expect(unconfigured.ok).toBe(false)
    expect(unconfigured.message).toContain("tải sao kê ngân hàng")

    stubTingeeEnv()
    state.userHandler = bindReads({ acc: acbAccount({ bank_bin: "970407" }) })
    const tcb = await startTingeeBankLink(ACCOUNT, "personal-account")
    expect(tcb.ok).toBe(false)
    expect(tcb.message).toContain("Techcombank")
    expect(tcb.message).toContain("tải sao kê ngân hàng")

    state.userHandler = bindReads({ acc: acbAccount({ bank_bin: "970415" }) })
    const vietin = await startTingeeBankLink(ACCOUNT, "personal-account")
    expect(vietin.ok).toBe(false)
    expect(vietin.message).toContain("VietinBank")
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("starts a hosted Tingee Bank Link session for a verified owner ACB account", async () => {
    stubTingeeEnv()
    state.userHandler = bindReads({ acc: acbAccount() })
    state.serviceHandler = (call) => {
      if (call.target === "tingee_links") return { data: [] }
      if (call.target === "rpc:create_pending_tingee_link") return { data: LINK_ID }
      return undefined
    }

    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      expect(String(url)).toBe("https://open-api.tingee.vn/v1/create-bank-link-session")
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>
      expect(body.allowedBanks).toEqual(["ACB"])
      expect(body.bankName).toBe("ACB")
      expect(body.bankAccountType).toBe("personal-account")
      expect(body.redirectUrl).toBe("https://give.dos.me/quan-ly/tai-khoan?tingee=returned")
      expect(String(body.metadata)).toMatch(new RegExp(`^give:v1:${LINK_ID}:[0-9a-f]{48}$`))
      return new Response(
        JSON.stringify({ code: "00", message: "Success", data: "https://uat-bank-link.tingee.vn?token=abc" }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    })
    vi.stubGlobal("fetch", fetchMock)

    const result = await startTingeeBankLink(ACCOUNT, "personal-account")

    expect(result).toEqual({
      ok: true,
      url: "https://uat-bank-link.tingee.vn?token=abc",
      linkId: LINK_ID,
      message: "Đang chuyển đến trang xác nhận của ngân hàng…",
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const createRpc = state.serviceCalls.find((c) => c.target === "rpc:create_pending_tingee_link")
    expect(createRpc).toBeDefined()
  })

  it("requires explicit TINGEE_AUTO_PROVISION_SUB_MERCHANT opt-in, auto-provisions sub-merchants, guides missing phone / collisions, and fails closed pre-migration (DOS/Give#862)", async () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "client-test")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-test-token")
    vi.stubEnv("TINGEE_MERCHANT_ID", "")
    vi.stubEnv("TINGEE_AUTO_PROVISION_SUB_MERCHANT", "")
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.dos.me")

    // With TINGEE_MERCHANT_ID empty and TINGEE_AUTO_PROVISION_SUB_MERCHANT unset, fail closed with zero service calls.
    state.serviceCalls.length = 0
    state.userHandler = bindReads({
      acc: acbAccount(),
      org: { ...organizer, display_name: "Quỹ Đào", phone: "+84 901 234 567" },
    })
    const optInRequired = await startTingeeBankLink(ACCOUNT, "personal-account")
    expect(optInRequired.ok).toBe(false)
    expect(optInRequired.message).toContain("chưa bật")
    expect(state.serviceCalls).toHaveLength(0)

    // Explicit opt-in enables per-organizer sub-merchant auto-provisioning.
    vi.stubEnv("TINGEE_AUTO_PROVISION_SUB_MERCHANT", "true")

    // Missing valid phone returns clear plain-Vietnamese guidance without calling Tingee API.
    state.userHandler = bindReads({
      acc: acbAccount(),
      org: { ...organizer, display_name: "Quỹ Đào", phone: "12345" },
    })
    state.serviceHandler = (call) => {
      if (call.target === "organizers") return { data: { tingee_merchant_id: null } }
      if (call.target === "receiving_accounts") return { data: [{ id: ACCOUNT }] }
      if (call.target === "tingee_links") return { data: [] }
      return undefined
    }
    const noPhoneResult = await startTingeeBankLink(ACCOUNT, "personal-account")
    expect(noPhoneResult.ok).toBe(false)
    expect(noPhoneResult.message).toContain("số điện thoại di động Việt Nam hợp lệ")

    // Valid +84 phone auto-provisions sub-merchant, persists it, and opens bank-link session.
    state.serviceCalls.length = 0
    state.userHandler = bindReads({
      acc: acbAccount(),
      org: { ...organizer, display_name: "Quỹ Đào", phone: "+84 901 234 567" },
    })
    state.serviceHandler = (call) => {
      if (call.target === "organizers") return { data: { tingee_merchant_id: null } }
      if (call.target === "receiving_accounts") return { data: [{ id: ACCOUNT }] }
      if (call.target === "tingee_links") return { data: [] }
      if (call.target === "rpc:set_organizer_tingee_merchant_id") return { data: null }
      if (call.target === "rpc:create_pending_tingee_link") return { data: LINK_ID }
      return undefined
    }

    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const target = String(url)
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>
      if (target === "https://open-api.tingee.vn/v1/merchant/create") {
        expect(body.name).toBe("Quỹ Đào")
        expect(body.phoneNumber).toBe("0901234567")
        expect(typeof body.password).toBe("string")
        expect((body.password as string).length).toBeGreaterThanOrEqual(24)
        return new Response(JSON.stringify({ code: "00", message: "Success", data: { merchantId: 7788 } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      }
      if (target === "https://open-api.tingee.vn/v1/get-va-paging") {
        expect(body).toEqual({ merchantId: 7788, skipCount: 0, maxResultCount: 1 })
        return new Response(JSON.stringify({ code: "00", message: "Success", data: { totalCount: 0, items: [] } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      }
      expect(target).toBe("https://open-api.tingee.vn/v1/create-bank-link-session")
      expect(body.merchantId).toBe(7788)
      return new Response(
        JSON.stringify({ code: "00", message: "Success", data: "https://uat-bank-link.tingee.vn?token=auto" }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    })
    vi.stubGlobal("fetch", fetchMock)

    const okResult = await startTingeeBankLink(ACCOUNT, "personal-account")
    expect(okResult).toMatchObject({ ok: true, url: "https://uat-bank-link.tingee.vn?token=auto", linkId: LINK_ID })
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(state.serviceCalls.some((c) => c.target === "rpc:set_organizer_tingee_merchant_id")).toBe(true)

    // Cross-organizer collision (GIVE_TINGEE_MERCHANT_ID_IN_USE) maps to clear plain-Vietnamese message.
    state.serviceCalls.length = 0
    state.serviceHandler = (call) => {
      if (call.target === "organizers") return { data: { tingee_merchant_id: null } }
      if (call.target === "receiving_accounts") return { data: [{ id: ACCOUNT }] }
      if (call.target === "tingee_links") return { data: [] }
      if (call.target === "rpc:set_organizer_tingee_merchant_id") {
        return { error: { code: "23505", message: "GIVE_TINGEE_MERCHANT_ID_IN_USE" } }
      }
      return undefined
    }
    const collisionFetch = vi.fn(async (url: string | URL) => {
      if (String(url) === "https://open-api.tingee.vn/v1/get-va-paging") {
        return new Response(JSON.stringify({ code: "00", message: "Success", data: { totalCount: 0, items: [] } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      }
      return new Response(JSON.stringify({ code: "00", message: "Success", data: { merchantId: 7788 } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    })
    vi.stubGlobal("fetch", collisionFetch)

    const collisionResult = await startTingeeBankLink(ACCOUNT, "personal-account")
    expect(collisionResult.ok).toBe(false)
    expect(collisionResult.message).toContain("người tổ chức khác")
    expect(state.serviceCalls.some((c) => c.target === "rpc:create_pending_tingee_link")).toBe(false)

    // Cross-product external sub-merchant (`get-va-paging` totalCount > 0) fails closed with plain-Vietnamese message (zero jargon).
    state.serviceCalls.length = 0
    state.serviceHandler = (call) => {
      if (call.target === "organizers") return { data: { tingee_merchant_id: null } }
      if (call.target === "receiving_accounts") return { data: [{ id: ACCOUNT }] }
      if (call.target === "tingee_links") return { data: [] }
      return undefined
    }
    const externalConflictFetch = vi.fn(async (url: string | URL) => {
      if (String(url) === "https://open-api.tingee.vn/v1/get-va-paging") {
        return new Response(
          JSON.stringify({
            code: "00",
            message: "Success",
            data: {
              totalCount: 1,
              items: [
                {
                  merchantId: 7799,
                  bankBin: "970416",
                  accountNumber: "99998888",
                  vaAccountNumber: "99998888",
                  status: "active",
                },
              ],
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      }
      return new Response(JSON.stringify({ code: "00", message: "Success", data: { merchantId: 7799 } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    })
    vi.stubGlobal("fetch", externalConflictFetch)

    const externalResult = await startTingeeBankLink(ACCOUNT, "personal-account")
    expect(externalResult.ok).toBe(false)
    expect(externalResult.message).toContain("liên kết với một tài khoản khác")
    expect(externalResult.message).toContain("hi@give.vn")
    expect(externalResult.message).not.toMatch(/tingee|merchant|webhook|api|\bva\b/i)
    expect(state.serviceCalls.some((c) => c.target === "rpc:set_organizer_tingee_merchant_id")).toBe(false)
    expect(state.serviceCalls.some((c) => c.target === "rpc:create_pending_tingee_link")).toBe(false)

    // Transient `get-va-paging` failure fails closed with retryable plain-Vietnamese message and zero DB writes.
    state.serviceCalls.length = 0
    const probeErrorFetch = vi.fn(async (url: string | URL) => {
      if (String(url) === "https://open-api.tingee.vn/v1/get-va-paging") {
        return new Response("Service Unavailable", { status: 503 })
      }
      return new Response(JSON.stringify({ code: "00", message: "Success", data: { merchantId: 7800 } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    })
    vi.stubGlobal("fetch", probeErrorFetch)

    const probeErrorResult = await startTingeeBankLink(ACCOUNT, "personal-account")
    expect(probeErrorResult.ok).toBe(false)
    expect(probeErrorResult.message).toContain("Chưa kết nối được tới cổng xác nhận ngân hàng")
    expect(state.serviceCalls.some((c) => c.target === "rpc:set_organizer_tingee_merchant_id")).toBe(false)
    expect(state.serviceCalls.some((c) => c.target === "rpc:create_pending_tingee_link")).toBe(false)

    // Pre-migration DB (missing organizers.tingee_merchant_id column) fails closed with TINGEE_NOT_ENABLED_MESSAGE and ZERO Tingee API calls.
    state.serviceCalls.length = 0
    state.serviceHandler = (call) => {
      if (call.target === "organizers") {
        return { error: { code: "42703", message: "column organizers.tingee_merchant_id does not exist" } }
      }
      if (call.target === "receiving_accounts") return { data: [{ id: ACCOUNT }] }
      if (call.target === "tingee_links") return { data: [] }
      return undefined
    }
    const preMigFetch = vi.fn()
    vi.stubGlobal("fetch", preMigFetch)

    const preMigResult = await startTingeeBankLink(ACCOUNT, "personal-account")
    expect(preMigResult.ok).toBe(false)
    expect(preMigResult.message).toContain("chưa bật")
    expect(preMigFetch).not.toHaveBeenCalled()
    expect(state.serviceCalls.some((c) => c.target === "rpc:create_pending_tingee_link")).toBe(false)
  })
})

describe("unlinkTingeeBankLink (DOS/Give#25 Phase 2)", () => {
  const LINK_ID = "77777777-7777-4777-8777-777777777777"
  const activeLinkRow = {
    id: LINK_ID,
    receiving_account_id: ACCOUNT,
    bank_bin: "970416",
    account_number: "1234567890",
    va_account_number: null,
    link_mode: "real_account" as const,
    notifies_debit: true,
    status: "active",
    linked_at: "2026-12-17T08:00:00.000Z",
    unlinked_at: null,
    created_at: "2026-12-17T07:55:00.000Z",
    updated_at: "2026-12-17T08:00:00.000Z",
  }

  it("refuses another user's receiving account and missing active/pending links with zero service calls", async () => {
    state.userHandler = (call) => {
      if (call.target === "receiving_accounts") return { data: account({ owner_user_id: OTHER }) }
      if (call.target === "tingee_links") return { data: [activeLinkRow] }
      return undefined
    }
    const foreign = await unlinkTingeeBankLink(ACCOUNT, null, new FormData())
    expect(foreign?.ok).toBe(false)
    expect(foreign?.message).toContain("Không tìm thấy tài khoản nhận")

    state.userHandler = (call) => {
      if (call.target === "receiving_accounts") return { data: account() }
      if (call.target === "tingee_links") return { data: [] }
      return undefined
    }
    const missing = await unlinkTingeeBankLink(ACCOUNT, null, new FormData())
    expect(missing?.ok).toBe(false)
    expect(missing?.message).toContain("Không tìm thấy kết nối")
    expect(state.serviceCalls).toHaveLength(0)
  })

  it("unlinks the organizer's own active Tingee link via the service-role RPC and rejects stale link_id", async () => {
    state.userHandler = (call) => {
      if (call.target === "receiving_accounts") return { data: account() }
      if (call.target === "tingee_links") return { data: [activeLinkRow] }
      return undefined
    }
    state.serviceHandler = (call) => {
      if (call.target === "tingee_links") {
        return {
          data: {
            ...activeLinkRow,
            tingee_merchant_id: "1042",
            tingee_shop_id: null,
            merchant_account_number_id: "501",
            va_account_number: "1234567890",
            session_nonce: null,
          },
        }
      }
      if (call.target === "rpc:unlink_tingee_link") return { data: true }
      return undefined
    }

    const staleForm = new FormData()
    staleForm.set("link_id", "88888888-8888-4888-8888-888888888888")
    const staleResult = await unlinkTingeeBankLink(ACCOUNT, null, staleForm)
    expect(staleResult?.ok).toBe(false)
    expect(staleResult?.message).toContain("tải lại trang")
    expect(state.serviceCalls).toHaveLength(0)

    const validForm = new FormData()
    validForm.set("link_id", LINK_ID)
    const result = await unlinkTingeeBankLink(ACCOUNT, null, validForm)

    expect(result?.ok).toBe(true)
    expect(result?.message).toContain("tải sao kê")
    expect(result?.message).toContain("ứng dụng ngân hàng")
    const rpc = state.serviceCalls.find((c) => c.target === "rpc:unlink_tingee_link")
    expect(op(rpc, "args")).toEqual([{ p_link_id: LINK_ID, p_reason: "organizer_unlinked" }])

    // selectDisplayTingeeLinks never resurrects an older failed row after a newer unlink
    const history: OrganizerTingeeLink[] = [
      {
        ...activeLinkRow,
        id: "77777777-7777-4777-8777-777777777779",
        va_account_number: "1234567890",
        status: "unlinked",
      },
      {
        ...activeLinkRow,
        id: "77777777-7777-4777-8777-777777777778",
        va_account_number: "1234567890",
        status: "failed",
      },
    ]
    expect(selectDisplayTingeeLinks(history)[ACCOUNT]).toBeUndefined()
  })

  it("allows enabled Tier 2 VA banks (MBBank, Vietcombank personal) and blocks VCB/VPBank corporate/HKD with plain Vietnamese (DOS/Give#863)", async () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "client-test")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-test-token")
    vi.stubEnv("TINGEE_MERCHANT_ID", "1042")
    vi.stubEnv("TINGEE_ENABLED_BANKS", "970416,970422,970436,970432")
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://give.dos.me")

    const LINK_VA_ID = "77777777-7777-4777-8777-777777777788"

    // VCB and VPBank reject business-account and business-household-account before touching dbService()
    for (const [bankBin, bankName] of [
      ["970436", "Vietcombank"],
      ["970432", "VPBank"],
    ] as const) {
      for (const accountType of ["business-account", "business-household-account"] as const) {
        state.serviceCalls.length = 0
        state.userHandler = bindReads({
          acc: account({ channel: "statement_import", bank_bin: bankBin, account_number: "0011012345678" }),
        })
        const refused = await startTingeeBankLink(ACCOUNT, accountType)
        expect(refused.ok).toBe(false)
        expect(refused.message).toContain(bankName)
        expect(refused.message).toContain("tài khoản cá nhân")
        expect(refused.message).toContain("tải sao kê ngân hàng")
        expect(refused.message).not.toContain("1133")
        expect(refused.message).not.toMatch(/\bVA\b/)
        expect(state.serviceCalls).toHaveLength(0)
      }
    }

    // MBBank business-account and VCB personal-account succeed when enabled
    state.serviceHandler = (call) => {
      if (call.target === "tingee_links") return { data: [] }
      if (call.target === "rpc:create_pending_tingee_link") return { data: LINK_VA_ID }
      return undefined
    }
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({ code: "00", message: "Success", data: "https://bank-link.tingee.vn?token=va-ok" }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    })
    vi.stubGlobal("fetch", fetchMock)

    state.userHandler = bindReads({
      acc: account({ channel: "statement_import", bank_bin: "970422", account_number: "998877665544" }),
    })
    const mbResult = await startTingeeBankLink(ACCOUNT, "business-account")
    expect(mbResult.ok).toBe(true)

    state.userHandler = bindReads({
      acc: account({ channel: "statement_import", bank_bin: "970436", account_number: "0011012345678" }),
    })
    const vcbPersonalResult = await startTingeeBankLink(ACCOUNT, "personal-account")
    expect(vcbPersonalResult.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    // Pre-migration DB fails closed with plain Vietnamese message (no Tingee API call)
    state.serviceHandler = (call) => {
      if (call.target === "rpc:payment_account") {
        return { error: { code: "42703", message: "column payment_account.tingee_va_account_number does not exist" } }
      }
      return undefined
    }
    const preMigrationResult = await startTingeeBankLink(ACCOUNT, "personal-account")
    expect(preMigrationResult.ok).toBe(false)
    expect(preMigrationResult.message).toContain("chưa sẵn sàng")
    expect(preMigrationResult.message).toContain("tải sao kê ngân hàng")
    expect(preMigrationResult.message).not.toMatch(/\bVA\b/)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
