-- 0002_section_versions.sql : Week 3 AI Proposal app, step 4.
-- Review, then run in the Supabase SQL editor (after 0001). Not run automatically.
-- Two functions so that saving a section version and undo are each ONE transaction that locks the
-- proposal row first. Two quick saves therefore queue up and cannot leave two current rows
-- (proposal_sections_one_current from 0001 is the backstop).

-- Save a new version of one section: next version number, becomes the only current row.
create or replace function public.save_section_version(
  p_proposal_id uuid,
  p_section_key text,
  p_title       text,
  p_content     text,
  p_source      text,
  p_instruction text
)
returns public.proposal_sections
language plpgsql
set search_path = public
as $$
declare
  v_next int;
  v_row  public.proposal_sections;
begin
  -- Serialise all changes to this proposal's sections.
  perform 1 from public.proposals where id = p_proposal_id for update;
  if not found then
    raise exception 'proposal % not found', p_proposal_id;
  end if;

  select coalesce(max(version), 0) + 1 into v_next
    from public.proposal_sections
   where proposal_id = p_proposal_id and section_key = p_section_key;

  update public.proposal_sections
     set is_current = false
   where proposal_id = p_proposal_id and section_key = p_section_key and is_current;

  insert into public.proposal_sections
         (proposal_id, section_key, title, content, version, is_current, source, instruction)
  values (p_proposal_id, p_section_key, p_title, p_content, v_next, true, p_source, p_instruction)
  returning * into v_row;

  return v_row;
end $$;

-- Undo: make an earlier version of a section the current one.
create or replace function public.set_current_section_version(
  p_proposal_id uuid,
  p_section_key text,
  p_version     int
)
returns public.proposal_sections
language plpgsql
set search_path = public
as $$
declare
  v_row public.proposal_sections;
begin
  perform 1 from public.proposals where id = p_proposal_id for update;
  if not found then
    raise exception 'proposal % not found', p_proposal_id;
  end if;

  perform 1 from public.proposal_sections
   where proposal_id = p_proposal_id and section_key = p_section_key and version = p_version;
  if not found then
    raise exception 'version % of section % not found', p_version, p_section_key;
  end if;

  update public.proposal_sections
     set is_current = false
   where proposal_id = p_proposal_id and section_key = p_section_key
     and is_current and version <> p_version;

  update public.proposal_sections
     set is_current = true
   where proposal_id = p_proposal_id and section_key = p_section_key and version = p_version
  returning * into v_row;

  return v_row;
end $$;

-- Only the server (service role) may call these.
revoke execute on function public.save_section_version(uuid, text, text, text, text, text)
  from public, anon, authenticated;
revoke execute on function public.set_current_section_version(uuid, text, int)
  from public, anon, authenticated;
grant execute on function public.save_section_version(uuid, text, text, text, text, text) to service_role;
grant execute on function public.set_current_section_version(uuid, text, int) to service_role;
