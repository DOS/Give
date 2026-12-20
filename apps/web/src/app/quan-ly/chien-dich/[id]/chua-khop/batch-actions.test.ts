import { revalidatePath } from "next/cache"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { MAX_BATCH_MATCH_SIZE } from "@/lib/unmatched-candidates"
import { fakeDb, op, type Call, type Handler, type Result } from "@/test/fake-db"

const ORGANIZER = "11111111-1111-4111-8111-111111111111"
const CO_ORGANIZER = "44444444-4444-4444-8444-444444444444"
const OTHER_USER = "99999999-9999-4999-8999-999999999999"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"
const OTHER_CAMPAIGN = "22222222-2222-4222-8222-222222222299"
const ACCOUNT = "33333333-3333-4333-8333-333333333333"

const txId = (n: number) => `77777777-7777-4777-8777-${String(n).padStart(12, "0")}`
const contribId = (n: number) => `88888888-8888-4888-8888-${String(n).padStart(12, "0")}`

const TX_1 = txId(1)
const TX_2 = txId(2)
const TX_3 = txId(3)
const TX_4 = txId(4)
const CONTRIB_1 = contribId(1)
const CONTRIB_2 = contribId(2)
const CONTRIB_3 = contribId(3)
const CONTRIB_4 = contribId(4)

const state = vi.hoisted(() => ({
  session: {
    user: { id: "11111111-1111-4111-8111-111111111111", email: "To.Chuc@Example.vn", name: null },
    accessToken: "token",
  } as { user: { id: string; email: string | null; name: string | null }; accessToken: string } | null,
  campaign: {
    data: {
      id: "22222222-2222-4222-8222-222222222222",
      slug: "chau-be-abcde",
      organizer_id: "11111111-1111-4111-8111-111111111111",
    },
  } as Result,
  txById: {} as Record<string, Result>,
  contribById: {} as Record<string, Result>,
  ledger: [] as Result[],
  serviceHandler: (() => ({ data: { outcome: "matched" } })) as Handler,
  userCalls: [] as Call[],
  serviceCalls: [] as Call[],
}))

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/lib/auth/session", () => ({
  getSession: vi.fn(async () => state.session),
}))
vi.mock("@/lib/supabase", () => ({
  dbAs: () =>
    fakeDb((call) => {
      if (call.target === "rpc:managed_campaigns") return state.campaign
      if (call.target === "rpc:campaign_paid") return state.ledger.shift()
      if (call.target === "bank_transactions") {
        const idEq = call.ops.find(([name, col]) => name === "eq" && col === "id")
        const id = String(idEq?.[2] ?? "")
        return state.txById[id] ?? { data: null }
      }
      if (call.target === "contributions") {
        const idEq = call.ops.find(([name, col]) => name === "eq" && col === "id")
        const id = String(idEq?.[2] ?? "")
        return state.contribById[id] ?? { data: null }
      }
      return { data: null }
    }, state.userCalls),
  dbService: () => fakeDb((call) => state.serviceHandler(call), state.serviceCalls),
}))

const { batchMatchTransactions } = await import("./batch-actions")

/** formatVnd puts a no-break space before the đồng sign. */
const vnd = (text: string) => text.replace(/ ₫/g, "\u00a0₫")

function makeForm(pairs: unknown, confirmed: string | null = "true") {
  const formData = new FormData()
  if (pairs !== undefined) {
    formData.set("pairs", typeof pairs === "string" ? pairs : JSON.stringify(pairs))
  }
  if (confirmed !== null) {
    formData.set("confirmed", confirmed)
  }
  return formData
}

function makeTxRow(id: string, overrides: Record<string, unknown> = {}): Result {
  return {
    data: {
      id,
      campaign_id: CAMPAIGN,
      receiving_account_id: ACCOUNT,
      asset: "VND",
      amount: "200000",
      direction: "in",
      transaction_matches: null,
      inbound_explanations: null,
      own_in: null,
      returned_transfers: null,
      account: { owner_user_id: ORGANIZER },
      binding: { receiving_account_id: ACCOUNT },
      ...overrides,
    },
  }
}

function makeContributionRow(id: string, code: string, overrides: Record<string, unknown> = {}): Result {
  return {
    data: {
      id,
      reference_code: code,
      status: "awaiting_transfer",
      contributor_user_id: OTHER_USER,
      guest_email: null,
      ...overrides,
    },
  }
}

