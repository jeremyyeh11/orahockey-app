const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const root = path.resolve(__dirname, '..')

// Load the real .ts/.tsx sources (with @/ imports) without a build step
function load(file, cache = new Map()) {
  const filename = [file, `${file}.ts`, `${file}.tsx`].map((f) => path.resolve(root, f)).find((f) => fs.existsSync(f) && fs.statSync(f).isFile())
  assert.ok(filename, `Cannot resolve ${file}`)
  if (cache.has(filename)) return cache.get(filename).exports
  const mod = { exports: {} }
  cache.set(filename, mod)
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  })
  const req = (s) => (s.startsWith('@/') ? load(s.slice(2), cache) : require(s))
  new Function('require', 'module', 'exports', outputText)(req, mod, mod.exports)
  return mod.exports
}

const { defaultRespondBy, defaultFinesEnabled, computeFines, finesByPlayer, fineMonth, fmtMoney, centsFromDigits, finedAtFromDate, presetFineReason, myRespondBy, FINE_AMOUNT, inLateWindow, isBackingOut, canPickUpdateLater, warnLateChange, attendingNoteLocked } = load('lib/fines.ts')
const sg = (local) => new Date(`${local}+08:00`).toISOString()
const posted = new Date(sg('2026-10-01T10:00:00'))

test('respond-by follows the club rules (Singapore time)', () => {
  // Weekend game/training → Thursday before, 23:59
  assert.equal(defaultRespondBy('training', { start: sg('2026-10-10T09:00:00'), postedAt: posted }), sg('2026-10-08T23:59:59'), 'Sat training → Thu')
  assert.equal(defaultRespondBy('game', { start: sg('2026-10-11T15:00:00'), postedAt: posted }), sg('2026-10-08T23:59:59'), 'Sun game → Thu')
  // Saturday 01:30 SGT is still Friday in UTC — the SG day decides
  assert.equal(defaultRespondBy('training', { start: sg('2026-10-10T01:30:00'), postedAt: posted }), sg('2026-10-08T23:59:59'))
  // Weekday training → Sunday before, 23:59
  assert.equal(defaultRespondBy('training', { start: sg('2026-10-13T20:00:00'), postedAt: posted }), sg('2026-10-11T23:59:59'), 'Tue training → Sun')
  assert.equal(defaultRespondBy('training', { start: sg('2026-10-12T20:00:00'), postedAt: posted }), sg('2026-10-11T23:59:59'), 'Mon training → day before')
  assert.equal(defaultRespondBy('training', { start: sg('2026-10-16T20:00:00'), postedAt: posted }), sg('2026-10-11T23:59:59'), 'Fri training → Sun')
  // Weekday game → 72h before
  assert.equal(defaultRespondBy('game', { start: sg('2026-10-14T20:00:00'), postedAt: posted }), sg('2026-10-11T20:00:00'), 'Wed game → 72h before')
  // Team event / poll → 72h after posting, capped at start / close
  assert.equal(defaultRespondBy('event', { start: sg('2026-10-20T19:00:00'), postedAt: posted }), sg('2026-10-04T10:00:00'))
  assert.equal(defaultRespondBy('event', { start: sg('2026-10-02T19:00:00'), postedAt: posted }), sg('2026-10-02T19:00:00'), 'never after the start')
  assert.equal(defaultRespondBy('poll', { postedAt: posted }), sg('2026-10-04T10:00:00'))
  assert.equal(defaultRespondBy('poll', { postedAt: posted, closesAt: sg('2026-10-02T12:00:00') }), sg('2026-10-02T12:00:00'), 'never after the poll closes')
  assert.equal(defaultRespondBy('game', { start: null, postedAt: posted }), null)
})

test('fines default: on for games/trainings/polls, off for team events and for anything posted after its deadline', () => {
  assert.equal(defaultFinesEnabled('training', sg('2026-10-08T23:59:59'), posted), true)
  assert.equal(defaultFinesEnabled('poll', sg('2026-10-04T10:00:00'), posted), true)
  assert.equal(defaultFinesEnabled('event', sg('2026-10-04T10:00:00'), posted), false)
  assert.equal(defaultFinesEnabled('training', sg('2026-09-30T23:59:59'), posted), false, 'posted after its deadline')
  assert.equal(defaultFinesEnabled('game', null, posted), false)
})

