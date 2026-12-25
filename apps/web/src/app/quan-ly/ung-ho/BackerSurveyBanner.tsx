import Link from "next/link"

import { CopyButton } from "@/components/CopyButton"
import { Callout } from "@/components/ui/Callout"
import { RefCode } from "@/components/ui/RefCode"
import { backerPledgesHref, type BackerPledgeItem, type BackerSurveyFilter } from "@/lib/backer-pledges-hub"

const COUNT = new Intl.NumberFormat("vi-VN")

/**
 * Prominent alert banner listing paid pledges with an open backer survey that
 * the caller has not answered yet (DOS/Give#453). Links directly to each
 * pledge's `#khao-sat` form on `/quan-ly/ung-ho/[code]`.
 */
export function BackerSurveyBanner({
  pendingSurveys,
  activeSurveyFilter,
}: {
  pendingSurveys: readonly BackerPledgeItem[]
  activeSurveyFilter: BackerSurveyFilter
}) {
  if (pendingSurveys.length === 0) return null

  return (
    <section aria-label="Khảo sát nhận quà đang chờ trả lời" className="min-w-0">
      <Callout
        tone="warning"
        title={
          pendingSurveys.length === 1
            ? "Bạn có 1 khảo sát nhận quà đang chờ trả lời."
            : `Bạn có ${COUNT.format(pendingSurveys.length)} khảo sát nhận quà đang chờ trả lời.`
        }
      >
        <p>
          Điền đầy đủ thông tin nhận quà (size, tuỳ chọn, địa chỉ giao hàng) để người tạo dự án chuẩn bị và giao đúng
          phần quà cho bạn.
        </p>

        <ul className="mt-2 space-y-2">
          {pendingSurveys.map((item) => {
            const trimmedCode = item.pledge.reference_code.trim()
            return (
              <li
                key={item.pledge.id}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border/60 pt-2 first:border-t-0 first:pt-0"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium break-words text-fg">
                    {item.campaignTitle}
                    {item.openSurveyTitle ? (
                      <span className="font-normal text-muted"> — {item.openSurveyTitle}</span>
                    ) : null}
                  </p>
                  {(trimmedCode.length > 0 || item.tier?.title) && (
                    <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                      {trimmedCode.length > 0 && (
                        <>
                          <RefCode>{trimmedCode}</RefCode>
                          <CopyButton
                            value={trimmedCode}
                            name={`mã cam kết ${trimmedCode}`}
                            className="min-h-11 px-3 text-sm print:hidden"
                          />
                        </>
                      )}
                      {item.tier?.title ? (
                        <span className="min-w-0 break-words">
                          {trimmedCode.length > 0 ? "· " : ""}
                          {item.tier.title}
                        </span>
                      ) : null}
                    </div>
                  )}
                </div>

                {item.surveyHref && (
                  <Link
                    href={item.surveyHref}
                    className="inline-flex min-h-11 shrink-0 items-center text-sm link font-semibold"
                  >
                    Trả lời khảo sát
                  </Link>
                )}
              </li>
            )
          })}
        </ul>

        {activeSurveyFilter !== "pending" && pendingSurveys.length > 1 && (
          <p className="pt-1 text-sm">
            <Link href={backerPledgesHref({ survey: "pending" })} className="link font-medium">
              Lọc chỉ các cam kết cần trả lời khảo sát
            </Link>
          </p>
        )}
      </Callout>
    </section>
  )
}
