"use server"

import { revalidatePath } from "next/cache"

import { getSession } from "@/lib/auth/session"
import { getCampaignById, type Db } from "@/lib/campaigns"
import { dbErrorMessage, giveErrorCode, type DbErrorLike } from "@/lib/errors"
import { isUuid } from "@/lib/ids"
import { isOwnContribution, OWN_CONTRIBUTION_MESSAGES } from "@/lib/own-contribution"
import {
  findContribution,
  MATCHABLE_STATUSES,
  OWNER_MISMATCH_FOR_ORGANIZER,
  ownerMismatchNotice,
  paidAfterMatch,
  paidBreakdown,
  UNATTRIBUTED_CAUSES,
  type PaidBreakdown,
} from "@/lib/reconciliation"
import { dbAs, dbService } from "@/lib/supabase"
import { MAX_BATCH_MATCH_SIZE } from "@/lib/unmatched-candidates"
import { isSessionRejected } from "@/server/contributions"

/**
 * Owner-verified batch manual matching of 'unmatched_in' bank transactions to
 * campaign contributions (DOS/Give#687).
 *
 * Security, privacy, and money invariants:
 * - Strictly owner-only (`#264`): reads the campaign exclusively via
 *   `dbAs(session.accessToken)` and requires `campaign.organizer_id === session.user.id`.
 *   Co-organizers and other users are rejected with a safe error.
 * - Requires explicit human confirmation (`confirmed === "true"`), rejects empty
 *   batches, enforces `MAX_BATCH_MATCH_SIZE = 20`, validates every UUID, and
 *   rejects duplicate `bankTransactionId` or duplicate `contributionId` entries
 *   within the same batch.
 * - Re-verifies every transaction and contribution via `dbAs(session.accessToken)`
 *   (ZERO `dbService()` reads) before calling `dbService().rpc("match_transaction", ...)`
 *   sequentially: checks `direction === "in"`, campaign ownership, unmatched/unexplained/
 *   unreturned/non-own-transfer state, `#119`/`#148` `ownerMismatchNotice`,
 *   `MATCHABLE_STATUSES`, and `#199` `isOwnContribution`.
 * - Accumulates matched VND totals strictly with `BigInt` and checks `paidUnchanged`
 *   using `BigInt` equality before revalidating the 5 campaign/unmatched paths once.
 */

const SIGNED_OUT = "Phiên đăng nhập đã hết. Hãy đăng nhập lại."
const CAMPAIGN_NOT_FOUND = dbErrorMessage({ message: "GIVE_CAMPAIGN_NOT_FOUND" })
const TX_NOT_FOUND = dbErrorMessage({ message: "GIVE_TRANSACTION_NOT_FOUND" })

const MATCH_MESSAGES: Record<string, string> = {
  GIVE_TRANSACTION_ALREADY_MATCHED:
    "Giao dịch này đã được khớp với một lượt ủng hộ khác. Mỗi giao dịch chỉ được khớp một lần.",
  GIVE_CONTRIBUTION_NOT_MATCHABLE:
    "Lượt ủng hộ này không nhận thêm tiền được (đã hủy, đã hoàn tiền hoặc không thuộc chiến dịch của giao dịch).",
  GIVE_TRANSACTION_NOT_INBOUND: "Chỉ khớp được các khoản tiền vào.",
  GIVE_TRANSACTION_EXPLAINED:
    "Giao dịch này đã được nhân viên tài chính giải trình là không phải tiền ủng hộ, nên không khớp được nữa.",
  GIVE_TRANSACTION_RETURNED:
    "Giao dịch này đã được nhân viên tài chính ghi nhận là tiền bị ngân hàng trả lại, nên không khớp được nữa. Hãy tải lại trang.",
  GIVE_TRANSACTION_UNATTRIBUTED: `Giao dịch này không thuộc chiến dịch nào, nên không khớp được. Lý do có thể là: ${UNATTRIBUTED_CAUSES}.`,
  GIVE_ACCOUNT_OWNER_MISMATCH: OWNER_MISMATCH_FOR_ORGANIZER,
  GIVE_SELF_REVIEW: OWN_CONTRIBUTION_MESSAGES.matchAsOrganizer,
}

