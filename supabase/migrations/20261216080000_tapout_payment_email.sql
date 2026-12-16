alter table public.orders
  add column if not exists payment_email text;

comment on column public.orders.payment_email is
  'Order payment-link recipient email. Use only for this order flow; do not expose it in public catalog or order listings.';

create or replace function public.checkout_tapout_order(
  p_user_id uuid,
  p_order_number text,
  p_payment_email text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_email text := lower(btrim(p_payment_email));
begin
  if v_email is null
    or char_length(v_email) > 320
    or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  then
    raise exception 'A valid payment email is required';
  end if;

  v_order_id := public.checkout_tapout_order(p_user_id, p_order_number);
  update public.orders
  set payment_email = v_email
  where id = v_order_id;

  return v_order_id;
end;
$$;

revoke all on function public.checkout_tapout_order(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.checkout_tapout_order(uuid, text, text)
  to service_role;

create or replace function public.create_guest_tapout_order(
  p_order_number text,
  p_store_id text,
  p_items jsonb,
  p_guest_access_token_hash text,
  p_payment_email text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_email text := lower(btrim(p_payment_email));
begin
  if v_email is null
    or char_length(v_email) > 320
    or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  then
    raise exception 'A valid payment email is required';
  end if;

  v_order_id := public.create_guest_tapout_order(
    p_order_number,
    p_store_id,
    p_items,
    p_guest_access_token_hash
  );
  update public.orders
  set payment_email = v_email
  where id = v_order_id;

  return v_order_id;
end;
$$;

revoke all on function public.create_guest_tapout_order(text, text, jsonb, text, text)
  from public, anon, authenticated;
grant execute on function public.create_guest_tapout_order(text, text, jsonb, text, text)
  to service_role;
