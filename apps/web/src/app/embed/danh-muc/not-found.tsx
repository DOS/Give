import { buttonClass } from "@/components/ui/Button"
import { ShieldIcon } from "@/components/ui/icons"
import { siteOrigin } from "@/lib/auth/origin"
import { sanitizeGiveShareOrigin } from "@/lib/give-share-origin"

/**
 * Category-specific not-found card for `/embed/danh-muc/*` (Give v114D,
 * DOS/Give#1538), replacing the generic campaign 404 copy from
 * `/embed/not-found.tsx`.
 */
export default function EmbedCategoryNotFound() {
  const origin = sanitizeGiveShareOrigin(siteOrigin())
  const categoriesUrl = `${origin}/danh-muc`

  return (
    <article
      data-embed-theme="light"
      data-embed-category-not-found=""
      className="@container/card flex min-h-dvh w-full flex-col justify-center rounded-md border border-border bg-raised p-4 text-center text-fg"
    >
      <div className="mx-auto flex max-w-md flex-col items-center gap-2">
        <span className="inline-flex size-9 items-center justify-center rounded bg-surface text-muted">
          <ShieldIcon width={20} height={20} />
        </span>
        <h1 className="text-base font-semibold text-fg">Không tìm thấy danh mục gây quỹ</h1>
        <p className="text-sm text-muted">
          Đường dẫn thẻ nhúng không tồn tại hoặc danh mục hiện không hiển thị công khai.
        </p>
        <a
          href={categoriesUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClass({ variant: "secondary", size: "sm", className: "mt-1 min-h-11" })}
        >
          Xem tất cả danh mục trên Give.vn
          <span className="sr-only"> (mở thẻ mới)</span>
        </a>
      </div>
    </article>
  )
}
