-- 0001_init.sql : Week 3 AI Proposal app, step 1.
-- Review, then run in the Supabase SQL editor. Matches DESIGN.md section 3.
-- All writes go through server routes using the service role (bypasses RLS).

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  email      text not null,
  full_name  text not null,
  role       text not null default 'salesperson'
             check (role in ('salesperson', 'approver')),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- proposals
create table public.proposals (
  id                   uuid primary key default gen_random_uuid(),
  created_by           uuid not null references public.profiles(id),
  status               text not null default 'draft'
                       check (status in ('draft','pending_approval','changes_requested',
                                         'approved','sending','sent','send_failed')),
  last_error           jsonb,                    -- {step, message, at}
  client_name          text,
  client_email         text,
  company_name         text,
  date_of_call         date,
  salesperson_name     text,
  client_needs_summary text,
  project_scope        text,
  goals_and_objectives text,
  recommended_services text,
  proposed_timeline    text,
  estimated_pricing    text,
  gaps                 jsonb not null default '[]'::jsonb,
  share_token          text not null unique
                       default encode(extensions.gen_random_bytes(24), 'hex'),
  approval_round       int  not null default 0,
  approved_by          uuid references public.profiles(id),
  approved_at          timestamptz,
  approval_comment     text,
  sent_at              timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index proposals_created_by_idx on public.proposals(created_by);
create index proposals_status_idx     on public.proposals(status);

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

create trigger proposals_set_updated_at
  before update on public.proposals
  for each row execute function public.set_updated_at();

-- ------------------------------------------------------ proposal_materials
create table public.proposal_materials (
  id             uuid primary key default gen_random_uuid(),
  proposal_id    uuid not null references public.proposals(id) on delete cascade,
  filename       text,                 -- null for pasted text
  mime_type      text,
  size_bytes     bigint,
  storage_path   text,                 -- null for pasted text
  extracted_text text,
  created_at     timestamptz not null default now()
);
create index proposal_materials_proposal_id_idx on public.proposal_materials(proposal_id);

-- ------------------------------------------------------- proposal_sections
create table public.proposal_sections (
  id          uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals(id) on delete cascade,
  section_key text not null,
  title       text not null,
  content     text not null,           -- markdown
  version     int  not null default 1,
  is_current  boolean not null default true,
  source      text not null check (source in ('generated','regenerated','manual')),
  instruction text,
  created_at  timestamptz not null default now(),
  constraint proposal_sections_unique_version unique (proposal_id, section_key, version)
);
create index proposal_sections_proposal_id_idx on public.proposal_sections(proposal_id);
-- Only one current version per section.
create unique index proposal_sections_one_current
  on public.proposal_sections (proposal_id, section_key)
  where is_current;

-- -------------------------------------------------------- proposal_events
create table public.proposal_events (
  id          uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals(id) on delete cascade,
  step        text not null check (step in ('intake','material','generate','regenerate',
                                            'edit','submit','approve','reject','document',
                                            'send','log')),
  outcome     text not null check (outcome in ('success','failure')),
  message     text,
  details     jsonb,
  actor_id    uuid references public.profiles(id),
  created_at  timestamptz not null default now()
);
create index proposal_events_proposal_id_idx on public.proposal_events(proposal_id);

-- ---------------------------------------------------------- send_attempts
create table public.send_attempts (
  id                  uuid primary key default gen_random_uuid(),
  proposal_id         uuid not null references public.proposals(id) on delete cascade,
  provider            text not null,
  to_email            text not null,
  subject             text,
  outcome             text not null check (outcome in ('success','failure')),
  provider_message_id text,
  error               text,
  idempotency_key     text not null,   -- '<proposal_id>-<approval_round>'
  created_at          timestamptz not null default now()
);
create index send_attempts_proposal_id_idx on public.send_attempts(proposal_id);

-- ------------------------------------------- new auth user -> profiles row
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
    coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), new.email),
    'salesperson'
  );
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ------------------------------------------------------------ RLS helpers
create or replace function public.is_approver()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'approver'
  );
$$;

-- ------------------------------------------------------------------- RLS
alter table public.profiles           enable row level security;
alter table public.proposals          enable row level security;
alter table public.proposal_materials enable row level security;
alter table public.proposal_sections  enable row level security;
alter table public.proposal_events    enable row level security;
alter table public.send_attempts      enable row level security;

-- SELECT-only policies. No insert/update/delete policies: writes use the service role.
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = auth.uid());

create policy proposals_select on public.proposals
  for select to authenticated
  using (created_by = auth.uid() or public.is_approver());

create policy proposal_materials_select on public.proposal_materials
  for select to authenticated
  using (exists (select 1 from public.proposals p
                 where p.id = proposal_id
                   and (p.created_by = auth.uid() or public.is_approver())));

create policy proposal_sections_select on public.proposal_sections
  for select to authenticated
  using (exists (select 1 from public.proposals p
                 where p.id = proposal_id
                   and (p.created_by = auth.uid() or public.is_approver())));

create policy proposal_events_select on public.proposal_events
  for select to authenticated
  using (exists (select 1 from public.proposals p
                 where p.id = proposal_id
                   and (p.created_by = auth.uid() or public.is_approver())));

create policy send_attempts_select on public.send_attempts
  for select to authenticated
  using (exists (select 1 from public.proposals p
                 where p.id = proposal_id
                   and (p.created_by = auth.uid() or public.is_approver())));

-- Table privileges: signed-in users may only read; anon gets nothing.
revoke all on public.profiles, public.proposals, public.proposal_materials,
              public.proposal_sections, public.proposal_events, public.send_attempts
  from anon, authenticated;
grant select on public.profiles, public.proposals, public.proposal_materials,
                public.proposal_sections, public.proposal_events, public.send_attempts
  to authenticated;

-- ---------------------------------------------------------------- storage
-- Private bucket; no policies on storage.objects, so only the service role can access it.
insert into storage.buckets (id, name, public)
values ('proposal-materials', 'proposal-materials', false)
on conflict (id) do update set public = false;
