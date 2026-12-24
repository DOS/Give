import { donate } from "@/app/(public)/donations/actions"
import { DonateMessageDisclosure } from "@/components/campaign/DonateSheet"
import { ActionForm, SubmitButton } from "@/components/forms"
import { PublicPiiGuardedTextarea } from "@/components/PublicPiiGuardedTextarea"
import { buttonClass } from "@/components/ui/Button"
import { Field } from "@/components/ui/Field"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  DonateImpactPreview,
  PREFILL_DONATE_AMOUNT_EVENT,
  VndAmountField,
  type DonateMilestoneSummary,
  type DonateSponsorMatchSummary,
} from "@/components/VndAmountField"
import { MAX_DONATION } from "@/lib/contributions"
import { MAX_VND_AMOUNT } from "@/lib/vnd-amount"

/**
 * Validates and sanitizes an incoming `?amount=` query parameter into a safe
 * positive integer VND amount within campaign bounds (DOS/Give#796).
 */
export function parseDonateAmountParam(
  raw: string | string[] | undefined,
  bounds: { minAmount?: number; maxAmount?: number } = {}
): number | undefined {
  if (typeof raw !== "string") return undefined
  const trimmed = raw.trim()
  if (!/^[1-9]\d{0,12}$/.test(trimmed)) return undefined
  const parsed = Number(trimmed)
  const min = Math.max(1, bounds.minAmount ?? 1)
  const max = Math.min(bounds.maxAmount ?? MAX_DONATION, MAX_VND_AMOUNT)
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) return undefined
  return parsed
}

/** Donation form for a live give campaign (section 4.1 step 5); the action opens the payment page. */
export function DonateForm({
  campaignId,
  defaultName,
  signedIn,
  ambassadorRef,
  ambassadorDisplayName,
  minAmount = 1,
  defaultAmount,
  defaultMessage,
  activeSponsorMatch,
  milestones,
  raised,
  idPrefix = "",
}: {
  campaignId: string
  defaultName: string
  signedIn: boolean
  ambassadorRef?: string | null
  ambassadorDisplayName?: string | null
  minAmount?: number
  defaultAmount?: number
  defaultMessage?: string
  activeSponsorMatch?: DonateSponsorMatchSummary | null
  milestones?: readonly DonateMilestoneSummary[]
  raised?: number | null
  idPrefix?: string
}) {
  const hasSponsorPreview = Boolean(activeSponsorMatch && activeSponsorMatch.remainingCapVnd > 0)
  const hasMilestonePreview = Boolean(milestones && milestones.length > 0 && raised !== null && raised !== undefined)
  const hasImpactContext = hasSponsorPreview || hasMilestonePreview
  const amountId = `${idPrefix}donate-amount`
  const nameId = `${idPrefix}donate-name`
  const anonId = `${idPrefix}donate-anonymous`
  const anonInfoId = `${idPrefix}donate-anonymous-info`
  const messageId = `${idPrefix}donate-message`

  return (
    <ActionForm action={donate.bind(null, campaignId)} className="space-y-4 sm:space-y-5">
      {ambassadorRef && <input type="hidden" name="ambassador_ref" value={ambassadorRef} />}
      {ambassadorDisplayName && (
        <p className="rounded-md bg-primary-soft px-3 py-2 text-sm text-fg">
          Bạn đang ủng hộ qua lời kêu gọi của <span className="font-semibold">{ambassadorDisplayName}</span>.
        </p>
      )}
      <VndAmountField
        id={amountId}
        label="Số tiền ủng hộ (đồng)"
        presetGroupLabel="Chọn nhanh số tiền ủng hộ"
        minAmount={minAmount}
        maxAmount={MAX_DONATION}
        defaultAmount={defaultAmount}
        prefillEvent={PREFILL_DONATE_AMOUNT_EVENT}
      />
      <Field htmlFor={nameId} label="Tên hiển thị">
        <input
          id={nameId}
          name="public_name"
          maxLength={80}
          defaultValue={defaultName}
          autoComplete="name"
          className="field"
        />
      </Field>
      <div className="flex min-h-11 items-center gap-1.5">
        <label htmlFor={anonId} className="inline-flex min-h-11 cursor-pointer items-center gap-3 py-2">
          <input
            id={anonId}
            type="checkbox"
            name="anonymous"
            aria-describedby={anonInfoId}
            className="size-5 shrink-0 accent-primary"
          />
          <span className="font-medium text-fg">Ủng hộ ẩn danh</span>
        </label>
        <InfoTip id={anonInfoId} label="Lưu ý về quyền riêng tư khi ủng hộ ẩn danh">
          Give sẽ không hiện tên bạn trên Give. Nhưng nếu tài khoản nhận là tài khoản minh bạch, trang sao kê công khai
          của ngân hàng vẫn có thể hiện tên người chuyển.
        </InfoTip>
      </div>
      <DonateMessageDisclosure messageId={messageId} defaultMessage={defaultMessage}>
        <Field
          htmlFor={messageId}
          label="Lời chúc gửi chiến dịch (không bắt buộc)"
          info="Hiển thị công khai trên Tường lời chúc sau khi giao dịch được khớp sao kê (tối đa 500 ký tự)."
          infoLabel="Giải thích hiển thị lời chúc gửi chiến dịch"
        >
          <PublicPiiGuardedTextarea
            id={messageId}
            warningId={`${messageId}-pii-warning`}
            surfaceLabel="lời chúc công khai"
            name="message"
            rows={3}
            maxLength={500}
            defaultValue={defaultMessage}
            placeholder="Ví dụ: Chúc chiến dịch sớm đạt mục tiêu và mang lại nhiều điều tốt đẹp!"
            className="field"
          />
        </Field>
      </DonateMessageDisclosure>
      <div>
        {hasImpactContext && (
          <DonateImpactPreview
            amountFieldId={amountId}
            defaultAmount={defaultAmount}
            minAmount={minAmount}
            maxAmount={MAX_DONATION}
            activeSponsorMatch={activeSponsorMatch}
            milestones={milestones}
            raised={raised}
          />
        )}
        <SubmitButton className={buttonClass({ size: "lg", full: true })}>Lấy mã VietQR chuyển khoản</SubmitButton>
        <p data-donate-reassurance className="mt-2 text-center text-xs text-muted">
          {signedIn
            ? "0% phí · Chuyển thẳng tài khoản chiến dịch"
            : "0% phí · Không cần đăng nhập · Chuyển thẳng tài khoản chiến dịch"}
        </p>
      </div>
    </ActionForm>
  )
}
