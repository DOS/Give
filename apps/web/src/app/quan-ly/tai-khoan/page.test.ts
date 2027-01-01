// @vitest-environment happy-dom
import { Writable } from "node:stream"

import { Window } from "happy-dom"
import { act, createElement, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import { renderToPipeableStream } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { clearToasts, getToastsSnapshot } from "@/components/ui/Toast"
import {
  ACCOUNTS_MAX_ROWS,
  buildAccountWorkbenchItems,
  DECREE_93_ADVISORY_NOTE,
  summarizeAccountsWorkbench,
  type WorkbenchAccountRecord,
  type WorkbenchOrganizer,
} from "@/lib/accounts-workbench"
import { BANKS } from "@/lib/banks"
import { isTingeeLinkableBankBin, TINGEE_BANKS } from "@/lib/tingee-banks"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const USER = "11111111-1111-4111-8111-111111111111"
const ACC_1 = "44444444-4444-4444-8444-444444444441"
const ACC_2 = "44444444-4444-4444-8444-444444444442"
const ACC_3 = "44444444-4444-4444-8444-444444444443"
const CAMP_LIVE = "22222222-2222-4222-8222-222222222221"
const CAMP_DRAFT = "22222222-2222-4222-8222-222222222222"
const CAMP_CLOSED = "22222222-2222-4222-8222-222222222223"
const BIND_ACTIVE = "55555555-5555-4555-8555-555555555551"
const BIND_OLD = "55555555-5555-4555-8555-555555555552"
const SWAP_PENDING = "66666666-6666-4666-8666-666666666661"
const SWAP_REJECTED = "66666666-6666-4666-8666-666666666662"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
  tokens: [] as (string | undefined)[],
  dbServiceCalls: 0,
}))

const redirectMock = vi.hoisted(() =>
  vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  })
)

const requireSessionMock = vi.hoisted(() =>
  vi.fn(async () => ({
    user: { id: USER, email: "org@example.vn", name: "Đào" },
    accessToken: "organizer-jwt",
  }))
)

vi.mock("next/navigation", () => ({ redirect: redirectMock }))
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
    createElement("a", { href, ...rest }, children as never),
}))
vi.mock("@/lib/auth/session", () => ({ requireSession: requireSessionMock }))
vi.mock("@/lib/supabase", () => ({
  dbAs: (token?: string) => {
    state.tokens.push(token)
    return fakeDb((call) => state.handler(call), state.calls)
  },
  dbService: () => {
    state.dbServiceCalls += 1
    throw new Error("dbService must NEVER be called in /quan-ly/tai-khoan page")
  },
}))
vi.mock("../_components/MePage", () => ({
  MePage: ({ section, children }: { section: string; children: ReactNode }) =>
    createElement("main", { "data-section": section }, children),
}))
vi.mock("./actions", () => ({
  registerAccount: vi.fn(async () => ({ ok: true, message: "ok" })),
  bindAccount: vi.fn(async () => ({ ok: true, message: "ok" })),
  releaseAccount: vi.fn(async () => ({ ok: true, message: "ok" })),
  startTingeeBankLink: vi.fn(async () => ({
    ok: true,
    url: "https://uat-bank-link.tingee.vn?token=test",
    linkId: "77777777-7777-4777-8777-777777777777",
    message: "ok",
  })),
  unlinkTingeeBankLink: vi.fn(async () => ({ ok: true, message: "ok" })),
}))

const { default: MyAccountsPage, dynamic, metadata } = await import("./page")
const { AccountLifecycleWorkbench } = await import("./AccountLifecycleWorkbench")

function renderAsync(node: ReactNode): Promise<string> {
  return new Promise((resolve, reject) => {
    let html = ""
    let failed = false
    const sink = new Writable({
      write(chunk, _encoding, callback) {
        html += chunk.toString()
        callback()
      },
    })
    const { pipe, abort } = renderToPipeableStream(node, {
      onAllReady() {
        if (!failed) pipe(sink)
      },
      onError(error) {
        failed = true
        abort()
        reject(error)
      },
    })
    sink.on("finish", () => {
      if (!failed) resolve(html)
    })
    sink.on("error", reject)
  })
}

async function render(params?: Record<string, string | string[] | undefined>) {
  const html = await renderAsync(
    await (params ? MyAccountsPage({ searchParams: Promise.resolve(params) }) : MyAccountsPage())
  )
  const win = new Window()
  win.document.body.innerHTML = html
  return { html, doc: win.document }
}

const organizer = {
  user_id: USER,
  kind: "individual",
  legal_name: "Nguyễn Thị Đào",
  display_name: "Quỹ Đào",
  verification_status: "verified",
  verified_at: "2026-10-01T00:00:00.000Z",
  created_at: "2026-09-15T00:00:00.000Z",
}

const accountsFixture = [
  {
    id: ACC_1,
    owner_user_id: USER,
    channel: "statement_import",
    bank_bin: "970436",
    account_number: "0011012345678",
    account_name: "NGUYEN THI DAO",
    account_kind: "transparent_charity",
    public_statement_url: "https://thiennguyen.app/user/dao",
    verification_status: "verified",
    verification_code: "GVVER001",
    review_note: null,
    verified_at: "2026-10-10T00:00:00.000Z",
    created_at: "2026-10-05T00:00:00.000Z",
    updated_at: "2026-10-10T00:00:00.000Z",
    bindings: [
      { id: BIND_ACTIVE, campaign_id: CAMP_LIVE, bound_at: "2026-10-12T00:00:00.000Z", released_at: null },
      {
        id: BIND_OLD,
        campaign_id: CAMP_CLOSED,
        bound_at: "2025-11-01T00:00:00.000Z",
        released_at: "2026-02-01T00:00:00.000Z",
      },
    ],
  },
  {
    id: ACC_2,
    owner_user_id: USER,
    channel: "statement_import",
    bank_bin: "970422",
    account_number: "998877665544",
    account_name: "NGUYEN THI DAO",
    account_kind: "standard",
    public_statement_url: null,
    verification_status: "verified",
    verification_code: "GVVER002",
    review_note: null,
    verified_at: "2026-10-11T00:00:00.000Z",
    created_at: "2026-10-06T00:00:00.000Z",
    updated_at: "2026-10-11T00:00:00.000Z",
    bindings: [],
  },
  {
    id: ACC_3,
    owner_user_id: USER,
    channel: "statement_import",
    bank_bin: "970416",
    account_number: "88881234",
    account_name: "TRAN VAN KHAC",
    account_kind: "standard",
    public_statement_url: null,
    verification_status: "pending",
    verification_code: "GVVER003",
    review_note: null,
    verified_at: null,
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-11-01T00:00:00.000Z",
    bindings: [],
  },
]

const campaignsFixture = [
  {
    id: CAMP_LIVE,
    slug: "bua-trua-cho-em",
    title: "Bữa trưa cho em",
    type: "give",
    status: "live",
    ends_at: "2027-01-15T00:00:00.000Z",
    outcome_at: null,
    payments_stopped_at: null,
    created_at: "2026-10-01T00:00:00.000Z",
  },
  {
    id: CAMP_DRAFT,
    slug: "hoc-bong-mua-he",
    title: "Học bổng mùa hè",
    type: "give",
    status: "draft",
    ends_at: null,
    outcome_at: null,
    payments_stopped_at: null,
    created_at: "2026-11-01T00:00:00.000Z",
  },
  {
    id: CAMP_CLOSED,
    slug: "mua-dong-am-2025",
    title: "Mùa đông ấm 2025",
    type: "give",
    status: "closed",
    ends_at: "2025-12-31T00:00:00.000Z",
    outcome_at: "2026-01-01T00:00:00.000Z",
    payments_stopped_at: null,
    created_at: "2025-10-01T00:00:00.000Z",
  },
]

const swapsFixture = [
  {
    id: SWAP_PENDING,
    campaign_id: CAMP_LIVE,
    old_binding_id: BIND_ACTIVE,
    new_receiving_account_id: ACC_2,
    new_binding_id: null,
    reason: "Tài khoản Vietcombank tạm giới hạn chuyển khoản",
    status: "pending",
    decided_at: null,
    decision_note: null,
    public_note: null,
    created_at: "2026-11-15T03:00:00.000Z",
  },
  {
    id: SWAP_REJECTED,
    campaign_id: CAMP_CLOSED,
    old_binding_id: BIND_OLD,
    new_receiving_account_id: ACC_2,
    new_binding_id: null,
    reason: "Đổi thử nghiệm",
    status: "rejected",
    decided_at: "2026-01-10T03:00:00.000Z",
    decision_note: "Chiến dịch đã kết thúc nên không cần đổi tài khoản.",
    public_note: null,
    created_at: "2026-01-09T03:00:00.000Z",
  },
]

