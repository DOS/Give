import type { ReactNode } from "react"

import { Badge } from "@/components/ui/Badge"
import { BankIcon, LedgerIcon, QrCodeIcon } from "@/components/ui/icons"

interface MoneyFlowStep {
  stepLabel: string
  title: string
  description: string
  metaLabel: string
  metaValue: string
  emphasizeMeta?: boolean
  icon: ReactNode
}

const MONEY_FLOW_STEPS: readonly MoneyFlowStep[] = [
  {
    stepLabel: "Bước 1",
    title: "Người ủng hộ (VietQR)",
    description: "Quét mã VietQR chuyển khoản trực tiếp từ ứng dụng ngân hàng với mã đối soát GV điền sẵn.",
    metaLabel: "Phương thức",
    metaValue: "VietQR · Mã GV tự động",
    icon: <QrCodeIcon width={24} height={24} />,
  },
  {
    stepLabel: "Bước 2",
    title: "Tài khoản riêng chiến dịch",
    description:
      "100% tiền vào thẳng tài khoản ngân hàng đã xác minh của chiến dịch — Give không thu hộ và không giữ tiền.",
    metaLabel: "Ví trung gian",
    metaValue: "0% qua ví trung gian",
    emphasizeMeta: true,
    icon: <BankIcon width={24} height={24} />,
  },
  {
    stepLabel: "Bước 3",
    title: "Give khớp mã GV & công khai sao kê",
    description:
      "Tự động đối soát giao dịch, công khai sao kê cùng hóa đơn giải ngân từng mốc; khoản chi thiếu chứng từ đều được đánh dấu rõ.",
    metaLabel: "Sao kê & hóa đơn",
    metaValue: "Công khai từng giao dịch",
    icon: <LedgerIcon width={24} height={24} />,
  },
]

const STEP_ICON_CLASS = "inline-flex size-11 shrink-0 items-center justify-center rounded bg-primary-soft text-primary"

const STEP_FOOTER_CLASS =
  "mt-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-dashed border-border pt-3 text-sm tabular-nums"

const DESKTOP_CONNECTOR_CLASS =
  "pointer-events-none absolute top-1/2 left-full hidden w-6 -translate-y-1/2 items-center justify-center text-primary md:flex"

/**
 * Editorial 3-step visual money-flow diagram for the home `#minh-bach` section
 * (DESIGN.md v2 Sections 4, 5 & 8, DOS/Give#760):
 * 1. Supporter transfers directly via VietQR (`GV` memo).
 * 2. Dedicated verified campaign bank account (`0%` through intermediary wallets).
 * 3. Give auto-reconciles `GV` codes and publishes statements + disbursement invoices.
 *
 * Horizontal 3-column flow on desktop (`md:grid-cols-3 md:gap-6`) with semantic SVG
 * arrows spanning the 24px gutter, stacking vertically with downward arrows on mobile.
 */
export function MoneyFlowDiagram() {
  return (
    <ol data-money-flow-diagram className="mt-6 grid grid-cols-1 md:grid-cols-3 md:gap-6">
      {MONEY_FLOW_STEPS.map((step, index) => {
        const hasNext = index < MONEY_FLOW_STEPS.length - 1
        return (
          <li key={step.stepLabel} data-money-flow-step={index + 1} className="relative min-w-0">
            <div className="flex h-full flex-col justify-between card p-6">
              <div>
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
                  <span className={STEP_ICON_CLASS}>{step.icon}</span>
                  <Badge tone="brand" wrap className="tabular-nums">
                    {step.stepLabel}
                  </Badge>
                </div>
                <h3 className="mt-4 text-h3 text-balance">{step.title}</h3>
                <p className="mt-2 text-sm text-muted">{step.description}</p>
              </div>

              <div className={STEP_FOOTER_CLASS}>
                <span className="text-muted">{step.metaLabel}</span>
                <span className={step.emphasizeMeta ? "font-semibold text-primary" : "font-semibold text-fg"}>
                  {step.metaValue}
                </span>
              </div>
            </div>

            {hasNext && (
              <>
                <div
                  data-money-flow-connector="mobile"
                  aria-hidden="true"
                  className="flex justify-center py-2 text-primary md:hidden"
                >
                  <svg
                    viewBox="0 0 24 24"
                    width={20}
                    height={20}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.75}
                    aria-hidden="true"
                    focusable="false"
                  >
                    <path d="M12 4v15M7 14l5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
                <div data-money-flow-connector="desktop" aria-hidden="true" className={DESKTOP_CONNECTOR_CLASS}>
                  <svg
                    viewBox="0 0 24 24"
                    width={20}
                    height={20}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.75}
                    aria-hidden="true"
                    focusable="false"
                  >
                    <path d="M3 12h17m-5-5 5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
              </>
            )}
          </li>
        )
      })}
    </ol>
  )
}
