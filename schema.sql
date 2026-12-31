-- Run once in a fresh Supabase project. No table write grants for API clients.
create table public.desk_history (
 owner uuid not null references auth.users(id) on delete cascade,
 revision integer not null check(revision between 1 and 250),
 saved_at timestamptz not null default clock_timestamp(),
 files jsonb not null check(jsonb_typeof(files)='array' and jsonb_array_length(files) between 1 and 40 and octet_length(files::text)<=750000),
 primary key(owner,revision)
);
alter table public.desk_history enable row level security;
revoke all on public.desk_history from public,anon,authenticated;
grant select on public.desk_history to authenticated;
create policy read_own_history on public.desk_history for select to authenticated using ((select auth.uid())=owner);
create or replace function public.save_desk(expected integer, packet jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); previous jsonb; n integer; f jsonb; oldfile jsonb; e jsonb;
begin
 if who is null then raise exception 'Sign in required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(who::text,0));
 select revision,files into n,previous from public.desk_history where owner=who order by revision desc limit 1;
 if expected is distinct from coalesce(n,0) then raise exception 'Revision changed. Reload to continue.'; end if;
 if jsonb_array_length(packet) <> (select count(distinct x->>'id') from jsonb_array_elements(packet)x) then raise exception 'Duplicate files'; end if;
 for oldfile in select * from jsonb_array_elements(previous) loop
   select x into f from jsonb_array_elements(packet)x where x->>'id'=oldfile->>'id';
   if f is null or not ((f->'log') @> (oldfile->'log')) or (oldfile->>'final' is not null and (f->>'final' is distinct from oldfile->>'final' or f->'docs' is distinct from oldfile->'docs')) then raise exception 'Audit history must be preserved'; end if;
 end loop;
 for f in select * from jsonb_array_elements(packet) loop
  if (f->>'id') !~ '^TF-[0-9]+$' or jsonb_typeof(f->'log') is distinct from 'array' or jsonb_typeof(f->'docs') is distinct from 'object' then raise exception 'Invalid file'; end if;
  if f->>'final' is not null then
   select x into e from jsonb_array_elements(f->'log')x where x->>'action'=f->>'final' limit 1;
   if e is null or length(trim(coalesce(e->>'why','')))<10 or e->'docs' is distinct from f->'docs' or e->>'actor' !~ ' / (Underwriter|Senior|CUO)$' then raise exception 'Signed decision required'; end if;
   if f->>'final'='Quote' and (coalesce((f#>>'{policy,tiv}')::numeric,0)<=0 or f#>>'{policy,tiv}' is distinct from e#>>'{result,tiv}' or e#>>'{result,tiv}' is distinct from e#>>'{result,scheduleTiv}' or e#>>'{result,recommendation}' is distinct from 'Quote' or (f#>>'{policy,tiv}')::numeric>case split_part(e->>'actor',' / ',2) when 'Underwriter' then 10000000 when 'Senior' then 50000000 when 'CUO' then 1e15 else 0 end) then raise exception 'Quote outside verified authority'; end if;
  end if;
 end loop;
 insert into public.desk_history(owner,revision,files) values(who,expected+1,packet);
 return expected+1;
end; $$;
revoke all on function public.save_desk(integer,jsonb) from public,anon;
grant execute on function public.save_desk(integer,jsonb) to authenticated;
select 'Tarnfield schema ready' as status;
