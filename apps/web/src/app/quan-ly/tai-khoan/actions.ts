"use server"

import { revalidatePath } from "next/cache"

import { siteOrigin } from "@/lib/auth/origin"
import { getSession } from "@/lib/auth/session"
import { bankLabel } from "@/lib/banks"
import { getCampaignById, getOrganizer } from "@/lib/campaigns"
import { VIA_CONTACT_EMAIL } from "@/lib/contact"
import { dbErrorMessage, done, fail, type ActionResult } from "@/lib/errors"
import { isUuid } from "@/lib/ids"
import {
  accountNameMatches,
  accountUnusableReason,
  activeBinding,
  activeBindingsOfCampaign,
  canAskRelease,
  countPendingAccounts,
  getAccount,
  isBindableStatus,
  MAX_PENDING_ACCOUNTS,
  REGISTER_CHANNEL,
  registerAccountSchema,
} from "@/lib/receiving-accounts"
import { dbAs, dbService } from "@/lib/supabase"
import {
  fetchMyTingeeLinks,
  TINGEE_ACCOUNT_TYPE_OPTIONS,
  type OrganizerTingeeAccountType,
  type StartTingeeLinkResult,
} from "@/lib/tingee-links"
import { firstError, formFields } from "@/lib/validation"
import {
  isTechcombankBin,
  isTingeeAccountTypeAllowedForBank,
  isTingeeLinkableBankBin,
  isVietinBankBin,
  tingeeBankByBin,
} from "@/server/channels/tingee/banks"
import { TingeeApiError } from "@/server/channels/tingee/client"
import { isTingeeBankEnabled, isTingeeConfigured, loadTingeeConfig } from "@/server/channels/tingee/config"
import { startTingeeBankLinkSession, TingeeLinkError, unlinkOrganizerTingeeLink } from "@/server/channels/tingee/links"
import { TingeeRpcError } from "@/server/channels/tingee/rpc"
import { scheduleOrganizerWelcomeEmail } from "@/server/email/onboarding"

/**
 * Organizer actions on receiving accounts.
 *
 * The money RPCs run as the service role and take the acting user's id as an
 * argument, so they trust whatever id this file passes. The session user is
 * decoded from the cookie WITHOUT verification (lib/auth/token.ts), so every
 * action first reads with the user's own token and stops on any error:
 * PostgREST verifies that token, which proves the decoded id is genuine.
 * Those reads also give the person a clear message before the RPC, which
 * re-checks everything under its locks.
 */

const SIGNED_OUT = "Phiên đăng nhập đã hết. Hãy đăng nhập lại."
const TINGEE_NOT_ENABLED_MESSAGE =
  "Tính năng xác nhận chuyển khoản tự động hiện chưa bật. Bạn vẫn tải sao kê ngân hàng như bình thường."

function bankNotEnabledMessage(bankName: string): string {
  return `${bankName} hiện chưa hỗ trợ kết nối tự động. Bạn vẫn tiếp tục tải sao kê ngân hàng như bình thường.`
}

function accountTypeNotSupportedMessage(bankName: string): string {
  return `Với ${bankName}, kết nối xác nhận tự động hiện chỉ hỗ trợ tài khoản cá nhân. Tài khoản hộ kinh doanh và doanh nghiệp vẫn tiếp tục tải sao kê ngân hàng như bình thường.`
}

