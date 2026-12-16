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
  saturday_pauses_json jsonb,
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

-- ============================================================================
-- MÓDULO DE GESTÃO COMPLETA: QUEM ESTÁ OFF, AVISOS E NOTAS DE COLABORADORES
-- ============================================================================

create table if not exists public.team_absences (
  id text primary key,
  person_id text not null,
  person_name text not null,
  sector text not null check (sector in ('call_center', 'control_desk')),
  reason_type text not null check (reason_type in ('ferias', 'atestado', 'folga_extra', 'licenca', 'falta', 'treinamento', 'outro')),
  reason_detail text,
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  impact_schedule boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.team_announcements (
  id text primary key,
  title text not null,
  content text not null,
  category text not null default 'geral' check (category in ('escala', 'operacao', 'meta', 'urgente', 'geral')),
  priority text not null default 'normal' check (priority in ('alta', 'media', 'normal')),
  pinned boolean not null default false,
  target_sector text not null default 'todos' check (target_sector in ('todos', 'call_center', 'control_desk')),
  author_name text not null default 'Gestão',
  expires_at date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.employee_notes (
  id text primary key,
  person_id text not null,
  person_name text not null,
  sector text not null check (sector in ('call_center', 'control_desk')),
  note_type text not null default 'observacao' check (note_type in ('feedback', 'elogio', 'alerta', '1on1', 'atestado_doc', 'observacao')),
  title text not null,
  content text not null,
  rating integer check (rating is null or (rating between 1 and 5)),
  author_name text not null default 'Gestão',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_team_absences_dates on public.team_absences (start_date, end_date);
create index if not exists idx_team_absences_person on public.team_absences (person_id);
create index if not exists idx_team_announcements_pinned on public.team_announcements (pinned desc, created_at desc);
create index if not exists idx_employee_notes_person on public.employee_notes (person_id, created_at desc);

grant select, insert, update, delete on table public.team_absences to anon, authenticated;
grant select, insert, update, delete on table public.team_announcements to anon, authenticated;
grant select, insert, update, delete on table public.employee_notes to anon, authenticated;

alter table public.team_absences enable row level security;
alter table public.team_announcements enable row level security;
alter table public.employee_notes enable row level security;

create policy "public_all_team_absences" on public.team_absences for all to anon, authenticated using (true) with check (true);
create policy "public_all_team_announcements" on public.team_announcements for all to anon, authenticated using (true) with check (true);
create policy "public_all_employee_notes" on public.employee_notes for all to anon, authenticated using (true) with check (true);

-- 9. Treinamentos Específicos por Colaborador (PDI)
create table if not exists public.employee_trainings (
  id text primary key,
  person_id text not null,
  person_name text not null,
  sector text not null check (sector in ('call_center', 'control_desk')),
  title text not null,
  category text not null default 'tecnico' check (category in ('tecnico', 'comportamental', 'tma_qualidade', 'sistema', 'processo')),
  priority text not null default 'media' check (priority in ('alta', 'media', 'normal')),
  status text not null default 'pendente' check (status in ('pendente', 'em_andamento', 'concluido')),
  due_date date,
  notes text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_employee_trainings_person on public.employee_trainings (person_id, status);
create index if not exists idx_employee_trainings_status on public.employee_trainings (status, due_date);

grant select, insert, update, delete on table public.employee_trainings to anon, authenticated;

alter table public.employee_trainings enable row level security;

create policy "public_all_employee_trainings" on public.employee_trainings
  for all to anon, authenticated using (true) with check (true);


-- 10. Usuários de acesso e autenticação (Tema Harry Potter / Mapa do Maroto)
create table if not exists public.app_users (
  id text primary key,
  username text not null unique,
  display_name text not null,
  password_hash text not null,
  house text not null default 'gryffindor' check (house in ('gryffindor', 'slytherin', 'ravenclaw', 'hufflepuff')),
  role_title text not null default 'Gestor de Operações',
  is_admin boolean not null default false,
  must_change_password boolean not null default true,
  active boolean not null default true,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.app_users enable row level security;

create policy "app_users_no_direct_access"
  on public.app_users
  for all
  to anon, authenticated
  using (false)
  with check (false);


-- 11. Chat Interno da Operação (Corujal — DMs e Sala Geral)
create table if not exists public.chat_messages (
  id text primary key,
  channel_key text not null,
  sender_username text not null,
  sender_name text not null,
  sender_house text not null default 'gryffindor',
  recipient_username text,
  category text not null default 'geral' check (category in ('geral', 'direcionamento', 'conhecimento', 'operacao', 'urgente')),
  body text not null,
  attachment_url text,
  attachment_name text,
  reply_to_id text,
  reply_preview jsonb,
  reactions jsonb not null default '{}'::jsonb,
  pinned boolean not null default false,
  read_by jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_chat_messages_channel_created
  on public.chat_messages (channel_key, created_at desc);

alter table public.chat_messages enable row level security;

create policy "chat_messages_no_direct_access"
  on public.chat_messages
  for all
  to anon, authenticated
  using (false)
  with check (false);


-- 12. Grupos Personalizados do Chat (Corujal)
create table if not exists public.chat_groups (
  id text primary key,
  name text not null,
  description text not null default '',
  emoji text not null default '⚡',
  members jsonb not null default '[]'::jsonb,
  created_by text not null,
  created_at timestamptz not null default now()
);

alter table public.chat_groups enable row level security;

create policy "chat_groups_no_direct_access"
  on public.chat_groups
  for all
  to anon, authenticated
  using (false)
  with check (false);
