"use client"

import { useActionState, useId, useRef, useState, useTransition } from "react"

import { Badge } from "@/components/ui/Badge"
import { Button, ButtonLink } from "@/components/ui/Button"
import { InfoTip } from "@/components/ui/InfoTip"
import { ModalDialog } from "@/components/ui/ModalDialog"
import type { ActionResult } from "@/lib/errors"
import { formatDate } from "@/lib/format"
import {
  TINGEE_ACCOUNT_TYPE_OPTIONS,
  type OrganizerTingeeAccountType,
  type OrganizerTingeeLink,
  type StartTingeeLinkResult,
  type TingeeUiConfig,
} from "@/lib/tingee-links"
import { allowedTingeeAccountTypesForBank, tingeeBankByBin } from "@/lib/tingee-banks"

export interface TingeeLinkPanelProps {
  id?: string
  bankBin: string | null
  bankName: string
  isCrypto: boolean
  isVerifiedAndUsable: boolean
  link: OrganizerTingeeLink | null
  tingeeUiConfig: TingeeUiConfig
  startAction: (accountType: OrganizerTingeeAccountType) => Promise<StartTingeeLinkResult>
  unlinkAction: (state: ActionResult, formData: FormData) => Promise<ActionResult>
}

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    const host = parsed.hostname.toLowerCase()
    const hostAllowed = host === "tingee.vn" || host.endsWith(".tingee.vn")
    return parsed.protocol === "https:" && !parsed.username && !parsed.password && hostAllowed
  } catch {
    return false
  }
}

/**
 * Organizer Tingee automatic bank-transfer confirmation settings panel
 * rendered inside each receiving account card on `/quan-ly/tai-khoan`
 * (DOS/Give#25 Phase 2, DESIGN.md v2).
 *
 * Plain natural Vietnamese with zero engineering jargon; supplemental
 * explanation lives inside `<InfoTip>` for progressive disclosure.
 */