test('late replies: after the deadline or never, only once the deadline has passed', () => {
  const entry = {
    kind: 'training', id: 't1', title: 'Training', start: sg('2026-10-10T09:00:00'), respondBy: sg('2026-10-08T23:59:59'),
    finesEnabled: true, expected: ['onTime', 'late', 'never', 'lateThenEarly'],
  }
  const change = (player_id, changed_at, status = 'attending', previous_status = null) => ({
    player_id, session_id: 't1', session_type: 'training', status, previous_status, changed_at, changed_by: `auth-${player_id}`,
  })
  const changes = [
    change('onTime', sg('2026-10-07T12:00:00')),
    change('late', sg('2026-10-09T08:00:00')),
    change('lateThenEarly', sg('2026-10-08T22:00:00'), 'maybe'),
    change('lateThenEarly', sg('2026-10-09T08:00:00'), 'attending', 'maybe'), // 25h before: not a late change
  ]
  const args = { entries: [entry], changes, votes: [], waivers: [], authIdOf: (p) => `auth-${p}` }

  assert.deepEqual(computeFines({ ...args, now: new Date(sg('2026-10-08T20:00:00')) }), [], 'nothing before the deadline')

  const fines = computeFines({ ...args, now: new Date(sg('2026-10-09T12:00:00')) })
  assert.deepEqual(fines.map((f) => [f.playerId, f.reason, f.repliedAt]), [
    ['late', 'late_reply', sg('2026-10-09T08:00:00')],
    ['never', 'late_reply', null],
  ], 'the first reply counts, so a later change is not a late reply')
  assert.equal(fines[0].at, entry.respondBy, 'a late reply happens when the deadline passes')
  assert.equal(fineMonth(fines[0]), '2026-10')

  const off = computeFines({ ...args, entries: [{ ...entry, finesEnabled: false }], now: new Date(sg('2026-10-12T00:00:00')) })
  assert.deepEqual(off, [], 'fines off = no fines')
  const noDeadline = computeFines({ ...args, entries: [{ ...entry, respondBy: null }], now: new Date(sg('2026-10-12T00:00:00')) })
  assert.deepEqual(noDeadline, [])
})

test('late changes: own back-out within 24h of the start, one per event; waivers keep the row but drop the total', () => {
  const entry = {
    kind: 'game', id: 'g1', title: 'ORA vs X', start: sg('2026-10-10T15:00:00'), respondBy: sg('2026-10-08T23:59:59'),
    finesEnabled: true, expected: ['a', 'b', 'c', 'd'],
  }
  const change = (player_id, changed_at, status, previous_status, changed_by = `auth-${player_id}`) => ({
    player_id, session_id: 'g1', session_type: 'game', status, previous_status, changed_at, changed_by,
  })
  const changes = [
    ...['a', 'b', 'c', 'd'].map((p) => change(p, sg('2026-10-07T10:00:00'), 'attending', null)),
    change('a', sg('2026-10-10T08:00:00'), 'not_attending', 'attending'),
    change('a', sg('2026-10-10T09:00:00'), 'maybe', 'not_attending'),
    change('b', sg('2026-10-09T14:00:00'), 'maybe', 'attending'),
    change('c', sg('2026-10-10T07:00:00'), 'not_attending', 'attending', 'auth-admin'),
    change('d', sg('2026-10-10T16:00:00'), 'not_attending', 'attending'),
  ]
  const fines = computeFines({
    entries: [entry], changes, votes: [],
    waivers: [{ player_id: 'a', item_type: 'game', item_id: 'g1', reason: 'late_change' }],
    authIdOf: (p) => `auth-${p}`,
    now: new Date(sg('2026-10-11T00:00:00')),
  })
  assert.deepEqual(fines.map((f) => [f.playerId, f.reason, f.from, f.to, f.at, f.waived, !!f.undecided]), [
    ['b', 'late_reply', undefined, undefined, sg('2026-10-09T15:00:00'), false, true],
    ['a', 'late_change', 'attending', 'not_attending', sg('2026-10-10T08:00:00'), true, false],
  ], 'b changed 25h before (not a late change, but still on Update later 24h before); c was changed by an admin; d changed after the start')

  const totals = finesByPlayer(fines)
  assert.deepEqual(totals.map((t) => [t.playerId, t.count, t.total]), [['b', 1, FINE_AMOUNT], ['a', 0, 0]], 'waived fines stay listed but cost nothing')
})

