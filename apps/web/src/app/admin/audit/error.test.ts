// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import AdminAuditError from "./error"

describe("AdminAuditError (/admin/audit/error.tsx)", () => {
  it("renders fail-closed Vietnamese error state and wires retry button", () => {
    const retry = vi.fn()
    const el = AdminAuditError({ error: new Error("timeout"), retry })
    const html = renderToStaticMarkup(el)

    expect(html).toContain("Không tải được nhật ký kiểm toán")
    expect(html).toContain("Thử lại")

    const children = (el.props as { children: unknown[] }).children
    const buttonEl = children[2] as { props: { onClick: () => void } }
    buttonEl.props.onClick()
    expect(retry).toHaveBeenCalledTimes(1)
  })
})
