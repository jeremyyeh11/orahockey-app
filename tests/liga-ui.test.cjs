const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const postcss = require('postcss')

const root = path.resolve(__dirname, '..')
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')
const css = () => postcss.parse(read('app/globals.css'))
function declarations(selector) {
  const result = {}
  css().walkRules(selector, (rule) => {
    rule.walkDecls((decl) => { result[decl.prop] = decl.value })
  })
  return result
}

test('authenticated app typography, controls and shell are scoped to app routes', () => {
  // Liga styles hang off the shell's liga-ui class; login/auth pages never render the shell
  assert.match(read('components/AppShell.tsx'), /<div className="liga-ui /)
  for (const page of ['app/login/page.tsx', 'app/auth/confirm/page.tsx', 'app/auth/set-password/page.tsx']) {
    assert.doesNotMatch(read(page), /AppShell|liga-ui/, `${page} stays outside the app shell`)
  }
  for (const file of [
    'components/PollsClient.tsx',
    'components/MyProfile.tsx',
    'components/HomeView.tsx',
  ]) assert.match(read(file), /liga-page/, `${file} exposes the shared page frame`)
  assert.match(read('components/ScheduleClient.tsx'), /liga-event-list/)
  assert.match(read('components/EventRow.tsx'), /liga-event-row/)
  assert.equal(declarations('.liga-ui')['font-family'], 'var(--font-inter), ui-sans-serif, system-ui, sans-serif')
  assert.equal(declarations('.liga-ui .liga-event-card.card')['background-color'], 'transparent')
  assert.equal(declarations('.liga-ui .liga-event-card.card')['border-bottom'], '1px solid #323238')
  // RSVP: one compact bordered group (Home cards and schedule rows), never spread across the row
  assert.match(read('components/RsvpButtons.tsx'), /liga-rsvp flex gap-2 lg:max-w-sm/)
  assert.match(read('components/ScheduleClient.tsx'), /<RsvpButtons\s+value=\{mine\}/)
  assert.match(read('components/HomeRsvp.tsx'), /<RsvpButtons\s/)
  assert.deepEqual(declarations('.liga-ui .liga-event-actions .liga-button'), {}, 'no spread-out action styles left')
  assert.equal(declarations('.liga-ui .liga-meta')['font-family'], 'var(--font-liga-mono), ui-monospace, monospace')
  assert.equal(declarations('.liga-ui .liga-button')['min-height'], '44px')
  assert.equal(declarations('.liga-ui .liga-page')['margin-inline'], 'auto')
  assert.deepEqual(declarations('.liga-meta'), {}, 'metadata styles stay scoped to the app shell')
  assert.deepEqual(declarations('.liga-button'), {}, 'button styles stay scoped to the app shell')
  assert.deepEqual(declarations('.liga-page'), {}, 'page framing stays scoped to the app shell')
  assert.equal(declarations('.liga-ui .menu-dock')['backdrop-filter'], 'none')
  assert.match(read('components/BottomNav.tsx'), /safe-area-inset-bottom\)\+24px/)
})

test('shared app pages expose consistent list, surface and modal hooks', () => {
  for (const file of [
    'components/PollOptions.tsx',
    'components/PotmPolls.tsx',
    'components/ReadEditModal.tsx',
    'components/MatchResultModal.tsx',
    'components/TeamListModal.tsx',
    'components/PlayerProfilePage.tsx',
    'components/SignOutButton.tsx',
  ]) assert.match(read(file), /liga-/, `${file} exposes a shared Liga hook`)
  assert.equal(declarations('.liga-ui .liga-hero')['border-radius'], '8px')
  assert.equal(declarations('.liga-ui .liga-link-row.card')['background-color'], 'transparent')
  assert.equal(declarations('.liga-ui .liga-panel.card')['background-color'], 'transparent')
  assert.equal(declarations('.liga-ui .liga-poll-card.card')['border-bottom'], '1px solid #323238')
  assert.equal(declarations('.liga-ui .liga-modal-panel')['border-radius'], '8px')
  assert.equal(declarations('.liga-ui input.liga-field')['height'], '42px')
})

