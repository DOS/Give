"use client"

import Link from "next/link"
import { useEffect } from "react"

import { RealtimeReconcileBadge } from "@/components/RealtimeReconcileBadge"
import { Badge } from "@/components/ui/Badge"
import { AlertCircleIcon, CheckIcon, ChevronDownIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  buildCampaignReadinessStages,
  type CampaignReadiness,
  type ReadinessCheckItem,
  type ReadinessStageItem,
} from "@/lib/campaign-readiness"

function openAllAncestorDetails(target: EventTarget | Element | null): boolean {
  if (!(target instanceof Element)) return false
  let opened = false
  let current: Element | null = target.closest("details")
  while (current) {
    const details = current as HTMLDetailsElement
    if (!details.open) {
      details.open = true
      opened = true
    }
    current = current.parentElement?.closest("details") ?? null
  }
  return opened
}

function revealFragmentTarget(doc: Document, rawHash: string, scroll: boolean): boolean {
  if (!rawHash || rawHash === "#" || !rawHash.startsWith("#")) return false
  let targetId = rawHash.slice(1)
  try {
    targetId = decodeURIComponent(targetId)
  } catch {
    // Keep raw fragment id when malformed percent-encoding is present.
  }
  if (!targetId) return false
  const target = doc.getElementById(targetId)
  if (!target) return false
  const opened = openAllAncestorDetails(target)
  if (opened && scroll && typeof target.scrollIntoView === "function") {
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    target.scrollIntoView({ behavior: prefersReducedMotion ? "auto" : "smooth", block: "start" })
  }
  return opened
}

/**
 * Lightweight zero-UI progressive-enhancement bridge for native `<details>`
 * disclosures in `/quan-ly/chien-dich/[id]` (DOS/Give#1051):
 * - Opens all closed ancestor `<details>` on in-page `#anchor` clicks, initial
 *   `location.hash`, and `hashchange` (graceful fallback for Safari < 26 &
 *   Firefox < 139 where fragment auto-reveal of `<details>` is unavailable).
 * - Opens all closed ancestor `<details>` when a nested form input receives a
 *   programmatic `input` event (e.g. AI Coach 1-tap `applyMilestone` / `applyFaq`).
 * - Opens all closed ancestor `<details>` when HTML5 constraint validation fires
 *   `invalid` on a collapsed required/constrained control (e.g. re-collapsed
 *   "Cài đặt nâng cao"), preventing silent non-focusable form-submit stalls.
 */
export function EditorDisclosureAutoOpen() {
  useEffect(() => {
    const doc = document

    const handleHashChange = () => {
      revealFragmentTarget(doc, window.location.hash, true)
    }

    const handleClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return
      }
      const target = event.target
      if (!(target instanceof Element)) return
      const anchor = target.closest('a[href^="#"]')
      if (!anchor) return
      const href = anchor.getAttribute("href")
      if (!href || href === "#") return
      // Open synchronously before the browser's native fragment jump runs.
      revealFragmentTarget(doc, href, false)
    }

    const handleInput = (event: Event) => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (!target.closest("details:not([open])")) return
      openAllAncestorDetails(target)
    }

    const handleInvalid = (event: Event) => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (!openAllAncestorDetails(target)) return
      if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
        window.requestAnimationFrame(() => {
          if (target instanceof HTMLElement) {
            target.focus()
            if ("reportValidity" in target && typeof (target as HTMLInputElement).reportValidity === "function") {
              ;(target as HTMLInputElement).reportValidity()
            }
          }
        })
      }
    }

    if (window.location.hash) {
      revealFragmentTarget(doc, window.location.hash, true)
    }

    window.addEventListener("hashchange", handleHashChange)
    doc.addEventListener("click", handleClick)
    doc.addEventListener("input", handleInput, true)
    doc.addEventListener("invalid", handleInvalid, true)

    return () => {
      window.removeEventListener("hashchange", handleHashChange)
      doc.removeEventListener("click", handleClick)
      doc.removeEventListener("input", handleInput, true)
      doc.removeEventListener("invalid", handleInvalid, true)
    }
  }, [])

  return null
}

export interface CampaignReconciliationHint {
  readonly isRealtimeEnabled: boolean
  readonly isAccountRealtimeReady: boolean
  /** True only when the bound account's bank BIN is enabled in runtime `TINGEE_ENABLED_BANKS` (fails closed to `false`). */
  readonly isBankEligibleForRealtime?: boolean
  /** True when an eligible bound account has a pending bank-link confirmation (fails closed to `false`). */
  readonly isRealtimePending?: boolean
}

