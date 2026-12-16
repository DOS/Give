"use client"

import Link from "next/link"
import { useState, type FormEvent } from "react"

import { buttonClass } from "@/components/ui/Button"
import { Field } from "@/components/ui/Field"
import { CheckIcon, HeartIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { formatTemplateGoal } from "@/lib/campaign-templates"
import { formatVnd } from "@/lib/format"
import { cn } from "@/lib/utils"
import { MIN_GOAL } from "@/lib/validation"

import {
  buildLaunchLoginHref,
  MAX_LAUNCH_DRAFT_TITLE_LENGTH,
  parseGoalTypingDigits,
  type LaunchDraftKind,
  type SanitizedLaunchDraft,
} from "./launch-draft"

export const PUBLIC_LAUNCH_GOAL_PRESETS = [10_000_000, 50_000_000, 100_000_000, 300_000_000] as const

const TYPE_CHOICE =
  "flex cursor-pointer gap-3 rounded-md border border-border bg-raised p-4 transition-colors duration-150 hover:bg-surface has-[:checked]:border-primary has-[:checked]:bg-primary-soft has-[:checked]:ring-1 has-[:checked]:ring-primary"

/**
 * Public Step 1 campaign launch preview on `/tao-chien-dich` for unauthenticated
 * visitors (DOS/Give#761). Lets prospective organizers explore *Từ thiện* vs
 * *Dự án sáng tạo*, draft their title & VND goal with live formatting, and review
 * Give's zero-custody & Decree 93/2021 checklist before redirecting to DOS.Me
 * sign-in with their sanitized Step 1 choices preserved in `return_path`.
 */
export function PublicLaunchStepPreview({ initialDraft }: { initialDraft: SanitizedLaunchDraft }) {
  const [kind, setKind] = useState<LaunchDraftKind>(initialDraft.kind)
  const [title, setTitle] = useState<string>(initialDraft.title)
  const [goalInput, setGoalInput] = useState<string>(initialDraft.formattedGoal)
  const [goalBlurred, setGoalBlurred] = useState(false)

  const goalVnd = parseGoalTypingDigits(goalInput)
  const isBelowMinGoal = goalBlurred && goalVnd !== null && goalVnd < MIN_GOAL
  const isCharity = kind === "charity"

  const loginHref = buildLaunchLoginHref({
    kind,
    title,
    goal: goalVnd,
  })

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (typeof window !== "undefined") {
      window.location.assign(loginHref)
    }
  }

  return (
    <section aria-labelledby="public-launch-heading" data-public-launch-preview className="space-y-6">
      <div>
        <h2 id="public-launch-heading" className="text-h2">
          Bước 1: Phác thảo chiến dịch của bạn
        </h2>
        <p className="mt-2 max-w-[68ch] text-sm text-muted">
          Chọn hình thức gây quỹ, đặt tiêu đề và mục tiêu dự kiến ngay tại đây — chưa cần đăng nhập. Thông tin bên dưới
          sẽ được tự động điền sẵn sau khi bạn đăng nhập tài khoản DOS.Me.
        </p>
      </div>

      <form action="/auth/login" method="get" onSubmit={handleSubmit} className="space-y-6" noValidate>
        <fieldset aria-describedby="public_campaign_kind_hint">
          <legend className="sr-only">Loại chiến dịch</legend>
          <div className="mb-2 flex items-center gap-1.5">
            <span aria-hidden="true" className="text-sm font-medium text-fg">
              Loại chiến dịch
            </span>
            <InfoTip
              id="public_campaign_kind_hint"
              label="Giải thích sự khác biệt giữa Từ thiện và Dự án sáng tạo"
              variant="help"
            >
              Từ thiện nhận quyên góp linh hoạt theo Nghị định 93/2021/NĐ-CP. Dự án sáng tạo có gói quà tri ân và chỉ
              chuyển tiền khi đạt đủ 100% mục tiêu.
            </InfoTip>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 [&>*]:min-w-0">
            <label className={TYPE_CHOICE}>
              <input
                type="radio"
                name="kind"
                value="charity"
                checked={isCharity}
                onChange={() => setKind("charity")}
                className="mt-1 size-5 shrink-0 accent-primary"
              />
              <span className="min-w-0">
                <span className="flex items-center gap-2 font-semibold text-fg">
                  <HeartIcon className="shrink-0 text-primary" />
                  Từ thiện
                </span>
                <span className="mt-1 block text-sm text-fg">
                  Nhận ủng hộ linh hoạt vào thẳng tài khoản riêng, công khai sao kê theo Nghị định 93/2021.
                </span>
              </span>
            </label>

            <label className={TYPE_CHOICE}>
              <input
                type="radio"
                name="kind"
                value="creative"
                checked={!isCharity}
                onChange={() => setKind("creative")}
                className="mt-1 size-5 shrink-0 accent-primary"
              />
              <span className="min-w-0">
                <span className="flex items-center gap-2 font-semibold text-fg">
                  <SparkIcon className="shrink-0 text-accent" />
                  Dự án sáng tạo
                </span>
                <span className="mt-1 block text-sm text-fg">
                  Gây quỹ có gói quà tri ân; người đồng hành chỉ chuyển tiền khi dự án đạt 100% mục tiêu.
                </span>
              </span>
            </label>
          </div>
        </fieldset>

        <Field htmlFor="preview_title" label="Tiêu đề dự kiến">
          <input
            id="preview_title"
            name="title"
            type="text"
            className="field"
            maxLength={MAX_LAUNCH_DRAFT_TITLE_LENGTH}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={
              isCharity
                ? "Ví dụ: Nước sạch đầu nguồn cho 42 hộ dân vùng cao"
                : "Ví dụ: Kỳ Sử Đại Việt — Boardgame lịch sử tương tác"
            }
          />
          <p className="hint">Bạn có thể chỉnh sửa lại tiêu đề, bổ sung câu chuyện và ảnh bìa ở bước tiếp theo.</p>
        </Field>

        <Field htmlFor="preview_goal" label="Mục tiêu dự kiến (₫)">
          <input
            id="preview_goal"
            name="goal"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            aria-invalid={isBelowMinGoal || undefined}
            aria-describedby="preview_goal_live"
            className="field tabular-nums"
            value={goalInput}
            onChange={(event) => {
              const raw = event.target.value
              if (raw.trim() === "") {
                setGoalInput("")
                return
              }
              const parsed = parseGoalTypingDigits(raw)
              setGoalInput(parsed !== null ? formatTemplateGoal(parsed) : "")
            }}
            onBlur={() => setGoalBlurred(true)}
            placeholder={isCharity ? "50.000.000" : "80.000.000"}
          />

          <div role="group" aria-label="Mức mục tiêu tham khảo" className="mt-2 flex flex-wrap gap-2">
            {PUBLIC_LAUNCH_GOAL_PRESETS.map((preset) => {
              const active = goalVnd === preset
              return (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={active}
                  data-launch-goal-preset={preset}
                  onClick={() => {
                    setGoalInput(formatTemplateGoal(preset))
                    setGoalBlurred(false)
                  }}
                  className={cn(
                    "min-h-11 cursor-pointer rounded px-3 py-2 text-sm font-semibold tabular-nums transition-colors duration-150 motion-reduce:transition-none",
                    "outline-none focus:outline-none",
                    "focus-visible:outline-solid",
                    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                    active ? "bg-primary-soft text-primary" : "bg-surface text-fg hover:bg-border"
                  )}
                >
                  {formatVnd(preset)}
                </button>
              )
            })}
          </div>

          <p
            id="preview_goal_live"
            aria-live="polite"
            data-preview-goal-formatted
            className={cn("mt-2 text-sm tabular-nums", isBelowMinGoal ? "text-danger" : "text-muted")}
          >
            {isBelowMinGoal
              ? "Mục tiêu tối thiểu khi tạo bản nháp là 10.000 ₫."
              : goalVnd !== null
                ? `Mục tiêu dự kiến: ${formatVnd(goalVnd)} · ${
                    isCharity
                      ? "Giải ngân linh hoạt theo từng mốc công trình."
                      : "Chỉ thu tiền người đồng hành khi đạt 100% mục tiêu."
                  }`
                : "Nhập số tiền từ 10.000 ₫ hoặc chọn nhanh một mức tham khảo."}
          </p>
        </Field>

        {/* Transparent 0%-custody & Decree 93 / Creative checklist preview (flat surface panel, zero nested borders) */}
        <div data-zero-custody-preview className="space-y-4 rounded-md bg-surface p-4 sm:p-6">
          <div className="flex items-start gap-3">
            <ShieldIcon width={20} height={20} className="mt-0.5 shrink-0 text-primary" />
            <div className="min-w-0">
              <h3 className="text-h3 text-fg">
                {isCharity
                  ? "Chuẩn minh bạch 0% giữ hộ tiền & Nghị định 93/2021"
                  : "Chuẩn minh bạch 0% giữ hộ tiền & bảo vệ người đồng hành"}
              </h3>
              <p className="mt-1 text-sm text-muted">
                Give.vn không thu hộ và không giữ tiền trung gian. Mọi khoản đóng góp đi thẳng vào tài khoản ngân hàng
                chính chủ của chiến dịch.
              </p>
            </div>
          </div>

          <ul className="space-y-2.5 text-sm text-fg">
            <li className="flex items-start gap-2.5">
              <CheckIcon width={16} height={16} className="mt-0.5 shrink-0 text-primary" />
              <span>
                <strong className="font-semibold">0% giữ hộ tiền (Zero-Custody):</strong> Chuyển khoản trực tiếp qua
                VietQR vào tài khoản riêng đứng tên bạn; miễn phí nền tảng 0% cho chiến dịch từ thiện.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckIcon width={16} height={16} className="mt-0.5 shrink-0 text-primary" />
              <span>
                {isCharity ? (
                  <>
                    <strong className="font-semibold">Sẵn sàng theo Nghị định 93/2021/NĐ-CP:</strong> Tự động khớp mã
                    sao kê ngân hàng và xuất Hồ sơ công khai &amp; quyết toán chuẩn A4.
                  </>
                ) : (
                  <>
                    <strong className="font-semibold">Đạt 100% mục tiêu mới chuyển tiền:</strong> Người đồng hành đăng
                    ký gói quà tri ân trước, không rủi ro mất tiền nếu dự án chưa đủ nguồn lực.
                  </>
                )}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckIcon width={16} height={16} className="mt-0.5 shrink-0 text-primary" />
              <span>
                <strong className="font-semibold">Giải ngân gắn chứng từ theo mốc:</strong> Công khai hóa đơn, biên bản
                nghiệm thu cho từng đợt chi để cộng đồng và doanh nghiệp CSR 1:1 kiểm chứng.
              </span>
            </li>
          </ul>
        </div>

        <div className="space-y-3 pt-2">
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6">
            <a
              href={loginHref}
              data-launch-login-cta
              className={buttonClass({ variant: "primary", size: "lg", className: "max-sm:w-full" })}
            >
              Tiếp tục đăng nhập DOS.Me để tạo chiến dịch
            </a>
            <Link href="/trai-nghiem" className="inline-flex min-h-11 items-center justify-center link">
              Xem thử dự án mẫu 60 giây
            </Link>
          </div>
          <p className="text-sm text-muted">
            Bạn sẽ đăng nhập an toàn qua DOS.Me và quay lại đúng bản nháp này để hoàn tất hồ sơ người tổ chức.
          </p>
        </div>
      </form>
    </section>
  )
}
