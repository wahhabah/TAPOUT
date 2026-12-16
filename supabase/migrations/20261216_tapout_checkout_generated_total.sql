-- Keep line_total as the existing generated column; checkout derives it from
-- the trusted unit price and quantity stored in the catalog/cart.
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
    insert into public.order_items(order_id,product_id,product_name,unit_price,quantity,image_url,unit,size,color)
      values(
        v_order_id,v_item.product_id,v_item.name,v_item.price_cents::numeric/100,v_item.quantity,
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
