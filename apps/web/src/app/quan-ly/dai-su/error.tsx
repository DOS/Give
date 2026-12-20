"use client"

import { MeError } from "../_components/MeError"

/** Next.js 16.5.0 route error boundary for `/quan-ly/dai-su` and its child routes. */
export default function ErrorPage({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return <MeError retry={retry} />
}
