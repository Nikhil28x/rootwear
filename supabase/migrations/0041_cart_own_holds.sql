-- 0041 — What a cart's own unpaid orders are holding.
--
-- app.commit_order() takes stock (and founder's pieces) when an order is
-- placed, before it is paid, and the cart's lines are put back so a buyer who
-- closes the payment window returns to the same cart. Without this, those
-- lines read their OWN held pieces as gone: "Only 0 left", quantity changes
-- refused, and the launch price shown where the order they replay into charges
-- the founder's price.
--
-- The storefront adds these units back for the cart asking, and only that
-- cart. Every other shopper still sees them as taken. The key is also
-- returned so checkout can tell "this exact basket is already placed" (a
-- replay) from "another basket from this cart is pending".
--
-- Orders have no cart column; "this cart's orders" are those placed under
-- idempotency keys with the cart's prefix, as in 0020.

create or replace function app.cart_pending_holds(p_key_prefix text)
returns table (
  idempotency_key text,
  variant_id      text,
  product_id      text,
  units           integer,
  offer_units     integer
)
language sql
stable
security definer
set search_path = app, public, pg_temp
as $$
  select i.key,
         ol.variant_id,
         v.product_id,
         sum(ol.quantity)::integer,
         (sum(ol.quantity) filter (where ol.price_source = 'offer'))::integer
  from app.order_idempotency i
  join app.orders o on o.id = i.order_id
  join app.order_lines ol on ol.order_id = o.id
  join public.variants v on v.id = ol.variant_id
  where length(p_key_prefix) >= 16
    and starts_with(i.key, p_key_prefix)
    and o.state = 'pending_payment'
  group by i.key, ol.variant_id, v.product_id;
$$;

revoke all on function app.cart_pending_holds(text) from public, anon, authenticated;
grant execute on function app.cart_pending_holds(text) to service_role;
