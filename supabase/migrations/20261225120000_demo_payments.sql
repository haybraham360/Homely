-- The online demo (docs/13): pretend payments, for sample stays only. Paystack is never asked.
-- These tables stand in for Paystack's own records. confirm_payment() is still the only thing that
-- confirms a booking. Nothing here is reached unless the functions' DEMO_PAYMENTS setting is on.

create table demo_payments (
  id           bigint generated always as identity unique,
  reference    text primary key references payments (reference),
  status       text not null default 'abandoned' check (status in ('abandoned', 'success', 'failed')),
  -- What the create-booking function asked for, kept apart from our own payment record as
  -- Paystack's would be, so confirm_payment() still has something to compare.
  amount_kobo  bigint not null check (amount_kobo > 0),
  callback_url text not null,
  created_at   timestamptz not null default now()
);
create table demo_refunds (
  id          bigint generated always as identity primary key,
  reference   text not null references demo_payments (reference),
  amount_kobo bigint not null check (amount_kobo > 0),
  note        text not null,
  created_at  timestamptz not null default now()
);
create index demo_refunds_reference_idx on demo_refunds (reference);
alter table demo_payments enable row level security;
alter table demo_refunds enable row level security;
revoke all on demo_payments, demo_refunds from public, anon, authenticated;
grant select on demo_payments, demo_refunds to service_role;

-- Only for a sample stay, and only in a project where sample stays are allowed.
create function start_demo_payment(p_reference text, p_amount_kobo bigint, p_callback_url text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1
      from public.payments p
      join public.bookings b on b.id = p.booking_id
      join public.listings l on l.id = b.listing_id
     where p.reference = p_reference and p.status = 'initialized' and l.is_sample
       and (select allow_sample_listings from public.app_settings)
  ) then
    raise exception 'demo_refused';
  end if;
  insert into public.demo_payments (reference, amount_kobo, callback_url)
  values (p_reference, p_amount_kobo, p_callback_url);
end $$;

-- A paid one stays paid, whatever is pressed next.
create function answer_demo_payment(p_reference text, p_paid boolean) returns text
language sql security definer set search_path = '' as $$
  update public.demo_payments
     set status = case when status = 'success' or p_paid then 'success' else 'failed' end
   where reference = p_reference
  returning status;
$$;

create function refund_demo_payment(p_reference text, p_amount_kobo bigint, p_note text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  paid bigint;
  back bigint;
  made bigint;
begin
  select amount_kobo into paid from public.demo_payments
   where reference = p_reference and status = 'success' for update;
  select coalesce(sum(amount_kobo), 0) into back from public.demo_refunds where reference = p_reference;
  if paid is null or p_amount_kobo <= 0 or back + p_amount_kobo > paid then
    raise exception 'demo_refused';
  end if;
  insert into public.demo_refunds (reference, amount_kobo, note)
  values (p_reference, p_amount_kobo, p_note) returning id into made;
  return made;
end $$;

revoke execute on function start_demo_payment(text, bigint, text), answer_demo_payment(text, boolean),
  refund_demo_payment(text, bigint, text) from public, anon, authenticated;
grant execute on function start_demo_payment(text, bigint, text), answer_demo_payment(text, boolean),
  refund_demo_payment(text, bigint, text) to service_role;
