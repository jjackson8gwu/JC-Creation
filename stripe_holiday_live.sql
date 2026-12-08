-- Additive holiday order tables. Do not apply to existing stores before release review.
begin;
create table if not exists public.holiday_live_orders (
  id uuid primary key,
  status text not null default 'pending' check (status in ('pending','paid','expired','failed')),
  checkout_snapshot jsonb not null,
  subtotal_cents integer not null check (subtotal_cents > 0),
  stripe_session_id text unique,
  paid_cents integer,
  tax_cents integer,
  stripe_event_id text unique,
  tax_review boolean not null default false,
  buyer_name text,
  buyer_email text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
alter table public.holiday_live_orders enable row level security;
revoke all on public.holiday_live_orders from public, anon, authenticated;
grant select on public.holiday_live_orders to authenticated;
grant all on public.holiday_live_orders to service_role;
drop policy if exists "Store owner reads holiday orders" on public.holiday_live_orders;
create policy "Store owner reads holiday orders" on public.holiday_live_orders
  for select to authenticated using (auth.jwt()->'app_metadata'->>'jcc_admin' = 'true');

create or replace function public.reserve_holiday_live(request_id uuid, snapshot jsonb, subtotal integer)
returns jsonb language plpgsql set search_path = '' as $$
declare r public.holiday_live_orders;
begin
  insert into public.holiday_live_orders(id, checkout_snapshot, subtotal_cents)
    values (request_id, snapshot, subtotal) on conflict (id) do nothing;
  select * into r from public.holiday_live_orders where id = request_id for update;
  if r.checkout_snapshot <> snapshot or r.subtotal_cents <> subtotal then
    return jsonb_build_object('ok', false);
  end if;
  return jsonb_build_object('ok', r.status = 'pending', 'status', r.status);
end;
$$;

create or replace function public.link_holiday_live(request_id uuid, session_id text)
returns jsonb language plpgsql set search_path = '' as $$
declare count_rows integer;
begin
  update public.holiday_live_orders set stripe_session_id = session_id
  where id = request_id and (stripe_session_id is null or stripe_session_id = session_id);
  get diagnostics count_rows = row_count;
  return jsonb_build_object('ok', count_rows = 1);
end;
$$;

create or replace function public.finish_holiday_live(
  request_id uuid, session_id text, outcome text, subtotal integer, paid_total integer,
  currency text, buyer text, email text, included_tax integer, stripe_event text, tax_complete boolean
) returns jsonb language plpgsql set search_path = '' as $$
declare r public.holiday_live_orders;
  shipping_cents integer := 0;
  delivery jsonb;
  needs_tax_review boolean;
begin
  select * into r from public.holiday_live_orders where id = request_id for update;
  if not found or (r.stripe_session_id is not null and r.stripe_session_id <> session_id)
     or outcome not in ('paid','expired','failed')
     or currency is distinct from 'usd' or stripe_event is null
     or stripe_event !~ '^evt_[A-Za-z0-9]+$' then
    return jsonb_build_object('ok', false);
  end if;
  if outcome = 'paid' then
    -- Stripe receives postage as a separate line, so its subtotal includes it.
    -- Only the amounts in the immutable server-built snapshot are accepted.
    delivery := r.checkout_snapshot->'delivery';
    if delivery->>'method' = 'shipping' then
      if delivery->>'shippingCents' is null or delivery->>'shippingCents' not in ('1000', '1300')
         or delivery->'contact'->'address'->>'country' is distinct from 'US' then
        return jsonb_build_object('ok', false);
      end if;
      shipping_cents := (delivery->>'shippingCents')::integer;
    elsif delivery->>'method' is distinct from 'pickup'
          or delivery->>'shippingCents' is distinct from '0' then
      return jsonb_build_object('ok', false);
    end if;
    if subtotal is distinct from r.subtotal_cents + shipping_cents then
      return jsonb_build_object('ok', false);
    end if;
    if r.checkout_snapshot->>'tax_behavior' = 'exclusive' then
      if included_tax is null or included_tax < 0 or tax_complete is distinct from true
         or paid_total is distinct from subtotal::bigint + included_tax then
        return jsonb_build_object('ok', false);
      end if;
    elsif paid_total is distinct from subtotal then
      return jsonb_build_object('ok', false);
    end if;
    needs_tax_review := tax_complete is distinct from true or included_tax is null
      or included_tax < 0 or included_tax > paid_total
      or ((delivery->>'method' = 'pickup' or delivery->'contact'->'address'->>'state' = 'NC')
          and included_tax = 0);
    if r.status <> 'paid' then
      update public.holiday_live_orders set status = 'paid', stripe_session_id = session_id,
        paid_cents = paid_total, tax_cents = case when included_tax between 0 and paid_total then included_tax else null end,
        tax_review = needs_tax_review, stripe_event_id = stripe_event, buyer_name = left(buyer, 200), buyer_email = left(email, 320), paid_at = now()
      where id = request_id;
    end if;
  elsif r.status = 'pending' then
    update public.holiday_live_orders set status = outcome, stripe_session_id = session_id
    where id = request_id;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.reserve_holiday_live(uuid, jsonb, integer) from public, anon, authenticated;
revoke execute on function public.link_holiday_live(uuid, text) from public, anon, authenticated;
revoke execute on function public.finish_holiday_live(uuid, text, text, integer, integer, text, text, text, integer, text, boolean) from public, anon, authenticated;
grant execute on function public.reserve_holiday_live(uuid, jsonb, integer) to service_role;
grant execute on function public.link_holiday_live(uuid, text) to service_role;
grant execute on function public.finish_holiday_live(uuid, text, text, integer, integer, text, text, text, integer, text, boolean) to service_role;
commit;
