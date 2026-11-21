-- 0038 — Offline sales, recorded as orders.
--
-- A tee sold in person (a pop-up, a friend, a stockist) has to come off the
-- same stock the website sells from, count toward the founder's pieces, and
-- show up in the reports beside online sales. So it is an ORDER, with lines
-- and a captured payment, marked channel = 'offline'. Nothing ships, so it
-- needs no address, and a walk-in buyer may leave no email.
--
--   orders.channel    'online' (every order before this) or 'offline'
--   payments.gateway  'cash' | 'upi' | 'card' | 'bank_transfer' for offline
--
-- Price is resolved exactly as app.commit_order() does: the founder's price
-- while those pieces last, then the launch price. If the buyer paid less,
-- the difference is the order's discount, so the founder's count and the
-- revenue report both stay true.

alter table app.orders
  add column if not exists channel text not null default 'online';

alter table app.orders drop constraint if exists orders_channel_check;
alter table app.orders
  add constraint orders_channel_check check (channel in ('online', 'offline'));

-- An offline order needs no customer and no address. An online one still does.
alter table app.orders
  alter column customer_id  drop not null,
  alter column ship_line1   drop not null,
  alter column ship_city    drop not null,
  alter column ship_state   drop not null,
  alter column ship_pincode drop not null,
  alter column ship_phone   drop not null;

alter table app.orders drop constraint if exists orders_online_ships;
alter table app.orders
  add constraint orders_online_ships check (
    channel = 'offline' or (
      customer_id is not null and ship_line1 is not null and ship_city is not null
      and ship_state is not null and ship_pincode is not null and ship_phone is not null
    )
  );

create index if not exists orders_channel_idx on app.orders (channel, created_at desc);

comment on column app.orders.channel is
  'online: placed through the website. offline: recorded in admin for a sale made in person.';

-- The stock ledger learns the two new reasons.
alter table app.stock_movements drop constraint if exists stock_movements_reason_check;
alter table app.stock_movements
  add constraint stock_movements_reason_check check (reason in (
    'initial', 'restock', 'correction', 'damaged', 'sample', 'gifted', 'returned', 'cancelled',
    'offline_sale', 'offline_sale_voided'
  ));

-- ---------------------------------------------------------------------------
-- app.record_offline_sale — one size, one or more pieces, already handed over.
-- Returns app.commit_result: committed | replayed | out_of_stock.
-- ---------------------------------------------------------------------------
create or replace function app.record_offline_sale(
  p_idempotency_key text,
  p_variant_id      text,
  p_quantity        integer,
  p_collected_paise bigint,
  p_payment_method  text,
  p_sold_at         timestamptz,
  p_buyer_name      text,
  p_buyer_phone     text,
  p_buyer_email     text,
  p_notes           text,
  p_actor           text
)
returns app.commit_result
language plpgsql
security definer
set search_path = app, public, extensions, pg_temp
as $$
declare
  v_order_id    uuid;
  v_token       text;
  v_number      text;
  v_customer_id uuid;
  v_product     record;
  v_sku         text;
  v_launched    boolean;
  v_offer_qty   integer := 0;
  v_expected    bigint := 0;
  v_sold_at     timestamptz := coalesce(p_sold_at, now());
