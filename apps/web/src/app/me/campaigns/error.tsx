"use client"

import { MeError } from "../_components/MeError"

/** Next.js 16 route error boundary for `/me/campaigns`. */
export default function ErrorPage({ error: _error, retry }: { error: unknown; retry: () => void }) {
  return <MeError retry={retry} />
}
