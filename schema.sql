-- Photo picker: tables, access rules and storage.
-- Supabase > SQL Editor > New query: paste all of this and press Run.
-- Running it again is safe.
--
-- Who can do what
--   Admin (the first user created in this project): makes albums, sees the invite code.
--   Members (signed up with the invite code): make albums, up to 300 photos each.
--   Admin and members alike see and change only their own albums.
--   Anyone with an album link: see that album's photos and vote. Nothing else.
--   Anyone with a pick link: the same, for the photos of that pick only.
--   Everyone else: nothing. Albums cannot be listed or searched.

create table if not exists public.members (
  user_id uuid primary key references auth.users on delete cascade,
  joined_at timestamptz not null default now()
);

create table if not exists public.settings (
  one boolean primary key default true check (one),
  invite text not null default replace(gen_random_uuid()::text, '-', '')
);
insert into public.settings default values on conflict do nothing;

create table if not exists public.albums (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  title text not null check (length(title) between 1 and 100),
  n int not null check (n between 1 and 999),
  open boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.photos (
  id uuid primary key default gen_random_uuid(),
  album_id uuid not null references public.albums on delete cascade,
  name text not null,
  path text not null unique check (path ~ '^[0-9a-f/-]+[.]jpg$'),
  thumb text not null unique check (thumb ~ '^[0-9a-f/-]+-s[.]jpg$'),
  position int not null
);
create index if not exists photos_album on public.photos (album_id, position);

-- A pick is a named selection from an album, or from another pick (parent_id).
-- It keeps its own list of photos, so later changes to the parent do not reach it.
create table if not exists public.picks (
  id uuid primary key default gen_random_uuid(),
  album_id uuid not null references public.albums on delete cascade,
  parent_id uuid references public.picks on delete set null,
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  title text not null check (length(title) between 1 and 100),
  photo_ids uuid[] not null check (cardinality(photo_ids) between 1 and 999),
  n int not null check (n between 1 and 999),
  open boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists picks_album on public.picks (album_id);
create index if not exists picks_parent on public.picks (parent_id);

-- Votes: the photos one person chose, one row for each person and link.
create table if not exists public.responses (
  id uuid primary key,
  album_id uuid not null references public.albums on delete cascade,
  name text not null check (length(name) between 1 and 60),
  photo_ids uuid[] not null,
  updated_at timestamptz not null default now()
);
create index if not exists responses_album on public.responses (album_id);
-- A vote sent through a pick link belongs to that pick; without a pick it belongs to the album.
alter table public.responses add column if not exists pick_id uuid references public.picks on delete cascade;
create index if not exists responses_pick on public.responses (pick_id);

create index if not exists albums_owner on public.albums (owner);

-- The admin is the first account in the project.
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.uid() = (select id from auth.users order by created_at, id limit 1), false)
$$;

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin() or exists (select 1 from public.members where user_id = auth.uid())
$$;

create or replace function public.owns_album(p_album uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_member() and exists (select 1 from public.albums where id = p_album and owner = auth.uid())
$$;

-- Limit per member: 300 photos, and 2 files (large and small) for each.
create or replace function public.can_add_file() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin() or (public.is_member() and
    (select count(*) from storage.objects where bucket_id = 'photos' and name like auth.uid()::text || '/%') < 600)
$$;

create or replace function public.check_photo_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() and (select count(*) from public.photos p join public.albums a on a.id = p.album_id where a.owner = auth.uid()) >= 300
  then raise exception 'photo_limit'; end if;
  return new;
end $$;
drop trigger if exists photo_limit on public.photos;
create trigger photo_limit before insert on public.photos for each row execute function public.check_photo_limit();

-- What the signed-in person may do. Only the admin gets the invite code.
create or replace function public.me() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('member', public.is_member(), 'admin', public.is_admin(),
    'used', (select count(*) from public.photos p join public.albums a on a.id = p.album_id where a.owner = auth.uid()),
    'invite', case when public.is_admin() then (select invite from public.settings) end)
$$;

create or replace function public.join_with(p_invite text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.settings where invite = p_invite) then return false; end if;
  insert into public.members (user_id) values (auth.uid()) on conflict do nothing;
  return true;
end $$;

-- A new code stops the old invite link. People who already joined stay.
create or replace function public.new_invite() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  update public.settings set invite = replace(gen_random_uuid()::text, '-', '') where one;
end $$;

-- Deletes a pick and its votes. Picks made from it move up one level.
create or replace function public.delete_pick(p_id uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  update public.picks set parent_id = (select parent_id from public.picks where id = p_id) where parent_id = p_id;
  delete from public.picks where id = p_id;
end $$;

alter table public.members enable row level security;
alter table public.settings enable row level security;
alter table public.albums enable row level security;
alter table public.photos enable row level security;
alter table public.picks enable row level security;
alter table public.responses enable row level security;

revoke all on public.members, public.settings, public.albums, public.photos, public.picks, public.responses from anon, authenticated;
grant select, insert, update, delete on public.albums, public.photos, public.picks to authenticated;
grant select, delete on public.responses to authenticated;

drop policy if exists "own albums" on public.albums;
create policy "own albums" on public.albums for all to authenticated
  using (owner = (select auth.uid()) and (select public.is_member()))
  with check (owner = (select auth.uid()) and (select public.is_member()));
drop policy if exists "own photos" on public.photos;
create policy "own photos" on public.photos for all to authenticated
  using (public.owns_album(album_id)) with check (public.owns_album(album_id));
drop policy if exists "own picks" on public.picks;
create policy "own picks" on public.picks for all to authenticated
  using (public.owns_album(album_id)) with check (public.owns_album(album_id));
drop policy if exists "own replies" on public.responses;
create policy "own replies" on public.responses for all to authenticated
  using (public.owns_album(album_id)) with check (public.owns_album(album_id));

-- What a link can do: read that one album or pick ...
create or replace function public.open_album(p_token text) returns json
language sql stable security definer set search_path = '' as $$
  with link as (
    select id as album_id, title, n, null::uuid[] as only_ids from public.albums where token = p_token and open
    union all
    select album_id, title, n, photo_ids from public.picks where token = p_token and open
  ), shown as (
    select p.* from public.photos p join link l on p.album_id = l.album_id and (l.only_ids is null or p.id = any (l.only_ids))
  )
  select json_build_object(
    'title', l.title,
    'n', least(l.n, (select count(*) from shown)),
    'photos', coalesce((
      select json_agg(json_build_object('id', s.id, 'path', s.path, 'thumb', s.thumb) order by s.position, s.id) from shown s), '[]'::json))
  from link l
$$;

-- ... and send one vote. p_response is a random id kept by the sender's browser,
-- so the same person can change their vote and nobody else can.
create or replace function public.send_picks(p_token text, p_response uuid, p_name text, p_photos uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare a public.albums; k public.picks; allowed uuid[]; want int;
begin
  select * into k from public.picks where token = p_token and open for update;
  if found then
    select * into a from public.albums where id = k.album_id;
  else
    select * into a from public.albums where token = p_token and open for update;
    if not found then raise exception 'album_closed'; end if;
  end if;
  if length(trim(coalesce(p_name, ''))) not between 1 and 60 then raise exception 'bad_name'; end if;

  select coalesce(array_agg(p.id), '{}') into allowed from public.photos p
    where p.album_id = a.id and (k.id is null or p.id = any (k.photo_ids));
  want := least(coalesce(k.n, a.n), cardinality(allowed));
  if want = 0 or p_photos is null or cardinality(p_photos) <> want
     or (select count(distinct i) from unnest(p_photos) i where i = any (allowed)) <> want
  then raise exception 'bad_picks'; end if;

  update public.responses set name = trim(p_name), photo_ids = p_photos, updated_at = now()
    where id = p_response and album_id = a.id and pick_id is not distinct from k.id;
  if not found then
    if (select count(*) from public.responses where album_id = a.id and pick_id is not distinct from k.id) >= 200 then raise exception 'album_full'; end if;
    insert into public.responses (id, album_id, pick_id, name, photo_ids) values (p_response, a.id, k.id, trim(p_name), p_photos);
  end if;
end $$;

revoke execute on function public.is_admin(), public.is_member(), public.owns_album(uuid), public.can_add_file(), public.check_photo_limit(),
  public.me(), public.join_with(text), public.new_invite(), public.delete_pick(uuid), public.open_album(text), public.send_picks(text, uuid, text, uuid[])
  from public, anon, authenticated;
grant execute on function public.is_admin(), public.is_member(), public.owns_album(uuid), public.can_add_file(),
  public.me(), public.join_with(text), public.new_invite(), public.delete_pick(uuid) to authenticated;
grant execute on function public.open_album(text), public.send_picks(text, uuid, text, uuid[]) to anon, authenticated;

-- Photo files. "public" means a file opens for whoever has its exact, random address.
-- Listing, uploading and deleting follow the rules below: only inside your own folder,
-- which is named after your user id.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 2097152, array['image/jpeg'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "photo picker read own" on storage.objects;
create policy "photo picker read own" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_member()));
drop policy if exists "photo picker add own" on storage.objects;
create policy "photo picker add own" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.can_add_file()));
drop policy if exists "photo picker delete own" on storage.objects;
create policy "photo picker delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_member()));
