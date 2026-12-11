'use client'

import { useId, useState } from 'react'
import { setPlayerAttendance } from '@/app/admin/schedule/actions'
import { unwrap } from '@/lib/action-result'
import { OUT_REASON_MAX, RSVP_LABEL } from '@/lib/fines'
import type { EventKind } from '@/lib/event-status'
import type { AttendanceRow, PlayerLite } from './EventDetailModal'
import { FormButtons, FormError, inputCls, labelCls } from './form'

/**
 * Inline admin form beneath the response-chasing button. A note goes with I'm in
 * or Out (as players leave one); a different answer starts it empty, as the
 * database clears it. The database rejects a new I'm in note from 24h before the
 * start for admins too (046) — that error shows here.
 */
export function AttendanceEditor({ sessionId, kind, roster, attendance, onSaved }: {
  sessionId: string
  kind: EventKind
  roster: PlayerLite[]
  attendance: AttendanceRow[]
  onSaved: (row: AttendanceRow) => void
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [playerId, setPlayerId] = useState('')
  const [status, setStatus] = useState<AttendanceRow['status'] | ''>('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [pending, setPending] = useState(false)
  const players = new Map(roster.map((p) => [p.id, p]))
  for (const row of attendance) {
    if (!players.has(row.player_id)) players.set(row.player_id, { id: row.player_id, ...row.player })
  }
  const options = Array.from(players.values()).sort((a, b) => a.full_name.localeCompare(b.full_name))

  function selectPlayer(value: string) {
    setPlayerId(value)
    const current = attendance.find((a) => a.player_id === value)
    setStatus(current?.status ?? '')
    setReason(current?.reason ?? '')
    setError(null)
  }

  /** The saved note belongs to the saved answer: another answer starts empty */
  function pickStatus(value: AttendanceRow['status'] | '') {
    setStatus(value)
    const current = attendance.find((a) => a.player_id === playerId)
    setReason(current && current.status === value ? current.reason ?? '' : '')
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!playerId || !status || pending) return
    setError(null)
    setPending(true)
    try {
      const row = await unwrap(setPlayerAttendance(sessionId, kind, playerId, status, reason))
      onSaved(row as unknown as AttendanceRow)
      setOpen(false)
      setSaved(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save attendance.')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="liga-attendance-editor mb-3">
      {!open && (
        <button type="button" onClick={() => { selectPlayer(''); setSaved(false); setOpen(true) }}
          className="liga-button liga-button-secondary w-full rounded-lg border border-surface-border px-3 py-2.5 text-xs font-medium text-slate-300 transition hover:bg-slate-700">
          Edit attendance for player
        </button>
      )}
      {saved && <p role="status" className="liga-meta mt-1 text-xs text-slate-400">Attendance saved</p>}
      {open && (
        <form onSubmit={submit} className="space-y-3 rounded-lg border border-surface-border p-3">
          <div>
            <label htmlFor={`${id}-player`} className={labelCls}>Select player</label>
            <select id={`${id}-player`} value={playerId} onChange={(e) => selectPlayer(e.target.value)} required disabled={pending} className={inputCls}>
              <option value="">Select player</option>
              {options.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-status`} className={labelCls}>Attendance</label>
            <select id={`${id}-status`} value={status} onChange={(e) => pickStatus(e.target.value as AttendanceRow['status'] | '')} required disabled={pending || !playerId} className={inputCls}>
              <option value="">Select response</option>
              {(['attending', 'maybe', 'not_attending'] as const).map((value) => <option key={value} value={value}>{RSVP_LABEL[value]}</option>)}
            </select>
          </div>
          {(status === 'attending' || status === 'not_attending') && (
            <div>
              <label htmlFor={`${id}-reason`} className={labelCls}>{status === 'attending' ? 'Note (optional)' : 'Reason (optional)'}</label>
              <input id={`${id}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} disabled={pending} maxLength={OUT_REASON_MAX} className={inputCls} />
            </div>
          )}
          <FormError error={error} />
          <FormButtons onCancel={() => { if (!pending) setOpen(false) }} isPending={pending} disabled={!playerId || !status} label="Confirm" />
        </form>
      )}
    </div>
  )
}
