-- NEXORA AI schema. Run once in Supabase > SQL Editor.
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text, name text, created_at timestamptz not null default now()
);
create table public.user_settings (
  user_id uuid primary key references auth.users on delete cascade,
  settings jsonb not null default '{}', created_at timestamptz not null default now()
);
-- Plan is read-only for users; only the server side of a billing provider (service role) may change it.
create table public.subscriptions (
  user_id uuid primary key references auth.users on delete cascade,
  plan text not null default 'free' check (plan in ('free','pro')),
  provider_ref text, created_at timestamptz not null default now()
);
create table public.creator_profiles (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  name text not null default 'My profile', niche text, platform text, audience text, language text, goals text,
  is_active boolean not null default false, created_at timestamptz not null default now()
);
create table public.conversations (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  title text not null default 'New chat', mode text not null default 'chat', created_at timestamptz not null default now()
);
create table public.messages (
  id uuid primary key default gen_random_uuid(), seq bigint generated always as identity,
  conversation_id uuid not null references public.conversations on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null check (role in ('user','assistant')), content text not null, model text, files jsonb,
  created_at timestamptz not null default now()
);
create table public.saved_trends (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  topic text not null, data jsonb not null default '{}', created_at timestamptz not null default now()
);
create table public.scripts (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  topic text not null, data jsonb not null default '{}', created_at timestamptz not null default now()
);
create table public.research_history (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  query text not null, answer text not null, sources jsonb not null default '[]', created_at timestamptz not null default now()
);
create table public.generated_images (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  prompt text not null, settings jsonb, status text not null default 'processing', path text, error text,
  created_at timestamptz not null default now()
);
create table public.generated_videos (like public.generated_images including all);
alter table public.generated_videos add foreign key (user_id) references auth.users on delete cascade;
create table public.projects (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  name text not null default 'Untitled project', files jsonb not null default '{}', created_at timestamptz not null default now()
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  message text not null, link text, is_read boolean not null default false, created_at timestamptz not null default now()
);
create table public.usage_events (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  kind text not null, provider text, created_at timestamptz not null default now()
);

-- Row Level Security: every row belongs to one user.
alter table public.profiles enable row level security;
create policy own_select on public.profiles for select using (auth.uid() = id);
create policy own_update on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

do $$
declare t text;
begin
  foreach t in array array['user_settings','creator_profiles','conversations','saved_trends','scripts',
    'research_history','generated_images','generated_videos','projects','notifications'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy own_all on public.%I for all using (auth.uid() = user_id) with check (auth.uid() = user_id)', t);
  end loop;
end $$;

alter table public.messages enable row level security;
create policy own_all on public.messages for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id and exists (select 1 from public.conversations c where c.id = conversation_id and c.user_id = auth.uid()));
alter table public.subscriptions enable row level security;
create policy own_select on public.subscriptions for select using (auth.uid() = user_id);
-- Usage is append-only.
alter table public.usage_events enable row level security;
create policy own_select on public.usage_events for select using (auth.uid() = user_id);
create policy own_insert on public.usage_events for insert with check (auth.uid() = user_id);

grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on all tables in schema public from anon;
revoke insert, update, delete on public.subscriptions from authenticated;

-- Create profile rows for each new account.
create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, name) values (new.id, new.email, new.raw_user_meta_data->>'name');
  insert into public.user_settings (user_id) values (new.id);
  insert into public.subscriptions (user_id) values (new.id);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Private storage: each user can only touch files under their own id.
insert into storage.buckets (id, name, public) values ('media', 'media', false) on conflict do nothing;
create policy media_own on storage.objects for all to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