/** Declares a bank account for receiving money; the page then shows its verification code. */
export async function registerAccount(_state: ActionResult, form: FormData): Promise<ActionResult> {
  const session = await getSession()
  if (!session) return fail(SIGNED_OUT)
  const rawFields = formFields(form, [
    "bank_bin",
    "account_number",
    "account_name",
    "account_kind",
    "public_statement_url",
  ])
  // Unchecked optional transparent-charity checkbox omits `account_kind` from FormData -> defaults safely to "standard".
  // Explicit "transparent_charity" / "standard" strings remain valid; invalid values still fail Zod.
  // Never infer `account_kind` from `public_statement_url`.
  const parsed = registerAccountSchema.safeParse({
    ...rawFields,
    account_kind: rawFields.account_kind === "" ? "standard" : rawFields.account_kind,
  })
  if (!parsed.success) return fail(firstError(parsed.error))
  const input = parsed.data

  const db = dbAs(session.accessToken)
  let organizer, pending
  try {
    ;[organizer, pending] = await Promise.all([
      getOrganizer(db, session.user.id),
      countPendingAccounts(db, session.user.id),
    ])
  } catch (error) {
    return fail(dbErrorMessage(error as { message?: string; code?: string }))
  }
  if (!organizer) return fail("Hãy tạo hồ sơ người tổ chức trước khi khai báo tài khoản nhận.")
  if (pending >= MAX_PENDING_ACCOUNTS) {
    return fail(
      `Bạn đang có ${pending} tài khoản chờ xác minh. Hãy hoàn tất xác minh các tài khoản đó trước khi khai báo thêm.`
    )
  }
  if (!accountNameMatches(input.account_name, organizer.legal_name)) {
    return fail(
      `Tên chủ tài khoản phải trùng với tên pháp lý "${organizer.legal_name}" trong hồ sơ người tổ chức (không phân biệt dấu và hoa thường).`
    )
  }

  const { error } = await dbService().rpc("register_receiving_account", {
    p_owner_user_id: session.user.id,
    p_channel: REGISTER_CHANNEL,
    p_bank_bin: input.bank_bin,
    p_account_number: input.account_number,
    p_account_name: input.account_name,
    p_account_kind: input.account_kind,
    p_public_statement_url: input.public_statement_url,
  })
  if (error) return fail(dbErrorMessage(error))

  revalidatePath("/quan-ly/tai-khoan")
  revalidatePath("/admin/accounts")
  scheduleOrganizerWelcomeEmail(session.accessToken)
  return done("Đã khai báo tài khoản. Làm theo hướng dẫn chuyển khoản xác minh bên dưới.")
}

/**
 * Binds one of the organizer's verified accounts to one of their campaigns.
 * The campaign id comes from the form, so the campaign editor (DOS/Give#32)
 * can post the same field.
 */
export async function bindAccount(accountId: string, _state: ActionResult, form: FormData): Promise<ActionResult> {
  const session = await getSession()
  if (!session) return fail(SIGNED_OUT)
  const campaignId = String(form.get("campaign_id") ?? "")
  if (!isUuid(accountId)) return fail(dbErrorMessage({ message: "GIVE_ACCOUNT_NOT_FOUND" }))
  if (!isUuid(campaignId)) return fail("Chọn chiến dịch để gắn tài khoản.")

  const db = dbAs(session.accessToken)
  let account, campaign, campaignBindings, organizer
  try {
    ;[account, campaign, campaignBindings, organizer] = await Promise.all([
      getAccount(db, accountId),
      getCampaignById(db, campaignId),
      activeBindingsOfCampaign(db, campaignId),
      getOrganizer(db, session.user.id),
    ])
  } catch (error) {
    return fail(dbErrorMessage(error as { message?: string; code?: string }))
  }
  // Staff can read every account and campaign; binding is the owner's alone.
  if (!account || account.owner_user_id !== session.user.id) {
    return fail(dbErrorMessage({ message: "GIVE_ACCOUNT_NOT_FOUND" }))
  }
  if (!campaign || campaign.organizer_id !== session.user.id) {
    return fail(dbErrorMessage({ message: "GIVE_CAMPAIGN_NOT_FOUND" }))
  }
  const unusable = accountUnusableReason(account, organizer)
  if (unusable) return fail(unusable)
  if (!isBindableStatus(campaign.status)) return fail(dbErrorMessage({ message: "GIVE_CAMPAIGN_NOT_BINDABLE" }))
  const holder = activeBinding(account)
  if (holder && holder.campaign_id !== campaign.id) {
    return fail(dbErrorMessage({ message: "GIVE_ACCOUNT_ALREADY_BOUND" }))
  }
  // One account per campaign: a second would split the statement across
  // accounts. The database refuses it too (GIVE_CAMPAIGN_ALREADY_BOUND).
  if (campaignBindings.some((b) => b.receiving_account_id !== account.id)) {
    return fail(dbErrorMessage({ message: "GIVE_CAMPAIGN_ALREADY_BOUND" }))
  }

  const { error } = await dbService().rpc("bind_receiving_account", {
    p_receiving_account_id: account.id,
    p_campaign_id: campaign.id,
    p_actor_id: session.user.id,
  })
  if (error) return fail(dbErrorMessage(error))

  revalidatePath("/quan-ly/tai-khoan")
  revalidatePath(`/quan-ly/chien-dich/${campaign.id}`)
  return done(`Đã gắn tài khoản với chiến dịch "${campaign.title}".`)
}