test('late changes: only backing out of I\'m in inside the window, the last drop that stuck; coming back clears it', () => {
  // Sat 15:00 game: reply by Thu 23:59, so the window opens Fri 15:00
  const entry = {
    kind: 'game', id: 'g5', title: 'ORA vs Y', start: sg('2026-10-10T15:00:00'), respondBy: sg('2026-10-08T23:59:59'),
    finesEnabled: true, expected: [],
  }
  const change = (player_id, changed_at, status, previous_status = null, changed_by = `auth-${player_id}`) => ({
    player_id, session_id: 'g5', session_type: 'game', status, previous_status, changed_at, changed_by,
  })
  const onTime = sg('2026-10-07T10:00:00')
  const changes = [
    change('inOut', onTime, 'attending'),
    change('inOut', sg('2026-10-10T08:00:00'), 'not_attending', 'attending'),
    change('inLater', onTime, 'attending'),
    change('inLater', sg('2026-10-10T09:00:00'), 'maybe', 'attending'),
    change('outIn', onTime, 'not_attending'),
    change('outIn', sg('2026-10-10T09:00:00'), 'attending', 'not_attending'),
    change('outLaterIn', onTime, 'not_attending'),
    change('outLaterIn', sg('2026-10-09T20:00:00'), 'maybe', 'not_attending'),
    change('outLaterIn', sg('2026-10-10T10:00:00'), 'attending', 'maybe'),
    change('outLaterOut', onTime, 'not_attending'),
    change('outLaterOut', sg('2026-10-09T20:00:00'), 'maybe', 'not_attending'),
    change('outLaterOut', sg('2026-10-10T10:00:00'), 'not_attending', 'maybe'),
    change('comeBack', onTime, 'attending'),
    change('comeBack', sg('2026-10-10T08:00:00'), 'not_attending', 'attending'),
    change('comeBack', sg('2026-10-10T12:00:00'), 'attending', 'not_attending'),
    change('backAtStart', onTime, 'attending'),
    change('backAtStart', sg('2026-10-10T08:00:00'), 'not_attending', 'attending'),
    change('backAtStart', sg('2026-10-10T15:00:00'), 'attending', 'not_attending'), // at the start: too late
    change('outInOut', onTime, 'not_attending'),
    change('outInOut', sg('2026-10-09T18:00:00'), 'attending', 'not_attending'),
    change('outInOut', sg('2026-10-10T11:00:00'), 'not_attending', 'attending'),
    change('inOutInOut', onTime, 'attending'),
    change('inOutInOut', sg('2026-10-09T18:00:00'), 'not_attending', 'attending'),
    change('inOutInOut', sg('2026-10-10T09:00:00'), 'attending', 'not_attending'),
    change('inOutInOut', sg('2026-10-10T11:30:00'), 'maybe', 'attending'),
    change('early', onTime, 'attending'),
    change('early', sg('2026-10-09T14:59:00'), 'not_attending', 'attending'), // just before the decide-by
    change('atStart', onTime, 'attending'),
    change('atStart', sg('2026-10-10T15:00:00'), 'not_attending', 'attending'),
    change('byAdmin', onTime, 'attending'),
    change('byAdmin', sg('2026-10-10T08:00:00'), 'not_attending', 'attending', 'auth-admin'),
    change('lateThenDrop', sg('2026-10-09T08:00:00'), 'attending'), // replied after the respond-by
    change('lateThenDrop', sg('2026-10-10T08:00:00'), 'not_attending', 'attending'),
  ]
  const expected = [...new Set(changes.map((c) => c.player_id))]
  const args = { entries: [{ ...entry, expected }], changes, votes: [], waivers: [], authIdOf: (p) => `auth-${p}` }

  const fines = computeFines({ ...args, now: new Date(sg('2026-10-11T00:00:00')) })
  assert.deepEqual(fines.map((f) => [f.playerId, f.reason, f.from, f.to, f.at]), [
    ['lateThenDrop', 'late_reply', undefined, undefined, entry.respondBy],
    ['inOut', 'late_change', 'attending', 'not_attending', sg('2026-10-10T08:00:00')],
    ['backAtStart', 'late_change', 'attending', 'not_attending', sg('2026-10-10T08:00:00')],
    ['inLater', 'late_change', 'attending', 'maybe', sg('2026-10-10T09:00:00')],
    ['outInOut', 'late_change', 'attending', 'not_attending', sg('2026-10-10T11:00:00')],
    ['inOutInOut', 'late_change', 'attending', 'maybe', sg('2026-10-10T11:30:00')],
  ], 'Out/Update later → anything, back on I\'m in by the start, before the decide-by, at the start, by an admin: no late change; one fine per entry')

  // Derived: the fine shows while they're out and goes once they're back in
  const whileOut = computeFines({ ...args, now: new Date(sg('2026-10-10T10:00:00')) })
  assert.ok(whileOut.some((f) => f.playerId === 'comeBack' && f.reason === 'late_change'), 'comeBack is fined while out')
  assert.ok(!fines.some((f) => f.playerId === 'comeBack'), 'and not once back in')
})

