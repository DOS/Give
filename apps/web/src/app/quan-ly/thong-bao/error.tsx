"use client"

import { MeError } from "../_components/MeError"

/** Next.js 16.5.0 route error boundary for `/quan-ly/thong-bao`. */
export default function ErrorPage({ error: _error, retry }: { error: unknown; retry: () => void }) {
  return <MeError retry={retry} />
}
