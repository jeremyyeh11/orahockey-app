// Fines for late replies and last-minute changes — pure rules, no React or
// Supabase, shared by server pages and client forms. Fines are never stored:
// they're derived from each entry's respond-by, the RSVP history
// (attendance_log), poll votes and admin waivers. See 018_fines.sql. The one
// exception is a fine the finemaster adds by hand (manual_fines, 042).
import { fmtDate, toDatetimeLocal } from '@/lib/format'

/** Dollars per fine */
export const FINE_AMOUNT = 5

/**
 * The last-minute window: 24h before the start (from the respond-by, if later).
 * Backing out of I'm in inside it is fined, and "Update later" must be settled
 * before it starts
 */
export const LATE_CHANGE_WINDOW_MS = 24 * 60 * 60 * 1000

const HOUR = 60 * 60 * 1000

export type FineKind = 'game' | 'training' | 'event' | 'poll'

/** What players call each kind in fine wording: "24h before the match" */
export const FINE_KIND_NOUN: Record<FineKind, string> = { game: 'match', training: 'training', event: 'event', poll: 'poll' }
/** What a fine hangs off: a derived entry, or one added by hand (042) */
export type FineItemKind = FineKind | 'manual'
export type FineReason = 'late_reply' | 'late_change' | 'manual'
export type RsvpStatus = 'attending' | 'not_attending' | 'maybe'

/** What players see for each RSVP answer ('maybe' is stored, "Update later" is shown) */
export const RSVP_LABEL: Record<RsvpStatus, string> = { attending: "I'm in", maybe: 'Update later', not_attending: 'Out' }

/** When "Update later" must become I'm in or Out: 24h before the start, or the respond-by if that's later */
export function decideByMs(respondBy: string, start: string) {
  return Math.max(new Date(respondBy).getTime(), new Date(start).getTime() - LATE_CHANGE_WINDOW_MS)
}

/**
 * The reply deadline as it stands for one player: on "Update later" it moves to the
 * decide-by (computeFines), so their countdown shows the time they actually have left.
 */
export function myRespondBy(respondBy: string | null | undefined, start: string | null | undefined, status: string | null | undefined) {
  if (!respondBy) return null
  if (status !== 'maybe' || !start) return respondBy
  return new Date(decideByMs(respondBy, start)).toISOString()
}

// ── Last-minute window ──────────────────────────────────────

/** What the last-minute rules need to know about a game, training or team event */
export type LateWindowEntry = {
  respondBy: string | null | undefined
  start: string | null | undefined
  finesEnabled: boolean | null | undefined
}

/**
 * Inside the last-minute window: from the decide-by (24h before the start, or the
 * respond-by if that's later) until the start, on an entry with fines on. In it,
 * backing out of I'm in is a late change and "Update later" can't be picked.
 */
export function inLateWindow(entry: LateWindowEntry, now: Date) {
  if (!entry.finesEnabled || !entry.respondBy || !entry.start) return false
  const t = now.getTime()
  return t >= decideByMs(entry.respondBy, entry.start) && t < new Date(entry.start).getTime()
}

/** Backing out: from I'm in to Update later or Out — the only change that's fined */
export const isBackingOut = (from: RsvpStatus | null | undefined, to: RsvpStatus) => from === 'attending' && to !== 'attending'

/** "Update later" can be picked outside the window, or kept by someone already on it */
export const canPickUpdateLater = (entry: LateWindowEntry, current: RsvpStatus | null | undefined, now: Date) =>
  current === 'maybe' || !inLateWindow(entry, now)

/**
 * Warn before this change? Backing out inside the window costs a late-change fine,
 * unless the player is already fined for this entry (at most one fine per entry).
 */
export function warnLateChange(
  entry: LateWindowEntry,
  from: RsvpStatus | null | undefined,
  to: RsvpStatus,
  now: Date,
  alreadyFined = false
) {
  return !alreadyFined && isBackingOut(from, to) && inLateWindow(entry, now)
}

/**
 * The I'm in note ("15 min late", attendance.reason, 046) locks 24h before the start,
 * fines or not, so it can't announce lateness at the last minute. Mirrors the
 * attendance_clear_reason trigger. Training lateness is a fine added by hand.
 */
