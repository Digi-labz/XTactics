-- XTactics optional live sync - Supabase schema
-- Paste this whole file into your Supabase project: Dashboard > SQL Editor > New query > Run.
-- Safe to run again (idempotent), also upgrades older XTactics schemas (groups). See SETUP_SUPABASE.md.
--
-- Privacy model (enforced by Row Level Security on the server, not by the app):
--   * Every phone signs in anonymously -> gets its own auth user id. No emails, no passwords.
--   * xt_items: you can read your own rows, rows marked is_global, rows of people you follow,
--     and rows that belong to a group you are a member of. You can only write/delete your own.
--   * xt_follows: you follow someone by opening their XTactics link while sync is on.
--   * xt_groups / xt_group_members: a named group with a short join code (e.g. K7M2QP).
--     Members see each other's synced items automatically - no links needed.
--   * xt_responses: you can read responses on events you can see, and write only your own.

create table if not exists public.xt_profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  profile_id  text not null,
  username    text not null check (char_length(username) between 1 and 40),
  callsign    text check (callsign is null or char_length(callsign) <= 40),
  updated_at  timestamptz not null default now()
);

create table if not exists public.xt_follows (
  follower   uuid not null references auth.users(id) on delete cascade,
  followee   uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower, followee),
  check (follower <> followee)
);
create index if not exists xt_follows_followee_idx on public.xt_follows (followee);

-- groups: named, joined by a short code (created via xt_create_group / xt_join_group below)
create table if not exists public.xt_groups (
  code        text primary key check (code ~ '^[A-Z0-9]{4,12}$'),
  name        text not null check (char_length(name) between 1 and 40),
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);

create table if not exists public.xt_group_members (
  group_code text not null references public.xt_groups(code) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  joined_at  timestamptz not null default now(),
  primary key (group_code, user_id)
);
create index if not exists xt_group_members_user_idx on public.xt_group_members (user_id);

create table if not exists public.xt_items (
  id          text primary key check (char_length(id) between 4 and 80),   -- item uid from the app
  owner       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind        text not null check (kind in ('pin', 'line', 'track')),
  is_global   boolean not null default false,
  group_code  text references public.xt_groups(code) on delete set null,    -- set when the owner syncs via a group
  data        jsonb not null check (octet_length(data::text) < 200000),    -- compact item (no photos)
  updated_at  timestamptz not null default now()
);
create index if not exists xt_items_owner_idx  on public.xt_items (owner);
create index if not exists xt_items_global_idx on public.xt_items (is_global) where is_global;
create index if not exists xt_items_group_idx  on public.xt_items (group_code) where group_code is not null;

