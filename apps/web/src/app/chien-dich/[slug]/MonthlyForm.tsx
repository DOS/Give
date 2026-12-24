import { ActionForm, SubmitButton } from "@/components/forms"
import { PublicPiiGuardedTextarea } from "@/components/PublicPiiGuardedTextarea"
import { buttonClass } from "@/components/ui/Button"
import { Field } from "@/components/ui/Field"
import { InfoTip } from "@/components/ui/InfoTip"
import { VndAmountField } from "@/components/VndAmountField"
import { PLAN_ANONYMITY_WARNING, PLAN_MAX_AMOUNT, PLAN_MIN_AMOUNT } from "@/lib/plans"

import { startMonthlyPlan } from "./monthly-actions"

const DAYS = Array.from({ length: 28 }, (_, i) => i + 1)

/** Today's day of the month in Vietnam time, kept to 1-28 (a plan's day). */
export function defaultPlanDay(now = new Date()): number {
  const vnDay = new Date(now.getTime() + 7 * 60 * 60 * 1000).getUTCDate()
  return Math.min(vnDay, 28)
}

/**
 * Monthly sign-up for a signed-in donor (DOS/Give#276, design 4.3.4): an
 * amount and a day each month, on which Give sends a fresh donation code and
 * VietQR. Nothing is charged; the action opens this month's payment page.
 */
export function MonthlyForm({
  campaignId,
  defaultName,
  defaultDay = defaultPlanDay(),
  idPrefix = "",
}: {
  campaignId: string
  defaultName: string
  defaultDay?: number
  idPrefix?: string
}) {
  const amountId = `${idPrefix}monthly-amount`
  const dayId = `${idPrefix}monthly-day`
  const dayInfoId = `${idPrefix}monthly-day-info`
  const nameId = `${idPrefix}monthly-name`
  const anonId = `${idPrefix}monthly-anonymous`
  const anonHintId = `${idPrefix}monthly-anonymous-hint`
  const messageId = `${idPrefix}monthly-message`
  const messageInfoId = `${idPrefix}monthly-message-info`

  return (
    <ActionForm action={startMonthlyPlan.bind(null, campaignId)} className="space-y-6">
      <VndAmountField
        id={amountId}
        label="Số tiền mỗi tháng (đồng)"
        presetGroupLabel="Chọn nhanh số tiền mỗi tháng"
        minAmount={PLAN_MIN_AMOUNT}
        maxAmount={PLAN_MAX_AMOUNT}
      />
      <Field
        htmlFor={dayId}
        label="Ngày nhắc hằng tháng"
        info="Từ ngày 1 đến 28, để tháng nào cũng có ngày đó."
        infoId={dayInfoId}
        infoLabel="Giải thích cách chọn ngày nhắc ủng hộ hằng tháng"
      >
        <select id={dayId} name="day_of_month" defaultValue={String(defaultDay)} className="field">
          {DAYS.map((day) => (
            <option key={day} value={day}>
              Ngày {day}
            </option>
          ))}
        </select>
      </Field>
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
            aria-describedby={anonHintId}
            className="size-5 shrink-0 accent-primary"
          />
          <span className="font-medium text-fg">Ủng hộ ẩn danh</span>
        </label>
        <InfoTip id={anonHintId} label="Lưu ý về quyền riêng tư khi ủng hộ hằng tháng ẩn danh">
          {PLAN_ANONYMITY_WARNING}
        </InfoTip>
      </div>
      <Field
        htmlFor={messageId}
        label="Lời nhắn (không bắt buộc)"
        info="Hiển thị công khai trên Tường lời chúc sau khi khoản ủng hộ hằng tháng được chuyển khoản và khớp sao kê (tối đa 500 ký tự)."
        infoId={messageInfoId}
        infoLabel="Giải thích hiển thị lời nhắn ủng hộ hằng tháng"
      >
        <PublicPiiGuardedTextarea
          id={messageId}
          warningId={`${messageId}-pii-warning`}
          surfaceLabel="lời nhắn công khai"
          name="message"
          rows={3}
          maxLength={500}
          placeholder="Ví dụ: Chúc chiến dịch duy trì bền bỉ và mang lại nhiều điều tốt đẹp mỗi tháng!"
          className="field"
        />
      </Field>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
        <input type="checkbox" name="consent" required className="mt-1 size-5 shrink-0 accent-primary" />
        <span className="text-fg">
          Tôi đồng ý nhận lời nhắc và mã ủng hộ mỗi tháng qua email và thông báo trên Give; tôi dừng được bất cứ lúc
          nào.
        </span>
      </label>
      <SubmitButton className={buttonClass({ variant: "secondary", size: "lg", full: true })}>
        Đăng ký ủng hộ hằng tháng
      </SubmitButton>
      <p className="text-center text-sm text-muted">
        Bạn nhận ngay mã ủng hộ của tháng này. Dừng hoặc sửa trong mục Ủng hộ của tôi.
      </p>
    </ActionForm>
  )
}
