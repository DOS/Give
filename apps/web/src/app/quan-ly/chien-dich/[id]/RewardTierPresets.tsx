"use client"

import clsx from "clsx"
import { useCallback, useEffect, useRef, useState } from "react"

import { buttonClass } from "@/components/ui/Button"
import { InfoTip } from "@/components/ui/InfoTip"
import { formatVnd } from "@/lib/format"
import {
  buildPresetFormDraft,
  findMatchingPreset,
  findUneditedTierPresetPlaceholders,
  getRewardTierVerticalFamily,
  hasCustomTierFormInput,
  REWARD_TIER_VERTICAL_FAMILIES,
  resolvePresetMinAmount,
  type RewardTierFormDraft,
  type RewardTierPreset,
  type RewardTierVerticalId,
} from "@/lib/reward-tier-presets"

function setDomTextValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set
  if (setter) {
    setter.call(el, value)
  } else {
    el.value = value
  }
  el.dispatchEvent(new Event("input", { bubbles: true }))
  el.dispatchEvent(new Event("change", { bubbles: true }))
}

function setDomCheckboxValue(el: HTMLInputElement, checked: boolean): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "checked")?.set
  if (setter) {
    setter.call(el, checked)
  } else {
    el.checked = checked
  }
  el.dispatchEvent(new Event("input", { bubbles: true }))
  el.dispatchEvent(new Event("change", { bubbles: true }))
}

function readFormDraft(prefix: string): RewardTierFormDraft {
  if (typeof document === "undefined") {
    return {
      title: "",
      min_amount: "",
      quantity_limit: "",
      description: "",
      is_early_bird: false,
      requires_shipping: false,
      shipping_note: "",
      available_until: "",
    }
  }
  const titleEl = document.getElementById(`${prefix}_title`) as HTMLInputElement | null
  const minAmountEl = document.getElementById(`${prefix}_min_amount`) as HTMLInputElement | null
  const quantityLimitEl = document.getElementById(`${prefix}_quantity_limit`) as HTMLInputElement | null
  const descriptionEl = document.getElementById(`${prefix}_description`) as HTMLTextAreaElement | null
  const isEarlyBirdEl = document.getElementById(`${prefix}_is_early_bird`) as HTMLInputElement | null
  const availableUntilEl = document.getElementById(`${prefix}_available_until`) as HTMLInputElement | null
  const requiresShippingEl = document.getElementById(`${prefix}_requires_shipping`) as HTMLInputElement | null
  const shippingNoteEl = document.getElementById(`${prefix}_shipping_note`) as HTMLInputElement | null

  return {
    title: titleEl?.value ?? "",
    min_amount: minAmountEl?.value ?? "",
    quantity_limit: quantityLimitEl?.value ?? "",
    description: descriptionEl?.value ?? "",
    is_early_bird: Boolean(isEarlyBirdEl?.checked),
    requires_shipping: Boolean(requiresShippingEl?.checked),
    shipping_note: shippingNoteEl?.value ?? "",
    available_until: availableUntilEl?.value ?? "",
  }
}

export interface RewardTierPresetsProps {
  /** Prefix matching native form control IDs in `TierFields` (e.g. `"new_tier"`). */
  prefix: string
  /** Campaign minimum contribution (VND) used as floor for prefilled preset amounts. */
  minContribution: number
}

/**
 * 1-tap Vietnamese crowdfunding reward tier preset picker inside the add-tier
 * form of `/quan-ly/chien-dich/[id]` (DOS/Give#1836, Give v141C).
 *
 * Strictly browser-local: prefills editable form inputs so the creator can
 * review and customize before clicking Save. Never auto-submits to the server,
 * and asks for inline confirmation before overwriting custom typed input.
 */