test('late changes: the window opens at the respond-by when that\'s later than 24h before the start', () => {
  const entry = {
    kind: 'game', id: 'g6', title: 'ORA vs Z', start: sg('2026-10-10T15:00:00'), respondBy: sg('2026-10-09T20:00:00'),
    finesEnabled: true, expected: ['dropEarly', 'dropLate'],
  }
  const change = (player_id, changed_at, status, previous_status = null) => ({
    player_id, session_id: 'g6', session_type: 'game', status, previous_status, changed_at, changed_by: `auth-${player_id}`,
  })
  const changes = [
    change('dropEarly', sg('2026-10-08T10:00:00'), 'attending'),
    change('dropEarly', sg('2026-10-09T17:00:00'), 'not_attending', 'attending'), // inside 24h but before the respond-by
    change('dropLate', sg('2026-10-08T10:00:00'), 'attending'),
    change('dropLate', sg('2026-10-09T21:00:00'), 'not_attending', 'attending'),
  ]
  const fines = computeFines({ entries: [entry], changes, votes: [], waivers: [], authIdOf: (p) => `auth-${p}`, now: new Date(sg('2026-10-11T00:00:00')) })
  assert.deepEqual(fines.map((f) => [f.playerId, f.reason, f.at]), [['dropLate', 'late_change', sg('2026-10-09T21:00:00')]])
})

test('late changes on a cancelled entry: a drop before the cancel is kept, one after it is never issued', () => {
  const entry = {
    kind: 'game', id: 'g7', title: 'ORA vs W', start: sg('2026-10-10T15:00:00'), respondBy: sg('2026-10-08T23:59:59'),
    finesEnabled: true, expected: ['drop'],
  }
  const changes = [
    { player_id: 'drop', session_id: 'g7', session_type: 'game', status: 'attending', previous_status: null, changed_at: sg('2026-10-07T10:00:00'), changed_by: 'auth-drop' },
    { player_id: 'drop', session_id: 'g7', session_type: 'game', status: 'not_attending', previous_status: 'attending', changed_at: sg('2026-10-10T08:00:00'), changed_by: 'auth-drop' },
  ]
  const reasons = (cancelledAt) =>
    computeFines({ entries: [{ ...entry, cancelledAt }], changes, votes: [], waivers: [], authIdOf: (p) => `auth-${p}`, now: new Date(sg('2026-10-11T00:00:00')) })
      .map((f) => [f.playerId, f.reason])
  assert.deepEqual(reasons(sg('2026-10-10T09:00:00')), [['drop', 'late_change']], 'dropped before the cancel')
  assert.deepEqual(reasons(sg('2026-10-10T07:00:00')), [], 'dropped after the cancel')
})

test('last-minute window helpers: inLateWindow, isBackingOut, canPickUpdateLater, warnLateChange', () => {
  const entry = { respondBy: sg('2026-10-08T23:59:59'), start: sg('2026-10-10T15:00:00'), finesEnabled: true }
  const at = (local) => new Date(sg(local))
  assert.equal(inLateWindow(entry, at('2026-10-09T14:59:00')), false, 'before the decide-by')
  assert.equal(inLateWindow(entry, at('2026-10-09T15:00:00')), true, 'from the decide-by')
  assert.equal(inLateWindow(entry, at('2026-10-10T14:59:00')), true, 'until the start')
  assert.equal(inLateWindow(entry, at('2026-10-10T15:00:00')), false, 'not at or after the start')
  assert.equal(inLateWindow({ ...entry, finesEnabled: false }, at('2026-10-10T10:00:00')), false, 'fines off')
  assert.equal(inLateWindow({ ...entry, respondBy: null }, at('2026-10-10T10:00:00')), false, 'no respond-by')
  assert.equal(inLateWindow({ ...entry, start: null }, at('2026-10-10T10:00:00')), false, 'no start')
  const lateRespondBy = { ...entry, respondBy: sg('2026-10-09T20:00:00') }
  assert.equal(inLateWindow(lateRespondBy, at('2026-10-09T17:00:00')), false, 'a later respond-by opens it')
  assert.equal(inLateWindow(lateRespondBy, at('2026-10-09T20:00:00')), true)

  assert.equal(isBackingOut('attending', 'not_attending'), true)
  assert.equal(isBackingOut('attending', 'maybe'), true)
  assert.equal(isBackingOut('attending', 'attending'), false)
  assert.equal(isBackingOut('not_attending', 'attending'), false)
  assert.equal(isBackingOut('maybe', 'attending'), false)
  assert.equal(isBackingOut('not_attending', 'maybe'), false)
  assert.equal(isBackingOut('maybe', 'not_attending'), false)
  assert.equal(isBackingOut(null, 'not_attending'), false)

  const inside = at('2026-10-10T10:00:00')
  const outside = at('2026-10-09T10:00:00')
  assert.equal(canPickUpdateLater(entry, 'attending', outside), true, 'outside the window')
  assert.equal(canPickUpdateLater(entry, 'attending', inside), false, 'inside: not from I\'m in')
  assert.equal(canPickUpdateLater(entry, 'not_attending', inside), false, 'nor from Out')
  assert.equal(canPickUpdateLater(entry, null, inside), false, 'nor as a first reply')
  assert.equal(canPickUpdateLater(entry, 'maybe', inside), true, 'kept by someone already on it')
  assert.equal(canPickUpdateLater({ ...entry, finesEnabled: false }, 'attending', inside), true, 'fines off: no window')

  assert.equal(warnLateChange(entry, 'attending', 'not_attending', inside), true)
  assert.equal(warnLateChange(entry, 'attending', 'maybe', inside), true)
  assert.equal(warnLateChange(entry, 'not_attending', 'attending', inside), false, 'coming back is never warned')
  assert.equal(warnLateChange(entry, 'maybe', 'not_attending', inside), false)
  assert.equal(warnLateChange(entry, 'attending', 'not_attending', outside), false, 'outside the window')
  assert.equal(warnLateChange(entry, 'attending', 'not_attending', inside, true), false, 'already fined for this entry')
})

