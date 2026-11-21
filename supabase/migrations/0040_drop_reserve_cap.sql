-- 0040 — The per-size reservation cap goes.
--
-- public.variants.reserve_cap was a tease-time policy ceiling enforced only by
-- app.reserve_piece(). Nothing in the app creates tease reservations or calls
-- app.reserve_piece(), so the cap limited nothing while admins were asked to
-- maintain it. Stock is the only limit: app.commit_order() checks
-- (stock_count - reserved_count) under the variant lock when an order is
-- placed, just before payment.
--
-- reserved_count stays. It is part of sellable stock everywhere
-- (stock_count - reserved_count) and variants_reserved_within_stock still
-- guards it.

alter table public.variants drop constraint if exists variants_reserved_within_cap;
alter table public.variants drop column if exists reserve_cap;

-- app.reserve_piece() read the cap. It now allocates while physical stock
-- allows, with the same locks, the same typed refusal and the same edition
-- limit, so the function stays valid for the day tease reservations return.
create or replace function app.reserve_piece(
  p_reservation_id uuid
)
returns app.reserve_result
language plpgsql
security definer
set search_path = app, public, pg_temp
as $$
declare
  v_drop_id      text;
  v_variant_id   text;
  v_existing     integer;
  v_state        app.reservation_state;
  v_stock        integer;
  v_reserved     integer;
  v_edition_size integer;
  v_next         integer;
  v_result       app.reserve_result;
begin
  select r.drop_id, r.variant_id, r.piece_number, r.state
    into v_drop_id, v_variant_id, v_existing, v_state
  from app.reservations r
  where r.id = p_reservation_id
  for update;

  if not found then
    raise exception 'reservation % not found', p_reservation_id
      using errcode = 'no_data_found';
  end if;

  if v_existing is not null then
    v_result := (('already_allocated')::app.reserve_status, v_existing);
    return v_result;
  end if;

  -- LOCK ORDER: drop first, then variant (see 0005).
  select d.edition_size into v_edition_size
  from public.drops d
  where d.id = v_drop_id
  for update;

  select v.stock_count, v.reserved_count into v_stock, v_reserved
  from public.variants v
  where v.id = v_variant_id
  for update;

  if v_reserved >= v_stock then
    v_result := (('cap_full')::app.reserve_status, null::integer);
    return v_result;
  end if;

  select coalesce(max(r.piece_number), 0) + 1 into v_next
  from app.reservations r
  where r.drop_id = v_drop_id;

  if v_next > v_edition_size then
    v_result := (('cap_full')::app.reserve_status, null::integer);
    return v_result;
  end if;

  update public.variants
     set reserved_count = reserved_count + 1
   where id = v_variant_id;

  update app.reservations
     set piece_number = v_next,
         state = 'reserved'
   where id = p_reservation_id;

  v_result := (('allocated')::app.reserve_status, v_next);
  return v_result;
end;
$$;

revoke all on function app.reserve_piece(uuid) from public, anon, authenticated;
