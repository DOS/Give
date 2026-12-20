import {
  bindingHasTransactions,
  campaignHasPaymentsDue,
  canAskSwap,
  listCampaignSwaps,
  SWAP_STATUSES,
  type AccountSwapRequest,
} from "./account-swaps"
import type { CampaignStatus, CampaignType, Db, Organizer } from "./campaigns"
import { getOrganizer, isEditableStatus } from "./campaigns"
import { VIA_CONTACT_EMAIL } from "./contact"
import {
  accountUnusableReason,
  activeBinding,
  activeBindingsOfCampaign,
  campaignRefs,
  getAccount,
  isBindableStatus,
  listMyAccounts,
  type CampaignRef,
  type ReceivingAccount,
} from "./receiving-accounts"
import { fetchMyTingeeLinks, type OrganizerTingeeLink } from "./tingee-links"

/**
 * The receiving account as the campaign editor sees it (DOS/Give#32): which of
 * the organizer's accounts holds a campaign, which ones it could take, and
 * whether the campaign may be sent for review.
 *
 * give.transition_campaign refuses draft -> in_review for a campaign without
 * a usable account (GIVE_CAMPAIGN_NO_RECEIVING_ACCOUNT): give campaigns since
 * DOS/Give#38, back campaigns since DOS/Give#85, because their backers pay
 * into that account once the campaign succeeds. The app checks first so the
 * organizer gets a message that says what to do.
 */

/** Refusal when a campaign is sent for review with no bound account. */
export const SUBMIT_NO_ACCOUNT =
  "Chưa gửi duyệt được: chiến dịch cần gắn một tài khoản nhận tiền đã xác minh, đứng tên bạn. Chọn tài khoản trong mục Tài khoản nhận tiền của chiến dịch này; nếu bạn chưa có tài khoản đã xác minh, hãy khai báo và xác minh tại trang Tài khoản nhận tiền (/quan-ly/tai-khoan)."

/**
 * Refusal when the bound account can no longer receive money. An account that
 * already recorded a bank transaction holds the campaign's money history and
 * is never released early (GIVE_BINDING_NOT_RELEASABLE), so when `canSwap`
 * holds (`canAskSwap`: a sent-back give or back campaign, DOS/Give#55, #77,
 * #92) the organizer asks finance to swap it instead; drafts have no swap
 * (`canSwap` false), so their organizer contacts Give.
 */
export function submitUnusableAccount(reason: string, boundHasTransactions = false, canSwap = true): string {
  if (boundHasTransactions && !canSwap) {
    return `Chưa gửi duyệt được: tài khoản nhận tiền đang gắn không dùng được. ${reason} Tài khoản này đã nhận giao dịch nên không nhả được; hãy liên hệ đội ngũ Give ${VIA_CONTACT_EMAIL} để được hỗ trợ.`
  }
  return boundHasTransactions
    ? `Chưa gửi duyệt được: tài khoản nhận tiền đang gắn không dùng được. ${reason} Tài khoản này đã nhận giao dịch nên không nhả được; hãy gửi yêu cầu đổi tài khoản trong mục Tài khoản nhận tiền của chiến dịch để bộ phận tài chính duyệt.`
    : `Chưa gửi duyệt được: tài khoản nhận tiền đang gắn không dùng được. ${reason} Hãy nhả tài khoản đó rồi gắn một tài khoản đã xác minh khác (quản lý tại trang Tài khoản nhận tiền, /quan-ly/tai-khoan).`
}

/**
 * Why a campaign cannot be sent for review because of its account, or null
 * when its bound account is usable. `bound` is the account the campaign's
 * active binding points at, or null when it has none. `canSwap` is whether
 * the campaign may ask finance for an account swap now (`canAskSwap`).
 */
