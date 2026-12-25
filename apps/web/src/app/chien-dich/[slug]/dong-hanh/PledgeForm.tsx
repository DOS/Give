"use client"

import clsx from "clsx"
import { useState } from "react"

import { ActionForm, SubmitButton } from "@/components/forms"
import { PublicPiiGuardedTextarea } from "@/components/PublicPiiGuardedTextarea"
import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { Field } from "@/components/ui/Field"
import { InfoTip } from "@/components/ui/InfoTip"
import { VndAmountField } from "@/components/VndAmountField"
import type { ActionResult } from "@/lib/errors"
import { formatDateTime, formatVnd } from "@/lib/format"
import {
  deliveryMonth,
  isSoldOut,
  isTierExpired,
  MAX_PLEDGE,
  NO_REWARD,
  type PublicRewardTier,
  type ShippingAddress,
} from "@/lib/pledges"

export interface PledgeDefaults {
  tier: string
  amount: number | null
  public_name: string
  anonymous: boolean
  message: string
  shipping: ShippingAddress | null
}

/** A choice card's border and tint: chosen, open, or sold out. */
function choiceClass(chosen: boolean, soldOut = false): string {
  return clsx(
    "flex gap-3 rounded-md border p-4 transition-colors duration-150",
    soldOut
      ? "cursor-not-allowed border-border bg-surface"
      : chosen
        ? "cursor-pointer border-primary bg-primary-soft ring-1 ring-primary"
        : "cursor-pointer border-border bg-raised hover:bg-surface"
  )
}

/**
 * Step 2 of section 4.2: choose a reward tier or no reward, the amount (at
 * least the tier's minimum), and the delivery address when the tier ships
 * something. `action` is savePledge bound to the campaign and, when the
 * backer has one, their open pledge (which it then changes). Sold-out tiers show but cannot be chosen; the database checks every
 * rule again.
 */
