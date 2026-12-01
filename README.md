# 🎬 Registro de Filmes

Registro pessoal de filmes e séries: registro o que assisto, com nota, data e plataforma,
e os dados de ano, duração e gêneros vêm automaticamente da API do TMDB.

🔗 **Site:** https://nikaumm.github.io/Registro-Filmes/ (acesso restrito ao dono)

![Tela do site no modo claro](capturaclaro.png)
![Tela do site no modo escuro](capturaescuro.png)

## Por que fiz

Eu registrava tudo numa planilha do Google Sheets, com médias calculadas à mão e erros
(uma média de 2026 aparecia como 4,10 em vez de 7,18). Migrei para um banco PostgreSQL
para aprender SQL, APIs e desenvolvimento web na prática.

## Funcionalidades

- Login com e-mail e senha (cadastro público desativado)
- Navegação em abas: **Painel**, **Registrar**, **Por ano** e **Perfil**
- Registro de filmes e séries com busca automática no TMDB enquanto digito, com capa
- Séries registradas **por temporada**: escolho a série no TMDB e a temporada numa lista
  (com ano, episódios e a capa da temporada), e dou nota para cada temporada
- Séries "em andamento", que concluo depois, com nota e data de fim
- Painel com indicadores, gráfico em destaque com as notas dos últimos filmes e gráficos por ano e gênero (Chart.js)
- Aba **Por ano**: lista de filmes ou séries de cada ano, com troca de ano, busca e filtros
  (gênero, plataforma, nota mínima e ordenação) e um resumo (quantidade, nota média, horas)
- Aba **Perfil**: nome, descrição, gêneros favoritos (escolhidos por mim e os mais vistos)
  e uma vitrine de filmes e séries favoritos com as capas do TMDB
- Modo claro (tons de café) e modo escuro (tons de azul), com layout responsivo
- Aviso quando o banco está pausado (o plano gratuito do Supabase pausa após 7 dias sem uso)

## Tecnologias

HTML, CSS, JavaScript · Supabase (PostgreSQL, Auth, Edge Functions em Deno) ·
API do TMDB · Chart.js · GitHub Pages · Python/pandas (migração dos dados da planilha)

## Arquitetura

```
Navegador (GitHub Pages) ──► Supabase Auth + PostgreSQL (com RLS)
                         └─► Edge Function "tmdb" ──► API do TMDB
```

## Segurança

- **Row Level Security:** cada linha só pode ser lida ou alterada pelo próprio dono (`auth.uid()`),
  inclusive nas tabelas novas `perfil` e `favoritos`.
- As views de KPI usam `security_invoker`, então também respeitam o RLS.
- A chave `sb_publishable` no `app.js` é pública por natureza. Sem login, ela não dá acesso a dados.
- O token do TMDB fica guardado como secret na Edge Function e nunca vai para o navegador.
  A função só atende usuários logados e não devolve detalhes técnicos de erro.
- **Content Security Policy** no `index.html`: o navegador só executa scripts do próprio site e do
  jsDelivr, só conecta ao Supabase do projeto e só carrega imagens do TMDB.
- **Subresource Integrity** nos scripts do CDN: se o arquivo for alterado, o navegador não o executa.
- Todo texto vindo do banco ou do TMDB entra na página com `textContent`, nunca como HTML.
- Ao sair, a página é recarregada para não deixar dados pessoais na tela.
- Arquivos com dados pessoais (CSV) e scripts locais estão no `.gitignore`.

## Banco de dados

Tabelas `filmes`, `series` (com a coluna `temporada`), `perfil` e `favoritos`, e views de KPI
(`kpi_geral`, `kpi_ano`, `kpi_mes`, `kpi_genero`, `kpi_plataforma`).

O código da Edge Function está em [`supabase/functions/tmdb/index.ts`](supabase/functions/tmdb/index.ts)
e as alterações do banco em [`supabase/alteracoes-temporadas-perfil-favoritos.sql`](supabase/alteracoes-temporadas-perfil-favoritos.sql).

## Como rodar sua própria cópia

1. Crie um projeto no [Supabase](https://supabase.com) e as tabelas `filmes` e `series` com RLS.
2. Rode o SQL de `supabase/alteracoes-temporadas-perfil-favoritos.sql` no SQL Editor.
3. Publique a Edge Function `tmdb` (pasta `supabase/functions/tmdb`) e salve seu token do TMDB como secret `TMDB_TOKEN`.
4. No `app.js`, troque `URL_SUPABASE` e `CHAVE_PUBLICAVEL` pelos dados do seu projeto,
   e no `index.html` troque o endereço do Supabase em `connect-src` (Content Security Policy).
5. Publique a pasta no GitHub Pages (ou abra o `index.html` com um servidor local).

## O que aprendi

- Modelar tabelas e escrever consultas SQL
- Proteger dados com RLS em vez de esconder chaves
- Consumir uma API externa sem expor o token
- Tratar erros de conexão com mensagens claras para o usuário
- Usar git e publicar no GitHub Pages

## Próximos passos

- [ ] Conectar o Power BI ao banco

## Créditos

This product uses the TMDB API but is not endorsed or certified by TMDB.