export function TingeeLinkPanel({
  id,
  bankBin,
  bankName,
  isCrypto,
  isVerifiedAndUsable,
  link,
  tingeeUiConfig,
  startAction,
  unlinkAction,
}: TingeeLinkPanelProps) {
  const selectId = useId()
  const confirmTitleId = useId()
  const unlinkTriggerRef = useRef<HTMLButtonElement>(null)

  const [accountType, setAccountType] = useState<OrganizerTingeeAccountType>("personal-account")
  const [startError, setStartError] = useState<string | null>(null)
  const [dismissedUnlinkNotice, setDismissedUnlinkNotice] = useState(false)
  const [isStarting, startTransition] = useTransition()
  const [confirmUnlinkOpen, setConfirmUnlinkOpen] = useState(false)

  const [unlinkState, unlinkFormAction, isUnlinking] = useActionState<ActionResult, FormData>(
    async (prevState, formData) => {
      const result = await unlinkAction(prevState, formData)
      setDismissedUnlinkNotice(false)
      setConfirmUnlinkOpen(false)
      return result
    },
    null
  )

  if (isCrypto || !bankBin) return null

  const bankCap = tingeeBankByBin(bankBin)
  const allowedAccountTypes = allowedTingeeAccountTypesForBank(bankBin)
  const hasRestrictedAccountTypes =
    allowedAccountTypes.length > 0 && allowedAccountTypes.length < TINGEE_ACCOUNT_TYPE_OPTIONS.length
  const effectiveAccountType: OrganizerTingeeAccountType =
    allowedAccountTypes.length > 0 && !allowedAccountTypes.includes(accountType) ? allowedAccountTypes[0] : accountType
  const isVaBank = bankCap?.linkMode === "va"
  const enabledBankNames = [
    ...new Set(
      tingeeUiConfig.enabledBankBins
        .map((bin) => tingeeBankByBin(bin)?.name)
        .filter((name): name is string => Boolean(name))
    ),
  ]
  const activeAutomatedNumber =
    link?.status === "active" &&
    link.link_mode === "va" &&
    link.va_account_number.trim() !== "" &&
    link.va_account_number.trim() !== link.account_number.trim()
      ? link.va_account_number.trim()
      : null

  const bankEnabled = tingeeUiConfig.configured && tingeeUiConfig.enabledBankBins.includes(bankBin)
  const needsValidPhone = tingeeUiConfig.needsValidPhone === true
  const canStart = isVerifiedAndUsable && bankEnabled && !needsValidPhone
  const isUnlinkSuccess = !dismissedUnlinkNotice && unlinkState?.ok === true
  const hasLiveLink = link?.status === "active" || link?.status === "pending"

  // In Safe Mode (`TINGEE_*` unset), hide the entire Tingee panel unless an
  // existing active/pending link still needs unlink controls or an in-progress
  // unlink confirmation notice is visible.
  if (!tingeeUiConfig.configured && !hasLiveLink && !isUnlinkSuccess) return null

  const handleStartLink = () => {
    setStartError(null)
    setDismissedUnlinkNotice(true)
    startTransition(async () => {
      const result = await startAction(effectiveAccountType)
      if (!result.ok) {
        setStartError(result.message)
        return
      }
      if (!isSafeHttpsUrl(result.url)) {
        setStartError("Đường dẫn xác nhận ngân hàng không hợp lệ. Hãy thử lại sau.")
        return
      }
      window.location.assign(result.url)
    })
  }

  const accountTypeSelect = (
    <div className="sm:min-w-60">
      <div className="flex items-center gap-1.5">
        <label htmlFor={selectId} className="label text-sm">
          Loại tài khoản ngân hàng
        </label>
        {hasRestrictedAccountTypes && (
          <InfoTip label={`Giải thích loại tài khoản được hỗ trợ cho ${bankName}`}>
            Với {bankName}, báo tiền tự động hiện chỉ hỗ trợ tài khoản cá nhân. Tài khoản hộ kinh doanh và doanh nghiệp
            vẫn hoạt động bình thường bằng hình thức tải sao kê ngân hàng.
          </InfoTip>
        )}
        {isVaBank && (
          <InfoTip label={`Giải thích cách báo tiền tự động với ${bankName}`}>
            Với {bankName}, ngân hàng sẽ cấp một số tài khoản nhận riêng gắn liền với tài khoản của bạn để Give tự động
            cập nhật chuyển khoản. Tiền ủng hộ vẫn đi thẳng vào tài khoản của bạn ngay lập tức; Give không giữ tiền.
          </InfoTip>
        )}
      </div>
      <select
        id={selectId}
        value={effectiveAccountType}
        onChange={(e) => setAccountType(e.target.value as OrganizerTingeeAccountType)}
        className="field"
        disabled={isStarting}
      >
        {TINGEE_ACCOUNT_TYPE_OPTIONS.map((opt) => {
          const isAllowed = allowedAccountTypes.length === 0 || allowedAccountTypes.includes(opt.value)
          return (
            <option key={opt.value} value={opt.value} disabled={!isAllowed}>
              {isAllowed ? opt.label : `${opt.label} (chưa hỗ trợ kết nối tự động)`}
            </option>
          )
        })}
      </select>
    </div>
  )

  return (
    <div id={id} className="space-y-3 border-t border-border pt-4">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <p className="text-sm font-semibold text-fg">Báo tiền tự động</p>
          <InfoTip label="Giải thích cách hoạt động của báo tiền tự động">
            Khi bật, ngân hàng tự động báo giao dịch chuyển khoản vào tài khoản này để Give cập nhật ngay. Tiền ủng hộ
            vẫn đi thẳng vào tài khoản của bạn — Give không giữ tiền và không bao giờ hỏi mật khẩu hay mã OTP ngân hàng.
            Bạn vẫn tải sao kê bất cứ lúc nào.
          </InfoTip>
        </div>

        {link?.status === "active" && !isUnlinkSuccess ? (
          <Badge tone="brand" wrap>
            Đã bật báo tiền tự động
          </Badge>
        ) : link?.status === "pending" && !isUnlinkSuccess ? (
          <Badge tone="warning" wrap>
            Đang chờ xác nhận ngân hàng
          </Badge>
        ) : link?.status === "failed" ? (
          <Badge tone="danger" wrap>
            Kết nối không khớp — cần thử lại
          </Badge>
        ) : !isVerifiedAndUsable || !tingeeUiConfig.configured ? (
          <Badge tone="neutral" wrap>
            Chưa bật
          </Badge>
        ) : !bankEnabled ? (
          <Badge tone="neutral" wrap>
            Dùng tải sao kê
          </Badge>
        ) : needsValidPhone ? (
          <Badge tone="warning" wrap>
            Cần thêm số điện thoại
          </Badge>
        ) : (
          <Badge tone="neutral" wrap>
            Chưa bật
          </Badge>
        )}
      </div>

      {link?.status === "active" && !isUnlinkSuccess ? (
        <div className="space-y-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-muted">
            <span>
              {bankName}
              {link.linked_at ? ` · Kết nối ngày ${formatDate(link.linked_at)}` : ""}
            </span>
            {link.notifies_debit && (
              <span className="inline-flex max-w-full min-w-0 items-center gap-1">
                <Badge tone="info" wrap className="min-w-0">
                  Tự động ghi nhận cả tiền ra (ACB)
                </Badge>
                <InfoTip label="Giải thích tự động ghi nhận tiền ra với ACB">
                  Với ACB, cả giao dịch tiền vào và tiền ra đều được cập nhật tự động để bạn giải trình khoản chi nhanh
                  hơn và minh bạch hơn.
                </InfoTip>
              </span>
            )}
          </div>
          {activeAutomatedNumber && (
            <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
              <span>
                Số nhận tự động:{" "}
                <span className="font-mono font-semibold text-fg tabular-nums">{activeAutomatedNumber}</span>
              </span>
              <InfoTip label="Giải thích số tài khoản nhận xác nhận tự động">
                Ngân hàng cấp số nhận riêng này cho tài khoản của bạn để xác nhận chuyển khoản tự động. Tiền ủng hộ vẫn
                vào thẳng tài khoản chính của bạn ngay lập tức; Give không giữ tiền.
              </InfoTip>
            </div>
          )}
          <div>
            <Button ref={unlinkTriggerRef} type="button" variant="secondary" onClick={() => setConfirmUnlinkOpen(true)}>
              Ngắt kết nối tự động
            </Button>
          </div>
        </div>
      ) : link?.status === "pending" && !isUnlinkSuccess ? (
        <div className="space-y-3">
          <p className="text-sm text-muted">
            Hãy hoàn tất bước xác nhận OTP trực tiếp trên trang ngân hàng; trạng thái sẽ tự cập nhật sau khi ngân hàng
            xác nhận.
          </p>
          {canStart && (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              {accountTypeSelect}
              <Button
                type="button"
                variant="secondary"
                disabled={isStarting}
                onClick={handleStartLink}
                className="shrink-0"
              >
                {isStarting ? "Đang mở trang ngân hàng…" : "Mở lại trang xác nhận ngân hàng"}
              </Button>
            </div>
          )}
          <div>
            <Button ref={unlinkTriggerRef} type="button" variant="ghost" onClick={() => setConfirmUnlinkOpen(true)}>
              Hủy kết nối đang chờ
            </Button>
          </div>
        </div>
      ) : !tingeeUiConfig.configured ? (
        <p className="text-sm text-muted">
          Tính năng báo tiền tự động hiện chưa bật. Tài khoản vẫn hoạt động bình thường bằng hình thức tải sao kê ngân
          hàng.
        </p>
      ) : !isVerifiedAndUsable ? (
        <p className="text-sm text-muted">
          Sau khi tài khoản và hồ sơ người tổ chức được xác minh, bạn có thể bật báo tiền tự động tại đây.
        </p>
      ) : (
        <div className="space-y-3">
          {link?.status === "failed" && (
            <p className="text-sm text-danger">
              Tài khoản bạn chọn bên ngân hàng chưa trùng với số tài khoản hoặc tên chủ tài khoản đã khai báo trên Give.
              Hãy chọn đúng tài khoản này khi thử lại.
            </p>
          )}

          {!bankEnabled ? (
            <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
              <span>{bankName} hiện chưa hỗ trợ báo tiền tự động — bạn vẫn tải sao kê ngân hàng như bình thường.</span>
              <InfoTip label="Giải thích phạm vi ngân hàng hỗ trợ báo tiền tự động">
                {enabledBankNames.length > 0
                  ? `Hiện Give hỗ trợ báo tiền tự động cho ${enabledBankNames.join(", ")}. Các ngân hàng khác vẫn dùng tải sao kê ngân hàng đầy đủ và minh bạch như bình thường.`
                  : "Hiện chưa có ngân hàng nào bật báo tiền tự động. Bạn vẫn dùng tải sao kê ngân hàng đầy đủ và minh bạch như bình thường."}
              </InfoTip>
            </div>
          ) : needsValidPhone ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5 text-sm text-fg">
                <span>
                  Cần cập nhật số điện thoại di động Việt Nam hợp lệ (10 chữ số, bắt đầu bằng 0) trong hồ sơ người tổ
                  chức trước khi bật báo tiền tự động.
                </span>
                <InfoTip label="Giải thích vì sao cần số điện thoại hợp lệ">
                  Số điện thoại dùng để tạo hồ sơ báo tiền tự động riêng cho bạn với đối tác ngân hàng, giúp tách biệt
                  hoàn toàn dữ liệu giao dịch của bạn với các người tổ chức khác.
                </InfoTip>
              </div>
              <div>
                <ButtonLink href="/tao-chien-dich" variant="secondary" size="sm">
                  Cập nhật số điện thoại trong hồ sơ
                </ButtonLink>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              {accountTypeSelect}
              <Button
                type="button"
                variant="secondary"
                disabled={isStarting}
                onClick={handleStartLink}
                className="shrink-0"
              >
                {isStarting
                  ? "Đang mở trang ngân hàng…"
                  : link?.status === "failed"
                    ? "Thử kết nối lại"
                    : "Bật báo tiền tự động"}
              </Button>
            </div>
          )}
        </div>
      )}

      {startError && (
        <p role="alert" className="text-sm font-medium text-danger">
          {startError}
        </p>
      )}
      {!dismissedUnlinkNotice && unlinkState && (
        <p
          role={unlinkState.ok ? "status" : "alert"}
          aria-live={unlinkState.ok ? "polite" : "assertive"}
          className={unlinkState.ok ? "text-sm font-medium text-primary" : "text-sm font-medium text-danger"}
        >
          {unlinkState.message}
        </p>
      )}

      <ModalDialog
        open={confirmUnlinkOpen}
        onClose={() => setConfirmUnlinkOpen(false)}
        titleId={confirmTitleId}
        title={link?.status === "pending" ? "Hủy kết nối đang chờ?" : "Ngắt kết nối tự động?"}
        returnFocusRef={unlinkTriggerRef}
      >
        <p className="text-sm text-fg">
          {link?.status === "pending"
            ? "Phiên chờ xác nhận ngân hàng hiện tại sẽ bị hủy. Bạn có thể bắt đầu kết nối lại bất cứ lúc nào."
            : activeAutomatedNumber
              ? "Give sẽ ngừng nhận và không lưu thêm thông báo chuyển khoản tự động cho tài khoản này. Số tài khoản nhận tự động sẽ ngừng hoạt động và các ảnh mã QR đã lưu trước đó chứa số này sẽ không còn chuyển khoản được; các giao dịch mới trên trang chiến dịch sẽ tự chuyển về số tài khoản chính của bạn. Các giao dịch đã ghi nhận vẫn giữ nguyên, và bạn tiếp tục cập nhật bằng cách tải sao kê ngân hàng."
              : "Give sẽ ngừng nhận và không lưu thêm thông báo chuyển khoản tự động cho tài khoản này. Các giao dịch đã ghi nhận vẫn giữ nguyên, và bạn tiếp tục cập nhật bằng cách tải sao kê ngân hàng. Nếu muốn hủy hoàn toàn quyền chia sẻ biến động phía ngân hàng, bạn có thể tắt thêm trong ứng dụng ngân hàng của mình."}
        </p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button type="button" variant="secondary" disabled={isUnlinking} onClick={() => setConfirmUnlinkOpen(false)}>
            Giữ nguyên
          </Button>
          <form action={unlinkFormAction}>
            {link && <input type="hidden" name="link_id" value={link.id} />}
            <Button type="submit" variant="danger" disabled={isUnlinking}>
              {isUnlinking
                ? "Đang ngắt kết nối…"
                : link?.status === "pending"
                  ? "Hủy phiên chờ"
                  : "Ngắt kết nối tự động"}
            </Button>
          </form>
        </div>
      </ModalDialog>
    </div>
  )
}
