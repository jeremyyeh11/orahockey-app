const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const root = path.resolve(__dirname, '..')
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')

const HOUR = 60 * 60 * 1000
const iso = (offsetMs) => new Date(Date.now() + offsetMs).toISOString()

/** setAttendance with a fake Supabase client: the entry row and my current answer */
function rsvpAction({ entry, current = null }) {
  const writes = []
  const reads = []
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'auth-1' } } }) },
    from(table) {
      const query = {
        select(cols) { reads.push({ table, cols }); return query },
        eq() { return query },
        async single() { return { data: { id: 'player-1' }, error: null } },
        async maybeSingle() {
          if (table === 'attendance') return { data: current ? { status: current } : null, error: null }
          return { data: entry, error: null }
        },
        upsert(value, options) { writes.push({ table, value, options }); return Promise.resolve({ error: null }) },
      }
      return query
    },
  }
  const cache = new Map()
  function load(file) {
    if (cache.has(file)) return cache.get(file)
    const { outputText } = ts.transpileModule(read(file), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
    })
    const mod = { exports: {} }
    const req = (name) => {
      if (name === '@/lib/supabase/server') return { createClient: () => client }
      if (name === 'next/cache') return { revalidatePath: () => {} }
      if (name.startsWith('@/')) return load(`${name.slice(2)}.ts`)
      throw new Error(`Unexpected import ${name}`)
    }
    new Function('require', 'module', 'exports', outputText)(req, mod, mod.exports)
    cache.set(file, mod.exports)
    return mod.exports
  }
  return { setAttendance: load('app/dashboard/schedule/actions.ts').setAttendance, writes, reads }
}

// Respond-by long gone, starts in 2h, fines on: inside the last-minute window
const inWindow = { game_date: iso(2 * HOUR), respond_by: iso(-48 * HOUR), fines_enabled: true }

test('setAttendance: Update later can’t be picked inside the last-minute window', async () => {
  for (const current of [null, 'attending', 'not_attending']) {
    const { setAttendance, writes } = rsvpAction({ entry: inWindow, current })
    const result = await setAttendance('game-1', 'game', 'maybe')
    assert.equal(result.actionError, "Too close to the start to pick Update later — pick I'm in or Out.", `from ${current}`)
    assert.equal(writes.length, 0)
  }
})

test('setAttendance: Update later is kept by someone on it, and free outside the window or with fines off', async () => {
  for (const [label, entry, current] of [
    ['already on Update later', inWindow, 'maybe'],
    ['before the decide-by', { game_date: iso(72 * HOUR), respond_by: iso(24 * HOUR), fines_enabled: true }, 'attending'],
    ['fines off', { ...inWindow, fines_enabled: false }, 'attending'],
  ]) {
    const { setAttendance, writes } = rsvpAction({ entry, current })
    const result = await setAttendance('game-1', 'game', 'maybe')
    assert.equal(result?.actionError, undefined, label)
    assert.equal(writes.length, 1, label)
    assert.equal(writes[0].value.status, 'maybe')
    assert.equal(writes[0].options.onConflict, 'player_id,session_id,session_type')
  }
})

test('setAttendance: I’m in and Out save in the window without the check; each kind reads its own table', async () => {
  for (const status of ['attending', 'not_attending']) {
    const { setAttendance, writes, reads } = rsvpAction({ entry: inWindow, current: 'attending' })
    await setAttendance('game-1', 'game', status)
    assert.equal(writes.length, 1)
    assert.ok(!reads.some((r) => r.table === 'games'), 'no entry lookup')
  }
  for (const [kind, table, start] of [['game', 'games', 'game_date'], ['training', 'training_sessions', 'session_date'], ['event', 'team_events', 'event_date']]) {
    const { setAttendance, reads } = rsvpAction({ entry: null })
    await setAttendance('x', kind, 'maybe')
    assert.ok(reads.some((r) => r.table === table && r.cols === `${start}, respond_by, fines_enabled`), kind)
  }
})