/**
 * Frees one of the organizer's accounts from its campaign: a draft's account,
 * or that of a give campaign sent back for changes, at once when no
 * transaction reached it, so the organizer can pick another one, and an ended
 * campaign's account on give.release_account_binding's terms.
 */
export async function releaseAccount(accountId: string, _state: ActionResult, _form: FormData): Promise<ActionResult> {
  const session = await getSession()
  if (!session) return fail(SIGNED_OUT)
  if (!isUuid(accountId)) return fail(dbErrorMessage({ message: "GIVE_ACCOUNT_NOT_FOUND" }))

  const db = dbAs(session.accessToken)
  let account
  try {
    account = await getAccount(db, accountId)
  } catch (error) {
    return fail(dbErrorMessage(error as { message?: string; code?: string }))
  }
  // Finance staff release through their own tools; this page is the owner's.
  if (!account || account.owner_user_id !== session.user.id) {
    return fail(dbErrorMessage({ message: "GIVE_ACCOUNT_NOT_FOUND" }))
  }
  const holder = activeBinding(account)
  if (!holder) return fail(dbErrorMessage({ message: "GIVE_BINDING_NOT_FOUND" }))
  let campaign
  try {
    campaign = await getCampaignById(db, holder.campaign_id)
  } catch (error) {
    return fail(dbErrorMessage(error as { message?: string; code?: string }))
  }
  if (!canAskRelease(campaign?.status, campaign?.type))
    return fail(dbErrorMessage({ message: "GIVE_BINDING_NOT_RELEASABLE" }))

  const { error } = await dbService().rpc("release_account_binding", {
    p_receiving_account_id: account.id,
    p_actor_id: session.user.id,
    p_reason: null,
  })
  if (error) return fail(dbErrorMessage(error))

  revalidatePath("/quan-ly/tai-khoan")
  revalidatePath(`/quan-ly/chien-dich/${holder.campaign_id}`)
  return done("Đã nhả tài khoản khỏi chiến dịch. Bạn có thể gắn tài khoản này với chiến dịch khác.")
}

export type { StartTingeeLinkResult }

const VALID_ACCOUNT_TYPES: ReadonlySet<string> = new Set(TINGEE_ACCOUNT_TYPE_OPTIONS.map((o) => o.value))

function buildTingeeReturnUrl(): string | undefined {
  const origin = siteOrigin()
  if (!origin || !origin.startsWith("https://")) return undefined
  return `${origin}/quan-ly/tai-khoan?tingee=returned`
}

/**
 * Starts a hosted Tingee Bank Link session so the organizer can authorize
 * automatic transfer notifications directly with their bank (Give never sees
 * bank credentials or OTPs). Strictly owner-only: rejects co-organizers and
 * staff acting on another user's receiving account.
 */
