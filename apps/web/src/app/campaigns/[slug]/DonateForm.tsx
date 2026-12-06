import { donate } from "@/app/(public)/donations/actions"
import { ActionForm, SubmitButton } from "@/components/forms"
import { buttonClass } from "@/components/ui/Button"
import { Field } from "@/components/ui/Field"
import { VndAmountField } from "@/components/VndAmountField"
import { MAX_DONATION } from "@/lib/contributions"

/** Donation form for a live give campaign (section 4.1 step 5); the action opens the payment page. */
export function DonateForm({
  campaignId,
  defaultName,
  signedIn,
  ambassadorRef,
  ambassadorDisplayName,
  minAmount = 1,
}: {
  campaignId: string
  defaultName: string
  signedIn: boolean
  ambassadorRef?: string | null
  ambassadorDisplayName?: string | null
  minAmount?: number
}) {
  return (
    <ActionForm action={donate.bind(null, campaignId)} className="space-y-6">
      {ambassadorRef && <input type="hidden" name="ambassador_ref" value={ambassadorRef} />}
      {ambassadorDisplayName && (
        <p className="rounded-md bg-primary-soft px-3 py-2 text-sm text-fg">
          Bạn đang ủng hộ qua lời kêu gọi của <span className="font-semibold">{ambassadorDisplayName}</span>.
        </p>
      )}
      <VndAmountField
        id="donate-amount"
        label="Số tiền ủng hộ (đồng)"
        presetGroupLabel="Chọn nhanh số tiền ủng hộ"
        minAmount={minAmount}
        maxAmount={MAX_DONATION}
      />
      <Field htmlFor="donate-name" label="Tên hiển thị">
        <input
          id="donate-name"
          name="public_name"
          maxLength={80}
          defaultValue={defaultName}
          autoComplete="name"
          className="field"
        />
      </Field>
      <div>
        <label className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
          <input
            type="checkbox"
            name="anonymous"
            aria-describedby="donate-anonymous-hint"
            className="mt-1 size-5 shrink-0 accent-primary"
          />
          <span className="font-medium text-fg">Ủng hộ ẩn danh</span>
        </label>
        <p id="donate-anonymous-hint" className="hint">
          Give sẽ không hiện tên bạn trên Give. Nhưng nếu tài khoản nhận là tài khoản minh bạch, trang sao kê công khai
          của ngân hàng vẫn có thể hiện tên người chuyển.
        </p>
      </div>
      <Field
        htmlFor="donate-message"
        hintId="donate-message-hint"
        label="Lời chúc gửi chiến dịch (không bắt buộc)"
        hint="Hiển thị công khai trên Tường lời chúc sau khi giao dịch được khớp sao kê (tối đa 500 ký tự)."
      >
        <textarea
          id="donate-message"
          aria-describedby="donate-message-hint"
          name="message"
          rows={3}
          maxLength={500}
          placeholder="Ví dụ: Chúc chiến dịch sớm đạt mục tiêu và mang lại nhiều điều tốt đẹp!"
          className="field"
        />
      </Field>
      <SubmitButton className={buttonClass({ size: "lg", full: true })}>Ủng hộ</SubmitButton>
      <p className="text-center text-sm text-muted">
        {signedIn ? "" : "Không cần đăng nhập. "}Bạn sẽ nhận mã VietQR để chuyển khoản thẳng vào tài khoản nhận của
        chiến dịch.
      </p>
    </ActionForm>
  )
}
