"use client"

import { useMemo, useRef, useState } from "react"

import { ActionForm, SubmitButton } from "@/components/forms"
import { PublicPiiGuardedTextarea } from "@/components/PublicPiiGuardedTextarea"
import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { InfoTip } from "@/components/ui/InfoTip"
import type { ActionResult } from "@/lib/errors"
import { detectTextPiiKinds, formatPiiKindLabels, type PiiKind } from "@/lib/pii-guard"
import {
  generateQuestionId,
  SURVEY_HELP_TEXT_MAX,
  SURVEY_INTRO_MAX,
  SURVEY_LABEL_MAX,
  SURVEY_MAX_QUESTIONS,
  SURVEY_OPTION_LEN_MAX,
  SURVEY_OPTION_MAX,
  SURVEY_OPTION_MIN,
  SURVEY_PLACEHOLDER_MAX,
  SURVEY_QUESTION_TYPE_LABELS,
  SURVEY_QUESTION_TYPES,
  SURVEY_TITLE_MAX,
  type SurveyQuestion,
  type SurveyQuestionType,
} from "@/lib/surveys"

import { checkInputClass } from "../../../../_components/Panel"

type FormAction = (state: ActionResult, formData: FormData) => Promise<ActionResult>

const SURVEY_TITLE_PII_WARNING_ID = "survey_title_pii_warning"
const SURVEY_INTRO_PII_WARNING_ID = "survey_intro_pii_warning"

interface EditableOption {
  key: string
  value: string
  /** True only for options that already have recorded backer responses at load time. */
  locked: boolean
}

interface EditableQuestion {
  key: string
  id: string
  label: string
  type: SurveyQuestionType
  required: boolean
  options: EditableOption[]
  help_text: string
  placeholder: string
}

export interface SurveyQuestionTemplate {
  key: string
  chipLabel: string
  seedId: string
  label: string
  type: SurveyQuestionType
  required: boolean
  options?: readonly string[]
  help_text?: string
  placeholder?: string
}

export const SURVEY_QUESTION_TEMPLATES: readonly SurveyQuestionTemplate[] = [
  {
    key: "shirt-size",
    chipLabel: "+ Cỡ áo (S/M/L/XL)",
    seedId: "co_ao",
    label: "Kích cỡ áo bạn chọn",
    type: "choice",
    required: true,
    options: ["S", "M", "L", "XL"],
    help_text: "Chọn cỡ phù hợp; nếu thích mặc rộng có thể chọn lớn hơn 1 cỡ.",
  },
  {
    key: "color-edition",
    chipLabel: "+ Màu sắc / phiên bản",
    seedId: "mau_sac_phien_ban",
    label: "Màu sắc hoặc phiên bản bạn chọn",
    type: "choice",
    required: true,
    options: ["Màu cơ bản", "Phiên bản đặc biệt"],
  },
  {
    key: "thank-you-name",
    chipLabel: "+ Tên in lời cảm ơn",
    seedId: "ten_in_loi_cam_on",
    label: "Tên muốn hiển thị trong lời cảm ơn",
    type: "text",
    required: false,
    help_text: "Để trống nếu bạn muốn giữ ẩn danh.",
    placeholder: "Ví dụ: Nguyễn Minh",
  },
  {
    key: "shipping-note",
    chipLabel: "+ Ghi chú giao hàng",
    seedId: "ghi_chu_giao_hang",
    label: "Ghi chú thêm khi giao quà",
    type: "textarea",
    required: false,
    help_text: "Khung giờ nhận hàng thuận tiện hoặc lưu ý cho đơn vị vận chuyển.",
    placeholder: "Ví dụ: Giao giờ hành chính từ thứ 2 đến thứ 6",
  },
]

function isUntouchedBlankQuestion(q: EditableQuestion): boolean {
  if (q.label.trim() !== "" || q.help_text.trim() !== "" || q.placeholder.trim() !== "") return false
  if (q.type === "choice") {
    return q.options.every((opt) => !opt.locked && opt.value.trim() === "")
  }
  return true
}

