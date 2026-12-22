"use client"

import { Button, ButtonLink } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"

/** Next.js 16 route error boundary for `/quan-ly/chien-dich/[id]/giao-qua` (DOS/Give#1154). */
export default function FulfillmentErrorPage({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div className="container-page pt-6 pb-16 sm:pt-8 lg:pb-24">
      <div className="max-w-160 space-y-6">
        <h1 className="text-h1-phone tracking-tight sm:text-h1">Không tải được trang giao quà cho người ủng hộ</h1>
        <Callout tone="danger" role="alert">
          Có thể kết nối bị gián đoạn hoặc hệ thống đang bận. Trạng thái giao quà và khảo sát của người ủng hộ không bị
          ảnh hưởng; hãy thử lại sau ít phút.
        </Callout>
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => retry()}>Thử lại</Button>
          <ButtonLink href="/quan-ly/chien-dich" variant="secondary">
            Về Chiến dịch của tôi
          </ButtonLink>
        </div>
      </div>
    </div>
  )
}
