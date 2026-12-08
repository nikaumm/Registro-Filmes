-- Alterações para: temporadas, capas, perfil e favoritos.
-- Rode no SQL Editor do Supabase ANTES de publicar a nova versão do site.
-- Tudo usa "if not exists": rodar duas vezes não causa problema.

-- =====================================================================
-- PASSO 0 (opcional, só leitura): confira quais séries serão convertidas.
-- Rode esta consulta sozinha primeiro. Ela não altera nada.
-- =====================================================================
-- select id, titulo,
--        (regexp_match(titulo, '^(.*\S)\s+S(\d+)$'))[1] as novo_titulo,
--        (regexp_match(titulo, '^(.*\S)\s+S(\d+)$'))[2]::int as temporada
-- from public.series
-- where titulo ~ '^.*\S\s+S\d+$'
-- order by titulo;

begin;

-- =====================================================================
-- 1. Temporadas e capas
-- =====================================================================
alter table public.series
  add column if not exists temporada smallint
    check (temporada between 1 and 999);

alter table public.series
  add column if not exists poster text
    check (poster ~ '^/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$');

alter table public.filmes
  add column if not exists poster text
    check (poster ~ '^/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$');

-- Converte "Invencível S2" em titulo = 'Invencível' e temporada = 2.
-- Títulos sem o sufixo " S<número>" ficam como estão, com temporada vazia.
update public.series
set temporada = (regexp_match(titulo, '^(.*\S)\s+S(\d+)$'))[2]::smallint,
    titulo    = (regexp_match(titulo, '^(.*\S)\s+S(\d+)$'))[1]
where temporada is null
  and titulo ~ '^.*\S\s+S\d+$';

-- =====================================================================
-- 2. Perfil (uma linha por usuário)
-- =====================================================================
create table if not exists public.perfil (
  user_id uuid primary key default auth.uid()
    references auth.users (id) on delete cascade,
  nome text check (char_length(nome) <= 60),
  descricao text check (char_length(descricao) <= 400),
  generos_favoritos text[] not null default '{}'
    check (cardinality(generos_favoritos) <= 5),
  atualizado_em timestamptz not null default now()
);

alter table public.perfil enable row level security;

drop policy if exists "perfil somente do dono" on public.perfil;
create policy "perfil somente do dono" on public.perfil
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on public.perfil from anon;
grant select, insert, update, delete on public.perfil to authenticated;

-- =====================================================================
-- 3. Favoritos (vitrine do perfil)
-- =====================================================================
create table if not exists public.favoritos (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid()
    references auth.users (id) on delete cascade,
  tipo text not null check (tipo in ('filme', 'serie')),
  tmdb_id integer not null check (tmdb_id > 0),
  titulo text not null check (char_length(titulo) between 1 and 200),
  ano smallint,
  poster text check (poster ~ '^/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$'),
  criado_em timestamptz not null default now(),
  unique (user_id, tipo, tmdb_id)
);

alter table public.favoritos enable row level security;

drop policy if exists "favoritos somente do dono" on public.favoritos;
create policy "favoritos somente do dono" on public.favoritos
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on public.favoritos from anon;
grant select, insert, update, delete on public.favoritos to authenticated;

-- =====================================================================
-- 4. Views de KPI respeitando o RLS
-- Sem security_invoker, uma view roda com as permissões do dono dela
-- e ignora o RLS das tabelas. Com ela ligada, cada usuário logado só
-- enxerga os próprios números. Se já estiver ligada, nada muda.
-- =====================================================================
alter view public.kpi_geral      set (security_invoker = on);
alter view public.kpi_ano        set (security_invoker = on);
alter view public.kpi_mes        set (security_invoker = on);
alter view public.kpi_genero     set (security_invoker = on);
alter view public.kpi_plataforma set (security_invoker = on);

commit;

-- =====================================================================
-- PASSO FINAL (opcional, só leitura): confira o resultado.
-- =====================================================================
-- select titulo, temporada from public.series where temporada is not null order by titulo, temporada;
-- select relname, reloptions from pg_class where relname like 'kpi_%';
