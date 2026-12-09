import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { AlertCircleIcon, CheckIcon, ShieldIcon } from "@/components/ui/icons"
import {
  buildDecree93ReadinessChecklist,
  DECREE_93_ADVISORY_NOTE,
  type AccountsWorkbenchSummary,
  type ChecklistTone,
  type WorkbenchOrganizer,
} from "@/lib/accounts-workbench"
import { normalizePersonName } from "@/lib/receiving-accounts"

const CHECKLIST_TONE_MAP: Record<ChecklistTone, BadgeTone> = {
  pass: "brand",
  warning: "warning",
  danger: "danger",
  neutral: "neutral",
}

/**
 * Advisory Decree 93/2021 receiving-account readiness & legal-name parity
 * checklist for `/me/accounts` (DOS/Give#454).
 *
 * Explicitly presented as an operational self-check tool (tham khảo) — never
 * claiming legal verification or replacing finance team verification.
 */
export function AccountReadinessChecklist({
  organizer,
  summary,
}: {
  organizer: WorkbenchOrganizer
  summary: AccountsWorkbenchSummary
}) {
  const items = buildDecree93ReadinessChecklist(organizer, summary)
  const normalizedLegalName = normalizePersonName(organizer.legal_name)
  const passCount = items.filter((item) => item.tone === "pass").length

  return (
    <section aria-labelledby="readiness-checklist-heading" className="min-w-0 space-y-4 card p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span
            aria-hidden
            className="hidden size-10 shrink-0 items-center justify-center rounded bg-primary-soft text-primary sm:flex"
          >
            <ShieldIcon width={20} height={20} />
          </span>
          <div className="min-w-0">
            <h2 id="readiness-checklist-heading" className="text-h3 text-fg">
              Kiểm tra sẵn sàng tài khoản (tham khảo Nghị định 93/2021)
            </h2>
            <p className="mt-1 text-sm text-muted">
              Tên pháp lý chuẩn hóa để đối chiếu ngân hàng:{" "}
              <span className="font-mono font-semibold text-fg">{normalizedLegalName || "—"}</span>
            </p>
          </div>
        </div>
        <Badge tone={passCount === items.length ? "brand" : "info"}>
          <span className="tabular-nums">
            {passCount}/{items.length} mục đạt
          </span>
        </Badge>
      </div>

      <ul className="divide-y divide-border border-t border-border">
        {items.map((item) => (
          <li key={item.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-fg">{item.title}</p>
              <p className="mt-0.5 text-sm text-muted">{item.detail}</p>
            </div>
            <div className="shrink-0">
              <Badge
                tone={CHECKLIST_TONE_MAP[item.tone]}
                icon={
                  item.tone === "pass" ? (
                    <CheckIcon width={14} height={14} />
                  ) : item.tone === "danger" || item.tone === "warning" ? (
                    <AlertCircleIcon width={14} height={14} />
                  ) : undefined
                }
              >
                {item.statusLabel}
              </Badge>
            </div>
          </li>
        ))}
      </ul>

      <p className="border-t border-border pt-3 text-xs text-muted">{DECREE_93_ADVISORY_NOTE}</p>
    </section>
  )
}
