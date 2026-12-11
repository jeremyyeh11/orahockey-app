# ORA Hockey — Project Context

## What this is
Mobile-first team management web app for ORA Hockey (MHL1 league).
Two teams (~30–70 players total). Players use it on phones.

## Stack
- **Next.js 14** (App Router, TypeScript)
- **Supabase** — Postgres, Auth, RLS, Storage (project: `hvclbymllcqotvanbukx`)
- **Tailwind CSS** — dark "Liga" theme: grey/black surfaces, muted green `brand`, gold secondary accent
  (`tailwind.config.ts`); app styles are scoped under the `.liga-ui` class in `app/globals.css`
- **Vercel** — hosting (free tier)

## Roles
- **admin** (coach/manager): full CRUD — squad, schedule, team lists, polls, invites.
  Admins see fines but can't waive them or mark them paid
- **superadmin** (Jeremy): an admin who can also waive fines, mark them paid, use debug mode, close a season
  (039) and is the only one who assigns roles and titles
- **player**: RSVP to games/trainings/events, vote in polls and POTM, enter a played match's score,
  goals and cards, and edit their own preferred name, date of birth and positions

Admins are players too: they RSVP and vote from the admin area. Auth is email/password via Supabase.
Role is stored in `players.role` (`player` | `admin` | `superadmin`; 037 retired `finemaster`, which stays in
the enum but a check constraint forbids it); `lib/roles.ts` mirrors the SQL checks: `isAdminRole()` =
`is_admin()` (admin, superadmin) and `canManageFines(role, titles)` = `can_manage_fines()` (superadmin or the
Finemaster title). Only the superadmin can change anyone's role or titles from the app (`guard_player_roles`
trigger, 037); other admins add players as untitled players.
`middleware.ts` handles route protection and role-based redirects (admins are sent from `/dashboard` to
`/admin` unless they switched to player view).
Committee titles live in `players.titles` (036/037: coaching, fitness, welfare, equipment, training,
finemaster; several allowed). Finemaster grants waiving fines and marking them paid; the others are labels
only — permissions otherwise come from `role` (the coaches, fitness, welfare and training are admins;
equipment and finemaster are players). `roleTags()` turns role + titles into tags: titles replace Admin.
The superadmin sets titles in Edit player.

## Key files
```
app/
  login/                    Sign-in (client component)
  auth/callback/            Supabase PKCE code exchange
  auth/confirm/             Invite/reset link landing; button-gated so link previews can't use up the token
  auth/set-password/        Password setup after an invite or reset
  add-to-home-screen/       Public how-to for adding the app to a phone's home screen; linked from login, Profile
                            and Home's HomeScreenBanner (phones only, hidden once installed, ✕ remembered per device)
  admin/                    Admin area: AdminShell + Home (dashboard/), Schedule, Polls, Squad (team/), Fines, Profile
  dashboard/                Player area: DashboardShell + the same six tabs
components/
  AppShell.tsx              Shared chrome for both areas: header, season switcher, bottom nav
  HomeView.tsx, ScheduleView.tsx, PollsView.tsx, SquadView.tsx, FinesView.tsx, MyProfileView.tsx,
  PlayerProfileView.tsx     Server views rendered by both the admin and player routes
  EventDetailModal.tsx      Event details + admin edit (modal on touch, side panel on desktop)
  RosterList.tsx / RosterTable.tsx   Squad as cards (touch) / sortable table (desktop)
lib/
  supabase/                 client.ts (browser), server.ts (cookies), admin.ts (service role, server only),
                            fetch-all.ts (pages past the 1000-row API cap), request-user.ts (user forwarded by middleware)
  season.ts, season-server.ts   Season types/helpers + selected-season loaders
  stats.ts                  Derived stats (computeSeason): appearances, clean sheets, POTM points
  fines.ts, fines-server.ts Derived fines
  format.ts                 Dates in Singapore time
  chase.ts                  Copied text for chasing replies: the "Hasn't responded" / "Hasn't voted"
                            buttons (components/CopyNamesButton.tsx) on events and open polls
  preview.ts                getNow(): honours the admin preview date
  whats-new.ts              What's new releases (newest first) + unseenReleases(); screenshots in public/whats-new/<id>/
  tour.ts                   First-time tour steps (data-tour targets, admin captions)
  onboarding-server.ts      getOnboarding(): the player's tour / What's new state, loaded by both layouts
components/onboarding/      Onboarding (decides what shows, rendered by AppShell), Tour (spotlight), WhatsNew (modal)
scripts/whats-new-shots.cjs Playwright: signs in and takes a release's What's new screenshots
middleware.ts               Auth guard, role routing, forwards the verified user on request headers
supabase/migrations/        001–045 — apply in filename order (prefixes 005 and 009 are each used twice)
supabase/seed/              Historical caps 2016–2025 and the 2026 season
tests/                      node:test suites (see Tests)
docs/                       User and admin manuals
```