export function attendingNoteLocked(start: string | null | undefined, now: Date) {
  return !!start && now.getTime() >= new Date(start).getTime() - LATE_CHANGE_WINDOW_MS
}

/** Longest "why I'm out" / I'm in note (attendance.reason, 033 / 046) */
export const OUT_REASON_MAX = 200

// ── Respond-by ──────────────────────────────────────────────

/** 'YYYY-MM-DD' of an instant, in Singapore */
const sgYmd = (iso: string) => toDatetimeLocal(iso).slice(0, 10)
/** ISO weekday (Mon 1 … Sun 7) of a 'YYYY-MM-DD' */
const isoWeekday = (ymd: string) => new Date(`${ymd}T00:00:00Z`).getUTCDay() || 7
function addDays(ymd: string, days: number) {
  const d = new Date(`${ymd}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
/** 23:59:59 Singapore time on that day */
const endOfSgDay = (ymd: string) => new Date(`${ymd}T23:59:59+08:00`).toISOString()

/**
 * The club's default reply deadline (Singapore time):
 *  - weekend (Sat/Sun) game or training → the Thursday before, 23:59
 *  - weekday training                   → the Sunday before, 23:59
 *  - weekday game                       → 72 hours before the start
 *  - team event / poll                  → 72 hours after posting, but no later
 *                                         than the start (event) or close (poll)
 * Mirrored by the backfill in 018_fines.sql.
 */
export function defaultRespondBy(
  kind: FineKind,
  { start, postedAt, closesAt }: { start?: string | null; postedAt: Date; closesAt?: string | null }
): string | null {
  if (kind === 'event' || kind === 'poll') {
    const cap = kind === 'event' ? start : closesAt
    const due = postedAt.getTime() + 72 * HOUR
    return new Date(cap ? Math.min(due, new Date(cap).getTime()) : due).toISOString()
  }
  if (!start) return null
  const day = sgYmd(start)
  const weekday = isoWeekday(day)
  if (weekday >= 6) return endOfSgDay(addDays(day, 4 - weekday))
  if (kind === 'training') return endOfSgDay(addDays(day, -weekday))
  return new Date(new Date(start).getTime() - 72 * HOUR).toISOString()
}

/**
 * Fines on for a new entry? Team events start off (casual by default). Anything
 * posted after its own deadline is fine-free ("no fines for late-added events").
 */
export function defaultFinesEnabled(kind: FineKind, respondBy: string | null, postedAt: Date) {
  if (kind === 'event' || !respondBy) return false
  return new Date(respondBy).getTime() > postedAt.getTime()
}

// ── Fines ───────────────────────────────────────────────────

/** A game, training, team event or poll that can carry fines */
export type FineEntry = {
  kind: FineKind
  id: string
  title: string
  /** Start time — null for polls */
  start: string | null
  respondBy: string | null
  finesEnabled: boolean
  /** Players expected to reply: the active squad (polls: those with an app account) */
  expected: string[]
  /**
   * When an admin cancelled / postponed it (040). Fines issued by then stay;
   * anything that would fall due after it is never issued.
   */
  cancelledAt?: string | null
}

/** One attendance_log row */
export type RsvpChange = {
  player_id: string
  session_id: string
  session_type: 'game' | 'training' | 'event'
  status: RsvpStatus
  previous_status: RsvpStatus | null
  changed_at: string
  /** auth user who made the change */
  changed_by: string | null
}

export type PollVote = { poll_id: string; player_id: string; voted_at: string }

export type FineWaiver = { player_id: string; item_type: FineItemKind; item_id: string; reason: FineReason; note?: string | null }
export type FinePayment = { player_id: string; item_type: FineItemKind; item_id: string; reason: FineReason; paid_at: string }
/** A derived fine deleted as charged by mistake (fine_deletions, 044) — never listed again */
export type FineDeletion = { player_id: string; item_type: FineKind; item_id: string; reason: FineReason }

/** One manual_fines row: added by the finemaster with its own reason, amount and the date it was incurred */
export type ManualFine = { id: string; player_id: string; reason: string; amount_cents: number; fined_at: string }

/**
 * When a fine added by hand was incurred, from the Add fine date ('YYYY-MM-DD',
 * Singapore): null for today (stamped now), otherwise noon that day. Backdating
 * only — a future date is rejected.
 */
export function finedAtFromDate(ymd: string, now: Date): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd) || Number.isNaN(Date.parse(`${ymd}T00:00:00Z`))) throw new Error('Pick the date the fine was incurred.')
  const today = sgYmd(now.toISOString())
  if (ymd > today) throw new Error("The date can't be in the future.")
  return ymd === today ? null : new Date(`${ymd}T12:00:00+08:00`).toISOString()
}

/** Today's 'YYYY-MM-DD' in Singapore — the Add fine date's default and latest */
export const sgToday = (now: Date) => sgYmd(now.toISOString())

/**
 * Common reasons the Finemaster fines for: buttons under Add fine's Reason that
 * fill in starter text to edit, not a fixed list
 */
export const PRESET_FINE_REASONS = ['Late reply', 'Late change', 'Late arrival', 'No-show', 'Forgot kit'] as const

/**
 * Starter text for a reason, worded like the automatic fines' headings so the
 * list reads the same whoever issued it: 'Late arrival · Training · Tue 24 Nov'.
 * Training is the usual case; the Finemaster edits it to Match or Event.
 */
export function presetFineReason(what: string, ymd: string, at = 'Training') {
  return `${what} · ${at} · ${fmtDate(`${ymd}T12:00:00+08:00`)}`
}

export type Fine = {
  playerId: string
  kind: FineItemKind
  itemId: string
  /** The entry it's for — or, added by hand, the finemaster's reason */
  title: string
  reason: FineReason
  /** Dollars: FINE_AMOUNT, or whatever the finemaster set */
  amount: number
  /** When the fine happened: the deadline passing (late reply) or the change (late change) */
  at: string
  /** Late reply: when they did reply (null = never) */
  repliedAt?: string | null
  /** Late reply: still on "Update later" when a final answer was due (`at`) */
  undecided?: boolean
  /** Late change: what changed */
  from?: RsvpStatus
  to?: RsvpStatus
  /** Excused by an admin (with their reason) — costs nothing */
  waived: boolean
  waiveNote?: string | null
  /** Marked paid by an admin */
  paid: boolean
  paidAt?: string | null
}

/** '$5', '$2.20' */
export const fmtMoney = (dollars: number) => `$${Number.isInteger(dollars) ? dollars : dollars.toFixed(2)}`

/** Cents from an amount keyed as digits only, the last two being cents: '220' → 220 ($2.20) */
export const centsFromDigits = (digits: string) => Number(digits.replace(/\D/g, '').slice(0, 7) || '0')

/** Neither paid nor waived */
export const isOutstanding = (f: Pick<Fine, 'waived' | 'paid'>) => !f.waived && !f.paid

export const fineKey = (f: { playerId: string; kind: FineItemKind; itemId: string; reason: FineReason }) =>
  `${f.playerId}|${f.kind}|${f.itemId}|${f.reason}`

/**
 * Every fine as of `now` — at most one per player per entry:
 *  - late reply: an expected player's first reply (RSVP or poll vote) came after
 *    the respond-by, or never came — once the respond-by has passed
 *  - still on "Update later" (also a late reply): "Update later" isn't a final
 *    answer, so a player on it when the respond-by passes gets until 24h before
 *    the start to say I'm in or Out. Anyone still on it then is fined — including
 *    anyone who switched to it after the respond-by. If the respond-by is already
 *    inside those 24h, there's no extra time.
 *  - late change: a player backed out of I'm in themselves (to Out or Update later)
 *    in the last-minute window — from the decide-by (24h before the start, or the
 *    respond-by if later) until the start — at their last such change. Back on I'm
 *    in by the start clears it, so it shows only while they're out. Other changes
 *    (Out → I'm in, Update later → Out…) never count. The coaching committee can't
 *    be seen from here, so admins waive the ones who told them.
 * Entries with fines off or no respond-by never fine. Fines added by hand
 * (`manual`) are passed through with their own reason and amount. Deleted fines
 * (`deletions`, 044) are left out; they still count as issued, so a deleted
 * late reply doesn't turn into a late change. A cancelled / postponed
 * entry keeps the fines issued before `cancelledAt` and issues none after it.
 * `authIdOf` maps a player
 * to their auth user, so changes someone else made aren't held against them.
 */
export function computeFines({
  entries,
  changes,
  votes,
  waivers,
  payments = [],
  manual = [],
  deletions = [],
  authIdOf,
  now,
}: {
  entries: FineEntry[]
  changes: RsvpChange[]
  votes: PollVote[]
  waivers: FineWaiver[]
  payments?: FinePayment[]
  manual?: ManualFine[]
  deletions?: FineDeletion[]
  authIdOf: (playerId: string) => string | null
  now: Date
}): Fine[] {
  const keyOf = (r: { player_id: string; item_type: FineItemKind; item_id: string; reason: FineReason }) =>
    fineKey({ playerId: r.player_id, kind: r.item_type, itemId: r.item_id, reason: r.reason })
  const waived = new Map(waivers.map((w) => [keyOf(w), w.note ?? null]))
  const paid = new Map(payments.map((p) => [keyOf(p), p.paid_at]))
  const deleted = new Set(deletions.map(keyOf))
  const nowMs = now.getTime()
  const ms = (iso: string) => new Date(iso).getTime()

  const firstReply = new Map<string, string>()
  const remember = (key: string, at: string) => {
    const prev = firstReply.get(key)
    if (!prev || ms(at) < ms(prev)) firstReply.set(key, at)
  }
  for (const c of changes) remember(`${c.session_type}|${c.session_id}|${c.player_id}`, c.changed_at)
  for (const v of votes) remember(`poll|${v.poll_id}|${v.player_id}`, v.voted_at)

  // Each session's RSVP history, oldest first
  const changesBySession = new Map<string, RsvpChange[]>()
  for (const c of [...changes].sort((a, b) => ms(a.changed_at) - ms(b.changed_at))) {
    const key = `${c.session_type}|${c.session_id}`
    changesBySession.set(key, [...(changesBySession.get(key) ?? []), c])
  }
  /** A player's answer as it stood at `atMs` (null = no reply yet) */
  const statusAt = (history: RsvpChange[], playerId: string, atMs: number) => {
    let status: RsvpStatus | null = null
    for (const c of history) {
      if (ms(c.changed_at) > atMs) break
      if (c.player_id === playerId) status = c.status
    }
    return status
  }

  const fines: Fine[] = []
  const add = (f: Omit<Fine, 'amount' | 'waived' | 'waiveNote' | 'paid' | 'paidAt'> & { amount?: number }) => {
    const key = fineKey(f)
    if (deleted.has(key)) return
    fines.push({ amount: FINE_AMOUNT, ...f, waived: waived.has(key), waiveNote: waived.get(key) ?? null, paid: paid.has(key), paidAt: paid.get(key) ?? null })
  }

  for (const e of entries) {
    if (!e.finesEnabled || !e.respondBy) continue
    // Fines are issued up to now — or up to the cancellation, if it was called off
    const untilMs = e.cancelledAt ? Math.min(nowMs, ms(e.cancelledAt)) : nowMs
    const dueMs = ms(e.respondBy)
    const history = changesBySession.get(`${e.kind}|${e.id}`) ?? []
    const startMs = e.kind === 'poll' || !e.start ? null : ms(e.start)
    // "Update later" must turn into I'm in or Out by 24h before the start (or the respond-by, if later)
    const decideAtMs = startMs === null || !e.start ? null : decideByMs(e.respondBy, e.start)
    const fined = new Set<string>()

    for (const playerId of dueMs <= untilMs ? e.expected : []) {
      const replied = firstReply.get(`${e.kind}|${e.id}|${playerId}`) ?? null
      if (!replied || ms(replied) > dueMs) {
        fined.add(playerId)
        add({ playerId, kind: e.kind, itemId: e.id, title: e.title, reason: 'late_reply', at: e.respondBy, repliedAt: replied })
      } else if (decideAtMs !== null && decideAtMs <= untilMs && statusAt(history, playerId, decideAtMs) === 'maybe') {
        fined.add(playerId)
        add({ playerId, kind: e.kind, itemId: e.id, title: e.title, reason: 'late_reply', at: new Date(decideAtMs).toISOString(), repliedAt: replied, undecided: true })
      }
    }

    if (startMs === null) continue
    // Each player's last own back-out in the window (the one that stuck)
    const lastDrop = new Map<string, RsvpChange>()
    for (const c of history) {
      if (
        ms(c.changed_at) <= untilMs &&
        isBackingOut(c.previous_status, c.status) &&
        inLateWindow(e, new Date(c.changed_at)) &&
        c.changed_by !== null &&
        c.changed_by === authIdOf(c.player_id)
      ) lastDrop.set(c.player_id, c)
    }
    // Back on I'm in before the start (or the cancel) clears it; a change at the start is too late
    const settledAtMs = Math.min(startMs - 1, untilMs)
    for (const [playerId, c] of Array.from(lastDrop)) {
      if (fined.has(playerId) || statusAt(history, playerId, settledAtMs) === 'attending') continue
      fined.add(playerId)
      add({ playerId, kind: e.kind, itemId: e.id, title: e.title, reason: 'late_change', at: c.changed_at, from: c.previous_status ?? undefined, to: c.status })
    }
  }

  for (const m of manual) {
    add({ playerId: m.player_id, kind: 'manual', itemId: m.id, title: m.reason, reason: 'manual', at: m.fined_at, amount: m.amount_cents / 100 })
  }

  return fines.sort((a, b) => ms(a.at) - ms(b.at))
}

/** Unwaived fines per entry ('training-<id>', 'poll-<id>') and player — attendance and voter lists mark them */
export function finedBySession(fines: Fine[]) {
  const by: Record<string, Record<string, FineReason[]>> = {}
  for (const f of fines) {
    if (f.waived || f.kind === 'manual') continue
    const forEntry = (by[`${f.kind}-${f.itemId}`] ??= {})
    ;(forEntry[f.playerId] ??= []).push(f.reason)
  }
  return by
}

/** 'YYYY-MM' (Singapore) a fine counts towards */
export const fineMonth = (f: Pick<Fine, 'at'>) => sgYmd(f.at).slice(0, 7)

/**
 * Fines per player, most owed first: `count`/`total` are what's still outstanding
 * (neither paid nor waived); `settled` once every fine is paid or waived.
 */
export function finesByPlayer(fines: Fine[]) {
  const by = new Map<string, Fine[]>()
  for (const f of fines) by.set(f.playerId, [...(by.get(f.playerId) ?? []), f])
  return Array.from(by, ([playerId, list]) => {
    const owed = list.filter(isOutstanding)
    const count = owed.length
    return {
      playerId,
      count,
      total: Math.round(owed.reduce((sum, f) => sum + f.amount, 0) * 100) / 100,
      paid: list.filter((f) => f.paid && !f.waived).length,
      waived: list.filter((f) => f.waived).length,
      settled: count === 0,
      fines: list,
    }
  }).sort((a, b) => b.total - a.total)
}

/** Where a fine's entry lives in the app: the event on the schedule, or the Polls tab (null: added by hand) */
export function fineHref(basePath: '/dashboard' | '/admin', f: { kind: FineItemKind; itemId: string }) {
  if (f.kind === 'manual') return null
  return f.kind === 'poll' ? `${basePath}/polls` : `${basePath}/schedule?event=${f.kind}-${f.itemId}`
}

/** 'YYYY-MM' (Singapore) of an instant — the fines month it falls in */
export const sgMonth = (d: Date) => sgYmd(d.toISOString()).slice(0, 7)

/** 'October 2026' */
export function monthLabel(month: string) {
  const [y, m] = month.split('-').map(Number)
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(y, m - 1, 1))
}

/** The month before / after 'YYYY-MM' */
export function shiftMonth(month: string, by: number) {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + by, 1))
  return d.toISOString().slice(0, 7)
}
