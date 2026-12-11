# ORA Hockey — Admin Manual

For coaches and managers with the **admin** role. Use the [user manual](user-manual.md) for signing in, marking your own attendance, viewing the squad, and voting in polls.

[Developer README](../README.md) · [User manual](user-manual.md)

## Roles and access

Players can view the schedule, squad, and polls, mark their own attendance, and vote. Admins can also add, edit, and delete players and events, and create, close, reopen, and delete polls. Admins are players too and can mark their own attendance and vote.

There are three roles: **player**, **admin** and **superadmin**. The **superadmin** is an admin who can also waive and settle fines, use [debug mode](#previewing-the-player-experience), and is the only one who can change anyone's role or titles.

**Titles** are committee jobs shown as tags after a player's name and in the top bar: Coaching, Fitness, Welfare, Equipment, Training and Finemaster. A player can have several. **Finemaster** lets them waive fines and mark them paid, even as a plain player; admins without it see fines but can't waive or settle them. The other titles are labels only - the role decides what someone can do, so a player with the Equipment title is still just a player. Admins without a title show **Admin**.

## Managing the club

### Seasons
Everything below works on the **season selected** in the season switcher (see the [user manual](user-manual.md#seasons)). New players, games and trainings go into that season.

**Past seasons are archived and read-only for everyone, admins included:** no Add Player, + Game / + Training, Edit, Delete, Update result, Team list or attendance buttons. The database rejects any change to an archived season that comes from the app. **Closing a season:** at the bottom of Home (superadmin only, while viewing the current season) is a **Danger zone** with **Close season**. It archives the current season, makes the next one (e.g. 2028) current, and carries the active players over with their jersey numbers. It asks three times: the button, **Yes, close 2027**, then typing `CLOSE`. If the season isn't in post-season yet, it warns how many upcoming games/trainings would be archived with it.

**Season phase** is worked out from the current season's fixtures and today's date (Singapore time) and shows on the Home season card: **Pre-season** (no fixtures yet, or before the first), **Season** (first to last fixture day), **Post-season** (after the last).

Corrections to a past season (and undoing a close) are done from the backend (Supabase SQL editor) - archiving is the `locked` flag on the season. The manual equivalent of Close season:

```sql
-- start a new season: add it, make it current, archive the old one, copy the squad
insert into seasons (label, starts_on, ends_on) values ('2028', '2028-01-01', '2028-12-31');
update seasons set is_current = false, locked = true where label = '2027';
update seasons set is_current = true where label = '2028';
insert into season_players (season_id, player_id, jersey_number)
select (select id from seasons where label = '2028'), player_id, jersey_number
from season_players where season_id = (select id from seasons where label = '2027')
on conflict do nothing;
```

### Home
Admins see the same Home as players (see the [user manual](user-manual.md#home)): the season record, your own stats, what's next, the last result, and any open polls.

### Squad
Manage the roster.

- **+ Add Player** (top right) adds a player to the selected season's squad - full name, preferred name, email, jersey number, position(s) (FWD / MID / DEF / GK), and, for the superadmin, their role. Everyone else adds plain players; the superadmin sets roles and titles later. Jersey numbers are kept per season; positions belong to the player across all seasons.
- **Email is optional.** Leave it blank to add someone before their onboarding details are in. Their profile's **Account** panel shows **Pending**. Use **Save email** there to add their email and reveal the **Invite link**. Once a player has an account, their login email can't be changed from the app.
- **Past players:** untick **Add to the MHL1 2027 squad** to add someone who isn't playing this season - they're created inactive and in no season. Attaching them to an archived season (e.g. 2026) is a backend change: send the names and seasons to whoever manages the database.
- **+ Existing Player** adds players who are already on the books but not in this season's squad (e.g. back after a season out). Tick one or more and tap **Add**. They're marked active, with their last jersey number. The button only shows when someone is missing from the squad.
- **Removing a player from a season:** open their profile → **Squad** panel → **Remove from 2027**. This is only offered while they have no appearances or stats that season; their RSVPs for the season's upcoming events are cleared too. Once they've played, the panel offers **Mark inactive** instead, which hides them from the squad list but keeps their numbers in the leaderboards. A player who isn't in the squad gets **Add to 2027** in the same panel.
- These squad controls are admin-only and only appear for the current (open) season; archived seasons can't be changed.
- Use **Show inactive** to include inactive players in the list. A past season always lists its whole squad.
- Season stats, **Top Scorers** and **Top Assists** are shown here just like the player view, driven by the selected season. On a computer the roster is a sortable table.

Open a player from Squad to view their account status and available links in the **Account** panel at the bottom of their profile.

- **Invite link** creates their account and gives you a private one-time setup link - copy it or share straight to WhatsApp. The player opens it and picks their own password. Links expire after 24 hours; generating a new one is always one tap.
- **Password reset link** does the same for players who already have an account and got locked out (expires after 1 hour).
- Generate links as you send them (don't stockpile them the night before).

**Players who leave:** set them inactive rather than deleting them - inactive players keep their stats and history but drop out of the default roster, while deleting a player also deletes their stats, attendance, and votes. Untick **Active** in their **Edit** form (below).

**Editing a player:** open their profile and tap the **pencil** (top right). You can change full name, preferred name, positions, jersey number, role, titles, date of birth, year joined and **Active**. A few rules:
- **Positions** belong to the player, the same in every season - tick every position they play.
- **Jersey number** is per season: the field shows which. In the selected season's squad it's that season's number (read-only for an archived season); otherwise it's the number they'll take into the next season they join.
- **Email** can only be set or changed before they have an account - after that it's their login.
- **Role** and **titles** are greyed out unless you're the superadmin, who can't change their own role (so they can't lock themselves out).

### Schedule
- **+ Event** / **+ Training** / **+ Game** add to the season's schedule. A game has an opponent, date/time, venue, home/away, notes and a **League / Friendly** switch. A training has date/time, venue and notes. An **event** is anything else - a gathering, meeting, social - and needs a **title** plus date/time; venue and notes are optional. Players can RSVP to all three. Each can also have an optional **Ends at** time (pick a time on the same day; one earlier than the start means it runs past midnight) and **Report early by** minutes, shown under the date and time as e.g. *Report 08:45 · 15 min early*. **Friendlies don't count** towards the season record, player stats or leaderboards - you can still enter their score, scorers and cards.
- **Respond by + Fines:** every game, training and event has a **Respond by** deadline, filled in from the club rule as you pick the date - Thursday 23:59 before a weekend game/training, Sunday 23:59 before a weekday training, 72 hours before a weekday game, 72 hours after posting for an event. It follows the date until you change it by hand (**Use club rule** puts it back). The **Fines ($5)** switch is on by default for games and trainings, **off for events**, and off for anything you add after its deadline has already passed. Clear the deadline or switch fines off for casual entries.
- Each row shows the headcount on the right - *attending* for upcoming events, *attended* for past ones.
- **Tap any event** to open the detail view (on a computer it opens in the panel beside the list). As an admin you get an **Edit** button that turns the fields into editable inputs. Use **Save** to save your edits or **Cancel** to close the form. You can also **delete** the event (this also removes its attendance and stats).
- **Edit attendance for player** (in an event's Attendance) records someone's reply for them, e.g. from the group chat: pick the player and their answer, with an optional note for **I'm in** (e.g. *15 min late*) or reason for **Out**. Like players, you can't add or change an I'm in note from 24h before the start.
- **Cancel or postpone instead of deleting.** In **Edit**, below the fields: **Cancel training**, **Cancel event**, or for a match **Cancel match** / **Postpone match**. You must give a reason, which is shown on the event card. The entry stays on the schedule, struck through with "Cancelled" or "Postponed" and the reason, RSVPs close (existing answers are kept), and it doesn't count for appearances, attendance %, a result or POTM. **Fines:** any already issued (a reply deadline that had passed, a late change that happened) stay; no new ones are issued after you cancel. A match with a score can't be cancelled until you clear the score in Edit. To bring it back (for a postponed match, set the new date first), open Edit again and tap **Reinstate**.
- For games, **Update result** (available once the match has started) records the score, scorers, assists, and cards - the W/D/L result is worked out from the score - and **Team list** picks and publishes the match squad.

### Polls
- **+ New Poll** creates a poll: a question, 2-6 options, an optional close date, and a **Respond by** deadline (72 hours after posting, or the close date if that's sooner) with a **Fines ($5)** switch - on by default; switch it off for casual polls. **Anonymous voting** is on by default: nobody, admins included, sees what anyone picked. Untick it to show who picked each option. This can't be changed once the poll exists.
- Open polls can be **Closed** (or reopened), and any poll can be **Deleted** (votes included).
- Admins vote in polls just like players do.
- The vote count on each poll (e.g. *12 voted · 18 haven't · 2 late*) opens a list of who has voted (with when) and who hasn't from the current season's active squad, with late voters in red. On an open poll, the copy button **Hasn't voted** (left of **Active**) copies those names for chasing in a group chat. Players have the same button, and an event's details have a **Hasn't responded** copy button at the top of Attendance.

### Fines
The **Fines** tab (between Squad and Profile). Fines are worked out by the app from the deadlines, each player's RSVP history and poll votes - nothing to enter by hand:
- **Late reply** - first reply after the deadline, or none at all (counted in the month the deadline passed). Also a player still on **Update later** 24 hours before the start (or at the deadline, if that's later) - shown as *Still on Update later*.
- **Late change** - a player backing out of their own **I'm in** (to Out or Update later) in the 24 hours before the start, or after the Reply by if that's later (counted in the month of the change). Switching to I'm in is never fined, and a player back on I'm in before the start isn't fined. Players see a warning before they back out, and **Update later** can't be picked in those last 24 hours. The app can't see who PM'd the coaching committee, so every such change is fined - the Finemaster waives the ones who did.
- At most one fine per player per event - the first one that applies.
- For the Finemaster (and superadmin), each outstanding fine has **Paid** and **Waive**. **Waive** asks for a reason (e.g. *PM'd Ish before changing*), which shows on the fine for everyone. Paid and waived fines are greyed out and keep an **Undo**.
- **Delete** (Finemaster and superadmin) removes a fine charged by mistake, for everyone, as if it was never charged. To excuse a fine but keep it on record, waive it instead. A delete can't be undone from the app.
- **+ Fine** adds a fine by hand: player, **Date incurred** (today by default; pick an earlier date to backdate it), reason and amount. The fine counts towards that date's month. Under **Reason**, the buttons **Late reply**, **Late change**, **Late arrival**, **No-show** and **Forgot kit** fill in starter text worded like the automatic fines, e.g. *Late arrival · Training · Tue 24 Nov* (the date comes from Date incurred). It's only a guide: edit it to fit, e.g. change Training to Match, or type your own.
- The card under the month says **Outstanding** (with the amount still owed that month) or **Settled** once every fine is paid or waived. Underneath, **All months** is what's still owed across every month. Players who still owe are listed first and open; settled players collapse.
- **Copy all outstanding for WhatsApp** copies what each player still owes across every month, not just the one on screen, to paste into a message.
- Every active squad member can be fined for games, trainings and events, app account or not, so add sheet replies **before the reply deadline**: a reply added after it counts as late. Polls only fine players with an app account. Only the Finemaster and the superadmin see the + Fine, Paid, Waive and Delete buttons.

### Profile
The same Profile tab every player has (see the [user manual](user-manual.md#profile)): your card, details you can edit, stats by season, **Take the tour** / **What's new**, and **Sign out**. Admins get a few extra tour steps (the admin area, adding events, players and polls).

**Player photos:** open a player in **Squad** → **Edit** → **Photo** → **Upload photo** (or **Replace** / **Remove**). It's saved straight away (separately from the form's Save) and shows immediately - portrait photos work best, the card crops to the top. Only admins can upload.


## Previewing the player experience

Superadmins can double-tap the **ADMIN** badge in the top bar to open **debug mode**. You can switch to the player view to check what the squad sees, or set a preview date for the season. For other admins the badge is just a label.
