import { ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { SearchIcon } from "@/components/ui/icons"

export default function CampaignPosterNotFound() {
  return (
    <EmptyState
      level={1}
      title="Không tìm thấy bản in poster"
      icon={<SearchIcon width={40} height={40} />}
      action={
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <ButtonLink href="/chien-dich">Khám phá chiến dịch</ButtonLink>
        </div>
      }
    >
      Bản in poster sự kiện chỉ khả dụng cho chiến dịch công khai đang gây quỹ và đang mở nhận ủng hộ. Chiến dịch này
      không tồn tại, chưa mở, đã kết thúc hoặc đang tạm dừng nhận tiền.
    </EmptyState>
  )
}
