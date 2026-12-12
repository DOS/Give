"use client"

import Link from "next/link"
import { startTransition, useActionState, useState } from "react"

import { ContactText } from "@/components/ContactText"
import { Badge } from "@/components/ui/Badge"
import { buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"

import { fileInputClass } from "../_components/Panel"

import type { UploadResult } from "./actions"

const UNIVERSAL_PARSER_NAME = "universal-vn"

export interface UploadChoice {
  id: string
  label: string
  /** Formats of the account's bank in priority order (dedicated parser first, universal-vn fallback last). */
  parsers: { name: string; label: string }[]
}

/**
 * Account and format pickers plus the file input. All 47 Vietnamese NAPAS banks
 * are supported: 38 banks auto-select `universal-vn` seamlessly without a
 * redundant dropdown, while the 9 banks with dedicated parsers auto-select
 * their dedicated parser and offer `universal-vn` as a clean fallback if the
 * bank updates its export template.
 */
export function UploadForm({
  action,
  accounts,
  maxBytes,
}: {
  action: (state: UploadResult, form: FormData) => Promise<UploadResult>
  accounts: UploadChoice[]
  /** Larger files never reach the action: the request body limit refuses them first. */
  maxBytes: number
}) {
  const [state, formAction, pending] = useActionState(action, null)
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "")
  const [selectedParsers, setSelectedParsers] = useState<Record<string, string>>({})
  const [tooLarge, setTooLarge] = useState(false)

  const parsers = accounts.find((a) => a.id === accountId)?.parsers ?? []
  const defaultParser = parsers[0]?.name ?? ""
  const activeParserName =
    selectedParsers[accountId] && parsers.some((p) => p.name === selectedParsers[accountId])
      ? selectedParsers[accountId]
      : defaultParser
  const activeParser = parsers.find((p) => p.name === activeParserName) ?? parsers[0] ?? null
  const isSingleParser = parsers.length === 1 && activeParser !== null
  const isUniversalActive = activeParser?.name === UNIVERSAL_PARSER_NAME

  return (
    <form
      action={formAction}
      aria-label="Tải sao kê ngân hàng mới"
      className="max-w-160 space-y-6"
      onSubmit={(event) => {
        // Keeps the chosen file and pickers when the server refuses the upload (see ActionForm).
        event.preventDefault()
        if (pending) return
        const data = new FormData(event.currentTarget)
        const file = data.get("file")
        const large = file instanceof File && file.size > maxBytes
        setTooLarge(large)
        if (large) return
        startTransition(() => formAction(data))
      }}
    >
      <div>
        <label htmlFor="account_id" className="label">
          Tài khoản nhận
        </label>
        <select
          id="account_id"
          name="account_id"
          className="field"
          required
          value={accountId}
          onChange={(event) => setAccountId(event.target.value)}
        >
          {accounts.map((account) => (
            <option key={account.id} value={account.id}>
              {account.label}
            </option>
          ))}
        </select>
      </div>

      {parsers.length === 0 ? (
        <Callout tone="warning" role="status">
          Tài khoản nhận này chưa có mã ngân hàng NAPAS hợp lệ. Hãy kiểm tra lại thông tin tài khoản tại mục Tài khoản
          nhận tiền.
        </Callout>
      ) : (
        <>
          {isSingleParser ? (
            <div className="space-y-2" data-parser-mode="auto-single">
              <input type="hidden" name="parser" value={activeParser.name} />
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-fg">Định dạng sao kê</span>
                <Badge tone="brand">{isUniversalActive ? "Tự động nhận diện" : activeParser.label}</Badge>
              </div>
              <p className="text-sm text-muted">
                {isUniversalActive
                  ? "Tự động nhận diện định dạng sao kê (47 ngân hàng NAPAS · kiểm toán số dư liên tục). Hỗ trợ file CSV và Excel xuất nguyên bản từ ngân hàng."
                  : `Tự động chọn định dạng ${activeParser.label}.`}
              </p>
            </div>
          ) : (
            <div data-parser-mode="dedicated-with-fallback">
              <label htmlFor="parser" className="label">
                Định dạng sao kê
              </label>
              <select
                id="parser"
                name="parser"
                className="field"
                required
                aria-describedby="parser_hint"
                value={activeParserName}
                onChange={(event) => {
                  const next = event.target.value
                  setSelectedParsers((prev) => ({ ...prev, [accountId]: next }))
                }}
              >
                {parsers.map((parser, index) => (
                  <option key={parser.name} value={parser.name}>
                    {index === 0 && parser.name !== UNIVERSAL_PARSER_NAME ? `${parser.label} (Mặc định)` : parser.label}
                  </option>
                ))}
              </select>
              <p id="parser_hint" className="hint">
                {isUniversalActive
                  ? "Tự động nhận diện định dạng sao kê (47 ngân hàng NAPAS · kiểm toán số dư liên tục)."
                  : "Mặc định dùng bộ đọc riêng cho ngân hàng này. Nếu ngân hàng vừa đổi mẫu file xuất, bạn có thể chọn «Tự động nhận diện (47 ngân hàng · CSV / Excel)»."}
              </p>
            </div>
          )}

          <div>
            <label htmlFor="file" className="label">
              File sao kê
            </label>
            <input
              id="file"
              name="file"
              type="file"
              className={fileInputClass}
              required
              aria-describedby="file_hint"
              aria-invalid={tooLarge || undefined}
              onChange={() => {
                if (tooLarge) setTooLarge(false)
              }}
            />
            <p id="file_hint" className="hint">
              File xuất nguyên bản từ ngân hàng, tối đa 4 MB và 5.000 dòng. Tải lại cùng một file không ghi trùng.
            </p>
          </div>
          <button type="submit" className={buttonClass()} disabled={pending}>
            {pending ? "Đang xử lý…" : "Tải lên và nhập"}
          </button>
        </>
      )}

      {tooLarge ? (
        <p role="alert" className="text-danger">
          File quá lớn (tối đa {Math.floor(maxBytes / 1024 / 1024)} MB). Hãy xuất sao kê theo khoảng thời gian ngắn hơn.
        </p>
      ) : (
        state?.message && (
          <div role={state.ok ? "status" : "alert"} className={state.ok ? "text-primary" : "text-danger"}>
            <p>
              <ContactText text={state.message} />
            </p>
            {state.batchId && (
              <Link href={`/me/statements/${state.batchId}`} className="inline-flex min-h-11 items-center link">
                Xem từng dòng của sao kê →
              </Link>
            )}
          </div>
        )
      )}
    </form>
  )
}