/**
 * Pre-submission readiness checklist card for editable campaigns
 * (`draft` / `changes_requested`, DOS/Give#360, DOS/Give#732, DOS/Give#925).
 *
 * Flat `.card` with semantic tokens and dividers only (no nested bordered
 * boxes, DESIGN.md 1 & 5), a 4-stage macro launch stepper header, optional
 * owner-only reconciliation mode guidance, and >= 44px anchor jump targets for
 * incomplete items.
 */
export function CampaignReadinessCard({
  readiness,
  isOwner,
  reconciliationHint = null,
}: {
  readiness: CampaignReadiness
  isOwner: boolean
  reconciliationHint?: CampaignReconciliationHint | null
}) {
  const missingRequired = readiness.requiredTotalCount - readiness.requiredPassedCount
  const stages = readiness.stages ?? buildCampaignReadinessStages({ items: readiness.items, isOwner })
  const incompleteItems = readiness.items.filter((item) => !item.passed)
  const completedItems = readiness.items.filter((item) => item.passed)
  const receivingAccountItem = readiness.items.find((item) => item.id === "receiving_account")
  const hasBoundAccount = receivingAccountItem?.passed === true
  const showReconciliationHint = isOwner && reconciliationHint !== null && hasBoundAccount
  const isBankEligible =
    showReconciliationHint &&
    reconciliationHint.isRealtimeEnabled &&
    reconciliationHint.isBankEligibleForRealtime === true
  const isRealtimeReady = isBankEligible && reconciliationHint.isAccountRealtimeReady
  const isRealtimePending = isBankEligible && !isRealtimeReady && reconciliationHint.isRealtimePending === true
  const canUpgradeToRealtime = isBankEligible && !isRealtimeReady && !isRealtimePending

  return (
    <section id="readiness" aria-labelledby="readiness-title" className="min-w-0 scroll-mt-24 card p-4 sm:p-6">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <h2 id="readiness-title" className="text-h3">
            Kiểm tra trước khi gửi duyệt
          </h2>
          <InfoTip
            id="readiness_overview_tip"
            variant="help"
            label="Giải thích 4 bước chuẩn bị trước khi gửi duyệt chiến dịch"
          >
            {isOwner
              ? "Hoàn tất hồ sơ xác minh, gắn tài khoản nhận tiền VietQR đứng tên bạn, điền đủ nội dung bắt buộc và bấm Lưu nội dung trước khi gửi kiểm duyệt."
              : "Đồng tổ chức có thể hoàn thiện nội dung và các mốc mục tiêu; tài khoản nhận tiền VietQR và thao tác gửi duyệt do người tổ chức chính thực hiện."}
          </InfoTip>
        </div>
        {readiness.isReadyToSubmit ? (
          <Badge tone="brand" wrap>
            {isOwner ? "Sẵn sàng gửi duyệt" : "Nội dung đã đầy đủ"}
          </Badge>
        ) : (
          <Badge tone="warning" wrap>
            Còn {missingRequired} mục bắt buộc
          </Badge>
        )}
      </div>

      <p className="mt-2 max-w-[68ch] text-sm text-muted">
        Đã đạt{" "}
        <span className="font-semibold text-fg tabular-nums">
          {readiness.requiredPassedCount}/{readiness.requiredTotalCount}
        </span>{" "}
        mục bắt buộc.{" "}
        {readiness.isReadyToSubmit
          ? isOwner
            ? "Mọi điều kiện bắt buộc đã đầy đủ; bạn có thể gửi duyệt ở mục Trạng thái."
            : "Mọi nội dung cần thiết đã đầy đủ; bạn có thể báo người tổ chức chính kiểm tra tài khoản nhận tiền và gửi duyệt."
          : "Hoàn thiện các mục còn thiếu bên dưới và bấm Lưu nội dung trước khi gửi duyệt."}
      </p>

      {!isOwner && (
        <p className="mt-1 max-w-[68ch] text-sm text-muted">
          Tài khoản nhận tiền và thao tác gửi duyệt do người tổ chức chính thực hiện.
        </p>
      )}

      <ol
        data-readiness-stages
        aria-label="Lộ trình 4 bước gửi duyệt"
        className="mt-4 grid gap-2 border-y border-border py-3 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0"
      >
        {stages.map((stage) => (
          <ReadinessStageStep key={stage.id} stage={stage} isOwner={isOwner} />
        ))}
      </ol>

      {incompleteItems.length > 0 && (
        <ul data-readiness-items className="mt-4 divide-y divide-border">
          {incompleteItems.map((item) => (
            <ReadinessRow key={item.id} item={item} />
          ))}
        </ul>
      )}

      {completedItems.length > 0 && (
        <details
          data-readiness-completed
          className={
            incompleteItems.length > 0 ? "group/completed mt-4 border-t border-border pt-3" : "group/completed mt-3"
          }
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded px-1 text-sm font-medium text-muted transition-colors duration-150 hover:bg-surface hover:text-fg focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden">
            <span className="flex min-w-0 items-center gap-2">
              <ChevronDownIcon
                width={16}
                height={16}
                className="shrink-0 text-muted transition-transform duration-150 group-open/completed:rotate-180 motion-reduce:transition-none"
              />
              <span>
                Đã hoàn tất <span className="font-semibold text-fg tabular-nums">{completedItems.length}</span> mục
              </span>
            </span>
            <span className="shrink-0 text-sm text-primary group-open/completed:hidden">Xem chi tiết</span>
            <span className="hidden shrink-0 text-sm text-muted group-open/completed:inline">Thu gọn</span>
          </summary>
          <ul className="mt-3 divide-y divide-border">
            {completedItems.map((item) => (
              <ReadinessRow key={item.id} item={item} />
            ))}
          </ul>
        </details>
      )}

      {showReconciliationHint && (
        <div
          data-readiness-reconciliation-hint={
            isRealtimeReady
              ? "realtime"
              : isRealtimePending
                ? "realtime_pending"
                : canUpgradeToRealtime
                  ? "statement_upgradeable"
                  : "statement_only"
          }
          className="mt-4 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 border-t border-border pt-3 text-sm text-muted"
        >
          {isRealtimeReady ? (
            <>
              <RealtimeReconcileBadge />
              <span>Tài khoản đang gắn đã sẵn sàng xác nhận giao dịch tự động.</span>
              <InfoTip
                id="readiness_reconciliation_tip"
                variant="info"
                label="Giải thích chế độ đối soát tự động dưới 60 giây của tài khoản đang gắn"
              >
                Tài khoản nhận tiền đã bật kết nối đối soát tự động &lt;60 giây. Khi chiến dịch công khai, khoản ủng hộ
                chuyển đúng mã GV… được xác nhận và công khai tự động — tiền vẫn đi thẳng vào tài khoản của bạn.
              </InfoTip>
            </>
          ) : isRealtimePending ? (
            <>
              <Badge tone="info" wrap data-readiness-reconciliation-pending-badge>
                Đang chờ xác nhận &lt;60 giây
              </Badge>
              <span>Kết nối đối soát tự động đang chờ ngân hàng xác nhận (vẫn hỗ trợ tải sao kê 47 ngân hàng).</span>
              <InfoTip
                id="readiness_reconciliation_tip"
                variant="info"
                label="Giải thích trạng thái đang chờ ngân hàng xác nhận đối soát tự động dưới 60 giây"
              >
                Yêu cầu bật đối soát tự động &lt;60 giây đã được gửi tới ngân hàng và đang chờ xác nhận hoàn tất. Trong
                lúc chờ, chiến dịch vẫn gửi duyệt và đối soát bình thường qua tải sao kê 47 ngân hàng.
              </InfoTip>
              <Link
                href="/quan-ly/tai-khoan"
                data-readiness-reconciliation-accounts-link
                className="inline-flex min-h-11 items-center link font-medium"
              >
                Kiểm tra tại Tài khoản nhận tiền →
              </Link>
            </>
          ) : canUpgradeToRealtime ? (
            <>
              <span>Chế độ đối soát: tải sao kê 47 ngân hàng (chưa bật tự động &lt;60 giây).</span>
              <InfoTip
                id="readiness_reconciliation_tip"
                variant="help"
                label="Giải thích chế độ tải sao kê 47 ngân hàng và cách bật đối soát tự động dưới 60 giây"
              >
                Chiến dịch vẫn gửi duyệt và nhận ủng hộ bình thường bằng cách tải sao kê từ 47 ngân hàng Việt Nam. Bạn
                có thể bật đối soát tự động &lt;60 giây cho ngân hàng được hỗ trợ tại trang Tài khoản nhận tiền.
              </InfoTip>
              <Link
                href="/quan-ly/tai-khoan"
                data-readiness-reconciliation-accounts-link
                className="inline-flex min-h-11 items-center link font-medium"
              >
                Bật tại Tài khoản nhận tiền →
              </Link>
            </>
          ) : (
            <>
              <span>Chế độ đối soát: tải sao kê công khai 47 ngân hàng.</span>
              <InfoTip
                id="readiness_reconciliation_tip"
                variant="info"
                label="Giải thích chế độ đối soát sao kê 47 ngân hàng"
              >
                {reconciliationHint.isRealtimeEnabled
                  ? "Ngân hàng của tài khoản đang gắn hiện dùng quy trình tải sao kê chuẩn từ 47 ngân hàng Việt Nam để đối chiếu công khai minh bạch trên Give.vn."
                  : "Chiến dịch sử dụng quy trình tải sao kê chuẩn từ 47 ngân hàng Việt Nam để đối chiếu công khai minh bạch trên Give.vn."}
              </InfoTip>
            </>
          )}
        </div>
      )}

      {readiness.isReadyToSubmit && isOwner && (
        <div className="mt-4 border-t border-border pt-3">
          <a href="#status" className="inline-flex min-h-11 items-center text-sm link">
            Đi tới mục Gửi duyệt →
          </a>
        </div>
      )}
    </section>
  )
}

