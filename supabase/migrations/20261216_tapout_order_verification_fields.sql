alter table public.exit_verifications add column if not exists session_id uuid references public.shopping_sessions(id) on delete set null;
alter table public.exit_verifications add column if not exists order_status text not null default 'pending';
alter table public.exit_verifications add column if not exists payment_status text not null default 'pending';
