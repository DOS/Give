import { beforeEach, describe, expect, it } from "vitest"

import type { Db } from "@/lib/campaigns"
import { coverResponse, PRIVATE_COVER_CACHE, PUBLIC_COVER_CACHE } from "@/lib/cover-route"
import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const CAMPAIGN_ID = "22222222-2222-4222-8222-222222222222"
const MEDIA_ID = "33333333-3333-4333-8333-333333333333"
const SEGMENTS = ["campaigns", CAMPAIGN_ID, `${MEDIA_ID}.webp`]
const PATH = SEGMENTS.join("/")

let viewerCalls: Call[]
let serviceCalls: Call[]

function dbs(
  viewerHandler: Handler,
  storageHandler: Handler = (call) =>
    op(call, "download") ? { data: new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" }) } : undefined
) {
  const viewer = fakeDb(viewerHandler, viewerCalls) as unknown as Db
  const service = fakeDb(storageHandler, serviceCalls) as unknown as Db
  return { viewer, service }
}

beforeEach(() => {
  viewerCalls = []
  serviceCalls = []
})

describe("coverResponse", () => {
  it("serves an active public cover with nosniff, CSP and no X-Robots-Tag", async () => {
    const { viewer, service } = dbs((call) =>
      call.target === "campaign_media"
        ? { data: [{ id: MEDIA_ID, campaign: [{ cover_media_id: MEDIA_ID, status: "live" }] }] }
        : undefined
    )
    const response = await coverResponse(SEGMENTS, viewer, service, "give-media", PUBLIC_COVER_CACHE)
    expect(response.status).toBe(200)
    expect(response.headers.get("Content-Type")).toBe("image/webp")
    expect(response.headers.get("Cache-Control")).toBe(PUBLIC_COVER_CACHE)
    expect(response.headers.get("Content-Security-Policy")).toBe("default-src 'none'")
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff")
    expect(response.headers.get("X-Robots-Tag")).toBeNull()
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
    expect(String(op(viewerCalls[0], "select")?.[0])).toContain(
      "campaign:campaigns!campaign_id!inner(cover_media_id, status, prelaunch_public, starts_at)"
    )
    expect(viewerCalls[0].ops).toContainEqual(["eq", "campaign_id", CAMPAIGN_ID])
    expect(viewerCalls[0].ops).toContainEqual(["eq", "storage_path", PATH])
    expect(viewerCalls[0].ops).toContainEqual(["eq", "kind", "image"])
    expect(serviceCalls).toEqual([{ target: "storage:give-media", ops: [["download", PATH]] }])
  })

  it("serves an active gallery photo (sort_order >= 1) on both public and private routes (DOS/Give#356)", async () => {
    const pub = dbs((call) =>
      call.target === "campaign_media"
        ? { data: [{ id: MEDIA_ID, sort_order: 2, campaign: { cover_media_id: "other-cover", status: "live" } }] }
        : undefined
    )
    const pubResponse = await coverResponse(SEGMENTS, pub.viewer, pub.service, "give-media", PUBLIC_COVER_CACHE)
    expect(pubResponse.status).toBe(200)
    expect(pubResponse.headers.get("Cache-Control")).toBe(PUBLIC_COVER_CACHE)
    expect(pubResponse.headers.get("X-Robots-Tag")).toBeNull()

    const prelaunch = dbs((call) =>
      call.target === "campaign_media"
        ? {
            data: [
              {
                id: MEDIA_ID,
                sort_order: 1,
                campaign: {
                  cover_media_id: "other-cover",
                  status: "approved",
                  prelaunch_public: true,
                  starts_at: "2099-01-01T00:00:00Z",
                },
              },
            ],
          }
        : undefined
    )
    const prelaunchResponse = await coverResponse(
      SEGMENTS,
      prelaunch.viewer,
      prelaunch.service,
      "give-media",
      PUBLIC_COVER_CACHE
    )
    expect(prelaunchResponse.status).toBe(200)

    const priv = dbs((call) =>
      call.target === "campaign_media"
        ? { data: [{ id: MEDIA_ID, sort_order: 1, campaign: [{ cover_media_id: null, status: "draft" }] }] }
        : undefined
    )
    const privResponse = await coverResponse(SEGMENTS, priv.viewer, priv.service, "give-media", PRIVATE_COVER_CACHE)
    expect(privResponse.status).toBe(200)
    expect(privResponse.headers.get("Cache-Control")).toBe(PRIVATE_COVER_CACHE)
    expect(privResponse.headers.get("X-Robots-Tag")).toBe("noindex, noimageindex")
  })

  it.each([
    ["draft", { cover_media_id: "other-cover", status: "draft" }],
    ["in_review", { cover_media_id: "other-cover", status: "in_review" }],
    ["changes_requested", { cover_media_id: "other-cover", status: "changes_requested" }],
    ["cancelled", { cover_media_id: "other-cover", status: "cancelled" }],
    ["suspended", { cover_media_id: "other-cover", status: "suspended" }],
    [
      "approved without public prelaunch",
      { cover_media_id: "other-cover", status: "approved", prelaunch_public: false, starts_at: "2099-01-01T00:00:00Z" },
    ],
    ["missing status", { cover_media_id: "other-cover" }],
  ])(
    "refuses a non-public campaign gallery photo (%s) on the public route even if viewer returns a row",
    async (_reason, campaign) => {
      let openedService = false
      const { viewer, service } = dbs(() => ({
        data: [{ id: MEDIA_ID, sort_order: 1, campaign }],
      }))
      const response = await coverResponse(
        SEGMENTS,
        viewer,
        () => {
          openedService = true
          return service
        },
        "give-media",
        PUBLIC_COVER_CACHE
      )
      expect(response.status).toBe(404)
      expect(response.headers.get("Cache-Control")).toBe("no-store")
      expect(openedService).toBe(false)
      expect(serviceCalls).toEqual([])
    }
  )

  it("adds X-Robots-Tag: noindex, noimageindex and accepts an object embed on private covers", async () => {
    const { viewer, service } = dbs((call) =>
      call.target === "campaign_media"
        ? { data: [{ id: MEDIA_ID, campaign: { cover_media_id: MEDIA_ID } }] }
        : undefined
    )
    const response = await coverResponse(SEGMENTS, viewer, () => service, "give-media", PRIVATE_COVER_CACHE)
    expect(response.status).toBe(200)
    expect(response.headers.get("Cache-Control")).toBe(PRIVATE_COVER_CACHE)
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff")
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex, noimageindex")
  })

  it.each([
    ["filtered out by the inner join", []],
    [
      "campaign points to a newer cover and sort_order is 0",
      [{ id: MEDIA_ID, sort_order: 0, campaign: [{ cover_media_id: "other-cover", status: "live" }] }],
    ],
    [
      "campaign points to a newer cover and sort_order is missing",
      [{ id: MEDIA_ID, campaign: [{ cover_media_id: "other-cover", status: "live" }] }],
    ],
    [
      "negative sort_order",
      [{ id: MEDIA_ID, sort_order: -1, campaign: [{ cover_media_id: "other-cover", status: "live" }] }],
    ],
    ["campaign has no active cover", [{ id: MEDIA_ID, sort_order: 0, campaign: null }]],
  ])("refuses an orphaned/replaced draft cover (%s) without fetching Storage", async (_reason, rows) => {
    let openedService = false
    const { viewer, service } = dbs(() => ({ data: rows }))
    const response = await coverResponse(
      SEGMENTS,
      viewer,
      () => {
        openedService = true
        return service
      },
      "give-media",
      PUBLIC_COVER_CACHE
    )
    expect(response.status).toBe(404)
    expect(response.headers.get("Cache-Control")).toBe("no-store")
    expect(openedService).toBe(false)
    expect(serviceCalls).toEqual([])
  })

  it("refuses a cover RLS hides from the viewer (a draft for anon or another user) without fetching it", async () => {
    const { viewer, service } = dbs(() => ({ data: [] }))
    const response = await coverResponse(SEGMENTS, viewer, service, "give-media", PRIVATE_COVER_CACHE)
    expect(response.status).toBe(404)
    expect(response.headers.get("Cache-Control")).toBe("no-store")
    expect(serviceCalls).toEqual([])
  })

  it("refuses without a signed-in viewer on the private route", async () => {
    const { service } = dbs(() => undefined)
    const response = await coverResponse(SEGMENTS, null, service, "give-media", PRIVATE_COVER_CACHE)
    expect(response.status).toBe(404)
    expect(serviceCalls).toEqual([])
  })

  it("refuses keys that are not media paths before any query", async () => {
    const { viewer, service } = dbs(() => ({ data: [{ id: MEDIA_ID, campaign: { cover_media_id: MEDIA_ID } }] }))
    const response = await coverResponse(["..", "secret.webp"], viewer, service, "give-media", PUBLIC_COVER_CACHE)
    expect(response.status).toBe(404)
    expect(viewerCalls).toEqual([])
    expect(serviceCalls).toEqual([])
  })

  it("treats an expired token as no access and other errors as a failure", async () => {
    const expired = dbs(() => ({ error: { code: "PGRST303", message: "JWT expired" } }))
    expect(
      (await coverResponse(SEGMENTS, expired.viewer, expired.service, "give-media", PRIVATE_COVER_CACHE)).status
    ).toBe(404)
    const broken = dbs(() => ({ error: { code: "08006", message: "connection failure" } }))
    expect(
      (await coverResponse(SEGMENTS, broken.viewer, broken.service, "give-media", PRIVATE_COVER_CACHE)).status
    ).toBe(502)
    expect(serviceCalls).toEqual([])
  })

  it("returns 404 when the object is missing in Storage", async () => {
    const { viewer, service } = dbs(
      () => ({ data: [{ id: MEDIA_ID, campaign: [{ cover_media_id: MEDIA_ID, status: "live" }] }] }),
      () => ({ error: { message: "Object not found" } })
    )
    const response = await coverResponse(SEGMENTS, viewer, service, "give-media", PUBLIC_COVER_CACHE)
    expect(response.status).toBe(404)
    expect(response.headers.get("Cache-Control")).toBe("no-store")
  })
})
