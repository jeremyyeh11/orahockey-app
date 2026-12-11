'use server'

import { createClient } from '@/lib/supabase/server'
import { action, requirePlayerId, revalidateTabs } from '@/lib/action-helpers'
import { OUT_REASON_MAX, attendingNoteLocked, canPickUpdateLater, type RsvpStatus } from '@/lib/fines'

/** Each kind's table and start-time column */
const ENTRY_TABLE = {
  game: { table: 'games', start: 'game_date' },
  training: { table: 'training_sessions', start: 'session_date' },
  event: { table: 'team_events', start: 'event_date' },
} as const

/**
 * My RSVP. Inside the last-minute window (lib/fines.ts inLateWindow) "Update later"
 * can't be picked — only kept by someone already on it. Real time, not the preview
 * date: this guards what's saved. Admins recording others' replies (setPlayerAttendance)
 * aren't limited.
 */
export const setAttendance = action(async (
  sessionId: string,
  sessionType: 'game' | 'training' | 'event',
  status: 'attending' | 'not_attending' | 'maybe'
) => {
  const supabase = createClient()
  const playerId = await requirePlayerId(supabase)

  if (status === 'maybe') {
    const { table, start } = ENTRY_TABLE[sessionType]
    const [{ data: entry, error: entryError }, { data: current, error: currentError }] = await Promise.all([
      supabase.from(table).select(`${start}, respond_by, fines_enabled`).eq('id', sessionId).maybeSingle(),
      supabase
        .from('attendance')
        .select('status')
        .eq('player_id', playerId)
        .eq('session_id', sessionId)
        .eq('session_type', sessionType)
        .maybeSingle(),
    ])
    if (entryError) throw new Error(entryError.message)
    if (currentError) throw new Error(currentError.message)
    const row = entry as Record<string, string | boolean | null> | null
    if (
      row &&
      !canPickUpdateLater(
        { respondBy: row.respond_by as string | null, start: row[start] as string | null, finesEnabled: row.fines_enabled as boolean | null },
        (current?.status ?? null) as RsvpStatus | null,
        new Date()
      )
    ) {
      throw new Error("Too close to the start to pick Update later — pick I'm in or Out.")
    }
  }

  const { error } = await supabase.from('attendance').upsert(
    {
      player_id: playerId,
      session_id: sessionId,
      session_type: sessionType,
      status,
      responded_at: new Date().toISOString(),
    },
    { onConflict: 'player_id,session_id,session_type' }
  )

  if (error) throw new Error(error.message)

  revalidateTabs('schedule', 'home', 'team')
})

/**
 * My note on my current answer (optional, everyone sees it): why I'm out, or on
 * I'm in something like "15 min late". Saved only while my answer is I'm in or Out
 * (Update later has none); blank clears it. A new or changed I'm in note can't be
 * saved from 24h before the start (attendingNoteLocked; the database checks too,
 * 046), so it can't announce lateness at the last minute. Clearing is always fine,
 * and the Out reason never locks. Real time, not the preview date.
 */
export const setAttendanceNote = action(async (
  sessionId: string,
  sessionType: 'game' | 'training' | 'event',
  note: string
) => {
  const supabase = createClient()
  const text = note.trim()
  if (text.length > OUT_REASON_MAX) throw new Error(`Keep the note under ${OUT_REASON_MAX} characters`)
  const playerId = await requirePlayerId(supabase)

  const { data: current, error: currentError } = await supabase
    .from('attendance')
    .select('status, reason')
    .eq('player_id', playerId)
    .eq('session_id', sessionId)
    .eq('session_type', sessionType)
    .maybeSingle()
  if (currentError) throw new Error(currentError.message)
  const status = current?.status as RsvpStatus | undefined
  if (status !== 'attending' && status !== 'not_attending') return

  if (status === 'attending' && text && text !== (current?.reason ?? '')) {
    const { table, start } = ENTRY_TABLE[sessionType]
    const { data: entry, error: entryError } = await supabase.from(table).select(start).eq('id', sessionId).maybeSingle()
    if (entryError) throw new Error(entryError.message)
    const startsAt = (entry as Record<string, string | null> | null)?.[start] ?? null
    if (attendingNoteLocked(startsAt, new Date())) {
      throw new Error('Notes lock 24h before the start — tell the coaching committee instead.')
    }
  }

  const { error } = await supabase
    .from('attendance')
    .update({ reason: text || null })
    .eq('player_id', playerId)
    .eq('session_id', sessionId)
    .eq('session_type', sessionType)
    .eq('status', status)

  if (error) throw new Error(error.message)

  revalidateTabs('schedule', 'home')
})