create table if not exists public.xt_responses (
  event_id    text not null references public.xt_items(id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  profile_id  text,
  username    text check (username is null or char_length(username) <= 40),
  status      text not null check (status in ('going', 'omw', 'cant')),
  note        text check (note is null or char_length(note) <= 300),
  updated_at  timestamptz not null default now(),
  primary key (event_id, user_id)
);

-- upgrade an older xt_items that was created before groups existed
alter table public.xt_items add column if not exists group_code text references public.xt_groups(code) on delete set null;

alter table public.xt_profiles       enable row level security;
alter table public.xt_follows        enable row level security;
alter table public.xt_groups         enable row level security;
alter table public.xt_group_members  enable row level security;
alter table public.xt_items          enable row level security;
alter table public.xt_responses      enable row level security;

-- clean re-run
drop policy if exists xt_profiles_read   on public.xt_profiles;
drop policy if exists xt_profiles_write  on public.xt_profiles;
drop policy if exists xt_profiles_update on public.xt_profiles;
drop policy if exists xt_profiles_delete on public.xt_profiles;
drop policy if exists xt_follows_read    on public.xt_follows;
drop policy if exists xt_follows_insert  on public.xt_follows;
drop policy if exists xt_follows_delete  on public.xt_follows;
drop policy if exists xt_groups_read     on public.xt_groups;
drop policy if exists xt_groups_insert   on public.xt_groups;
drop policy if exists xt_groups_delete   on public.xt_groups;
drop policy if exists xt_gm_read         on public.xt_group_members;
drop policy if exists xt_gm_insert       on public.xt_group_members;
drop policy if exists xt_gm_delete       on public.xt_group_members;
drop policy if exists xt_items_read      on public.xt_items;
drop policy if exists xt_items_insert    on public.xt_items;
drop policy if exists xt_items_update    on public.xt_items;
drop policy if exists xt_items_delete    on public.xt_items;
drop policy if exists xt_resp_read       on public.xt_responses;
drop policy if exists xt_resp_insert     on public.xt_responses;
drop policy if exists xt_resp_update     on public.xt_responses;
drop policy if exists xt_resp_delete     on public.xt_responses;

-- profiles: names are visible to signed-in users of this project; you edit only yours
create policy xt_profiles_read   on public.xt_profiles for select to authenticated using (true);
create policy xt_profiles_write  on public.xt_profiles for insert to authenticated with check (id = auth.uid());
create policy xt_profiles_update on public.xt_profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy xt_profiles_delete on public.xt_profiles for delete to authenticated using (id = auth.uid());

-- follows
create policy xt_follows_read   on public.xt_follows for select to authenticated using (follower = auth.uid() or followee = auth.uid());
create policy xt_follows_insert on public.xt_follows for insert to authenticated with check (follower = auth.uid());
create policy xt_follows_delete on public.xt_follows for delete to authenticated using (follower = auth.uid() or followee = auth.uid());

-- groups: readable by members (joins happen through the SECURITY DEFINER functions below)
create policy xt_groups_read   on public.xt_groups for select to authenticated using (
  exists (select 1 from public.xt_group_members m where m.group_code = xt_groups.code and m.user_id = auth.uid())
);
create policy xt_groups_insert on public.xt_groups for insert to authenticated with check (created_by = auth.uid());
create policy xt_groups_delete on public.xt_groups for delete to authenticated using (created_by = auth.uid());

-- members: you see the member list of groups you belong to; you add/remove only yourself
create policy xt_gm_read   on public.xt_group_members for select to authenticated using (
  user_id = auth.uid()
  or exists (select 1 from public.xt_group_members me where me.group_code = xt_group_members.group_code and me.user_id = auth.uid())
);
create policy xt_gm_insert on public.xt_group_members for insert to authenticated with check (user_id = auth.uid());
create policy xt_gm_delete on public.xt_group_members for delete to authenticated using (user_id = auth.uid());

-- items: yours, global, from people you follow, or from one of your groups
create policy xt_items_read on public.xt_items for select to authenticated using (
  owner = auth.uid()
  or is_global
  or exists (select 1 from public.xt_follows f where f.follower = auth.uid() and f.followee = xt_items.owner)
  or exists (select 1 from public.xt_group_members m where m.group_code = xt_items.group_code and m.user_id = auth.uid())
);
create policy xt_items_insert on public.xt_items for insert to authenticated with check (
  owner = auth.uid()
  and (group_code is null or exists (select 1 from public.xt_group_members m where m.group_code = xt_items.group_code and m.user_id = auth.uid()))
);
create policy xt_items_update on public.xt_items for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
create policy xt_items_delete on public.xt_items for delete to authenticated using (owner = auth.uid());

-- responses: the sub-select on xt_items is itself filtered by xt_items_read,
-- so "visible event" means exactly the events you are allowed to see.
create policy xt_resp_read on public.xt_responses for select to authenticated using (
  exists (select 1 from public.xt_items i where i.id = xt_responses.event_id)
);
create policy xt_resp_insert on public.xt_responses for insert to authenticated with check (
  user_id = auth.uid() and exists (select 1 from public.xt_items i where i.id = xt_responses.event_id)
);
create policy xt_resp_update on public.xt_responses for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy xt_resp_delete on public.xt_responses for delete to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------- group functions
-- SECURITY DEFINER so a stranger can test a code / create a group without being able
-- to read anything else. They never touch data beyond groups + membership + your own rows.

-- create a group with a fresh 6-character code (no I/O/0 confusion), creator joins it. Returns the code.
create or replace function public.xt_create_group(gname text)
returns text language plpgsql security definer set search_path = public as $$
declare
  chars text[] := array['A','B','C','D','E','F','G','H','J','K','M','N','P','Q','R','S','T','U','V','W','X','Y','Z','2','3','4','5','6','7','8','9'];
  code text; i int;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  gname := left(coalesce(nullif(trim(gname), ''), 'XTactics group'), 40);
  loop
    code := '';
    for i in 1..6 loop code := code || chars[1 + floor(random() * array_length(chars, 1))::int]; end loop;
    -- FOUND is true only when this insert actually wrote a row (a free code)
    insert into xt_groups (code, name, created_by) values (code, gname, auth.uid())
      on conflict (code) do nothing;
    exit when FOUND;
  end loop;
  insert into xt_group_members (group_code, user_id) values (code, auth.uid()) on conflict do nothing;
  return code;
end $$;

-- join by code (idempotent). Returns the group name, or 'NOTFOUND'.
create or replace function public.xt_join_group(gcode text)
returns text language plpgsql security definer set search_path = public as $$
declare gname text;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  gcode := upper(trim(gcode));
  select name into gname from xt_groups where code = gcode;
  if gname is null then return 'NOTFOUND'; end if;
  insert into xt_group_members (group_code, user_id) values (gcode, auth.uid()) on conflict do nothing;
  return gname;
end $$;

-- leave a group and drop this phone's rows in it (their items disappear for the others).
create or replace function public.xt_leave_group(gcode text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  gcode := upper(trim(gcode));
  delete from xt_group_members where group_code = gcode and user_id = auth.uid();
  delete from xt_items where owner = auth.uid() and group_code = gcode;
end $$;

-- table privileges (Supabase normally grants these already; explicit for clarity). Nothing for "anon".
revoke all on public.xt_profiles, public.xt_follows, public.xt_groups, public.xt_group_members, public.xt_items, public.xt_responses from anon;
grant select, insert, update, delete on public.xt_profiles, public.xt_follows, public.xt_groups, public.xt_group_members, public.xt_items, public.xt_responses to authenticated;
revoke all on function public.xt_create_group(text), public.xt_join_group(text), public.xt_leave_group(text) from public;
grant execute on function public.xt_create_group(text), public.xt_join_group(text), public.xt_leave_group(text) to authenticated;

-- live updates (Realtime). Ignore "already member" if you run this twice.
do $$
begin
  begin alter publication supabase_realtime add table public.xt_items;          exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.xt_responses;      exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.xt_group_members;  exception when duplicate_object then null; end;
end $$;
