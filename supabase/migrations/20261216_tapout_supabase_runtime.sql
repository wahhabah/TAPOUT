-- TAPOUT runtime schema. Existing user, support, order, and transaction tables
-- are extended in place; no existing application rows are deleted.

create table if not exists public.stores (
  id text primary key,
  name text not null,
  category text not null,
  description text not null default '',
  image_url text not null default '',
  logo_text text not null default '',
  status text not null default 'supported',
  location text not null default '',
  rating real not null default 4.8,
  product_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.products (
  id text primary key,
  store_id text not null references public.stores(id) on delete cascade,
  name text not null,
  category text not null,
  gender text not null default 'men',
  description text not null default '',
  image_url text not null default '',
  price_cents integer not null check (price_cents >= 0),
  unit text not null default 'each',
  featured boolean not null default false,
  in_stock boolean not null default true,
  specifications text[] not null default '{}',
  sizes text[] not null default '{}',
  color_options jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists products_store_stock_idx on public.products(store_id, in_stock);

create table if not exists public.shopping_sessions (
  id uuid primary key default gen_random_uuid(),
  session_number text not null unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  store_id text not null references public.stores(id),
  status text not null default 'active' check (status in ('active','checked_out','abandoned')),
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists shopping_sessions_user_status_idx on public.shopping_sessions(user_id,status);
create unique index if not exists shopping_sessions_one_active_user_idx
  on public.shopping_sessions(user_id) where status='active';

create table if not exists public.carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  store_id text references public.stores(id) on delete set null,
  session_id uuid references public.shopping_sessions(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cart_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id text not null references public.products(id) on delete cascade,
  size text not null default 'One Size',
  color text not null default 'original',
  quantity integer not null default 1 check (quantity > 0),
  created_at timestamptz not null default now(),
  unique(user_id,product_id,size,color)
);
create index if not exists cart_items_user_idx on public.cart_items(user_id);

create table if not exists public.favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  target_type text not null check (target_type in ('store','product')),
  target_id text not null,
  created_at timestamptz not null default now(),
  unique(user_id,target_type,target_id)
);

create table if not exists public.business_memberships (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'staff' check (role in ('owner','staff')),
  granted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(store_id,user_id)
);
create index if not exists business_memberships_user_idx on public.business_memberships(user_id);

create table if not exists public.exit_verifications (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  result text not null check (result in ('cleared','blocked_pending_payment','blocked_order_not_ready','blocked_unverified_products','blocked_missing_session')),
  verified_item_count integer not null default 0,
  total_item_count integer not null default 0,
  checked_at timestamptz not null default now()
);
create index if not exists exit_verifications_order_checked_idx on public.exit_verifications(order_id,checked_at desc);

-- Extend the existing Supabase order tables in place.
alter table public.orders add column if not exists store_id text references public.stores(id) on delete restrict;
alter table public.orders add column if not exists session_id uuid references public.shopping_sessions(id) on delete set null;
alter table public.orders add column if not exists legacy_customer_email text;
alter table public.order_items add column if not exists image_url text not null default '';
alter table public.order_items add column if not exists unit text not null default 'each';
alter table public.order_items add column if not exists size text;
alter table public.order_items add column if not exists color text;
alter table public.order_items add column if not exists verified_at timestamptz;
alter table public.order_items add column if not exists verified_by_user_id uuid references auth.users(id) on delete set null;
alter table public.order_items alter column product_id drop not null;
alter table public.order_items alter column line_total set not null;
create unique index if not exists orders_session_unique_idx on public.orders(session_id) where session_id is not null;

-- User data stays private. Public visitors can only read supported catalog entries.
alter table public.stores enable row level security;
alter table public.products enable row level security;
alter table public.shopping_sessions enable row level security;
alter table public.carts enable row level security;
alter table public.cart_items enable row level security;
alter table public.favorites enable row level security;
alter table public.business_memberships enable row level security;
alter table public.exit_verifications enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.transactions enable row level security;
alter table public.profiles enable row level security;
alter table public.user_inputs enable row level security;
alter table public.activity_history enable row level security;
alter table public.support_messages enable row level security;

grant usage on schema public to anon, authenticated, service_role;
grant select on public.stores, public.products to anon, authenticated;
grant select, insert, update, delete on public.products to authenticated, service_role;
grant all on public.stores, public.products, public.shopping_sessions, public.carts,
  public.cart_items, public.favorites, public.business_memberships, public.exit_verifications,
  public.orders, public.order_items, public.transactions, public.profiles,
  public.user_inputs, public.activity_history, public.support_messages to service_role;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.user_inputs to authenticated;
grant select on public.activity_history to authenticated;
grant select, insert on public.support_messages to authenticated;
grant insert on public.support_messages to anon;
grant select on public.orders, public.order_items, public.transactions to authenticated;
grant select, insert on public.shopping_sessions to authenticated;
grant update on public.shopping_sessions to authenticated;
grant select, insert, update, delete on public.carts, public.cart_items, public.favorites to authenticated;
grant select on public.business_memberships to authenticated;
grant select, insert on public.exit_verifications to authenticated;

drop policy if exists stores_public_read on public.stores;
create policy stores_public_read on public.stores for select to anon, authenticated using (lower(category) in ('menswear','fashion','clothing','apparel','sneakers'));
drop policy if exists products_public_read on public.products;
create policy products_public_read on public.products for select to anon, authenticated using (
  exists (select 1 from public.stores s where s.id=products.store_id and lower(s.category) in ('menswear','fashion','clothing','apparel','sneakers'))
);

drop policy if exists shopping_sessions_select_own on public.shopping_sessions;
create policy shopping_sessions_select_own on public.shopping_sessions for select to authenticated using (user_id=(select auth.uid()));
drop policy if exists shopping_sessions_insert_own on public.shopping_sessions;
create policy shopping_sessions_insert_own on public.shopping_sessions for insert to authenticated with check (user_id=(select auth.uid()));
drop policy if exists shopping_sessions_update_own on public.shopping_sessions;
create policy shopping_sessions_update_own on public.shopping_sessions for update to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));