const vndBigIntFormat = new Intl.NumberFormat("vi-VN", {
  style: "currency",
  currency: "VND",
  maximumFractionDigits: 0,
})

const BATCH_TX_SELECT =
  "id, campaign_id, receiving_account_id, asset, amount, direction, " +
  "transaction_matches(contribution_id), " +
  "inbound_explanations(kind, inbound_explanation_corrections(contribution_id), inbound_explanation_returns(returned_at)), " +
  "own_in:own_account_transfers!in_transaction_id(id), " +
  "returned_transfers!bank_transaction_id(original_transaction_id), " +
  "account:receiving_accounts!receiving_account_id(owner_user_id), " +
  "binding:account_bindings!binding_id(receiving_account_id)"

export interface BatchMatchPairInput {
  bankTransactionId: string
  contributionId: string
}

export type BatchMatchItemStatus = "matched" | "already_matched" | "skipped" | "failed"

export interface BatchMatchItemOutcome {
  bankTransactionId: string
  contributionId: string
  status: BatchMatchItemStatus
  message: string
  referenceCode?: string
  amountVnd?: string
}

export type BatchMatchState = {
  ok: boolean
  message: string
  matchedCount: number
  alreadyMatchedCount: number
  skippedCount: number
  failedCount: number
  /** Exact integer sum of newly matched VND amounts, serialized as a decimal string for RSC safety. */
  totalMatchedVnd: string
  /** True when paidBreakdown before and after both succeeded and `paid` stayed equal (`BigInt`); null if unavailable. */
  paidUnchanged: boolean | null
  outcomes: BatchMatchItemOutcome[]
} | null

type CorrectionRef = { contribution_id: string }
type ExplanationRef = {
  kind: string
  inbound_explanation_corrections?: CorrectionRef | CorrectionRef[] | null
  inbound_explanation_returns?: { returned_at: string } | { returned_at: string }[] | null
}

type RawBatchTransactionRow = {
  id: string
  campaign_id: string | null
  receiving_account_id: string
  asset: string | null
  amount: unknown
  direction: string
  transaction_matches?: { contribution_id: string } | { contribution_id: string }[] | null
  inbound_explanations?: ExplanationRef | ExplanationRef[] | null
  own_in?: { id: string } | { id: string }[] | null
  returned_transfers?: { original_transaction_id: string } | { original_transaction_id: string }[] | null
  account?: { owner_user_id: string } | { owner_user_id: string }[] | null
  binding?: { receiving_account_id: string } | { receiving_account_id: string }[] | null
}

interface VerifiedBatchTransaction {
  id: string
  campaign_id: string | null
  receiving_account_id: string
  asset: string | null
  amountBigInt: bigint | null
  direction: string
  matched_to: string | null
  explained_as: string | null
  returned_of: string | null
  is_own_transfer: boolean
  account_owner_id: string | null
  binding_account_id: string | null
}

function one<T>(value: T | T[] | null | undefined): T | null {
  return (Array.isArray(value) ? value[0] : value) ?? null
}

function parseVndBigInt(value: unknown): bigint | null {
  if (typeof value === "bigint") return value >= 0n ? value : null
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : null
  }
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (/^\d+$/.test(trimmed)) return BigInt(trimmed)
  }
  return null
}

function isVndAsset(asset: string | null | undefined): boolean {
  return !asset || asset.trim().toUpperCase() === "VND"
}

function computePaidUnchanged(before: PaidBreakdown | null, after: PaidBreakdown | null): boolean | null {
  if (!before || !after) return null
  const beforePaid = parseVndBigInt(before.paid)
  const afterPaid = parseVndBigInt(after.paid)
  if (beforePaid === null || afterPaid === null) return null
  return beforePaid === afterPaid
}