test('Update later: settle on I\'m in or Out by 24h before the start, or be fined — one fine per event at most', () => {
  // Sat 09:00 training: reply by Thu 23:59, Update later settles by Fri 09:00
  const entry = {
    kind: 'training', id: 't2', title: 'Training', start: sg('2026-10-10T09:00:00'), respondBy: sg('2026-10-08T23:59:59'),
    finesEnabled: true, expected: ['settled', 'stuck', 'switched', 'stuckThenIn', 'lateThenLater', 'inOnTime'],
  }
  const change = (player_id, changed_at, status, previous_status = null) => ({
    player_id, session_id: 't2', session_type: 'training', status, previous_status, changed_at, changed_by: `auth-${player_id}`,
  })
  const changes = [
    change('settled', sg('2026-10-07T10:00:00'), 'maybe'),
    change('settled', sg('2026-10-09T08:00:00'), 'not_attending', 'maybe'), // after the deadline, before the 24h cutoff
    change('stuck', sg('2026-10-07T10:00:00'), 'maybe'),
    change('switched', sg('2026-10-07T10:00:00'), 'attending'),
    change('switched', sg('2026-10-09T07:00:00'), 'maybe', 'attending'), // switched after the deadline
    change('stuckThenIn', sg('2026-10-07T10:00:00'), 'maybe'),
    change('stuckThenIn', sg('2026-10-09T20:00:00'), 'attending', 'maybe'), // inside 24h: already fined, no second fine
    change('lateThenLater', sg('2026-10-09T08:00:00'), 'maybe'), // late reply, then still undecided
    change('inOnTime', sg('2026-10-07T10:00:00'), 'attending'),
  ]
  const args = { entries: [entry], changes, votes: [], waivers: [], authIdOf: (p) => `auth-${p}` }

  const beforeCutoff = computeFines({ ...args, now: new Date(sg('2026-10-09T08:30:00')) })
  assert.deepEqual(beforeCutoff.map((f) => f.playerId), ['lateThenLater'], 'Update later is fine until the 24h cutoff')

  const fines = computeFines({ ...args, now: new Date(sg('2026-10-11T00:00:00')) })
  assert.deepEqual(fines.map((f) => [f.playerId, f.reason, f.at, !!f.undecided]), [
    ['lateThenLater', 'late_reply', entry.respondBy, false],
    ['stuck', 'late_reply', sg('2026-10-09T09:00:00'), true],
    ['switched', 'late_reply', sg('2026-10-09T09:00:00'), true],
    ['stuckThenIn', 'late_reply', sg('2026-10-09T09:00:00'), true],
  ])

  // Added late: the deadline is already inside the last 24h, so Update later gets no extra time
  const late = { ...entry, id: 't3', respondBy: sg('2026-10-09T20:00:00'), expected: ['x', 'y'] }
  const lateFines = computeFines({
    ...args,
    entries: [late],
    changes: [
      { ...change('x', sg('2026-10-09T18:00:00'), 'maybe'), session_id: 't3' },
      { ...change('y', sg('2026-10-09T18:00:00'), 'attending'), session_id: 't3' },
    ],
    now: new Date(sg('2026-10-09T21:00:00')),
  })
  assert.deepEqual(lateFines.map((f) => [f.playerId, f.at, !!f.undecided]), [['x', late.respondBy, true]])
})

