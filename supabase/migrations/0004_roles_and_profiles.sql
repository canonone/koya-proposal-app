-- 0004: roles (salesperson, manager, admin), profile names, admin_log.
-- Review, then run in the Supabase SQL editor. Safe to re-run.

-- 1. Roles ------------------------------------------------------------------
-- Drop whatever check constraint currently limits profiles.role (its generated name is not guaranteed).
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.profiles'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.profiles drop constraint %I', c.conname);
  end loop;
end $$;

update public.profiles set role = 'manager' where role = 'approver';

alter table public.profiles
  add constraint profiles_role_check check (role in ('salesperson', 'manager', 'admin'));

-- full_name already exists in 0001; this is a no-op there and keeps the file self-contained.
alter table public.profiles add column if not exists full_name text;

-- 2. Visibility helpers -----------------------------------------------------
-- The name is historical: "is_approver()" now means "can read ALL proposals" (manager or admin).
-- Every RLS policy from 0001 calls it, so they need no change.
create or replace function public.is_approver()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('manager', 'admin')
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  );
$$;

revoke execute on function public.is_approver() from public, anon;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_approver() to authenticated, service_role;
grant execute on function public.is_admin() to authenticated, service_role;

-- 3. New-user trigger: default salesperson, full_name from metadata when present ----
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), new.email),
    'salesperson'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- 4. admin_log: who did what to which account. Never holds passwords. --------
create table if not exists public.admin_log (
  id           uuid primary key default gen_random_uuid(),
  actor_id     uuid references public.profiles (id) on delete set null,
  action       text not null,
  target_email text,
  outcome      text not null check (outcome in ('success', 'failure')),
  message      text not null default '',
  created_at   timestamptz not null default now()
);

create index if not exists admin_log_created_at_idx on public.admin_log (created_at desc);

alter table public.admin_log enable row level security;

drop policy if exists admin_log_select_admin on public.admin_log;
create policy admin_log_select_admin on public.admin_log
  for select to authenticated
  using (public.is_admin());

-- Read-only for signed-in users; all writes come from the server (service role).
revoke all on public.admin_log from anon, authenticated;
grant select on public.admin_log to authenticated;
