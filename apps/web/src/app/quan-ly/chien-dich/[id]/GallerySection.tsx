import Image from "next/image"

import { ActionForm, SubmitButton } from "@/components/forms"
import { PublicPiiGuardedInput } from "@/components/PublicPiiGuardedInput"
import { buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import {
  MAX_GALLERY_CAPTION_LENGTH,
  MAX_GALLERY_PHOTOS,
  sortGalleryPhotos,
  type CampaignGalleryPhoto,
} from "@/lib/campaign-gallery"
import { isEditableStatus, type CampaignStatus } from "@/lib/campaigns"
import { privateCoverUrl } from "@/lib/cover-urls"

import { fileInputClass, Panel } from "../../_components/Panel"
import { deleteGalleryPhoto, moveGalleryPhoto, updateGalleryPhotoCaption, uploadGalleryPhoto } from "../gallery-actions"

/**
 * Multi-photo campaign gallery editor in `/quan-ly/chien-dich/[id]` (DOS/Give#356).
 * Editable by the owning organizer and accepted co-organizer editors while the
 * campaign is `draft` or `changes_requested` (matching cover image rules).
 */
export function GallerySection({
  campaignId,
  status,
  photos,
}: {
  campaignId: string
  status: CampaignStatus
  /** null when gallery photos could not be loaded. */
  photos: CampaignGalleryPhoto[] | null
}) {
  const editable = isEditableStatus(status)
  const ordered = photos ? sortGalleryPhotos(photos) : []

  return (
    <Panel
      id="photo-gallery"
      title="Thư viện ảnh"
      description={
        <p>
          Tải lên tối đa {MAX_GALLERY_PHOTOS} ảnh kèm chú thích ngắn (tách biệt với ảnh bìa) để người ủng hộ thấy rõ
          hoàn cảnh, tiến độ hoặc sản phẩm của chiến dịch.{" "}
          {editable
            ? "Bạn có thể thêm, sửa chú thích, sắp xếp hoặc xóa ảnh khi chiến dịch là bản nháp hoặc cần chỉnh sửa."
            : "Thư viện ảnh chỉ sửa được khi chiến dịch là bản nháp hoặc cần chỉnh sửa."}
        </p>
      }
    >
      {!photos ? (
        <Callout tone="danger">Không tải được thư viện ảnh. Hãy tải lại trang.</Callout>
      ) : ordered.length === 0 ? (
        <p className="text-muted">
          {editable
            ? `Chưa có ảnh nào trong thư viện. Bạn có thể thêm tối đa ${MAX_GALLERY_PHOTOS} ảnh.`
            : "Chiến dịch không có ảnh trong thư viện."}
        </p>
      ) : (
        <ol className="space-y-4">
          {ordered.map((photo, index) => {
            const label = `Ảnh ${index + 1}`
            return (
              <li key={photo.id} className="min-w-0 rounded-md border border-border p-4 sm:p-6">
                <div className="grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
                  <div className="relative aspect-video overflow-hidden rounded border border-border bg-surface">
                    <Image
                      src={privateCoverUrl(photo.storage_path)}
                      unoptimized
                      alt={photo.alt ?? `${label} trong thư viện`}
                      fill
                      sizes="(min-width: 640px) 200px, 100vw"
                      className="object-cover"
                    />
                  </div>
                  <div className="min-w-0 space-y-3">
                    <p className="text-sm font-semibold text-muted tabular-nums">
                      {label} / {ordered.length}
                    </p>
                    {editable ? (
                      <>
                        <ActionForm
                          action={updateGalleryPhotoCaption.bind(null, campaignId, photo.id)}
                          className="space-y-3"
                        >
                          <div key={`${photo.id}:${photo.alt ?? ""}`}>
                            <label htmlFor={`gallery_caption_${photo.id}`} className="label">
                              Chú thích ảnh (không bắt buộc)
                            </label>
                            <PublicPiiGuardedInput
                              id={`gallery_caption_${photo.id}`}
                              name="caption"
                              warningId={`gallery_caption_${photo.id}_pii_warning`}
                              surfaceLabel="chú thích ảnh công khai trong thư viện chiến dịch"
                              className="field"
                              maxLength={MAX_GALLERY_CAPTION_LENGTH}
                              defaultValue={photo.alt ?? ""}
                              placeholder="Mô tả ngắn nội dung ảnh (để trống để xóa chú thích)"
                            />
                          </div>
                          <SubmitButton className={buttonClass({ variant: "secondary", size: "sm" })}>
                            Lưu chú thích<span className="sr-only"> cho {label}</span>
                          </SubmitButton>
                        </ActionForm>
                        <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                          {index > 0 && (
                            <ActionForm action={moveGalleryPhoto.bind(null, campaignId, photo.id, "up")}>
                              <SubmitButton className={buttonClass({ variant: "secondary", size: "sm" })}>
                                ↑ Lên<span className="sr-only">: {label}</span>
                              </SubmitButton>
                            </ActionForm>
                          )}
                          {index < ordered.length - 1 && (
                            <ActionForm action={moveGalleryPhoto.bind(null, campaignId, photo.id, "down")}>
                              <SubmitButton className={buttonClass({ variant: "secondary", size: "sm" })}>
                                ↓ Xuống<span className="sr-only">: {label}</span>
                              </SubmitButton>
                            </ActionForm>
                          )}
                          <ActionForm
                            action={deleteGalleryPhoto.bind(null, campaignId, photo.id)}
                            confirm={`Xóa ${label.toLowerCase()} khỏi thư viện?`}
                          >
                            <SubmitButton className={buttonClass({ variant: "danger", size: "sm" })}>
                              Xóa<span className="sr-only"> {label}</span>
                            </SubmitButton>
                          </ActionForm>
                        </div>
                      </>
                    ) : photo.alt ? (
                      <p className="max-w-[68ch] text-base break-words text-fg">{photo.alt}</p>
                    ) : (
                      <p className="text-sm text-muted">Không có chú thích.</p>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
      )}

      {editable && photos && ordered.length < MAX_GALLERY_PHOTOS && (
        <ActionForm
          action={uploadGalleryPhoto.bind(null, campaignId)}
          resetOnSuccess
          className="mt-6 max-w-160 space-y-6 border-t border-border pt-6"
        >
          <h3 className="text-h3">
            Thêm ảnh{" "}
            <span className="text-sm font-normal text-muted tabular-nums">
              ({ordered.length}/{MAX_GALLERY_PHOTOS})
            </span>
          </h3>
          <div>
            <label htmlFor="gallery_photo" className="label">
              Chọn ảnh
            </label>
            <input
              id="gallery_photo"
              name="photo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              required
              aria-describedby="gallery_photo_hint"
              className={fileInputClass}
            />
            <p id="gallery_photo_hint" className="hint">
              JPEG, PNG hoặc WebP, tối đa 4 MB. Thông tin vị trí (EXIF) sẽ tự động được gỡ bỏ.
            </p>
          </div>
          <div>
            <label htmlFor="gallery_caption" className="label">
              Chú thích ảnh (không bắt buộc)
            </label>
            <PublicPiiGuardedInput
              id="gallery_caption"
              name="caption"
              warningId="gallery_caption_pii_warning"
              surfaceLabel="chú thích ảnh công khai trong thư viện chiến dịch"
              className="field"
              maxLength={MAX_GALLERY_CAPTION_LENGTH}
              aria-describedby="gallery_caption_hint"
              placeholder="Ví dụ: Lớp học hiện tại trước khi sửa chữa"
            />
            <p id="gallery_caption_hint" className="hint">
              Tối đa {MAX_GALLERY_CAPTION_LENGTH} ký tự.
            </p>
          </div>
          <SubmitButton className={buttonClass({ variant: "secondary" })}>Thêm ảnh vào thư viện</SubmitButton>
        </ActionForm>
      )}

      {editable && photos && ordered.length >= MAX_GALLERY_PHOTOS && (
        <p className="mt-4 text-sm text-muted">
          Đã đạt giới hạn tối đa {MAX_GALLERY_PHOTOS} ảnh trong thư viện. Xóa bớt ảnh để tải ảnh mới.
        </p>
      )}
    </Panel>
  )
}
