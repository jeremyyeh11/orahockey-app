-- =============================================================
-- ORA Hockey — optional note on I'm in ("15 min late"), locked 24h before
-- Apply in: Supabase Dashboard → SQL Editor → Run (or via MCP)
-- =============================================================
--
--   attendance.reason  (033) now also holds a note while the answer is I'm in:
--                      lateness, leaving early… Same 200-character limit,
--                      visible to the whole squad. Kept while the answer is
--                      I'm in or Out; changing the answer clears it (unless the
--                      same write sets a new one, as the admin editor does), and
--                      Update later never has one.
--
--   Lock: from 24h before the start, app users (a JWT) can't set or change the
--   I'm in note, so it can't be used to announce lateness at the last minute.
--   Clearing it is allowed. SQL editor / service-role writes pass. Training
--   lateness stays a fine the Finemaster adds by hand; nothing here fines.
--
-- Re-run safe. Compatible with code that only uses the Out reason.
-- =============================================================

create or replace function public.clear_attendance_reason()
returns trigger language plpgsql set search_path = public as $$
declare
  starts_at timestamptz;
begin
  new.reason := nullif(btrim(new.reason), '');

  if new.status not in ('attending', 'not_attending') then
    new.reason := null;
  elsif tg_op = 'UPDATE'
    and new.status is distinct from old.status
    and new.reason is not distinct from old.reason then
    -- A new answer starts without the old one's note
    new.reason := null;
  end if;

  if new.status = 'attending'
    and new.reason is not null
    and (tg_op = 'INSERT' or new.reason is distinct from old.reason)
    and auth.uid() is not null then
    starts_at := case new.session_type
      when 'game' then (select game_date from games where id = new.session_id)
      when 'training' then (select session_date from training_sessions where id = new.session_id)
      when 'event' then (select event_date from team_events where id = new.session_id)
    end;
    if starts_at is not null and now() >= starts_at - interval '24 hours' then
      raise exception 'The I''m in note locks 24h before the start' using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists attendance_clear_reason on public.attendance;
create trigger attendance_clear_reason before insert or update on public.attendance
  for each row execute function public.clear_attendance_reason();
