-- Step 6: double-send guard for send_attempts. Review, then run in the Supabase SQL editor (after 0001 and 0002).

-- 1. An attempt is written as 'pending' before the email is sent, then updated to success or failure.
--    Replace the outcome check from 0001 (success | failure) with one that also allows 'pending'.
do $$
declare c text;
begin
  for c in
    select con.conname
    from pg_constraint con
    where con.conrelid = 'public.send_attempts'::regclass
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%outcome%'
  loop
    execute format('alter table public.send_attempts drop constraint %I', c);
  end loop;
end $$;

alter table public.send_attempts
  add constraint send_attempts_outcome_check
  check (outcome in ('pending', 'success', 'failure'));

-- 2. At most ONE successful attempt per idempotency key ('<proposal_id>-<approval_round>').
--    Even if the application guard failed, the database would refuse a second success.
create unique index send_attempts_one_success_per_key
  on public.send_attempts (idempotency_key)
  where outcome = 'success';

-- No policy changes: send_attempts stays SELECT-only for signed-in users, written by the server.

-- 3. The send claim as ONE statement, so only one request can move a proposal to 'sending'.
--    Claims a proposal that is 'approved' or 'send_failed', or whose 'sending' claim is older than
--    5 minutes (stale recovery). Returns the claimed row, or NULL when nothing was claimed.
--    The set_updated_at trigger from 0001 stamps updated_at, which starts the 5-minute window.
create or replace function public.claim_proposal_send(p_proposal_id uuid)
returns public.proposals
language sql
volatile
set search_path = public
as $$
  update public.proposals
     set status = 'sending'
   where id = p_proposal_id
     and (status in ('approved', 'send_failed')
          or (status = 'sending' and updated_at < now() - interval '5 minutes'))
  returning *;
$$;

revoke execute on function public.claim_proposal_send(uuid) from public, anon, authenticated;
grant  execute on function public.claim_proposal_send(uuid) to service_role;