beforeEach(() => {
  vi.clearAllMocks()
  state.calls.length = 0
  state.tokens.length = 0
  state.dbServiceCalls = 0
  state.handler = (call) => {
    if (call.target === "organizers") return { data: organizer }
    if (call.target === "receiving_accounts") return { data: accountsFixture }
    if (call.target === "rpc:managed_campaigns") return { data: campaignsFixture }
    if (call.target === "account_swap_requests") return { data: swapsFixture }
    return { data: [] }
  }
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("/quan-ly/tai-khoan page (DOS/Give#454)", () => {
  it("exports force-dynamic and noindex/nofollow metadata", () => {
    expect(dynamic).toBe("force-dynamic")
    expect(metadata.robots).toEqual({ index: false, follow: false })
  })

  it("sanitizes query params for requireSession returnPath", async () => {
    await render({ status: "verified", binding: "bound", bank: "970436", evil: "//attacker.test" })
    expect(requireSessionMock).toHaveBeenCalledWith("/quan-ly/tai-khoan?status=verified&binding=bound&bank=970436")

    requireSessionMock.mockClear()
    await render({ status: "invalid", bank: "999999" })
    expect(requireSessionMock).toHaveBeenCalledWith("/quan-ly/tai-khoan")
  })

  it("redirects cleanly to /auth/login on expired/invalid JWT (PGRST301 / PGRST303)", async () => {
    for (const code of ["PGRST301", "PGRST303"]) {
      state.handler = () => ({ error: { code, message: "JWT rejected" } })
      await expect(render({ status: "pending" })).rejects.toThrow(
        `NEXT_REDIRECT:/auth/login?return_path=${encodeURIComponent("/quan-ly/tai-khoan?status=pending")}`
      )
    }
  })

  it("fails closed by rethrowing non-auth DB/RPC errors (never swallows into empty state)", async () => {
    state.handler = (call) => {
      if (call.target === "account_swap_requests") return { error: { code: "57014", message: "timeout" } }
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: accountsFixture }
      if (call.target === "rpc:managed_campaigns") return { data: campaignsFixture }
      return { data: [] }
    }
    await expect(render()).rejects.toMatchObject({ code: "57014" })
  })

  it("renders no-organizer empty state cleanly", async () => {
    state.handler = (call) => (call.target === "organizers" ? { data: null } : { data: [] })
    const { html } = await render()
    expect(html).toContain("Bạn chưa có hồ sơ người tổ chức.")
    expect(html).toContain("/tao-chien-dich")
    expect(state.dbServiceCalls).toBe(0)
  })

  it("renders readiness checklist, legal-name parity, active & historical bindings, swap tracker, and preserves actions", async () => {
    const { doc } = await render()

    expect(state.tokens).toEqual(["organizer-jwt"])
    expect(state.dbServiceCalls).toBe(0)

    const text = doc.body.textContent ?? ""

    // Decree 93 readiness checklist + advisory disclaimer
    expect(text).toContain("Kiểm tra sẵn sàng tài khoản (tham khảo Nghị định 93/2021)")
    expect(text).toContain("NGUYEN THI DAO")
    expect(text).toContain(DECREE_93_ADVISORY_NOTE)

    // Legal-name parity + preserved verification code + active & historical bindings
    expect(text).toContain("Khớp tên sau chuẩn hóa dấu/khoảng trắng (tham khảo)")
    expect(text).toContain("Chưa khớp tên pháp lý")
    expect(text).toContain("GVVER003")
    expect(text).toContain("0011012345678")
    expect(text).toContain("Bữa trưa cho em")
    expect(text).toContain("Lịch sử gắn kết đã nhả / đã đổi (1)")
    expect(text).toContain("Mùa đông ấm 2025")

    // Live swap tracker (pending + rejected with decision_note)
    expect(text).toContain("Yêu cầu đổi tài khoản (2)")
    expect(text).toContain("Vietcombank •••• 5678 → MBBank •••• 5544")
    expect(text).toContain("Chờ tài chính duyệt")
    expect(text).toContain("Chiến dịch đã kết thúc nên không cần đổi tài khoản.")

    // Preserved bind form & register form
    expect(text).toContain("Gắn tài khoản")
    expect(text).toContain("Khai báo tài khoản mới")
    expect(text).toContain("Học bổng mùa hè")

    // Export link + statements link
    const exportAnchor = doc.querySelector('a[href="/quan-ly/tai-khoan/export"]')
    expect(exportAnchor).not.toBeNull()
    expect(exportAnchor?.textContent).toContain("Tải CSV kiểm toán")
    expect(doc.querySelector('a[href="/quan-ly/sao-ke"]')).not.toBeNull()
  })

  it("applies status/binding/bank filters and provides a clean Tất cả reset to /quan-ly/tai-khoan", async () => {
    const { html, doc } = await render({ status: "verified", binding: "available", bank: "970422" })
    expect(html).toContain("998877665544")
    expect(html).not.toContain("0011012345678")
    expect(html).not.toContain("88881234")

    const resetLink = doc.querySelector('a[href="/quan-ly/tai-khoan"]')
    expect(resetLink).not.toBeNull()
    expect(resetLink?.textContent).toContain("Tất cả")

    const filteredExport = doc.querySelector(
      'a[href="/quan-ly/tai-khoan/export?status=verified&binding=available&bank=970422"]'
    )
    expect(filteredExport).not.toBeNull()
    expect(filteredExport?.textContent).toContain("Tải CSV đang lọc")
  })

  it("shows truncation banner only when rows exceed exact cap boundary", async () => {
    const makeAccs = (count: number) =>
      Array.from({ length: count }, (_, i) => ({
        ...accountsFixture[1],
        id: `44444444-4444-4444-8444-${String(i).padStart(12, "0")}`,
      }))

    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: makeAccs(ACCOUNTS_MAX_ROWS) }
      if (call.target === "rpc:managed_campaigns") return { data: [] }
      return { data: [] }
    }
    const exact = await render()
    expect(exact.html).not.toContain("Dữ liệu hiển thị đang được giới hạn")

    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: makeAccs(ACCOUNTS_MAX_ROWS + 1) }
      if (call.target === "rpc:managed_campaigns") return { data: [] }
      return { data: [] }
    }
    const over = await render()
    expect(over.html).toContain("Dữ liệu hiển thị đang được giới hạn")
  })

  it("loads Tingee links via dbAs without selecting session_nonce and renders all organizer states cleanly (DOS/Give#25)", async () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "tingee-client")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "tingee-secret")
    vi.stubEnv("TINGEE_MERCHANT_ID", "1042")

    const acbVerified = {
      ...accountsFixture[1],
      id: "44444444-4444-4444-8444-444444444444",
      bank_bin: "970416",
      account_number: "11223344",
    }
    const acbPendingLink = {
      ...accountsFixture[1],
      id: "44444444-4444-4444-8444-444444444445",
      bank_bin: "970416",
      account_number: "22334455",
    }
    const acbFailedLink = {
      ...accountsFixture[1],
      id: "44444444-4444-4444-8444-444444444446",
      bank_bin: "970416",
      account_number: "33445566",
    }
    const acbReadyLink = {
      ...accountsFixture[1],
      id: "44444444-4444-4444-8444-444444444447",
      bank_bin: "970416",
      account_number: "44556677",
    }
    const tcbVerified = {
      ...accountsFixture[1],
      id: "44444444-4444-4444-8444-444444444448",
      bank_bin: "970407",
      account_number: "55667788",
    }

    const tingeeLinks = [
      {
        id: "77777777-7777-4777-8777-777777777771",
        receiving_account_id: acbVerified.id,
        bank_bin: "970416",
        account_number: "11223344",
        va_account_number: null,
        link_mode: "real_account",
        notifies_debit: true,
        status: "active",
        linked_at: "2026-12-17T08:00:00.000Z",
        unlinked_at: null,
        created_at: "2026-12-17T07:55:00.000Z",
        updated_at: "2026-12-17T08:00:00.000Z",
      },
      {
        id: "77777777-7777-4777-8777-777777777772",
        receiving_account_id: acbPendingLink.id,
        bank_bin: "970416",
        account_number: "22334455",
        va_account_number: null,
        link_mode: "real_account",
        notifies_debit: false,
        status: "pending",
        linked_at: null,
        unlinked_at: null,
        created_at: "2026-12-17T08:05:00.000Z",
        updated_at: "2026-12-17T08:05:00.000Z",
      },
      {
        id: "77777777-7777-4777-8777-777777777773",
        receiving_account_id: acbFailedLink.id,
        bank_bin: "970416",
        account_number: "33445566",
        va_account_number: null,
        link_mode: "real_account",
        notifies_debit: false,
        status: "failed",
        linked_at: null,
        unlinked_at: null,
        created_at: "2026-12-17T08:10:00.000Z",
        updated_at: "2026-12-17T08:10:00.000Z",
      },
    ]

    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") {
        return { data: [acbVerified, acbPendingLink, acbFailedLink, acbReadyLink, tcbVerified] }
      }
      if (call.target === "rpc:managed_campaigns") return { data: campaignsFixture }
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "tingee_links") return { data: tingeeLinks }
      return { data: [] }
    }

    const { doc } = await render({ tingee: "returned" })
    const text = doc.body.textContent ?? ""

    expect(state.dbServiceCalls).toBe(0)
    const tingeeCall = state.calls.find((c) => c.target === "tingee_links")
    expect(tingeeCall).toBeDefined()
    const selectArg = String(op(tingeeCall, "select")?.[0] ?? "")
    expect(selectArg).not.toContain("session_nonce")
    expect(selectArg).not.toContain("*")

    expect(text).toContain("Đã quay lại từ trang xác nhận ngân hàng")
    expect(text).toContain("Báo tiền tự động")
    expect(text).not.toContain("(Tingee)")
    expect(text).toContain("Đã bật báo tiền tự động")
    expect(text).toContain("Tự động ghi nhận cả tiền ra (ACB)")
    expect(text).toContain("Ngắt kết nối tự động")
    expect(text).toContain("Đang chờ xác nhận ngân hàng")
    expect(text).toContain("Kết nối không khớp — cần thử lại")
    expect(text).toContain("Thử kết nối lại")
    expect(text).toContain("Bật báo tiền tự động")
    expect(text).toContain("Dùng tải sao kê")
    expect(text).toContain("Techcombank hiện chưa hỗ trợ báo tiền tự động")

    // Unlink control remains available even when organizer verification resets
    state.handler = (call) => {
      if (call.target === "organizers") return { data: { ...organizer, verification_status: "pending" } }
      if (call.target === "receiving_accounts") return { data: [acbVerified] }
      if (call.target === "rpc:managed_campaigns") return { data: [] }
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "tingee_links") return { data: [tingeeLinks[0]] }
      return { data: [] }
    }
    const resetRender = await render()
    expect(resetRender.doc.body.textContent ?? "").toContain("Ngắt kết nối tự động")
  })

  it("hides Tingee UI and suppresses ?tingee=returned banner in Safe Mode when TINGEE_* env vars are unset (DOS/Give#25)", async () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "")
    vi.stubEnv("TINGEE_MERCHANT_ID", "")

    const { doc } = await render({ tingee: "returned" })
    const text = doc.body.textContent ?? ""

    expect(text).not.toContain("Đã quay lại từ trang xác nhận ngân hàng")
    expect(text).not.toContain("Báo tiền tự động")
    expect(text).not.toContain("Tingee")
    expect(text).not.toContain("Chưa bật")
    expect(text).not.toContain(
      "Sau khi tài khoản và hồ sơ người tổ chức được xác minh, bạn có thể bật báo tiền tự động tại đây."
    )
    // Regular accounts workbench content still renders cleanly
    expect(text).toContain("0011012345678")
    expect(text).toContain("88881234")
  })

  it("degrades cleanly without 500 when give.tingee_links is unmigrated (42P01 / PGRST205) while preserving auth/DB error handling", async () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "")
    vi.stubEnv("TINGEE_MERCHANT_ID", "")

    for (const code of ["42P01", "PGRST205"]) {
      state.handler = (call) => {
        if (call.target === "organizers") return { data: organizer }
        if (call.target === "receiving_accounts") return { data: accountsFixture }
        if (call.target === "rpc:managed_campaigns") return { data: campaignsFixture }
        if (call.target === "account_swap_requests") return { data: swapsFixture }
        if (call.target === "tingee_links") return { error: { code, message: "missing table" } }
        return { data: [] }
      }
      const { doc } = await render()
      const text = doc.body.textContent ?? ""
      expect(text).toContain("0011012345678")
      expect(text).not.toContain("Báo tiền tự động")
      expect(text).not.toContain("Tingee")
    }

    // Auth errors on tingee_links still redirect to login
    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: accountsFixture }
      if (call.target === "rpc:managed_campaigns") return { data: campaignsFixture }
      if (call.target === "account_swap_requests") return { data: swapsFixture }
      if (call.target === "tingee_links") return { error: { code: "PGRST301", message: "JWT expired" } }
      return { data: [] }
    }
    await expect(render()).rejects.toThrow(
      `NEXT_REDIRECT:/auth/login?return_path=${encodeURIComponent("/quan-ly/tai-khoan")}`
    )

    // Other DB errors on tingee_links still fail closed
    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: accountsFixture }
      if (call.target === "rpc:managed_campaigns") return { data: campaignsFixture }
      if (call.target === "account_swap_requests") return { data: swapsFixture }
      if (call.target === "tingee_links") return { error: { code: "57014", message: "statement timeout" } }
      return { data: [] }
    }
    await expect(render()).rejects.toMatchObject({ code: "57014" })
  })

  it("keeps unlink controls accessible in Safe Mode when an account already has an active or pending Tingee link", async () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "")
    vi.stubEnv("TINGEE_MERCHANT_ID", "")

    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: accountsFixture }
      if (call.target === "rpc:managed_campaigns") return { data: campaignsFixture }
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "tingee_links") {
        return {
          data: [
            {
              id: "77777777-7777-4777-8777-777777777781",
              receiving_account_id: ACC_1,
              bank_bin: "970436",
              account_number: "0011012345678",
              va_account_number: "",
              link_mode: "real_account",
              notifies_debit: false,
              status: "active",
              linked_at: "2026-12-17T08:00:00.000Z",
              unlinked_at: null,
              created_at: "2026-12-17T07:55:00.000Z",
            },
            {
              id: "77777777-7777-4777-8777-777777777782",
              receiving_account_id: ACC_2,
              bank_bin: "970422",
              account_number: "998877665544",
              va_account_number: "",
              link_mode: "real_account",
              notifies_debit: false,
              status: "pending",
              linked_at: null,
              unlinked_at: null,
              created_at: "2026-12-17T08:05:00.000Z",
            },
          ],
        }
      }
      return { data: [] }
    }

    const { doc } = await render({ tingee: "returned" })
    const text = doc.body.textContent ?? ""

    expect(text).not.toContain("Đã quay lại từ trang xác nhận ngân hàng")
    expect(text).toContain("Ngắt kết nối tự động")
    expect(text).toContain("Hủy kết nối đang chờ")
    expect(text).not.toContain("Mở lại trang xác nhận ngân hàng")
    // Unlinked pending account (ACC_3) does not render Tingee panel in Safe Mode
    expect(text).not.toContain("Chưa bật")
  })

  it("requires explicit TINGEE_AUTO_PROVISION_SUB_MERCHANT opt-in when TINGEE_MERCHANT_ID is unset and shows phone guidance when phone is missing (DOS/Give#862)", async () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "client-auto")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-auto")
    vi.stubEnv("TINGEE_MERCHANT_ID", "")
    vi.stubEnv("TINGEE_AUTO_PROVISION_SUB_MERCHANT", "")

    const acbVerified = {
      ...accountsFixture[0],
      id: "44444444-4444-4444-8444-444444444491",
      bank_bin: "970416",
      account_number: "91919191",
      bindings: [],
    }

    // Without explicit TINGEE_AUTO_PROVISION_SUB_MERCHANT="true" and with empty TINGEE_MERCHANT_ID, Tingee UI stays disabled.
    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: [acbVerified] }
      if (call.target === "rpc:managed_campaigns") return { data: [] }
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "tingee_links") return { data: [] }
      return { data: [] }
    }
    const disabledByDefault = await render()
    const disabledText = disabledByDefault.doc.body.textContent ?? ""
    expect(state.dbServiceCalls).toBe(0)
    expect(disabledText).not.toContain("Bật báo tiền tự động")
    expect(disabledText).not.toContain("Cần thêm số điện thoại")

    // Explicit opt-in enables auto-provision UI.
    vi.stubEnv("TINGEE_AUTO_PROVISION_SUB_MERCHANT", "true")

    // Pre-migration (42703 on tingee_merchant_id) + missing phone -> renders phone guidance with zero dbService calls.
    state.handler = (call) => {
      if (call.target === "organizers") {
        const selected = String(op(call, "select")?.[0] ?? "")
        if (selected.includes("tingee_merchant_id")) {
          return { error: { code: "42703", message: "column tingee_merchant_id does not exist" } }
        }
        if (selected === "phone") {
          return { data: { phone: null } }
        }
        return { data: organizer }
      }
      if (call.target === "receiving_accounts") return { data: [acbVerified] }
      if (call.target === "rpc:managed_campaigns") return { data: [] }
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "tingee_links") return { data: [] }
      return { data: [] }
    }

    const missingPhone = await render()
    const missingText = missingPhone.doc.body.textContent ?? ""
    expect(state.dbServiceCalls).toBe(0)
    expect(missingText).toContain("Cần thêm số điện thoại")
    expect(missingText).toContain("Cập nhật số điện thoại trong hồ sơ")
    expect(missingText).not.toContain("Bật báo tiền tự động")

    // Valid +84 phone lifts the phone guidance and shows the start button.
    state.handler = (call) => {
      if (call.target === "organizers") {
        const selected = String(op(call, "select")?.[0] ?? "")
        if (selected.includes("tingee_merchant_id")) {
          return { data: { phone: "+84 901 234 567", tingee_merchant_id: null } }
        }
        return { data: organizer }
      }
      if (call.target === "receiving_accounts") return { data: [acbVerified] }
      if (call.target === "rpc:managed_campaigns") return { data: [] }
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "tingee_links") return { data: [] }
      return { data: [] }
    }

    const validPhone = await render()
    const validText = validPhone.doc.body.textContent ?? ""
    expect(state.dbServiceCalls).toBe(0)
    expect(validText).toContain("Bật báo tiền tự động")
    expect(validText).not.toContain("Cần thêm số điện thoại")
  })

  it("enables multi-bank Tier 1 + Tier 2 VA accounts in /quan-ly/tai-khoan with VCB personal-only guard and zero dbService calls (DOS/Give#863)", async () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "client-multi")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-multi")
    vi.stubEnv("TINGEE_MERCHANT_ID", "1042")
    vi.stubEnv("TINGEE_ENABLED_BANKS", "970416,970422,970436")

    const vcbVerified = {
      ...accountsFixture[1],
      id: "44444444-4444-4444-8444-444444444492",
      bank_bin: "970436",
      account_number: "0011012345678",
    }
    const mbActiveVa = {
      ...accountsFixture[1],
      id: "44444444-4444-4444-8444-444444444493",
      bank_bin: "970422",
      account_number: "998877665544",
    }
    const tcbVerified = {
      ...accountsFixture[1],
      id: "44444444-4444-4444-8444-444444444494",
      bank_bin: "970407",
      account_number: "190312345678",
    }

    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: [vcbVerified, mbActiveVa, tcbVerified] }
      if (call.target === "rpc:managed_campaigns") return { data: [] }
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "tingee_links") {
        return {
          data: [
            {
              id: "77777777-7777-4777-8777-777777777795",
              receiving_account_id: mbActiveVa.id,
              bank_bin: "970422",
              account_number: "998877665544",
              va_account_number: "VQR963388555",
              link_mode: "va",
              notifies_debit: false,
              status: "active",
              linked_at: "2026-12-17T08:00:00.000Z",
              unlinked_at: null,
              created_at: "2026-12-17T07:55:00.000Z",
            },
          ],
        }
      }
      return { data: [] }
    }

    const { doc } = await render()
    const text = doc.body.textContent ?? ""

    expect(state.dbServiceCalls).toBe(0)
    // Active VA link displays its automated receiving number cleanly
    expect(text).toContain("Số nhận tự động: VQR963388555")
    // VCB is enabled for linking and explains personal-only support
    expect(text).toContain("Với Vietcombank, báo tiền tự động hiện chỉ hỗ trợ tài khoản cá nhân.")
    // Dynamic enabled-bank list on Techcombank card lists ACB, MBBank, Vietcombank
    expect(text).toContain("ACB, MBBank, Vietcombank")
    // Zero banned engineering jargon in rendered UI
    for (const banned of ["Virtual Account", "Zero-Custody", "webhook", "1133", "Master Merchant", "Tingee", "NAPAS"]) {
      expect(text).not.toContain(banned)
    }
    expect(text).not.toMatch(/\bVA\b/)
  })

  it("renders flat bank selector without Tingee InfoTip in Safe Mode (DOS/Give#880)", async () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "")
    vi.stubEnv("TINGEE_MERCHANT_ID", "")

    const { doc } = await render()
    const select = doc.querySelector("select#bank_bin")
    expect(select).not.toBeNull()
    expect(select?.getAttribute("aria-describedby")).toBeNull()
    expect(select?.querySelectorAll("optgroup")).toHaveLength(0)

    const bankOptions = [...(select?.querySelectorAll("option") ?? [])].filter(
      (opt) => (opt.getAttribute("value") ?? "") !== ""
    )
    expect(bankOptions).toHaveLength(BANKS.length)
    expect(bankOptions.map((opt) => opt.getAttribute("value"))).toEqual(BANKS.map((bank) => bank.bin))
    expect(bankOptions.some((opt) => (opt.textContent ?? "").includes("chỉ TK cá nhân"))).toBe(false)
    expect(doc.querySelector("#bank_bin_info")).toBeNull()
  })

  it("groups /quan-ly/tai-khoan bank selector into 3 optgroups with dynamic personal-only hints and InfoTip in 15-bank Production config (DOS/Give#880)", async () => {
    const all15Bins = TINGEE_BANKS.filter((bank) => isTingeeLinkableBankBin(bank.bankBin)).map((bank) => bank.bankBin)
    vi.stubEnv("TINGEE_CLIENT_ID", "client-prod-15")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-prod-15")
    vi.stubEnv("TINGEE_MERCHANT_ID", "1042")
    vi.stubEnv("TINGEE_ENABLED_BANKS", all15Bins.join(","))

    const { doc } = await render()
    const select = doc.querySelector("select#bank_bin")
    expect(select).not.toBeNull()
    expect(select?.getAttribute("aria-describedby")).toBe("bank_bin_info")

    const optgroups = [...(select?.querySelectorAll("optgroup") ?? [])]
    expect(optgroups.map((group) => group.getAttribute("label"))).toEqual([
      "Hỗ trợ báo tiền tự động · kết nối trực tiếp",
      "Hỗ trợ báo tiền tự động · qua số nhận riêng",
      "Cập nhật qua sao kê · các ngân hàng khác",
    ])

    const [realGroup, vaGroup, statementGroup] = optgroups
    const realBins = [...realGroup.querySelectorAll("option")].map((opt) => opt.getAttribute("value"))
    const vaOptions = [...vaGroup.querySelectorAll("option")]
    const statementBins = [...statementGroup.querySelectorAll("option")].map((opt) => opt.getAttribute("value"))

    expect(realBins).toEqual(["970416", "970423", "970430", "970446"])
    expect(vaOptions).toHaveLength(11)
    expect(statementBins).toHaveLength(BANKS.length - 15)
    expect(statementBins).toContain("970407") // Techcombank
    expect(statementBins).toContain("970415") // VietinBank

    // Exact partition across all rendered bank options
    const allBankOptions = [...(select?.querySelectorAll("option") ?? [])].filter(
      (opt) => (opt.getAttribute("value") ?? "") !== ""
    )
    expect(allBankOptions).toHaveLength(BANKS.length)
    expect(new Set(allBankOptions.map((opt) => opt.getAttribute("value"))).size).toBe(BANKS.length)

    // Personal-only annotations strictly on Vietcombank (970436) and VPBank (970432)
    const annotatedBins = allBankOptions
      .filter((opt) => (opt.textContent ?? "").includes("(chỉ TK cá nhân)"))
      .map((opt) => opt.getAttribute("value"))
    expect(new Set(annotatedBins)).toEqual(new Set(["970436", "970432"]))

    // Progressive-disclosure InfoTip popover explains all 3 modes in plain natural Vietnamese
    const infoPopover = doc.querySelector("#bank_bin_info")
    expect(infoPopover).not.toBeNull()
    const infoText = infoPopover?.textContent ?? ""
    expect(infoText).toContain("kết nối trực tiếp")
    expect(infoText).toContain("số nhận riêng")
    expect(infoText).toContain("Give không giữ tiền")
    expect(infoText).toContain("sao kê ngân hàng")
    expect(infoText).toContain("Vietcombank và VPBank")
    for (const banned of [
      "webhook",
      "Master Merchant",
      "sub-merchant",
      "BIN",
      "Virtual Account",
      "Zero-Custody",
      "1133",
      "NAPAS",
      "Tingee",
      "<60 giây",
      "đối soát",
    ]) {
      expect(infoText).not.toContain(banned)
    }
    expect(infoText).not.toMatch(/\bVA\b/)
  })

  it("renders 2 optgroups without an empty VA group in 1-bank ACB pilot mode (DOS/Give#880)", async () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "client-pilot")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-pilot")
    vi.stubEnv("TINGEE_MERCHANT_ID", "1042")
    vi.stubEnv("TINGEE_ENABLED_BANKS", "")

    const { doc } = await render()
    const select = doc.querySelector("select#bank_bin")
    expect(select).not.toBeNull()
    expect(select?.getAttribute("aria-describedby")).toBe("bank_bin_info")

    const optgroups = [...(select?.querySelectorAll("optgroup") ?? [])]
    expect(optgroups.map((group) => group.getAttribute("label"))).toEqual([
      "Hỗ trợ báo tiền tự động · kết nối trực tiếp",
      "Cập nhật qua sao kê · các ngân hàng khác",
    ])
    expect([...optgroups[0].querySelectorAll("option")].map((opt) => opt.getAttribute("value"))).toEqual(["970416"])
    expect([...optgroups[1].querySelectorAll("option")]).toHaveLength(BANKS.length - 1)
    expect(doc.querySelector("#bank_bin_info")?.textContent ?? "").not.toContain("Vietcombank")
  })

  it("wires Safe-Mode-gated state-driven Next-Step card across 0, pending, ready-to-bind, and bound states (DOS/Give#915, DOS/Give#1033)", async () => {
    // 1. Safe Mode with 3 accounts (full workbench): calm bound summary, omits automatic-notification claims
    vi.stubEnv("TINGEE_CLIENT_ID", "")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "")
    vi.stubEnv("TINGEE_MERCHANT_ID", "")

    const safeRender = await render()
    const safeText = safeRender.doc.body.textContent ?? ""
    expect(state.dbServiceCalls).toBe(0)
    expect(safeText).toContain("Tài khoản đã sẵn sàng nhận ủng hộ")
    expect(safeText).not.toContain("<60 giây")
    expect(safeText).not.toContain("dưới 60 giây")
    expect(safeText).not.toContain("báo tiền tự động")
    expect(safeText).not.toContain("Báo tiền tự động")
    expect(safeText).not.toContain("NAPAS")
    expect(safeText).not.toContain("Tingee")
    expect(safeRender.doc.querySelector('a[href="/quan-ly/chien-dich"]')).not.toBeNull()

    // 2. Empty state (0 accounts): puts clean add-account form directly at top with zero KPI/filter/CSV clutter
    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "rpc:managed_campaigns") return { data: [] }
      if (call.target === "account_swap_requests") return { data: [] }
      return { data: [] }
    }
    const emptyRender = await render()
    const emptyText = emptyRender.doc.body.textContent ?? ""
    expect(emptyText).toContain("Khai báo tài khoản mới")
    expect(emptyText).toContain("Bước tiếp theo")
    expect(emptyRender.doc.querySelector("form select#bank_bin")).not.toBeNull()
    expect(emptyRender.doc.querySelector('a[href^="/quan-ly/tai-khoan/export"]')).toBeNull()
    expect(emptyRender.doc.querySelector('section[aria-label="Hồ sơ người tổ chức"]')).toBeNull()
    expect(emptyRender.doc.querySelector('nav[aria-label="Lọc theo trạng thái xác minh"]')).toBeNull()
    expect(emptyText).not.toContain("Bạn chưa khai báo tài khoản nào.")
    expect(emptyText).not.toContain("Yêu cầu đổi tài khoản")
    expect(emptyText).not.toContain("Quản lý nâng cao")
    expect(emptyRender.doc.querySelector('a[href="/tao-chien-dich"]')).toBeNull()

    // 3. Pending-verification state (1 account): Next-Step card highlights 10.000 đ + copyable RefCode
    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: [accountsFixture[2]] }
      if (call.target === "rpc:managed_campaigns") return { data: [] }
      if (call.target === "account_swap_requests") return { data: [] }
      return { data: [] }
    }
    const pendingRender = await render()
    const pendingCard = pendingRender.doc.querySelector('[aria-labelledby="readiness-checklist-heading"]')
    const pendingCardText = pendingCard?.textContent ?? ""
    expect(pendingCardText).toMatch(/10\.000\s₫/)
    expect(pendingCardText).toContain("GVVER003")
    expect(pendingCardText).toContain("Chờ tài chính duyệt")
    expect(
      Array.from(pendingCard?.querySelectorAll('button[type="button"]') ?? []).some((btn) =>
        btn.textContent?.includes("Sao chép")
      )
    ).toBe(true)

    // 4. Verified & ready to bind (1 account + draft campaign): 1-click "Gắn tài khoản vào chiến dịch" CTA jumps to #bind-account
    const all15Bins = TINGEE_BANKS.filter((bank) => isTingeeLinkableBankBin(bank.bankBin)).map((bank) => bank.bankBin)
    vi.stubEnv("TINGEE_CLIENT_ID", "client-915")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-915")
    vi.stubEnv("TINGEE_MERCHANT_ID", "1042")
    vi.stubEnv("TINGEE_ENABLED_BANKS", all15Bins.join(","))

    const tcbVerifiedUnbound = {
      ...accountsFixture[1],
      id: "44444444-4444-4444-8444-444444444915",
      bank_bin: "970407",
      account_number: "19030000915",
      bindings: [],
    }
    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: [tcbVerifiedUnbound] }
      if (call.target === "rpc:managed_campaigns") return { data: [campaignsFixture[1]] }
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "tingee_links") return { data: [] }
      return { data: [] }
    }
    const readyBindRender = await render()
    const bindJump = readyBindRender.doc.querySelector(
      '[aria-labelledby="readiness-checklist-heading"] a[href="#bind-account"]'
    )
    expect(bindJump).not.toBeNull()
    expect(bindJump?.textContent).toContain("Gắn tài khoản vào chiến dịch")
    expect(bindJump?.className).toContain("btn-primary")
    expect(readyBindRender.doc.querySelector("#bind-account")).not.toBeNull()

    // 5. Active & bound with eligible unlinked bank -> calm summary + optional "Bật báo tiền tự động" CTA
    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: [accountsFixture[0]] }
      if (call.target === "rpc:managed_campaigns") return { data: [campaignsFixture[0]] }
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "tingee_links") return { data: [] }
      return { data: [] }
    }
    const boundEligibleRender = await render()
    const boundCard = boundEligibleRender.doc.querySelector('[aria-labelledby="readiness-checklist-heading"]')
    expect(boundCard?.textContent ?? "").toContain("Tài khoản đã sẵn sàng nhận ủng hộ")
    const autoNotifyJump = boundCard?.querySelector('a[href="#auto-notify"]')
    expect(autoNotifyJump).not.toBeNull()
    expect(autoNotifyJump?.textContent).toContain("Bật báo tiền tự động")
    expect(boundEligibleRender.doc.querySelector("#auto-notify")).not.toBeNull()

    // 6. Active & bound with active link -> confirms active auto-notify without nested cards
    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: [accountsFixture[0]] }
      if (call.target === "rpc:managed_campaigns") return { data: [campaignsFixture[0]] }
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "tingee_links") {
        return {
          data: [
            {
              id: "77777777-7777-4777-8777-777777777915",
              receiving_account_id: ACC_1,
              bank_bin: "970436",
              account_number: "0011012345678",
              va_account_number: "VQR915000111",
              link_mode: "va",
              notifies_debit: false,
              status: "active",
              linked_at: "2026-12-18T08:00:00.000Z",
              unlinked_at: null,
              created_at: "2026-12-18T07:55:00.000Z",
            },
          ],
        }
      }
      return { data: [] }
    }

    const linkedRender = await render()
    const linkedText = linkedRender.doc.body.textContent ?? ""
    expect(state.dbServiceCalls).toBe(0)
    expect(linkedText).toContain("Đang bật báo tiền tự động")
    expect(linkedRender.doc.querySelector("#next-step-auto-notify-info")?.textContent ?? "").toContain(
      `${all15Bins.length} ngân hàng`
    )
    expect(linkedRender.doc.querySelector('a[href="/quan-ly/chien-dich"]')?.className ?? "").toContain("btn-primary")
    expect(linkedRender.doc.querySelector('a[href="/tao-chien-dich"]')?.className ?? "").toContain("btn-secondary")
    expect(linkedRender.doc.querySelector(".card .card")).toBeNull()
  })

  it("does not count active or pending Tingee links for bank BINs excluded from TINGEE_ENABLED_BANKS (DOS/Give#923)", async () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "client-923")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-923")
    vi.stubEnv("TINGEE_MERCHANT_ID", "1042")
    // Only ACB (970416) is runtime-enabled; VCB (970436) and MBBank (970422) are excluded.
    vi.stubEnv("TINGEE_ENABLED_BANKS", "970416")

    const excludedLinks = [
      {
        id: "77777777-7777-4777-8777-777777777921",
        receiving_account_id: ACC_1, // VCB 970436
        bank_bin: "970436",
        account_number: "0011012345678",
        va_account_number: "VQR923000111",
        link_mode: "va",
        notifies_debit: false,
        status: "active",
        linked_at: "2026-12-17T08:00:00.000Z",
        unlinked_at: null,
        created_at: "2026-12-17T07:55:00.000Z",
      },
      {
        id: "77777777-7777-4777-8777-777777777922",
        receiving_account_id: ACC_2, // MBBank 970422
        bank_bin: "970422",
        account_number: "998877665544",
        va_account_number: null,
        link_mode: "va",
        notifies_debit: false,
        status: "pending",
        linked_at: null,
        unlinked_at: null,
        created_at: "2026-12-17T08:05:00.000Z",
      },
    ]

    // 1. Only excluded-BIN linked accounts (active VCB + pending MBBank): Next-Step card falls back to statement summary.
    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: [accountsFixture[0], accountsFixture[1]] }
      if (call.target === "rpc:managed_campaigns") return { data: [campaignsFixture[0]] }
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "tingee_links") return { data: excludedLinks }
      return { data: [] }
    }

    const excludedOnly = await render()
    const excludedChecklistText =
      excludedOnly.doc.querySelector('[aria-labelledby="readiness-checklist-heading"]')?.textContent ?? ""
    expect(state.dbServiceCalls).toBe(0)
    expect(excludedChecklistText).toContain("tải sao kê ngân hàng")
    expect(excludedChecklistText).not.toContain("Đang bật báo tiền tự động")
    expect(excludedChecklistText).not.toContain("Bật báo tiền tự động")
    expect(excludedChecklistText).not.toContain("Hoàn tất báo tiền tự động")
    // Unlink controls remain accessible on the account cards themselves
    expect(excludedOnly.doc.body.textContent ?? "").toContain("Ngắt kết nối tự động")

    // 2. Adding an unlinked ACB (970416) verified account surfaces optional "Bật báo tiền tự động" instead of false active status.
    const acbUnlinked = {
      ...accountsFixture[1],
      id: "44444444-4444-4444-8444-444444444923",
      bank_bin: "970416",
      account_number: "923923923",
      bindings: [],
    }
    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: [accountsFixture[0], acbUnlinked] }
      if (call.target === "rpc:managed_campaigns") return { data: [campaignsFixture[0]] }
      if (call.target === "account_swap_requests") return { data: [] }
      if (call.target === "tingee_links") return { data: [excludedLinks[0]] }
      return { data: [] }
    }

    const mixedRender = await render()
    const mixedChecklistText =
      mixedRender.doc.querySelector('[aria-labelledby="readiness-checklist-heading"]')?.textContent ?? ""
    expect(mixedChecklistText).toContain("Bật báo tiền tự động")
    expect(mixedChecklistText).not.toContain("Đang bật báo tiền tự động")
  })

  it("renders progressive-disclosure first-account InfoTip cleanly in Safe Mode and 15-bank M2 config (DOS/Give#969, DOS/Give#1033)", async () => {
    // 1. Safe Mode: concise verification + statement copy, zero auto-notify / NAPAS / Tingee claims
    vi.stubEnv("TINGEE_CLIENT_ID", "")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "")
    vi.stubEnv("TINGEE_MERCHANT_ID", "")

    const safeRender = await render()
    expect(state.dbServiceCalls).toBe(0)
    const safeFormTip = safeRender.doc.querySelector("#register_account_next_steps_info")
    expect(safeFormTip?.getAttribute("data-slot")).toBe("infotip-popover")

    const safeTipText = safeFormTip?.textContent ?? ""
    expect(safeTipText).toMatch(/10\.000\s₫/)
    expect(safeTipText).toContain("sao kê ngân hàng")
    expect(safeTipText).not.toContain("60 giây")
    expect(safeTipText).not.toContain("<60")
    expect(safeTipText).not.toContain("15 ngân hàng")
    expect(safeTipText).not.toContain("Tingee")
    expect(safeTipText).not.toContain("NAPAS")
    expect(safeTipText).not.toContain("báo tiền tự động")
    expect(safeTipText).not.toMatch(/gộp/i)

    const safeFormLabel =
      safeRender.doc.querySelector('[popovertarget="register_account_next_steps_info"]')?.getAttribute("aria-label") ??
      ""
    expect(safeFormLabel.length).toBeGreaterThan(10)
    const safeIds = Array.from(safeRender.doc.querySelectorAll("[id]")).map((el) => el.id)
    expect(new Set(safeIds).size).toBe(safeIds.length)

    // 2. Full 15-bank M2 config: mentions dynamic 15-bank auto-notify count cleanly without NAPAS/<60s/VA jargon
    const all15Bins = TINGEE_BANKS.filter((bank) => isTingeeLinkableBankBin(bank.bankBin)).map((bank) => bank.bankBin)
    vi.stubEnv("TINGEE_CLIENT_ID", "client-969")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "secret-969")
    vi.stubEnv("TINGEE_MERCHANT_ID", "1042")
    vi.stubEnv("TINGEE_ENABLED_BANKS", all15Bins.join(","))

    const m2Render = await render()
    expect(state.dbServiceCalls).toBe(0)
    const m2FormTip = m2Render.doc.querySelector("#register_account_next_steps_info")?.textContent ?? ""
    expect(m2FormTip).toContain(`${all15Bins.length} ngân hàng`)
    expect(m2FormTip).toContain("báo tiền tự động")
    expect(m2FormTip).not.toContain("NAPAS")
    expect(m2FormTip).not.toContain("<60")
    expect(m2FormTip).not.toContain("Tingee")
    expect(m2FormTip).not.toMatch(/gộp/i)
    expect(m2FormTip).not.toMatch(/\bVA\b/)
    expect(m2Render.html).not.toMatch(
      /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/
    )
  })

  it("enforces progressive complexity threshold: hides enterprise chrome for 1–2 accounts and restores it for >= 3, active filters, or swaps (DOS/Give#1033)", async () => {
    vi.stubEnv("TINGEE_CLIENT_ID", "")
    vi.stubEnv("TINGEE_SECRET_TOKEN", "")
    vi.stubEnv("TINGEE_MERCHANT_ID", "")

    // 1. Simple mode: 2 accounts, no filters, no swaps
    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: [accountsFixture[0], accountsFixture[1]] }
      if (call.target === "rpc:managed_campaigns") return { data: [campaignsFixture[0], campaignsFixture[1]] }
      if (call.target === "account_swap_requests") return { data: [] }
      return { data: [] }
    }
    const simpleRender = await render()
    const simpleText = simpleRender.doc.body.textContent ?? ""

    // Header hides CSV audit export, keeps Tải sao kê
    const header = simpleRender.doc.querySelector("header")
    expect(header?.querySelector('a[href^="/quan-ly/tai-khoan/export"]')).toBeNull()
    expect(header?.querySelector('a[href="/quan-ly/sao-ke"]')).not.toBeNull()

    // Hides 4 KPI cards, monospace normalized legal name, 3-row filters, and empty SwapRequestsTracker
    expect(simpleRender.doc.querySelector('section[aria-label="Hồ sơ người tổ chức"]')).toBeNull()
    expect(simpleText).not.toContain("Tên pháp lý chuẩn hóa")
    expect(simpleRender.doc.querySelector('nav[aria-label="Lọc theo trạng thái xác minh"]')).toBeNull()
    expect(simpleRender.doc.querySelector('nav[aria-label="Lọc theo trạng thái gắn chiến dịch"]')).toBeNull()
    expect(simpleRender.doc.querySelector("#swap-requests-heading")).toBeNull()

    // Quiet <details> "Quản lý nâng cao" preserves CSV export + swap history note
    const advancedDetails = Array.from(simpleRender.doc.querySelectorAll("details")).find((el) =>
      el.querySelector("summary")?.textContent?.includes("Quản lý nâng cao")
    )
    expect(advancedDetails).toBeDefined()
    expect(advancedDetails?.hasAttribute("open")).toBe(false)
    expect(advancedDetails?.querySelector('a[href="/quan-ly/tai-khoan/export"]')?.textContent).toContain(
      "Tải CSV kiểm toán"
    )
    expect(advancedDetails?.textContent).toContain("Lịch sử đổi tài khoản (0)")

    // Clean plain-Vietnamese copy with zero duplicate DOM IDs and zero nested cards
    expect(simpleText).not.toContain("(Tingee)")
    expect(simpleText).not.toContain("NAPAS")
    expect(simpleText).not.toContain("đối soát tự động")
    expect(simpleRender.doc.querySelector(".card .card")).toBeNull()
    const simpleIds = Array.from(simpleRender.doc.querySelectorAll("[id]")).map((el) => el.id)
    expect(new Set(simpleIds).size).toBe(simpleIds.length)

    // 2. Active filter on 2 accounts automatically unlocks full workbench
    const filteredTwoRender = await render({ status: "verified" })
    expect(filteredTwoRender.doc.querySelector('section[aria-label="Hồ sơ người tổ chức"]')).not.toBeNull()
    expect(filteredTwoRender.doc.querySelector('nav[aria-label="Lọc theo trạng thái xác minh"]')).not.toBeNull()
    expect(filteredTwoRender.doc.querySelector("#swap-requests-heading")).not.toBeNull()
    expect(filteredTwoRender.doc.querySelector("header")?.textContent).toContain("Tải CSV đang lọc")

    // 3. Existing swap on 1 account automatically unlocks full workbench
    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: [accountsFixture[0]] }
      if (call.target === "rpc:managed_campaigns") return { data: [campaignsFixture[0]] }
      if (call.target === "account_swap_requests") return { data: [swapsFixture[0]] }
      return { data: [] }
    }
    const swapOneRender = await render()
    expect(swapOneRender.doc.querySelector('section[aria-label="Hồ sơ người tổ chức"]')).not.toBeNull()
    expect(swapOneRender.doc.querySelector('nav[aria-label="Lọc theo trạng thái xác minh"]')).not.toBeNull()
    expect(swapOneRender.doc.querySelector("#swap-requests-heading")?.textContent).toContain(
      "Yêu cầu đổi tài khoản (1)"
    )
    expect(swapOneRender.doc.querySelector("header")?.textContent).toContain("Tải CSV kiểm toán")

    // 4. Blocked bound account (e.g. organizer verification reset while account is bound) never shows green "sẵn sàng" card
    state.handler = (call) => {
      if (call.target === "organizers") return { data: { ...organizer, verification_status: "pending" } }
      if (call.target === "receiving_accounts") return { data: [accountsFixture[0]] }
      if (call.target === "rpc:managed_campaigns") return { data: [campaignsFixture[0]] }
      if (call.target === "account_swap_requests") return { data: [] }
      return { data: [] }
    }
    const blockedBoundRender = await render()
    const blockedCardText =
      blockedBoundRender.doc.querySelector('[aria-labelledby="readiness-checklist-heading"]')?.textContent ?? ""
    expect(blockedCardText).toContain("Chờ xác minh hồ sơ")
    expect(blockedCardText).not.toContain("Tài khoản đã sẵn sàng nhận ủng hộ")
  })

  it("replaces account_kind radios with 1 optional plain-Vietnamese checkbox and concise form intro InfoTip (DOS/Give#1028)", async () => {
    const { doc, html } = await render()

    // Zero account_kind radios remain
    expect(doc.querySelectorAll('input[type="radio"][name="account_kind"]')).toHaveLength(0)

    // Exactly 1 optional checkbox submitting "transparent_charity" when checked (unchecked -> "standard" in registerAccount)
    const checkboxes = doc.querySelectorAll('input[type="checkbox"][name="account_kind"]')
    expect(checkboxes).toHaveLength(1)
    const checkbox = checkboxes[0]
    expect(checkbox?.getAttribute("id")).toBe("account_kind")
    expect(checkbox?.getAttribute("value")).toBe("transparent_charity")
    expect(checkbox?.hasAttribute("required")).toBe(false)
    expect(checkbox?.hasAttribute("checked")).toBe(false)

    const label = doc.querySelector('label[for="account_kind"]')
    expect(label).not.toBeNull()
    expect(label?.className).toContain("min-h-11")
    expect(label?.textContent).toContain(
      "Đây là tài khoản thiện nguyện mở riêng có sao kê công khai từ ngân hàng (VD: tài khoản 4 số MB)"
    )

    // Concise 1-line intro + progressive-disclosure InfoTip above the form
    const section = doc.querySelector('section[aria-labelledby="new-account-heading"]')
    expect(section?.querySelector("p")?.textContent).toBe(
      "Dùng tài khoản ngân hàng đứng tên bạn, tách riêng khỏi tài khoản chi tiêu cá nhân."
    )
    const separateInfo = doc.querySelector("#new_account_separate_info")
    expect(separateInfo?.getAttribute("data-slot")).toBe("infotip-popover")
    expect(separateInfo?.textContent).toContain("thiên tai, dịch bệnh")
    const triggerLabel =
      doc.querySelector('[popovertarget="new_account_separate_info"]')?.getAttribute("aria-label") ?? ""
    expect(triggerLabel.length).toBeGreaterThan(10)

    const ids = Array.from(doc.querySelectorAll("[id]")).map((el) => el.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(html).not.toMatch(/\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/)
  })

  it("renders 1-tap min-h-11 print:hidden bank account and verification_code CopyButtons with masked global toasts while guarding blank values (DOS/Give#1272, DOS/Give#1282)", async () => {
    const { doc, html } = await render()
    expect(state.dbServiceCalls).toBe(0)

    const copyButtons = Array.from(doc.querySelectorAll('button[type="button"]')).filter((btn) =>
      btn.textContent?.includes("Sao chép")
    )

    // Each declared account card exposes a disambiguated min-h-11 print:hidden bank account CopyButton
    const expectedLabels = [
      "số tài khoản Vietcombank 0011012345678",
      "số tài khoản MBBank 998877665544",
      "số tài khoản ACB 88881234",
    ]
    for (const expected of expectedLabels) {
      const btn = copyButtons.find((el) => el.textContent?.includes(expected))
      expect(btn, `missing CopyButton for ${expected}`).toBeDefined()
      expect(btn?.className).toContain("min-h-11")
      expect(btn?.className).toContain("print:hidden")
    }

    // AccountLifecycleWorkbench verification_code CopyButton also carries explicit min-h-11 print:hidden
    const cardCodeCopyBtn = copyButtons.find((el) => el.textContent?.includes("nội dung chuyển khoản xác minh"))
    expect(cardCodeCopyBtn).toBeDefined()
    expect(cardCodeCopyBtn?.className).toContain("min-h-11")
    expect(cardCodeCopyBtn?.className).toContain("print:hidden")

    // Clicking AccountLifecycleWorkbench bank account CopyButton copies the exact trimmed full number to clipboard
    // while global Toast receives ONLY the masked label on both success and failure paths (never full number),
    // including 4-digit charity accounts.
    const prevActEnv = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const writeText = vi.fn(async () => undefined)
    const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard")
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
    const host = document.createElement("div")
    document.body.append(host)
    const root = createRoot(host)
    try {
      clearToasts()
      const interactiveAccounts: WorkbenchAccountRecord[] = [
        {
          ...(accountsFixture[2] as WorkbenchAccountRecord),
          id: "44444444-4444-4444-8444-444444444981",
          bank_bin: "970436",
          account_number: "  0011012345678  ",
        },
        {
          ...(accountsFixture[2] as WorkbenchAccountRecord),
          id: "44444444-4444-4444-8444-444444444982",
          bank_bin: "970422",
          account_number: "2022",
        },
      ]
      const workbenchItems = buildAccountWorkbenchItems(
        interactiveAccounts,
        organizer as WorkbenchOrganizer,
        new Map(),
        []
      )
      const workbenchSummary = summarizeAccountsWorkbench(workbenchItems, [])
      act(() => {
        root.render(
          createElement(AccountLifecycleWorkbench, {
            items: workbenchItems,
            filteredItems: workbenchItems,
            swaps: [],
            summary: workbenchSummary,
            filters: { status: "all", binding: "all", bank: "all" },
            bindChoices: [],
            showFullWorkbench: false,
          })
        )
      })

      const vcbBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('button[type="button"]')).find((btn) =>
        btn.textContent?.includes("số tài khoản Vietcombank 0011012345678")
      )
      expect(vcbBtn).toBeDefined()
      await act(async () => {
        vcbBtn!.click()
      })
      expect(writeText).toHaveBeenCalledWith("0011012345678")
      const successToast = getToastsSnapshot().at(-1)
      expect(successToast).toMatchObject({
        title: "Đã sao chép số tài khoản Vietcombank (****5678)",
        tone: "success",
      })
      expect(successToast?.title).not.toContain("0011012345678")

      clearToasts()
      writeText.mockRejectedValueOnce(new Error("Clipboard denied"))
      await act(async () => {
        vcbBtn!.click()
      })
      const dangerToast = getToastsSnapshot().at(-1)
      expect(dangerToast).toMatchObject({
        title: "Không sao chép được số tài khoản Vietcombank (****5678)",
        tone: "danger",
      })
      expect(dangerToast?.title).not.toContain("0011012345678")

      // 4-digit charity account must NEVER leak its full number into global Toast
      clearToasts()
      writeText.mockClear()
      const mb4Btn = Array.from(host.querySelectorAll<HTMLButtonElement>('button[type="button"]')).find((btn) =>
        btn.textContent?.includes("số tài khoản MBBank 2022")
      )
      expect(mb4Btn).toBeDefined()
      await act(async () => {
        mb4Btn!.click()
      })
      expect(writeText).toHaveBeenCalledWith("2022")
      expect(getToastsSnapshot().at(-1)).toMatchObject({
        title: "Đã sao chép số tài khoản MBBank",
        tone: "success",
      })
      expect(getToastsSnapshot().at(-1)?.title).not.toContain("2022")

      clearToasts()
      writeText.mockRejectedValueOnce(new Error("Clipboard denied"))
      await act(async () => {
        mb4Btn!.click()
      })
      expect(getToastsSnapshot().at(-1)).toMatchObject({
        title: "Không sao chép được số tài khoản MBBank",
        tone: "danger",
      })
      expect(getToastsSnapshot().at(-1)?.title).not.toContain("2022")
    } finally {
      act(() => root.unmount())
      host.remove()
      clearToasts()
      if (originalClipboardDescriptor) {
        Object.defineProperty(navigator, "clipboard", originalClipboardDescriptor)
      } else {
        Reflect.deleteProperty(navigator, "clipboard")
      }
      ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = prevActEnv
    }

    // Blank / whitespace-only account_number omits bank account CopyButton cleanly
    const blankAccount = {
      ...accountsFixture[2],
      id: "44444444-4444-4444-8444-444444444999",
      account_number: "   ",
      verification_code: "GVBLANK1",
    }
    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: [blankAccount] }
      if (call.target === "rpc:managed_campaigns") return { data: [] }
      if (call.target === "account_swap_requests") return { data: [] }
      return { data: [] }
    }
    const blankRender = await render()
    const blankButtons = Array.from(blankRender.doc.querySelectorAll('button[type="button"]'))
    expect(blankButtons.some((btn) => btn.textContent?.includes("số tài khoản"))).toBe(false)
    expect(blankRender.doc.body.textContent ?? "").not.toContain("ACB ·")
    // Verification code CopyButton still renders on both readiness card and account card with min-h-11 print:hidden
    const blankCodeButtons = blankButtons.filter((btn) => btn.textContent?.includes("nội dung chuyển khoản xác minh"))
    expect(blankCodeButtons).toHaveLength(2)
    for (const btn of blankCodeButtons) {
      expect(btn.className).toContain("min-h-11")
      expect(btn.className).toContain("print:hidden")
    }

    // Pending single-account state renders BOTH bank account CopyButton and verification code CopyButton on top readiness card
    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: [accountsFixture[2]] }
      if (call.target === "rpc:managed_campaigns") return { data: [] }
      if (call.target === "account_swap_requests") return { data: [] }
      return { data: [] }
    }
    const pendingRender = await render()
    const readinessCard = pendingRender.doc.querySelector('[aria-labelledby="readiness-checklist-heading"]')
    const readinessButtons = Array.from(readinessCard?.querySelectorAll('button[type="button"]') ?? [])
    const pendingBankCopy = readinessButtons.find((btn) => btn.textContent?.includes("số tài khoản ACB 88881234"))
    const pendingCodeCopy = readinessButtons.find((btn) => btn.textContent?.includes("nội dung chuyển khoản xác minh"))
    expect(pendingBankCopy).toBeDefined()
    expect(pendingBankCopy?.className).toContain("min-h-11")
    expect(pendingBankCopy?.className).toContain("print:hidden")
    expect(pendingCodeCopy).toBeDefined()
    expect(pendingCodeCopy?.className).toContain("min-h-11")
    expect(pendingCodeCopy?.className).toContain("print:hidden")
    for (const renderedHtml of [html, blankRender.html, pendingRender.html]) {
      expect(renderedHtml).not.toMatch(
        /\b(?:bg|text|border)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange)-/
      )
    }
  })

  it("emits static route-scoped A4 @page print CSS with MePage sidebar hiding, card break protection, and print:hidden header/form/filter controls across full, simple, empty, and no-organizer states (DOS/Give#1313)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    // 1. Populated full workbench (3 accounts + swaps + active filter)
    const { html, doc } = await render({ status: "verified" })
    expect(state.dbServiceCalls).toBe(0)

    const root = doc.querySelector("[data-receiving-accounts-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-receiving-accounts-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-receiving-accounts-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(
      ".container-page:has([data-receiving-accounts-root]) > div:not(:has([data-receiving-accounts-root]))"
    )
    expect(css).toContain('[data-receiving-accounts-root] > header > p:has(> a[href^="/quan-ly/"])')
    expect(css).toContain('[data-receiving-accounts-root] div:has(> nav[aria-label^="Lọc theo"])')
    expect(css).toContain(
      '[data-receiving-accounts-root] section[aria-labelledby="accounts-heading"] div:has(> select)'
    )
    expect(css).toContain('[data-receiving-accounts-root] section[aria-labelledby="accounts-heading"] a.btn-secondary')
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).toContain('[data-receiving-accounts-root] section[aria-labelledby="accounts-heading"] > ul > li')
    expect(css).toContain('[data-receiving-accounts-root] section[aria-labelledby="swap-requests-heading"] > ul > li')
    expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)

    // Header actions wrapper & register-account form section carry print:hidden
    const exportAnchor = doc.querySelector('header a[href^="/quan-ly/tai-khoan/export"]')
    expect(exportAnchor?.parentElement?.className).toContain("print:hidden")
    expect(doc.querySelector('section[aria-labelledby="new-account-heading"]')?.className).toContain("print:hidden")

    // Existing print:hidden CopyButtons remain intact
    const copyButtons = Array.from(doc.querySelectorAll('button[type="button"]')).filter((btn) =>
      btn.textContent?.includes("Sao chép")
    )
    expect(copyButtons.length).toBeGreaterThan(0)
    for (const btn of copyButtons) {
      expect(btn.className).toContain("print:hidden")
    }

    // 2. Simple mode (1 account, no swaps): header Tải sao kê link carries print:hidden
    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: [accountsFixture[0]] }
      if (call.target === "rpc:managed_campaigns") return { data: [campaignsFixture[0]] }
      if (call.target === "account_swap_requests") return { data: [] }
      return { data: [] }
    }
    const simpleRender = await render()
    expect(simpleRender.doc.querySelector('header a[href="/quan-ly/sao-ke"]')?.className).toContain("print:hidden")
    expect(simpleRender.doc.querySelector('section[aria-labelledby="new-account-heading"]')?.className).toContain(
      "print:hidden"
    )

    // 3. No-organizer empty state also wraps in [data-receiving-accounts-root] and emits static A4 @page print CSS
    state.handler = (call) => (call.target === "organizers" ? { data: null } : { data: [] })
    const noOrgRender = await render()
    expect(noOrgRender.doc.querySelector("[data-receiving-accounts-root]")).not.toBeNull()
    expect(noOrgRender.doc.querySelector("style[data-receiving-accounts-print-css]")?.textContent ?? "").toContain(
      "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }"
    )
    expect(noOrgRender.doc.querySelector('a[href="/tao-chien-dich"]')?.className).toContain("print:hidden")

    for (const renderedHtml of [html, simpleRender.html, noOrgRender.html]) {
      expect(renderedHtml).not.toMatch(RAW_PALETTE_CLASS)
    }
    expect(state.dbServiceCalls).toBe(0)
  })

  it("mounts the 1-tap 'In / Lưu PDF' PrintAccountsButton in PageHeader for full and simple modes only (DOS/Give#1690)", async () => {
    const mockAccounts = (accounts: typeof accountsFixture) => {
      state.handler = (call) => {
        if (call.target === "organizers") return { data: organizer }
        if (call.target === "receiving_accounts") return { data: accounts }
        if (call.target === "rpc:managed_campaigns") return { data: [campaignsFixture[0]] }
        return { data: [] }
      }
    }
    const findPrintButtons = (doc: Awaited<ReturnType<typeof render>>["doc"]) =>
      Array.from(doc.querySelectorAll("button")).filter((btn) => btn.textContent?.includes("In / Lưu PDF"))

    for (const [accounts, hasHeaderExport] of [
      [accountsFixture, true],
      [[accountsFixture[0]], false],
    ] as const) {
      mockAccounts([...accounts])
      const { doc } = await render()
      const header = doc.querySelector("[data-receiving-accounts-root] > header")
      expect(header?.querySelector('a[href^="/quan-ly/tai-khoan/export"]') !== null).toBe(hasHeaderExport)
      expect(header?.querySelector('a[href="/quan-ly/sao-ke"]')).not.toBeNull()

      const buttons = findPrintButtons(doc)
      expect(buttons).toHaveLength(1)
      const printBtn = buttons[0]
      expect(header?.contains(printBtn)).toBe(true)
      expect(printBtn.getAttribute("type")).toBe("button")
      expect(printBtn.className).toContain("btn-secondary")
      expect(printBtn.className).toContain("min-h-11")
      expect(printBtn.className).toContain("print:hidden")
      expect(printBtn.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true")
    }

    // Nothing to print yet: no accounts (with or without a filter in the URL), and no organizer profile
    mockAccounts([])
    expect(findPrintButtons((await render()).doc)).toHaveLength(0)
    expect(findPrintButtons((await render({ status: "verified" })).doc)).toHaveLength(0)
    state.handler = (call) => (call.target === "organizers" ? { data: null } : { data: [] })
    expect(findPrintButtons((await render()).doc)).toHaveLength(0)
  })

  it("renders a print-only active-filters summary with filtered/total count and closed-details print hints (DOS/Give#1698)", async () => {
    const filtered = await render({ status: "verified", binding: "bound", bank: "970436" })
    const summaryEl = filtered.doc.querySelector("p[data-print-active-filters]")
    expect(summaryEl).not.toBeNull()
    expect(summaryEl?.className).toContain("hidden")
    expect(summaryEl?.className).toContain("print:block")
    expect(summaryEl?.textContent).toBe(
      "Đang lọc (3): Xác minh: Đã xác minh · Gắn kết: Đang gắn chiến dịch · Ngân hàng: Vietcombank (1/3 tài khoản)"
    )
    expect(summaryEl?.textContent).not.toContain("\u2014")

    const unfiltered = await render()
    expect(unfiltered.doc.querySelector("p[data-print-active-filters]")).toBeNull()
    expect(unfiltered.doc.querySelector("[data-closed-details-print-note]")).not.toBeNull()
    expect(unfiltered.doc.querySelector("style[data-receiving-accounts-print-css]")?.textContent ?? "").toContain(
      "details[open] > summary [data-closed-details-print-note]"
    )
  })

  it("wraps multi-word account lifecycle, swap, readiness, and first-time badges inside min-w-0 containers (DOS/Give#1359)", async () => {
    const assertWrappedSmBadge = (
      badge: { className: string; parentElement?: { className: string } | null } | undefined | null,
      label: string
    ) => {
      expect(badge, `missing badge "${label}"`).toBeDefined()
      expect(badge, `null badge "${label}"`).not.toBeNull()
      const classes = badge!.className.split(/\s+/)
      expect(classes).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(classes).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    }

    const { doc } = await render()
    const badges = Array.from(doc.querySelectorAll("span.rounded.font-semibold"))
    const swapCountBadge = badges.find((el) => el.textContent?.includes("yêu cầu đổi chờ duyệt"))
    assertWrappedSmBadge(swapCountBadge, "yêu cầu đổi chờ duyệt")

    const swapSection = doc.querySelector('section[aria-labelledby="swap-requests-heading"]')!
    const swapStatusBadge = Array.from(swapSection.querySelectorAll("span.rounded.font-semibold")).find(
      (el) => el.textContent?.trim() === "Chờ tài chính duyệt"
    )
    assertWrappedSmBadge(swapStatusBadge, "Chờ tài chính duyệt")

    // Zero-account first-time state wraps "Bước tiếp theo" inside a min-w-0 row
    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: [] }
      if (call.target === "rpc:managed_campaigns") return { data: [] }
      if (call.target === "account_swap_requests") return { data: [] }
      return { data: [] }
    }
    const zeroRender = await render()
    const nextStepBadge = Array.from(zeroRender.doc.querySelectorAll("span.rounded.font-semibold")).find(
      (el) => el.textContent?.trim() === "Bước tiếp theo"
    )
    assertWrappedSmBadge(nextStepBadge, "Bước tiếp theo")

    // Simple mode (1 account, no swaps): advanced Decree 93 badge wraps cleanly
    state.handler = (call) => {
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "receiving_accounts") return { data: [accountsFixture[0]] }
      if (call.target === "rpc:managed_campaigns") return { data: [campaignsFixture[0]] }
      if (call.target === "account_swap_requests") return { data: [] }
      return { data: [] }
    }
    const simpleRender = await render()
    const decreeBadge = Array.from(simpleRender.doc.querySelectorAll("span.rounded.font-semibold")).find((el) =>
      el.textContent?.includes("mục đạt")
    )
    assertWrappedSmBadge(decreeBadge, "mục đạt")
  })
})
