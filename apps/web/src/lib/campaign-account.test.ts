import { describe, expect, it } from "vitest"

import { fakeDb, op, type Call } from "@/test/fake-db"

import {
  accountChoices,
  boundAccountOf,
  canPickAccount,
  checkSubmitAccount,
  openingBlock,
  loadEditorAccounts,
  SUBMIT_NO_ACCOUNT,
  submitAccountProblem,
  submitUnusableAccount,
} from "./campaign-account"
import type { Db } from "./campaigns"
import type { ReceivingAccount } from "./receiving-accounts"

const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const OTHER = "44444444-4444-4444-8444-444444444444"
const organizer = { legal_name: "Nguyễn Thị Đào", verification_status: "verified" as const }

function account(id: string, overrides: Partial<ReceivingAccount> = {}): ReceivingAccount {
  return {
    id,
    owner_user_id: "11111111-1111-4111-8111-111111111111",
    channel: "statement_import",
    bank_bin: "970436",
    account_number: "0011012345678",
    account_name: "NGUYEN THI DAO",
    account_kind: "standard",
    public_statement_url: null,
    verification_status: "verified",
    verification_code: "GIVEV123",
    review_note: null,
    verified_at: "2026-11-01T00:00:00Z",
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
    bindings: [],
    ...overrides,
  }
}

function bound(campaignId: string, released_at: string | null = null) {
  return [{ id: `b-${campaignId}`, campaign_id: campaignId, bound_at: "2026-11-01T00:00:00Z", released_at }]
}

describe("submitAccountProblem", () => {
  it("refuses a campaign with no bound account", () => {
    expect(submitAccountProblem(null, organizer)).toBe(SUBMIT_NO_ACCOUNT)
    expect(SUBMIT_NO_ACCOUNT).toContain("/quan-ly/tai-khoan")
  })

  it("refuses a bound account that is not verified or no longer matches the organizer", () => {
    expect(submitAccountProblem(account("a", { verification_status: "disabled" }), organizer)).toBe(
      submitUnusableAccount("Tài khoản chưa được xác minh.")
    )
    expect(submitAccountProblem(account("a"), { ...organizer, verification_status: "pending" })).toMatch(
      /^Chưa gửi duyệt được: tài khoản nhận tiền đang gắn không dùng được\. Hồ sơ người tổ chức/
    )
    expect(submitAccountProblem(account("a"), { ...organizer, legal_name: "Trần Văn B" })).toContain(
      "Tên chủ tài khoản không còn trùng"
    )
  })

  it("passes a verified account in the verified organizer's name", () => {
    expect(submitAccountProblem(account("a"), organizer)).toBeNull()
  })

  it("asks for a swap, not a release, when the unusable account holds money history (DOS/Give#77)", () => {
    const text = submitAccountProblem(account("a", { verification_status: "disabled" }), organizer, true)
    expect(text).toBe(submitUnusableAccount("Tài khoản chưa được xác minh.", true))
    // A back campaign has no swap: its organizer contacts Give (DOS/Give#85).
    const back = submitAccountProblem(account("a", { verification_status: "disabled" }), organizer, true, false)
    expect(back).toBe(submitUnusableAccount("Tài khoản chưa được xác minh.", true, false))
    expect(back).toContain("liên hệ đội ngũ Give")
    expect(back).not.toContain("đổi tài khoản")
    expect(text).toContain("yêu cầu đổi tài khoản")
    expect(text).not.toContain("Hãy nhả")
  })
})

describe("boundAccountOf", () => {
  it("finds the account whose active binding holds the campaign", () => {
    const accounts = [
      account("a", { bindings: bound(CAMPAIGN, "2026-11-01T01:00:00Z") }),
      account("b", { bindings: bound(OTHER) }),
      account("c", { bindings: bound(CAMPAIGN) }),
    ]
    expect(boundAccountOf(accounts, CAMPAIGN)?.id).toBe("c")
    expect(boundAccountOf(accounts.slice(0, 2), CAMPAIGN)).toBeNull()
  })
})

