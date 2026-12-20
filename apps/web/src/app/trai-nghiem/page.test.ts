import { beforeEach, describe, expect, it, vi } from "vitest"

const redirectMock = vi.fn((url: string): never => {
  throw new Error(`NEXT_REDIRECT:${url}`)
})
const permanentRedirectMock = vi.fn((url: string): never => {
  throw new Error(`NEXT_PERMANENT_REDIRECT:${url}`)
})

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
  permanentRedirect: permanentRedirectMock,
}))

const { default: DemoIndexRedirectPage } = await import("./page")

beforeEach(() => {
  redirectMock.mockClear()
  permanentRedirectMock.mockClear()
})

describe("DemoIndexRedirectPage (/trai-nghiem redirector, DOS/Give#984)", () => {
  it("permanently redirects valid ?du-an=<slug> query links to clean /trai-nghiem/<slug> URLs", async () => {
    await expect(
      DemoIndexRedirectPage({ searchParams: Promise.resolve({ "du-an": "bua-com-vung-cao" }) })
    ).rejects.toThrow("NEXT_PERMANENT_REDIRECT:/trai-nghiem/bua-com-vung-cao")
    expect(permanentRedirectMock).toHaveBeenCalledWith("/trai-nghiem/bua-com-vung-cao")
    expect(redirectMock).not.toHaveBeenCalled()
  })

  it("permanently redirects legacy alias ?du-an=nuoc-sach-vung-cao-ban-may-demo to /trai-nghiem/nuoc-sach-ban-may", async () => {
    await expect(
      DemoIndexRedirectPage({ searchParams: Promise.resolve({ "du-an": "nuoc-sach-vung-cao-ban-may-demo" }) })
    ).rejects.toThrow("NEXT_PERMANENT_REDIRECT:/trai-nghiem/nuoc-sach-ban-may")
    expect(permanentRedirectMock).toHaveBeenCalledWith("/trai-nghiem/nuoc-sach-ban-may")
    expect(redirectMock).not.toHaveBeenCalled()
  })

  it("handles array ?du-an= parameters by taking the first value", async () => {
    await expect(
      DemoIndexRedirectPage({ searchParams: Promise.resolve({ "du-an": ["ky-su-dai-viet", "lang-gom-cham"] }) })
    ).rejects.toThrow("NEXT_PERMANENT_REDIRECT:/trai-nghiem/ky-su-dai-viet")
    expect(permanentRedirectMock).toHaveBeenCalledWith("/trai-nghiem/ky-su-dai-viet")
  })

  it("redirects bare /trai-nghiem to the default flagship demo campaign /trai-nghiem/nuoc-sach-ban-may", async () => {
    await expect(DemoIndexRedirectPage()).rejects.toThrow("NEXT_REDIRECT:/trai-nghiem/nuoc-sach-ban-may")
    expect(redirectMock).toHaveBeenCalledWith("/trai-nghiem/nuoc-sach-ban-may")
    expect(permanentRedirectMock).not.toHaveBeenCalled()
  })

  it("redirects unknown ?du-an= slugs safely to /trai-nghiem/nuoc-sach-ban-may", async () => {
    await expect(
      DemoIndexRedirectPage({ searchParams: Promise.resolve({ "du-an": "khong-ton-tai" }) })
    ).rejects.toThrow("NEXT_REDIRECT:/trai-nghiem/nuoc-sach-ban-may")
    expect(redirectMock).toHaveBeenCalledWith("/trai-nghiem/nuoc-sach-ban-may")
    expect(permanentRedirectMock).not.toHaveBeenCalled()
  })
})
