alter table public.orders
  add column if not exists guest_access_token_hash text,
  add column if not exists guest_access_token_expires_at timestamptz,
  add column if not exists stripe_checkout_session_id text;

create unique index if not exists orders_guest_access_token_hash_unique
  on public.orders (guest_access_token_hash)
  where guest_access_token_hash is not null;

create unique index if not exists orders_stripe_checkout_session_id_unique
  on public.orders (stripe_checkout_session_id)
  where stripe_checkout_session_id is not null;

comment on column public.orders.guest_access_token_hash is
  'SHA-256 hash of a random guest receipt token; raw tokens are returned once and never stored.';
comment on column public.orders.guest_access_token_expires_at is
  'Expiration for bearer-token access to a guest receipt.';
comment on column public.orders.stripe_checkout_session_id is
  'Stripe Checkout Session ID for an order. Never store card data or secret keys here.';

create or replace function public.create_guest_tapout_order(
  p_order_number text,
  p_store_id text,
  p_items jsonb,
  p_guest_access_token_hash text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_item jsonb;
  v_product public.products%rowtype;
  v_color_choice jsonb;
  v_order_id uuid;
  v_product_id text;
  v_size text;
  v_color text;
  v_color_name text;
  v_image_url text;
  v_quantity integer;
  v_subtotal numeric(12, 2) := 0;
  v_count integer := 0;
begin
  if p_order_number is null or char_length(p_order_number) not between 1 and 80 then
    raise exception 'Invalid order number';
  end if;
  if p_guest_access_token_hash is null
     or p_guest_access_token_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid guest access token hash';
  end if;
  if jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) < 1
     or jsonb_array_length(p_items) > 50 then
    raise exception 'Invalid guest cart';
  end if;

  select * into v_store
  from public.stores
  where id = p_store_id and status = 'supported';
  if not found then
    raise exception 'Store is not available';
  end if;

  insert into public.orders (
    user_id, order_number, store_id, session_id, status, payment_status,
    currency, subtotal, tax_amount, shipping_amount, total_amount,
    guest_access_token_hash, guest_access_token_expires_at
  ) values (
    null, p_order_number, p_store_id, null, 'pending', 'pending',
    'KWD', 0, 0, 0, 0,
    p_guest_access_token_hash, now() + interval '30 days'
  )
  returning id into v_order_id;

  for v_item in select value from jsonb_array_elements(p_items) as item(value)
  loop
    v_count := v_count + 1;
    v_product_id := v_item->>'productId';
    v_size := nullif(btrim(v_item->>'size'), '');
    v_color := nullif(btrim(v_item->>'color'), '');
    v_quantity := case
      when (v_item->>'quantity') ~ '^[0-9]+$' then (v_item->>'quantity')::integer
      else 0
    end;

    if v_product_id is null or v_size is null or v_color is null
       or v_quantity < 1 or v_quantity > 20 then
      raise exception 'Invalid guest cart item';
    end if;

    select * into v_product
    from public.products
    where id = v_product_id
      and store_id = p_store_id
      and in_stock = true
    for share;
    if not found then
      raise exception 'A cart product is unavailable';
    end if;
    if not (v_size = any(v_product.sizes)) then
      raise exception 'A selected size is unavailable';
    end if;

    v_color_choice := null;
    if coalesce(jsonb_array_length(v_product.color_options), 0) > 0 then
      select color_option.value into v_color_choice
      from jsonb_array_elements(v_product.color_options) as color_option(value)
      where color_option.value->>'value' = v_color
      limit 1;
      if v_color_choice is null then
        raise exception 'A selected color is unavailable';
      end if;
      v_color_name := coalesce(nullif(v_color_choice->>'name', ''), v_color);
      v_image_url := coalesce(nullif(v_color_choice->>'imageUrl', ''), v_product.image_url, '');
    else
      if lower(v_color) not in ('original', 'default') then
        raise exception 'A selected color is unavailable';
      end if;
      v_color_name := 'Original';
      v_image_url := coalesce(v_product.image_url, '');
    end if;

    v_subtotal := v_subtotal + (v_product.price_cents::numeric / 100) * v_quantity;

    insert into public.order_items (
      order_id, product_id, product_name, image_url, unit, unit_price,
      quantity, size, color
    ) values (
      v_order_id, v_product.id, v_product.name, v_image_url, v_product.unit,
      v_product.price_cents::numeric / 100, v_quantity, v_size, v_color_name
    );
  end loop;

  if v_count <> jsonb_array_length(p_items) then
    raise exception 'Invalid guest cart';
  end if;

  update public.orders
  set subtotal = round(v_subtotal, 2),
      total_amount = round(v_subtotal, 2),
      updated_at = now()
  where id = v_order_id;

  return v_order_id;
end;
$$;

revoke all on function public.create_guest_tapout_order(text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.create_guest_tapout_order(text, text, jsonb, text) to service_role;

create or replace function public.confirm_tapout_stripe_payment(
  p_order_id uuid,
  p_checkout_session_id text,
  p_payment_intent_id text,
  p_amount_minor bigint,
  p_currency text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_expected_minor bigint;
begin
  if p_checkout_session_id is null or p_payment_intent_id is null
     or p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'Invalid Stripe payment confirmation';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;
  if not found then
    return false;
  end if;
  if v_order.stripe_checkout_session_id is distinct from p_checkout_session_id then
    return false;
  end if;
  if upper(coalesce(p_currency, '')) <> v_order.currency then
    raise exception 'Stripe payment currency does not match the order';
  end if;

  v_expected_minor := round(v_order.total_amount * 1000)::bigint;
  if v_expected_minor <> p_amount_minor then
    raise exception 'Stripe payment amount does not match the order';
  end if;

  if exists (
    select 1
    from public.transactions
    where provider = 'stripe'
      and provider_reference = p_payment_intent_id
      and order_id <> p_order_id
  ) then
    raise exception 'Stripe payment intent is already linked to another order';
  end if;

  insert into public.transactions (
    order_id, provider, provider_reference, transaction_type, status,
    amount, currency, details, processed_at
  ) values (
    p_order_id, 'stripe', p_payment_intent_id, 'charge', 'succeeded',
    p_amount_minor::numeric / 1000, v_order.currency,
    jsonb_build_object('checkout_session_id', p_checkout_session_id), now()
  )
  on conflict (provider, provider_reference)
    where provider_reference is not null
    do nothing;

  update public.orders
  set payment_status = 'paid',
      updated_at = now()
  where id = p_order_id
    and payment_status <> 'paid';

  return true;
end;
$$;

revoke all on function public.confirm_tapout_stripe_payment(uuid, text, text, bigint, text) from public, anon, authenticated;
grant execute on function public.confirm_tapout_stripe_payment(uuid, text, text, bigint, text) to service_role;
