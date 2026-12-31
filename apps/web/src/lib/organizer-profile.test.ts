import { describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call } from "@/test/fake-db"

import { getPublicOrganizerProfile, listOrganizerPublicCampaigns } from "./organizer-profile"

describe("organizer-profile data layer (DOS/Give#251, #261)", () => {
  it("skips database calls and returns null/empty for invalid or reserved handles", async () => {
    const log: Call[] = []
    const db = fakeDb(() => ({ data: [] }), log)

    for (const bad of ["", "ab", "bad--slug", "admin", "campaigns", "../quan-ly"]) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect(await getPublicOrganizerProfile(db as any, bad)).toBeNull()
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect(await listOrganizerPublicCampaigns(db as any, bad)).toEqual([])
    }
    expect(log).toHaveLength(0)
  })

  it("whitelists only public fields and sanitizes avatar_url from public_organizer_profile", async () => {
    const log: Call[] = []
    const db = fakeDb(
      () => ({
        data: [
          {
            handle: "quy-ban-may",
            display_name: "Quỹ Bản Mây",
            avatar_url: "https://cdn.dos.me/avatar.webp",
            kind: "organization",
            verification_status: "verified",
            bio: "Hỗ trợ học sinh vùng cao.",
            created_at: "2026-10-01T00:00:00Z",
            // Private fields must never survive mapping even if injected.
            user_id: "11111111-1111-4111-8111-111111111111",
            legal_name: "Quỹ TNHH Pháp Lý",
            phone: "0901234567",
            email: "secret@example.vn",
          },
        ],
      }),
      log
    )

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const profile = await getPublicOrganizerProfile(db as any, "  Quy-Ban-May ")
    expect(log).toHaveLength(1)
    expect(log[0].target).toBe("rpc:public_organizer_profile")
    expect(op(log[0], "args")).toEqual([{ p_handle: "quy-ban-may" }])
    expect(profile).toEqual({
      handle: "quy-ban-may",
      display_name: "Quỹ Bản Mây",
      avatar_url: "https://cdn.dos.me/avatar.webp",
      kind: "organization",
      verification_status: "verified",
      bio: "Hỗ trợ học sinh vùng cao.",
      created_at: "2026-10-01T00:00:00Z",
    })
  })

  it("drops unsafe avatar_url values from public_organizer_profile", async () => {
    const db = fakeDb(() => ({
      data: [
        {
          handle: "quy-ban-may",
          display_name: "Quỹ Bản Mây",
          avatar_url: "javascript:alert(1)",
          kind: "organization",
          verification_status: "verified",
          bio: null,
          created_at: "2026-10-01T00:00:00Z",
        },
      ],
    }))

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const profile = await getPublicOrganizerProfile(db as any, "quy-ban-may")
    expect(profile?.avatar_url).toBeNull()
  })

  it("clamps limit/offset and maps campaign card rows from list_organizer_public_campaigns", async () => {
    const log: Call[] = []
    const db = fakeDb(
      () => ({
        data: [
          {
            id: "22222222-2222-4222-8222-222222222222",
            slug: "xay-truong-ban-may",
            type: "give",
            title: "Xây trường Bản Mây",
            summary: "Tóm tắt",
            goal_amount: "50000000",
            ends_at: "2026-12-31T00:00:00Z",
            status: "live",
            display_options: { progress_bar: true, backers_count: true, time_remaining: true },
            cover_storage_path: "campaigns/22222222-2222-4222-8222-222222222222/cover.webp",
            cover_alt: "Ảnh bìa",
            created_at: "2026-11-01T00:00:00Z",
          },
          {
            id: "33333333-3333-4333-8333-333333333333",
            slug: "sach-anh",
            type: "back",
            title: "Sách ảnh",
            summary: null,
            goal_amount: 10000000,
            ends_at: null,
            status: "succeeded",
            display_options: { progress_bar: true, backers_count: true, time_remaining: true },
            cover_storage_path: null,
            cover_alt: null,
            created_at: "2026-10-01T00:00:00Z",
          },
        ],
      }),
      log
    )

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const campaigns = await listOrganizerPublicCampaigns(db as any, "quy-ban-may", 999, -5)
    expect(log).toHaveLength(1)
    expect(log[0].target).toBe("rpc:list_organizer_public_campaigns")
    expect(op(log[0], "args")).toEqual([{ p_handle: "quy-ban-may", p_limit: 100, p_offset: 0 }])
    expect(campaigns).toEqual([
      {
        id: "22222222-2222-4222-8222-222222222222",
        slug: "xay-truong-ban-may",
        type: "give",
        title: "Xây trường Bản Mây",
        goal_amount: 50_000_000,
        starts_at: null,
        ends_at: "2026-12-31T00:00:00Z",
        status: "live",
        display_options: { progress_bar: true, backers_count: true, time_remaining: true },
        cover: {
          storage_path: "campaigns/22222222-2222-4222-8222-222222222222/cover.webp",
          alt: "Ảnh bìa",
        },
      },
      {
        id: "33333333-3333-4333-8333-333333333333",
        slug: "sach-anh",
        type: "back",
        title: "Sách ảnh",
        goal_amount: 10_000_000,
        starts_at: null,
        ends_at: null,
        status: "succeeded",
        display_options: { progress_bar: true, backers_count: true, time_remaining: true },
        cover: null,
      },
    ])
  })

  it("enriches starts_at for approved pre-launch campaigns on organizer profiles (DOS/Give#315)", async () => {
    const log: Call[] = []
    const db = fakeDb((call) => {
      if (call.target === "rpc:list_organizer_public_campaigns") {
        return {
          data: [
            {
              id: "44444444-4444-4444-8444-444444444444",
              slug: "thu-vien-sap-mo",
              type: "give",
              title: "Thư viện sắp mở",
              summary: null,
              goal_amount: 30_000_000,
              ends_at: "2099-12-31T00:00:00Z",
              status: "approved",
              display_options: { progress_bar: true, backers_count: true, time_remaining: true },
              cover_storage_path: null,
              cover_alt: null,
              created_at: "2026-11-22T00:00:00Z",
            },
          ],
        }
      }
      if (call.target === "campaigns") {
        return {
          data: [{ id: "44444444-4444-4444-8444-444444444444", starts_at: "2099-12-01T00:00:00Z" }],
        }
      }
      return undefined
    }, log)

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const campaigns = await listOrganizerPublicCampaigns(db as any, "quy-ban-may")
    expect(campaigns).toHaveLength(1)
    expect(campaigns[0].starts_at).toBe("2099-12-01T00:00:00Z")
  })

  it("retries public_organizer_profile once on a transient socket drop and does not retry Postgres errors (DOS/Give#1562)", async () => {
    vi.useFakeTimers()
    try {
      const socketErr = new TypeError("fetch failed")
      ;(socketErr as { cause?: unknown }).cause = Object.assign(new Error("other side closed"), {
        name: "SocketError",
        code: "UND_ERR_SOCKET",
      })
      const rpc = vi
        .fn()
        .mockRejectedValueOnce(socketErr)
        .mockResolvedValueOnce({
          data: [
            {
              handle: "quy-ban-may",
              display_name: "Quỹ Bản Mây",
              avatar_url: null,
              kind: "organization",
              verification_status: "verified",
              bio: null,
              created_at: "2026-10-01T00:00:00Z",
              phone: "0901234567",
            },
          ],
          error: null,
        })

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pending = getPublicOrganizerProfile({ rpc } as any, "quy-ban-may")
      await vi.runAllTimersAsync()
      const profile = await pending

      expect(rpc).toHaveBeenCalledTimes(2)
      expect(profile).toEqual({
        handle: "quy-ban-may",
        display_name: "Quỹ Bản Mây",
        avatar_url: null,
        kind: "organization",
        verification_status: "verified",
        bio: null,
        created_at: "2026-10-01T00:00:00Z",
      })

      const deniedRpc = vi.fn().mockResolvedValue({ data: null, error: { code: "42501", message: "denied" } })
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await expect(getPublicOrganizerProfile({ rpc: deniedRpc } as any, "quy-ban-may")).rejects.toMatchObject({
        code: "42501",
      })
      expect(deniedRpc).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
})
