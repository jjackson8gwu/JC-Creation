-- Optional finite inventory for a product's single custom option group.
-- Apply before deploying the new admin and storefront. No existing item is enrolled here.
begin;
alter table public.products add column if not exists variant_stock jsonb;

create or replace function public.valid_variant_stock(stock jsonb, options jsonb, total integer)
returns boolean language plpgsql immutable set search_path=pg_catalog as $$
declare
  v text;
  n numeric;
  summed numeric := 0;
  seen text[] := array[]::text[];
  vals jsonb;
begin
  if stock is null then return true; end if;
  if jsonb_typeof(stock) <> 'object' or jsonb_typeof(options) is distinct from 'array' then return false; end if;
  if jsonb_array_length(options) <> 1 or nullif(btrim(options->0->>'label'),'') is null then return false; end if;
  vals := options->0->'values';
  if jsonb_typeof(vals) is distinct from 'array' then return false; end if;
  if jsonb_array_length(vals) = 0 or exists(select 1 from jsonb_array_elements(vals) x where jsonb_typeof(x) <> 'string') then return false; end if;
  for v in select jsonb_array_elements_text(vals) loop
    if v is null or btrim(v)='' or v=any(seen) or jsonb_typeof(stock->v) is distinct from 'number' then return false; end if;
    n := (stock->>v)::numeric;
    if n<0 or n<>trunc(n) or n>2147483647 then return false; end if;
    seen := array_append(seen,v);
    summed := summed+n;
  end loop;
  return total is not null and summed=total and
    (select count(*) from jsonb_object_keys(stock))=cardinality(seen);
end;
$$;
alter table public.products add constraint products_variant_stock_consistent check (
  public.valid_variant_stock(variant_stock,custom_options,quantity) is true
  and (variant_stock is null or (not coalesce(made_to_order,false)
    and not coalesce(requires_color,false) and not coalesce(price_varies,false)))
);

-- Orders entered by an authorized store owner only. RLS still applies; no security definer.
-- One transaction updates the chosen option and total, and records the sale.
create or replace function public.record_variant_order(request_id uuid, order_data jsonb, selected_value text, deduct_stock boolean)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
  p public.products%rowtype;
  saved public.orders%rowtype;
  qty integer := (order_data->>'quantity')::integer;
  available integer;
  detail text;
begin
  if request_id is null or qty is null or qty<1 or selected_value is null
     or deduct_stock is null or nullif(btrim(order_data->>'customer_name'),'') is null then
    raise exception 'Order needs a customer, positive quantity and selection.';
  end if;
  select * into p from public.products where id=order_data->>'item_id' for update;
  if not found or p.variant_stock is null or not (p.variant_stock ? selected_value) then
    raise exception 'This selection is not available. Refresh inventory.';
  end if;
  detail := p.custom_options->0->>'label' || ': ' || selected_value;
  select * into saved from public.orders where id=request_id;
  if found then
    if saved.item_id is distinct from p.id or saved.quantity is distinct from qty or saved.customer_name is distinct from order_data->>'customer_name' or
       saved.notes is distinct from concat_ws(E'\n',detail,nullif(order_data->>'notes','')) then
      raise exception 'Order ID already used; refresh orders before retrying.';
    end if;
    return jsonb_build_object('order',to_jsonb(saved),'product',to_jsonb(p));
  end if;
  available := (p.variant_stock->>selected_value)::integer;
  if deduct_stock then
    if available<qty then raise exception 'Only % of this selection remain.',available; end if;
    update public.products set variant_stock=jsonb_set(variant_stock,array[selected_value],to_jsonb(available-qty)),
      quantity=quantity-qty,updated_at=now() where id=p.id returning * into p;
  end if;
  insert into public.orders(id,customer_name,customer_contact,source,item_name,item_id,quantity,unit_price,pack_status,pay_status,notes,order_date)
  values(request_id,order_data->>'customer_name',coalesce(order_data->>'customer_contact',''),
    coalesce(order_data->>'source','in_person'),p.name,p.id,qty,coalesce((order_data->>'unit_price')::numeric,p.price),
    coalesce(order_data->>'pack_status','Pending'),coalesce(order_data->>'pay_status','Unpaid'),
    concat_ws(E'\n',detail,nullif(order_data->>'notes','')),coalesce((order_data->>'order_date')::date,current_date))
  returning * into saved;
  return jsonb_build_object('order',to_jsonb(saved),'product',to_jsonb(p));
end;
$$;
revoke execute on function public.record_variant_order(uuid,jsonb,text,boolean) from public,anon;
grant execute on function public.record_variant_order(uuid,jsonb,text,boolean) to authenticated;
commit;