test('the three RSVP spots grey out Update later and ask before a late back-out', () => {
  // Shared warning: an in-app Modal (the preview pane suppresses confirm()), driven by warnLateChange
  const confirm = read('components/LateChangeConfirm.tsx')
  assert.match(confirm, /import Modal from '@\/components\/Modal'/)
  assert.match(confirm, /<Modal onClose=\{onKeep\} layer="top">/)
  assert.doesNotMatch(confirm, /window\.confirm|[^\w.]confirm\(/, 'no browser confirm()')
  assert.match(confirm, /warnLateChange\(change\.entry, change\.from, change\.to, liveNow, change\.alreadyFined\)/)
  assert.match(confirm, /Back out this late\?/)
  assert.match(confirm, /fmtMoney\(FINE_AMOUNT\)\} late-change fine/)
  assert.match(confirm, /Keep \{RSVP_LABEL\.attending\}/)
  assert.match(confirm, /Change anyway/)
  assert.match(confirm, /ref=\{keepRef\}/, 'Keep I’m in has the focus')
  assert.match(confirm, /createPortal\(/)

  // RsvpButtons stays stateless: a prop greys out Update later
  const buttons = read('components/RsvpButtons.tsx')
  assert.match(buttons, /updateLaterDisabled\?: boolean/)
  assert.match(buttons, /const closed = choice === 'maybe' && updateLaterDisabled/)
  assert.match(buttons, /disabled=\{disabled \|\| closed\}/)
  assert.match(buttons, /title=\{closed \? UPDATE_LATER_CLOSED : undefined\}/)

  const spots = {
    'components/HomeRsvp.tsx': /updateLaterDisabled=\{!canPickUpdateLater\(entry, mine, new Date\(now\)\)\}/,
    'components/ScheduleClient.tsx': /updateLaterDisabled=\{!canPickUpdateLater\(eventLateWindow\(item\), mine, new Date\(now\)\)\}/,
    'components/EventDetailModal.tsx': /const updateLaterClosed = !canPickUpdateLater\(lateEntry, localMyStatus, new Date\(now\)\)[\s\S]*disabled=\{respondingId === sessionId \|\| \(status === 'maybe' && updateLaterClosed\)\}/,
  }
  for (const [file, greyedOut] of Object.entries(spots)) {
    const src = read(file)
    assert.match(src, greyedOut, `${file} greys out Update later`)
    assert.match(src, /const \{ checkLateChange, lateChangeConfirm \} = useLateChangeConfirm\(now\)/, `${file} uses the shared warning`)
    assert.match(src, /checkLateChange\(/, `${file} checks before saving`)
    assert.match(src, /\{lateChangeConfirm\}/, `${file} renders the warning`)
    assert.doesNotMatch(src, /new Date\(\)/, `${file} uses the page's now (preview date), not the clock`)
  }
  // Already fined: from the per-player fines where they're loaded; Home doesn't load fines
  assert.match(read('components/ScheduleClient.tsx'), /const alreadyFined = \(item: EventItem\) => !!fined\[eventKey\(item\)\]\?\.\[myPlayerId\]\?\.length/)
  assert.match(read('components/EventDetailModal.tsx'), /const alreadyFined = !!fined\?\.\[myPlayerId\]\?\.length/)
  assert.match(read('components/HomeView.tsx'), /<HomeRsvp[\s\S]*?respondBy=\{next\.respondBy\}\s+start=\{next\.when\}\s+finesEnabled=\{next\.finesEnabled\}\s+now=\{now\.toISOString\(\)\}/)

  // Admins recording others' replies aren't guarded or warned
  assert.doesNotMatch(read('components/AttendanceEditor.tsx'), /LateChangeConfirm|canPickUpdateLater/)
  assert.doesNotMatch(read('app/admin/schedule/actions.ts'), /canPickUpdateLater/)
})

test('setAttendance has the server-side Update later guard', () => {
  const actions = read('app/dashboard/schedule/actions.ts')
  assert.match(actions, /export const setAttendance = action[\s\S]*?if \(status === 'maybe'\)[\s\S]*?canPickUpdateLater\([\s\S]*?new Date\(\)\s*\)[\s\S]*?Too close to the start to pick Update later/)
})

/** setAttendanceNote with a fake Supabase client: my current answer + note, and the entry's start */
function noteAction({ current, start }) {
  const updates = []
  const reads = []
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'auth-1' } } }) },
    from(table) {
      let update = null
      const filters = []
      const query = {
        select(cols) { reads.push({ table, cols }); return query },
        eq(col, value) { filters.push([col, value]); return query },
        update(value) { update = value; return query },
        async single() { return { data: { id: 'player-1' }, error: null } },
        async maybeSingle() {
          if (table === 'attendance') return { data: current, error: null }
          return { data: { game_date: start, session_date: start, event_date: start }, error: null }
        },
        then(resolve) {
          updates.push({ table, value: update, filters })
          resolve({ error: null })
        },
      }
      return query
    },
  }
  const cache = new Map()
  function load(file) {
    if (cache.has(file)) return cache.get(file)
    const { outputText } = ts.transpileModule(read(file), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
    })
    const mod = { exports: {} }
    const req = (name) => {
      if (name === '@/lib/supabase/server') return { createClient: () => client }
      if (name === 'next/cache') return { revalidatePath: () => {} }
      if (name.startsWith('@/')) return load(`${name.slice(2)}.ts`)
      throw new Error(`Unexpected import ${name}`)
    }
    new Function('require', 'module', 'exports', outputText)(req, mod, mod.exports)
    cache.set(file, mod.exports)
    return mod.exports
  }
  return { setAttendanceNote: load('app/dashboard/schedule/actions.ts').setAttendanceNote, updates, reads }
}

