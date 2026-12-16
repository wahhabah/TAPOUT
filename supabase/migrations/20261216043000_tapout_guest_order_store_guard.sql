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
       select 1
       from public.stores
       where id = new.store_id
         and status = 'supported'
         and lower(category) in ('menswear', 'fashion', 'clothing', 'apparel', 'sneakers')
     ) then
    raise exception 'Guest orders are only available for supported apparel stores';
  end if;
  return new;
end;
$$;

revoke all on function public.tapout_validate_guest_order_store() from public, anon, authenticated;

drop trigger if exists orders_validate_guest_store on public.orders;
create trigger orders_validate_guest_store
  before insert on public.orders
  for each row execute function public.tapout_validate_guest_order_store();
