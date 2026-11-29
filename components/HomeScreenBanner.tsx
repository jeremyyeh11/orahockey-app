'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { isStandalone } from '@/lib/standalone'

const DISMISSED_KEY = 'ora-home-screen-banner-dismissed'

/**
 * Home's "Add to your home screen" nudge. Phones and tablets only, hidden once
 * the app runs from the home screen icon, and gone for good on this device
 * after ✕. Decided after mount, so the server render shows nothing.
 */
export default function HomeScreenBanner() {
  const [show, setShow] = useState(false)

  useEffect(() => {
    const touch = window.matchMedia('(pointer: coarse)').matches
    let dismissed = false
    try {
      dismissed = localStorage.getItem(DISMISSED_KEY) === '1'
    } catch {}
    setShow(touch && !dismissed && !isStandalone())
  }, [])

  if (!show) return null

  function dismiss() {
    try {
      localStorage.setItem(DISMISSED_KEY, '1')
    } catch {}
    setShow(false)
  }

  return (
    <div className="liga-home-screen-banner card mb-4 flex items-center gap-3 p-3">
      <img src="/icon-512.png" alt="" className="h-10 w-10 shrink-0 rounded-lg" />
      <Link href="/add-to-home-screen" className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-white">Add ORA Hockey to your home screen</div>
        <div className="text-xs text-slate-400">Open it in one tap, like an app. See how →</div>
      </Link>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss"
        className="-mr-1 flex h-9 w-9 shrink-0 items-center justify-center text-lg text-slate-500 transition hover:text-white"
      >
        ✕
      </button>
    </div>
  )
}