function ReadinessStageStep({ stage, isOwner }: { stage: ReadinessStageItem; isOwner: boolean }) {
  const isCurrent = stage.status === "current"
  const isComplete = stage.status === "complete"
  const canJump = isOwner || stage.id === "content_milestones"
  const statusLabel = isComplete ? "Hoàn tất" : isCurrent ? "Bước hiện tại" : "Bước tiếp theo"

  const content = (
    <>
      <span
        aria-hidden
        className={
          isComplete
            ? "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded bg-primary-soft text-primary"
            : isCurrent
              ? "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded bg-primary text-sm font-semibold text-primary-fg tabular-nums"
              : "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded bg-surface text-sm font-semibold text-muted tabular-nums"
        }
      >
        {isComplete ? <CheckIcon width={16} height={16} /> : stage.stepNumber}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold break-words text-fg">
          <span className="sr-only">
            Bước {stage.stepNumber} ({statusLabel}):{" "}
          </span>
          {stage.label}
        </span>
        <span className="mt-0.5 block text-sm break-words text-muted">{stage.detail}</span>
      </span>
    </>
  )

  return (
    <li
      data-readiness-stage={stage.id}
      data-stage-status={stage.status}
      aria-current={isCurrent ? "step" : undefined}
      className="min-w-0"
    >
      {canJump ? (
        <a
          href={stage.href}
          className={
            isCurrent
              ? "flex min-h-11 items-start gap-2.5 rounded bg-primary-soft p-2 transition-colors duration-150 hover:bg-surface"
              : "flex min-h-11 items-start gap-2.5 rounded p-2 transition-colors duration-150 hover:bg-surface"
          }
        >
          {content}
        </a>
      ) : (
        <div
          className={
            isCurrent
              ? "flex min-h-11 items-start gap-2.5 rounded bg-primary-soft p-2"
              : "flex min-h-11 items-start gap-2.5 rounded p-2"
          }
        >
          {content}
        </div>
      )}
    </li>
  )
}