export function submitAccountProblem(
  bound: Pick<ReceivingAccount, "channel" | "verification_status" | "account_name"> | null,
  organizer: Pick<Organizer, "legal_name" | "verification_status"> | null,
  boundHasTransactions = false,
  canSwap = true
): string | null {
  if (!bound) return SUBMIT_NO_ACCOUNT
  const unusable = accountUnusableReason(bound, organizer)
  return unusable ? submitUnusableAccount(unusable, boundHasTransactions, canSwap) : null
}

/**
 * The submit-path check: reads the campaign's active binding, its account and
 * the organizer with the caller's token (RLS shows the owner their own rows).
 * Throws on a read error, like the query helpers it calls.
 */
export async function checkSubmitAccount(
  db: Db,
  campaignId: string,
  organizerId: string,
  type: CampaignType,
  status: CampaignStatus
): Promise<string | null> {
  const [bindings, organizer] = await Promise.all([
    activeBindingsOfCampaign(db, campaignId),
    getOrganizer(db, organizerId),
  ])
  if (bindings.length === 0) return SUBMIT_NO_ACCOUNT
  const account = await getAccount(db, bindings[0].receiving_account_id)
  const bound = account && account.owner_user_id === organizerId ? account : null
  // Only an unusable account needs to know whether it holds money history.
  const hasTransactions =
    bound !== null && accountUnusableReason(bound, organizer) !== null
      ? await bindingHasTransactions(db, bindings[0].id)
      : false
  return submitAccountProblem(bound, organizer, hasTransactions, canAskSwap(status, type, hasTransactions))
}

export interface AccountChoice {
  account: ReceivingAccount
  /** Why this account cannot be bound to the campaign now, or null when it can. */
  blockedReason: string | null
}

/** The account the campaign's active binding holds, among the organizer's accounts. */
export function boundAccountOf(accounts: readonly ReceivingAccount[], campaignId: string): ReceivingAccount | null {
  return accounts.find((a) => activeBinding(a)?.campaign_id === campaignId) ?? null
}

/**
 * The organizer's other accounts for the editor's picker, usable ones first,
 * each with the reason it cannot be bound (still bound elsewhere, not
 * verified, or no longer matching the organizer).
 */
export function accountChoices(
  accounts: readonly ReceivingAccount[],
  campaignId: string,
  organizer: Pick<Organizer, "legal_name" | "verification_status"> | null,
  refs: ReadonlyMap<string, Pick<CampaignRef, "title">>
): AccountChoice[] {
  const choices = accounts
    .filter((account) => activeBinding(account)?.campaign_id !== campaignId)
    .map((account) => {
      const holder = activeBinding(account)
      let blockedReason: string | null = null
      if (account.verification_status !== "verified") {
        blockedReason =
          account.verification_status === "pending"
            ? "Tài khoản đang chờ xác minh."
            : "Tài khoản không dùng được (bị từ chối hoặc đã khóa)."
      } else if (holder) {
        const title = refs.get(holder.campaign_id)?.title
        blockedReason = title
          ? `Tài khoản đang gắn với chiến dịch "${title}". Mỗi tài khoản chỉ gắn với một chiến dịch; nhả nó ở trang Tài khoản nhận tiền nếu trạng thái chiến dịch kia cho phép.`
          : "Tài khoản đang gắn với một chiến dịch khác."
      } else {
        blockedReason = accountUnusableReason(account, organizer)
      }
      return { account, blockedReason }
    })
  return [...choices.filter((c) => !c.blockedReason), ...choices.filter((c) => c.blockedReason)]
}

/** Whether the editor offers the picker: the campaign may take an account and has none. */
export function canPickAccount(status: CampaignStatus, bound: ReceivingAccount | null): boolean {
  return isBindableStatus(status) && bound === null
}

