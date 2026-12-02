import { createClient } from '@/lib/supabase/server'
import { getRequestUser } from '@/lib/supabase/request-user'
import { cookies } from 'next/headers'
import { RELEASES } from '@/lib/whats-new'

type PreviewOnboarding = { tourDone: boolean; seenRelease: string | null }

/** Only the deployed production environment may acknowledge releases in Supabase. */
export function usesProductionOnboarding() {
  return process.env.VERCEL_ENV === 'production'
}

function previewCookieName(playerId: string, field: 'tour' | 'release') {
  return `ora-preview-onboarding-${field}-${playerId}`
}

function previewOnboarding(playerId: string): PreviewOnboarding {
  const cookieStore = cookies()
  return {
    tourDone: cookieStore.get(previewCookieName(playerId, 'tour'))?.value === '1',
    seenRelease: cookieStore.get(previewCookieName(playerId, 'release'))?.value ?? null,
  }
}

/** Preview and local acknowledgments stay on this host and signed-in player's browser. */
export function savePreviewOnboarding(playerId: string, state: Partial<PreviewOnboarding>) {
  const cookieStore = cookies()
  const options = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.VERCEL_ENV === 'preview',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  }
  // Independent cookies keep a tour save from overwriting a release dismissal in another tab.
  if (state.tourDone) cookieStore.set(previewCookieName(playerId, 'tour'), '1', options)
  if (state.seenRelease) cookieStore.set(previewCookieName(playerId, 'release'), state.seenRelease, options)
}

/**
 * The signed-in player's tour / What's new state (player_onboarding, 045).
 * `isNew`: no row yet, a new account, so the app shows the tour. Null when
 * the account has no player record (nothing to show).
 */
export type OnboardingState = { isNew: boolean; tourDone: boolean; seenRelease: string | null }

export async function getOnboarding(): Promise<OnboardingState | null> {
  const user = await getRequestUser()
  if (!user) return null
  const supabase = createClient()
  const { data: me } = await supabase.from('players').select('id').eq('auth_user_id', user.id).maybeSingle()
  if (!me) return null
  const { data, error } = await supabase
    .from('player_onboarding')
    .select('tour_done_at, seen_release')
    .eq('player_id', me.id)
    .maybeSingle()
  // Table missing or unreadable: show nothing rather than a tour on every load
  if (error) return null
  const state = { isNew: !data, tourDone: !!data?.tour_done_at, seenRelease: data?.seen_release ?? null }
  if (usesProductionOnboarding()) return state
  const preview = previewOnboarding(me.id)
  // A preview cookie from an older visit must not move a production acknowledgment backwards.
  const previewIndex = RELEASES.findIndex((release) => release.id === preview.seenRelease)
  const savedIndex = RELEASES.findIndex((release) => release.id === state.seenRelease)
  return {
    isNew: state.isNew && !preview.tourDone,
    tourDone: state.tourDone || preview.tourDone,
    seenRelease: previewIndex >= 0 && (savedIndex < 0 || previewIndex < savedIndex) ? preview.seenRelease : state.seenRelease,
  }
}
