begin;
-- The sandbox holds and old webhook functions stay in place across the production cutover.
alter table public.pickup_checkouts add column if not exists checkout_config jsonb;
alter table public.orders add column if not exists tax_included boolean not null default false;

create or replace function public.reserve_live_pickup_checkout(request_id uuid, requested jsonb, live_config jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare existing jsonb; result jsonb;
begin
  if live_config->>'recipe' is distinct from 'store-inclusive-v2'
    or live_config->>'livemode' is distinct from 'true'
    or coalesce(live_config->>'stripe_account_id', '') !~ '^acct_[A-Za-z0-9]+$'
    or coalesce(live_config->>'pickup_tax_location', '') !~ '^taxloc_[A-Za-z0-9]+$' then
      return jsonb_build_object('error','Live pickup checkout is unavailable.');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(request_id::text, 0));
  select checkout_config into existing from public.pickup_checkouts where id = request_id for update;
  if found and existing is distinct from live_config then
    return jsonb_build_object('error','This checkout has changed. Start a new checkout.');
  end if;
  result := public.reserve_pickup_checkout(request_id, requested);
  if not (result ? 'error') then
    update public.pickup_checkouts set checkout_config = live_config where id = request_id;
  end if;
  return result;
end $$;

create or replace function public.link_live_pickup_checkout(request_id uuid, session_id text)
returns jsonb language plpgsql set search_path = '' as $$
begin
  update public.pickup_checkouts set stripe_session = session_id
    where id = request_id and state = 'held'
      and checkout_config->>'recipe' = 'store-inclusive-v2'
      and session_id ~ '^cs_live_[A-Za-z0-9]+$'
      and (stripe_session is null or stripe_session = session_id);
  return jsonb_build_object('ok', found);
end $$;

create or replace function public.finish_live_pickup_checkout(
  request_id uuid, session_id text, is_paid boolean, subtotal integer, tax integer, total integer,
  currency text, buyer_name text, buyer_email text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  hold public.pickup_checkouts%rowtype;
  item record;
  expected bigint;
begin
  select * into hold from public.pickup_checkouts where id = request_id for update;
  if not found or hold.checkout_config->>'recipe' is distinct from 'store-inclusive-v2'
    or coalesce(session_id, '') !~ '^cs_live_[A-Za-z0-9]+$' or (hold.stripe_session is not null and hold.stripe_session <> $2) then
    return jsonb_build_object('ok', false);
  end if;
  if hold.state <> 'held' then
    return jsonb_build_object('ok', hold.state = case when is_paid then 'paid' else 'expired' end);
  end if;
  if is_paid then
    select sum(quantity * cents::bigint) into expected
    from jsonb_to_recordset(hold.items) as x(quantity integer, cents integer);
    if subtotal is distinct from expected or total is distinct from expected or currency is distinct from 'usd'
      or tax is null or tax < 0 or tax > total then
      return jsonb_build_object('ok', false);
    end if;
    insert into public.orders (customer_name, customer_contact, source, item_name, item_id,
      quantity, unit_price, pack_status, pay_status, notes, tax_amount, checkout_reference, tax_included)
    select buyer_name, buyer_email, 'online', name, id, quantity, cents / 100.0, 'Pending', 'Paid',
      'Local pickup · Stripe ' || $2,
      case when row_number() over(order by id) = 1 then tax / 100.0 else 0 end, $2, true
    from jsonb_to_recordset(hold.items) as x(id text, name text, quantity integer, cents integer);
  else
    for item in select * from jsonb_to_recordset(hold.items) as x(id text, quantity integer) order by id
    loop
      update public.products p set quantity = p.quantity + item.quantity where p.id = item.id;
      if not found then raise exception 'Held product no longer exists'; end if;
    end loop;
  end if;
  update public.pickup_checkouts
  set state = case when is_paid then 'paid' else 'expired' end, stripe_session = $2
  where id = request_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.finish_live_shipping_checkout(
  request_id uuid, session_id text, is_paid boolean, subtotal integer,
  tax integer, total integer, currency text
) returns jsonb language plpgsql set search_path = '' as $$
declare hold public.shipping_checkouts%rowtype; expected bigint; item record; delivery text;
begin
  select * into hold from public.shipping_checkouts where id = request_id for update;
  if not found or hold.checkout_config->>'recipe' is distinct from 'store-inclusive-v2'
    or coalesce(session_id, '') !~ '^cs_live_[A-Za-z0-9]+$' or (hold.stripe_session is not null and hold.stripe_session <> session_id) then
    return jsonb_build_object('ok', false);
  end if;
  if hold.state <> 'held' then
    return jsonb_build_object('ok', hold.state = case when is_paid then 'paid' else 'expired' end);
  end if;
  if is_paid then
    select sum(quantity * cents::bigint) into expected
      from jsonb_to_recordset(hold.items) as x(quantity integer, cents integer);
    if subtotal is distinct from expected + hold.shipping_cents or total is distinct from expected + hold.shipping_cents
      or tax is null or tax < 0 or tax > total
      or currency is distinct from 'usd' then return jsonb_build_object('ok', false); end if;
    delivery := concat_ws(', ', hold.customer->>'name', hold.customer->'address'->>'line1',
      nullif(hold.customer->'address'->>'line2', ''), hold.customer->'address'->>'city',
      hold.customer->'address'->>'state', hold.customer->'address'->>'postal_code', 'US');
    insert into public.orders(customer_name, customer_contact, source, item_name, item_id,
      quantity, unit_price, pack_status, pay_status, notes, shipping_amount, tax_amount, checkout_reference, tax_included)
    select hold.customer->>'name', concat_ws(' · ', hold.customer->>'email', hold.customer->>'phone'),
      'online', name, id, quantity, cents / 100.0, 'Pending', 'Paid',
      'USPS shipping · Ship to: ' || delivery || ' · Stripe ' || session_id,
      case when row_number() over(order by id) = 1 then hold.shipping_cents / 100.0 else 0 end,
      case when row_number() over(order by id) = 1 then tax / 100.0 else 0 end, session_id, true
    from jsonb_to_recordset(hold.items) as x(id text, name text, quantity integer, cents integer);
  else
    for item in select * from jsonb_to_recordset(hold.items) as x(id text, quantity integer) order by id loop
      update public.products p set quantity = p.quantity + item.quantity where p.id = item.id;
      if not found then raise exception 'Held product no longer exists'; end if;
    end loop;
  end if;
  update public.shipping_checkouts set state = case when is_paid then 'paid' else 'expired' end,
    stripe_session = session_id, tax_cents = case when is_paid then tax else null end,
    total_cents = case when is_paid then total else null end where id = request_id;
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function public.reserve_live_pickup_checkout(uuid,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.reserve_live_pickup_checkout(uuid,jsonb,jsonb) to service_role;
revoke execute on function public.link_live_pickup_checkout(uuid,text) from public, anon, authenticated;
grant execute on function public.link_live_pickup_checkout(uuid,text) to service_role;
revoke execute on function public.finish_live_pickup_checkout(uuid,text,boolean,integer,integer,integer,text,text,text) from public, anon, authenticated;
grant execute on function public.finish_live_pickup_checkout(uuid,text,boolean,integer,integer,integer,text,text,text) to service_role;
revoke execute on function public.finish_live_shipping_checkout(uuid,text,boolean,integer,integer,integer,text) from public, anon, authenticated;
grant execute on function public.finish_live_shipping_checkout(uuid,text,boolean,integer,integer,integer,text) to service_role;
notify pgrst, 'reload schema';
commit;
