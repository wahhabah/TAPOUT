create table if not exists public.chat_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id,user_id)
);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null check (char_length(content) between 1 and 1200),
  created_at timestamptz not null default now(),
  constraint chat_messages_conversation_user_fkey
    foreign key (conversation_id,user_id)
    references public.chat_conversations(id,user_id)
    on delete cascade
);

create index if not exists chat_conversations_user_updated_idx
  on public.chat_conversations(user_id,updated_at desc);
create index if not exists chat_messages_conversation_created_idx
  on public.chat_messages(conversation_id,created_at);

alter table public.chat_conversations enable row level security;
alter table public.chat_messages enable row level security;

grant select,insert,update,delete on public.chat_conversations to authenticated;
grant select,insert,delete on public.chat_messages to authenticated;
grant all on public.chat_conversations,public.chat_messages to service_role;

drop policy if exists chat_conversations_select_own on public.chat_conversations;
create policy chat_conversations_select_own on public.chat_conversations
  for select to authenticated
  using (user_id=(select auth.uid()));
drop policy if exists chat_conversations_insert_own on public.chat_conversations;
create policy chat_conversations_insert_own on public.chat_conversations
  for insert to authenticated
  with check (user_id=(select auth.uid()));
drop policy if exists chat_conversations_update_own on public.chat_conversations;
create policy chat_conversations_update_own on public.chat_conversations
  for update to authenticated
  using (user_id=(select auth.uid()))
  with check (user_id=(select auth.uid()));
drop policy if exists chat_conversations_delete_own on public.chat_conversations;
create policy chat_conversations_delete_own on public.chat_conversations
  for delete to authenticated
  using (user_id=(select auth.uid()));

drop policy if exists chat_messages_select_own on public.chat_messages;
create policy chat_messages_select_own on public.chat_messages
  for select to authenticated
  using (user_id=(select auth.uid()));
drop policy if exists chat_messages_insert_own on public.chat_messages;
create policy chat_messages_insert_own on public.chat_messages
  for insert to authenticated
  with check (user_id=(select auth.uid()));
drop policy if exists chat_messages_delete_own on public.chat_messages;
create policy chat_messages_delete_own on public.chat_messages
  for delete to authenticated
  using (user_id=(select auth.uid()));