function batchFail(message: string): NonNullable<BatchMatchState> {
  return {
    ok: false,
    message,
    matchedCount: 0,
    alreadyMatchedCount: 0,
    skippedCount: 0,
    failedCount: 0,
    totalMatchedVnd: "0",
    paidUnchanged: null,
    outcomes: [],
  }
}

function parseBatchPairs(
  raw: FormDataEntryValue | null
): { ok: true; pairs: BatchMatchPairInput[] } | { ok: false; message: string } {
  if (typeof raw !== "string" || raw.trim() === "") {
    return { ok: false, message: "Hãy chọn ít nhất một cặp giao dịch để khớp." }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ok: false, message: "Dữ liệu danh sách cặp giao dịch cần khớp không hợp lệ." }
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { ok: false, message: "Hãy chọn ít nhất một cặp giao dịch để khớp." }
  }

  if (parsed.length > MAX_BATCH_MATCH_SIZE) {
    return {
      ok: false,
      message: `Mỗi lần chỉ khớp tối đa ${MAX_BATCH_MATCH_SIZE} giao dịch. Hãy chia nhỏ danh sách và thử lại.`,
    }
  }

  const seenTxIds = new Set<string>()
  const seenContributionIds = new Set<string>()
  const pairs: BatchMatchPairInput[] = []

  for (const entry of parsed) {
    if (!entry || typeof entry !== "object") {
      return { ok: false, message: "Danh sách cặp giao dịch cần khớp không hợp lệ." }
    }
    const record = entry as Record<string, unknown>
    const bankTransactionId = record.bankTransactionId
    const contributionId = record.contributionId
    if (!isUuid(bankTransactionId) || !isUuid(contributionId)) {
      return { ok: false, message: "Mã giao dịch hoặc mã lượt ủng hộ trong danh sách không hợp lệ." }
    }

    const txKey = bankTransactionId.toLowerCase()
    const contributionKey = contributionId.toLowerCase()
    if (seenTxIds.has(txKey)) {
      return {
        ok: false,
        message: "Danh sách có giao dịch ngân hàng bị trùng lặp. Mỗi giao dịch chỉ được chọn một lần.",
      }
    }
    if (seenContributionIds.has(contributionKey)) {
      return {
        ok: false,
        message: "Danh sách có lượt ủng hộ bị trùng lặp. Mỗi lượt ủng hộ chỉ được chọn một lần trong cùng đợt khớp.",
      }
    }

    seenTxIds.add(txKey)
    seenContributionIds.add(contributionKey)
    pairs.push({ bankTransactionId: txKey, contributionId: contributionKey })
  }

  return { ok: true, pairs }
}

async function getBatchTransaction(db: Db, id: string): Promise<VerifiedBatchTransaction | null> {
  const { data, error } = await db.from("bank_transactions").select(BATCH_TX_SELECT).eq("id", id).maybeSingle()
  if (error) throw error
  if (!data) return null

  const row = data as unknown as RawBatchTransactionRow
  const explained = one(row.inbound_explanations)
  const corrected = one(explained?.inbound_explanation_corrections)?.contribution_id ?? null
  const explanationReturned = one(explained?.inbound_explanation_returns) !== null

  return {
    id: row.id,
    campaign_id: row.campaign_id,
    receiving_account_id: row.receiving_account_id,
    asset: row.asset ?? null,
    amountBigInt: parseVndBigInt(row.amount),
    direction: row.direction,
    matched_to: corrected ?? one(row.transaction_matches)?.contribution_id ?? null,
    explained_as: corrected || explanationReturned ? null : (explained?.kind ?? null),
    returned_of: one(row.returned_transfers)?.original_transaction_id ?? null,
    is_own_transfer: one(row.own_in) !== null,
    account_owner_id: one(row.account)?.owner_user_id ?? null,
    binding_account_id: one(row.binding)?.receiving_account_id ?? null,
  }
}

