-- 0039 — Reviews from verified buyers.
--
-- First-time buyers want to hear from people who already own the tee. So a
-- review can only come from a signed-in customer, about a piece on one of
-- THEIR orders that has been DELIVERED. One review per piece per order. It
-- stays hidden until someone in admin approves it, and an edit sends it back
-- for approval.
--
-- The storefront reads approved reviews only, through the server. There is
-- no anon or authenticated access to this table at all.

create table if not exists app.reviews (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references app.orders(id) on delete restrict,
  customer_id   uuid not null references app.customers(id) on delete restrict,
  product_id    text not null references public.products(id) on delete restrict,
  rating        smallint not null check (rating between 1 and 5),
  body          text not null check (char_length(body) between 10 and 1000),
  -- What the page shows, e.g. "Aarav S." Chosen by the buyer.
  display_name  text not null check (char_length(display_name) between 1 and 40),
  status        text not null default 'pending'
                  check (status in ('pending', 'approved', 'rejected')),
  moderated_by  text,
  moderated_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (order_id, product_id)
);

create index if not exists reviews_product_status_idx
  on app.reviews (product_id, status, created_at desc);
create index if not exists reviews_status_idx on app.reviews (status, created_at desc);

drop trigger if exists reviews_touch on app.reviews;
create trigger reviews_touch before update on app.reviews
  for each row execute function app.touch_updated_at();

alter table app.reviews enable row level security;
grant all on app.reviews to service_role;

-- ---------------------------------------------------------------------------
-- app.submit_review — the only way a review is written. The server passes
-- the customer id it resolved from the VERIFIED session; the order is found
-- by number AND owner, so a guessed number belonging to someone else fails
-- exactly like one that does not exist.
-- ---------------------------------------------------------------------------
create or replace function app.submit_review(
  p_customer_id  uuid,
  p_order_number text,
  p_product_id   text,
  p_rating       integer,
  p_body         text,
  p_display_name text
)
returns uuid
language plpgsql
security definer
set search_path = app, public, pg_temp
as $$
declare
  v_order app.orders;
  v_id    uuid;
begin
  select * into v_order from app.orders
   where order_number = p_order_number and customer_id = p_customer_id;
  if not found then
    raise exception 'We couldn''t find that order.' using errcode = 'P0002';
  end if;
  if v_order.state <> 'delivered' then
    raise exception 'You can review a piece once it has been delivered.' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from app.order_lines ol
    join public.variants v on v.id = ol.variant_id
    where ol.order_id = v_order.id and v.product_id = p_product_id
  ) then
    raise exception 'That piece is not on this order.' using errcode = 'P0001';
  end if;

  insert into app.reviews (order_id, customer_id, product_id, rating, body, display_name)
  values (v_order.id, p_customer_id, p_product_id, p_rating, trim(p_body), trim(p_display_name))
  on conflict (order_id, product_id) do update
    set rating = excluded.rating,
        body = excluded.body,
        display_name = excluded.display_name,
        status = 'pending',
        moderated_by = null,
        moderated_at = null
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function app.submit_review(uuid, text, text, integer, text, text)
  from public, anon, authenticated;
grant execute on function app.submit_review(uuid, text, text, integer, text, text)
  to service_role;
