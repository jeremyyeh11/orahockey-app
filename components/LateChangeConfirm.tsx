'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Modal from '@/components/Modal'
import {
  FINE_AMOUNT,
  FINE_KIND_NOUN,
  RSVP_LABEL,
  fmtMoney,
  warnLateChange,
  type LateWindowEntry,
  type RsvpStatus,
} from '@/lib/fines'

type EntryKind = 'game' | 'training' | 'event'

/**
 * Asked before backing out of I'm in inside the last-minute window (lib/fines.ts
 * warnLateChange): it costs a late-change fine. An in-app dialog, not the browser's
 * native confirm dialog, which the in-app preview pane suppresses. "Keep I'm in" has the focus;
 * Esc and the backdrop keep it too. Portalled to <body> so a card's filter or
 * transform can't trap the fixed overlay, and layered over the event details modal.
 */
export function LateChangeConfirm({
  kind,
  next,
  onKeep,
  onChange,
}: {
  kind: EntryKind
  next: RsvpStatus
  onKeep: () => void
  onChange: () => void
}) {
  const keepRef = useRef<HTMLButtonElement>(null)
  // Modal focuses its panel when it opens; move focus to the safe choice right after
  useEffect(() => {
    const id = requestAnimationFrame(() => keepRef.current?.focus())
    return () => cancelAnimationFrame(id)
  }, [])

  return createPortal(
    <Modal onClose={onKeep} layer="top">
      <div className="liga-late-change">
        <h2 className="text-lg font-bold text-white">Back out this late?</h2>
        <p className="mt-1 text-sm text-slate-300">
          This close to the {FINE_KIND_NOUN[kind]}, changing from {RSVP_LABEL.attending} to {RSVP_LABEL[next]} is a{' '}
          {fmtMoney(FINE_AMOUNT)} late-change fine. If you have no choice, let the coaching committee know.
        </p>
        <p className="mt-2 text-xs text-slate-500">
          Back on {RSVP_LABEL.attending} before it starts and the fine is cleared.
        </p>
        <div className="mt-5 flex gap-3">
          <button
            ref={keepRef}
            type="button"
            onClick={onKeep}
            className="liga-button liga-button-primary bg-accent flex-1 rounded-lg py-2.5 text-sm font-semibold text-white ring-1 ring-white/10 transition hover:brightness-110"
          >
            Keep {RSVP_LABEL.attending}
          </button>
          <button
            type="button"
            onClick={onChange}
            className="liga-button liga-button-danger flex-1 rounded-lg border border-red-900/60 py-2.5 text-sm font-semibold text-red-400 transition hover:bg-red-900/20"
          >
            Change anyway
          </button>
        </div>
      </div>
    </Modal>,
    document.body
  )
}

/** One RSVP change, as the last-minute rules see it */
export type RsvpChangeCheck = {
  kind: EntryKind
  entry: LateWindowEntry
  from: RsvpStatus | null | undefined
  to: RsvpStatus
  /** Already fined for this entry: at most one fine per entry, so no warning */
  alreadyFined: boolean
}

/**
 * The late-change warning for one RSVP spot (Home's Next up, schedule rows, event
 * details). `checkLateChange(change, save)` saves straight away, or first opens
 * the warning when the change is a fined back-out and saves only on "Change
 * anyway". Render `lateChangeConfirm` anywhere in the spot.
 *
 * `now` is the page's "now" (getNow() on the server, so it honours the admin
 * preview date). It's moved on by the time since the page rendered, so a page
 * left open from before the window still warns once the window opens.
 */
export function useLateChangeConfirm(now: string | Date) {
  const pageMs = new Date(now).getTime()
  // When this "now" arrived, by the real clock
  const renderedAt = useMemo(() => ({ pageMs, realMs: Date.now() }), [pageMs])
  const [asking, setAsking] = useState<{ kind: EntryKind; next: RsvpStatus; save: () => void } | null>(null)

  function checkLateChange(change: RsvpChangeCheck, save: () => void) {
    const liveNow = new Date(renderedAt.pageMs + Date.now() - renderedAt.realMs)
    if (warnLateChange(change.entry, change.from, change.to, liveNow, change.alreadyFined)) {
      setAsking({ kind: change.kind, next: change.to, save })
    } else {
      save()
    }
  }

  const lateChangeConfirm = asking && (
    <LateChangeConfirm
      kind={asking.kind}
      next={asking.next}
      onKeep={() => setAsking(null)}
      onChange={() => {
        setAsking(null)
        asking.save()
      }}
    />
  )

  return { checkLateChange, lateChangeConfirm }
}
