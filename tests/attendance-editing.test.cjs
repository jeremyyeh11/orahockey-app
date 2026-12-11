const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const root = path.resolve(__dirname, '..')

function attendanceAction({ admin = true, eventStatus = 'scheduled', member = true, existing = false, writeError = null } = {}) {
  const writes = []
  const refreshed = []
  const client = {
    rpc: async () => ({ data: admin, error: null }),
    from(table) {
      let write
      const query = {
        select() { return query },
        eq() { return query },
        upsert(value, options) { write = value; writes.push({ value, options }); return query },
        async single() {
          if (table !== 'attendance') return { data: { season_id: 'season-1', status: eventStatus }, error: null }
          return { data: { ...write, responded_at: '2026-12-02T10:00:00Z' }, error: writeError }
        },
        async maybeSingle() { return { data: (table === 'season_players' ? member : existing) ? { player_id: 'player-1' } : null, error: null } },
      }
      return query
    },
  }
  const cache = new Map()
  function load(file) {
    if (cache.has(file)) return cache.get(file)
    const source = fs.readFileSync(path.join(root, file), 'utf8')
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    })
    const mod = { exports: {} }
    const req = (name) => {
      if (name === '@/lib/supabase/server') return { createClient: () => client }
      if (name === '@/lib/season-server') return {}
      if (name === '@/lib/action-helpers') return load('lib/action-helpers.ts')
      if (name === '@/lib/event-status') return {}
      if (name === '@/lib/fines') return { OUT_REASON_MAX: 200 }
      if (name === 'next/cache') return { revalidatePath: (route) => refreshed.push(route) }
      throw new Error(`Unexpected import ${name}`)
    }
    new Function('require', 'module', 'exports', outputText)(req, mod, mod.exports)
    cache.set(file, mod.exports)
    return mod.exports
  }
  return { save: load('app/admin/schedule/actions.ts').setPlayerAttendance, writes, refreshed }
}

test('attendance editing rejects non-admins, invalid choices and players outside the event squad', async () => {
  for (const [settings, args, message] of [
    [{ admin: false }, ['game', 'attending'], /Only admins/],
    [{}, ['other', 'attending'], /valid event/],
    [{}, ['training', 'other'], /valid attendance/],
    [{ member: false }, ['training', 'attending'], /event’s squad/],
    [{ eventStatus: 'cancelled' }, ['training', 'attending'], /scheduled events/],
    [{ eventStatus: 'postponed' }, ['game', 'attending'], /scheduled events/],
  ]) {
    const { save, writes } = attendanceAction(settings)
    const result = await save('session-1', args[0], 'player-1', args[1], '')
    assert.match(result.actionError, message)
    assert.equal(writes.length, 0)
  }
})

test('admin attendance saves status and trimmed reason together, permits existing responders, and refreshes affected tabs', async () => {
  const { save, writes, refreshed } = attendanceAction({ member: false, existing: true })
  const result = await save('session-1', 'event', 'player-1', 'not_attending', '  Work trip  ')
  assert.equal(result.reason, 'Work trip')
  assert.equal(writes.length, 1)
  assert.deepEqual(writes[0].value, { player_id: 'player-1', session_id: 'session-1', session_type: 'event', status: 'not_attending', reason: 'Work trip' })
  assert.equal(writes[0].options.onConflict, 'player_id,session_id,session_type')
  for (const route of ['/admin/dashboard', '/dashboard', '/admin/schedule', '/dashboard/schedule', '/admin/team', '/dashboard/team', '/admin/fines', '/dashboard/fines']) assert.ok(refreshed.includes(route), route)
})

test('admin attendance keeps a note on In and Out, clears it on Update later, rejects oversized notes, and surfaces database errors', async () => {
  const kept = attendanceAction()
  await kept.save('session-1', 'training', 'player-1', 'attending', '  15 min late ')
  assert.equal(kept.writes[0].value.reason, '15 min late')
  const maybe = attendanceAction()
  await maybe.save('session-1', 'training', 'player-1', 'maybe', 'Old reason')
  assert.equal(maybe.writes[0].value.reason, null)
  const oversized = attendanceAction()
  assert.match((await oversized.save('session-1', 'training', 'player-1', 'not_attending', 'x'.repeat(201))).actionError, /200 characters/)
  assert.equal(oversized.writes.length, 0)
  const locked = attendanceAction({ writeError: { message: 'Season 2025 is archived — past seasons are read-only.' } })
  assert.match((await locked.save('session-1', 'game', 'player-1', 'attending', '')).actionError, /archived/)
  assert.equal(locked.refreshed.length, 0)
  // Within 24h the database rejects a new I'm in note, admins included: a clear message
  const noteLocked = attendanceAction({ writeError: { message: "The I'm in note locks 24h before the start" } })
  assert.match((await noteLocked.save('session-1', 'game', 'player-1', 'attending', 'Late')).actionError, /I'm in notes lock 24h before the start/)
  // The form offers the note on I'm in and Out, and a new answer starts it empty
  const editor = fs.readFileSync(path.join(root, 'components/AttendanceEditor.tsx'), 'utf8')
  assert.match(editor, /\{\(status === 'attending' \|\| status === 'not_attending'\) && \(/)
  assert.match(editor, /setReason\(current && current\.status === value \? current\.reason \?\? '' : ''\)/)
})
