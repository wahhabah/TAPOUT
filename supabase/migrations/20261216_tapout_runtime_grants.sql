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
grant select, insert, update on public.shopping_sessions to authenticated;
grant select, insert, update, delete on public.carts, public.cart_items, public.favorites to authenticated;
grant select on public.business_memberships to authenticated;
grant select, insert on public.exit_verifications to authenticated;