const BEFORE = { received_amount: 500_000, unmatched_amount: 500_000, other_amount: 0, paid_amount: 1_000_000 }
const AFTER = { received_amount: 1_000_000, unmatched_amount: 0, other_amount: 0, paid_amount: 1_000_000 }

beforeEach(() => {
  vi.mocked(revalidatePath).mockClear()
  state.session = {
    user: { id: ORGANIZER, email: "To.Chuc@Example.vn", name: null },
    accessToken: "token",
  }
  state.campaign = { data: { id: CAMPAIGN, slug: "chau-be-abcde", organizer_id: ORGANIZER } }
  state.txById = {
    [TX_1]: makeTxRow(TX_1, { amount: "200000" }),
    [TX_2]: makeTxRow(TX_2, { amount: "300000" }),
    [TX_3]: makeTxRow(TX_3, { amount: "150000" }),
    [TX_4]: makeTxRow(TX_4, { amount: "100000" }),
  }
  state.contribById = {
    [CONTRIB_1]: makeContributionRow(CONTRIB_1, "GV7K2M9Q1"),
    [CONTRIB_2]: makeContributionRow(CONTRIB_2, "GV7K2M9Q2"),
    [CONTRIB_3]: makeContributionRow(CONTRIB_3, "GV7K2M9Q3"),
    [CONTRIB_4]: makeContributionRow(CONTRIB_4, "GV7K2M9Q4"),
  }
  state.ledger = [{ data: BEFORE }, { data: AFTER }]
  state.serviceHandler = () => ({ data: { outcome: "matched" } })
  state.userCalls.length = 0
  state.serviceCalls.length = 0
})