function buildQuestionFromTemplate(template: SurveyQuestionTemplate, qKey: string, id: string): EditableQuestion {
  const options: EditableOption[] =
    template.type === "choice" && template.options && template.options.length >= SURVEY_OPTION_MIN
      ? template.options.map((value, idx) => ({
          key: `${qKey}-opt-${idx}`,
          value,
          locked: false,
        }))
      : emptyOptions(qKey)

  return {
    key: qKey,
    id,
    label: template.label,
    type: template.type,
    required: template.required,
    options,
    help_text: template.help_text ?? "",
    placeholder: template.placeholder ?? "",
  }
}

function emptyOptions(prefix: string): EditableOption[] {
  return [
    { key: `${prefix}-opt-0`, value: "", locked: false },
    { key: `${prefix}-opt-1`, value: "", locked: false },
  ]
}

function toEditable(questions: readonly SurveyQuestion[], chosenOptions: Record<string, string[]>): EditableQuestion[] {
  if (questions.length === 0) {
    return [
      {
        key: "initial-1",
        id: "cau_1",
        label: "",
        type: "text",
        required: true,
        options: emptyOptions("initial-1"),
        help_text: "",
        placeholder: "",
      },
    ]
  }
  return questions.map((q, index) => {
    const chosenSet = new Set(chosenOptions[q.id] ?? [])
    const qKey = `${q.id}-${index}`
    const rawOptions = q.type === "choice" && q.options && q.options.length > 0 ? q.options : ["", ""]
    return {
      key: qKey,
      id: q.id,
      label: q.label,
      type: q.type,
      required: q.required,
      options: rawOptions.map((opt, optIdx) => ({
        key: `${qKey}-opt-${optIdx}`,
        value: opt,
        locked: q.type === "choice" && chosenSet.has(opt),
      })),
      help_text: q.help_text ?? "",
      placeholder: q.placeholder ?? "",
    }
  })
}

function serializeQuestions(items: readonly EditableQuestion[]): SurveyQuestion[] {
  return items.map((q) => {
    const base: SurveyQuestion = {
      id: q.id,
      label: q.label.trim(),
      type: q.type,
      required: q.required,
    }
    const help = q.help_text.trim()
    if (help) base.help_text = help
    const placeholder = q.placeholder.trim()
    if (placeholder && q.type !== "choice") base.placeholder = placeholder
    if (q.type === "choice") {
      base.options = q.options.map((opt) => opt.value.trim())
    }
    return base
  })
}

function SurveyPiiWarning({
  id,
  kinds,
  subjectLabel,
}: {
  id: string
  kinds: readonly PiiKind[]
  subjectLabel: string
}) {
  return (
    <div role="status" aria-live="polite" className="empty:mt-0">
      {kinds.length > 0 && (
        <Callout
          id={id}
          tone="warning"
          title={`Lưu ý bảo vệ dữ liệu cá nhân: ${formatPiiKindLabels(kinds)}`}
          data-public-pii-warning="true"
          className="mt-2 text-sm"
        >
          <p className="max-w-[68ch]">
            {subjectLabel} sẽ hiển thị tới toàn bộ người ủng hộ. Để bảo vệ quyền riêng tư theo Nghị định 13/2023/NĐ-CP,
            hãy xóa SĐT, số tài khoản, CCCD/CMND hoặc email cá nhân trước khi gửi. Bạn vẫn có thể lưu hoặc phát hành nếu
            chắc chắn muốn hiển thị.
          </p>
        </Callout>
      )}
    </div>
  )
}

interface QuestionPiiState {
  label: PiiKind[]
  helpText: PiiKind[]
  placeholder: PiiKind[]
  options: PiiKind[]
  flaggedOptionKeys: Set<string>
}