## Database tables
`teams`, `players`, `player_whitelist`, `seasons`, `season_players`, `games`, `training_sessions`,
`team_events`, `opponents`, `attendance`, `attendance_log`, `polls`, `poll_options`, `poll_votes`,
`player_stats`, `potm`, `potm_polls`, `potm_ballots`, `potm_votes`, `match_team_lists`, `match_goals`,
`match_cards`, `fine_waivers`, `fine_payments`, `manual_fines`, `fine_deletions`, `player_onboarding`

Seasons (`011_seasons.sql`): `seasons` (label, dates, one `is_current`, `locked`) scopes
`games`/`training_sessions` via `season_id`; `season_players` is each season's squad with that
season's jersey number (positions live on `players`, across seasons). The selected season is the `ora-season` session cookie, read by
`lib/season-server.ts:getSelectedSeason()` (falls back to current); pages filter by it and the
header switcher (`components/SeasonSwitcher.tsx`) sets it. A `season_lock` BEFORE trigger on every
season-scoped table rejects app (JWT anon/authenticated) writes to a locked season — admins
included; SQL editor / service-role writes pass. `seasons` has no app write policies.
The one app path that writes `seasons` is `close_current_season()` (014; superadmin-checked definer fn since 039,
`is_superadmin()`) behind the Home Danger zone, shown to the superadmin only (button → Yes → type CLOSE). Season phase (pre-season / season /
post-season) is derived from the season's fixtures + today in `lib/season.ts:seasonPhase()`, never stored.

Match results (goals/cards) are per-event rows: `match_goals` (scorer + assist slot `pc`/`ps`/player,
chronological via `goal_number`) and `match_cards` (green/yellow/red; `game_id NULL` = legacy card with
no match attribution). Any signed-in player can enter a played match's score (`set_match_score()` SQL fn,
derives `games.result`) and goal/card rows (player-write RLS). A trigger keeps `player_stats`
FG/PC/PS/assists in sync with goal rows — don't edit those columns directly for played games.

POTM: 1st/2nd/3rd placings per game in `potm` (shared places allowed); points 3/2/1 are
derived in `lib/stats.ts` (`computeSeason`), never stored. Players vote by secret ranked ballot
(`potm_polls`/`potm_ballots`); `cast_potm_vote()` and `close_potm_poll()` check eligibility,
auto-close and write the `potm` placings.

Polls (027): `poll_votes` is one row per picked option; players vote only through `set_poll_vote()`.
`polls.anonymous` (041, default true, fixed at creation by trigger): `poll_votes` rows are readable only for your own
picks and on public polls — admins included. Who voted (`poll_voters()`) and per-option counts (`poll_tallies()`) come
from definer functions; the poll UI and `loadFines` use them, never raw `poll_votes`, for counts and voters.