export async function startTingeeBankLink(
  accountId: string,
  accountType: OrganizerTingeeAccountType = "personal-account"
): Promise<StartTingeeLinkResult> {
  const session = await getSession()
  if (!session) return { ok: false, message: SIGNED_OUT }
  if (!isUuid(accountId)) {
    return { ok: false, message: dbErrorMessage({ message: "GIVE_ACCOUNT_NOT_FOUND" }) }
  }
  if (!VALID_ACCOUNT_TYPES.has(accountType)) {
    return { ok: false, message: "Hãy chọn loại tài khoản ngân hàng hợp lệ." }
  }

  const db = dbAs(session.accessToken)
  let account, organizer
  try {
    ;[account, organizer] = await Promise.all([getAccount(db, accountId), getOrganizer(db, session.user.id)])
  } catch (error) {
    return { ok: false, message: dbErrorMessage(error as { message?: string; code?: string }) }
  }

  // Strictly owner-only: staff and co-organizers cannot link someone else's receiving account.
  if (!account || account.owner_user_id !== session.user.id) {
    return { ok: false, message: dbErrorMessage({ message: "GIVE_ACCOUNT_NOT_FOUND" }) }
  }
  if (account.channel === "crypto" || !account.bank_bin || !account.account_number) {
    return { ok: false, message: "Chỉ tài khoản ngân hàng nội địa mới hỗ trợ kết nối xác nhận tự động." }
  }
  const unusable = accountUnusableReason(account, organizer)
  if (unusable) {
    return { ok: false, message: unusable }
  }

  if (!isTingeeConfigured()) {
    return { ok: false, message: TINGEE_NOT_ENABLED_MESSAGE }
  }

  const config = loadTingeeConfig()
  if (config.merchantId === undefined && !config.autoProvisionSubMerchant) {
    return { ok: false, message: TINGEE_NOT_ENABLED_MESSAGE }
  }

  const bankName = bankLabel(account.bank_bin)
  const bankCap = tingeeBankByBin(account.bank_bin)
  if (
    isTechcombankBin(account.bank_bin) ||
    isVietinBankBin(account.bank_bin) ||
    !bankCap ||
    !isTingeeLinkableBankBin(account.bank_bin) ||
    !isTingeeBankEnabled(account.bank_bin, config)
  ) {
    return { ok: false, message: bankNotEnabledMessage(bankName) }
  }
  if (!isTingeeAccountTypeAllowedForBank(account.bank_bin, accountType)) {
    return { ok: false, message: accountTypeNotSupportedMessage(bankName) }
  }

  try {
    const started = await startTingeeBankLinkSession(dbService(), {
      receivingAccountId: account.id,
      bankBin: account.bank_bin,
      accountNumber: account.account_number,
      accountType,
      redirectUrl: buildTingeeReturnUrl(),
      organizerUserId: session.user.id,
      organizerVerified: organizer?.verification_status === "verified",
      organizerName: organizer?.display_name || organizer?.legal_name,
      organizerPhone: organizer?.phone,
      organizerEmail: session.user.email,
    })

    revalidatePath("/quan-ly/tai-khoan")
    return {
      ok: true,
      url: started.sessionUrl,
      linkId: started.linkId,
      message: "Đang chuyển đến trang xác nhận của ngân hàng…",
    }
  } catch (error) {
    if (error instanceof TingeeLinkError) {
      if (error.code === "TINGEE_LINK_ALREADY_ACTIVE") {
        return { ok: false, message: "Tài khoản này đã được kết nối tự động." }
      }
      if (error.code === "TINGEE_ORGANIZER_PHONE_REQUIRED") {
        return {
          ok: false,
          message:
            "Cần cập nhật số điện thoại di động Việt Nam hợp lệ (10 chữ số, bắt đầu bằng 0) trong hồ sơ người tổ chức tại mục Tạo chiến dịch trước khi bật kết nối tự động.",
        }
      }
      if (error.code === "TINGEE_MERCHANT_PHONE_EXTERNAL_CONFLICT") {
        return {
          ok: false,
          message: `Số điện thoại trong hồ sơ người tổ chức đã được liên kết với một tài khoản khác bên ngoài Give. Hãy kiểm tra lại số điện thoại của bạn hoặc liên hệ đội ngũ Give ${VIA_CONTACT_EMAIL} để được hỗ trợ.`,
        }
      }
      if (error.code === "TINGEE_ORGANIZER_NOT_VERIFIED") {
        return { ok: false, message: dbErrorMessage({ message: "GIVE_ORGANIZER_NOT_VERIFIED" }) }
      }
      if (error.code === "TINGEE_ACCOUNT_TYPE_UNSUPPORTED") {
        return { ok: false, message: accountTypeNotSupportedMessage(bankName) }
      }
      if (error.code === "TINGEE_VA_SCHEMA_NOT_READY") {
        return {
          ok: false,
          message:
            "Hệ thống chưa sẵn sàng bật xác nhận chuyển khoản tự động cho ngân hàng này. Bạn vui lòng thử lại sau hoặc tiếp tục dùng tải sao kê ngân hàng.",
        }
      }
      if (error.code === "TINGEE_BANK_UNSUPPORTED" || error.code === "TINGEE_BANK_NOT_ENABLED") {
        return { ok: false, message: bankNotEnabledMessage(bankName) }
      }
      if (
        error.code === "TINGEE_NOT_CONFIGURED" ||
        error.code === "TINGEE_MERCHANT_ID_REQUIRED" ||
        error.code === "TINGEE_SUB_MERCHANT_SCHEMA_NOT_READY"
      ) {
        return { ok: false, message: TINGEE_NOT_ENABLED_MESSAGE }
      }
    }
    if (error instanceof TingeeRpcError) {
      return { ok: false, message: dbErrorMessage({ message: error.code }) }
    }
    if (error instanceof TingeeApiError) {
      return { ok: false, message: "Chưa kết nối được tới cổng xác nhận ngân hàng lúc này. Hãy thử lại sau ít phút." }
    }
    return { ok: false, message: "Có lỗi xảy ra khi bắt đầu kết nối ngân hàng. Hãy thử lại sau." }
  }
}

