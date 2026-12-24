-- Phase 8 payments review: a refund message from Paystack is only a prompt to read the refund
-- back, refunds waiting on an operator keep being checked, and problems are warned about even
-- if the jobs function never runs.

-- ───────────── Which refund a message is about ─────────────
-- One of ours that was sent and isn't finished. provider_id is null while Paystack's answer to
-- sending it is still unknown. The message's own state is never recorded (docs/13).
drop function find_refund(text, text, bigint);
create function open_refund(p_provider_id text, p_transaction_reference text)
returns table (refund_id uuid, provider_id text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.provider_id
    from public.refunds r join public.payments p on p.id = r.payment_id
   where (r.provider_id = p_provider_id or p.reference = p_transaction_reference)
     and r.attempts > 0 and r.status in ('processing', 'needs_attention')
   order by r.provider_id = p_provider_id desc nulls last, r.created_at desc
   limit 1;
$$;
revoke all on function open_refund(text, text) from public, anon, authenticated;
grant execute on function open_refund(text, text) to service_role;

-- ───────────── claim_refunds ─────────────
-- As before, and once a day for a refund that needs attention:
--   check: read it back by Paystack's id (an operator may have finished it in the dashboard).
--   look:  Paystack's id is unknown. Look for it, but never send it.
create or replace function claim_refunds(p_limit integer)
returns table (refund_id uuid, transaction_reference text, amount_kobo bigint, mode text, provider_id text, created_at timestamptz)
language sql security definer set search_path = '' as $$
  with picked as (
    select r.id,
           case when r.status = 'requested' then 'send'
                when r.provider_id is not null then 'check'
                when r.status = 'needs_attention' then 'look'
                when r.attempts >= 8 then 'stuck'
                else 'find' end as mode
      from public.refunds r
     where r.status = 'requested'
        or (r.status in ('processing', 'needs_attention') and coalesce(r.claimed_at, r.created_at) < now() - case
              when r.status = 'needs_attention' then interval '1 day'
              when r.provider_id is null then interval '15 minutes'
              else interval '6 hours' end)
     order by r.status <> 'requested', r.created_at
     limit greatest(p_limit, 0)
       for update of r skip locked),
  claimed as (
    update public.refunds r
       set status = case picked.mode when 'stuck' then 'needs_attention'::public.refund_status
                                     when 'send' then 'processing'::public.refund_status
                                     else r.status end,
           claimed_at = now(), attempts = r.attempts + 1
      from picked where r.id = picked.id
    returning r.id, r.payment_id, r.amount_kobo, picked.mode, r.provider_id, r.created_at)
  select c.id, p.reference, c.amount_kobo, c.mode, c.provider_id, c.created_at
    from claimed c join public.payments p on p.id = c.payment_id;
$$;

-- refund_sent: also when a refund that needed attention is found at Paystack.
create or replace function refund_sent(p_refund uuid, p_provider_id text) returns void
language sql security definer set search_path = '' as $$
  update public.refunds set provider_id = coalesce(provider_id, p_provider_id), claimed_at = now()
   where id = p_refund and status in ('processing', 'needs_attention');
$$;

-- ───────────── Warnings that don't depend on the jobs function ─────────────
-- Counts only, so nothing personal reaches the database log. Refunds count as late after 30
-- minutes unsent, or 14 days unfinished; failed ones and payouts already paid for a booking
-- cancelled since are counted for 7 days.
create function warn_operator() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare counts jsonb;
begin
  select jsonb_build_object(
    'refunds_not_sent', count(*) filter (where status = 'requested' and created_at < now() - interval '30 minutes'),
    'refunds_needing_attention', count(*) filter (where status = 'needs_attention'),
    'refunds_unfinished', count(*) filter (where status = 'processing' and created_at < now() - interval '14 days'),
    'refunds_failed', count(*) filter (where status = 'failed' and coalesce(claimed_at, created_at) > now() - interval '7 days'),
    'paid_out_then_cancelled', (select count(*) from public.payouts o join public.bookings b on b.id = o.booking_id
       where o.status = 'paid' and b.status = 'cancelled' and b.cancelled_at > now() - interval '7 days'))
    into counts from public.refunds;
  if exists (select 1 from jsonb_each_text(counts) c where c.value <> '0') then
    raise warning 'operator_needed %', counts;
  end if;
  return counts;
end $$;
revoke all on function warn_operator() from public, anon, authenticated;
grant execute on function warn_operator() to service_role;
select cron.schedule('warn-operator', '7 * * * *', 'select public.warn_operator()');