test('polls: the vote time decides; totals are $5 a fine, most owed first', () => {
  const poll = { kind: 'poll', id: 'p1', title: 'Jersey size', start: null, respondBy: sg('2026-10-04T10:00:00'), finesEnabled: true, expected: ['x', 'y', 'z'] }
  const votes = [
    { poll_id: 'p1', player_id: 'x', voted_at: sg('2026-10-02T10:00:00') },
    { poll_id: 'p1', player_id: 'y', voted_at: sg('2026-10-05T10:00:00') },
  ]
  const training = {
    kind: 'training', id: 't9', title: 'Training', start: sg('2026-10-10T09:00:00'), respondBy: sg('2026-10-08T23:59:59'),
    finesEnabled: true, expected: ['z'],
  }
  const fines = computeFines({ entries: [poll, training], changes: [], votes, waivers: [], authIdOf: () => null, now: new Date(sg('2026-10-20T00:00:00')) })
  assert.deepEqual(fines.map((f) => [f.playerId, f.kind]), [['y', 'poll'], ['z', 'poll'], ['z', 'training']])
  const totals = finesByPlayer(fines)
  assert.deepEqual(totals.map((t) => [t.playerId, t.total]), [['z', 2 * FINE_AMOUNT], ['y', FINE_AMOUNT]])
  assert.equal(FINE_AMOUNT, 5)
})

test('reply-by: a countdown over the deadline — grey while open, amber in the last 24h, red once overdue; nothing without a deadline', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const { RespondBy, fmtCountdown } = load('components/RespondBy.tsx')
  const html = (props) => renderToStaticMarkup(React.createElement(RespondBy, props))
  const text = (props) => html(props).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  const due = sg('2026-10-15T23:59:59')

  const H = 60 * 60 * 1000
  assert.equal(fmtCountdown(20 * 60 * 1000), '20m')
  assert.equal(fmtCountdown(5 * H + 20 * 60 * 1000), '5h 20m')
  assert.equal(fmtCountdown(29 * H), '1d 5h')
  assert.equal(fmtCountdown(9 * 24 * H + 3 * H), '9 days')

  const open = { respondBy: due, finesEnabled: true, now: sg('2026-10-14T18:39:59') }
  assert.match(html(open), /data-state="open"/)
  assert.equal(text(open), '1d 5h left to reply Reply by Thu 15 Oct · 23:59 · $5 fine if late reply')
  const soon = { respondBy: due, finesEnabled: false, now: sg('2026-10-15T18:39:59') }
  assert.match(html(soon), /data-state="soon"[\s\S]*text-amber-300/)
  assert.equal(text(soon), '5h 20m left to reply Reply by Thu 15 Oct · 23:59', 'no fine mentioned when fines are off')
  const overdue = { respondBy: due, finesEnabled: true, now: sg('2026-10-16T02:59:59') }
  assert.match(html(overdue), /text-red-400/)
  assert.equal(text(overdue), 'Reply overdue by 3h 0m Was due Thu 15 Oct · 23:59 · $5 fine')
  assert.equal(html({ respondBy: null, finesEnabled: true, now: due }), '')
})

test('paid and waived fines stop being outstanding; a player is settled once every fine is', () => {
  const entry = { kind: 'poll', id: 'p2', title: 'Poll', start: null, respondBy: sg('2026-10-04T10:00:00'), finesEnabled: true, expected: ['a', 'b'] }
  const fines = computeFines({
    entries: [entry, { ...entry, id: 'p3' }],
    changes: [],
    votes: [],
    waivers: [{ player_id: 'a', item_type: 'poll', item_id: 'p2', reason: 'late_reply', note: "PM'd Ish" }],
    payments: [
      { player_id: 'a', item_type: 'poll', item_id: 'p3', reason: 'late_reply', paid_at: sg('2026-10-30T20:00:00') },
      { player_id: 'b', item_type: 'poll', item_id: 'p3', reason: 'late_reply', paid_at: sg('2026-10-30T20:00:00') },
    ],
    authIdOf: () => null,
    now: new Date(sg('2026-10-20T00:00:00')),
  })
  const a2 = fines.find((f) => f.playerId === 'a' && f.itemId === 'p2')
  assert.equal(a2.waived, true)
  assert.equal(a2.waiveNote, "PM'd Ish")
  assert.equal(fines.find((f) => f.playerId === 'b' && f.itemId === 'p3').paidAt, sg('2026-10-30T20:00:00'))
  const totals = Object.fromEntries(finesByPlayer(fines).map((r) => [r.playerId, [r.count, r.total, r.paid, r.waived, r.settled]]))
  assert.deepEqual(totals.a, [0, 0, 1, 1, true], 'a: one paid, one waived — settled')
  assert.deepEqual(totals.b, [1, FINE_AMOUNT, 1, 0, false], 'b: one paid, one still owed')
})

