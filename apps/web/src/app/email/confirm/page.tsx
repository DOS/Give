import type { Metadata } from "next"

import { Button, ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { BellIcon, CheckIcon, ClockIcon } from "@/components/ui/icons"
import { isCampaignAlertToken, isSafeCampaignSlug } from "@/lib/campaign-email-alerts"
import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Xác nhận nhận email thông báo chiến dịch",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

const ALERT_BENEFITS = [
  "Thông báo ngay khi chiến dịch sắp ra mắt chính thức mở gây quỹ.",
  "Cập nhật công khai về tiến độ thực hiện, giải ngân và báo cáo tổng kết.",
  "Hủy nhận email bất cứ lúc nào bằng 1 cú nhấp chuột ngay trong mỗi thư.",
] as const

/**
 * Scanner-safe double opt-in confirmation page for zero-login campaign email
 * alerts (`/email/confirm`, DOS/Give#1178). Opening GET never mutates the
 * database or consumes the single-use confirmation token; clicking the button
 * submits a POST form to `/api/email/confirm`.
 */
export default async function ConfirmCampaignEmailPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = await searchParams
  const rawToken = typeof params.token === "string" ? params.token : null
  const token = isCampaignAlertToken(rawToken) ? rawToken : null
  const result = typeof params.result === "string" ? params.result : null
  const slug = isSafeCampaignSlug(params.slug) ? params.slug : null
  const campaignHref = slug ? `/chien-dich/${slug}` : null

  if (result === "confirmed") {
    return (
      <section className="container-page flex flex-col items-center py-16 text-center sm:py-24">
        <span className="text-primary">
          <CheckIcon width={40} height={40} />
        </span>
        <h1 className="mt-4 text-h1-phone tracking-tight text-balance sm:text-h1">
          Đã xác nhận nhận thông báo chiến dịch
        </h1>
        <p className="mt-3 max-w-[68ch] text-balance text-fg">
          Địa chỉ email của bạn đã được xác nhận. Give sẽ gửi thông báo khi chiến dịch mở gây quỹ, đăng cập nhật công
          khai hoặc công bố báo cáo tổng kết.
        </p>

        <div className="mt-8 flex w-full max-w-[68ch] flex-col justify-center gap-3 sm:flex-row">
          {campaignHref ? (
            <>
              <ButtonLink href="/chien-dich" variant="secondary" className="max-sm:w-full">
                Khám phá chiến dịch khác
              </ButtonLink>
              <ButtonLink href={campaignHref} className="max-sm:w-full">
                Quay lại chiến dịch
              </ButtonLink>
            </>
          ) : (
            <ButtonLink href="/chien-dich" className="max-sm:w-full">
              Khám phá chiến dịch
            </ButtonLink>
          )}
        </div>
      </section>
    )
  }

  if (result === "expired") {
    return (
      <EmptyState
        level={1}
        icon={<ClockIcon width={40} height={40} />}
        title="Liên kết xác nhận đã hết hạn"
        action={
          <div className="flex w-full max-w-[68ch] flex-col justify-center gap-3 sm:flex-row">
            <ButtonLink href="/chien-dich" variant={campaignHref ? "secondary" : "primary"} className="max-sm:w-full">
              Khám phá chiến dịch
            </ButtonLink>
            {campaignHref && (
              <ButtonLink href={campaignHref} className="max-sm:w-full">
                Quay lại chiến dịch để đăng ký lại
              </ButtonLink>
            )}
          </div>
        }
      >
        Liên kết xác nhận chỉ có hiệu lực trong 48 giờ để bảo vệ hộp thư của bạn. Hãy quay lại trang chiến dịch và nhập
        lại email để nhận liên kết mới.
      </EmptyState>
    )
  }

  if (result === "error" && token) {
    return (
      <EmptyState
        level={1}
        icon={<ClockIcon width={40} height={40} />}
        title="Chưa xác nhận được lúc này"
        action={
          <div className="flex w-full max-w-[68ch] flex-col justify-center gap-3 sm:flex-row">
            <ButtonLink href={campaignHref ?? "/chien-dich"} variant="secondary" className="max-sm:w-full">
              {campaignHref ? "Quay lại chiến dịch" : "Khám phá chiến dịch"}
            </ButtonLink>
            <form method="post" action="/api/email/confirm" className="max-sm:w-full">
              <input type="hidden" name="token" value={token} />
              {slug && <input type="hidden" name="slug" value={slug} />}
              <Button type="submit" className="max-sm:w-full">
                Thử xác nhận lại
              </Button>
            </form>
          </div>
        }
      >
        Give tạm thời chưa xử lý được yêu cầu xác nhận. Hãy thử lại sau ít phút hoặc gửi email tới{" "}
        <a href={GIVE_CONTACT_HREF} className="link">
          {GIVE_CONTACT_EMAIL}
        </a>{" "}
        nếu cần hỗ trợ.
      </EmptyState>
    )
  }

  if (!token || result === "invalid" || result === "not_found") {
    return (
      <EmptyState
        level={1}
        title="Liên kết xác nhận không hợp lệ hoặc đã được dùng"
        action={
          <div className="flex w-full max-w-[68ch] flex-col justify-center gap-3 sm:flex-row">
            <ButtonLink href="/" variant="secondary" className="max-sm:w-full">
              Về trang chủ
            </ButtonLink>
            <ButtonLink href={campaignHref ?? "/chien-dich"} className="max-sm:w-full">
              {campaignHref ? "Quay lại chiến dịch" : "Khám phá chiến dịch"}
            </ButtonLink>
          </div>
        }
      >
        Mỗi liên kết xác nhận chỉ sử dụng được một lần. Nếu bạn đã xác nhận trước đó thì không cần thao tác lại; nếu
        chưa, hãy quay lại trang chiến dịch để nhận liên kết mới.
      </EmptyState>
    )
  }

  return (
    <section className="container-page flex flex-col items-center py-16 text-center sm:py-24">
      <span className="text-primary">
        <BellIcon width={40} height={40} />
      </span>
      <h1 className="mt-4 text-h1-phone tracking-tight text-balance sm:text-h1">
        Xác nhận nhận email thông báo chiến dịch
      </h1>
      <p className="mt-3 max-w-[68ch] text-balance text-fg">
        Bấm nút bên dưới để hoàn tất đăng ký nhận thông báo qua email mà không cần tạo tài khoản Give.
      </p>

      <div data-confirm-summary="true" className="mt-8 w-full max-w-[68ch] rounded-md bg-surface p-4 text-left sm:p-6">
        <h2 className="text-base font-semibold text-fg">Bạn sẽ nhận được</h2>
        <ul className="mt-3 space-y-2 text-sm text-fg">
          {ALERT_BENEFITS.map((item) => (
            <li key={item} className="flex items-start gap-2">
              <CheckIcon width={16} height={16} className="mt-0.5 shrink-0 text-primary" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-8 flex w-full max-w-[68ch] flex-col items-center justify-center gap-3 sm:flex-row">
        <ButtonLink href={campaignHref ?? "/chien-dich"} variant="secondary" className="max-sm:w-full">
          {campaignHref ? "Quay lại chiến dịch" : "Khám phá chiến dịch"}
        </ButtonLink>
        <form method="post" action="/api/email/confirm" className="max-sm:w-full">
          <input type="hidden" name="token" value={token} />
          {slug && <input type="hidden" name="slug" value={slug} />}
          <Button type="submit" size="lg" className="max-sm:w-full">
            Xác nhận nhận thông báo
          </Button>
        </form>
      </div>
    </section>
  )
}