export function SurveyBuilderForm({
  formKey,
  action,
  initialTitle,
  initialIntro,
  initialQuestions,
  isPublished,
  canPublish,
  answeredIds,
  chosenOptions,
}: {
  /** Keyed on the inner fields only so `<ActionForm>` stays mounted and preserves status banners. */
  formKey: string
  action: FormAction
  initialTitle: string
  initialIntro: string
  initialQuestions: SurveyQuestion[]
  isPublished: boolean
  canPublish: boolean
  /** Question IDs with at least one recorded backer response (cannot be deleted or change type). */
  answeredIds: string[]
  /** Choice options already picked by backers per question ID (cannot be removed or renamed). */
  chosenOptions: Record<string, string[]>
}) {
  return (
    <ActionForm action={action} className="space-y-6">
      <SurveyBuilderFields
        key={formKey}
        initialTitle={initialTitle}
        initialIntro={initialIntro}
        initialQuestions={initialQuestions}
        isPublished={isPublished}
        canPublish={canPublish}
        answeredIds={answeredIds}
        chosenOptions={chosenOptions}
      />
    </ActionForm>
  )
}

function SurveyBuilderFields({
  initialTitle,
  initialIntro,
  initialQuestions,
  isPublished,
  canPublish,
  answeredIds,
  chosenOptions,
}: {
  initialTitle: string
  initialIntro: string
  initialQuestions: SurveyQuestion[]
  isPublished: boolean
  canPublish: boolean
  answeredIds: string[]
  chosenOptions: Record<string, string[]>
}) {
  const [title, setTitle] = useState(initialTitle)
  const [intro, setIntro] = useState(initialIntro)
  const [questions, setQuestions] = useState<EditableQuestion[]>(() => toEditable(initialQuestions, chosenOptions))
  const nextKeyRef = useRef(initialQuestions.length + 2)
  const nextOptKeyRef = useRef(1)
  const [announcement, setAnnouncement] = useState("")

  const answeredSet = useMemo(() => new Set(answeredIds), [answeredIds])
  const serializedJson = useMemo(() => JSON.stringify(serializeQuestions(questions)), [questions])
  const titlePiiKinds = useMemo(() => detectTextPiiKinds(title), [title])
  const hasTitlePii = titlePiiKinds.length > 0
  const questionPiiByKey = useMemo(() => {
    const map = new Map<string, QuestionPiiState>()
    for (const q of questions) {
      const optionKindsSet = new Set<PiiKind>()
      const flaggedOptionKeys = new Set<string>()
      if (q.type === "choice") {
        for (const opt of q.options) {
          const detected = detectTextPiiKinds(opt.value)
          if (detected.length > 0) {
            flaggedOptionKeys.add(opt.key)
            for (const kind of detected) {
              optionKindsSet.add(kind)
            }
          }
        }
      }
      map.set(q.key, {
        label: detectTextPiiKinds(q.label),
        helpText: detectTextPiiKinds(q.help_text),
        placeholder: q.type !== "choice" ? detectTextPiiKinds(q.placeholder) : [],
        options: Array.from(optionKindsSet),
        flaggedOptionKeys,
      })
    }
    return map
  }, [questions])
  const canReplaceSingleBlank =
    questions.length === 1 && !answeredSet.has(questions[0].id) && isUntouchedBlankQuestion(questions[0])
  const atMaxQuestions = questions.length >= SURVEY_MAX_QUESTIONS

  const updateQuestion = (index: number, patch: Partial<EditableQuestion>) => {
    setQuestions((prev) => prev.map((q, i) => (i === index ? { ...q, ...patch } : q)))
  }

  const addQuestion = () => {
    if (questions.length >= SURVEY_MAX_QUESTIONS) return
    const nextNumber = questions.length + 1
    setQuestions((prev) => {
      if (prev.length >= SURVEY_MAX_QUESTIONS) return prev
      const seq = nextKeyRef.current
      nextKeyRef.current += 1
      const existingIds = new Set(prev.map((q) => q.id))
      const newId = generateQuestionId(`cau_${seq}`, existingIds, seq)
      const qKey = `q-${seq}`
      return [
        ...prev,
        {
          key: qKey,
          id: newId,
          label: "",
          type: "text",
          required: true,
          options: emptyOptions(qKey),
          help_text: "",
          placeholder: "",
        },
      ]
    })
    setAnnouncement(`Đã thêm câu hỏi ${nextNumber}.`)
  }

  const applyTemplate = (template: SurveyQuestionTemplate) => {
    if (!canReplaceSingleBlank && questions.length >= SURVEY_MAX_QUESTIONS) return
    const announcementText = canReplaceSingleBlank
      ? `Đã áp dụng mẫu: ${template.label}.`
      : `Đã thêm câu hỏi mẫu: ${template.label}.`
    setQuestions((prev) => {
      const replaceBlank = prev.length === 1 && !answeredSet.has(prev[0].id) && isUntouchedBlankQuestion(prev[0])
      if (!replaceBlank && prev.length >= SURVEY_MAX_QUESTIONS) return prev
      const seq = nextKeyRef.current
      nextKeyRef.current += 1
      const qKey = `q-${seq}`
      if (replaceBlank) {
        const newId = generateQuestionId(template.seedId, new Set(), seq)
        return [buildQuestionFromTemplate(template, qKey, newId)]
      }
      const existingIds = new Set(prev.map((q) => q.id))
      const newId = generateQuestionId(template.seedId, existingIds, seq)
      return [...prev, buildQuestionFromTemplate(template, qKey, newId)]
    })
    setAnnouncement(announcementText)
  }

  const removeQuestion = (index: number) => {
    const target = questions[index]
    if (!target || questions.length <= 1 || answeredSet.has(target.id)) return
    setQuestions((prev) => prev.filter((_, i) => i !== index))
  }

  const moveQuestion = (index: number, delta: -1 | 1) => {
    const next = index + delta
    if (next < 0 || next >= questions.length) return
    setQuestions((prev) => {
      const copy = [...prev]
      const [item] = copy.splice(index, 1)
      copy.splice(next, 0, item)
      return copy
    })
  }

  const updateOption = (qIndex: number, optIndex: number, value: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex) return q
        const current = q.options[optIndex]
        if (!current || current.locked) return q
        const nextOpts = q.options.map((o, j) => (j === optIndex ? { ...o, value } : o))
        return { ...q, options: nextOpts }
      })
    )
  }

  const addOption = (qIndex: number) => {
    const optKey = `opt-new-${nextOptKeyRef.current}`
    nextOptKeyRef.current += 1
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex || q.options.length >= SURVEY_OPTION_MAX) return q
        return { ...q, options: [...q.options, { key: optKey, value: "", locked: false }] }
      })
    )
  }

  const removeOption = (qIndex: number, optIndex: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex || q.options.length <= SURVEY_OPTION_MIN) return q
        const current = q.options[optIndex]
        if (!current || current.locked) return q
        return { ...q, options: q.options.filter((_, j) => j !== optIndex) }
      })
    )
  }

  return (
    <>
      <input type="hidden" name="questions" value={serializedJson} />

      <section aria-labelledby="survey-meta-heading" className="space-y-4 card p-4 sm:p-6">
        <h2 id="survey-meta-heading" className="text-h3 text-fg">
          Thông tin khảo sát
        </h2>
        <div>
          <label htmlFor="survey_title" className="label">
            Tiêu đề khảo sát
          </label>
          <input
            id="survey_title"
            name="title"
            type="text"
            required
            maxLength={SURVEY_TITLE_MAX}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-describedby={hasTitlePii ? SURVEY_TITLE_PII_WARNING_ID : undefined}
            placeholder="Ví dụ: Khảo sát kích cỡ áo và thông tin khắc tên"
            className="field"
          />
          <SurveyPiiWarning id={SURVEY_TITLE_PII_WARNING_ID} kinds={titlePiiKinds} subjectLabel="Tiêu đề khảo sát" />
        </div>
        <div>
          <label htmlFor="survey_intro" className="label">
            Lời giới thiệu (không bắt buộc)
          </label>
          <PublicPiiGuardedTextarea
            id="survey_intro"
            name="intro"
            warningId={SURVEY_INTRO_PII_WARNING_ID}
            surfaceLabel="lời giới thiệu khảo sát gửi người ủng hộ"
            rows={3}
            maxLength={SURVEY_INTRO_MAX}
            value={intro}
            onChange={(e) => setIntro(e.target.value)}
            placeholder="Hướng dẫn ngắn giúp người ủng hộ điền đúng thông tin nhận quà (tối đa 2.000 ký tự)."
            className="field"
          />
        </div>
      </section>

      <section aria-labelledby="survey-questions-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="survey-questions-heading" className="text-h2 text-fg tabular-nums">
              Câu hỏi khảo sát ({questions.length}/{SURVEY_MAX_QUESTIONS})
            </h2>
            {answeredIds.length > 0 && (
              <InfoTip variant="help" label="Vì sao một số câu hỏi bị khóa chỉnh sửa">
                Câu hỏi đã có người trả lời không thể xóa hoặc đổi loại để tránh mất dữ liệu phản hồi. Bạn vẫn có thể
                sửa nhãn câu hỏi, thêm phương án mới hoặc thêm câu hỏi mới.
              </InfoTip>
            )}
          </div>
          <button
            type="button"
            onClick={addQuestion}
            disabled={atMaxQuestions}
            className={buttonClass({ variant: "secondary" })}
          >
            Thêm câu hỏi
          </button>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-muted">Thêm nhanh từ mẫu phổ biến:</span>
            <InfoTip variant="info" label="Cách dùng mẫu câu hỏi nhanh">
              Chọn 1 mẫu để chèn sẵn câu hỏi và phương án gợi ý. Sau khi thêm, bạn có thể sửa tự do nội dung hoặc phương
              án trước khi gửi khảo sát.
            </InfoTip>
          </div>
          <div
            role="group"
            aria-label="Mẫu câu hỏi khảo sát nhanh"
            data-survey-templates=""
            className="flex flex-wrap items-center gap-x-2 gap-y-3"
          >
            {SURVEY_QUESTION_TEMPLATES.map((template) => (
              <button
                key={template.key}
                type="button"
                data-survey-template={template.key}
                disabled={atMaxQuestions && !canReplaceSingleBlank}
                onClick={() => applyTemplate(template)}
                className="hit-area relative inline-flex h-7 shrink-0 cursor-pointer items-center rounded bg-surface px-2.5 text-sm font-medium whitespace-nowrap text-fg transition-colors duration-150 hover:bg-border disabled:cursor-not-allowed disabled:opacity-50"
              >
                {template.chipLabel}
              </button>
            ))}
          </div>
          {atMaxQuestions && (
            <p className="text-sm text-muted">
              Đã đạt giới hạn tối đa {SURVEY_MAX_QUESTIONS} câu hỏi cho mỗi khảo sát.
            </p>
          )}
          <span role="status" aria-live="polite" data-survey-template-status="true" className="sr-only">
            {announcement}
          </span>
        </div>

        <ol className="space-y-4">
          {questions.map((q, index) => {
            const isLocked = answeredSet.has(q.id)
            const qPii = questionPiiByKey.get(q.key)
            const labelPiiKinds = qPii?.label ?? []
            const helpPiiKinds = qPii?.helpText ?? []
            const placeholderPiiKinds = qPii?.placeholder ?? []
            const optionsPiiKinds = qPii?.options ?? []
            const flaggedOptionKeys = qPii?.flaggedOptionKeys
            const hasLabelPii = labelPiiKinds.length > 0
            const hasHelpPii = helpPiiKinds.length > 0
            const hasPlaceholderPii = placeholderPiiKinds.length > 0
            const labelWarningId = `q-label-pii-warning-${q.key}`
            const optionsWarningId = `q-options-pii-warning-${q.key}`
            const helpWarningId = `q-help-pii-warning-${q.key}`
            const placeholderWarningId = `q-placeholder-pii-warning-${q.key}`
            return (
              <li key={q.key} className="min-w-0 space-y-4 card p-4 sm:p-6">
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="font-semibold text-fg">Câu hỏi {index + 1}</span>
                    {isLocked && (
                      <>
                        <Badge tone="info" wrap>
                          Đã có người trả lời
                        </Badge>
                        <InfoTip variant="help" label={`Quy tắc khóa câu hỏi ${index + 1}`}>
                          Câu hỏi này đã có phản hồi nên không thể xóa hoặc đổi loại câu trả lời. Bạn vẫn có thể cập
                          nhật nhãn hiển thị hoặc thêm phương án mới.
                        </InfoTip>
                      </>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => moveQuestion(index, -1)}
                      disabled={index === 0}
                      className={buttonClass({ variant: "secondary", size: "sm" })}
                      aria-label={`Di chuyển câu hỏi ${index + 1} lên trên`}
                    >
                      Lên
                    </button>
                    <button
                      type="button"
                      onClick={() => moveQuestion(index, 1)}
                      disabled={index === questions.length - 1}
                      className={buttonClass({ variant: "secondary", size: "sm" })}
                      aria-label={`Di chuyển câu hỏi ${index + 1} xuống dưới`}
                    >
                      Xuống
                    </button>
                    <button
                      type="button"
                      onClick={() => removeQuestion(index)}
                      disabled={questions.length <= 1 || isLocked}
                      className={buttonClass({ variant: "danger", size: "sm" })}
                      title={isLocked ? "Không thể xóa câu hỏi đã có người trả lời" : undefined}
                    >
                      Xóa
                    </button>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_14rem]">
                  <div className="min-w-0">
                    <label htmlFor={`q-label-${q.key}`} className="label">
                      Nội dung câu hỏi
                    </label>
                    <input
                      id={`q-label-${q.key}`}
                      type="text"
                      required
                      maxLength={SURVEY_LABEL_MAX}
                      value={q.label}
                      onChange={(e) => updateQuestion(index, { label: e.target.value })}
                      aria-describedby={hasLabelPii ? labelWarningId : undefined}
                      placeholder="Ví dụ: Bạn chọn kích cỡ áo nào?"
                      className="field"
                    />
                    <SurveyPiiWarning id={labelWarningId} kinds={labelPiiKinds} subjectLabel="Nội dung câu hỏi" />
                  </div>
                  <div className="min-w-0">
                    <label htmlFor={`q-type-${q.key}`} className="label">
                      Loại câu trả lời
                    </label>
                    <select
                      id={`q-type-${q.key}`}
                      value={q.type}
                      disabled={isLocked}
                      onChange={(e) => {
                        const nextType = e.target.value as SurveyQuestionType
                        updateQuestion(index, {
                          type: nextType,
                          options: nextType === "choice" && q.options.length < 2 ? emptyOptions(q.key) : q.options,
                        })
                      }}
                      className="field"
                    >
                      {SURVEY_QUESTION_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {SURVEY_QUESTION_TYPE_LABELS[t]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {q.type === "choice" && (
                  <div className="min-w-0 space-y-2 rounded-md bg-surface p-3 sm:p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium text-fg">
                        Các phương án lựa chọn ({q.options.length}/{SURVEY_OPTION_MAX})
                      </span>
                      <button
                        type="button"
                        onClick={() => addOption(index)}
                        disabled={q.options.length >= SURVEY_OPTION_MAX}
                        className={buttonClass({ variant: "secondary", size: "sm" })}
                      >
                        Thêm phương án
                      </button>
                    </div>
                    <div className="min-w-0">
                      <div className="space-y-2">
                        {q.options.map((opt, optIdx) => {
                          const hasOptionPii = flaggedOptionKeys?.has(opt.key) ?? false
                          return (
                            <div key={opt.key} className="flex min-w-0 flex-wrap items-center gap-2">
                              <input
                                type="text"
                                required
                                maxLength={SURVEY_OPTION_LEN_MAX}
                                value={opt.value}
                                readOnly={opt.locked}
                                onChange={(e) => updateOption(index, optIdx, e.target.value)}
                                aria-label={`Phương án ${optIdx + 1} của câu hỏi ${index + 1}`}
                                aria-describedby={hasOptionPii ? optionsWarningId : undefined}
                                placeholder={`Phương án ${optIdx + 1}`}
                                className="field min-w-0 flex-1"
                              />
                              {opt.locked ? (
                                <Badge tone="info" wrap>
                                  Đã có người chọn
                                </Badge>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => removeOption(index, optIdx)}
                                  disabled={q.options.length <= SURVEY_OPTION_MIN}
                                  className={buttonClass({ variant: "secondary", size: "sm" })}
                                  aria-label={`Xóa phương án ${optIdx + 1}`}
                                >
                                  Xóa
                                </button>
                              )}
                            </div>
                          )
                        })}
                      </div>
                      <SurveyPiiWarning
                        id={optionsWarningId}
                        kinds={optionsPiiKinds}
                        subjectLabel="Các phương án lựa chọn"
                      />
                    </div>
                  </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="min-w-0">
                    <label htmlFor={`q-help-${q.key}`} className="label">
                      Ghi chú hướng dẫn (không bắt buộc)
                    </label>
                    <input
                      id={`q-help-${q.key}`}
                      type="text"
                      maxLength={SURVEY_HELP_TEXT_MAX}
                      value={q.help_text}
                      onChange={(e) => updateQuestion(index, { help_text: e.target.value })}
                      aria-describedby={hasHelpPii ? helpWarningId : undefined}
                      placeholder="Ví dụ: Áo form rộng, nên chọn nhỏ hơn 1 cỡ nếu thích vừa vặn"
                      className="field"
                    />
                    <SurveyPiiWarning id={helpWarningId} kinds={helpPiiKinds} subjectLabel="Ghi chú hướng dẫn" />
                  </div>
                  {q.type !== "choice" && (
                    <div className="min-w-0">
                      <label htmlFor={`q-placeholder-${q.key}`} className="label">
                        Gợi ý nhập (không bắt buộc)
                      </label>
                      <input
                        id={`q-placeholder-${q.key}`}
                        type="text"
                        maxLength={SURVEY_PLACEHOLDER_MAX}
                        value={q.placeholder}
                        onChange={(e) => updateQuestion(index, { placeholder: e.target.value })}
                        aria-describedby={hasPlaceholderPii ? placeholderWarningId : undefined}
                        placeholder="Ví dụ: Nguyễn Minh"
                        className="field"
                      />
                      <SurveyPiiWarning
                        id={placeholderWarningId}
                        kinds={placeholderPiiKinds}
                        subjectLabel="Gợi ý nhập"
                      />
                    </div>
                  )}
                </div>

                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-fg">
                  <input
                    type="checkbox"
                    checked={q.required}
                    onChange={(e) => updateQuestion(index, { required: e.target.checked })}
                    className={checkInputClass}
                  />
                  Bắt buộc trả lời
                </label>
              </li>
            )
          })}
        </ol>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        {!isPublished ? (
          <>
            <SubmitButton name="intent" value="draft" className={buttonClass({ variant: "secondary" })}>
              Lưu bản nháp
            </SubmitButton>
            {canPublish && (
              <SubmitButton
                name="intent"
                value="publish"
                className={buttonClass()}
                confirm="Gửi khảo sát này tới toàn bộ người ủng hộ đã thanh toán đủ? Sau khi phát hành không thể chuyển lại thành bản nháp."
              >
                Lưu &amp; gửi khảo sát cho người ủng hộ
              </SubmitButton>
            )}
          </>
        ) : (
          <SubmitButton name="intent" value="publish" className={buttonClass()}>
            Lưu thay đổi khảo sát
          </SubmitButton>
        )}
      </div>
    </>
  )
}