test('app UI caps at a single 1200px width shared by header and page content', () => {
  assert.equal(declarations(':root')['--app-max-width'], '1200px')
  const container = declarations('.app-container')
  assert.equal(container['max-width'], 'var(--app-max-width)')
  assert.equal(container['margin-inline'], 'auto')
  assert.match(read('tailwind.config.ts'), /app: 'var\(--app-max-width\)'/)
  const shell = read('components/AppShell.tsx')
  assert.equal((shell.match(/className="app-container[ "]/g) ?? []).length, 2, 'header row and page content share the container')
  assert.equal(declarations('.liga-ui .liga-page')['max-width'], undefined, 'pages defer to the app container width')
})

test('desktop (lg+) swaps the floating bottom nav for labelled header links', () => {
  const shell = read('components/AppShell.tsx')
  assert.match(shell, /<TopNav items=\{nav\} \/>/, 'header renders the same nav items')
  assert.match(shell, /pb-28 lg:pb-12/, 'no bottom-nav clearance on desktop')
  const top = read('components/TopNav.tsx')
  assert.match(top, /aria-label="Primary"/)
  assert.match(top, /hidden items-center gap-1 lg:flex/, 'header nav is desktop-only')
  assert.match(top, /\{item\.label\}/, 'every desktop link shows its label')
  assert.match(top, /aria-current=\{active \? 'page' : undefined\}/)
  assert.match(read('components/BottomNav.tsx'), /lg:hidden"/, 'bottom nav is touch-only')
})

test('desktop (lg+) lifts small metadata to 12px and swaps greys that fail 4.5:1', () => {
  assert.equal(declarations(':root')['--text-tertiary'], '#8a94a6')
  const desktop = {}
  const layers = {}
  css().walkAtRules('media', (media) => {
    if (media.params !== '(min-width: 1024px)') return
    media.walkRules((rule) => {
      const into = media.parent.type === 'atrule' && media.parent.name === 'layer' ? layers : desktop
      rule.walkDecls((decl) => { for (const sel of rule.selectors) into[sel] = { ...into[sel], [decl.prop]: decl.value } })
    })
  })
  for (const sel of ['.liga-ui .liga-meta', '.liga-ui .liga-section-title', '.liga-ui .liga-event-meta', '.liga-ui .liga-roster-position', '.liga-ui .liga-roster-card .liga-meta']) {
    assert.equal(desktop[sel]?.['font-size'], '0.75rem', `${sel} is 12px on desktop`)
  }
  // Utility overrides live in the utilities layer so hover:/focus: variants still win
  assert.equal(layers['.liga-ui .text-\\[10px\\]']?.['font-size'], '0.75rem')
  assert.equal(layers['.liga-ui .text-\\[11px\\]']?.['font-size'], '0.75rem')
  assert.equal(layers['.liga-ui .text-slate-500']?.color, 'var(--text-tertiary)')
  assert.equal(layers['.liga-ui .text-slate-600']?.color, 'var(--text-tertiary)')
  for (const cls of ['.text-slate-400', '.text-slate-500', '.text-white\\/50', '.text-white\\/70', '.liga-roster-position']) {
    assert.equal(layers[`.liga-ui .bg-accent ${cls}`]?.color, 'rgba(255, 255, 255, 0.85)', `${cls} stays readable on green surfaces`)
  }
  assert.equal(declarations('.liga-ui .liga-meta')['font-family'], 'var(--font-liga-mono), ui-monospace, monospace', 'touch layouts keep the mono metadata')
})

test('every modal uses the shared dialog shell (Esc, focus, labelling, desktop width)', () => {
  const modal = read('components/Modal.tsx')
  assert.match(modal, /role="dialog"/)
  assert.match(modal, /aria-modal="true"/)
  assert.match(modal, /setAttribute\('aria-labelledby', heading\.id\)/)
  assert.match(modal, /e\.key === 'Escape'/)
  assert.match(modal, /e\.key !== 'Tab'/, 'Tab is kept inside the open dialog')
  assert.match(modal, /opener\?\.isConnected\) opener\.focus/, 'focus returns to the opener on close')
  assert.match(modal, /sm: 'sm:max-w-sm lg:max-w-md'/)
  assert.match(modal, /md: 'sm:max-w-md lg:max-w-lg'/)
  assert.match(modal, /useModalScrollLock\(\)/)
  for (const file of [
    'components/PollsClient.tsx',
    'components/ScheduleClient.tsx',
    'components/SquadClient.tsx',
    'components/AdminControlPanel.tsx',
    'components/MatchResultModal.tsx',
    'components/PlayerProfilePage.tsx',
    'components/ReadEditModal.tsx',
    'components/TeamListModal.tsx',
  ]) {
    const src = read(file)
    assert.match(src, /<Modal\b/, `${file} uses the shared Modal`)
    assert.doesNotMatch(src, /liga-modal-backdrop/, `${file} has no hand-rolled backdrop`)
  }
  assert.equal(declarations('html')['scrollbar-gutter'], 'stable', 'no sideways jump when scrolling locks')
})

