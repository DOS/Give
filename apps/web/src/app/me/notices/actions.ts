"use server"

import { revalidatePath } from "next/cache"

import { getSession } from "@/lib/auth/session"
import { dbErrorMessage, done, fail, type ActionResult } from "@/lib/errors"
import { isUuid } from "@/lib/ids"
import { applyNoticeTopicFilter, isNoticeTopicFilter, NOTICE_TOPIC_LABELS } from "@/lib/notice-filters"
import { dbAs } from "@/lib/supabase"

/**
 * Mark notices as read. Runs with the user's own token: RLS limits the update
 * to their notices and the database stamps read_at with its own time, so no
 * service role is needed. The user_id filter only keeps the query explicit.
 */

const SIGNED_OUT = "Phiên đăng nhập đã hết. Hãy đăng nhập lại."

export async function markNoticeRead(noticeId: string, _state: ActionResult, _form: FormData): Promise<ActionResult> {
  const session = await getSession()
  if (!session) return fail(SIGNED_OUT)
  if (!isUuid(noticeId)) return fail("Không tìm thấy thông báo.")

  const { error } = await dbAs(session.accessToken)
    .from("notices")
    .update({ read_at: new Date().toISOString() })
    .eq("id", noticeId)
    .eq("user_id", session.user.id)
    .is("read_at", null)
  if (error) return fail(dbErrorMessage(error))
  revalidatePath("/", "layout")
  return done("Đã đánh dấu là đã đọc.")
}

/**
 * Marks every unread notice created up to `before`, the newest notice timestamp
 * captured at render time, so one that arrived after the page loaded stays
 * unread. The value is passed back to the database as is: parsing it into a
 * Date would drop the microseconds and leave that newest notice unread.
 *
 * When a `topic` is supplied in the form, the update is strictly scoped to that
 * topic; an unrecognized non-empty `topic` fails closed without touching the DB.
 */
export async function markAllNoticesRead(_state: ActionResult, form: FormData): Promise<ActionResult> {
  const session = await getSession()
  if (!session) return fail(SIGNED_OUT)
  const before = form.get("before")
  if (typeof before !== "string" || before.trim() === "" || before.length > 40 || Number.isNaN(Date.parse(before))) {
    return fail("Hãy tải lại trang rồi thử lại.")
  }

  const rawTopic = form.get("topic")
  if (rawTopic !== null && typeof rawTopic !== "string") {
    return fail("Hãy tải lại trang rồi thử lại.")
  }
  const topic = rawTopic === null || rawTopic.trim() === "" ? "all" : rawTopic.trim()
  if (!isNoticeTopicFilter(topic)) {
    return fail("Hãy tải lại trang rồi thử lại.")
  }

  const query = applyNoticeTopicFilter(
    dbAs(session.accessToken)
      .from("notices")
      .update({ read_at: new Date().toISOString() })
      .eq("user_id", session.user.id)
      .is("read_at", null)
      .lte("created_at", before),
    topic
  )

  const { error } = await query
  if (error) return fail(dbErrorMessage(error))
  revalidatePath("/", "layout")
  return done(
    topic === "all"
      ? "Đã đánh dấu tất cả là đã đọc."
      : `Đã đánh dấu tất cả thông báo mục ${NOTICE_TOPIC_LABELS[topic]} là đã đọc.`
  )
}
