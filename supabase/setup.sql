-- Habits sync: the records table, its security rules and its save function.
-- Exported from the live habit-app Supabase project on 2026-12-30.
-- Run in the Supabase SQL Editor to rebuild the database. Safe to re-run: it deletes no rows.
-- It does not change the columns of a records table that already exists.
-- No secrets in this file. Also turn off "Allow new users to sign up" (README, step 6).

create sequence if not exists public.records_seq;

create table if not exists public.records (
  user_id uuid default auth.uid() not null,
  store text not null,
  id text not null,
  data jsonb,
  deleted boolean default false not null,
  updated_at bigint not null,
  device text default ''::text not null,
  schema_version smallint default 3 not null,
  seq bigint default 0 not null,
  synced_at timestamp with time zone default now() not null,
  constraint records_id_check CHECK (((char_length(id) >= 1) AND (char_length(id) <= 200))),
  constraint records_pkey PRIMARY KEY (user_id, store, id),
  constraint records_store_check CHECK ((store ~ '^[a-z_]{1,40}$'::text)),
  constraint records_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS records_user_seq ON public.records USING btree (user_id, seq);

CREATE OR REPLACE FUNCTION public.push_records(p_rows jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  with incoming as (
    select distinct on (r.store, r.id)
           r.store, r.id,
           case when coalesce(r.deleted, false) then null else r.data end as data,
           coalesce(r.deleted, false) as deleted,
           r.updated_at,
           coalesce(r.device, '') as device,
           coalesce(r.schema_version, 3) as schema_version
    from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb))
         as r(store text, id text, data jsonb, deleted boolean, updated_at bigint, device text, schema_version smallint)
    where r.store is not null and r.id is not null and r.updated_at is not null
    order by r.store, r.id, r.updated_at desc, coalesce(r.device, '') desc
  ),
  written as (
    insert into public.records as t (user_id, store, id, data, deleted, updated_at, device, schema_version)
    select auth.uid(), i.store, i.id, i.data, i.deleted, i.updated_at, i.device, i.schema_version
    from incoming i
    on conflict (user_id, store, id) do update
      set data = excluded.data,
          deleted = excluded.deleted,
          updated_at = excluded.updated_at,
          device = excluded.device,
          schema_version = excluded.schema_version
      where (t.updated_at < excluded.updated_at
             or (t.updated_at = excluded.updated_at and t.device < excluded.device))
        and t.schema_version <= excluded.schema_version
    returning t.store, t.id
  )
  select jsonb_build_object(
    'saved', (select count(*) from written),
    'refused', coalesce((
      select jsonb_agg(to_jsonb(t) - 'user_id')
      from public.records t
      join incoming i on t.store = i.store and t.id = i.id
      where t.user_id = auth.uid()
        and not exists (select 1 from written w where w.store = i.store and w.id = i.id)
    ), '[]'::jsonb)
  );
$function$;

CREATE OR REPLACE FUNCTION public.records_stamp()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  new.seq := nextval('public.records_seq');
  new.synced_at := clock_timestamp();
  return new;
end;
$function$;

drop trigger if exists records_stamp on public.records;
CREATE TRIGGER records_stamp BEFORE INSERT OR UPDATE ON public.records FOR EACH ROW EXECUTE FUNCTION public.records_stamp();

alter table public.records enable row level security;

drop policy if exists "records: add own" on public.records;
create policy "records: add own" on public.records as PERMISSIVE for INSERT to authenticated
  with check ((( SELECT auth.uid() AS uid) = user_id));

drop policy if exists "records: change own" on public.records;
create policy "records: change own" on public.records as PERMISSIVE for UPDATE to authenticated
  using ((( SELECT auth.uid() AS uid) = user_id))
  with check ((( SELECT auth.uid() AS uid) = user_id));

drop policy if exists "records: read own" on public.records;
create policy "records: read own" on public.records as PERMISSIVE for SELECT to authenticated
  using ((( SELECT auth.uid() AS uid) = user_id));

revoke all on table public.records from public, anon, authenticated;

grant insert, select, update on table public.records to authenticated;

revoke all on sequence public.records_seq from public, anon, authenticated;

grant usage on sequence public.records_seq to authenticated;

revoke all on function public.push_records(jsonb) from public, anon, authenticated;

revoke all on function public.records_stamp() from public, anon, authenticated;

grant execute on function public.push_records(jsonb) to authenticated;