/**
 * Unlinks an active or pending Tingee connection for one of the organizer's
 * own receiving accounts, cleanly falling back to `statement_import`.
 */
export async function unlinkTingeeBankLink(
  accountId: string,
  _state: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const session = await getSession()
  if (!session) return fail(SIGNED_OUT)
  if (!isUuid(accountId)) return fail(dbErrorMessage({ message: "GIVE_ACCOUNT_NOT_FOUND" }))
  const rawExpectedLinkId = String(form.get("link_id") ?? "").trim()
  if (rawExpectedLinkId !== "" && !isUuid(rawExpectedLinkId)) {
    return fail(dbErrorMessage({ message: "GIVE_TINGEE_LINK_NOT_FOUND" }))
  }

  const db = dbAs(session.accessToken)
  const targetIds = [accountId]
  let account, linksByAccount
  try {
    ;[account, linksByAccount] = await Promise.all([getAccount(db, accountId), fetchMyTingeeLinks(db, targetIds)])
  } catch (error) {
    return fail(dbErrorMessage(error as { message?: string; code?: string }))
  }

  // Strictly owner-only: staff and co-organizers cannot unlink someone else's receiving account.
  if (!account || account.owner_user_id !== session.user.id) {
    return fail(dbErrorMessage({ message: "GIVE_ACCOUNT_NOT_FOUND" }))
  }

  const link = linksByAccount[account.id]
  if (!link || (link.status !== "active" && link.status !== "pending")) {
    return fail(dbErrorMessage({ message: "GIVE_TINGEE_LINK_NOT_FOUND" }))
  }
  if (rawExpectedLinkId !== "" && link.id !== rawExpectedLinkId) {
    return fail("Trạng thái kết nối đã thay đổi ở phiên khác. Hãy tải lại trang trước khi thử lại.")
  }

  let unlinkResult
  try {
    unlinkResult = await unlinkOrganizerTingeeLink(dbService(), link.id, "organizer_unlinked")
  } catch (error) {
    if (error instanceof TingeeRpcError) {
      return fail(dbErrorMessage({ message: error.code }))
    }
    if (error instanceof TingeeApiError) {
      return fail("Chưa ngắt được kết nối phía cổng ngân hàng lúc này. Hãy thử lại sau ít phút.")
    }
    return fail("Chưa ngắt được kết nối tự động lúc này. Hãy thử lại sau.")
  }

  revalidatePath("/quan-ly/tai-khoan")
  if (unlinkResult.requiresBankAppRevocation) {
    return done(
      "Đã ngắt kết nối tự động trên Give. Tài khoản tiếp tục dùng hình thức tải sao kê; bạn có thể tắt thêm chia sẻ biến động trong ứng dụng ngân hàng nếu muốn."
    )
  }
  return done("Đã ngắt kết nối tự động. Tài khoản tiếp tục dùng hình thức tải sao kê ngân hàng.")
}