test('years at ORA: from the first season with a league appearance to the current one', () => {
  const { firstSeasonPlayed, yearsAtClub } = load('lib/stats.ts')
  const seasons = [{ id: 's27', label: '2027' }, { id: 's26', label: '2026' }, { id: 's25', label: '2025' }]
  const games = [
    { id: 'g1', season_id: 's25', result: 'win', game_type: 'exhibition', game_date: '', goals_against: 0 },
    { id: 'g2', season_id: 's26', result: null, game_type: 'regular', game_date: '', goals_against: 0 },
    { id: 'g3', season_id: 's26', result: 'loss', game_type: 'regular', game_date: '', goals_against: 2 },
  ]
  const att = [{ player_id: 'p', session_id: 'g1' }, { player_id: 'p', session_id: 'g2' }, { player_id: 'p', session_id: 'g3' }]
  assert.equal(firstSeasonPlayed('p', games, att, seasons), '2026', 'friendlies and unplayed games do not count')
  assert.equal(firstSeasonPlayed('q', games, att, seasons), null)
  assert.equal(yearsAtClub('2026', '2027'), 2)
  assert.equal(yearsAtClub('2027', '2027'), 1)
  assert.equal(yearsAtClub(null, '2027'), null)
})

test('a cancelled entry keeps the fines issued before the cancel and issues none after it', () => {
  const entry = {
    kind: 'training', id: 't9', title: 'Training', start: sg('2026-10-10T09:00:00'), respondBy: sg('2026-10-08T23:59:59'),
    finesEnabled: true, expected: ['never', 'undecided', 'changer'],
  }
  const change = (player_id, changed_at, status, previous_status = null) => ({
    player_id, session_id: 't9', session_type: 'training', status, previous_status, changed_at, changed_by: `auth-${player_id}`,
  })
  const changes = [
    change('undecided', sg('2026-10-07T12:00:00'), 'maybe'),
    change('changer', sg('2026-10-07T12:00:00'), 'attending'),
    change('changer', sg('2026-10-09T10:00:00'), 'not_attending', 'attending'), // within 24h of the start
  ]
  const args = { changes, votes: [], waivers: [], authIdOf: (p) => `auth-${p}`, now: new Date(sg('2026-10-12T00:00:00')) }
  const reasons = (cancelledAt) =>
    computeFines({ ...args, entries: [{ ...entry, cancelledAt }] }).map((f) => [f.playerId, f.reason])

  assert.deepEqual(reasons(null), [['never', 'late_reply'], ['undecided', 'late_reply'], ['changer', 'late_change']], 'not cancelled: all three')
  assert.deepEqual(reasons(sg('2026-10-08T12:00:00')), [], 'cancelled before the deadline: no fines at all')
  assert.deepEqual(reasons(sg('2026-10-09T08:00:00')), [['never', 'late_reply']], 'after the deadline: the late reply stays, later fines are never issued')
  assert.deepEqual(reasons(sg('2026-10-09T09:30:00')), [['never', 'late_reply'], ['undecided', 'late_reply']], 'the 24h "Update later" check had passed too')
})

test('fines added by hand keep their own reason and amount, and can be waived or paid', () => {
  const manual = [
    { id: 'm1', player_id: 'a', reason: 'Forgot the team kit', amount_cents: 220, fined_at: sg('2026-10-05T20:00:00') },
    { id: 'm2', player_id: 'a', reason: 'Late to warm-up', amount_cents: 1000, fined_at: sg('2026-10-06T20:00:00') },
    { id: 'm3', player_id: 'b', reason: 'Yellow card', amount_cents: 500, fined_at: sg('2026-10-06T21:00:00') },
  ]
  const fines = computeFines({
    entries: [],
    changes: [],
    votes: [],
    waivers: [{ player_id: 'b', item_type: 'manual', item_id: 'm3', reason: 'manual', note: 'Ref was wrong' }],
    payments: [{ player_id: 'a', item_type: 'manual', item_id: 'm2', reason: 'manual', paid_at: sg('2026-10-07T10:00:00') }],
    manual,
    authIdOf: () => null,
    now: new Date(sg('2026-10-12T00:00:00')),
  })
  assert.deepEqual(fines.map((f) => [f.itemId, f.kind, f.reason, f.title, f.amount]), [
    ['m1', 'manual', 'manual', 'Forgot the team kit', 2.2],
    ['m2', 'manual', 'manual', 'Late to warm-up', 10],
    ['m3', 'manual', 'manual', 'Yellow card', 5],
  ])
  assert.equal(fineMonth(fines[0]), '2026-10')
  const totals = Object.fromEntries(finesByPlayer(fines).map((r) => [r.playerId, [r.count, r.total, r.settled]]))
  assert.deepEqual(totals.a, [1, 2.2, false], 'only the unpaid one counts')
  assert.deepEqual(totals.b, [0, 0, true], 'waived costs nothing')
})

