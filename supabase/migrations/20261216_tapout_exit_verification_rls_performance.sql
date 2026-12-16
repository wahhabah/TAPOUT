drop policy if exists exit_verifications_insert_own on public.exit_verifications;
create policy exit_verifications_insert_own
  on public.exit_verifications
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.orders as own_order
      where own_order.id = exit_verifications.order_id
        and own_order.user_id = (select auth.uid())
    )
  );
