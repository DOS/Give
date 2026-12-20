"use client"

import { MeError } from "../_components/MeError"

/** Next.js 16.5.0 route error boundary for `/quan-ly/tai-khoan`. */
export default function ErrorPage({ error: _error, retry }: { error: unknown; retry: () => void }) {
  return <MeError retry={retry} />
}
