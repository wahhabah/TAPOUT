drop policy if exists business_products_read on public.products;
create policy business_products_read on public.products for select to authenticated
  using (exists (
    select 1 from public.business_memberships m
    where m.store_id=products.store_id and m.user_id=(select auth.uid()) and m.role in ('owner','staff')
  ));

drop policy if exists shopping_sessions_select_store_member on public.shopping_sessions;
create policy shopping_sessions_select_store_member on public.shopping_sessions for select to authenticated
  using (exists (
    select 1 from public.business_memberships m
    where m.store_id=shopping_sessions.store_id and m.user_id=(select auth.uid())
  ));

drop policy if exists orders_select_store_member on public.orders;
create policy orders_select_store_member on public.orders for select to authenticated
  using (exists (
    select 1 from public.business_memberships m
    where m.store_id=orders.store_id and m.user_id=(select auth.uid())
  ));
drop policy if exists orders_update_store_member on public.orders;
create policy orders_update_store_member on public.orders for update to authenticated
  using (exists (
    select 1 from public.business_memberships m
    where m.store_id=orders.store_id and m.user_id=(select auth.uid())
  ))
  with check (exists (
    select 1 from public.business_memberships m
    where m.store_id=orders.store_id and m.user_id=(select auth.uid())
  ));

drop policy if exists order_items_select_store_member on public.order_items;
create policy order_items_select_store_member on public.order_items for select to authenticated
  using (exists (
    select 1 from public.orders o
    join public.business_memberships m on m.store_id=o.store_id
    where o.id=order_items.order_id and m.user_id=(select auth.uid())
  ));
drop policy if exists order_items_update_store_member on public.order_items;
create policy order_items_update_store_member on public.order_items for update to authenticated
  using (exists (
    select 1 from public.orders o
    join public.business_memberships m on m.store_id=o.store_id
    where o.id=order_items.order_id and m.user_id=(select auth.uid())
  ))
  with check (exists (
    select 1 from public.orders o
    join public.business_memberships m on m.store_id=o.store_id
    where o.id=order_items.order_id and m.user_id=(select auth.uid())
  ));
