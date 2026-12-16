-- Legacy order rows can be imported with legacy_customer_email populated.
-- Never attach them to a new account until Supabase confirms that email.
create or replace function public.link_verified_legacy_orders()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email_confirmed_at is null or new.email is null then
    return new;
  end if;

  insert into public.profiles(id,email,registered_at)
    values(new.id,new.email,coalesce(new.created_at,now()))
    on conflict (id) do update set email=excluded.email,updated_at=now();

  update public.orders
    set user_id=new.id,updated_at=now()
    where user_id is null
      and legacy_customer_email is not null
      and lower(btrim(legacy_customer_email))=lower(btrim(new.email));

  return new;
end;
$$;
revoke all on function public.link_verified_legacy_orders() from public;
drop trigger if exists tapout_link_verified_legacy_orders on auth.users;
create trigger tapout_link_verified_legacy_orders
  after insert or update of email,email_confirmed_at on auth.users
  for each row execute function public.link_verified_legacy_orders();
