drop policy if exists chat_conversations_select_own on public.chat_conversations;
create policy chat_conversations_select_own on public.chat_conversations
  for select to authenticated
  using (
    user_id=(select auth.uid())
    and coalesce((select (auth.jwt()->>'is_anonymous')::boolean),false)=false
  );

drop policy if exists chat_conversations_insert_own on public.chat_conversations;
create policy chat_conversations_insert_own on public.chat_conversations
  for insert to authenticated
  with check (
    user_id=(select auth.uid())
    and coalesce((select (auth.jwt()->>'is_anonymous')::boolean),false)=false
  );

drop policy if exists chat_conversations_update_own on public.chat_conversations;
create policy chat_conversations_update_own on public.chat_conversations
  for update to authenticated
  using (
    user_id=(select auth.uid())
    and coalesce((select (auth.jwt()->>'is_anonymous')::boolean),false)=false
  )
  with check (
    user_id=(select auth.uid())
    and coalesce((select (auth.jwt()->>'is_anonymous')::boolean),false)=false
  );

drop policy if exists chat_conversations_delete_own on public.chat_conversations;
create policy chat_conversations_delete_own on public.chat_conversations
  for delete to authenticated
  using (
    user_id=(select auth.uid())
    and coalesce((select (auth.jwt()->>'is_anonymous')::boolean),false)=false
  );

drop policy if exists chat_messages_select_own on public.chat_messages;
create policy chat_messages_select_own on public.chat_messages
  for select to authenticated
  using (
    user_id=(select auth.uid())
    and coalesce((select (auth.jwt()->>'is_anonymous')::boolean),false)=false
  );

drop policy if exists chat_messages_insert_own on public.chat_messages;
create policy chat_messages_insert_own on public.chat_messages
  for insert to authenticated
  with check (
    user_id=(select auth.uid())
    and coalesce((select (auth.jwt()->>'is_anonymous')::boolean),false)=false
  );

drop policy if exists chat_messages_delete_own on public.chat_messages;
create policy chat_messages_delete_own on public.chat_messages
  for delete to authenticated
  using (
    user_id=(select auth.uid())
    and coalesce((select (auth.jwt()->>'is_anonymous')::boolean),false)=false
  );