describe("accountChoices", () => {
  const refs = new Map([[OTHER, { title: "Quỹ khác" }]])

  it("lists usable accounts first and explains every other one", () => {
    const choices = accountChoices(
      [
        account("pending", { verification_status: "pending" }),
        account("elsewhere", { bindings: bound(OTHER) }),
        account("rejected", { verification_status: "rejected" }),
        account("free", { bindings: bound(OTHER, "2026-11-01T01:00:00Z") }),
      ],
      CAMPAIGN,
      organizer,
      refs
    )
    expect(choices.map((c) => [c.account.id, c.blockedReason])).toEqual([
      ["free", null],
      ["pending", "Tài khoản đang chờ xác minh."],
      [
        "elsewhere",
        'Tài khoản đang gắn với chiến dịch "Quỹ khác". Mỗi tài khoản chỉ gắn với một chiến dịch; nhả nó ở trang Tài khoản nhận tiền nếu trạng thái chiến dịch kia cho phép.',
      ],
      ["rejected", "Tài khoản không dùng được (bị từ chối hoặc đã khóa)."],
    ])
  })

  it("leaves out the account already bound to this campaign", () => {
    const choices = accountChoices([account("here", { bindings: bound(CAMPAIGN) })], CAMPAIGN, organizer, refs)
    expect(choices).toEqual([])
  })

  it("says a campaign elsewhere holds the account when its title is unknown", () => {
    const [choice] = accountChoices([account("x", { bindings: bound(OTHER) })], CAMPAIGN, organizer, new Map())
    expect(choice.blockedReason).toBe("Tài khoản đang gắn với một chiến dịch khác.")
  })

  it("blocks a verified account once the organizer's identity no longer matches it", () => {
    const [choice] = accountChoices([account("x")], CAMPAIGN, { ...organizer, legal_name: "Trần Văn B" }, refs)
    expect(choice.blockedReason).toContain("Tên chủ tài khoản không còn trùng")
  })
})

