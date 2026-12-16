comment on column public.order_items.product_id is
  'References the current Supabase catalog product when available; the item name, price, unit, and image remain order-time snapshots.';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'order_items_product_id_fkey'
      and conrelid = 'public.order_items'::regclass
  ) then
    alter table public.order_items
      add constraint order_items_product_id_fkey
      foreign key (product_id) references public.products(id)
      on delete set null;
  end if;
end;
$$;