Fines (018–019) are derived, never stored (`lib/fines.ts` `computeFines`): from each entry's
`respond_by` + `fines_enabled`, the RSVP history (`attendance_log`), poll votes and waivers
(`fine_waivers`); `fine_payments` marks a fine paid. The one stored kind: fines the Finemaster adds by hand (`manual_fines`, 042 — player, reason, `amount_cents`, `fined_at` = the date incurred, backdatable via `finedAtFromDate`; buttons under Reason fill editable starter text from `PRESET_FINE_REASONS` / `presetFineReason()`, worded like the automatic headings; "Add fine" on the Fines tab, `addFine`), waived/paid with `item_type`/`reason` `manual`. Deleting a fine charged by mistake (`deleteFine`, unlike waiving it's gone for everyone): a manual fine's row is deleted; a derived one is recorded in `fine_deletions` (044) and `computeFines` skips it (it still blocks a second fine on that entry). The Fines tab shows one month, but its card's "All months" total and the WhatsApp copy cover everything still owed. Amounts are per fine (`Fine.amount`). Expected to reply: every active squad member for games,
trainings and team events (app account or not — admins add sheet replies, before the deadline or they count late);
polls only expect players with an account. Waiving and paying are Finemaster-title/superadmin only
(`can_manage_fines()`, 035; actions in `app/dashboard/fines/actions.ts` start with `requireFineManager()`). At most one fine per player per entry. RSVP
`maybe` is shown as "Update later" (`RSVP_LABEL`): anyone still on it 24h before the start (or at the
respond-by, if later) gets a late reply (`undecided`). Their countdown shows that later time (`myRespondBy()` in `lib/fines.ts`), so picking Update later on time visibly buys time. Late change (`computeFines`): only backing out of I'm in (to Out or Update later) inside the last-minute window
(`inLateWindow`: decide-by → start, fines on) is fined, at the last such change; back on I'm in before the start clears it.
In that window Update later is greyed out (kept by anyone already on it; `canPickUpdateLater`, also enforced in
`setAttendance`), and a back-out first asks Keep I'm in / Change anyway (`useLateChangeConfirm`, `components/LateChangeConfirm.tsx`). `attendance.reason` (033/046) is an optional,
squad-visible note on your answer: "why I'm out" on Out, or e.g. "15 min late" on I'm in (`components/AttendanceNote.tsx`,
`setAttendanceNote`; shown in the event's attendance list). Changing the answer clears it (trigger), Update later never has one.
The I'm in note locks 24h before the start (`attendingNoteLocked`; the 046 trigger rejects a new/changed one for app writes,
admins included, clearing allowed) so it can't announce lateness last minute; the Out reason never locks. No fines come from it.