describe("batchMatchTransactions (DOS/Give#687)", () => {
  it("validates session, confirmation gate, batch cap, UUIDs, and duplicate pairs before DB reads", async () => {
    // Missing session
    state.session = null
    const signedOut = await batchMatchTransactions(
      CAMPAIGN,
      null,
      makeForm([{ bankTransactionId: TX_1, contributionId: CONTRIB_1 }])
    )
    expect(signedOut?.ok).toBe(false)
    expect(signedOut?.message).toContain("Phiên đăng nhập")

    // Restore session
    state.session = { user: { id: ORGANIZER, email: "To.Chuc@Example.vn", name: null }, accessToken: "token" }

    // Invalid campaignId
    const badCampaign = await batchMatchTransactions(
      "not-a-uuid",
      null,
      makeForm([{ bankTransactionId: TX_1, contributionId: CONTRIB_1 }])
    )
    expect(badCampaign?.ok).toBe(false)

    // Missing or non-"true" confirmed flag
    for (const flag of [null, "false", "1", "yes"]) {
      const unconfirmed = await batchMatchTransactions(
        CAMPAIGN,
        null,
        makeForm([{ bankTransactionId: TX_1, contributionId: CONTRIB_1 }], flag)
      )
      expect(unconfirmed?.ok).toBe(false)
      expect(unconfirmed?.message).toContain("xác nhận thủ công")
    }

    // Empty / invalid JSON pairs
    expect((await batchMatchTransactions(CAMPAIGN, null, makeForm([])))?.ok).toBe(false)
    expect((await batchMatchTransactions(CAMPAIGN, null, makeForm("{not-json")))?.ok).toBe(false)
    const badPair = await batchMatchTransactions(
      CAMPAIGN,
      null,
      makeForm([{ bankTransactionId: "bad", contributionId: CONTRIB_1 }])
    )
    expect(badPair?.ok).toBe(false)

    // Exceeds MAX_BATCH_MATCH_SIZE (20)
    const tooMany = Array.from({ length: MAX_BATCH_MATCH_SIZE + 1 }, (_, i) => ({
      bankTransactionId: txId(i + 1),
      contributionId: contribId(i + 1),
    }))
    const overLimit = await batchMatchTransactions(CAMPAIGN, null, makeForm(tooMany))
    expect(overLimit?.ok).toBe(false)
    expect(overLimit?.message).toContain(String(MAX_BATCH_MATCH_SIZE))

    // Duplicate bankTransactionId (case-insensitive)
    const dupTx = await batchMatchTransactions(
      CAMPAIGN,
      null,
      makeForm([
        { bankTransactionId: TX_1.toLowerCase(), contributionId: CONTRIB_1 },
        { bankTransactionId: TX_1.toUpperCase(), contributionId: CONTRIB_2 },
      ])
    )
    expect(dupTx?.ok).toBe(false)
    expect(dupTx?.message).toContain("giao dịch ngân hàng bị trùng lặp")

    // Duplicate contributionId (case-insensitive)
    const dupContrib = await batchMatchTransactions(
      CAMPAIGN,
      null,
      makeForm([
        { bankTransactionId: TX_1, contributionId: CONTRIB_1.toLowerCase() },
        { bankTransactionId: TX_2, contributionId: CONTRIB_1.toUpperCase() },
      ])
    )
    expect(dupContrib?.ok).toBe(false)
    expect(dupContrib?.message).toContain("lượt ủng hộ bị trùng lặp")

    expect(state.userCalls).toHaveLength(0)
    expect(state.serviceCalls).toHaveLength(0)
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it("enforces #264 owner-only authorization and handles expired JWT cleanly", async () => {
    // Co-organizer / non-owner rejected safely
    state.session = { user: { id: CO_ORGANIZER, email: "co@example.vn", name: null }, accessToken: "token" }
    const asCoOrganizer = await batchMatchTransactions(
      CAMPAIGN,
      null,
      makeForm([{ bankTransactionId: TX_1, contributionId: CONTRIB_1 }])
    )
    expect(asCoOrganizer?.ok).toBe(false)
    expect(asCoOrganizer?.message).toContain("Không tìm thấy chiến dịch")
    expect(state.serviceCalls).toHaveLength(0)

    // Expired JWT (PGRST301)
    state.session = { user: { id: ORGANIZER, email: "To.Chuc@Example.vn", name: null }, accessToken: "token" }
    state.campaign = { error: { code: "PGRST301", message: "JWT expired" } }
    const expired = await batchMatchTransactions(
      CAMPAIGN,
      null,
      makeForm([{ bankTransactionId: TX_1, contributionId: CONTRIB_1 }])
    )
    expect(expired?.ok).toBe(false)
    expect(expired?.message).toContain("Phiên đăng nhập đã hết")
    expect(state.serviceCalls).toHaveLength(0)
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it("matches pairs sequentially, sums VND via BigInt, checks paidUnchanged, and revalidates once", async () => {
    const result = await batchMatchTransactions(
      CAMPAIGN,
      null,
      makeForm([
        { bankTransactionId: TX_1, contributionId: CONTRIB_1 },
        { bankTransactionId: TX_2, contributionId: CONTRIB_2 },
      ])
    )

    expect(result).toMatchObject({
      ok: true,
      matchedCount: 2,
      alreadyMatchedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      totalMatchedVnd: "500000",
      paidUnchanged: true,
    })
    expect(result?.message).toContain(vnd("Đã khớp 2/2 giao dịch, tổng 500.000 ₫"))
    expect(result?.message).toContain("Tổng đã thanh toán không đổi")
    expect(result?.outcomes.map((o) => [o.bankTransactionId, o.status, o.referenceCode, o.amountVnd])).toEqual([
      [TX_1, "matched", "GV7K2M9Q1", "200000"],
      [TX_2, "matched", "GV7K2M9Q2", "300000"],
    ])

    // Sequential RPC calls with verified actor_id
    expect(state.serviceCalls).toHaveLength(2)
    expect(op(state.serviceCalls[0], "args")).toEqual([
      { p_bank_transaction_id: TX_1, p_contribution_id: CONTRIB_1, p_actor_id: ORGANIZER },
    ])
    expect(op(state.serviceCalls[1], "args")).toEqual([
      { p_bank_transaction_id: TX_2, p_contribution_id: CONTRIB_2, p_actor_id: ORGANIZER },
    ])

    // Revalidates all 5 paths exactly ONCE after the batch completes
    expect(revalidatePath).toHaveBeenCalledTimes(5)
    expect(revalidatePath).toHaveBeenCalledWith(`/quan-ly/chien-dich/${CAMPAIGN}/chua-khop`)
    expect(revalidatePath).toHaveBeenCalledWith(`/quan-ly/chien-dich/${CAMPAIGN}`)
    expect(revalidatePath).toHaveBeenCalledWith("/admin/unmatched")
    expect(revalidatePath).toHaveBeenCalledWith("/chien-dich/chau-be-abcde")
    expect(revalidatePath).toHaveBeenCalledWith("/chien-dich/chau-be-abcde/sao-ke")
  })

  it("accumulates VND via BigInt above MAX_SAFE_INTEGER and matches #196 returned explanations", async () => {
    state.txById[TX_1] = makeTxRow(TX_1, {
      amount: "9007199254740993",
      inbound_explanations: {
        kind: "organizer_top_up",
        inbound_explanation_corrections: null,
        inbound_explanation_returns: { returned_at: "2026-11-15T00:00:00Z" },
      },
    })
    state.txById[TX_2] = makeTxRow(TX_2, { amount: "7" })

    const result = await batchMatchTransactions(
      CAMPAIGN,
      null,
      makeForm([
        { bankTransactionId: TX_1, contributionId: CONTRIB_1 },
        { bankTransactionId: TX_2, contributionId: CONTRIB_2 },
      ])
    )

    expect(result?.ok).toBe(true)
    expect(result?.matchedCount).toBe(2)
    expect(result?.totalMatchedVnd).toBe("9007199254741000")
  })

  it("enforces #119/#148 ownerMismatchNotice, #199 self-review, and tx/contribution guards pre-RPC", async () => {
    // 1. #119/#148 owner mismatch (organizer cannot read foreign account, binding points at it)
    state.txById[TX_1] = makeTxRow(TX_1, { account: null, binding: { receiving_account_id: ACCOUNT } })
    // 2. #199 own guest contribution (case/whitespace variant)
    state.contribById[CONTRIB_2] = makeContributionRow(CONTRIB_2, "GV7K2M9Q2", {
      contributor_user_id: null,
      guest_email: "  to.chuc@EXAMPLE.vn ",
    })
    // 3. Already matched transaction
    state.txById[TX_3] = makeTxRow(TX_3, { transaction_matches: { contribution_id: CONTRIB_3 } })
    // 4. Cross-campaign transaction
    state.txById[TX_4] = makeTxRow(TX_4, { campaign_id: OTHER_CAMPAIGN })

    const result = await batchMatchTransactions(
      CAMPAIGN,
      null,
      makeForm([
        { bankTransactionId: TX_1, contributionId: CONTRIB_1 },
        { bankTransactionId: TX_2, contributionId: CONTRIB_2 },
        { bankTransactionId: TX_3, contributionId: CONTRIB_3 },
        { bankTransactionId: TX_4, contributionId: CONTRIB_4 },
      ])
    )

    expect(result).toMatchObject({
      ok: false,
      matchedCount: 0,
      alreadyMatchedCount: 1,
      skippedCount: 3,
      failedCount: 0,
      totalMatchedVnd: "0",
    })
    expect(result?.outcomes[0]).toMatchObject({ status: "skipped" })
    expect(result?.outcomes[0].message).toContain("hi@give.vn")
    expect(result?.outcomes[1]).toMatchObject({ status: "skipped", referenceCode: "GV7K2M9Q2" })
    expect(result?.outcomes[1].message).toContain("lượt ủng hộ của chính mình")
    expect(result?.outcomes[2]).toMatchObject({ status: "already_matched" })
    expect(result?.outcomes[3]).toMatchObject({ status: "skipped" })
    expect(result?.outcomes[3].message).toContain("không thuộc chiến dịch hiện tại")

    // Zero writes and zero revalidations when nothing matched
    expect(state.serviceCalls).toHaveLength(0)
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it("skips outgoing, explained, returned-transfer, own-transfer, and signed-in own contributions", async () => {
    state.txById[TX_1] = makeTxRow(TX_1, { direction: "out" })
    state.txById[TX_2] = makeTxRow(TX_2, { inbound_explanations: { kind: "organizer_top_up" } })
    state.txById[TX_3] = makeTxRow(TX_3, { returned_transfers: { original_transaction_id: txId(99) } })
    state.txById[TX_4] = makeTxRow(TX_4, { own_in: { id: "own-transfer-1" } })
    const tx5 = txId(5)
    const contrib5 = contribId(5)
    state.txById[tx5] = makeTxRow(tx5)
    state.contribById[contrib5] = makeContributionRow(contrib5, "GV7K2M9Q5", {
      contributor_user_id: ORGANIZER,
      guest_email: null,
    })

    const result = await batchMatchTransactions(
      CAMPAIGN,
      null,
      makeForm([
        { bankTransactionId: TX_1, contributionId: CONTRIB_1 },
        { bankTransactionId: TX_2, contributionId: CONTRIB_2 },
        { bankTransactionId: TX_3, contributionId: CONTRIB_3 },
        { bankTransactionId: TX_4, contributionId: CONTRIB_4 },
        { bankTransactionId: tx5, contributionId: contrib5 },
      ])
    )

    expect(result).toMatchObject({
      ok: false,
      matchedCount: 0,
      alreadyMatchedCount: 0,
      skippedCount: 5,
      failedCount: 0,
      totalMatchedVnd: "0",
    })
    expect(result?.outcomes[0].message).toContain("tiền vào")
    expect(result?.outcomes[1].message).toContain("không phải tiền ủng hộ")
    expect(result?.outcomes[2].message).toContain("tiền bị ngân hàng trả lại")
    expect(result?.outcomes[3].message).toContain("chuyển từ tài khoản cũ sang tài khoản mới")
    expect(result?.outcomes[4].message).toContain("lượt ủng hộ của chính mình")
    expect(state.serviceCalls).toHaveLength(0)
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it("handles partial failures, race conditions, and non-matchable rows without aborting the batch", async () => {
    // TX_1 succeeds; TX_2 skipped (refunded contribution); TX_3 race -> already_matched; TX_4 RPC failure -> failed
    state.contribById[CONTRIB_2] = makeContributionRow(CONTRIB_2, "GV7K2M9Q2", { status: "refunded" })
    state.ledger = [
      { data: BEFORE },
      { data: { ...AFTER, paid_amount: 1_050_000 } }, // concurrent tx moved paid
    ]
    state.serviceHandler = (call) => {
      const args = op(call, "args")?.[0] as { p_bank_transaction_id: string }
      if (args.p_bank_transaction_id === TX_3) {
        return { error: { code: "23505", message: "GIVE_TRANSACTION_ALREADY_MATCHED" } }
      }
      if (args.p_bank_transaction_id === TX_4) {
        return { error: { code: "23514", message: "GIVE_ACCOUNT_OWNER_MISMATCH" } }
      }
      return { data: { outcome: "matched" } }
    }

    const result = await batchMatchTransactions(
      CAMPAIGN,
      null,
      makeForm([
        { bankTransactionId: TX_1, contributionId: CONTRIB_1 },
        { bankTransactionId: TX_2, contributionId: CONTRIB_2 },
        { bankTransactionId: TX_3, contributionId: CONTRIB_3 },
        { bankTransactionId: TX_4, contributionId: CONTRIB_4 },
      ])
    )

    expect(result).toMatchObject({
      ok: true,
      matchedCount: 1,
      alreadyMatchedCount: 1,
      skippedCount: 1,
      failedCount: 1,
      totalMatchedVnd: "200000",
      paidUnchanged: false,
    })
    expect(result?.outcomes.map((o) => o.status)).toEqual(["matched", "skipped", "already_matched", "failed"])
    expect(result?.outcomes[3].message).not.toContain("GIVE_")
    expect(result?.outcomes[3].message).toContain("hi@give.vn")
    expect(state.serviceCalls).toHaveLength(3)
    expect(revalidatePath).toHaveBeenCalledTimes(5)
  })

  it("recovers when dbService().rpc throws a transport error and still revalidates matched rows", async () => {
    state.serviceHandler = (call) => {
      const args = op(call, "args")?.[0] as { p_bank_transaction_id: string }
      if (args.p_bank_transaction_id === TX_1) {
        throw new Error("socket hang up")
      }
      return { data: { outcome: "matched" } }
    }

    const result = await batchMatchTransactions(
      CAMPAIGN,
      null,
      makeForm([
        { bankTransactionId: TX_1, contributionId: CONTRIB_1 },
        { bankTransactionId: TX_2, contributionId: CONTRIB_2 },
      ])
    )

    expect(result).toMatchObject({
      ok: true,
      matchedCount: 1,
      failedCount: 1,
      totalMatchedVnd: "300000",
    })
    expect(result?.outcomes[0]).toMatchObject({
      bankTransactionId: TX_1,
      status: "failed",
      referenceCode: "GV7K2M9Q1",
    })
    expect(result?.outcomes[0].message).not.toContain("socket hang up")
    expect(result?.outcomes[1]).toMatchObject({
      bankTransactionId: TX_2,
      status: "matched",
      referenceCode: "GV7K2M9Q2",
      amountVnd: "300000",
    })
    expect(revalidatePath).toHaveBeenCalledTimes(5)
  })

  it("handles non-VND assets without emitting a false 0 VND summary or amountVnd", async () => {
    state.txById[TX_1] = makeTxRow(TX_1, { asset: "usdt", amount: "500" })

    const nonVndOnly = await batchMatchTransactions(
      CAMPAIGN,
      null,
      makeForm([{ bankTransactionId: TX_1, contributionId: CONTRIB_1 }])
    )

    expect(nonVndOnly).toMatchObject({
      ok: true,
      matchedCount: 1,
      totalMatchedVnd: "0",
    })
    expect(nonVndOnly?.outcomes[0].message).toContain("500 USDT")
    expect(nonVndOnly?.outcomes[0]).not.toHaveProperty("amountVnd")
    expect(nonVndOnly?.message).toContain("Đã khớp 1/1 giao dịch.")
    expect(nonVndOnly?.message).not.toContain("tổng 0")
  })

  it("handles mid-batch PGRST301 expiry while preserving earlier committed matches", async () => {
    state.txById[TX_2] = { error: { code: "PGRST301", message: "JWT expired" } }

    const result = await batchMatchTransactions(
      CAMPAIGN,
      null,
      makeForm([
        { bankTransactionId: TX_1, contributionId: CONTRIB_1 },
        { bankTransactionId: TX_2, contributionId: CONTRIB_2 },
        { bankTransactionId: TX_3, contributionId: CONTRIB_3 },
      ])
    )

    expect(result).toMatchObject({
      ok: true,
      matchedCount: 1,
      failedCount: 1,
      totalMatchedVnd: "200000",
    })
    expect(result?.outcomes).toHaveLength(2)
    expect(result?.outcomes.map((o) => o.status)).toEqual(["matched", "failed"])
    expect(result?.message).toContain("Phiên đăng nhập đã hết giữa chừng")
    expect(state.serviceCalls).toHaveLength(1)
    expect(revalidatePath).toHaveBeenCalledTimes(5)
  })

  it("handles missing paidBreakdown, malformed/zero amounts, and uppercase UUID normalization", async () => {
    // 1. paidBefore === null & paidAfter error still succeed cleanly with paidUnchanged: null
    state.ledger = [{ data: null }, { error: { code: "57014", message: "timeout" } }]
    const noBreakdown = await batchMatchTransactions(
      CAMPAIGN,
      null,
      makeForm([{ bankTransactionId: TX_1.toUpperCase(), contributionId: CONTRIB_1.toUpperCase() }])
    )
    expect(noBreakdown).toMatchObject({
      ok: true,
      matchedCount: 1,
      paidUnchanged: null,
      totalMatchedVnd: "200000",
    })
    expect(noBreakdown?.outcomes[0].bankTransactionId).toBe(TX_1)
    expect(noBreakdown?.outcomes[0].contributionId).toBe(CONTRIB_1)
    expect(revalidatePath).toHaveBeenCalledTimes(5)

    // 2. Malformed / zero amounts and case-insensitive already_matched check
    vi.mocked(revalidatePath).mockClear()
    state.serviceCalls.length = 0
    state.ledger = [{ data: BEFORE }]
    state.txById[TX_1] = makeTxRow(TX_1, { amount: "0" })
    state.txById[TX_2] = makeTxRow(TX_2, { amount: "12.34" })
    state.txById[TX_3] = makeTxRow(TX_3, { amount: null })
    state.txById[TX_4] = makeTxRow(TX_4, { transaction_matches: { contribution_id: CONTRIB_4.toUpperCase() } })

    const invalidAmounts = await batchMatchTransactions(
      CAMPAIGN,
      null,
      makeForm([
        { bankTransactionId: TX_1, contributionId: CONTRIB_1 },
        { bankTransactionId: TX_2, contributionId: CONTRIB_2 },
        { bankTransactionId: TX_3, contributionId: CONTRIB_3 },
        { bankTransactionId: TX_4, contributionId: CONTRIB_4.toUpperCase() },
      ])
    )

    expect(invalidAmounts).toMatchObject({
      ok: false,
      matchedCount: 0,
      alreadyMatchedCount: 1,
      skippedCount: 3,
      paidUnchanged: true,
    })
    expect(invalidAmounts?.outcomes[0].message).toContain("Số tiền giao dịch không hợp lệ")
    expect(invalidAmounts?.outcomes[1].message).toContain("Số tiền giao dịch không hợp lệ")
    expect(invalidAmounts?.outcomes[2].message).toContain("Số tiền giao dịch không hợp lệ")
    expect(invalidAmounts?.outcomes[3].message).toContain("khớp với lượt ủng hộ này từ trước")
    expect(state.serviceCalls).toHaveLength(0)
    expect(revalidatePath).not.toHaveBeenCalled()
  })
})