export function RewardTierPresets({ prefix, minContribution }: RewardTierPresetsProps) {
  const [selectedVertical, setSelectedVertical] = useState<RewardTierVerticalId>(REWARD_TIER_VERTICAL_FAMILIES[0].id)
  const [activePresetId, setActivePresetId] = useState<string | null>(null)
  const [pendingOverwrite, setPendingOverwrite] = useState<RewardTierPreset | null>(null)
  const [uneditedPlaceholders, setUneditedPlaceholders] = useState<string[]>([])
  const [statusMessage, setStatusMessage] = useState("")

  const containerRef = useRef<HTMLDivElement>(null)
  const confirmRef = useRef<HTMLDivElement>(null)
  const isApplyingRef = useRef(false)

  const activeFamily = getRewardTierVerticalFamily(selectedVertical)

  useEffect(() => {
    if (pendingOverwrite) {
      confirmRef.current?.focus()
    }
  }, [pendingOverwrite])

  const syncFromDom = useCallback(() => {
    const draft = readFormDraft(prefix)
    const matched = findMatchingPreset(draft, minContribution)
    setActivePresetId(matched?.id ?? null)
    setUneditedPlaceholders(
      findUneditedTierPresetPlaceholders({
        title: draft.title,
        description: draft.description,
        shipping_note: draft.shipping_note,
        requires_shipping: draft.requires_shipping,
      })
    )
    if (!hasCustomTierFormInput(draft, minContribution)) {
      setPendingOverwrite(null)
    }
  }, [minContribution, prefix])

  useEffect(() => {
    if (typeof document === "undefined") return
    const fieldIds = [
      `${prefix}_title`,
      `${prefix}_min_amount`,
      `${prefix}_quantity_limit`,
      `${prefix}_description`,
      `${prefix}_is_early_bird`,
      `${prefix}_available_until`,
      `${prefix}_requires_shipping`,
      `${prefix}_shipping_note`,
    ]
    const elements = fieldIds
      .map((id) => document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null)
      .filter((el): el is HTMLInputElement | HTMLTextAreaElement => el !== null)
    const formEl = elements.find((el) => el.form)?.form ?? null

    let cancelled = false
    let resetTimer: ReturnType<typeof setTimeout> | undefined

    const handleFieldEvent = () => {
      if (isApplyingRef.current) return
      syncFromDom()
    }
    const handleReset = () => {
      setActivePresetId(null)
      setPendingOverwrite(null)
      setUneditedPlaceholders([])
      setStatusMessage("")
      if (resetTimer !== undefined) clearTimeout(resetTimer)
      resetTimer = setTimeout(() => {
        if (!cancelled) syncFromDom()
      }, 0)
    }

    for (const el of elements) {
      el.addEventListener("input", handleFieldEvent)
      el.addEventListener("change", handleFieldEvent)
    }
    formEl?.addEventListener("reset", handleReset)

    return () => {
      cancelled = true
      if (resetTimer !== undefined) clearTimeout(resetTimer)
      for (const el of elements) {
        el.removeEventListener("input", handleFieldEvent)
        el.removeEventListener("change", handleFieldEvent)
      }
      formEl?.removeEventListener("reset", handleReset)
    }
  }, [prefix, syncFromDom])

  const applyPreset = useCallback(
    (preset: RewardTierPreset) => {
      if (typeof document === "undefined") return
      const next = buildPresetFormDraft(preset, minContribution)

      const titleEl = document.getElementById(`${prefix}_title`) as HTMLInputElement | null
      const minAmountEl = document.getElementById(`${prefix}_min_amount`) as HTMLInputElement | null
      const quantityLimitEl = document.getElementById(`${prefix}_quantity_limit`) as HTMLInputElement | null
      const descriptionEl = document.getElementById(`${prefix}_description`) as HTMLTextAreaElement | null
      const isEarlyBirdEl = document.getElementById(`${prefix}_is_early_bird`) as HTMLInputElement | null
      const availableUntilEl = document.getElementById(`${prefix}_available_until`) as HTMLInputElement | null
      const requiresShippingEl = document.getElementById(`${prefix}_requires_shipping`) as HTMLInputElement | null
      const shippingNoteEl = document.getElementById(`${prefix}_shipping_note`) as HTMLInputElement | null

      isApplyingRef.current = true
      try {
        if (titleEl) setDomTextValue(titleEl, next.title)
        if (minAmountEl) setDomTextValue(minAmountEl, next.min_amount)
        if (quantityLimitEl) setDomTextValue(quantityLimitEl, next.quantity_limit)
        if (descriptionEl) setDomTextValue(descriptionEl, next.description)
        if (isEarlyBirdEl) setDomCheckboxValue(isEarlyBirdEl, next.is_early_bird)
        if (availableUntilEl) setDomTextValue(availableUntilEl, next.available_until ?? "")
        if (requiresShippingEl) setDomCheckboxValue(requiresShippingEl, next.requires_shipping)
        if (shippingNoteEl) setDomTextValue(shippingNoteEl, next.shipping_note)
      } finally {
        isApplyingRef.current = false
      }

      setActivePresetId(preset.id)
      setPendingOverwrite(null)
      setUneditedPlaceholders(
        findUneditedTierPresetPlaceholders({
          title: next.title,
          description: next.description,
          shipping_note: next.shipping_note,
          requires_shipping: next.requires_shipping,
        })
      )
      setStatusMessage(
        `Đã điền mẫu "${preset.chipLabel}". Hãy chỉnh sửa phần trong ngoặc vuông [ ] rồi bấm Thêm mức để lưu.`
      )
      titleEl?.focus()
    },
    [minContribution, prefix]
  )

  const handlePresetClick = useCallback(
    (preset: RewardTierPreset) => {
      const draft = readFormDraft(prefix)
      if (hasCustomTierFormInput(draft, minContribution)) {
        setPendingOverwrite(preset)
        setStatusMessage(
          `Biểu mẫu đang có nội dung bạn tự nhập. Hãy xác nhận ghi đè bằng mẫu "${preset.chipLabel}" hoặc giữ nội dung đang nhập.`
        )
        return
      }
      applyPreset(preset)
    },
    [applyPreset, minContribution, prefix]
  )

  const handleCancelOverwrite = useCallback(() => {
    const cancelledId = pendingOverwrite?.id
    setPendingOverwrite(null)
    setStatusMessage("")
    const chipEl = cancelledId
      ? (Array.from(containerRef.current?.querySelectorAll<HTMLButtonElement>("[data-tier-preset-chip]") ?? []).find(
          (btn) => btn.dataset.tierPresetChip === cancelledId
        ) ?? null)
      : null
    if (chipEl) {
      chipEl.focus()
      return
    }
    if (typeof document !== "undefined") {
      const titleEl = document.getElementById(`${prefix}_title`) as HTMLInputElement | null
      titleEl?.focus()
    }
  }, [pendingOverwrite, prefix])

  return (
    <div
      ref={containerRef}
      data-reward-tier-presets="true"
      data-tier-presets-prefix={prefix}
      className="min-w-0 border-b border-border pb-4"
    >
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-medium text-fg">Điền nhanh từ mẫu phần thưởng gợi ý</p>
          <InfoTip label="Cách dùng mẫu phần thưởng gợi ý">
            Chọn nhóm sản phẩm phù hợp rồi chạm một mẫu để điền sẵn biểu mẫu bên dưới. Hệ thống không tự lưu; bạn có thể
            tùy chỉnh tên, giá tiền, số suất và mô tả trước khi bấm Thêm mức.
          </InfoTip>
        </div>

        <div role="group" aria-label="Nhóm ngành dự án" className="flex min-w-0 flex-wrap gap-2">
          {REWARD_TIER_VERTICAL_FAMILIES.map((family) => {
            const isSelected = family.id === activeFamily.id
            return (
              <button
                key={family.id}
                type="button"
                data-tier-preset-vertical={family.id}
                aria-pressed={isSelected}
                onClick={() => {
                  setSelectedVertical(family.id)
                  setPendingOverwrite(null)
                }}
                className={clsx(
                  "inline-flex min-h-11 max-w-full min-w-0 cursor-pointer items-center rounded px-3 py-2 text-left text-sm font-medium break-words transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none",
                  isSelected ? "bg-primary-soft font-semibold text-primary" : "bg-surface text-fg hover:bg-border"
                )}
              >
                {family.label}
              </button>
            )
          })}
        </div>

        <div
          role="group"
          aria-label={`Mẫu phần thưởng cho ${activeFamily.label}`}
          className="flex min-w-0 flex-wrap gap-2"
        >
          {activeFamily.presets.map((preset) => {
            const isActive = activePresetId === preset.id
            const effectiveAmount = resolvePresetMinAmount(preset, minContribution)
            return (
              <button
                key={preset.id}
                type="button"
                data-tier-preset-chip={preset.id}
                aria-pressed={isActive}
                onClick={() => handlePresetClick(preset)}
                className={clsx(
                  "inline-flex min-h-11 max-w-full min-w-0 cursor-pointer flex-wrap items-center gap-x-2 gap-y-1 rounded px-3 py-2 text-left text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none",
                  isActive ? "bg-primary-soft text-primary" : "bg-surface text-fg hover:bg-border"
                )}
              >
                <span className="font-medium break-words">
                  {isActive && <span aria-hidden="true">✓ </span>}
                  {preset.chipLabel}
                </span>
                <span className={clsx("text-sm tabular-nums", isActive ? "text-primary" : "text-muted")}>
                  {formatVnd(effectiveAmount)}
                </span>
              </button>
            )
          })}
        </div>

        {pendingOverwrite && (
          <div
            ref={confirmRef}
            tabIndex={-1}
            role="group"
            aria-label="Xác nhận ghi đè nội dung phần thưởng"
            data-tier-preset-overwrite-confirm={pendingOverwrite.id}
            className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-md bg-warning-soft p-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <p className="min-w-0 flex-1 basis-60 break-words">
              Biểu mẫu đang có nội dung bạn tự nhập. Ghi đè bằng mẫu &ldquo;{pendingOverwrite.chipLabel}&rdquo;?
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-tier-preset-confirm-apply="true"
                onClick={() => applyPreset(pendingOverwrite)}
                className={buttonClass({ variant: "secondary", size: "sm", className: "min-h-11" })}
              >
                Ghi đè bằng mẫu này
              </button>
              <button
                type="button"
                data-tier-preset-confirm-cancel="true"
                onClick={handleCancelOverwrite}
                className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}
              >
                Giữ nội dung đang nhập
              </button>
            </div>
          </div>
        )}
      </div>

      <div role="status" aria-live="polite" className="space-y-2">
        {statusMessage && (
          <p data-tier-preset-status="true" className="mt-3 text-sm text-primary">
            {statusMessage}
          </p>
        )}
        {uneditedPlaceholders.length > 0 && (
          <p
            data-tier-preset-placeholder-warning="true"
            className="mt-3 rounded-md bg-warning-soft px-3 py-2 text-sm text-fg"
          >
            Còn {uneditedPlaceholders.length} mục gợi ý chưa thay ({uneditedPlaceholders.slice(0, 2).join(", ")}
            {uneditedPlaceholders.length > 2 ? ` và ${uneditedPlaceholders.length - 2} mục khác` : ""}). Hãy thay bằng
            thông tin thực tế của dự án trước khi bấm Thêm mức.
          </p>
        )}
      </div>
    </div>
  )
}