test('a deleted fine is never listed, and a deleted late reply does not turn into a late change', () => {
  const entry = {
    kind: 'training', id: 't1', title: 'Training', start: sg('2026-10-10T09:00:00'), respondBy: sg('2026-10-08T23:59:59'),
    finesEnabled: true, expected: ['never', 'late'],
  }
  const changes = [
    // replied late, then changed their own answer within 24h of the start
    { player_id: 'late', session_id: 't1', session_type: 'training', status: 'attending', previous_status: null, changed_at: sg('2026-10-09T08:00:00'), changed_by: 'auth-late' },
    { player_id: 'late', session_id: 't1', session_type: 'training', status: 'not_attending', previous_status: 'attending', changed_at: sg('2026-10-10T08:00:00'), changed_by: 'auth-late' },
  ]
  const args = { entries: [entry], changes, votes: [], waivers: [], authIdOf: (p) => `auth-${p}`, now: new Date(sg('2026-10-12T00:00:00')) }
  assert.deepEqual(computeFines(args).map((f) => [f.playerId, f.reason]), [['never', 'late_reply'], ['late', 'late_reply']])

  const deletions = [{ player_id: 'late', item_type: 'training', item_id: 't1', reason: 'late_reply' }]
  assert.deepEqual(computeFines({ ...args, deletions }).map((f) => [f.playerId, f.reason]), [['never', 'late_reply']], 'one fine per entry, even once deleted')
})

test('a fine added by hand can be backdated, never dated in the future', () => {
  const now = new Date(sg('2026-11-27T21:00:00'))
  assert.equal(finedAtFromDate('2026-11-27', now), null, 'today: stamped now')
  assert.equal(finedAtFromDate('2026-10-03', now), sg('2026-10-03T12:00:00'), 'an earlier day: noon in Singapore')
  assert.equal(fineMonth({ at: finedAtFromDate('2026-10-31', now) }), '2026-10', 'counts towards the month it was incurred')
  assert.throws(() => finedAtFromDate('2026-11-28', now), /future/)
  assert.throws(() => finedAtFromDate('', now), /Pick the date/)
})

test('amounts are keyed as digits, the last two being cents', () => {
  assert.equal(centsFromDigits('220'), 220)
  assert.equal(centsFromDigits('$2.205'), 2205, 'a digit typed after the shown amount')
  assert.equal(centsFromDigits('$2.2'), 22, 'backspace drops the last digit')
  assert.equal(centsFromDigits(''), 0)
  assert.equal(fmtMoney(5), '$5')
  assert.equal(fmtMoney(2.2), '$2.20')
})

test('reason buttons fill in starter text worded like the automatic fines', () => {
  assert.equal(presetFineReason('Late arrival', '2026-11-24'), 'Late arrival · Training · Tue 24 Nov')
  assert.equal(presetFineReason('No-show', '2026-11-28', 'Match'), 'No-show · Match · Sat 28 Nov')
})

test('myRespondBy: Update later moves your deadline to 24h before the start (or keeps a later respond-by)', () => {
  const start = '2026-11-28T11:00:00.000Z' // Sat 7pm SGT
  const due = '2026-11-26T15:59:59.000Z' // Thu 11:59pm SGT
  assert.equal(myRespondBy(due, start, null), due)
  assert.equal(myRespondBy(due, start, 'attending'), due)
  assert.equal(myRespondBy(due, start, 'maybe'), '2026-11-27T11:00:00.000Z')
  const lateDue = '2026-11-28T05:00:00.000Z'
  assert.equal(myRespondBy(lateDue, start, 'maybe'), lateDue)
  assert.equal(myRespondBy(null, start, 'maybe'), null)
})

test('the Update later countdown uses the per-player deadline everywhere it shows', () => {
  const src = (f) => fs.readFileSync(path.join(root, f), 'utf8')
  assert.match(src('components/ScheduleClient.tsx'), /RespondBy respondBy=\{eventMyRespondBy\(item, mine\)\}/)
  assert.match(src('components/EventDetailModal.tsx'), /RespondBy respondBy=\{eventMyRespondBy\(currentItem, localMyStatus\)\}/)
  assert.match(src('components/HomeView.tsx'), /respondBy=\{myRespondBy\(next\.respondBy, next\.when, rsvp\)\}/)
  assert.match(src('components/FineRules.tsx'), /or by the initial deadline, if that’s later/)
})

test('attendingNoteLocked: the I’m in note locks from 24h before the start', () => {
  const start = sg('2026-10-10T20:00:00')
  assert.equal(attendingNoteLocked(start, new Date(sg('2026-10-09T19:59:00'))), false, 'a minute before the lock')
  assert.equal(attendingNoteLocked(start, new Date(sg('2026-10-09T20:00:00'))), true, 'exactly 24h before')
  assert.equal(attendingNoteLocked(start, new Date(sg('2026-10-10T21:00:00'))), true, 'after the start')
  assert.equal(attendingNoteLocked(null, new Date(sg('2026-10-10T19:00:00'))), false, 'no start, no lock')
})
