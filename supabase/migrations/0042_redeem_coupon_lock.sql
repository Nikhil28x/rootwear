-- 0042 — Two orders racing for a coupon's last use.
--
-- app.redeem_coupon() validated through app.apply_coupon() without locking
-- the coupon row. Two concurrent orders both saw "one use left", both tried
-- to increment used_count, and the second hit coupons_within_max_uses. That
-- raised, the whole redemption rolled back, and the order stood at full price
-- after the cart had shown the discount.
--
-- The coupon row is now locked BEFORE validation, so the second order waits,
-- re-validates against the incremented count, and is cleanly 'rejected'. The
-- server (src/lib/server/checkout/place.ts) then cancels that order and tells
-- the buyer, instead of charging more than the cart said. Unchanged from 0015
-- otherwise.

create or replace function app.redeem_coupon(
  p_order_id uuid,
  p_code     text
)
returns app.redeem_result
language plpgsql
security definer
set search_path = app, public, pg_temp
as $$
declare
  v_order    app.orders%rowtype;
  v_outcome  app.coupon_result;
begin
  select * into v_order from app.orders where id = p_order_id for update;
  if not found then
    return (('no_order')::app.redeem_status, 0::bigint);
  end if;

  if exists (select 1 from app.coupon_redemptions where order_id = p_order_id) then
    return (('already_redeemed')::app.redeem_status, v_order.discount_paise);
  end if;

  -- LOCK the coupon: concurrent redemptions of one code serialise here.
  perform 1 from app.coupons where code = upper(trim(p_code)) for update;

  v_outcome := app.apply_coupon(p_code, v_order.subtotal_paise, 'order');

  if v_outcome.status <> 'ok' or v_outcome.discount_paise <= 0 then
    return (('rejected')::app.redeem_status, 0::bigint);
  end if;

  update app.orders
     set discount_paise = v_outcome.discount_paise,
         total_paise    = v_order.subtotal_paise + v_order.shipping_paise
                            - v_outcome.discount_paise
   where id = p_order_id;

  insert into app.coupon_redemptions (coupon_id, order_id, customer_id, amount_paise)
  values (v_outcome.coupon_id, p_order_id, v_order.customer_id, v_outcome.discount_paise);

  update app.coupons set used_count = used_count + 1 where id = v_outcome.coupon_id;

  return (('redeemed')::app.redeem_status, v_outcome.discount_paise);
end;
$$;

revoke all on function app.redeem_coupon(uuid, text) from public, anon, authenticated;
grant execute on function app.redeem_coupon(uuid, text) to service_role;
