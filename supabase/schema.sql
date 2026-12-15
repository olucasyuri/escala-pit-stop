-- ============================================================================
-- ESCALA 5x2 — CALL CENTER (07:12 + PAUSAS 10-20-10) & CONTROL DESK
-- Migration aplicada no projeto Supabase "Escala"
-- ============================================================================

-- 1. Colaboradores do Call Center
create table if not exists public.cc_agents (
  id text primary key,
  name text not null,
  period text not null check (period in ('manhã', 'tarde', 'estagiário')),
  daily_minutes integer not null default 432 check (daily_minutes > 0),
  default_start text not null default '08:00',
  default_end text not null default '15:12',
  saturday_start text not null default '08:00',
  saturday_end text not null default '15:12',
  default_off_weekday integer not null default 6 check (default_off_weekday between 1 and 6),
  pauses_json jsonb not null default '[]'::jsonb,
  active boolean not null default true,
  sort_order integer not null default 1,
  updated_at timestamptz not null default now()
);

-- 2. Turnos diários do Call Center (por data YYYY-MM-DD)
create table if not exists public.cc_shifts (
  id text primary key,
  agent_id text not null references public.cc_agents(id) on delete cascade,
  shift_date date not null,
  is_off boolean not null default false,
  start_time text,
  end_time text,
  custom_pauses_json jsonb,
  updated_at timestamptz not null default now(),
  unique (agent_id, shift_date)
);

-- 3. Configurações Analíticas (TMA, pausas 10-20-10, ocupação, meta/hora)
create table if not exists public.cc_settings (
  id text primary key,
  tma_minutes numeric(6,2) not null default 10 check (tma_minutes > 0),
  discount_pauses boolean not null default true,
  occupancy_rate numeric(4,2) not null default 1.00 check (occupancy_rate > 0 and occupancy_rate <= 1),
  hourly_demand_json jsonb not null default '{}'::jsonb,
  saturday_hourly_demand_json jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 4. Colaboradores do Control Desk
create table if not exists public.cd_members (
  id text primary key,
  name text not null,
  default_schedule text not null default '08h às 18h',
  active boolean not null default true,
  sort_order integer not null default 1,
  updated_at timestamptz not null default now()
);

-- 5. Escala de Sábados & Folgas Compensatórias do Control Desk
create table if not exists public.cd_saturday_shifts (
  id text primary key,
  member_id text not null references public.cd_members(id) on delete cascade,
  saturday_date date not null,
  works boolean not null default false,
  comp_off_date date,
  notes text,
  updated_at timestamptz not null default now(),
  unique (member_id, saturday_date)
);

-- Índices para chaves estrangeiras e consultas por data
create index if not exists idx_cc_shifts_date on public.cc_shifts (shift_date);
create index if not exists idx_cc_shifts_agent_id on public.cc_shifts (agent_id);
create index if not exists idx_cd_saturday_shifts_date on public.cd_saturday_shifts (saturday_date);
create index if not exists idx_cd_saturday_shifts_member_id on public.cd_saturday_shifts (member_id);

-- Garantir permissões explícitas na Data API para roles anon e authenticated
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table public.cc_agents to anon, authenticated;
grant select, insert, update, delete on table public.cc_shifts to anon, authenticated;
grant select, insert, update, delete on table public.cc_settings to anon, authenticated;
grant select, insert, update, delete on table public.cd_members to anon, authenticated;
grant select, insert, update, delete on table public.cd_saturday_shifts to anon, authenticated;

-- Habilitar RLS em todas as tabelas expostas em public
alter table public.cc_agents enable row level security;
alter table public.cc_shifts enable row level security;
alter table public.cc_settings enable row level security;
alter table public.cd_members enable row level security;
alter table public.cd_saturday_shifts enable row level security;

-- Políticas explícitas para acesso livre (conforme definição do projeto sem login)
drop policy if exists "public_all_cc_agents" on public.cc_agents;
create policy "public_all_cc_agents" on public.cc_agents
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "public_all_cc_shifts" on public.cc_shifts;
create policy "public_all_cc_shifts" on public.cc_shifts
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "public_all_cc_settings" on public.cc_settings;
create policy "public_all_cc_settings" on public.cc_settings
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "public_all_cd_members" on public.cd_members;
create policy "public_all_cd_members" on public.cd_members
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "public_all_cd_saturday_shifts" on public.cd_saturday_shifts;
create policy "public_all_cd_saturday_shifts" on public.cd_saturday_shifts
  for all to anon, authenticated using (true) with check (true);
