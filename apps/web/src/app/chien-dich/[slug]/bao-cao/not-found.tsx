import { ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { SearchIcon } from "@/components/ui/icons"

export default function CampaignReportNotFound() {
  return (
    <EmptyState
      level={1}
      title="Không tìm thấy hồ sơ quyết toán"
      icon={<SearchIcon width={40} height={40} />}
      action={
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <ButtonLink href="/chien-dich">Khám phá chiến dịch</ButtonLink>
        </div>
      }
    >
      Hồ sơ minh bạch và quyết toán chỉ hiển thị cho các chiến dịch đã công khai hoạt động hoặc đã kết thúc. Chiến dịch
      này không tồn tại, chưa mở gây quỹ, đang tạm dừng hoặc đã hủy.
    </EmptyState>
  )
}