test('Squad profiles open over the list via an intercepted route (dialog on desktop)', () => {
  for (const area of ['admin', 'dashboard']) {
    assert.match(read(`app/${area}/team/layout.tsx`), /\{children\}\s*\{modal\}/, `${area} Squad renders the @modal slot`)
    assert.match(read(`app/${area}/team/@modal/default.tsx`), /return null/)
    assert.match(read(`app/${area}/team/@modal/(.)[playerId]/page.tsx`), /<PlayerProfileView [^>]*\boverlay\b/)
    assert.ok(fs.existsSync(path.join(root, `app/${area}/team/[playerId]/page.tsx`)), 'direct visits keep the full page')
  }
  assert.match(read('components/SquadClient.tsx'), /router\.push\(`\$\{basePath\}\/team\/\$\{p\.id\}`, \{ scroll: false \}\)/, 'opening keeps the list scroll')
  const profile = read('components/PlayerProfilePage.tsx')
  assert.match(profile, /useMediaQuery\(DESKTOP_QUERY\)/)
  assert.match(profile, /pathname\.endsWith\(`\/team\/\$\{props\.player\.id\}`\)/, 'stale slot renders nothing off the profile URL')
  assert.match(profile, /<Modal onClose=\{\(\) => router\.back\(\)\} size="md" bare fullScreen=\{fullScreen\}>/)
  // Phones get a full-page modal (covers header + nav, so the list can't show through)
  assert.match(profile, /presentation=\{isDesktop \? 'dialog' : 'fullScreen'\}/)
  const modal = read('components/Modal.tsx')
  assert.match(modal, /fullScreen \? 'h-full' : `rounded-t-2xl/, 'full-screen panel fills the viewport with no sheet styling')
  assert.match(modal, /fullScreen \? '' : 'sm:items-center sm:p-4'/, 'full-screen modal never insets')
  // Direct visits: full screen below the header on phones, a centred card at lg+ (CSS only, no flash)
  assert.match(profile, /liga-profile-screen fixed inset-0 top-\[3\.5rem\][^"]*lg:relative lg:inset-auto[^"]*lg:h-\[min\(85vh,680px\)\] lg:max-w-lg/)
  assert.match(profile, /liga-profile-backdrop [^"]*lg:hidden/)
  assert.match(profile, /startNavigationProgress\(\)\s+router\.push\(squadPath\)/, 'page Back goes to Squad (with progress), not out of the app')
  assert.match(profile, /useModalScrollLock\(presentation === 'page' && !isDesktop\)/, 'desktop page scrolls normally')
  // Top Scorers / Top Assists sit side by side on phones too
  assert.match(read('components/SquadClient.tsx'), /<aside className="[^"]*\bgrid grid-cols-2\b[^"]*xl:grid-cols-1/)
  assert.doesNotMatch(profile, /text-white\/8"/, 'jersey watermark uses a real opacity value')
  assert.match(read('lib/useMediaQuery.ts'), /DESKTOP_QUERY = '\(min-width: 1024px\)'/)
})

test('every page has its own tab title and profile names keep their spaces', () => {
  assert.match(read('app/layout.tsx'), /title: \{ default: 'ORA Hockey', template: '%s · ORA Hockey' \}/)
  for (const [file, title] of [
    ['app/admin/dashboard/page.tsx', 'Home'], ['app/admin/team/page.tsx', 'Squad'],
    ['app/admin/schedule/page.tsx', 'Schedule'], ['app/admin/polls/page.tsx', 'Polls'],
    ['app/admin/profile/page.tsx', 'Profile'], ['app/dashboard/page.tsx', 'Home'],
    ['app/dashboard/team/page.tsx', 'Squad'], ['app/dashboard/schedule/page.tsx', 'Schedule'],
    ['app/dashboard/polls/page.tsx', 'Polls'], ['app/login/layout.tsx', 'Sign in'],
    ['app/auth/confirm/layout.tsx', 'Account setup'], ['app/auth/set-password/layout.tsx', 'Set password'],
  ]) assert.match(read(file), new RegExp(`export const metadata: Metadata = \\{ title: '${title}' \\}`), `${file} → ${title}`)
  for (const area of ['admin', 'dashboard']) {
    assert.match(read(`app/${area}/team/[playerId]/page.tsx`), /generateMetadata[\s\S]*playerProfileMetadata\(params\.playerId\)/, 'profile title is the player name')
  }
  const profile = read('components/PlayerProfilePage.tsx')
  assert.match(profile, /\{part\.text\.replace\(\/ \/g, '\\u00a0'\)\}/, 'spaces stay non-breaking so they survive the flex edges')
})

test('admins and players share one Home dashboard', () => {
  assert.ok(read('app/dashboard/page.tsx').includes('<HomeView basePath="/dashboard" />'))
  assert.ok(read('app/admin/dashboard/page.tsx').includes('<HomeView basePath="/admin" />'))
  assert.ok(!fs.existsSync(path.join(root, 'components/admin/DashboardView.tsx')), 'no separate admin dashboard')
  const home = read('components/HomeView.tsx')
  assert.ok(!/href="\/(dashboard|admin)\//.test(home), 'links follow the caller section')
  assert.ok(home.includes('href={`${basePath}/schedule?event=${item.kind}-${item.id}`}'), 'Next up opens its event on the schedule')
  assert.ok(home.includes('href={`${basePath}/schedule?event=game-${lastGame.id}`}'), 'Last game opens that game')
  assert.ok(home.includes('href={`${basePath}/polls`}'))
  assert.ok(read('app/admin/AdminShell.tsx').includes("{ href: '/admin/dashboard', label: 'Home', Icon: HomeIcon, exact: true }"))
  // Desktop: season strip, Next up, last game and polls on the left, your stats on the right; phones stay one column
  assert.ok(home.includes('liga-home-layout lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start lg:gap-6'))
  // Next up: straight under the season strip on every layout
  assert.match(home, /<h2 className="liga-section-title mt-6">\{nextUpTitle\}<\/h2>\s*\{nextUpCard\}/)
  assert.ok(home.indexOf('{nextUpCard}') < home.indexOf('<div className="lg:hidden">{yourStats}</div>'), 'phones: Next up above your stats')
  assert.ok(home.includes('<div className="hidden min-w-0 lg:block">{yourStats}</div>'), 'desktop: your stats in the right column')
  // Next up: one card per type, soonest featured; RSVP only where the season can change
  assert.match(home, /featured=\{i === 0\}/)
  assert.match(home, /rsvp=\{season\.locked \? undefined : myStatusOf\(item\)\}/)
  assert.match(home, /<HomeRsvp\s+sessionId=\{next\.id\}\s+kind=\{next\.kind\}/)
})

test('Home leads with the selected season and keeps all-time stats below it', () => {
  const home = read('components/HomeView.tsx')
  assert.match(home, /getSelectedSeason\(\)/, 'the season comes from the app-wide switcher')
  assert.ok(home.indexOf('liga-stat-grid') < home.indexOf('liga-all-time'), 'season stats come before all time')
  assert.match(home, /\{!season\.allTime && \(/, 'no separate All time block when "All time" is the selection')
  // All time: always open, phones included
  assert.match(home, /<div className="liga-all-time mt-6">/)
  // Next up: the title says what it is, so the meta line is just when + where (no repeated "Training")
  assert.match(home, /\{fmtDateTimeRange\(next\.when, next\.ends\)\}<\/div>/)
  assert.match(home, /title: 'Team training'/)
  assert.doesNotMatch(home, /<details/)
})

test('season switcher: header dropdown on desktop, pinned tabs on touch layouts, hidden where not season-scoped', () => {
  const shell = read('components/AppShell.tsx')
  assert.match(shell, /NOT_SEASON_SCOPED = \/\\\/\(polls\|profile\|fines\)/, 'Polls, Profile and Fines (by month) are not season-scoped')
  assert.match(shell, /\{seasons && <SeasonMenu \{\.\.\.seasons\} \/>\}/, 'desktop dropdown sits in the header row')
  assert.match(shell, /<SeasonTabs \{\.\.\.seasons\} \/>\s*<LockedSeasonStrip \{\.\.\.seasons\} \/>[\s\S]*<\/header>/, 'tabs + locked strip are inside the sticky header')
  const switcher = read('components/SeasonSwitcher.tsx')
  assert.match(switcher, /liga-season-menu relative hidden items-center lg:flex/, 'dropdown is desktop-only')
  assert.match(switcher, /liga-season-bar border-t border-white\/10 lg:hidden/, 'tabs are touch-only')
  assert.match(switcher, /liga-locked-strip hidden border-t border-white\/10 lg:block/, 'locked strip is desktop-only')
  assert.match(switcher, /min-h-\[44px\][^"]*snap-start/, 'tabs keep a 44px hit target')
  assert.match(switcher, /document\.cookie = `\$\{SEASON_COOKIE\}=\$\{encodeURIComponent\(season\.label\)\}; path=\/; samesite=lax`/, 'session cookie — fresh visits open the current season')
  assert.match(switcher, /startTransition\(\(\) => router\.refresh\(\)\)/, 'server pages re-render for the new season')
  for (const area of ['admin', 'dashboard']) {
    assert.match(read(`app/${area}/layout.tsx`), /const \[seasonNav, viewer, onboarding\] = await Promise\.all\(\[getSeasonNav\(\), getViewerRole\(\), getOnboarding\(\)\]\)[\s\S]*seasonNav=\{seasonNav\}/, `${area} layout loads seasons on the server`)
  }
})

test('locked seasons are read-only in the app, admins included', () => {
  const detail = read('components/EventDetailModal.tsx')
  assert.match(detail, /const isAdmin = isAdminUser && !readOnly/, 'admin controls switch off in a locked season')
  assert.match(detail, /isGame && !editMode && !readOnly && !off \?/, 'no result entry')
  // One ScheduleClient serves both areas
  const schedule = read('components/ScheduleClient.tsx')
  assert.match(schedule, /const readOnly = season\.locked/)
  assert.match(schedule, /readOnly=\{readOnly\}/, 'schedule passes read-only to event details')
  assert.match(schedule, /const open = !readOnly && [\s\S]*\{open && \(\s*<RsvpButtons\s/, 'schedule hides RSVP buttons')
  assert.match(schedule, /\{isAdmin && !readOnly && \(\s*<div className="flex flex-wrap items-center gap-2">\s*<button\s+onClick=\{\(\) => setAddModal\('event'\)\}/, 'no add buttons')
  for (const fn of ['addGame', 'addTraining']) {
    assert.match(read('app/admin/schedule/actions.ts'), new RegExp(`export const ${fn} = action[\\s\\S]*?requireOpenSeason\\(\\)[\\s\\S]*?season_id: season\\.id`), `${fn} writes into the open selected season`)
  }
  assert.match(read('app/admin/team/actions.ts'), /export const addPlayer = action[\s\S]*?requireOpenSeason\(\)/)
  // The database is the real guard
  const migration = read('supabase/migrations/011_seasons.sql')
  assert.match(migration, /\) not in \('anon', 'authenticated'\)/, 'only app requests are blocked; backend writes pass')
  for (const table of ['games', 'training_sessions', 'season_players', 'attendance', 'match_goals', 'match_cards', 'match_team_lists', 'player_stats', 'potm']) {
    assert.ok(migration.includes(`'${table}'`), `${table} is lock-guarded`)
  }
  assert.doesNotMatch(migration, /create policy[^;]*on public\.seasons\s+for (insert|update|delete|all)/i, 'seasons have no app write policies')
})

test('navigation progress bar starts on link clicks and programmatic pushes', () => {
  const bar = read('components/NavigationProgress.tsx')
  assert.match(bar, /document\.addEventListener\('click', onClick, true\)/, 'link clicks start it (capture phase, before next/link handles them)')
  assert.match(bar, /url\.origin !== window\.location\.origin \|\| url\.pathname === window\.location\.pathname/, 'external and same-page links are ignored')
  assert.match(bar, /s === 'loading' \? 'done' : s/, 'finishes when the pathname changes')
  assert.match(bar, /10_000/, 'never spins forever')
  assert.match(read('components/AppShell.tsx'), /<NavigationProgress \/>/)
  for (const f of ['components/SquadClient.tsx', 'components/PlayerProfilePage.tsx', 'app/dashboard/DashboardShell.tsx', 'components/AdminControlPanel.tsx']) {
    assert.match(read(f), /startNavigationProgress\(\)\s+router\.push\(/, `${f} starts the bar before router.push`)
  }
})

test('Liga surfaces are opt-in and preserve the existing palette', () => {
  const panel = declarations('.liga-ui .card')
  assert.equal(panel['border-radius'], '8px')
  assert.equal(panel['background-color'], '#1e1e21')
  assert.equal(declarations('.card')['border-radius'], '1.25rem', 'non-pilot cards stay unchanged')
  const theme = read('tailwind.config.ts')
  for (const colour of ['#131315', '#1e1e21', '#26262a', '#323238', '#2e6b3e', '#245331', '#5aa971', '#E0C070', '#C0A050']) {
    assert.ok(theme.includes(colour), `preserve ${colour}`)
  }
})

test('server components never call functions exported from client modules', () => {
  // A 'use client' module's exports are client references on the server: calling
  // one throws "x is not a function" at render (this broke admin profiles once).
  const files = []
  const walk = (d) => {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f)
      if (fs.statSync(p).isDirectory()) { if (f !== 'node_modules' && !f.startsWith('.')) walk(p) }
      else if (/\.tsx?$/.test(f)) files.push(p)
    }
  }
  for (const dir of ['app', 'components', 'lib']) walk(path.join(root, dir))
  const directive = (src, d) => new RegExp(`^\s*['"]use ${d}['"]`).test(src)
  const resolve = (from, spec) => {
    const base = spec.startsWith('@/') ? path.join(root, spec.slice(2)) : spec.startsWith('.') ? path.join(path.dirname(from), spec) : null
    return base && [base, `${base}.tsx`, `${base}.ts`].find((c) => fs.existsSync(c) && fs.statSync(c).isFile())
  }
  const offenders = []
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8')
    if (directive(src, 'client') || directive(src, 'server')) continue
    for (const [, names, spec] of src.matchAll(/^import\s+(?!type\b)(.+?)\s+from\s+['"]([^'"]+)['"]/gm)) {
      const target = resolve(file, spec)
      if (!target || !directive(fs.readFileSync(target, 'utf8'), 'client')) continue
      const fns = names.replace(/[{}]/g, '').split(',').map((s) => s.trim())
        .filter((s) => s && !s.startsWith('type ')).map((s) => s.split(' as ').pop())
        .filter((n) => /^[a-z]/.test(n))
      if (fns.length) offenders.push(`${path.relative(root, file)}: ${fns.join(', ')} from ${spec}`)
    }
  }
  assert.deepEqual(offenders, [])
})

test('RSVP: "Update later" (stored as maybe), and an optional note box under the buttons while I\'m in or Out', () => {
  assert.match(read('lib/fines.ts'), /maybe: 'Update later'/)
  for (const file of ['components/RsvpButtons.tsx', 'components/EventDetailModal.tsx', 'components/FinesClient.tsx', 'components/EventRow.tsx']) {
    assert.doesNotMatch(read(file), /'Maybe'/, `${file} says Update later, not Maybe`)
  }
  // The note box sits after the buttons, only while the answer is I'm in or Out, keyed by the answer
  assert.match(read('components/HomeRsvp.tsx'), /<RsvpButtons\s[\s\S]*\{\(mine === 'attending' \|\| mine === 'not_attending'\) && \(\s*<AttendanceNote\s+key=\{`\$\{mine\}-/)
  assert.match(read('components/ScheduleClient.tsx'), /<RsvpButtons\s[\s\S]*\{open && \(mine === 'attending' \|\| mine === 'not_attending'\) && \(\s*<AttendanceNote\s+key=\{`\$\{id\}-\$\{mine\}-/)
  assert.match(read('components/EventDetailModal.tsx'), /RSVP_LABEL\[status\][\s\S]*\{\(localMyStatus === 'attending' \|\| localMyStatus === 'not_attending'\) && \(\s*<AttendanceNote\s+key=\{`\$\{localMyStatus\}-/)
  assert.doesNotMatch(read('components/AttendanceNote.tsx'), /new Date\(\)/, 'the lock uses the page\'s now')
  // Everyone sees it in the attendance list, on Attending and Not attending
  const detail = read('components/EventDetailModal.tsx')
  assert.match(detail, /\{reason && <span className=\{`liga-out-reason-text/)
  assert.match(detail, /\{ label: 'Attending', players: groups\.attending\.map\(\(p\) => \(\{ [^}]*reason: p\.reason \}\)\) \}/)
  assert.match(detail, /\{ label: 'Not attending', players: groups\.not_attending\.map\(\(p\) => \(\{ [^}]*reason: p\.reason \}\)\) \}/)
  // The database keeps it only while I'm in or Out, and changing the answer clears it
  const migration = read('supabase/migrations/046_attending_note.sql')
  assert.match(migration, /if new\.status not in \('attending', 'not_attending'\) then\s+new\.reason := null;/)
  assert.match(read('app/dashboard/schedule/actions.ts'), /export const setAttendanceNote = action[\s\S]*?\.eq\('status', status\)/)
})

test('anyone can copy who still needs to reply (event) or vote (open poll) to chase them', () => {
  // A heading line, then one preferred name per line
  assert.match(read('lib/chase.ts'), /return \[`\$\{heading\}:`, \.\.\.names\]\.join\('\\n'\)/)
  // Event details: top of Attendance, above Your response — everyone (not admin-gated), while replies are open
  const detail = read('components/EventDetailModal.tsx')
  assert.match(detail, /\{ label: NO_REPLY, players: noResponse\.map\(\(p\) => \(\{ id: p\.id, name: preferredName\(p\) \}\)\) \}/)
  assert.match(
    detail,
    /\{!readOnly && !off && \(\s*<div className="mb-4">\s*\{\/\*[^*]*\*\/\}\s*\{noReply\.length > 0 && \(\s*<CopyNamesButton\s+label="Hasn't responded"\s+title="Copy who hasn't responded, for WhatsApp"\s+text=\{chaseText\(`Still need replies for \$\{fmtDate\(dateStr\)\} · \$\{title\}`, noReply\.map\(\(p\) => p\.name\)\)\}[\s\S]*?Your response/
  )
  // Polls: the card's top row, left of Active — open polls only
  const polls = read('components/PollsClient.tsx')
  assert.match(polls, /const chase = open && notVoted\.length > 0 \? chaseText\(`Still need votes for "\$\{poll\.question\}"`, notVoted\) : null/)
  assert.match(polls, /\{chase && <CopyNamesButton label="Hasn't voted" title="Copy who hasn't voted, for WhatsApp" text=\{chase\} \/>\}\s*\{admin && poll\.is_active && \(\s*<span className="liga-status-label/)
  // Copy icon + short label, styled like the Fines tab's copy button
  const button = read('components/CopyNamesButton.tsx')
  assert.match(button, /navigator\.clipboard\.writeText\(text\)/)
  assert.match(button, /className=\{`liga-button liga-button-secondary liga-copy-names inline-flex items-center gap-1\.5 rounded-lg border px-3 py-1\.5 text-xs font-semibold/)
  assert.match(button, /\{copied \? <CheckIcon [^>]*\/> : <CopyIcon [^>]*\/>\}\s*\{copied \? 'Copied' : label\}/, 'copy icon + label; tick + Copied once copied')
})

test('admins cancel or postpone events instead of deleting them; those count for nothing', () => {
  const migration = read('supabase/migrations/038_cancelled_events.sql')
  assert.match(migration, /check \(status in \('scheduled', 'cancelled', 'postponed'\)\)/, 'games can be cancelled or postponed')
  assert.match(migration, /training_sessions_status_check\s+check \(status in \('scheduled', 'cancelled'\)\)/, 'trainings only cancelled')
  assert.match(migration, /team_events_status_check\s+check \(status in \('scheduled', 'cancelled'\)\)/, 'events only cancelled')
  assert.match(migration, /check \(status = 'scheduled' or result is null\)/, 'a cancelled/postponed game has no result, so no appearances')
  assert.match(migration, /and g\.status = 'scheduled'/, 'no POTM poll')
  assert.match(migration, /create trigger attendance_session_scheduled/, 'no RSVPs')

  const actions = read('app/admin/schedule/actions.ts')
  assert.match(actions, /export const setEventStatus = action\(async \([^)]*\) => \{\s+const supabase = createClient\(\)\s+await requireAdmin\(supabase\)/, 'admins only')
  assert.match(actions, /status === 'postponed' && kind !== 'game'/, 'only matches are postponed')

  const fines = read('lib/fines-server.ts')
  assert.equal((fines.match(/cancelledAt: \w\.cancelled_at/g) ?? []).length, 3, 'cancelled games, trainings and events stop issuing fines (040)')
  assert.match(fines, /if \(!p\.is_active\) continue\s+expectedBySeason\.set/, 'every active squad member is expected to reply, account or not')
  assert.match(fines, /expected: votersOf\(seasonOn\(p\.created_at\)\)/, 'polls only expect players who can vote in the app')

  const home = read('components/HomeView.tsx')
  assert.match(home, /\.from\('training_sessions'\)\.select\('id'\), season\)\.eq\('status', 'scheduled'\)/, 'attendance % skips cancelled trainings')
  assert.match(home, /\.from\('team_events'\)\.select\('id'\), season\)\.eq\('status', 'scheduled'\)/, 'attendance % skips cancelled events')
  assert.match(home, /inView\(g\) && isScheduled\(g\)/, 'attendance % skips cancelled games')

  const schedule = read('components/ScheduleClient.tsx')
  assert.match(schedule, /const open = !readOnly && eventStatus\(item\) === 'scheduled'/, 'no RSVP buttons on a cancelled entry')
  const detail = read('components/EventDetailModal.tsx')
  assert.match(detail, /\{!readOnly && !off && \(\s*<div className="mb-4">/, 'no RSVP in the details either')
  assert.match(detail, /<EventStatusControls/, 'admin edit mode offers cancel / postpone / reinstate')
  assert.doesNotMatch(read('components/EventStatusControls.tsx'), /confirm\(/, 'an in-page step, not a native confirm()')
})

test('polls are anonymous or public: picks are only readable on public polls', () => {
  const migration = read('supabase/migrations/041_anonymous_polls.sql')
  assert.match(migration, /add column if not exists anonymous boolean not null default true/, 'existing polls stay anonymous')
  assert.match(migration, /raise exception 'A poll can''t switch between anonymous and public/, 'fixed after creation')
  assert.match(migration, /drop policy if exists "Admins have full access to poll_votes"/, 'admins lose the blanket read too')
  assert.match(migration, /player_id = \(select id from public\.players where auth_user_id = auth\.uid\(\)\)\s+or exists \(select 1 from public\.polls p where p\.id = poll_id and not p\.anonymous\)/, 'own picks, or a public poll')
  assert.match(migration, /function public\.poll_voters\(\)\s+returns table \(poll_id uuid, player_id uuid, voted_at timestamptz\)/, 'who voted, never what')

  assert.match(read('lib/fines-server.ts'), /supabase\.rpc\('poll_voters'\)\.in\('poll_id', pollIds\)/, 'fines see every voter on an anonymous poll')
  const view = read('components/PollsView.tsx')
  assert.match(view, /supabase\.rpc\('poll_voters'\),\s+supabase\.rpc\('poll_tallies'\)/)
  const client = read('components/PollsClient.tsx')
  assert.match(client, /name="anonymous" defaultChecked/, 'new polls default to anonymous')
  assert.match(client, /nameOf=\{poll\.anonymous === false \?/, 'names only on public polls')
  assert.match(read('components/PollOptions.tsx'), /poll\.tallies\[optionId\]/, 'counts come from the tallies, not the readable rows')
})

test('Fines tab: "How fines work" sits under the intro, collapsed, with the club rules', () => {
  const client = read('components/FinesClient.tsx')
  assert.match(client, /coaching committee\.\s+<\/p>\s+<FineRules \/>/, 'right under the intro line')
  const rules = read('components/FineRules.tsx')
  assert.match(rules, /useState\(false\)/, 'collapsed by default so the fines stay on top')
  assert.match(rules, /\$\$\{FINE_AMOUNT\} each/, 'amount comes from lib/fines')
  for (const row of ['Weekend match or training', 'Thursday 23:59 before', 'Weekday training', 'Sunday 23:59 before', 'Weekday match', '72h before the start']) {
    assert.ok(rules.includes(row), `deadline row: ${row} (mirrors defaultRespondBy)`)
  }
})
