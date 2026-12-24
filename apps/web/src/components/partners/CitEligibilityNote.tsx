import { InfoTip } from "@/components/ui/InfoTip"
import { CIT_ELIGIBILITY_DETAIL, CIT_ELIGIBILITY_SUMMARY, CIT_ELIGIBILITY_TITLE } from "@/lib/partner-calculators"

/**
 * Neutral corporate income tax note shared by `/doanh-nghiep` and the
 * `/de-xuat-csr` A4 preview (DOS/Give#1208). Shows no tax amounts. The adviser
 * caveat stays in the visible text because `InfoTip` content is not printed.
 */
export function CitEligibilityNote() {
  return (
    <div data-cit-eligibility-note className="space-y-2 rounded-md bg-surface p-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <p className="text-sm font-semibold text-fg">{CIT_ELIGIBILITY_TITLE}</p>
        <InfoTip label="Căn cứ pháp lý về chi phí tài trợ được trừ thuế TNDN">{CIT_ELIGIBILITY_DETAIL}</InfoTip>
      </div>
      <p className="max-w-[68ch] text-sm text-muted">{CIT_ELIGIBILITY_SUMMARY}</p>
    </div>
  )
}
