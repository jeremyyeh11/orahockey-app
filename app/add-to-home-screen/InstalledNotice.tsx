'use client'

import { useEffect, useState } from 'react'
import { isStandalone } from '@/lib/standalone'

/** Tells players who opened the page from the home screen icon that they're already set up. */
export default function InstalledNotice() {
  const [installed, setInstalled] = useState(false)
  useEffect(() => setInstalled(isStandalone()), [])
  if (!installed) return null
  return (
    <p className="card mb-4 border-brand/40 p-4 text-sm text-slate-300">
      You&apos;re already using ORA Hockey from your home screen. Nothing more to do.
    </p>
  )
}
