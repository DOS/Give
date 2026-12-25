"use client"

import { useActionState, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react"

import { mergeAriaDescribedBy } from "@/components/PublicPiiGuardedTextarea"
import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card"
import { Field } from "@/components/ui/Field"
import { FIELD_CONTROL_CLASS, Input } from "@/components/ui/Input"
import { Textarea } from "@/components/ui/Textarea"
import { toast } from "@/components/ui/Toast"
import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"
import {
  buildSponsorPilotNotes,
  CSR_FUNNEL_PREFILL_EVENT,
  type CsrFunnelScenario,
  hasCsrFunnelScenario,
  mapCapVndToSponsorScale,
  normalizeCsrFunnelScenario,
  parseCsrFunnelSearchParams,
} from "@/lib/csr-funnel"
import {
  extractPartnerFieldErrors,
  getPartnerScaleOptions,
  partnerInquirySchema,
  type PartnerInquiryField,
  type PartnerInquiryResult,
  type PartnerTrack,
} from "@/lib/partner-inquiry"
import { detectTextPiiKinds, formatPiiKindLabels } from "@/lib/pii-guard"
import { cn } from "@/lib/utils"

export type PartnerInquiryAction = (
  prevState: PartnerInquiryResult | null,
  formData: FormData
) => Promise<PartnerInquiryResult>

export interface PilotInquiryFormClientProps {
  track: PartnerTrack
  id?: string
  action: PartnerInquiryAction
  initialSearch?: string
}

type EditableField = Exclude<PartnerInquiryField, "track">

interface FormValues {
  contactName: string
  organization: string
  email: string
  phone: string
  scale: string
  notes: string
}

const EMPTY_VALUES: FormValues = {
  contactName: "",
  organization: "",
  email: "",
  phone: "",
  scale: "",
  notes: "",
}

const FIELD_ORDER: readonly EditableField[] = ["contactName", "organization", "email", "phone", "scale", "notes"]

const noSubscribe = () => () => {}
const getBrowserSearch = () => window.location.search
const getServerSearch = () => ""

interface ControlledFormState {
  values: FormValues
  autoNotes: string
  clientErrors: Partial<Record<EditableField, string>>
}

const EMPTY_FORM_STATE: ControlledFormState = {
  values: EMPTY_VALUES,
  autoNotes: "",
  clientErrors: {},
}

interface TrackCopy {
  heading: string
  description: string
  organizationLabel: string
  organizationPlaceholder: string
  scaleLabel: string
  scalePlaceholder: string
  notesLabel: string
  notesHint: string
  notesPlaceholder: string
  submitLabel: string
}

const TRACK_COPY: Record<PartnerTrack, TrackCopy> = {
  sponsor: {
    heading: "Đăng ký thí điểm Tài trợ đối ứng CSR",
    description:
      "Để lại thông tin để đội ngũ Give trao đổi kịch bản đối ứng minh bạch 100% sao kê công khai cùng doanh nghiệp của bạn.",
    organizationLabel: "Tên doanh nghiệp / Quỹ CSR",
    organizationPlaceholder: "Ví dụ: Công ty Cổ phần ABC",
    scaleLabel: "Ngân sách đối ứng dự kiến",
    scalePlaceholder: "Chọn mức ngân sách dự kiến",
    notesLabel: "Mục tiêu CSR & chiến dịch dự kiến",
    notesHint: "Tối thiểu 10 ký tự. Chia sẻ lĩnh vực quan tâm, thời điểm triển khai hoặc yêu cầu báo cáo.",
    notesPlaceholder: "Ví dụ: Chúng tôi dự kiến đối ứng 1:1 cho chiến dịch học bổng học kỳ tới...",
    submitLabel: "Gửi đăng ký thí điểm CSR",
  },
  organizer: {
    heading: "Đăng ký thí điểm cho Nhà tổ chức",
    description:
      "Kết nối cùng đội ngũ Give để mở chiến dịch miễn phí nền tảng 0% với tiền ủng hộ đi thẳng về tài khoản của bạn.",
    organizationLabel: "Tên tổ chức / Nhóm thiện nguyện / Kênh",
    organizationPlaceholder: "Ví dụ: Quỹ Nhịp Cầu Yêu Thương",
    scaleLabel: "Quy mô gây quỹ dự kiến",
    scalePlaceholder: "Chọn quy mô chiến dịch dự kiến",
    notesLabel: "Giới thiệu chiến dịch dự kiến",
    notesHint: "Tối thiểu 10 ký tự. Nêu ngắn gọn mục đích gây quỹ, đối tượng thụ hưởng và thời gian dự kiến.",
    notesPlaceholder: "Ví dụ: Nhóm dự kiến gây quỹ xây điểm trường vùng cao trong quý tới...",
    submitLabel: "Gửi đăng ký thí điểm",
  },
}

function validateSingleField(track: PartnerTrack, values: FormValues, field: EditableField): string | undefined {
  const result = partnerInquirySchema.safeParse({
    track,
    ...values,
    website: "",
  })
  if (result.success) return undefined
  return extractPartnerFieldErrors(result.error)[field]
}

export function PilotInquiryFormClient({ track, id, action, initialSearch }: PilotInquiryFormClientProps) {
  const instanceId = useId()
  const prefix = id ?? `pilot-inquiry-${track}-${instanceId}`
  const headingId = `${prefix}-heading`
  const contactNameId = `${prefix}-contact-name`
  const organizationId = `${prefix}-organization`
  const emailId = `${prefix}-email`
  const phoneId = `${prefix}-phone`
  const phoneHintId = `${prefix}-phone-hint`
  const scaleId = `${prefix}-scale`
  const notesId = `${prefix}-notes`
  const notesHintId = `${prefix}-notes-hint`
  const notesPiiWarningId = `${prefix}-notes-pii-warning`
  const websiteId = `${prefix}-website`

  const copy = TRACK_COPY[track]
  const scaleOptions = getPartnerScaleOptions(track)

  const [state, formAction, pending] = useActionState<PartnerInquiryResult | null, FormData>(action, null)
  const [formState, setFormState] = useState<ControlledFormState>(EMPTY_FORM_STATE)
  const { values, autoNotes, clientErrors } = formState
  const [dirtyFields, setDirtyFields] = useState<Partial<Record<EditableField, boolean>>>({})
  const [dismissedServerErrors, setDismissedServerErrors] = useState<Partial<Record<EditableField, boolean>>>({})
  const [syncedSubmittedAt, setSyncedSubmittedAt] = useState<number | undefined>(undefined)
  const [syncedSearch, setSyncedSearch] = useState<string>("")

  const browserSearch = useSyncExternalStore(noSubscribe, getBrowserSearch, getServerSearch)
  const effectiveSearch = track === "sponsor" ? (initialSearch ?? browserSearch) : ""

  const formRef = useRef<HTMLFormElement | null>(null)
  const lastToastAtRef = useRef<number | undefined>(undefined)

  // Sync local form state when a new server action result arrives without calling
  // setState inside useEffect.
  if (state?.submittedAt !== undefined && state.submittedAt !== syncedSubmittedAt) {
    setSyncedSubmittedAt(state.submittedAt)
    setDismissedServerErrors({})
    if (state.ok) {
      setFormState(EMPTY_FORM_STATE)
      setDirtyFields({})
    }
  }

  // Apply non-PII URL scenario prefill (?cap=&sector=&goal=&ratio=&title=&days=) for sponsor track
  // without touching PII fields or calling setState synchronously inside useEffect.
  if (effectiveSearch !== syncedSearch) {
    setSyncedSearch(effectiveSearch)
    const scenario = parseCsrFunnelSearchParams(effectiveSearch)
    if (hasCsrFunnelScenario(scenario)) {
      const nextScale = scenario.cap !== undefined ? mapCapVndToSponsorScale(scenario.cap) : undefined
      const nextNotes = buildSponsorPilotNotes(scenario)
      const shouldApplyScale = nextScale !== undefined && !dirtyFields.scale
      const shouldApplyNotes = nextNotes.length > 0 && (values.notes === "" || values.notes === autoNotes)

      if (shouldApplyScale || shouldApplyNotes) {
        const shouldClearScaleError = Boolean(shouldApplyScale && clientErrors.scale)
        const shouldClearNotesError = Boolean(shouldApplyNotes && nextNotes.length >= 10 && clientErrors.notes)
        let nextClientErrors = clientErrors
        if (shouldClearScaleError || shouldClearNotesError) {
          nextClientErrors = { ...clientErrors }
          if (shouldClearScaleError) delete nextClientErrors.scale
          if (shouldClearNotesError) delete nextClientErrors.notes
        }
        setFormState({
          values: {
            ...values,
            ...(shouldApplyScale ? { scale: nextScale } : {}),
            ...(shouldApplyNotes ? { notes: nextNotes } : {}),
          },
          autoNotes: shouldApplyNotes ? nextNotes : autoNotes,
          clientErrors: nextClientErrors,
        })
      }
    }
  }

  useEffect(() => {
    if (track !== "sponsor") return

    function handlePrefillEvent(event: Event) {
      const customEvent = event as CustomEvent<CsrFunnelScenario>
      if (!customEvent.detail) return

      const scenario = normalizeCsrFunnelScenario(customEvent.detail)
      if (!hasCsrFunnelScenario(scenario)) return

      const nextScale = scenario.cap !== undefined ? mapCapVndToSponsorScale(scenario.cap) : undefined
      const nextNotes = buildSponsorPilotNotes(scenario)

      setFormState((prev) => {
        const shouldApplyScale = nextScale !== undefined
        const shouldApplyNotes =
          nextNotes.length > 0 && (prev.values.notes === "" || prev.values.notes === prev.autoNotes)
        const shouldClearScaleError = Boolean(shouldApplyScale && prev.clientErrors.scale)
        const shouldClearNotesError = Boolean(shouldApplyNotes && nextNotes.length >= 10 && prev.clientErrors.notes)

        if (!shouldApplyScale && !shouldApplyNotes && !shouldClearScaleError && !shouldClearNotesError) {
          return prev
        }

        let nextClientErrors = prev.clientErrors
        if (shouldClearScaleError || shouldClearNotesError) {
          nextClientErrors = { ...prev.clientErrors }
          if (shouldClearScaleError) delete nextClientErrors.scale
          if (shouldClearNotesError) delete nextClientErrors.notes
        }

        return {
          values: {
            ...prev.values,
            ...(shouldApplyScale ? { scale: nextScale } : {}),
            ...(shouldApplyNotes ? { notes: nextNotes } : {}),
          },
          autoNotes: shouldApplyNotes ? nextNotes : prev.autoNotes,
          clientErrors: nextClientErrors,
        }
      })
    }

    window.addEventListener(CSR_FUNNEL_PREFILL_EVENT, handlePrefillEvent)
    return () => {
      window.removeEventListener(CSR_FUNNEL_PREFILL_EVENT, handlePrefillEvent)
    }
  }, [track])

  useEffect(() => {
    if (!state || state.submittedAt === undefined) return
    if (lastToastAtRef.current === state.submittedAt) return
    lastToastAtRef.current = state.submittedAt

    if (state.ok) {
      toast({
        title: "Đã gửi đăng ký thí điểm",
        description: state.message,
        tone: "success",
      })
      return
    }

    toast({
      title: "Chưa thể gửi đăng ký",
      description: state.message,
      tone: "danger",
    })

    if (state.fieldErrors && formRef.current) {
      for (const field of FIELD_ORDER) {
        if (state.fieldErrors[field]) {
          const target = formRef.current.querySelector<HTMLElement>(`[name="${field}"]`)
          target?.focus()
          break
        }
      }
    }
  }, [state])

  function getFieldError(field: EditableField): string | undefined {
    if (clientErrors[field]) return clientErrors[field]
    if (!dismissedServerErrors[field] && state && !state.ok && state.fieldErrors?.[field]) {
      return state.fieldErrors[field]
    }
    return undefined
  }

  function handleChange(field: EditableField, nextValue: string) {
    const nextValues: FormValues = { ...values, [field]: nextValue }
    // Per modern-web-guidance `forms`: on `input`/`change`, only clear an
    // existing error once resolved — never interrupt active typing with new errors.
    const shouldClearError = Boolean(clientErrors[field] && !validateSingleField(track, nextValues, field))
    setFormState((prev) => {
      let nextClientErrors = prev.clientErrors
      if (shouldClearError && prev.clientErrors[field]) {
        nextClientErrors = { ...prev.clientErrors }
        delete nextClientErrors[field]
      }
      return {
        ...prev,
        values: { ...prev.values, [field]: nextValue },
        clientErrors: nextClientErrors,
      }
    })
    if (!dirtyFields[field]) {
      setDirtyFields((prev) => ({ ...prev, [field]: true }))
    }

    if (!dismissedServerErrors[field] && state?.fieldErrors?.[field]) {
      setDismissedServerErrors((prev) => ({ ...prev, [field]: true }))
    }
  }

  function handleBlur(field: EditableField) {
    // Only show blur validation after the visitor has edited the field.
    if (!dirtyFields[field]) return
    const error = validateSingleField(track, values, field)
    setFormState((prev) => {
      if (!error) {
        if (!prev.clientErrors[field]) return prev
        const updated = { ...prev.clientErrors }
        delete updated[field]
        return { ...prev, clientErrors: updated }
      }
      if (prev.clientErrors[field] === error) return prev
      return { ...prev, clientErrors: { ...prev.clientErrors, [field]: error } }
    })
  }

  const contactNameError = getFieldError("contactName")
  const organizationError = getFieldError("organization")
  const emailError = getFieldError("email")
  const phoneError = getFieldError("phone")
  const scaleError = getFieldError("scale")
  const notesError = getFieldError("notes")

  // Browser-local Decree 13 PII advisory on the free-text `notes` field only.
  // Explicitly excludes structured corporate contact inputs (`contactName`,
  // `organization`, `email`, `phone`) so there are zero false warnings.
  const notesPiiKinds = useMemo(() => detectTextPiiKinds(values.notes), [values.notes])
  const hasNotesPii = notesPiiKinds.length > 0
  const notesDescribedBy = mergeAriaDescribedBy(notesHintId, hasNotesPii ? notesPiiWarningId : undefined)

  return (
    <Card id={id} className="w-full max-w-[640px] min-w-0">
      <CardHeader>
        <CardTitle id={headingId} as="h3">
          {copy.heading}
        </CardTitle>
        <CardDescription>{copy.description}</CardDescription>
      </CardHeader>

      <CardContent>
        <form ref={formRef} action={formAction} aria-labelledby={headingId} className="space-y-6">
          <input type="hidden" name="track" value={track} />

          {/* Accessible honeypot: visually hidden and excluded from keyboard & AT */}
          <div className="sr-only" aria-hidden="true">
            <label htmlFor={websiteId}>Trang web</label>
            <input id={websiteId} name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
          </div>

          {state?.message &&
            (state.ok ? (
              <Callout tone="success" role="status" title="Đã tiếp nhận đăng ký">
                <p className="text-sm">{state.message}</p>
              </Callout>
            ) : (
              <Callout tone="danger" role="alert" title="Chưa thể gửi đăng ký">
                <p className="text-sm">{state.message}</p>
              </Callout>
            ))}

          <Field
            htmlFor={contactNameId}
            label={
              <>
                Họ và tên người liên hệ{" "}
                <span aria-hidden="true" className="text-danger">
                  *
                </span>
              </>
            }
            error={contactNameError}
          >
            <Input
              id={contactNameId}
              name="contactName"
              type="text"
              autoComplete="name"
              enterKeyHint="next"
              required
              minLength={2}
              maxLength={100}
              placeholder="Ví dụ: Nguyễn Minh Anh"
              value={values.contactName}
              onChange={(event) => handleChange("contactName", event.target.value)}
              onBlur={() => handleBlur("contactName")}
              aria-invalid={Boolean(contactNameError)}
            />
          </Field>

          <Field
            htmlFor={organizationId}
            label={
              <>
                {copy.organizationLabel}{" "}
                <span aria-hidden="true" className="text-danger">
                  *
                </span>
              </>
            }
            error={organizationError}
          >
            <Input
              id={organizationId}
              name="organization"
              type="text"
              autoComplete="organization"
              enterKeyHint="next"
              required
              minLength={2}
              maxLength={120}
              placeholder={copy.organizationPlaceholder}
              value={values.organization}
              onChange={(event) => handleChange("organization", event.target.value)}
              onBlur={() => handleBlur("organization")}
              aria-invalid={Boolean(organizationError)}
            />
          </Field>

          <Field
            htmlFor={emailId}
            label={
              <>
                Email công việc{" "}
                <span aria-hidden="true" className="text-danger">
                  *
                </span>
              </>
            }
            error={emailError}
          >
            <Input
              id={emailId}
              name="email"
              type="email"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              required
              maxLength={254}
              placeholder="ten@congty.vn"
              value={values.email}
              onChange={(event) => handleChange("email", event.target.value)}
              onBlur={() => handleBlur("email")}
              aria-invalid={Boolean(emailError)}
            />
          </Field>

          <Field
            htmlFor={phoneId}
            label="Số điện thoại (không bắt buộc)"
            hint="Giúp đội ngũ Give liên hệ nhanh khi cần trao đổi trực tiếp."
            hintId={phoneHintId}
            error={phoneError}
          >
            <Input
              id={phoneId}
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              enterKeyHint="next"
              maxLength={20}
              placeholder="0912 345 678 hoặc +84 912 345 678"
              value={values.phone}
              onChange={(event) => handleChange("phone", event.target.value)}
              onBlur={() => handleBlur("phone")}
              aria-describedby={phoneHintId}
              aria-invalid={Boolean(phoneError)}
            />
          </Field>

          <Field
            htmlFor={scaleId}
            label={
              <>
                {copy.scaleLabel}{" "}
                <span aria-hidden="true" className="text-danger">
                  *
                </span>
              </>
            }
            error={scaleError}
          >
            <select
              id={scaleId}
              name="scale"
              required
              value={values.scale}
              onChange={(event) => handleChange("scale", event.target.value)}
              onBlur={() => handleBlur("scale")}
              aria-invalid={Boolean(scaleError)}
              className={cn("field", FIELD_CONTROL_CLASS)}
            >
              <option value="" disabled>
                {copy.scalePlaceholder}
              </option>
              {scaleOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>

          <div>
            <Field
              htmlFor={notesId}
              label={
                <>
                  {copy.notesLabel}{" "}
                  <span aria-hidden="true" className="text-danger">
                    *
                  </span>
                </>
              }
              hint={copy.notesHint}
              hintId={notesHintId}
              error={notesError}
            >
              <Textarea
                id={notesId}
                name="notes"
                required
                minLength={10}
                maxLength={1500}
                rows={4}
                placeholder={copy.notesPlaceholder}
                value={values.notes}
                onChange={(event) => handleChange("notes", event.target.value)}
                onBlur={() => handleBlur("notes")}
                aria-describedby={notesDescribedBy}
                aria-invalid={Boolean(notesError)}
              />
            </Field>
            <div role="status" aria-live="polite" data-pilot-notes-pii-status className="print:hidden">
              {hasNotesPii && (
                <Callout
                  id={notesPiiWarningId}
                  tone="warning"
                  title={`Lưu ý bảo vệ dữ liệu cá nhân: ${formatPiiKindLabels(notesPiiKinds)}`}
                  data-public-pii-warning="true"
                  className="mt-2 text-sm"
                >
                  <p className="max-w-[68ch]">
                    Ô ghi chú dùng để mô tả chiến dịch hoặc mục tiêu hợp tác; hãy dùng riêng các ô thông tin liên hệ
                    phía trên khi cần. Để bảo vệ dữ liệu cá nhân theo Nghị định 13/2023/NĐ-CP, vui lòng hạn chế dán SĐT,
                    số tài khoản, CCCD/CMND hoặc email cá nhân của bên thứ ba vào ô này. Bạn vẫn có thể gửi đăng ký nếu
                    thông tin đó thật sự cần thiết.
                  </p>
                </Callout>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Button type="submit" variant="primary" disabled={pending} aria-busy={pending}>
              {pending ? "Đang gửi đăng ký..." : copy.submitLabel}
            </Button>
            <p className="text-sm text-muted">
              Hoặc gửi trực tiếp tới{" "}
              <a href={GIVE_CONTACT_HREF} className="link">
                {GIVE_CONTACT_EMAIL}
              </a>
            </p>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