describe("loadEditorAccounts", () => {
  it("finds the bound account, titles accounts held elsewhere and blocks submission when unusable", async () => {
    const calls: Call[] = []
    const accounts = [
      account("here", { verification_status: "disabled", bindings: bound(CAMPAIGN) }),
      account("elsewhere", { bindings: bound(OTHER) }),
    ]
    const db = fakeDb((call) => {
      if (call.target === "receiving_accounts") return { data: accounts }
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "campaigns") return { data: [{ id: OTHER, slug: "khac", title: "Quỹ khác", status: "live" }] }
      return undefined
    }, calls)
    const view = await loadEditorAccounts(db as unknown as Db, "owner", CAMPAIGN, "draft", "give")
    expect(view.bound?.id).toBe("here")
    expect(view.boundUnusable).toBe("Tài khoản chưa được xác minh.")
    expect(view.submitBlocked).toBe(submitUnusableAccount("Tài khoản chưa được xác minh."))
    expect(view.choices.map((c) => c.account.id)).toEqual(["elsewhere"])
    expect(view.choices[0].blockedReason).toContain('"Quỹ khác"')
    // Only campaigns other than this one are looked up.
    expect(
      op(
        calls.find((c) => c.target === "campaigns"),
        "in"
      )
    ).toEqual(["id", [OTHER]])
  })

  it("lets a campaign with a usable bound account be submitted", async () => {
    const db = fakeDb((call) =>
      call.target === "receiving_accounts"
        ? { data: [account("here", { bindings: bound(CAMPAIGN) })] }
        : call.target === "organizers"
          ? { data: organizer }
          : undefined
    )
    const view = await loadEditorAccounts(db as unknown as Db, "owner", CAMPAIGN, "draft", "give")
    expect(view.submitBlocked).toBeNull()
    expect(view.choices).toEqual([])
    expect(view.boundHasTransactions).toBe(false)
  })

  it("reads whether the bound account recorded money and the campaign's swap requests", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "receiving_accounts")
        return { data: [account("here", { verification_status: "disabled", bindings: bound(CAMPAIGN) })] }
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "bank_transactions") return { data: [{ id: "t" }] }
      if (call.target === "account_swap_requests") return { data: [{ id: "s", status: "pending" }] }
      return undefined
    }, calls)
    const view = await loadEditorAccounts(db as unknown as Db, "owner", CAMPAIGN, "changes_requested", "give")
    expect(view.boundHasTransactions).toBe(true)
    expect(view.swaps.map((s) => s.id)).toEqual(["s"])
    expect(view.submitBlocked).toBe(submitUnusableAccount("Tài khoản chưa được xác minh.", true))
    expect(
      op(
        calls.find((c) => c.target === "bank_transactions"),
        "eq"
      )
    ).toEqual(["binding_id", `b-${CAMPAIGN}`])
    expect(
      op(
        calls.find((c) => c.target === "account_swap_requests"),
        "eq"
      )
    ).toEqual(["campaign_id", CAMPAIGN])
  })

  it("skips swap and transaction reads where neither early release nor swap applies", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "receiving_accounts") return { data: [account("here", { bindings: bound(CAMPAIGN) })] }
      if (call.target === "organizers") return { data: organizer }
      return undefined
    }, calls)
    await loadEditorAccounts(db as unknown as Db, "owner", CAMPAIGN, "in_review", "give")
    expect(calls.map((c) => c.target)).not.toContain("bank_transactions")
    expect(calls.map((c) => c.target)).not.toContain("account_swap_requests")
  })

  it("reads draft money history without reading swap requests, and blocks without offering a swap (DOS/Give#77)", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "receiving_accounts")
        return { data: [account("here", { verification_status: "disabled", bindings: bound(CAMPAIGN) })] }
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "bank_transactions") return { data: [{ id: "t" }] }
      return undefined
    }, calls)
    const view = await loadEditorAccounts(db as unknown as Db, "owner", CAMPAIGN, "draft", "give")
    expect(view.boundHasTransactions).toBe(true)
    expect(view.swaps).toEqual([])
    expect(calls.map((c) => c.target)).toContain("bank_transactions")
    expect(calls.map((c) => c.target)).not.toContain("account_swap_requests")
    expect(view.submitBlocked).toBe(submitUnusableAccount("Tài khoản chưa được xác minh.", true, false))
  })

  it("keeps the account section when the swap reads fail", async () => {
    const db = fakeDb((call) => {
      if (call.target === "receiving_accounts") return { data: [account("here", { bindings: bound(CAMPAIGN) })] }
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "bank_transactions" || call.target === "account_swap_requests")
        return { error: { code: "42P01", message: "relation does not exist" } }
      return undefined
    })
    const sentBack = await loadEditorAccounts(db as unknown as Db, "owner", CAMPAIGN, "changes_requested", "give")
    expect(sentBack.bound?.id).toBe("here")
    expect(sentBack.boundHasTransactions).toBe(true) // unknown history where swap exists: offer the swap, not a release
    expect(sentBack.swaps).toEqual([])

    const draft = await loadEditorAccounts(db as unknown as Db, "owner", CAMPAIGN, "draft", "give")
    expect(draft.boundHasTransactions).toBe(false) // no swap exists on draft: leave release visible
  })

  it("shows a back campaign's account and blocks its submission without one (DOS/Give#85)", async () => {
    const db = fakeDb((call) =>
      call.target === "receiving_accounts"
        ? { data: [account("spare")] }
        : call.target === "organizers"
          ? { data: organizer }
          : undefined
    )
    const view = await loadEditorAccounts(db as unknown as Db, "owner", CAMPAIGN, "draft", "back")
    expect(view.bound).toBeNull()
    expect(view.submitBlocked).toBe(SUBMIT_NO_ACCOUNT)
    expect(view.choices.map((c) => [c.account.id, c.blockedReason])).toEqual([["spare", null]])
  })

  it("reads swaps for a sent-back back campaign and points its money-history block to the #55/#92 swap", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "receiving_accounts")
        return { data: [account("here", { verification_status: "disabled", bindings: bound(CAMPAIGN) })] }
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "bank_transactions") return { data: [{ id: "t" }] }
      if (call.target === "account_swap_requests") return { data: [{ id: "s-back", status: "pending" }] }
      return undefined
    }, calls)
    const view = await loadEditorAccounts(db as unknown as Db, "owner", CAMPAIGN, "changes_requested", "back")
    expect(view.boundHasTransactions).toBe(true)
    expect(view.swaps.map((s) => s.id)).toEqual(["s-back"])
    expect(calls.map((c) => c.target)).toContain("account_swap_requests")
    expect(view.submitBlocked).toBe(submitUnusableAccount("Tài khoản chưa được xác minh.", true, true))
  })

  it("checks payments due and loads swaps for a succeeded back campaign (DOS/Give#92)", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "receiving_accounts") return { data: [account("here", { bindings: bound(CAMPAIGN) })] }
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "contributions") return { data: [{ id: "pledge-1" }] }
      if (call.target === "account_swap_requests") return { data: [{ id: "s-1", status: "pending" }] }
      return undefined
    }, calls)
    const view = await loadEditorAccounts(
      db as unknown as Db,
      "owner",
      CAMPAIGN,
      "succeeded",
      "back",
      "2026-11-10T00:00:00Z"
    )
    expect(view.hasPaymentsDue).toBe(true)
    expect(view.swaps.map((s) => s.id)).toEqual(["s-1"])
    expect(calls.find((c) => c.target === "contributions")?.ops).toContainEqual([
      "gt",
      "payment_due_at",
      "2026-11-10T00:00:00Z",
    ])
  })

  it("preserves pending and active display Tingee links on boundTingeeLink and fails closed on errors (DOS/Give#934)", async () => {
    const makeLink = (status: "active" | "pending" | "unlinked", id: string) => ({
      id,
      receiving_account_id: "here",
      bank_bin: "970416",
      account_number: "123456",
      va_account_number: "VQR963388001",
      link_mode: "real_account" as const,
      notifies_debit: false,
      status,
      linked_at: status === "active" ? "2026-12-17T08:00:00.000Z" : null,
      unlinked_at: status === "unlinked" ? "2026-12-17T09:00:00.000Z" : null,
      created_at: "2026-12-17T07:55:00.000Z",
    })

    // 1. Pending link is preserved so readiness UI can show pending confirmation status.
    const dbPending = fakeDb((call) => {
      if (call.target === "receiving_accounts") return { data: [account("here", { bindings: bound(CAMPAIGN) })] }
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "tingee_links") return { data: [makeLink("pending", "link-pending")] }
      return undefined
    })
    const pendingView = await loadEditorAccounts(dbPending as unknown as Db, "owner", CAMPAIGN, "draft", "give")
    expect(pendingView.boundTingeeLink?.status).toBe("pending")
    expect(pendingView.boundTingeeLink?.id).toBe("link-pending")

    // 2. Active link wins over pending via selectDisplayTingeeLinks priority.
    const dbActive = fakeDb((call) => {
      if (call.target === "receiving_accounts") return { data: [account("here", { bindings: bound(CAMPAIGN) })] }
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "tingee_links")
        return { data: [makeLink("pending", "link-pending"), makeLink("active", "link-active")] }
      return undefined
    })
    const activeView = await loadEditorAccounts(dbActive as unknown as Db, "owner", CAMPAIGN, "draft", "give")
    expect(activeView.boundTingeeLink?.status).toBe("active")
    expect(activeView.boundTingeeLink?.id).toBe("link-active")

    // 3. Unlinked rows and pre-migration/DB errors resolve to null cleanly.
    const dbUnlinked = fakeDb((call) => {
      if (call.target === "receiving_accounts") return { data: [account("here", { bindings: bound(CAMPAIGN) })] }
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "tingee_links") return { data: [makeLink("unlinked", "link-old")] }
      return undefined
    })
    const unlinkedView = await loadEditorAccounts(dbUnlinked as unknown as Db, "owner", CAMPAIGN, "draft", "give")
    expect(unlinkedView.boundTingeeLink).toBeNull()

    const dbError = fakeDb((call) => {
      if (call.target === "receiving_accounts") return { data: [account("here", { bindings: bound(CAMPAIGN) })] }
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "tingee_links") return { error: { code: "57014", message: "timeout" } }
      return undefined
    })
    const errorView = await loadEditorAccounts(dbError as unknown as Db, "owner", CAMPAIGN, "draft", "give")
    expect(errorView.boundTingeeLink).toBeNull()
  })
})

