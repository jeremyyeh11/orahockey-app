'use client'

import { useState, useTransition } from 'react'
import { setAttendance } from '@/app/dashboard/schedule/actions'
import type { MyStatus } from '@/components/EventRow'
import { RsvpButtons } from '@/components/RsvpButtons'
import { AttendanceNote } from '@/components/AttendanceNote'
import { useLateChangeConfirm } from '@/components/LateChangeConfirm'
import { unwrap } from '@/lib/action-result'
import { canPickUpdateLater, type LateWindowEntry } from '@/lib/fines'

/**
 * I'm in / Update later / Out on a Home Next up card — the same RSVP as the schedule.
 * Shows the pick straight away and puts it back if saving fails. `onAccent` styles
 * it for the green featured card. Sits above the card's stretched details link.
 * While the answer is I'm in or Out, an optional note sits under the buttons
 * (AttendanceNote; the I'm in note locks 24h before the start). `reason` is the
 * saved note of the saved answer (`status`): a new answer starts with none.
 * Inside the last-minute window Update later is greyed out, and backing out of
 * I'm in asks first (LateChangeConfirm). Home doesn't load fines, so it can't tell
 * if you're already fined for the entry: `alreadyFined` stays false here.
 */
export default function HomeRsvp({
  sessionId,
  kind,
  status,
  reason,
  onAccent,
  respondBy,
  start,
  finesEnabled,
  now,
  alreadyFined = false,
}: {
  sessionId: string
  kind: 'game' | 'training' | 'event'
  status: MyStatus | null
  reason: string | null
  onAccent: boolean
  respondBy: string | null
  /** When it starts (ISO) */
  start: string
  finesEnabled: boolean
  /** The page's "now" (ISO, getNow() — honours the admin preview date) */
  now: string
  alreadyFined?: boolean
}) {
  const [mine, setMine] = useState<MyStatus | null>(status)
  // The answer `reason` belongs to; null once I change it (the database clears it)
  const [noteFor, setNoteFor] = useState<MyStatus | null>(status)
  const [isPending, startTransition] = useTransition()
  const { checkLateChange, lateChangeConfirm } = useLateChangeConfirm(now)
  const entry: LateWindowEntry = { respondBy, start, finesEnabled }

  function respond(next: MyStatus) {
    checkLateChange({ kind, entry, from: mine, to: next, alreadyFined }, () => save(next))
  }

  function save(next: MyStatus) {
    const prev = mine
    const prevNoteFor = noteFor
    setMine(next)
    if (next !== prev) setNoteFor(null)
    startTransition(async () => {
      try {
        await unwrap(setAttendance(sessionId, kind, next))
      } catch (err) {
        console.error(err)
        setMine(prev)
        setNoteFor(prevNoteFor)
      }
    })
  }

  return (
    <>
      <RsvpButtons
        value={mine}
        onPick={respond}
        disabled={isPending}
        updateLaterDisabled={!canPickUpdateLater(entry, mine, new Date(now))}
        onAccent={onAccent}
        className="liga-home-rsvp relative z-10 mt-4"
      />
      {(mine === 'attending' || mine === 'not_attending') && (
        <AttendanceNote
          key={`${mine}-${noteFor === mine ? reason ?? '' : ''}`}
          sessionId={sessionId}
          kind={kind}
          status={mine}
          start={start}
          now={now}
          initial={noteFor === mine ? reason : null}
          disabled={isPending}
          onAccent={onAccent}
          className="relative z-10 mt-2"
        />
      )}
      {lateChangeConfirm}
    </>
  )
}