export interface EditorAccounts {
  bound: ReceivingAccount | null
  /** Most relevant Tingee display link (`active` > `pending` > recent `failed`) for `bound` when present (caller-authenticated RLS read; null if none or unavailable). Callers MUST check `status === "active"` before treating a link as realtime-active. */
  boundTingeeLink?: OrganizerTingeeLink | null
  /** Why the bound account cannot receive money, or null. */
  boundUnusable: string | null
  /** Whether the bound account recorded a bank transaction (money history: never released early). */
  boundHasTransactions: boolean
  /** Whether a succeeded back campaign still has pledges awaiting payment (DOS/Give#92). */
  hasPaymentsDue: boolean
  /** The campaign's account swap requests, newest first (DOS/Give#55, #92). */
  swaps: AccountSwapRequest[]
  choices: AccountChoice[]
  /** Why the campaign cannot be sent for review because of its account, or null. */
  submitBlocked: string | null
}

/**
 * Why the editor knows a campaign has no usable receiving account (so an
 * approved one does not open): none bound, or the bound one unusable. Null
 * when it has one, or when the accounts could not be read. A data-defect
 * binding to an account the organizer does not own also reads as `"no_account"`
 * (`boundAccountOf` searches own accounts only); the editor's status notice
 * tells the organizer to contact Give if binding fails (DOS/Give#77).
 */
export function openingBlock(
  accounts: Pick<EditorAccounts, "bound" | "boundUnusable"> | null
): "no_account" | "unusable" | null {
  if (accounts === null) return null
  if (accounts.bound === null) return "no_account"
  return accounts.boundUnusable !== null ? "unusable" : null
}

/** Everything the editor shows about a campaign's receiving account (both types, DOS/Give#85, #92). */
export async function loadEditorAccounts(
  db: Db,
  organizerId: string,
  campaignId: string,
  status: CampaignStatus,
  type: CampaignType,
  paymentsStoppedAt: string | null = null
): Promise<EditorAccounts> {
  const [accounts, organizer] = await Promise.all([listMyAccounts(db, organizerId), getOrganizer(db, organizerId)])
  const bound = boundAccountOf(accounts, campaignId)
  const holders = accounts
    .map((a) => activeBinding(a)?.campaign_id)
    .filter((id): id is string => Boolean(id) && id !== campaignId)
  const binding = bound ? activeBinding(bound) : null
  const maySwapStatus = SWAP_STATUSES.includes(status) || (type === "back" && status === "succeeded")
  // Money history matters to an editable campaign (draft or changes_requested,
  // where a transaction prevents early release and may allow a swap), and swaps
  // apply to both give and back campaigns (DOS/Give#55, #77, #92). A failed
  // read of either shows the section without them rather than hiding it; the
  // database refuses anything they would have prevented. Where a swap can
  // happen, an unknown money history counts as some so the editor offers the
  // swap (which the database turns into "release instead" if wrong) rather
  // than a release it refuses; where no swap exists, it leaves the release
  // button visible.
  const [refs, boundHasTransactions, hasPaymentsDue, swaps, boundTingeeLink] = await Promise.all([
    campaignRefs(db, holders),
    binding && isEditableStatus(status)
      ? bindingHasTransactions(db, binding.id).catch(() => canAskSwap(status, type, true))
      : Promise.resolve(false),
    type === "back" && status === "succeeded"
      ? campaignHasPaymentsDue(db, campaignId, paymentsStoppedAt).catch(() => false)
      : Promise.resolve(false),
    maySwapStatus ? listCampaignSwaps(db, campaignId).catch(() => []) : Promise.resolve([]),
    bound
      ? fetchMyTingeeLinks(db, [bound.id])
          .then((links) => links[bound.id] ?? null)
          .catch(() => null)
      : Promise.resolve(null),
  ])
  return {
    bound,
    boundTingeeLink,
    boundUnusable: bound ? accountUnusableReason(bound, organizer) : null,
    boundHasTransactions,
    hasPaymentsDue,
    swaps,
    choices: accountChoices(accounts, campaignId, organizer, refs),
    submitBlocked: submitAccountProblem(
      bound,
      organizer,
      boundHasTransactions,
      canAskSwap(status, type, boundHasTransactions, hasPaymentsDue)
    ),
  }
}
