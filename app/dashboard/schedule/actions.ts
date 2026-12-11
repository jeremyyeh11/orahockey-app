'use server'

import { createClient } from '@/lib/supabase/server'
import { action, requirePlayerId, revalidateTabs } from '@/lib/action-helpers'
import { OUT_REASON_MAX, canPickUpdateLater, type RsvpStatus } from '@/lib/fines'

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

/** Why I'm out (optional, everyone sees it). Only saved while my answer is Out; blank clears it. */
export const setOutReason = action(async (
  sessionId: string,
  sessionType: 'game' | 'training' | 'event',
  reason: string
) => {
  const supabase = createClient()
  const text = reason.trim()
  if (text.length > OUT_REASON_MAX) throw new Error(`Keep the reason under ${OUT_REASON_MAX} characters`)

  const { error } = await supabase
    .from('attendance')
    .update({ reason: text || null })
    .eq('player_id', await requirePlayerId(supabase))
    .eq('session_id', sessionId)
    .eq('session_type', sessionType)
    .eq('status', 'not_attending')

  if (error) throw new Error(error.message)

  revalidateTabs('schedule')
})