const NOTE_LOCKED_ERROR = 'Notes lock 24h before the start — tell the coaching committee instead.'

test('setAttendanceNote: saves an I’m in note before the lock, for my current answer', async () => {
  const { setAttendanceNote, updates, reads } = noteAction({ current: { status: 'attending', reason: null }, start: iso(48 * HOUR) })
  const result = await setAttendanceNote('training-1', 'training', '  15 min late ')
  assert.equal(result?.actionError, undefined)
  assert.equal(updates.length, 1)
  assert.deepEqual(updates[0].value, { reason: '15 min late' })
  assert.deepEqual(updates[0].filters.find(([col]) => col === 'status'), ['status', 'attending'])
  assert.ok(reads.some((r) => r.table === 'training_sessions' && r.cols === 'session_date'), 'reads the start')
})

test('setAttendanceNote: a new or changed I’m in note is rejected within 24h of the start', async () => {
  for (const saved of [null, 'Leaving at 9']) {
    const { setAttendanceNote, updates } = noteAction({ current: { status: 'attending', reason: saved }, start: iso(23 * HOUR) })
    const result = await setAttendanceNote('game-1', 'game', '15 min late')
    assert.equal(result.actionError, NOTE_LOCKED_ERROR, `saved ${saved}`)
    assert.equal(updates.length, 0)
  }
})

test('setAttendanceNote: within 24h the Out reason still saves, an I’m in note can be cleared, and an unchanged one passes', async () => {
  for (const [label, current, text, reason] of [
    ['Out reason', { status: 'not_attending', reason: null }, 'Work trip', 'Work trip'],
    ['clearing the I’m in note', { status: 'attending', reason: '15 min late' }, '  ', null],
    ['unchanged I’m in note', { status: 'attending', reason: '15 min late' }, '15 min late', '15 min late'],
  ]) {
    const { setAttendanceNote, updates, reads } = noteAction({ current, start: iso(2 * HOUR) })
    const result = await setAttendanceNote('event-1', 'event', text)
    assert.equal(result?.actionError, undefined, label)
    assert.equal(updates.length, 1, label)
    assert.deepEqual(updates[0].value, { reason }, label)
    assert.deepEqual(updates[0].filters.find(([col]) => col === 'status'), ['status', current.status], label)
    assert.ok(!reads.some((r) => r.table === 'team_events'), `${label}: no start lookup`)
  }
})

test('setAttendanceNote: nothing saves on Update later or without an answer', async () => {
  for (const current of [null, { status: 'maybe', reason: null }]) {
    const { setAttendanceNote, updates } = noteAction({ current, start: iso(48 * HOUR) })
    const result = await setAttendanceNote('game-1', 'game', 'Late')
    assert.equal(result?.actionError, undefined)
    assert.equal(updates.length, 0)
  }
})

test('the three RSVP spots show the note box for I’m in and lock it with the page’s now', () => {
  const note = read('components/AttendanceNote.tsx')
  assert.match(note, /const locked = attending && attendingNoteLocked\(start, new Date\(now\)\)/)
  assert.match(note, /export const NOTE_LOCKED = 'Notes lock 24h before the start'/)
  assert.match(note, /placeholder=\{attending \? 'Note, e\.g\. 15 min late \(optional\)' : 'Reason \(optional\)'\}/)
  assert.match(note, /aria-label=\{attending \? "Note for I'm in \(optional\)" : 'Reason for being out \(optional\)'\}/)
  assert.match(note, /if \(locked\) \{[\s\S]*?\{NOTE_LOCKED\}/)
  assert.match(note, /unwrap\(setAttendanceNote\(sessionId, kind, next\)\)/)
  assert.doesNotMatch(note, /new Date\(\)/)

  const spots = {
    'components/HomeRsvp.tsx': /<AttendanceNote[\s\S]*?status=\{mine\}\s+start=\{start\}\s+now=\{now\}/,
    'components/ScheduleClient.tsx': /<AttendanceNote[\s\S]*?status=\{mine\}\s+start=\{item\.date\}\s+now=\{now\}/,
    'components/EventDetailModal.tsx': /<AttendanceNote[\s\S]*?status=\{localMyStatus\}\s+start=\{dateStr\}\s+now=\{now\}/,
  }
  for (const [file, pattern] of Object.entries(spots)) assert.match(read(file), pattern, file)
  // A new answer starts without the old one's note (the database clears it)
  assert.match(read('components/HomeRsvp.tsx'), /initial=\{noteFor === mine \? reason : null\}/)
  assert.match(read('components/EventDetailModal.tsx'), /const myReason = myRow && myRow\.status === localMyStatus \? myRow\.reason : null/)

  // Server side, real time
  assert.match(read('app/dashboard/schedule/actions.ts'), /export const setAttendanceNote = action[\s\S]*?attendingNoteLocked\(startsAt, new Date\(\)\)/)
})
