import { ButtonLink } from "@/components/ui/Button"
import { EmptyState } from "@/components/ui/EmptyState"
import { SearchIcon } from "@/components/ui/icons"

export default function CategoryHubNotFound() {
  return (
    <EmptyState
      level={1}
      title="Không tìm thấy danh mục"
      icon={<SearchIcon width={40} height={40} />}
      action={
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <ButtonLink href="/chien-dich" variant="secondary">
            Khám phá chiến dịch
          </ButtonLink>
          <ButtonLink href="/danh-muc">Xem tất cả danh mục</ButtonLink>
        </div>
      }
    >
      Danh mục này không tồn tại hoặc không còn hoạt động trên Give.
    </EmptyState>
  )
}
