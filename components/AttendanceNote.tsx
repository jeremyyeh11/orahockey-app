'use client'

import { useState } from 'react'
import { setAttendanceNote } from '@/app/dashboard/schedule/actions'
import { OUT_REASON_MAX, attendingNoteLocked } from '@/lib/fines'
import { unwrap } from '@/lib/action-result'

/** Under a locked I'm in note, and in place of the box when there's none */
export const NOTE_LOCKED = 'Notes lock 24h before the start'

/**
 * Optional note under the I'm in / Update later / Out buttons while the answer is
 * I'm in ("15 min late", "leaving at 9") or Out (why). Saves when you leave the box
 * or press Enter; everyone sees it in the event's attendance list. From 24h before
 * the start the I'm in note locks (attendingNoteLocked, against the page's `now`):
 * the saved note shows read-only with a quiet line, so lateness can't be announced
 * at the last minute. The Out reason never locks. Key it by the answer: changing
 * the answer clears the note (046), so a new answer starts with an empty box.
 * `disabled` while the answer itself is still saving.
 */
export function AttendanceNote({
  sessionId,
  kind,
  status,
  start,
  now,
  initial,
  disabled = false,
  onAccent = false,
  className = '',
}: {
  sessionId: string
  kind: 'game' | 'training' | 'event'
  /** My current answer — the note belongs to it */
  status: 'attending' | 'not_attending'
  /** When it starts (ISO) */
  start: string
  /** The page's "now" (ISO, getNow() — honours the admin preview date) */
  now: string
  initial: string | null | undefined
  disabled?: boolean
  onAccent?: boolean
  className?: string
}) {
  const [value, setValue] = useState(initial ?? '')
  const [saved, setSaved] = useState(initial ?? '')
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [error, setError] = useState<string | null>(null)
  const attending = status === 'attending'
  const locked = attending && attendingNoteLocked(start, new Date(now))

  async function save() {
    const next = value.trim()
    if (next === saved) return
    setState('saving')
    try {
      await unwrap(setAttendanceNote(sessionId, kind, next))
      setSaved(next)
      setState('saved')
    } catch (err) {
      console.error(err)
      // The lock message says what to do instead; anything else is a plain "Couldn't save"
      setError(err instanceof Error && /lock/i.test(err.message) ? err.message : "Couldn't save")
      setState('error')
    }
  }

  const muted = onAccent ? 'text-white/70' : 'text-slate-500'

  if (locked) {
    return (
      <div className={`liga-attendance-note liga-attendance-note-locked lg:max-w-sm ${className}`}>
        {saved && <p className={`break-words text-sm ${onAccent ? 'text-white' : 'text-slate-300'}`}>{saved}</p>}
        <div className={`liga-meta ${saved ? 'mt-0.5' : ''} ${muted}`}>{NOTE_LOCKED}</div>
      </div>
    )
  }

  const tone = onAccent
    ? 'border-white/25 bg-black/20 text-white placeholder:text-white/60'
    : 'border-surface-border bg-surface text-slate-200 placeholder:text-slate-500'
  const note = state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : state === 'error' ? error : null

  return (
    <div className={`liga-attendance-note lg:max-w-sm ${className}`}>
      <input
        type="text"
        value={value}
        onChange={(e) => { setValue(e.target.value); setState('idle') }}
        onBlur={save}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
        disabled={disabled}
        maxLength={OUT_REASON_MAX}
        placeholder={attending ? 'Note, e.g. 15 min late (optional)' : 'Reason (optional)'}
        aria-label={attending ? "Note for I'm in (optional)" : 'Reason for being out (optional)'}
        className={`w-full rounded-lg border px-3 py-2 text-sm outline-none transition focus:border-slate-400 disabled:opacity-60 ${tone}`}
      />
      {note && (
        <div className={`liga-meta mt-1 ${state === 'error' ? 'text-red-400' : muted}`}>{note}</div>
      )}
    </div>
  )
}
