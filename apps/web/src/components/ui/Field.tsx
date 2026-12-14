import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react"

import { AlertCircleIcon } from "@/components/ui/icons"
import { InfoTip, type InfoTipVariant } from "@/components/ui/InfoTip"
import { Label } from "@/components/ui/Label"
import { cn } from "@/lib/utils"

interface FieldControlProps {
  id?: string
  "aria-invalid"?: boolean | "true" | "false"
  "aria-describedby"?: string
}

function mergeDescribedBy(existing: string | undefined, extraIds: Array<string | undefined>): string | undefined {
  const tokens = (existing ?? "").split(/\s+/).filter(Boolean)
  for (const id of extraIds) {
    if (id && !tokens.includes(id)) tokens.push(id)
  }
  return tokens.length > 0 ? tokens.join(" ") : undefined
}

/**
 * A labelled form field: the Radix Label above, an optional inline `InfoTip`
 * for progressive disclosure (DESIGN.md 6), the control, an optional hint, and
 * an optional accessible error message (DESIGN.md 6 & modern-web-guidance
 * `accessible-error-announcement`).
 *
 * Pass the control as children with the same `id` as `htmlFor`. To associate a
 * hint, pass `hintId` and include it in the control's `aria-describedby`
 * alongside any existing description ids. When `info` is provided, `Field`
 * renders an inline `<InfoTip>` beside the label and appends its popover id to
 * `aria-describedby` when the direct child matches `id === htmlFor`. When
 * `error` is present and the direct child matches `id === htmlFor`, `Field`
 * automatically marks it `aria-invalid` and appends the error id to
 * `aria-describedby` only while the error is active.
 */
export function Field({
  htmlFor,
  label,
  hint,
  hintId,
  error,
  errorId,
  info,
  infoLabel,
  infoVariant,
  infoId,
  className,
  children,
}: {
  htmlFor: string
  label: ReactNode
  hint?: ReactNode
  hintId?: string
  error?: string | null
  errorId?: string
  info?: ReactNode
  infoLabel?: string
  infoVariant?: InfoTipVariant
  infoId?: string
  className?: string
  children: ReactNode
}) {
  const hasError = Boolean(error)
  const hasInfo = info !== undefined && info !== null && info !== false
  const resolvedErrorId = hasError ? (errorId ?? `${htmlFor}-error`) : undefined
  const resolvedInfoId = hasInfo ? (infoId ?? `${htmlFor}-info`) : undefined

  let control = children
  if ((hasError || hasInfo) && isValidElement<FieldControlProps>(children) && children.props.id === htmlFor) {
    const extraIds = hasError ? [hintId, resolvedInfoId, resolvedErrorId] : [resolvedInfoId]
    const describedBy = mergeDescribedBy(children.props["aria-describedby"], extraIds)
    control = cloneElement(children as ReactElement<FieldControlProps>, {
      ...(hasError ? { "aria-invalid": children.props["aria-invalid"] ?? true } : {}),
      ...(describedBy ? { "aria-describedby": describedBy } : {}),
    })
  }

  const labelText = typeof label === "string" ? label : "trường này"
  const resolvedInfoLabel = infoLabel ?? `Giải thích thêm về ${labelText}`

  return (
    <div data-slot="field" className={cn(className)}>
      {hasInfo ? (
        <div className="mb-2 flex items-center gap-1.5">
          <Label htmlFor={htmlFor} className="mb-0">
            {label}
          </Label>
          <InfoTip id={resolvedInfoId} label={resolvedInfoLabel} variant={infoVariant}>
            {info}
          </InfoTip>
        </div>
      ) : (
        <Label htmlFor={htmlFor}>{label}</Label>
      )}
      {control}
      {hint && (
        <p id={hintId} className="hint">
          {hint}
        </p>
      )}
      {hasError && (
        <p
          id={resolvedErrorId}
          role="alert"
          data-slot="field-error"
          className="mt-2 flex items-start gap-1.5 text-sm text-danger"
        >
          <AlertCircleIcon width={16} height={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </div>
  )
}
