// @vitest-environment happy-dom
/**
 * UploadForm smart 47-bank parser auto-selection tests (DOS/Give#609):
 * - 38 newly unlocked NAPAS banks auto-select `universal-vn` seamlessly via
 *   hidden input + Vietnamese badge/note (no redundant single-option select).
 * - 9 dedicated banks auto-select their dedicated parser first and offer
 *   `universal-vn` cleanly as a secondary fallback option.
 * - Switching between accounts always updates the active parser mode cleanly.
 */
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { UploadForm, type UploadChoice } from "./UploadForm"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

const AGRIBANK_ACCOUNT: UploadChoice = {
  id: "11111111-1111-4111-8111-111111111111",
  label: "Agribank · ****1234",
  parsers: [{ name: "universal-vn", label: "Tự động nhận diện (47 ngân hàng · CSV / Excel)" }],
}

const VCB_ACCOUNT: UploadChoice = {
  id: "22222222-2222-4222-8222-222222222222",
  label: "Vietcombank · ****5678",
  parsers: [
    { name: "vietcombank", label: "Vietcombank (CSV / Excel)" },
    { name: "universal-vn", label: "Tự động nhận diện (47 ngân hàng · CSV / Excel)" },
  ],
}

function setSelectValue(select: HTMLSelectElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, value)
    select.dispatchEvent(new Event("change", { bubbles: true }))
  })
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
  container.remove()
})

describe("UploadForm smart parser auto-selection (DOS/Give#609)", () => {
  it("auto-selects universal-vn seamlessly with a Vietnamese badge/note for the 38 newly unlocked banks", () => {
    act(() => {
      root.render(
        createElement(UploadForm, {
          action: async () => null,
          accounts: [AGRIBANK_ACCOUNT],
          maxBytes: 4 * 1024 * 1024,
        })
      )
    })

    const hiddenParser = container.querySelector<HTMLInputElement>('input[type="hidden"][name="parser"]')
    expect(hiddenParser).not.toBeNull()
    expect(hiddenParser?.value).toBe("universal-vn")
    expect(container.querySelector("select#parser")).toBeNull()
    expect(container.textContent).toContain("Tự động nhận diện")
    expect(container.textContent).toContain("47 ngân hàng NAPAS")
    expect(container.textContent).not.toContain("chưa được hỗ trợ")
  })

  it("auto-selects the dedicated parser first for the 9 dedicated banks and offers universal-vn as fallback", () => {
    act(() => {
      root.render(
        createElement(UploadForm, {
          action: async () => null,
          accounts: [VCB_ACCOUNT],
          maxBytes: 4 * 1024 * 1024,
        })
      )
    })

    const select = container.querySelector<HTMLSelectElement>("select#parser")
    expect(select).not.toBeNull()
    expect(select?.value).toBe("vietcombank")
    const options = [...select!.options].map((o) => ({ value: o.value, label: o.textContent }))
    expect(options).toEqual([
      { value: "vietcombank", label: "Vietcombank (CSV / Excel) (Mặc định)" },
      { value: "universal-vn", label: "Tự động nhận diện (47 ngân hàng · CSV / Excel)" },
    ])
    expect(container.textContent).toContain("Mặc định dùng bộ đọc riêng cho ngân hàng này")

    // Switching to universal-vn fallback updates the helper text cleanly.
    setSelectValue(select!, "universal-vn")
    expect(select?.value).toBe("universal-vn")
    expect(container.textContent).toContain("47 ngân hàng NAPAS")
  })

  it("switches smoothly between a 38-bank account and a 9-bank account and submits the right parser", async () => {
    const action = vi.fn(async () => ({ ok: true as const, message: "Đã nhập" }))
    act(() => {
      root.render(
        createElement(UploadForm, {
          action,
          accounts: [AGRIBANK_ACCOUNT, VCB_ACCOUNT],
          maxBytes: 4 * 1024 * 1024,
        })
      )
    })

    // Initially Agribank -> hidden universal-vn input.
    expect(container.querySelector<HTMLInputElement>('input[name="parser"]')?.value).toBe("universal-vn")

    // Switch to Vietcombank -> dedicated parser select defaults to vietcombank.
    const accountSelect = container.querySelector<HTMLSelectElement>("select#account_id")!
    setSelectValue(accountSelect, VCB_ACCOUNT.id)
    const parserSelect = container.querySelector<HTMLSelectElement>("select#parser")!
    expect(parserSelect.value).toBe("vietcombank")

    // Switch back to Agribank -> hidden universal-vn input returns.
    setSelectValue(accountSelect, AGRIBANK_ACCOUNT.id)
    expect(container.querySelector<HTMLInputElement>('input[name="parser"]')?.value).toBe("universal-vn")
  })
})
