import type { Metadata } from "next"

import { Button, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { BellIcon, CheckIcon, CloseIcon } from "@/components/ui/icons"
import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"
import { isUuid } from "@/lib/ids"

export const metadata: Metadata = {
  title: "Hủy nhận email thông báo",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

const STOPPED_EMAILS = [
  "Email tổng kết khi chiến dịch kết thúc.",
  "Các email thông báo không mang tính giao dịch gửi tới địa chỉ này.",
] as const

const KEPT_EMAILS = [
  "Biên nhận ủng hộ và xác nhận giao dịch.",
  "Yêu cầu thanh toán khi dự án sáng tạo đạt mục tiêu.",
  "Quyết định kiểm duyệt và thông báo an toàn tài khoản.",
] as const

function UnsubscribeSummary({ done }: { done: boolean }) {
  return (
    <div data-unsubscribe-summary="true" className="mt-8 grid w-full max-w-[68ch] gap-4 text-left sm:grid-cols-2">
      <div className="min-w-0 rounded-md bg-surface p-4 sm:p-6">
        <h2 className="flex items-center gap-2 text-base font-semibold text-fg">
          <span className="shrink-0 text-muted">
            <CloseIcon width={16} height={16} />
          </span>
          <span>{done ? "Đã dừng gửi" : "Sẽ dừng"}</span>
        </h2>
        <ul className="mt-3 space-y-2 text-sm text-fg">
          {STOPPED_EMAILS.map((item) => (
            <li key={item} className="min-w-0">
              {item}
            </li>
          ))}
        </ul>
      </div>

      <div className="min-w-0 rounded-md bg-primary-soft p-4 sm:p-6">
        <h2 className="flex items-center gap-2 text-base font-semibold text-fg">
          <span className="shrink-0 text-primary">
            <CheckIcon width={16} height={16} />
          </span>
          <span>Vẫn gửi (giao dịch quan trọng)</span>
        </h2>
        <ul className="mt-3 space-y-2 text-sm text-fg">
          {KEPT_EMAILS.map((item) => (
            <li key={item} className="min-w-0">
              {item}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

/**
 * The unsubscribe link of Give's notification emails (DOS/Give#254, #1095). It asks
 * before unsubscribing, so a link scanner that opens it changes nothing; the
 * form posts to /api/email/unsubscribe, which answers back here.
 */
export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const token = typeof params.t === "string" && isUuid(params.t) ? params.t : null
  const result = typeof params.result === "string" ? params.result : null

  if (result === "done") {
    return (
      <section className="container-page flex flex-col items-center py-16 text-center sm:py-24">
        <span className="text-primary">
          <BellIcon width={40} height={40} />
        </span>
        <h1 className="mt-4 text-h1-phone tracking-tight text-balance sm:text-h1">Đã hủy nhận email thông báo</h1>
        <p className="mt-3 max-w-[68ch] text-balance text-fg">
          Give không gửi email tổng kết và email thông báo không mang tính giao dịch tới địa chỉ này nữa.
        </p>

        <UnsubscribeSummary done />

        <div className="mt-8 flex w-full max-w-[68ch] flex-col justify-center gap-3 sm:flex-row">
          <ButtonLink href="/quan-ly/thong-bao" variant="secondary" className="max-sm:w-full">
            Xem thông báo trong tài khoản
          </ButtonLink>
          <ButtonLink href="/chien-dich" className="max-sm:w-full">
            Khám phá chiến dịch
          </ButtonLink>
        </div>
      </section>
    )
  }

  if (result === "error" && token) {
    return (
      <EmptyState
        level={1}
        title="Chưa hủy được"
        action={
          <div className="flex w-full max-w-[68ch] flex-col justify-center gap-3 sm:flex-row">
            <ButtonLink href="/quan-ly/thong-bao" variant="secondary" className="max-sm:w-full">
              Xem thông báo trong tài khoản
            </ButtonLink>
            <form method="post" action="/api/email/unsubscribe" className="max-sm:w-full">
              <input type="hidden" name="t" value={token} />
              <Button type="submit" className="max-sm:w-full">
                Thử lại
              </Button>
            </form>
          </div>
        }
      >
        Give tạm thời chưa xử lý được yêu cầu. Hãy thử lại sau ít phút hoặc gửi email tới{" "}
        <a href={GIVE_CONTACT_HREF} className="link">
          {GIVE_CONTACT_EMAIL}
        </a>{" "}
        để được hỗ trợ hủy nhận email.
      </EmptyState>
    )
  }

  if (!token) {
    return (
      <EmptyState
        level={1}
        title="Đường dẫn hủy đăng ký không hợp lệ"
        action={
          <div className="flex w-full max-w-[68ch] flex-col justify-center gap-3 sm:flex-row">
            <ButtonLink href="/quan-ly/thong-bao" variant="secondary" className="max-sm:w-full">
              Xem thông báo trong tài khoản
            </ButtonLink>
            <ButtonLink href="/chien-dich" className="max-sm:w-full">
              Khám phá chiến dịch
            </ButtonLink>
          </div>
        }
      >
        Hãy mở lại đường dẫn &ldquo;Hủy đăng ký&rdquo; trong email bạn nhận được từ Give, hoặc gửi email tới{" "}
        <a href={GIVE_CONTACT_HREF} className="link">
          {GIVE_CONTACT_EMAIL}
        </a>{" "}
        nếu cần hỗ trợ.
      </EmptyState>
    )
  }

  return (
    <section className="container-page flex flex-col items-center py-16 text-center sm:py-24">
      <span className="text-muted">
        <BellIcon width={40} height={40} />
      </span>
      <h1 className="mt-4 text-h1-phone tracking-tight text-balance sm:text-h1">Hủy nhận email thông báo?</h1>
      <p className="mt-3 max-w-[68ch] text-balance text-fg">
        Xác nhận bên dưới để dừng nhận email tổng kết và email thông báo không mang tính giao dịch. Bạn vẫn nhận đầy đủ
        các email giao dịch quan trọng.
      </p>

      <UnsubscribeSummary done={false} />

      <div className="mt-8 flex w-full max-w-[68ch] flex-col items-center justify-center gap-3 sm:flex-row">
        <ButtonLink href="/quan-ly/thong-bao" variant="secondary" className="max-sm:w-full">
          Xem thông báo trong tài khoản
        </ButtonLink>
        <form method="post" action="/api/email/unsubscribe" className="max-sm:w-full">
          <input type="hidden" name="t" value={token} />
          <Button type="submit" className="max-sm:w-full">
            Hủy nhận email thông báo
          </Button>
        </form>
      </div>
    </section>
  )
}
