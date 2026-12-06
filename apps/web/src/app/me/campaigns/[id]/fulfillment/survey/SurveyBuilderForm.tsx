"use client"

import { useMemo, useState } from "react"

import { ActionForm, SubmitButton } from "@/components/forms"
import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import type { ActionResult } from "@/lib/errors"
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
  const [nextKey, setNextKey] = useState(() => initialQuestions.length + 2)
  const [nextOptKey, setNextOptKey] = useState(1)

  const answeredSet = useMemo(() => new Set(answeredIds), [answeredIds])
  const serializedJson = useMemo(() => JSON.stringify(serializeQuestions(questions)), [questions])

  const updateQuestion = (index: number, patch: Partial<EditableQuestion>) => {
    setQuestions((prev) => prev.map((q, i) => (i === index ? { ...q, ...patch } : q)))
  }

  const addQuestion = () => {
    if (questions.length >= SURVEY_MAX_QUESTIONS) return
    const existingIds = new Set(questions.map((q) => q.id))
    const newId = generateQuestionId(`cau_${nextKey}`, existingIds, nextKey)
    const qKey = `q-${nextKey}`
    setQuestions((prev) => [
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
    ])
    setNextKey((n) => n + 1)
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
    const optKey = `opt-new-${nextOptKey}`
    setNextOptKey((n) => n + 1)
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
            placeholder="Ví dụ: Khảo sát kích cỡ áo và thông tin khắc tên"
            className="field"
          />
        </div>
        <div>
          <label htmlFor="survey_intro" className="label">
            Lời giới thiệu (không bắt buộc)
          </label>
          <textarea
            id="survey_intro"
            name="intro"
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
          <h2 id="survey-questions-heading" className="text-h2 text-fg">
            Câu hỏi khảo sát ({questions.length}/{SURVEY_MAX_QUESTIONS})
          </h2>
          <button
            type="button"
            onClick={addQuestion}
            disabled={questions.length >= SURVEY_MAX_QUESTIONS}
            className={buttonClass({ variant: "secondary" })}
          >
            Thêm câu hỏi
          </button>
        </div>

        <ol className="space-y-4">
          {questions.map((q, index) => {
            const isLocked = answeredSet.has(q.id)
            return (
              <li key={q.key} className="space-y-4 card p-4 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-fg">Câu hỏi {index + 1}</span>
                    {isLocked && <Badge tone="info">Đã có người trả lời</Badge>}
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
                  <div>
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
                      placeholder="Ví dụ: Bạn chọn kích cỡ áo nào?"
                      className="field"
                    />
                  </div>
                  <div>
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
                  <div className="space-y-2 rounded-md bg-surface p-3 sm:p-4">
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
                    <div className="space-y-2">
                      {q.options.map((opt, optIdx) => (
                        <div key={opt.key} className="flex items-center gap-2">
                          <input
                            type="text"
                            required
                            maxLength={SURVEY_OPTION_LEN_MAX}
                            value={opt.value}
                            readOnly={opt.locked}
                            onChange={(e) => updateOption(index, optIdx, e.target.value)}
                            aria-label={`Phương án ${optIdx + 1} của câu hỏi ${index + 1}`}
                            placeholder={`Phương án ${optIdx + 1}`}
                            className="field flex-1"
                          />
                          {opt.locked ? (
                            <Badge tone="info">Đã có người chọn</Badge>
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
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor={`q-help-${q.key}`} className="label">
                      Ghi chú hướng dẫn (không bắt buộc)
                    </label>
                    <input
                      id={`q-help-${q.key}`}
                      type="text"
                      maxLength={SURVEY_HELP_TEXT_MAX}
                      value={q.help_text}
                      onChange={(e) => updateQuestion(index, { help_text: e.target.value })}
                      placeholder="Ví dụ: Áo form rộng, nên chọn nhỏ hơn 1 cỡ nếu thích vừa vặn"
                      className="field"
                    />
                  </div>
                  {q.type !== "choice" && (
                    <div>
                      <label htmlFor={`q-placeholder-${q.key}`} className="label">
                        Gợi ý nhập (không bắt buộc)
                      </label>
                      <input
                        id={`q-placeholder-${q.key}`}
                        type="text"
                        maxLength={SURVEY_PLACEHOLDER_MAX}
                        value={q.placeholder}
                        onChange={(e) => updateQuestion(index, { placeholder: e.target.value })}
                        placeholder="Ví dụ: Nguyễn Minh"
                        className="field"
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