export function PledgeForm({
  action,
  changing,
  tiers,
  minContribution,
  defaults,
  currentTierId = null,
  nowIso,
  ambassadorRef,
}: {
  action: (state: ActionResult, form: FormData) => Promise<ActionResult>
  /** The backer already has an open pledge, which this form replaces. */
  changing: boolean
  tiers: PublicRewardTier[]
  minContribution: number
  defaults: PledgeDefaults
  /** The tier currently held by the backer's open pledge (even if expired). */
  currentTierId?: string | null
  /** Server render timestamp so SSR and hydration evaluate tier expiry identically. */
  nowIso?: string
  /** Validated ambassador `?ref=` code to attach fail-open on new pledge creation (DOS/Give#319). */
  ambassadorRef?: string | null
}) {
  const now = nowIso ? new Date(nowIso) : new Date()
  const [tierId, setTierId] = useState(defaults.tier)
  const minimumFor = (id: string) =>
    Math.max(minContribution, tiers.find((t) => t.id === id)?.min_amount ?? minContribution)
  const [amountState, setAmountState] = useState<{ value: number | null; syncKey: number }>(() => ({
    value: defaults.amount ?? minimumFor(defaults.tier),
    syncKey: 0,
  }))
  const tier = tiers.find((t) => t.id === tierId) ?? null
  const minimum = minimumFor(tierId)
  const publicWishSurfaceLabel = tier?.requires_shipping
    ? "Tường lời chúc công khai (hãy ghi SĐT và lưu ý giao quà ở mục Địa chỉ nhận quà riêng tư phía trên thay vì ở đây)"
    : "Tường lời chúc công khai (SĐT và lưu ý giao quà chỉ nên điền ở mục Địa chỉ nhận quà riêng tư khi chọn quà có giao hàng)"

  function choose(id: string) {
    const prevMinimum = minimumFor(tierId)
    const nextMinimum = minimumFor(id)
    setTierId(id)
    // Raise the amount to the new minimum; keep a larger amount the backer typed.
    setAmountState((prev) => {
      if (prev.value === null || prev.value < nextMinimum || prev.value === prevMinimum) {
        return { value: nextMinimum, syncKey: prev.syncKey + 1 }
      }
      return prev
    })
  }

  return (
    <ActionForm action={action} className="space-y-6 sm:space-y-8">
      {!changing && ambassadorRef && <input type="hidden" name="ambassador_ref" value={ambassadorRef} />}
      <fieldset className="space-y-3">
        <legend className="mb-3 text-h2 text-fg sm:mb-6">Chọn phần quà</legend>
        {tiers.map((t) => {
          const expired = isTierExpired(t, now)
          const soldOut = isSoldOut(t) && t.id !== defaults.tier
          const disabled = expired || soldOut
          const isCurrentExpired = expired && currentTierId === t.id
          const month = deliveryMonth(t.estimated_delivery)
          return (
            <label key={t.id} className={choiceClass(tierId === t.id, disabled)}>
              <input
                type="radio"
                name="tier"
                value={t.id}
                checked={tierId === t.id}
                disabled={disabled}
                required
                onChange={() => choose(t.id)}
                className="mt-1 size-5 shrink-0 accent-primary"
              />
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="min-w-0 font-semibold break-words text-fg">{t.title}</span>
                    {t.is_early_bird && (
                      <Badge tone="warning" wrap>
                        Ưu đãi Early Bird
                      </Badge>
                    )}
                    {isCurrentExpired && (
                      <Badge tone="brand" wrap>
                        Mức hiện tại của bạn
                      </Badge>
                    )}
                  </span>
                  <span className="font-bold text-fg tabular-nums">Từ {formatVnd(t.min_amount)}</span>
                </span>
                {t.available_until && (
                  <span
                    className={clsx(
                      "mt-1 block text-sm tabular-nums",
                      expired ? "text-muted" : "font-medium text-warning"
                    )}
                  >
                    {expired
                      ? `Đã hết hạn ưu đãi lúc ${formatDateTime(t.available_until)}`
                      : `Ưu đãi đến ${formatDateTime(t.available_until)}`}
                  </span>
                )}
                {t.description && (
                  <span className="mt-1 block break-words whitespace-pre-line text-fg">{t.description}</span>
                )}
                <span className="mt-3 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted tabular-nums">
                  {month && <span>Dự kiến giao: {month}</span>}
                  {t.requires_shipping && <span>Cần địa chỉ nhận quà</span>}
                  {expired ? (
                    <Badge tone="danger" wrap>
                      Đã hết hạn ưu đãi
                    </Badge>
                  ) : soldOut ? (
                    <Badge tone="danger" wrap>
                      Đã hết suất
                    </Badge>
                  ) : (
                    t.quantity_remaining !== null && <span>Còn {t.quantity_remaining} suất</span>
                  )}
                </span>
              </span>
            </label>
          )
        })}
        <label className={choiceClass(tierId === NO_REWARD)}>
          <input
            type="radio"
            name="tier"
            value={NO_REWARD}
            checked={tierId === NO_REWARD}
            required
            onChange={() => choose(NO_REWARD)}
            className="mt-1 size-5 shrink-0 accent-primary"
          />
          <span className="min-w-0">
            <span className="font-semibold text-fg">Ủng hộ không nhận quà</span>
            <span className="mt-1 block text-fg">
              Đồng hành cùng dự án với số tiền bạn chọn, từ {formatVnd(minContribution)}.
            </span>
          </span>
        </label>
      </fieldset>

      <VndAmountField
        id="pledge-amount"
        name="amount"
        label="Số tiền cam kết (đồng)"
        presetGroupLabel="Chọn nhanh số tiền cam kết"
        minAmount={minimum}
        maxAmount={MAX_PLEDGE}
        value={amountState.value}
        syncKey={amountState.syncKey}
        onAmountChange={(nextAmount) => setAmountState((prev) => ({ ...prev, value: nextAmount }))}
        hint={`Tối thiểu ${formatVnd(minimum)} cho lựa chọn này.`}
        hintId="pledge-amount-hint"
      />

      {tier?.requires_shipping && (
        <fieldset className="space-y-6">
          <legend className="mb-6 text-h3 text-fg">Địa chỉ nhận quà</legend>
          {tier.shipping_note && <p className="whitespace-pre-line text-fg">{tier.shipping_note}</p>}
          <Field htmlFor="ship-recipient" label="Người nhận">
            <input
              id="ship-recipient"
              name="ship_recipient"
              required
              maxLength={80}
              autoComplete="shipping name"
              defaultValue={defaults.shipping?.recipient ?? ""}
              className="field"
            />
          </Field>
          <Field htmlFor="ship-phone" label="Số điện thoại">
            <input
              id="ship-phone"
              name="ship_phone"
              required
              inputMode="tel"
              maxLength={20}
              autoComplete="shipping tel"
              defaultValue={defaults.shipping?.phone ?? ""}
              className="field"
            />
          </Field>
          <Field
            htmlFor="ship-address"
            label="Địa chỉ"
            info="Chỉ người tạo dự án thấy địa chỉ này, để gửi quà. Give không tính phí vận chuyển; nếu có, người tạo dự án ghi rõ ở phần quà."
            infoId="ship-address-info"
            infoLabel="Lưu ý về quyền riêng tư địa chỉ nhận quà và phí vận chuyển"
          >
            <textarea
              id="ship-address"
              name="ship_address"
              required
              rows={2}
              maxLength={300}
              autoComplete="shipping street-address"
              defaultValue={defaults.shipping?.address ?? ""}
              className="field"
            />
          </Field>
        </fieldset>
      )}

      <fieldset className="space-y-6">
        <legend className="mb-6 text-h3 text-fg">Thông tin hiển thị</legend>
        <Field htmlFor="pledge-name" label="Tên hiển thị">
          <input
            id="pledge-name"
            name="public_name"
            maxLength={80}
            defaultValue={defaults.public_name}
            autoComplete="name"
            className="field"
          />
        </Field>
        <div className="flex min-h-11 items-center gap-1.5">
          <label htmlFor="pledge-anonymous" className="inline-flex min-h-11 cursor-pointer items-center gap-3 py-2">
            <input
              id="pledge-anonymous"
              type="checkbox"
              name="anonymous"
              defaultChecked={defaults.anonymous}
              aria-describedby="pledge-anonymous-info"
              className="size-5 shrink-0 accent-primary"
            />
            <span className="font-medium text-fg">Ủng hộ ẩn danh</span>
          </label>
          <InfoTip id="pledge-anonymous-info" label="Lưu ý về quyền riêng tư khi ủng hộ ẩn danh">
            Give sẽ không hiện tên bạn trên Give. Trang sao kê công khai của ngân hàng vẫn có thể hiện tên người chuyển.
          </InfoTip>
        </div>
        <Field
          htmlFor="pledge-message"
          label="Lời chúc gửi dự án (không bắt buộc)"
          info="Hiển thị công khai trên Tường lời chúc sau khi cam kết được thanh toán và khớp sao kê (tối đa 500 ký tự). Không ghi SĐT hoặc lưu ý giao quà tại đây — thông tin giao nhận thuộc mục Địa chỉ nhận quà riêng tư."
          infoId="pledge-message-info"
          infoLabel="Giải thích hiển thị lời chúc gửi dự án"
        >
          <PublicPiiGuardedTextarea
            id="pledge-message"
            warningId="pledge-message-pii-warning"
            surfaceLabel={publicWishSurfaceLabel}
            name="message"
            rows={3}
            maxLength={500}
            defaultValue={defaults.message}
            placeholder="Ví dụ: Mong dự án sớm thành hiện thực!"
            className="field"
          />
        </Field>
      </fieldset>

      <div className="space-y-3 border-t border-border pt-6">
        <SubmitButton className={buttonClass({ size: "lg", full: true })}>
          {changing ? "Lưu thay đổi" : "Cam kết ủng hộ"}
        </SubmitButton>
        <p className="text-center text-sm text-muted">
          Bạn chưa phải chuyển tiền bây giờ. Nếu dự án đạt mục tiêu, Give báo bạn chuyển khoản thẳng vào tài khoản của
          người tạo dự án; nếu không đạt, cam kết tự hủy.
        </p>
      </div>
    </ActionForm>
  )
}