function ReadinessRow({ item }: { item: ReadinessCheckItem }) {
  const statusLabel = item.passed ? "Đạt" : item.required ? "Chưa đạt (bắt buộc)" : "Khuyến nghị"

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
      <div className="flex min-w-0 flex-1 basis-56 items-start gap-3">
        <span
          aria-hidden
          className={
            item.passed
              ? "mt-0.5 flex size-5 shrink-0 items-center justify-center text-primary"
              : item.required
                ? "mt-0.5 flex size-5 shrink-0 items-center justify-center text-warning"
                : "mt-0.5 flex size-5 shrink-0 items-center justify-center text-muted"
          }
        >
          {item.passed ? <CheckIcon width={20} height={20} /> : <AlertCircleIcon width={20} height={20} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-base font-medium break-words text-fg">
            <span className="sr-only">{statusLabel}: </span>
            {item.label}
            {!item.required && <span className="font-normal text-muted"> (khuyến nghị)</span>}
          </p>
          <p className="text-sm break-words text-muted">{item.detail}</p>
        </div>
      </div>

      {item.passed ? (
        <span aria-hidden className="shrink-0 text-sm font-medium text-primary">
          Đạt
        </span>
      ) : (
        <a href={item.href} className="inline-flex min-h-11 shrink-0 items-center px-1 text-sm link">
          {item.actionLabel}
          <span className="sr-only">: {item.label}</span>
        </a>
      )}
    </li>
  )
}
