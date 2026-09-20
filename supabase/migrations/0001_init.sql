-- Paperly 初始 schema
-- 数据模型见 PLAN.md，动态 AI Fields 不固化为 Paper 列，存于 ai_values jsonb。

create table if not exists public.papers (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  chinese_title text,
  website_url text,
  pdf_source text,
  publication_source text,
  paper_types text[] not null default '{}',
  published_at text,
  keywords text[] not null default '{}',
  reading_status text not null default 'To Read',
  my_notes text,
  ai_values jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.field_definitions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  prompt text not null,
  type text not null default 'short_text',
  enabled boolean not null default true,
  "order" integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.highlights (
  id uuid primary key default gen_random_uuid(),
  paper_id uuid not null references public.papers(id) on delete cascade,
  text text not null,
  page integer not null,
  "position" jsonb,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.knowledge_cards (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  content text not null,
  paper_id uuid references public.papers(id) on delete set null,
  highlight_id uuid references public.highlights(id) on delete set null,
  source_text text,
  source_page integer,
  tags text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.paper_projects (
  paper_id uuid not null references public.papers(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  primary key (paper_id, project_id)
);

create table if not exists public.knowledge_card_projects (
  knowledge_card_id uuid not null references public.knowledge_cards(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  primary key (knowledge_card_id, project_id)
);

create index if not exists highlights_paper_id_idx on public.highlights(paper_id);
create index if not exists knowledge_cards_paper_id_idx on public.knowledge_cards(paper_id);
create index if not exists field_definitions_order_idx on public.field_definitions("order");

-- updated_at 自动更新
create or replace function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists papers_set_updated_at on public.papers;
create trigger papers_set_updated_at
  before update on public.papers
  for each row execute function public.set_updated_at();

drop trigger if exists projects_set_updated_at on public.projects;
create trigger projects_set_updated_at
  before update on public.projects
  for each row execute function public.set_updated_at();

drop trigger if exists field_definitions_set_updated_at on public.field_definitions;
create trigger field_definitions_set_updated_at
  before update on public.field_definitions
  for each row execute function public.set_updated_at();

drop trigger if exists knowledge_cards_set_updated_at on public.knowledge_cards;
create trigger knowledge_cards_set_updated_at
  before update on public.knowledge_cards
  for each row execute function public.set_updated_at();

-- 默认启用 RLS；服务端使用 service_role 绕过。无 anon 策略 = 未授权客户端不可读写。
alter table public.papers enable row level security;
alter table public.projects enable row level security;
alter table public.field_definitions enable row level security;
alter table public.highlights enable row level security;
alter table public.knowledge_cards enable row level security;
alter table public.paper_projects enable row level security;
alter table public.knowledge_card_projects enable row level security;

-- 上传 PDF 使用的公开存储桶（PDF Viewer 直接读取公开 URL）
insert into storage.buckets (id, name, public)
values ('pdfs', 'pdfs', true)
on conflict (id) do nothing;
