import { ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { SearchIcon } from "@/components/ui/icons"

export default function CsrImpactCertificateNotFound() {
  return (
    <EmptyState
      level={1}
      title="Không tìm thấy chứng nhận tài trợ đối ứng"
      icon={<SearchIcon width={40} height={40} />}
      action={
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <ButtonLink href="/chien-dich">Khám phá chiến dịch</ButtonLink>
        </div>
      }
    >
      Chứng nhận tác động tài trợ đối ứng 1:1 chỉ hiển thị cho các chiến dịch thiện nguyện công khai có đợt tài trợ đối
      ứng doanh nghiệp đang công bố.
    </EmptyState>
  )
}
