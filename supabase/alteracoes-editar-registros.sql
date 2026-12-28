-- Alterações para: editar e excluir registros de filmes e séries (lápis da janela, aba Por ano).
-- OPCIONAL: rode só se as consultas do PASSO 0 mostrarem que falta UPDATE ou DELETE.
-- O site já faz UPDATE nessas tabelas (resenhas, capas, concluir série), então o UPDATE
-- provavelmente já é permitido; o DELETE é usado pela primeira vez nesta versão.
-- Rodar duas vezes não causa problema: as regras só são criadas se ainda não houver uma que cubra o comando.

-- =====================================================================
-- PASSO 0 (só leitura): rode estas consultas sozinhas primeiro. Elas não alteram nada.
-- =====================================================================
-- 1. Colunas (confira que existem "id" e "user_id" nas duas tabelas, e como "status" é calculado):
-- select table_name, column_name, data_type, is_generated, generation_expression, column_default
-- from information_schema.columns
-- where table_schema = 'public' and table_name in ('filmes', 'series')
-- order by table_name, ordinal_position;
--
-- 2. Regras de acesso (RLS). Para editar: cmd = 'UPDATE' ou 'ALL'. Para excluir: cmd = 'DELETE' ou 'ALL'.
-- select tablename, policyname, cmd, roles, permissive, qual, with_check
-- from pg_policies
-- where schemaname = 'public' and tablename in ('filmes', 'series')
-- order by tablename, cmd;
-- select relname, relrowsecurity from pg_class
-- where oid in ('public.filmes'::regclass, 'public.series'::regclass);
--
-- 3. Permissões: "authenticated" precisa ter UPDATE e DELETE.
-- select table_name, grantee, privilege_type
-- from information_schema.role_table_grants
-- where table_schema = 'public' and table_name in ('filmes', 'series') and grantee in ('authenticated', 'anon')
-- order by table_name, grantee, privilege_type;
--
-- 4. Regras de valores (check) e gatilhos (o "status" das séries pode vir de um gatilho):
-- select conrelid::regclass as tabela, conname, pg_get_constraintdef(oid) as regra
-- from pg_constraint
-- where conrelid in ('public.filmes'::regclass, 'public.series'::regclass) order by 1, 2;
-- select tgrelid::regclass as tabela, tgname, pg_get_triggerdef(oid) as definicao
-- from pg_trigger
-- where tgrelid in ('public.filmes'::regclass, 'public.series'::regclass) and not tgisinternal;
--
-- 5. OBRIGATÓRIO antes de usar "Excluir registro" (a exclusão é feita pelo id):
-- as duas primeiras precisam vir vazias, e a terceira com 0 nas duas linhas.
-- select id, count(*) from public.filmes group by id having count(*) > 1;
-- select id, count(*) from public.series group by id having count(*) > 1;
-- select 'filmes sem id' as problema, count(*) from public.filmes where id is null
-- union all select 'series sem id', count(*) from public.series where id is null;
--
-- Dica: antes de testar a exclusão, exporte as tabelas (Table Editor → Export → CSV).
-- O plano gratuito do Supabase não tem restauração para um momento anterior.

begin;

-- =====================================================================
-- 1. Regras de acesso para alterar e excluir só os próprios registros
-- Pré-requisito: filmes e series têm a coluna user_id (consulta 1). Se não tiverem, o comando
-- falha, a transação é desfeita e nada muda.
-- Uma regra já existente (para authenticated ou public, do tipo PERMISSIVE) que cubra o comando
-- é mantida como está. O RLS não é ligado aqui: se a consulta 2 mostrar relrowsecurity = false,
-- ligar o RLS sem regras de leitura e inserção bloquearia o site inteiro. Por isso, com o RLS
-- desligado o arquivo para com um erro e não muda nada.
-- =====================================================================
do $$
declare
  tabela text;
begin
  foreach tabela in array array['filmes', 'series'] loop
    -- Com o RLS desligado as regras abaixo não valem e o grant liberaria alterar e excluir as
    -- linhas de qualquer usuário: nesse caso o arquivo para aqui, sem mudar nada.
    if not coalesce((select c.relrowsecurity from pg_class c
                     where c.oid = to_regclass(format('public.%I', tabela))), false) then
      raise exception 'A tabela public.% não existe ou está sem RLS. Nada foi alterado: ligue o RLS com as regras de leitura e inserção antes de rodar este arquivo.', tabela;
    end if;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public' and tablename = tabela
        and cmd in ('UPDATE', 'ALL') and permissive = 'PERMISSIVE'
        and ('authenticated' = any (roles) or 'public' = any (roles))
    ) then
      execute format(
        'create policy %I on public.%I for update to authenticated '
        || 'using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',
        tabela || ' alterar do dono', tabela);
    end if;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public' and tablename = tabela
        and cmd in ('DELETE', 'ALL') and permissive = 'PERMISSIVE'
        and ('authenticated' = any (roles) or 'public' = any (roles))
    ) then
      execute format(
        'create policy %I on public.%I for delete to authenticated '
        || 'using ((select auth.uid()) = user_id)',
        tabela || ' excluir do dono', tabela);
    end if;

    -- A permissão da tabela vem antes do RLS: sem ela o banco recusa mesmo com a regra certa.
    execute format('grant update, delete on public.%I to authenticated', tabela);
  end loop;
end
$$;

commit;

-- =====================================================================
-- PASSO FINAL (só leitura): repita as consultas 2 e 3 do PASSO 0.
-- No site, edite a nota de um registro de teste e exclua um registro de teste.
-- Se aparecer "O banco não alterou (ou não excluiu) o registro", ainda falta a regra ou a permissão.
-- =====================================================================