describe("canPickAccount", () => {
  it("offers the picker only while the campaign may take an account and has none", () => {
    expect(canPickAccount("draft", null)).toBe(true)
    expect(canPickAccount("changes_requested", null)).toBe(true)
    expect(canPickAccount("draft", account("a"))).toBe(false)
    expect(canPickAccount("cancelled", null)).toBe(false)
  })
})

describe("checkSubmitAccount", () => {
  const OWNER = "11111111-1111-4111-8111-111111111111"

  it("refuses a campaign with no active binding", async () => {
    const db = fakeDb((call) => {
      if (call.target === "account_bindings") return { data: [] }
      if (call.target === "organizers") return { data: organizer }
      return undefined
    })
    expect(await checkSubmitAccount(db as unknown as Db, CAMPAIGN, OWNER, "give", "draft")).toBe(SUBMIT_NO_ACCOUNT)
  })

  it("skips bank_transactions when the bound account is usable", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "account_bindings") return { data: [{ id: "b-1", receiving_account_id: "a" }] }
      if (call.target === "receiving_accounts") return { data: account("a") }
      if (call.target === "organizers") return { data: organizer }
      return undefined
    }, calls)
    expect(await checkSubmitAccount(db as unknown as Db, CAMPAIGN, OWNER, "give", "changes_requested")).toBeNull()
    expect(calls.map((c) => c.target)).not.toContain("bank_transactions")
  })

  it("points a sent-back give campaign to the finance-approved swap when its unusable account recorded a transaction (DOS/Give#77)", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "account_bindings") return { data: [{ id: "b-1", receiving_account_id: "a" }] }
      if (call.target === "receiving_accounts") return { data: account("a", { verification_status: "disabled" }) }
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "bank_transactions") return { data: [{ id: "tx-1" }] }
      return undefined
    }, calls)
    expect(await checkSubmitAccount(db as unknown as Db, CAMPAIGN, OWNER, "give", "changes_requested")).toBe(
      submitUnusableAccount("Tài khoản chưa được xác minh.", true, true)
    )
    expect(
      op(
        calls.find((c) => c.target === "bank_transactions"),
        "eq"
      )
    ).toEqual(["binding_id", "b-1"])
  })

  it("tells drafts with money history to contact Give, and sent-back back campaigns to swap (DOS/Give#77, #92)", async () => {
    const db = fakeDb((call) => {
      if (call.target === "account_bindings") return { data: [{ id: "b-1", receiving_account_id: "a" }] }
      if (call.target === "receiving_accounts") return { data: account("a", { verification_status: "disabled" }) }
      if (call.target === "organizers") return { data: organizer }
      if (call.target === "bank_transactions") return { data: [{ id: "tx-1" }] }
      return undefined
    })
    expect(await checkSubmitAccount(db as unknown as Db, CAMPAIGN, OWNER, "give", "draft")).toBe(
      submitUnusableAccount("Tài khoản chưa được xác minh.", true, false)
    )
    expect(await checkSubmitAccount(db as unknown as Db, CAMPAIGN, OWNER, "back", "draft")).toBe(
      submitUnusableAccount("Tài khoản chưa được xác minh.", true, false)
    )
    expect(await checkSubmitAccount(db as unknown as Db, CAMPAIGN, OWNER, "back", "changes_requested")).toBe(
      submitUnusableAccount("Tài khoản chưa được xác minh.", true, true)
    )
  })

  it("treats a binding to an account the organizer does not own as missing without checking transactions", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "account_bindings") return { data: [{ id: "b-1", receiving_account_id: "foreign" }] }
      if (call.target === "receiving_accounts")
        return { data: account("foreign", { owner_user_id: "99999999-9999-4999-8999-999999999999" }) }
      if (call.target === "organizers") return { data: organizer }
      return undefined
    }, calls)
    expect(await checkSubmitAccount(db as unknown as Db, CAMPAIGN, OWNER, "give", "changes_requested")).toBe(
      SUBMIT_NO_ACCOUNT
    )
    expect(calls.map((c) => c.target)).not.toContain("bank_transactions")
  })
})

describe("openingBlock", () => {
  it("says why an approved campaign cannot open, and nothing when usable or unknown", () => {
    expect(openingBlock({ bound: null, boundUnusable: null })).toBe("no_account")
    expect(openingBlock({ bound: account("a"), boundUnusable: "Tài khoản chưa được xác minh." })).toBe("unusable")
    expect(openingBlock({ bound: account("a"), boundUnusable: null })).toBeNull()
    expect(openingBlock(null)).toBeNull()
  })

  it("reports no_account when a data-defect binding points outside the organizer's own accounts (DOS/Give#77)", async () => {
    const db = fakeDb((call) => {
      // listMyAccounts filters by owner_user_id, so a foreign bound account is absent from the editor's list.
      if (call.target === "receiving_accounts") return { data: [account("own-free")] }
      if (call.target === "organizers") return { data: organizer }
      return undefined
    })
    const view = await loadEditorAccounts(db as unknown as Db, "owner", CAMPAIGN, "approved", "give")
    expect(view.bound).toBeNull()
    expect(openingBlock(view)).toBe("no_account")
  })
})
