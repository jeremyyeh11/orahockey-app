'use client'

import { useState, useTransition } from 'react'
import { setAttendance } from '@/app/dashboard/schedule/actions'
import type { MyStatus } from '@/components/EventRow'
import { RsvpButtons } from '@/components/RsvpButtons'
import { OutReason } from '@/components/OutReason'
import { useLateChangeConfirm } from '@/components/LateChangeConfirm'
import { unwrap } from '@/lib/action-result'
import { canPickUpdateLater, type LateWindowEntry } from '@/lib/fines'

/**
 * I'm in / Update later / Out on a Home Next up card — the same RSVP as the schedule.
 * Shows the pick straight away and puts it back if saving fails. `onAccent` styles
 * it for the green featured card. Sits above the card's stretched details link.
 * While the answer is Out, an optional reason box sits under the buttons.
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
  const [isPending, startTransition] = useTransition()
  const { checkLateChange, lateChangeConfirm } = useLateChangeConfirm(now)
  const entry: LateWindowEntry = { respondBy, start, finesEnabled }

  function respond(next: MyStatus) {
    checkLateChange({ kind, entry, from: mine, to: next, alreadyFined }, () => save(next))
  }

  function save(next: MyStatus) {
    const prev = mine
    setMine(next)
    startTransition(async () => {
      try {
        await unwrap(setAttendance(sessionId, kind, next))
      } catch (err) {
        console.error(err)
        setMine(prev)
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
      {mine === 'not_attending' && (
        <OutReason sessionId={sessionId} kind={kind} initial={reason} disabled={isPending} onAccent={onAccent} className="relative z-10 mt-2" />
      )}
      {lateChangeConfirm}
    </>
  )
}
