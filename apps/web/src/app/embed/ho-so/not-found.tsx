import { buttonClass } from "@/components/ui/Button"
import { ShieldIcon } from "@/components/ui/icons"
import { siteOrigin } from "@/lib/auth/origin"
import { sanitizeTrustBadgeOrigin } from "@/lib/organizer-trust-badge"

/**
 * Organizer-specific not-found card for `/embed/ho-so/*` (Give v107C,
 * DOS/Give#1459), replacing the generic campaign 404 copy from
 * `/embed/not-found.tsx`.
 */
export default function EmbedOrganizerBadgeNotFound() {
  const origin = sanitizeTrustBadgeOrigin(siteOrigin())
  const organizersUrl = `${origin}/to-chuc`

  return (
    <article
      data-embed-theme="light"
      data-embed-organizer-not-found
      className="@container/card flex min-h-dvh w-full flex-col justify-center rounded-md border border-border bg-raised p-4 text-center text-fg"
    >
      <div className="mx-auto flex max-w-md flex-col items-center gap-2">
        <span className="inline-flex size-9 items-center justify-center rounded bg-surface text-muted">
          <ShieldIcon width={20} height={20} />
        </span>
        <h1 className="text-base font-semibold text-fg">Không tìm thấy hồ sơ người tổ chức</h1>
        <p className="text-sm text-muted">Đường dẫn huy hiệu không tồn tại hoặc hồ sơ hiện không hiển thị công khai.</p>
        <a
          href={organizersUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClass({ variant: "secondary", size: "sm", className: "mt-1 min-h-11" })}
        >
          Xem danh bạ tổ chức trên Give.vn
          <span className="sr-only"> (mở thẻ mới)</span>
        </a>
      </div>
    </article>
  )
}