drop policy if exists carts_manage_own on public.carts;
create policy carts_manage_own on public.carts for all to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
drop policy if exists cart_items_manage_own on public.cart_items;
create policy cart_items_manage_own on public.cart_items for all to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
drop policy if exists favorites_manage_own on public.favorites;
create policy favorites_manage_own on public.favorites for all to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));

drop policy if exists business_memberships_select_own on public.business_memberships;
create policy business_memberships_select_own on public.business_memberships for select to authenticated using (user_id=(select auth.uid()));
drop policy if exists business_products_manage on public.products;
create policy business_products_manage on public.products for all to authenticated
  using (exists (select 1 from public.business_memberships m where m.store_id=products.store_id and m.user_id=(select auth.uid()) and m.role='owner'))
  with check (exists (select 1 from public.business_memberships m where m.store_id=products.store_id and m.user_id=(select auth.uid()) and m.role='owner'));

drop policy if exists orders_select_own on public.orders;
create policy orders_select_own on public.orders for select to authenticated using (user_id=(select auth.uid()));
drop policy if exists order_items_select_own on public.order_items;
create policy order_items_select_own on public.order_items for select to authenticated using (
  exists (select 1 from public.orders o where o.id=order_items.order_id and o.user_id=(select auth.uid()))
);
drop policy if exists exit_verifications_select_own on public.exit_verifications;
create policy exit_verifications_select_own on public.exit_verifications for select to authenticated using (user_id=(select auth.uid()));
drop policy if exists exit_verifications_insert_own on public.exit_verifications;
create policy exit_verifications_insert_own on public.exit_verifications for insert to authenticated with check (user_id=(select auth.uid()));

drop policy if exists transactions_select_own on public.transactions;
create policy transactions_select_own on public.transactions for select to authenticated using (
  exists (select 1 from public.orders o where o.id=transactions.order_id and o.user_id=(select auth.uid()))
);
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles for select to authenticated using (id=(select auth.uid()));
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update to authenticated using (id=(select auth.uid())) with check (id=(select auth.uid()));
drop policy if exists user_inputs_select_own on public.user_inputs;
create policy user_inputs_select_own on public.user_inputs for select to authenticated using (user_id=(select auth.uid()));
drop policy if exists user_inputs_insert_own on public.user_inputs;
create policy user_inputs_insert_own on public.user_inputs for insert to authenticated with check (user_id=(select auth.uid()));
drop policy if exists user_inputs_update_own on public.user_inputs;
create policy user_inputs_update_own on public.user_inputs for update to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
drop policy if exists user_inputs_delete_own on public.user_inputs;
create policy user_inputs_delete_own on public.user_inputs for delete to authenticated using (user_id=(select auth.uid()));
drop policy if exists activity_history_select_own on public.activity_history;
create policy activity_history_select_own on public.activity_history for select to authenticated using (user_id=(select auth.uid()));
drop policy if exists support_messages_select_own on public.support_messages;
create policy support_messages_select_own on public.support_messages for select to authenticated using (user_id=(select auth.uid()));
drop policy if exists support_messages_insert_own on public.support_messages;
create policy support_messages_insert_own on public.support_messages for insert to authenticated with check (user_id=(select auth.uid()));
drop policy if exists support_messages_insert_guest on public.support_messages;
create policy support_messages_insert_guest on public.support_messages for insert to anon with check (user_id is null);

