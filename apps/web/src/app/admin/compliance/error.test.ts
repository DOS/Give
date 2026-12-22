// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import AdminComplianceError from "./error"

describe("AdminComplianceError (/admin/compliance/error.tsx)", () => {
  it("renders fail-closed Vietnamese error state and wires retry button", () => {
    const retry = vi.fn()
    const el = AdminComplianceError({ error: new Error("timeout"), retry })
    const html = renderToStaticMarkup(el)

    expect(html).toContain("Không tải được bảng giám sát tuân thủ Nghị định 93")
    expect(html).toContain("Thử lại")

    // Find the Button element and invoke its onClick handler directly
    const children = (el.props as { children: unknown[] }).children
    const buttonEl = children[2] as { props: { onClick: () => void } }
    buttonEl.props.onClick()
    expect(retry).toHaveBeenCalledTimes(1)
  })
})