function buildSummaryMessage({
  totalPairs,
  matchedCount,
  alreadyMatchedCount,
  skippedCount,
  failedCount,
  totalMatchedVndBigInt,
  paidBefore,
  paidAfter,
  sessionExpired,
}: {
  totalPairs: number
  matchedCount: number
  alreadyMatchedCount: number
  skippedCount: number
  failedCount: number
  totalMatchedVndBigInt: bigint
  paidBefore: PaidBreakdown | null
  paidAfter: PaidBreakdown | null
  sessionExpired: boolean
}): string {
  if (sessionExpired && matchedCount === 0) {
    return SIGNED_OUT
  }

  const details: string[] = []
  if (alreadyMatchedCount > 0) details.push(`đã khớp từ trước: ${alreadyMatchedCount}`)
  if (skippedCount > 0) details.push(`bỏ qua: ${skippedCount}`)
  if (failedCount > 0) details.push(`lỗi: ${failedCount}`)
  const detailText = details.length > 0 ? ` (${details.join(", ")})` : ""

  if (matchedCount > 0) {
    const vndPart = totalMatchedVndBigInt > 0n ? `, tổng ${vndBigIntFormat.format(totalMatchedVndBigInt)}` : ""
    const expiryNote = sessionExpired
      ? " Phiên đăng nhập đã hết giữa chừng, hãy đăng nhập lại cho các giao dịch còn lại."
      : ""
    return `Đã khớp ${matchedCount}/${totalPairs} giao dịch${vndPart}${detailText}.${paidAfterMatch(paidBefore, paidAfter)}${expiryNote}`
  }

  return `Chưa khớp được giao dịch nào trong ${totalPairs} cặp đã chọn${detailText}.`
}

/**
 * Confirms a batch of up to 20 manual transaction-to-contribution matches for a
 * campaign owned by the signed-in organizer. Reuses `give.match_transaction`
 * sequentially after re-verifying every row under the caller's JWT (`dbAs`).
 */