-- Checkout is an atomic transaction and requires a confirmed Supabase user.
create or replace function public.checkout_tapout_order(p_order_number text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_order_id uuid := gen_random_uuid();
  v_cart public.carts%rowtype;
  v_session_id uuid;
  v_subtotal numeric(12,2);
  v_item record;
begin
  if v_user_id is null then raise exception 'Sign in to checkout'; end if;
  select * into v_cart from public.carts where user_id=v_user_id for update;
  if not found or v_cart.store_id is null then raise exception 'Choose a store and add products before checkout'; end if;
  if not exists (select 1 from public.cart_items where user_id=v_user_id) then raise exception 'Cart is empty'; end if;
  if not exists (select 1 from public.stores where id=v_cart.store_id and lower(category) in ('menswear','fashion','clothing','apparel','sneakers')) then
    raise exception 'This store is no longer available';
  end if;
  if exists (
    select 1 from public.cart_items ci
    join public.products p on p.id=ci.product_id
    where ci.user_id=v_user_id and (
      p.store_id<>v_cart.store_id
      or not (ci.size=any(p.sizes))
      or (jsonb_array_length(p.color_options)>0 and not exists (
        select 1 from jsonb_array_elements(p.color_options) color_option where color_option->>'value'=ci.color
      ))
      or (jsonb_array_length(p.color_options)=0 and ci.color<>'original')
    )
  ) then raise exception 'Cart has an unavailable product variant'; end if;
  v_session_id := v_cart.session_id;
  if v_session_id is not null and not exists (
    select 1 from public.shopping_sessions where id=v_session_id and user_id=v_user_id and store_id=v_cart.store_id and status='active'
  ) then v_session_id := null; end if;
  if v_session_id is null then
    select id into v_session_id from public.shopping_sessions
      where user_id=v_user_id and store_id=v_cart.store_id and status='active' limit 1;
  end if;
  select round(sum(p.price_cents::numeric * ci.quantity) / 100, 2) into v_subtotal
    from public.cart_items ci join public.products p on p.id=ci.product_id where ci.user_id=v_user_id;
  insert into public.orders(id,user_id,order_number,status,payment_status,currency,subtotal,total_amount,store_id,session_id)
    values(v_order_id,v_user_id,p_order_number,'pending','pending','KWD',v_subtotal,v_subtotal,v_cart.store_id,v_session_id);
  for v_item in
    select ci.product_id,ci.quantity,ci.size,ci.color,p.name,p.image_url,p.unit,p.price_cents,p.color_options
      from public.cart_items ci join public.products p on p.id=ci.product_id where ci.user_id=v_user_id
  loop
    insert into public.order_items(order_id,product_id,product_name,unit_price,quantity,line_total,image_url,unit,size,color)
      values(
        v_order_id,v_item.product_id,v_item.name,v_item.price_cents::numeric/100,v_item.quantity,
        round(v_item.price_cents::numeric*v_item.quantity/100,2),
        coalesce((select color_option->>'imageUrl' from jsonb_array_elements(v_item.color_options) color_option where color_option->>'value'=v_item.color limit 1),v_item.image_url),
        v_item.unit,v_item.size,
        coalesce((select color_option->>'name' from jsonb_array_elements(v_item.color_options) color_option where color_option->>'value'=v_item.color limit 1),case when v_item.color='original' then 'Original' else v_item.color end)
      );
  end loop;
  if v_session_id is not null then
    update public.shopping_sessions set status='checked_out',ended_at=now() where id=v_session_id and user_id=v_user_id;
  end if;
  delete from public.cart_items where user_id=v_user_id;
  update public.carts set store_id=null,session_id=null,updated_at=now() where user_id=v_user_id;
  return v_order_id;
end;
$$;
revoke all on function public.checkout_tapout_order(text) from public;
grant execute on function public.checkout_tapout_order(text) to authenticated;
