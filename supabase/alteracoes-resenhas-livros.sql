-- Alterações para: resenhas (filmes e séries) e estante de livros.
-- Rode no SQL Editor do Supabase ANTES de publicar a nova versão do site.
-- Tudo usa "if not exists" ou confere antes de mudar: rodar duas vezes não causa problema.

-- =====================================================================
-- PASSO 0 (opcional, só leitura): confira as colunas "id" e as regras de acesso.
-- Rode estas consultas sozinhas primeiro. Elas não alteram nada.
-- =====================================================================
-- select table_name, column_name, data_type
-- from information_schema.columns
-- where table_schema = 'public' and table_name in ('filmes', 'series') and column_name in ('id', 'user_id');
--
-- select tablename, policyname, cmd from pg_policies
-- where schemaname = 'public' and tablename in ('filmes', 'series');
-- (Para salvar uma resenha, a regra de acesso precisa permitir UPDATE: cmd = 'UPDATE' ou 'ALL'.)
--
-- Se filmes já tem "id", confira que não há números repetidos (a resenha é salva pelo id).
-- O resultado precisa vir vazio. Se vier alguma linha, não siga: os ids repetidos precisam ser corrigidos antes.
-- select id, count(*) from public.filmes group by id having count(*) > 1;
-- select id, count(*) from public.series group by id having count(*) > 1;

begin;

-- =====================================================================
-- 1. Identificador dos filmes
-- A resenha é salva no registro certo pelo "id". Se a tabela filmes ainda não
-- tiver essa coluna, ela é criada e numerada automaticamente (os registros
-- antigos também recebem um número). Se já tiver, nada muda.
-- =====================================================================
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'filmes' and column_name = 'id'
  ) then
    alter table public.filmes add column id bigint generated always as identity;
    alter table public.filmes add constraint filmes_id_unico unique (id);
  end if;
end
$$;

-- =====================================================================
-- 2. Resenhas
-- Uma resenha por registro: se um filme é visto duas vezes, cada vez tem a sua.
-- Nas séries, uma por temporada. Texto puro, até 5000 caracteres.
-- As regras de acesso (RLS) que já protegem filmes e series valem para as colunas novas.
-- =====================================================================
alter table public.filmes
  add column if not exists resenha text
    check (char_length(resenha) between 1 and 5000),
  add column if not exists resenha_spoiler boolean not null default false,
  add column if not exists resenha_em timestamptz;

alter table public.series
  add column if not exists resenha text
    check (char_length(resenha) between 1 and 5000),
  add column if not exists resenha_spoiler boolean not null default false,
  add column if not exists resenha_em timestamptz;

-- =====================================================================
-- 3. Estante de livros (quero ler, lendo, lido)
-- fonte: de onde veio o livro. fonte_id: o id dele nessa fonte
--   openlibrary → id da obra ("OL123W"); googlebooks → id do volume;
--   isbn → o ISBN (livros da lista curada que não estão na Open Library).
-- capa: endereço https da capa, só dos dois serviços de capas aceitos pelo site.
-- O link para a página do livro é montado pelo site a partir de fonte e fonte_id.
-- =====================================================================
create table if not exists public.livros (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid()
    references auth.users (id) on delete cascade,
  fonte text not null check (fonte in ('openlibrary', 'googlebooks', 'isbn')),
  fonte_id text not null check (fonte_id ~ '^[A-Za-z0-9_-]{1,40}$'),
  titulo text not null check (char_length(titulo) between 1 and 300),
  autores text check (char_length(autores) <= 300),
  ano smallint check (ano between 1000 and 2100),
  capa text check (
    char_length(capa) <= 300
    and capa ~ '^https://(covers\.openlibrary\.org|books\.google\.com|books\.googleusercontent\.com)/'
  ),
  categoria text check (char_length(categoria) <= 40),
  status text not null default 'quero_ler'
    check (status in ('quero_ler', 'lendo', 'lido')),
  nota numeric(4, 2) check (nota between 0 and 10),
  lido_em date,
  criado_em timestamptz not null default now(),
  unique (user_id, fonte, fonte_id)
);

alter table public.livros enable row level security;

drop policy if exists "livros somente do dono" on public.livros;
create policy "livros somente do dono" on public.livros
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on public.livros from anon;
grant select, insert, update, delete on public.livros to authenticated;

commit;

-- =====================================================================
-- PASSO FINAL (opcional, só leitura): confira o resultado.
-- =====================================================================
-- select column_name from information_schema.columns
-- where table_schema = 'public' and table_name in ('filmes', 'series') and column_name like 'resenha%';
-- select count(*) from public.livros;