export async function batchMatchTransactions(
  campaignId: string,
  _prevState: BatchMatchState,
  formData: FormData
): Promise<BatchMatchState> {
  const session = await getSession()
  if (!session) return batchFail(SIGNED_OUT)
  if (!isUuid(campaignId)) return batchFail(CAMPAIGN_NOT_FOUND)

  if (formData.get("confirmed") !== "true") {
    return batchFail("Cần xác nhận thủ công trước khi khớp hàng loạt các giao dịch đã chọn.")
  }

  const parsedPairs = parseBatchPairs(formData.get("pairs"))
  if (!parsedPairs.ok) {
    return batchFail(parsedPairs.message)
  }
  const { pairs } = parsedPairs

  const db = dbAs(session.accessToken)
  let campaign
  try {
    campaign = await getCampaignById(db, campaignId)
  } catch (error) {
    if (isSessionRejected(error)) return batchFail(SIGNED_OUT)
    return batchFail(dbErrorMessage(error as DbErrorLike))
  }
  if (!campaign || campaign.organizer_id !== session.user.id) {
    return batchFail(CAMPAIGN_NOT_FOUND)
  }

  let paidBefore: PaidBreakdown | null = null
  try {
    paidBefore = await paidBreakdown(db, campaign.id)
  } catch (error) {
    if (isSessionRejected(error)) return batchFail(SIGNED_OUT)
    return batchFail(dbErrorMessage(error as DbErrorLike))
  }

  const outcomes: BatchMatchItemOutcome[] = []
  let matchedCount = 0
  let alreadyMatchedCount = 0
  let skippedCount = 0
  let failedCount = 0
  let totalMatchedVndBigInt = 0n
  let sessionExpired = false

  for (const { bankTransactionId, contributionId } of pairs) {
    let tx: VerifiedBatchTransaction | null
    try {
      tx = await getBatchTransaction(db, bankTransactionId)
    } catch (error) {
      if (isSessionRejected(error)) {
        sessionExpired = true
        failedCount += 1
        outcomes.push({ bankTransactionId, contributionId, status: "failed", message: SIGNED_OUT })
        break
      }
      failedCount += 1
      outcomes.push({
        bankTransactionId,
        contributionId,
        status: "failed",
        message: dbErrorMessage(error as DbErrorLike),
      })
      continue
    }

    if (!tx) {
      skippedCount += 1
      outcomes.push({ bankTransactionId, contributionId, status: "skipped", message: TX_NOT_FOUND })
      continue
    }
    if (!tx.campaign_id) {
      skippedCount += 1
      outcomes.push({
        bankTransactionId,
        contributionId,
        status: "skipped",
        message: MATCH_MESSAGES.GIVE_TRANSACTION_UNATTRIBUTED,
      })
      continue
    }
    if (tx.campaign_id !== campaign.id) {
      skippedCount += 1
      outcomes.push({
        bankTransactionId,
        contributionId,
        status: "skipped",
        message: "Giao dịch này không thuộc chiến dịch hiện tại.",
      })
      continue
    }
    if (tx.direction !== "in") {
      skippedCount += 1
      outcomes.push({
        bankTransactionId,
        contributionId,
        status: "skipped",
        message: MATCH_MESSAGES.GIVE_TRANSACTION_NOT_INBOUND,
      })
      continue
    }
    if (tx.matched_to) {
      alreadyMatchedCount += 1
      outcomes.push({
        bankTransactionId,
        contributionId,
        status: "already_matched",
        message:
          tx.matched_to.toLowerCase() === contributionId
            ? "Giao dịch đã được khớp với lượt ủng hộ này từ trước."
            : MATCH_MESSAGES.GIVE_TRANSACTION_ALREADY_MATCHED,
      })
      continue
    }
    if (tx.explained_as) {
      skippedCount += 1
      outcomes.push({
        bankTransactionId,
        contributionId,
        status: "skipped",
        message: MATCH_MESSAGES.GIVE_TRANSACTION_EXPLAINED,
      })
      continue
    }
    if (tx.returned_of) {
      skippedCount += 1
      outcomes.push({
        bankTransactionId,
        contributionId,
        status: "skipped",
        message: MATCH_MESSAGES.GIVE_TRANSACTION_RETURNED,
      })
      continue
    }
    if (tx.is_own_transfer) {
      skippedCount += 1
      outcomes.push({
        bankTransactionId,
        contributionId,
        status: "skipped",
        message: dbErrorMessage({ message: "GIVE_TRANSACTION_OWN_TRANSFER" }),
      })
      continue
    }

    const mismatch = ownerMismatchNotice(tx, campaign.organizer_id, session.user.id)
    if (mismatch) {
      skippedCount += 1
      outcomes.push({ bankTransactionId, contributionId, status: "skipped", message: mismatch })
      continue
    }

    if (tx.amountBigInt === null || tx.amountBigInt <= 0n) {
      skippedCount += 1
      outcomes.push({
        bankTransactionId,
        contributionId,
        status: "skipped",
        message: "Số tiền giao dịch không hợp lệ.",
      })
      continue
    }

    let contribution
    try {
      contribution = await findContribution(db, campaign.id, { id: contributionId })
    } catch (error) {
      if (isSessionRejected(error)) {
        sessionExpired = true
        failedCount += 1
        outcomes.push({ bankTransactionId, contributionId, status: "failed", message: SIGNED_OUT })
        break
      }
      failedCount += 1
      outcomes.push({
        bankTransactionId,
        contributionId,
        status: "failed",
        message: dbErrorMessage(error as DbErrorLike),
      })
      continue
    }

    if (!contribution) {
      skippedCount += 1
      outcomes.push({
        bankTransactionId,
        contributionId,
        status: "skipped",
        message: "Không tìm thấy lượt ủng hộ này trong chiến dịch của giao dịch.",
      })
      continue
    }
    if (!(MATCHABLE_STATUSES as readonly string[]).includes(contribution.status)) {
      skippedCount += 1
      outcomes.push({
        bankTransactionId,
        contributionId,
        status: "skipped",
        message: MATCH_MESSAGES.GIVE_CONTRIBUTION_NOT_MATCHABLE,
        referenceCode: contribution.reference_code,
      })
      continue
    }
    if (isOwnContribution(contribution, session.user)) {
      skippedCount += 1
      outcomes.push({
        bankTransactionId,
        contributionId,
        status: "skipped",
        message: OWN_CONTRIBUTION_MESSAGES.matchAsOrganizer,
        referenceCode: contribution.reference_code,
      })
      continue
    }

    let rpcError: DbErrorLike | null = null
    try {
      const { error } = await dbService()
        .rpc("match_transaction", {
          p_bank_transaction_id: tx.id,
          p_contribution_id: contribution.id,
          p_actor_id: session.user.id,
        })
        .single()
      rpcError = error
    } catch (error) {
      failedCount += 1
      outcomes.push({
        bankTransactionId,
        contributionId,
        status: "failed",
        message: dbErrorMessage(error as DbErrorLike, MATCH_MESSAGES),
        referenceCode: contribution.reference_code,
      })
      continue
    }

    if (rpcError) {
      const code = giveErrorCode(rpcError)
      if (code === "GIVE_TRANSACTION_ALREADY_MATCHED") {
        alreadyMatchedCount += 1
        outcomes.push({
          bankTransactionId,
          contributionId,
          status: "already_matched",
          message: dbErrorMessage(rpcError, MATCH_MESSAGES),
          referenceCode: contribution.reference_code,
        })
      } else {
        failedCount += 1
        outcomes.push({
          bankTransactionId,
          contributionId,
          status: "failed",
          message: dbErrorMessage(rpcError, MATCH_MESSAGES),
          referenceCode: contribution.reference_code,
        })
      }
      continue
    }

    matchedCount += 1
    const isVnd = isVndAsset(tx.asset)
    if (isVnd) {
      totalMatchedVndBigInt += tx.amountBigInt
    }
    const formattedAmount = isVnd
      ? vndBigIntFormat.format(tx.amountBigInt)
      : `${tx.amountBigInt.toString()} ${tx.asset?.trim().toUpperCase() ?? ""}`.trim()
    outcomes.push({
      bankTransactionId,
      contributionId,
      status: "matched",
      message: `Đã khớp giao dịch ${formattedAmount} với lượt ủng hộ ${contribution.reference_code}.`,
      referenceCode: contribution.reference_code,
      ...(isVnd ? { amountVnd: tx.amountBigInt.toString() } : {}),
    })
  }

  let paidAfter: PaidBreakdown | null = null
  if (matchedCount > 0) {
    try {
      paidAfter = await paidBreakdown(db, campaign.id)
    } catch {
      // Matches are recorded; only the totals line is left out.
    }

    revalidatePath(`/quan-ly/chien-dich/${campaign.id}/chua-khop`)
    revalidatePath(`/quan-ly/chien-dich/${campaign.id}`)
    revalidatePath("/admin/unmatched")
    revalidatePath(`/chien-dich/${campaign.slug}`)
    revalidatePath(`/chien-dich/${campaign.slug}/sao-ke`)
  } else {
    paidAfter = paidBefore
  }

  const paidUnchanged = computePaidUnchanged(paidBefore, paidAfter)

  return {
    ok: matchedCount > 0,
    message: buildSummaryMessage({
      totalPairs: pairs.length,
      matchedCount,
      alreadyMatchedCount,
      skippedCount,
      failedCount,
      totalMatchedVndBigInt,
      paidBefore,
      paidAfter,
      sessionExpired,
    }),
    matchedCount,
    alreadyMatchedCount,
    skippedCount,
    failedCount,
    totalMatchedVnd: totalMatchedVndBigInt.toString(),
    paidUnchanged,
    outcomes,
  }
}
