import { ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { SearchIcon } from "@/components/ui/icons"

export default function CampaignUpdatesNotFound() {
  return (
    <EmptyState
      level={1}
      title="Không tìm thấy trang hành trình chiến dịch"
      icon={<SearchIcon width={40} height={40} />}
      action={
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <ButtonLink href="/chien-dich">Khám phá chiến dịch</ButtonLink>
        </div>
      }
    >
      Trang hành trình, lộ trình mốc mục tiêu và nhật ký cập nhật chỉ hiển thị cho chiến dịch công khai. Chiến dịch này
      không tồn tại, chưa được công khai, đang tạm dừng hoặc đã hủy.
    </EmptyState>
  )
}