Players: `cap_number` is the permanent debut order (#1 is the honorary cap for everyone before 2016,
#2 the first recorded debutant; 028–032) with `debut_game_id` (031). Players without an email yet are
"pending" (012). A BEFORE UPDATE guard (017/020/043) limits a player's self-edits to preferred name, date
of birth, positions and photo; photos (`photo_path`, public `player-photos` bucket) live in their
player's folder (`{player id}/…`) — admins write anyone's, players only their own (043). Seasons record different stats (`seasons.recorded_stats`, 024) and
can be cancelled (`cancelled_reason`, 026 — 2020/2021 COVID).

Cancelled / postponed (038): `games.status` (`scheduled` | `cancelled` | `postponed`), `training_sessions.status`
and `team_events.status` (`scheduled` | `cancelled`) plus a required `status_reason` (shown on the event card) and a
trigger-stamped `cancelled_at` (040). Admins set it from Edit in the event
details (`setEventStatus`, `components/EventStatusControls.tsx`; Reinstate sets `scheduled`) instead of deleting. Such an
entry counts for nothing: a check constraint keeps a non-scheduled game's `result` NULL (so no appearances/CS/record),
`set_match_score()` and `ensure_potm_polls()` skip it, a trigger rejects app RSVPs to it (existing rows kept), and
Home's attendance %/next up/day banner filter `status = 'scheduled'` (`lib/event-status.ts:isScheduled`). Fines issued
before `cancelled_at` stay; none are issued after it (`computeFines`, `FineEntry.cancelledAt`).

Tour and What's new (045): `player_onboarding` (one row per account, own row only: `tour_done_at`, `seen_release`).
Every player, new or existing, gets the spotlight tour on Home until they finish or skip it once (`tour_done_at`;
`lib/tour.ts`, targets are `data-tour="…"` attributes, a missing target's step is skipped); after that only Profile →
Take the tour starts it. Releases in `lib/whats-new.ts` newer than `seen_release` open the What's new modal, right
after the tour for an existing player; items with `only: 'admin'` / `only: 'fines'` go to admins / fine managers
only. A new account (no row) has its tour count as seeing every current release (`finishTour(markSeen)`,
`markWhatsNewSeen` in `app/dashboard/profile/actions.ts`). Profile has Take the tour / What's new.
Vercel production saves onboarding to Supabase. Preview and local builds keep their changes in
per-player cookies for the current origin, so testing a release leaves production acknowledgments alone.

All tables have RLS enabled. `is_admin()` SQL function used in policies.

## Local dev
```bash
npm install
npm run dev   # http://localhost:3000
```

Env vars in `.env.local` (gitignored):
```
NEXT_PUBLIC_SUPABASE_URL=https://hvclbymllcqotvanbukx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_LuLhf_qZ_OVExwuwv74lmg_YZ3C2XWW
SUPABASE_SERVICE_ROLE_KEY=...        # server only — invite/reset link generation
NEXT_PUBLIC_SITE_URL=http://localhost:3000   # origin used in setup/reset links
NEXT_PUBLIC_DEV_LOGIN_EMAIL=...      # dev shortcut: typing admin/admin signs in as this account
NEXT_PUBLIC_DEV_LOGIN_PASSWORD=...   #   (development builds only)
```

## Git workflow
**Work on a branch and open a PR — never commit to `main` directly.** Vercel builds a preview for every PR and
deploys `main` to production when a PR is merged.
```bash
git switch -c feat/short-name        # or fix/…, chore/…, docs/…
git add <changed files>
git commit -m "description of change"
git push -u origin HEAD
gh pr create --fill
```
- Commit each finished item as its own commit; every session that modifies code ends with its branch pushed and a PR open.
- Merge only when Jeremy says so.
- The Supabase project is shared with production. Additive migrations (new columns, functions) can be applied before
  merging; anything the code on `main` can't handle yet (dropped/changed policies, columns, functions) waits until the
  PR is merged and the Vercel production deploy has succeeded.

## Deployment (Vercel)
1. Env vars must be added manually in Vercel project settings (they're gitignored)
2. Supabase → Authentication → URL Configuration must include the Vercel domain in Site URL and
   Redirect URLs (for the `/auth/callback` flow; invite/reset links go token_hash → `/auth/confirm`
   and are built from `NEXT_PUBLIC_SITE_URL`)

## Current state
- Live on Vercel; auto-deploys from `main`
- Schema: migrations 001–045 applied. Jeremy is the superadmin. The live DB has drifted from `001_initial_schema.sql` —
  `players.position` is `text[]` (FWD/MID/DEF/GK), `players.date_of_birth` added,
  `player_stats` has goals_fg/goals_pc/goals_ps (field goal / penalty corner / penalty stroke)
  with `goals` as a generated total, plus assists. Appearances (APP) are derived from attendance
  rows on played games, not stored. Clean sheets are derived too — GK attended a played game with
  goals_against = 0, computed in `lib/stats.ts` — the stored `player_stats.clean_sheet`
  column is legacy and no longer read
- Both areas have the same six tabs: Home, Schedule (games, trainings, team events + RSVP),
  Polls (incl. POTM voting), Squad (+ player profiles), Fines, Profile. Admin-only: adding/editing
  players, invites, scheduling, team lists, poll management. Superadmin-only: closing a season. Finemaster title/superadmin-only: adding, waiving, paying and deleting fines
- Login: dev shortcut admin/admin maps to `NEXT_PUBLIC_DEV_LOGIN_*` in `.env.local`, dev builds only
- Seed data: historical caps 2016–2025 (2020/2021 cancelled) and the 2026 season, using the real roster
- Debug mode (superadmin only, `isDebugRole()`): double-tap the ADMIN badge in the top bar — switch to
  player view (`ora-view` cookie, middleware bypass) or set a preview date (`ora-preview-date` cookie read
  by `lib/preview.ts:getNow()`; server pages pass `now` down to client components). Middleware forwards
  `x-ora-debug` for superadmins only; without it both cookies are ignored and cleared

## Conventions
- Dates are stored timestamptz and always displayed in Singapore time via `lib/format.ts`
- Page pattern: server `page.tsx` fetches → passes to a `'use client'` component; mutations
  are server actions in a sibling `actions.ts`, using `lib/action-helpers.ts`: every admin
  action starts `const supabase = createClient()` + `await requireAdmin(supabase)` (a test
  enforces it), `requirePlayerId()` for "me", and `revalidateTabs('schedule', 'home', …)` to
  refresh a tab in both areas
- Declare every action as `export const addGame = action(async (data: GameInput) => { … })` and
  call it as `await unwrap(addGame(data))` (`lib/action-result.ts`). Production builds replace a
  thrown action error with a generic message; `action()` returns it as a value and `unwrap`
  re-throws it in the browser with the real message, so plain `throw new Error('…')` in an action
  reaches the user. Tests enforce both
- Admin and player routes render one shared server view per tab (`components/*View.tsx`, e.g.
  `<HomeView basePath="/admin" />`); `basePath="/admin"` turns on the admin controls. Keep route
  `page.tsx` files as thin wrappers and put new tab features in the shared view/client
- Use `getNow()` (not `new Date()`) for "now" in server pages, `getRequestUser()` for the signed-in
  user, and `fetchAll()` for any select that can pass 1000 rows
- Game `result` is derived from the score: `deriveResult()` when admins save a game,
  `set_match_score()` when anyone enters a played match's score

## What's new (every major feature)
**Every PR that ships a major, user-visible feature adds a What's new release** in the same PR:
1. Add a release at the top of `RELEASES` in `lib/whats-new.ts`: `id` `YYYY-MM-short-name` (never renamed), `date`,
   1–5 items. Each item: a short `title`, a `body` of one or two sentences saying what it is and how to use it
   (≤ 160 chars, plain words, e.g. "+ Fine → pick the player…"), an `image`, and `only: 'admin'` (admins) or
   `only: 'fines'` (Finemaster title / superadmin) for features only they can use.
   Small fixes and tweaks don't get one.
2. Take the screenshots: add the release's shots to `SHOTS` in `scripts/whats-new-shots.cjs` (page, setup steps,
   selectors to clip to), run `npm run dev`, then
   `SHOT_EMAIL=… SHOT_PASSWORD=… node scripts/whats-new-shots.cjs <release id>`. They land in
   `public/whats-new/<release id>/`: 390px-wide phone shots at 2x, clipped to the part that matters. Sign in with an
   account that has data and the right role (admin for admin items), and look at every image before committing.
3. Show Jeremy the screenshots and wording for approval before the PR merges.
4. If a feature adds or moves a Home element or a tab, check the tour (`lib/tour.ts`) still points at the right
   `data-tour` targets. `tests/onboarding.test.cjs` checks the release shape, that the images exist and that every
   tour target is tagged.

### Production rollout

Every new What's new release starts unseen for its intended audience in production. The app compares the
fresh release ID with the player's last production acknowledgment.

1. Give each release a fresh ID. Keep Vercel's **Automatically expose System Environment Variables**
   enabled so the app can identify production through `VERCEL_ENV=production`.
2. Test the popup in preview. Dismissing it or completing the tour saves to the preview's cookies.
   Production reads and writes its own acknowledgments in Supabase, so routine rollouts require no reset.
3. After Vercel deploys, use an eligible account with a completed tour to verify the popup opens on
   Home. Dismiss it, then refresh and verify it stays closed. Keep acknowledgments made after launch.

If a legacy preview already wrote the incoming ID to Supabase, before merging restore only those rows
to the previous production release ID (or `NULL` for the first release). Preserve the tour and older
acknowledgments, and verify that no rows still have the incoming ID.

## Tests
```bash
npm test        # node --test tests/*.test.cjs (passing just tests/ fails to load)
npm run lint    # next/core-web-vitals (.eslintrc.json); next build also lints and fails on errors
```
Many tests are source-pattern regexes on component markup, so UI changes usually need test
updates — run them before every commit.

## UI Preferences
- Squad: cards with stats inline on touch layouts ("12G", value+label together); a sortable
  table on desktop (lg+)
- No pill/badge backgrounds — plain text. One exception: role tags (`components/RoleTag.tsx`), after names
  and in the top bar (your own) — each title is a chip tinted its own colour (`.liga-role-<title>`), an
  untitled Admin a grey chip (`.liga-role-chip`), the Superadmin tag a shimmering teal-to-violet chip
- Card/sanction indicators use shapes: green ▲, yellow ■, red ● with count always shown (even 1)
- Mobile-first, compact, legible
- Sort: user row first, then alphabetical only (no position grouping)
- G and A lead; FG/PC/PS are a quieter breakdown of G
- Position-based stat visibility: GK shows CS, outfield shows G/A (+ FG/PC/PS), both shows all;
  APP for everyone; goals, goal types, assists, cards and POTM only where the season recorded them
- Clean sheets derived from game score + GK attendance (not seed data)
- When Jeremy describes data columns/fields, he's clarifying DATA MAPPING, not requesting a UI redesign. Don't rebuild components — update data only. Ask before changing UI.

<!-- code-review-graph MCP tools -->
## MCP Tools: code-review-graph

**IMPORTANT: This project has a knowledge graph. ALWAYS use the
code-review-graph MCP tools BEFORE using Grep/Glob/Read to explore
the codebase.** The graph is faster, cheaper (fewer tokens), and gives
you structural context (callers, dependents, test coverage) that file
scanning cannot.

When a graph tool accepts `repo_root`, pass this repository's absolute root
explicitly. Hermes uses one shared MCP server for several repositories; relying
on the server process's working directory can query the wrong project.

### When to use graph tools FIRST

- **Exploring code**: `semantic_search_nodes` or `query_graph` instead of Grep
- **Understanding impact**: `get_impact_radius` instead of manually tracing imports
- **Code review**: `detect_changes` + `get_review_context` instead of reading entire files
- **Finding relationships**: `query_graph` with callers_of/callees_of/imports_of/tests_for
- **Architecture questions**: `get_architecture_overview` + `list_communities`

Fall back to Grep/Glob/Read **only** when the graph doesn't cover what you need.

### Key Tools

| Tool | Use when |
| ------ | ---------- |
| `detect_changes` | Reviewing code changes — gives risk-scored analysis |
| `get_review_context` | Need source snippets for review — token-efficient |
| `get_impact_radius` | Understanding blast radius of a change |
| `get_affected_flows` | Finding which execution paths are impacted |
| `query_graph` | Tracing callers, callees, imports, tests, dependencies |
| `semantic_search_nodes` | Finding functions/classes by name or keyword |
| `get_architecture_overview` | Understanding high-level codebase structure |
| `refactor_tool` | Planning renames, finding dead code |

### Workflow

1. The graph auto-updates on file changes (via hooks).
2. Use `detect_changes` for code review.
3. Use `get_affected_flows` to understand impact.
4. Use `query_graph` pattern="tests_for" to check coverage.