begin
  if p_quantity is null or p_quantity < 1 then
    raise exception 'Enter how many pieces were sold.' using errcode = 'P0001';
  end if;
  if p_payment_method not in ('cash', 'upi', 'card', 'bank_transfer') then
    raise exception 'Pick how the buyer paid.' using errcode = 'P0001';
  end if;
  if v_sold_at > now() + interval '10 minutes' then
    raise exception 'The sale date cannot be in the future.' using errcode = 'P0001';
  end if;

  -- Idempotent replay: a double-clicked submit returns the SAME order.
  select o.id, o.public_token, o.order_number
    into v_order_id, v_token, v_number
  from app.order_idempotency i
  join app.orders o on o.id = i.order_id
  where i.key = p_idempotency_key;
  if found then
    return (('replayed')::app.commit_status, v_order_id, v_token, v_number);
  end if;

  -- Same lock order as commit_order: the variant, then its product.
  perform 1 from public.variants v where v.id = p_variant_id for update;
  if not found then
    raise exception 'That size no longer exists.' using errcode = 'P0002';
  end if;
  if (select v.stock_count - v.reserved_count from public.variants v
       where v.id = p_variant_id) < p_quantity then
    return (('out_of_stock')::app.commit_status, null::uuid, null::text, null::text);
  end if;

  select p.*, d.state as drop_state, d.launch_instant, v.sku as variant_sku
    into v_product
  from public.variants v
  join public.products p on p.id = v.product_id
  join public.drops d on d.id = p.drop_id
  where v.id = p_variant_id;

  perform 1 from public.products p where p.id = v_product.id for update;

  -- An offline sale is a sale now: launch pricing, whatever the drop's state.
  v_launched := true;
  if v_product.offer_price_paise is not null then
    v_offer_qty := least(
      p_quantity,
      greatest(0, v_product.offer_pieces - public.offer_taken(
        (select p from public.products p where p.id = v_product.id)
      ))
    );
  end if;
  v_expected := coalesce(v_product.offer_price_paise, 0) * v_offer_qty
              + v_product.launch_price_paise * (p_quantity - v_offer_qty);

  if p_collected_paise is null or p_collected_paise < 0 then
    raise exception 'Enter the amount collected.' using errcode = 'P0001';
  end if;
  if p_collected_paise > v_expected then
    raise exception 'The amount collected (%) is more than the price (%).',
      p_collected_paise, v_expected using errcode = 'P0001';
  end if;

  if nullif(trim(p_buyer_email), '') is not null then
    insert into app.customers (email, phone)
    values (lower(trim(p_buyer_email)), nullif(trim(p_buyer_phone), ''))
    on conflict (lower(email)) do update set updated_at = now()
    returning id into v_customer_id;
  end if;

  v_token  := encode(gen_random_bytes(24), 'hex');
  v_number := 'RW' || to_char(v_sold_at at time zone 'Asia/Kolkata', 'YYMMDD')
              || '-' || upper(substr(v_token, 1, 5));

  insert into app.orders (
    channel, customer_id, order_number, public_token, state,
    subtotal_paise, shipping_paise, discount_paise, total_paise,
    ship_name, ship_phone, notes, created_at, delivered_at
  ) values (
    'offline', v_customer_id, v_number, v_token, 'delivered',
    v_expected, 0, v_expected - p_collected_paise, p_collected_paise,
    coalesce(nullif(trim(p_buyer_name), ''), 'Walk-in customer'),
    nullif(trim(p_buyer_phone), ''),
    nullif(trim(p_notes), ''),
    v_sold_at, v_sold_at
  )
  returning id into v_order_id;

  if v_offer_qty > 0 then
    insert into app.order_lines (
      order_id, variant_id, quantity, unit_price_paise, price_source,
      sku_snapshot, name_snapshot
    ) values (
      v_order_id, p_variant_id, v_offer_qty, v_product.offer_price_paise, 'offer',
      v_product.variant_sku, v_product.name
    );
  end if;
  if p_quantity > v_offer_qty then
    insert into app.order_lines (
      order_id, variant_id, quantity, unit_price_paise, price_source,
      sku_snapshot, name_snapshot
    ) values (
      v_order_id, p_variant_id, p_quantity - v_offer_qty, v_product.launch_price_paise, 'launch',
      v_product.variant_sku, v_product.name
    );
  end if;

  insert into app.payments (order_id, kind, gateway, amount_paise, state, created_at)
  values (v_order_id, 'order', p_payment_method, p_collected_paise, 'captured', v_sold_at);

  -- Through the stock ledger, so the movement is on record with who and why.
  perform app.adjust_stock(
    p_variant_id, -p_quantity, 'offline_sale', 'Order ' || v_number, p_actor
  );

  insert into app.order_idempotency (key, order_id) values (p_idempotency_key, v_order_id);

  return (('committed')::app.commit_status, v_order_id, v_token, v_number);
end;
$$;

revoke all on function app.record_offline_sale(
  text, text, integer, bigint, text, timestamptz, text, text, text, text, text
) from public, anon, authenticated;
grant execute on function app.record_offline_sale(
  text, text, integer, bigint, text, timestamptz, text, text, text, text, text
) to service_role;

-- ---------------------------------------------------------------------------
-- app.void_offline_sale — undo a sale recorded by mistake. The pieces go
-- back on sale and the money is marked returned. Online orders never.
-- ---------------------------------------------------------------------------
create or replace function app.void_offline_sale(
  p_order_id uuid,
  p_reason   text,
  p_actor    text
)
returns boolean
language plpgsql
security definer
set search_path = app, public, pg_temp
as $$
declare
  v_order app.orders;
  v_line  record;
begin
  select * into v_order from app.orders where id = p_order_id for update;
  if not found or v_order.channel <> 'offline' or v_order.state = 'cancelled' then
    return false;
  end if;

  update app.orders
     set state = 'cancelled', cancelled_at = now(), cancel_reason = p_reason
   where id = p_order_id;

  update app.payments set state = 'refunded'
   where order_id = p_order_id and state = 'captured';

  for v_line in
    select variant_id, sum(quantity)::integer as quantity
      from app.order_lines where order_id = p_order_id
     group by variant_id order by variant_id
  loop
    perform app.adjust_stock(
      v_line.variant_id, v_line.quantity, 'offline_sale_voided',
      'Order ' || v_order.order_number || ' voided', p_actor
    );
  end loop;
  return true;
end;
$$;

revoke all on function app.void_offline_sale(uuid, text, text) from public, anon, authenticated;
grant execute on function app.void_offline_sale(uuid, text, text) to service_role;
