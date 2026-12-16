create or replace function public.tapout_is_supported_store_category(p_category text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select lower(coalesce(p_category, '')) in (
    'menswear', 'fashion', 'clothing', 'apparel', 'sneakers',
    'mugs', 'books', 'grocery', 'groceries'
  );
$$;

revoke all on function public.tapout_is_supported_store_category(text) from public;
grant execute on function public.tapout_is_supported_store_category(text) to anon, authenticated, service_role;

drop policy if exists stores_public_read on public.stores;
create policy stores_public_read on public.stores
  for select to anon, authenticated
  using (public.tapout_is_supported_store_category(category));

drop policy if exists products_public_read on public.products;
create policy products_public_read on public.products
  for select to anon, authenticated
  using (
    exists (
      select 1
      from public.stores s
      where s.id = products.store_id
        and public.tapout_is_supported_store_category(s.category)
    )
  );

create or replace function public.checkout_tapout_order(p_user_id uuid, p_order_number text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := p_user_id;
  v_order_id uuid := gen_random_uuid();
  v_cart public.carts%rowtype;
  v_session_id uuid;
  v_subtotal numeric(12,2);
  v_item record;
begin
  if v_user_id is null then raise exception 'Sign in to checkout'; end if;
  select * into v_cart from public.carts where user_id = v_user_id for update;
  if not found or v_cart.store_id is null then raise exception 'Choose a store and add products before checkout'; end if;
  if not exists (select 1 from public.cart_items where user_id = v_user_id) then raise exception 'Cart is empty'; end if;
  if not exists (
    select 1 from public.stores
    where id = v_cart.store_id and public.tapout_is_supported_store_category(category)
  ) then
    raise exception 'This store is no longer available';
  end if;
  if exists (
    select 1
    from public.cart_items ci
    join public.products p on p.id = ci.product_id
    where ci.user_id = v_user_id and (
      p.store_id <> v_cart.store_id
      or not (ci.size = any(p.sizes))
      or (jsonb_array_length(p.color_options) > 0 and not exists (
        select 1 from jsonb_array_elements(p.color_options) color_option
        where color_option->>'value' = ci.color
      ))
      or (jsonb_array_length(p.color_options) = 0 and ci.color <> 'original')
    )
  ) then raise exception 'Cart has an unavailable product variant'; end if;
  v_session_id := v_cart.session_id;
  if v_session_id is not null and not exists (
    select 1 from public.shopping_sessions
    where id = v_session_id and user_id = v_user_id and store_id = v_cart.store_id and status = 'active'
  ) then
    v_session_id := null;
  end if;
  if v_session_id is null then
    select id into v_session_id from public.shopping_sessions
    where user_id = v_user_id and store_id = v_cart.store_id and status = 'active'
    limit 1;
  end if;
  select round(sum(p.price_cents::numeric * ci.quantity) / 100, 2) into v_subtotal
  from public.cart_items ci
  join public.products p on p.id = ci.product_id
  where ci.user_id = v_user_id;
  insert into public.orders(
    id, user_id, order_number, status, payment_status, currency,
    subtotal, total_amount, store_id, session_id
  )
  values (
    v_order_id, v_user_id, p_order_number, 'pending', 'pending', 'KWD',
    v_subtotal, v_subtotal, v_cart.store_id, v_session_id
  );
  for v_item in
    select ci.product_id, ci.quantity, ci.size, ci.color,
      p.name, p.image_url, p.unit, p.price_cents, p.color_options
    from public.cart_items ci
    join public.products p on p.id = ci.product_id
    where ci.user_id = v_user_id
  loop
    insert into public.order_items(
      order_id, product_id, product_name, unit_price, quantity,
      image_url, unit, size, color
    )
    values (
      v_order_id, v_item.product_id, v_item.name,
      v_item.price_cents::numeric / 100, v_item.quantity,
      coalesce((
        select color_option->>'imageUrl'
        from jsonb_array_elements(v_item.color_options) color_option
        where color_option->>'value' = v_item.color
        limit 1
      ), v_item.image_url),
      v_item.unit, v_item.size,
      coalesce((
        select color_option->>'name'
        from jsonb_array_elements(v_item.color_options) color_option
        where color_option->>'value' = v_item.color
        limit 1
      ), case when v_item.color = 'original' then 'Original' else v_item.color end)
    );
  end loop;
  if v_session_id is not null then
    update public.shopping_sessions
    set status = 'checked_out', ended_at = now()
    where id = v_session_id and user_id = v_user_id;
  end if;
  delete from public.cart_items where user_id = v_user_id;
  update public.carts
  set store_id = null, session_id = null, updated_at = now()
  where user_id = v_user_id;
  return v_order_id;
end;
$$;

revoke all on function public.checkout_tapout_order(uuid, text) from public, anon, authenticated;
grant execute on function public.checkout_tapout_order(uuid, text) to service_role;

create or replace function public.tapout_validate_guest_order_store()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.user_id is null
    and new.guest_access_token_hash is not null
    and not exists (
      select 1 from public.stores
      where id = new.store_id
        and status = 'supported'
        and public.tapout_is_supported_store_category(category)
    )
  then
    raise exception 'Guest orders are only available for supported stores';
  end if;
  return new;
end;
$$;

revoke all on function public.tapout_validate_guest_order_store() from public, anon, authenticated;

update public.stores
set category = 'Groceries',
    description = 'A neighborhood grocer for fresh produce, pantry staples, and everyday essentials.',
    image_url = '/images/catalog/demo-daily-basket.svg',
    product_count = 5,
    updated_at = now()
where id = 'harvest-market';

insert into public.stores (
  id, name, category, description, image_url, logo_text,
  status, location, rating, product_count, created_at, updated_at
)
values
  (
    'mug-studio', 'Mug Studio', 'Mugs',
    'A small collection of useful drinkware, made for slow mornings and daily coffee.',
    '/images/catalog/demo-mug-studio.svg', 'MS',
    'supported', 'Kuwait City', 4.8, 3, now(), now()
  ),
  (
    'paper-trail-books', 'Paper Trail Books', 'Books',
    'A neighborhood book nook with welcoming reads, journals, and thoughtful gifts.',
    '/images/catalog/demo-paper-trail.svg', 'PT',
    'supported', 'Salmiya', 4.9, 3, now(), now()
  )
on conflict (id) do update set
  name = excluded.name,
  category = excluded.category,
  description = excluded.description,
  image_url = excluded.image_url,
  logo_text = excluded.logo_text,
  status = excluded.status,
  location = excluded.location,
  rating = excluded.rating,
  product_count = excluded.product_count,
  updated_at = now();

insert into public.products (
  id, store_id, name, category, gender, description, image_url, price_cents,
  unit, featured, in_stock, specifications, sizes, color_options, created_at, updated_at
)
values
  (
    'mug-sea-glass', 'mug-studio', 'Sea Glass Ceramic Mug', 'Mugs', 'unisex',
    'A glazed ceramic mug inspired by the sea glass colors of Kuwait’s coast.',
    '/images/catalog/demo-mug-studio.svg', 650, 'each', true, true,
    array['Ceramic', 'Dishwasher safe'], array['One Size'], '[]'::jsonb, now(), now()
  ),
  (
    'mug-coastal-tumbler', 'mug-studio', 'Coastal Travel Tumbler', 'Mugs', 'unisex',
    'A double-wall travel tumbler for coffee or tea on the go.',
    '/images/catalog/demo-mug-studio.svg', 1150, 'each', false, true,
    array['Double-wall design', 'Reusable'], array['One Size'], '[]'::jsonb, now(), now()
  ),
  (
    'mug-sandstone-espresso-pair', 'mug-studio', 'Sandstone Espresso Pair', 'Mugs', 'unisex',
    'Two small espresso cups with a warm sandstone finish.',
    '/images/catalog/demo-mug-studio.svg', 850, 'pair', false, true,
    array['Set of two', 'Ceramic'], array['One Size'], '[]'::jsonb, now(), now()
  ),
  (
    'book-little-coffee', 'paper-trail-books', 'The Little Book of Coffee', 'Books', 'unisex',
    'A friendly introduction to brewing and enjoying coffee at home.',
    '/images/catalog/demo-paper-trail.svg', 750, 'book', true, true,
    array['Paperback', 'Fictional demo title'], array['One Size'], '[]'::jsonb, now(), now()
  ),
  (
    'book-pearl-diver-notebook', 'paper-trail-books', 'The Pearl Diver’s Notebook', 'Books', 'unisex',
    'A fictional notebook inspired by Kuwait’s pearl-diving history.',
    '/images/catalog/demo-paper-trail.svg', 800, 'book', false, true,
    array['Paperback', 'Fictional demo title'], array['One Size'], '[]'::jsonb, now(), now()
  ),
  (
    'book-slow-living', 'paper-trail-books', 'The Art of Slow Living', 'Books', 'unisex',
    'A short guide to making everyday routines more mindful.',
    '/images/catalog/demo-paper-trail.svg', 900, 'book', false, true,
    array['Paperback', 'Fictional demo title'], array['One Size'], '[]'::jsonb, now(), now()
  ),
  (
    'grocery-ripe-dates', 'harvest-market', 'Ripe Dates 500 g', 'Groceries', 'unisex',
    'Naturally sweet Kuwaiti dates, packed for sharing.',
    '/images/catalog/demo-daily-basket.svg', 325, 'pack', true, true,
    array['500 g pack'], array['One Size'], '[]'::jsonb, now(), now()
  ),
  (
    'grocery-olive-oil', 'harvest-market', 'Extra Virgin Olive Oil 500 ml', 'Groceries', 'unisex',
    'A pantry staple with a smooth, fruity finish.',
    '/images/catalog/demo-daily-basket.svg', 450, 'bottle', false, true,
    array['500 ml bottle'], array['One Size'], '[]'::jsonb, now(), now()
  ),
  (
    'grocery-garden-tomatoes', 'harvest-market', 'Garden Tomatoes 1 kg', 'Groceries', 'unisex',
    'Fresh tomatoes from a neighborhood grower.',
    '/images/catalog/demo-daily-basket.svg', 175, 'kg', false, true,
    array['Sold by weight'], array['One Size'], '[]'::jsonb, now(), now()
  )
on conflict (id) do update set
  store_id = excluded.store_id,
  name = excluded.name,
  category = excluded.category,
  gender = excluded.gender,
  description = excluded.description,
  image_url = excluded.image_url,
  price_cents = excluded.price_cents,
  unit = excluded.unit,
  featured = excluded.featured,
  in_stock = excluded.in_stock,
  specifications = excluded.specifications,
  sizes = excluded.sizes,
  color_options = excluded.color_options,
  updated_at = now();
