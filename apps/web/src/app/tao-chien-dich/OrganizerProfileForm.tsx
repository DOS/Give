"use client"

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"

import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { Field } from "@/components/ui/Field"
import { AlertCircleIcon, CheckIcon, SearchIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import type { Organizer } from "@/lib/campaigns"
import type { ActionResult } from "@/lib/errors"
import { isImeEvent } from "@/lib/keyboard-shortcuts"
import {
  compareOrgLegalName,
  normalizeVietnameseTaxCode,
  ORG_LEGAL_NAME_MATCH_LEVELS,
  VIETNAMESE_TAX_CODE_RE,
  type OrgLegalNameComparison,
  type OrgLegalNameMatchLevel,
  type TaxLookupSnapshot,
} from "@/lib/org-verification-pure"

const LEGAL_NAME_MAX_LENGTH = 120
const DISPLAY_NAME_MAX_LENGTH = 80
const TAX_LOOKUP_ENDPOINT = "/api/me/org-verification/tax-lookup"
const FAIL_OPEN_NOTICE_VI = "Không chặn việc tạo hồ sơ — bạn vẫn có thể tự nhập đúng tên theo Giấy phép kinh doanh."
const INVALID_MST_ERROR_VI =
  "Mã số thuế chưa đúng định dạng. Vui lòng nhập 10 chữ số (hoặc viết liền 13 chữ số cho chi nhánh)."

const TAX_LOOKUP_OK_STATUSES = new Set(["found", "not_found", "timeout", "rate_limited", "unavailable"] as const)
const MATCH_LEVEL_SET = new Set<string>(ORG_LEGAL_NAME_MATCH_LEVELS)

type TaxLookupOkStatus = "found" | "not_found" | "timeout" | "rate_limited" | "unavailable"

type TaxLookupClientResponse =
  | {
      ok: true
      status: TaxLookupOkStatus
      taxId: string
      snapshot: TaxLookupSnapshot | null
      nameComparison?: OrgLegalNameComparison | null
      messageVi: string
    }
  | {
      ok: false
      status: string
      messageVi: string
      retryAfterSeconds?: number
    }

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isBoundedString(value: unknown, min: number, max: number): value is string {
  return typeof value === "string" && value.length >= min && value.length <= max
}

function isNullableBoundedString(value: unknown, max: number): value is string | null {
  return value === null || (typeof value === "string" && value.length <= max)
}

function parseOrgLegalNameComparison(value: unknown): OrgLegalNameComparison | null {
  if (!isPlainRecord(value)) return null
  if (typeof value.matchLevel !== "string" || !MATCH_LEVEL_SET.has(value.matchLevel)) return null
  if (!isBoundedString(value.detailVi, 1, 400)) return null
  return {
    matchLevel: value.matchLevel as OrgLegalNameMatchLevel,
    detailVi: value.detailVi,
  }
}

function parseTaxLookupSnapshot(value: unknown): TaxLookupSnapshot | null {
  if (!isPlainRecord(value)) return null
  if (typeof value.taxCode !== "string" || !VIETNAMESE_TAX_CODE_RE.test(value.taxCode)) return null
  if (!isBoundedString(value.officialName, 1, 300)) return null
  if (!isNullableBoundedString(value.internationalName, 300)) return null
  if (!isNullableBoundedString(value.shortName, 160)) return null
  if (!isNullableBoundedString(value.address, 500)) return null
  if (!isNullableBoundedString(value.taxStatus, 200)) return null
  if (value.provider !== "vietqr_business") return null
  if (!isBoundedString(value.fetchedAtIso, 1, 64)) return null

  let legalNameComparison: OrgLegalNameComparison | undefined
  if (value.legalNameComparison !== undefined) {
    const parsed = parseOrgLegalNameComparison(value.legalNameComparison)
    if (!parsed) return null
    legalNameComparison = parsed
  }

  let bankAccountHolderComparison: OrgLegalNameComparison | undefined
  if (value.bankAccountHolderComparison !== undefined) {
    const parsed = parseOrgLegalNameComparison(value.bankAccountHolderComparison)
    if (!parsed) return null
    bankAccountHolderComparison = parsed
  }

  return {
    taxCode: value.taxCode,
    officialName: value.officialName,
    internationalName: value.internationalName,
    shortName: value.shortName,
    address: value.address,
    taxStatus: value.taxStatus,
    provider: "vietqr_business",
    fetchedAtIso: value.fetchedAtIso,
    ...(legalNameComparison ? { legalNameComparison } : {}),
    ...(bankAccountHolderComparison ? { bankAccountHolderComparison } : {}),
  }
}

function parseTaxLookupClientResponse(raw: unknown): TaxLookupClientResponse | null {
  if (!isPlainRecord(raw) || typeof raw.ok !== "boolean") return null
  if (raw.ok) {
    if (typeof raw.status !== "string" || !TAX_LOOKUP_OK_STATUSES.has(raw.status as TaxLookupOkStatus)) return null
    if (typeof raw.taxId !== "string" || typeof raw.messageVi !== "string") return null
    const snapshot = raw.snapshot === null ? null : parseTaxLookupSnapshot(raw.snapshot)
    if (raw.snapshot !== null && !snapshot) return null
    let nameComparison: OrgLegalNameComparison | null | undefined
    if (raw.nameComparison !== undefined) {
      if (raw.nameComparison === null) {
        nameComparison = null
      } else {
        const parsedComparison = parseOrgLegalNameComparison(raw.nameComparison)
        if (!parsedComparison) return null
        nameComparison = parsedComparison
      }
    }
    return {
      ok: true,
      status: raw.status as TaxLookupOkStatus,
      taxId: raw.taxId,
      snapshot,
      ...(nameComparison !== undefined ? { nameComparison } : {}),
      messageVi: raw.messageVi,
    }
  }

  if (typeof raw.status !== "string" || typeof raw.messageVi !== "string") return null
  if (
    raw.retryAfterSeconds !== undefined &&
    (typeof raw.retryAfterSeconds !== "number" || !Number.isFinite(raw.retryAfterSeconds))
  ) {
    return null
  }
  return {
    ok: false,
    status: raw.status,
    messageVi: raw.messageVi,
    ...(raw.retryAfterSeconds !== undefined ? { retryAfterSeconds: raw.retryAfterSeconds } : {}),
  }
}

type LookupViewState =
  | { status: "idle" }
  | { status: "loading"; taxId: string }
  | {
      status: "found"
      snapshot: TaxLookupSnapshot
      appliedNoticeVi: string | null
    }
  | {
      status: "notice"
      tone: "warning" | "danger"
      messageVi: string
    }

function clampFieldValue(raw: string, maxLength: number): string {
  const trimmed = raw.trim()
  if (trimmed.length <= maxLength) return trimmed
  return trimmed.slice(0, maxLength).trimEnd()
}

function matchBadgeMeta(matchLevel: OrgLegalNameMatchLevel): { tone: BadgeTone; label: string } {
  switch (matchLevel) {
    case "exact":
      return { tone: "brand", label: "Khớp chính xác" }
    case "strong_match":
      return { tone: "brand", label: "Khớp mạnh" }
    case "partial_match":
      return { tone: "warning", label: "Khớp một phần" }
    case "mismatch":
      return { tone: "danger", label: "Chưa khớp tên khai báo" }
  }
}

function setUncontrolledInputValue(input: HTMLInputElement | null, nextValue: string): void {
  if (!input) return
  input.value = nextValue
  input.dispatchEvent(new Event("input", { bubbles: true }))
}

/**
 * Client-enhanced organizer profile form on `/tao-chien-dich` (DOS/Give#1020).
 *
 * Preserves full progressive enhancement and zero-JS compatibility for
 * `saveOrganizer` (all native form inputs `kind`, `legal_name`, `display_name`,
 * `phone` remain uncontrolled with identical names, constraints, and `defaultValue`).
 * When `kind === "organization"` is active in JS-enabled browsers, reveals an
 * optional Vietnamese Tax ID (MST) lookup helper powered by Layer 1 VietQR (#1013).
 */
export function OrganizerProfileForm({
  organizer,
  action,
  fetchImpl,
}: {
  organizer: Organizer | null
  action: (state: ActionResult, formData: FormData) => Promise<ActionResult>
  /** Optional fetch override for deterministic unit tests. */
  fetchImpl?: typeof fetch
}) {
  const warnsReverify = organizer?.verification_status === "verified" || organizer?.verification_status === "pending"
  const [kind, setKind] = useState<"individual" | "organization">(
    organizer?.kind === "organization" ? "organization" : "individual"
  )
  const [taxCodeInput, setTaxCodeInput] = useState("")
  const [taxInputError, setTaxInputError] = useState<string | null>(null)
  const [legalNameDraft, setLegalNameDraft] = useState(organizer?.legal_name ?? "")
  const [lookupState, setLookupState] = useState<LookupViewState>({ status: "idle" })

  const orgRadioRef = useRef<HTMLInputElement>(null)
  const taxCodeInputRef = useRef<HTMLInputElement>(null)
  const legalNameInputRef = useRef<HTMLInputElement>(null)
  const displayNameInputRef = useRef<HTMLInputElement>(null)
  const abortControllerRef = useRef<AbortController | null>(null)
  const requestSeqRef = useRef(0)

  // Sync uncontrolled DOM state after hydration / bfcache restore so pre-hydration
  // radio selection or legal_name typing never desyncs the MST helper panel.
  useEffect(() => {
    const domKind = orgRadioRef.current?.checked ? "organization" : "individual"
    setKind((prev) => (prev === domKind ? prev : domKind))
    const domLegalName = legalNameInputRef.current?.value
    if (typeof domLegalName === "string") {
      setLegalNameDraft((prev) => (prev === domLegalName ? prev : domLegalName))
    }

    return () => {
      requestSeqRef.current += 1
      abortControllerRef.current?.abort()
      abortControllerRef.current = null
    }
  }, [])

  const activeComparison = useMemo<OrgLegalNameComparison | null>(() => {
    if (lookupState.status !== "found") return null
    const declared = legalNameDraft.trim()
    if (!declared) return null
    return compareOrgLegalName(declared, lookupState.snapshot.officialName)
  }, [legalNameDraft, lookupState])

  function cancelPendingLookup() {
    requestSeqRef.current += 1
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
  }

  function handleKindChange(nextKind: "individual" | "organization") {
    setKind(nextKind)
    if (nextKind === "individual") {
      cancelPendingLookup()
      setTaxInputError(null)
      if (lookupState.status === "loading") {
        setLookupState({ status: "idle" })
      }
    }
  }

  function handleTaxInputChange(nextValue: string) {
    setTaxCodeInput(nextValue)
    if (taxInputError) {
      setTaxInputError(null)
    }
    const normalized = normalizeVietnameseTaxCode(nextValue)
    if (lookupState.status === "loading" && normalized !== lookupState.taxId) {
      cancelPendingLookup()
      setLookupState({ status: "idle" })
    } else if (lookupState.status === "found" && normalized !== lookupState.snapshot.taxCode) {
      setLookupState({ status: "idle" })
    } else if (lookupState.status === "notice") {
      setLookupState({ status: "idle" })
    }
  }

  function handleTaxInputBlur() {
    const trimmed = taxCodeInput.trim()
    if (!trimmed) {
      setTaxInputError(null)
      return
    }
    if (!normalizeVietnameseTaxCode(trimmed)) {
      setTaxInputError(INVALID_MST_ERROR_VI)
    }
  }

  async function handleLookup() {
    const normalized = normalizeVietnameseTaxCode(taxCodeInput)
    if (!normalized) {
      setTaxInputError(INVALID_MST_ERROR_VI)
      taxCodeInputRef.current?.focus()
      return
    }

    setTaxInputError(null)
    cancelPendingLookup()

    const controller = new AbortController()
    abortControllerRef.current = controller
    const seq = requestSeqRef.current
    const domLegalName = legalNameInputRef.current?.value
    const currentLegalName = (typeof domLegalName === "string" ? domLegalName : legalNameDraft).trim()
    if (typeof domLegalName === "string" && domLegalName !== legalNameDraft) {
      setLegalNameDraft(domLegalName)
    }

    setLookupState({ status: "loading", taxId: normalized })

    const activeFetch = fetchImpl ?? fetch
    try {
      const response = await activeFetch(TAX_LOOKUP_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taxId: normalized,
          ...(currentLegalName ? { declaredLegalName: currentLegalName } : {}),
        }),
        signal: controller.signal,
      })

      let rawJson: unknown = null
      try {
        rawJson = await response.json()
      } catch {
        rawJson = null
      }

      if (seq !== requestSeqRef.current || controller.signal.aborted) return

      const data = parseTaxLookupClientResponse(rawJson)
      if (!data) {
        setLookupState({
          status: "notice",
          tone: response.status === 401 ? "danger" : "warning",
          messageVi:
            response.status === 401
              ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để tra cứu mã số thuế."
              : `Hệ thống tra cứu VietQR tạm thời chưa phản hồi hợp lệ. ${FAIL_OPEN_NOTICE_VI}`,
        })
        return
      }
      if (!data.ok) {
        if (data.status === "invalid_tax_id") {
          setTaxInputError(data.messageVi)
          setLookupState({ status: "idle" })
          taxCodeInputRef.current?.focus()
          return
        }
        setLookupState({
          status: "notice",
          tone: data.status === "unauthorized" ? "danger" : "warning",
          messageVi: data.messageVi,
        })
        return
      }

      if (data.status === "found" && data.snapshot) {
        setLookupState({
          status: "found",
          snapshot: data.snapshot,
          appliedNoticeVi: null,
        })
        return
      }

      setLookupState({
        status: "notice",
        tone: "warning",
        messageVi: data.messageVi || `Không thể tra cứu mã số thuế lúc này. ${FAIL_OPEN_NOTICE_VI}`,
      })
    } catch {
      if (seq !== requestSeqRef.current || controller.signal.aborted) return
      setLookupState({
        status: "notice",
        tone: "warning",
        messageVi: `Không thể kết nối dịch vụ tra cứu VietQR lúc này. ${FAIL_OPEN_NOTICE_VI}`,
      })
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null
      }
    }
  }

  function handleTaxInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter" || isImeEvent(event.nativeEvent)) return
    event.preventDefault()
    if (lookupState.status === "loading") return
    void handleLookup()
  }

  function handleApplyOfficialName() {
    if (lookupState.status !== "found") return
    const { snapshot } = lookupState
    const trimmedOfficial = snapshot.officialName.trim()
    const wasLegalNameTruncated = trimmedOfficial.length > LEGAL_NAME_MAX_LENGTH
    const nextLegalName = clampFieldValue(trimmedOfficial, LEGAL_NAME_MAX_LENGTH)
    setUncontrolledInputValue(legalNameInputRef.current, nextLegalName)
    setLegalNameDraft(nextLegalName)

    const currentDisplayName = displayNameInputRef.current?.value.trim() ?? ""
    const clampedShort = snapshot.shortName ? clampFieldValue(snapshot.shortName, DISPLAY_NAME_MAX_LENGTH) : ""
    const clampedOfficialDisplay = clampFieldValue(trimmedOfficial, DISPLAY_NAME_MAX_LENGTH)
    const usedShortName = clampedShort.length >= 2
    const preferredDisplay = usedShortName ? clampedShort : clampedOfficialDisplay

    let appliedNoticeVi: string
    if (currentDisplayName) {
      appliedNoticeVi = "Đã điền tên pháp lý từ mã số thuế (giữ nguyên tên hiển thị hiện tại)."
    } else if (preferredDisplay.length >= 2) {
      setUncontrolledInputValue(displayNameInputRef.current, preferredDisplay)
      appliedNoticeVi = usedShortName
        ? "Đã điền tên pháp lý và tên hiển thị gợi ý từ mã số thuế."
        : "Đã điền tên pháp lý và tên hiển thị từ mã số thuế."
    } else {
      appliedNoticeVi = "Đã điền tên pháp lý từ mã số thuế."
    }

    if (wasLegalNameTruncated) {
      appliedNoticeVi = `${appliedNoticeVi} Tên pháp lý đã được rút gọn về tối đa ${LEGAL_NAME_MAX_LENGTH} ký tự.`
    }

    setLookupState({
      ...lookupState,
      appliedNoticeVi,
    })
  }

  const isLookingUp = lookupState.status === "loading"
  const taxDescribedBy = ["org_tax_code_info", "org_tax_code_hint", taxInputError ? "org_tax_code_error" : undefined]
    .filter(Boolean)
    .join(" ")

  const activeBadge = activeComparison ? matchBadgeMeta(activeComparison.matchLevel) : null

  return (
    <ActionForm action={action} className="space-y-6">
      <fieldset aria-describedby={warnsReverify ? "organizer_reverify_hint" : undefined}>
        <legend className="label">Bạn gây quỹ với tư cách</legend>
        <div className="flex flex-wrap gap-x-8">
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-fg">
            <input
              type="radio"
              name="kind"
              value="individual"
              defaultChecked={organizer?.kind !== "organization"}
              onChange={() => handleKindChange("individual")}
              className="size-5 shrink-0 accent-primary"
            />
            Cá nhân
          </label>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-fg">
            <input
              ref={orgRadioRef}
              type="radio"
              name="kind"
              value="organization"
              defaultChecked={organizer?.kind === "organization"}
              onChange={() => handleKindChange("organization")}
              className="size-5 shrink-0 accent-primary"
            />
            Tổ chức
          </label>
        </div>
      </fieldset>

      {kind === "organization" && (
        <div data-mst-lookup-panel className="rounded-md bg-surface p-4 noscript:hidden">
          <div className="space-y-2">
            <div className="flex items-center gap-1.5">
              <label htmlFor="org_tax_code" className="mb-0 text-sm font-medium text-fg">
                Tra cứu mã số thuế (MST)
              </label>
              <InfoTip
                id="org_tax_code_info"
                variant="help"
                label="Giải thích lợi ích của việc tra cứu mã số thuế doanh nghiệp"
              >
                Nhập mã số thuế 10 hoặc 13 chữ số để tự động lấy tên pháp lý theo Giấy phép kinh doanh. Tên pháp lý
                trùng khớp chủ tài khoản ngân hàng giúp rút ngắn thời gian xác minh tổ chức.
              </InfoTip>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              <div className="min-w-0 flex-1">
                <input
                  ref={taxCodeInputRef}
                  id="org_tax_code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  enterKeyHint="search"
                  maxLength={20}
                  placeholder="0101245486"
                  value={taxCodeInput}
                  onChange={(event) => handleTaxInputChange(event.target.value)}
                  onBlur={handleTaxInputBlur}
                  onKeyDown={handleTaxInputKeyDown}
                  aria-invalid={taxInputError ? "true" : "false"}
                  aria-describedby={taxDescribedBy}
                  className="field bg-bg tabular-nums"
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                className="min-h-11 shrink-0"
                data-mst-lookup-button
                disabled={isLookingUp}
                onClick={() => void handleLookup()}
              >
                <SearchIcon width={20} height={20} />
                {isLookingUp ? "Đang tra cứu..." : "Tra cứu MST"}
              </Button>
            </div>
            <p id="org_tax_code_hint" className="hint">
              Không bắt buộc · 10 chữ số hoặc viết liền 13 chữ số (vd: 0101245486 hoặc 0101245486001).
            </p>
            {taxInputError && (
              <p
                id="org_tax_code_error"
                role="alert"
                data-mst-input-error
                className="flex items-start gap-1.5 text-sm text-danger"
              >
                <AlertCircleIcon width={16} height={16} className="mt-0.5 shrink-0" />
                <span>{taxInputError}</span>
              </p>
            )}
          </div>

          <div aria-live="polite" aria-atomic="false" data-mst-lookup-status>
            {lookupState.status === "found" && (
              <div data-mst-lookup-result className="mt-4 space-y-3 border-t border-border pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-muted">
                    Kết quả MST{" "}
                    <span className="font-semibold text-fg tabular-nums">{lookupState.snapshot.taxCode}</span>
                  </p>
                  {activeBadge && (
                    <Badge tone={activeBadge.tone} data-mst-match-badge={activeComparison?.matchLevel}>
                      {activeBadge.label}
                    </Badge>
                  )}
                </div>

                <dl className="space-y-2 text-sm">
                  <div>
                    <dt className="text-muted">Tên pháp lý chính thức</dt>
                    <dd className="font-semibold break-words text-fg" data-mst-official-name>
                      {lookupState.snapshot.officialName}
                    </dd>
                  </div>
                  {lookupState.snapshot.shortName && (
                    <div>
                      <dt className="text-muted">Tên viết tắt</dt>
                      <dd className="break-words text-fg" data-mst-short-name>
                        {lookupState.snapshot.shortName}
                      </dd>
                    </div>
                  )}
                  {lookupState.snapshot.internationalName && (
                    <div>
                      <dt className="text-muted">Tên quốc tế</dt>
                      <dd className="break-words text-fg" data-mst-international-name>
                        {lookupState.snapshot.internationalName}
                      </dd>
                    </div>
                  )}
                  {lookupState.snapshot.address && (
                    <div>
                      <dt className="text-muted">Địa chỉ đăng ký</dt>
                      <dd className="break-words text-fg" data-mst-address>
                        {lookupState.snapshot.address}
                      </dd>
                    </div>
                  )}
                </dl>

                {activeComparison && activeComparison.matchLevel !== "exact" && (
                  <p className="text-sm text-muted" data-mst-comparison-detail>
                    {activeComparison.detailVi}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Button
                    type="button"
                    variant="secondary"
                    className="min-h-11"
                    data-mst-apply-button
                    onClick={handleApplyOfficialName}
                  >
                    <CheckIcon width={20} height={20} className="text-primary" />
                    Dùng tên pháp lý này
                  </Button>
                  {lookupState.appliedNoticeVi && (
                    <p className="text-sm font-medium text-primary" data-mst-applied-notice>
                      {lookupState.appliedNoticeVi}
                    </p>
                  )}
                </div>
              </div>
            )}

            {lookupState.status === "notice" && (
              <div
                data-mst-lookup-notice
                className="mt-4 flex items-start gap-2 border-t border-border pt-3 text-sm text-fg"
              >
                <AlertCircleIcon
                  width={16}
                  height={16}
                  className={
                    lookupState.tone === "danger" ? "mt-0.5 shrink-0 text-danger" : "mt-0.5 shrink-0 text-warning"
                  }
                />
                <span>{lookupState.messageVi}</span>
              </div>
            )}
          </div>
        </div>
      )}

      <Field
        htmlFor="legal_name"
        label="Họ tên hoặc tên tổ chức theo giấy tờ"
        info="Không công khai. Phải khớp tên chủ tài khoản nhận tiền."
        infoId="legal_name_hint"
        infoLabel="Giải thích yêu cầu về họ tên hoặc tên tổ chức theo giấy tờ"
        infoVariant="help"
      >
        <input
          ref={legalNameInputRef}
          id="legal_name"
          name="legal_name"
          className="field"
          defaultValue={organizer?.legal_name}
          onChange={(event) => setLegalNameDraft(event.target.value)}
          required
          minLength={2}
          maxLength={LEGAL_NAME_MAX_LENGTH}
          aria-describedby={warnsReverify ? "legal_name_hint organizer_reverify_hint" : "legal_name_hint"}
        />
      </Field>
      <Field
        htmlFor="display_name"
        label="Tên hiển thị"
        info="Hiện trên trang chiến dịch."
        infoId="display_name_hint"
        infoLabel="Giải thích nơi hiển thị tên người tổ chức"
      >
        <input
          ref={displayNameInputRef}
          id="display_name"
          name="display_name"
          className="field"
          defaultValue={organizer?.display_name}
          required
          minLength={2}
          maxLength={DISPLAY_NAME_MAX_LENGTH}
          aria-describedby={warnsReverify ? "display_name_hint organizer_reverify_hint" : "display_name_hint"}
        />
      </Field>
      <Field
        htmlFor="phone"
        label="Số điện thoại (không bắt buộc)"
        info="Không công khai. Kiểm duyệt viên dùng để liên hệ khi cần."
        infoId="phone_hint"
        infoLabel="Giải thích mục đích sử dụng số điện thoại người tổ chức"
        infoVariant="help"
      >
        <input
          id="phone"
          name="phone"
          type="tel"
          className="field"
          maxLength={20}
          aria-describedby="phone_hint"
          defaultValue={organizer?.phone ?? ""}
        />
      </Field>
      {warnsReverify && (
        <p id="organizer_reverify_hint" className="text-sm text-warning">
          Đổi tên hoặc loại hồ sơ sẽ cần xác minh lại.
        </p>
      )}
      <SubmitButton>{organizer ? "Lưu hồ sơ" : "Tạo hồ sơ"}</SubmitButton>
    </ActionForm>
  )
}
