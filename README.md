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
- Navegação em abas: **Feed** (página inicial), **Painel**, **Registrar**, **Por ano** e **Livros**
- Aba **Feed**, ordenada por relevância:
  - **Notícias** de cinema dos últimos dias (g1, CinePOP, Cinema com Rapadura, Variety, Deadline e
    The Hollywood Reporter), com filtro de idioma e ordem por relevância ou data. A mais relevante
    aparece em destaque, ao lado de uma lista com mais 4, e o botão "Mostrar mais" traz mais 6 por vez
  - **Leitura dentro do Feed:** ao clicar numa notícia, o texto completo abre na própria lista,
    na largura toda, sem sair do site; o link para o texto original continua lá
  - **Em cartaz nos cinemas** do Brasil, com link para ver as sessões perto de mim
  - **Lançamentos recentes** que já saíram dos cinemas, com onde assistir (streaming, aluguel e compra)
  - **Em breve nos cinemas**, com a data de estreia no Brasil
  - Os filmes que já registrei aparecem marcados com a minha nota, e dá para registrar um filme
    direto do Feed, com os dados do TMDB já preenchidos
- Menu de **configurações** (engrenagem): acesso ao **Perfil**, tema (claro, escuro ou automático) e Sair
- Registro de filmes e séries com busca automática no TMDB enquanto digito, com capa
- **Título no idioma digitado:** se digito o título em português, o registro usa o título e a capa
  em português do TMDB; se digito em inglês, usa os em inglês. Quando as duas versões são diferentes,
  a prévia mostra a escolha "Título em: Português | Inglês" para trocar à mão (o gênero fica sempre
  em português)
- Séries registradas **por temporada**: escolho a série no TMDB e a temporada numa lista
  (com ano, episódios e a capa da temporada), e dou nota para cada temporada
- **Resenhas**: cada filme visto (e cada temporada de série) pode ter uma resenha em texto, de até 5000
  caracteres. Dá para escrever ao registrar ou depois, clicando no registro na aba Por ano, onde a
  resenha é lida, editada ou apagada. A opção "Contém spoiler" esconde o texto até eu clicar em
  "Mostrar a resenha". Os registros com resenha têm um selo, e há um filtro "Só com resenha";
  um texto não salvo fica guardado como rascunho no navegador até eu salvar ou descartar
- **Editar e excluir registros**: na janela de um filme ou temporada (aba Por ano), o lápis abre todos
  os dados do registro (título, nota, data, gênero, duração, ano de lançamento e plataforma; nas séries,
  temporada, início e fim). Só os campos alterados são gravados, e o registro muda de ano sozinho se a
  data mudar. Há também o botão "Excluir registro", com confirmação. A ligação com o TMDB e a capa não
  mudam, e a resenha continua com o fluxo próprio
- Séries "em andamento", listadas na aba Registrar (modo Série, abaixo do formulário),
  que concluo depois, com nota e data de fim
- **Painel** com os indicadores numa coluna à esquerda e os gráficos (Chart.js) ocupando o resto
  da tela: notas dos últimos filmes em destaque, filmes por ano e gêneros, com animação de entrada
  (desligada quando o aparelho pede menos movimento)
- Aba **Por ano**: lista de filmes ou séries de cada ano, com a capa de cada um, troca de ano, busca
  e filtros (gênero, plataforma, nota mínima e ordenação) e um resumo (quantidade, nota média, horas).
  Cada registro abre numa janela com a resenha e o lápis para editar ou excluir.
  Registros antigos sem capa têm a capa procurada no TMDB e salva no registro
- Aba **Livros**: recomendações de livros sobre cinema por categoria (Estudo do cinema, Entretenimento,
  Base dos próximos lançamentos, Roteiro e técnica, Bastidores e biografias, Cinema brasileiro e
  Clássicos adaptados) e a **minha estante** (quero ler, lendo, lido, com nota e data de leitura),
  com busca para adicionar outros livros
  - As recomendações curadas ficam em [`livros-curados.js`](livros-curados.js). Cada livro foi conferido em
    fontes públicas (Open Library, catálogos e páginas de editoras), com o link de cada fonte e a data da
    verificação, e a edição brasileira aparece quando existe
  - "Base dos próximos lançamentos" é montada na hora: são as estreias dos próximos 6 meses no Brasil
    que o TMDB marca como baseadas em livro (veja abaixo como o livro é confirmado)
- Aba **Perfil**: nome, descrição, gêneros favoritos (escolhidos por mim e os mais vistos)
  e uma vitrine de filmes e séries favoritos com as capas do TMDB, no idioma em que o título foi digitado
- Modo claro e escuro com a paleta [Catppuccin](https://catppuccin.com/palette/) (Latte no claro, Mocha no
  escuro), ou automático (segue o aparelho), com layout responsivo. Os dois modos usam os mesmos papéis de cor
  (fundo, cartões, texto, destaque em malva e gráficos em azul) e o texto tem contraste WCAG AA (mínimo 4,5:1)
- Aviso quando o banco está pausado (o plano gratuito do Supabase pausa após 7 dias sem uso)

## Tecnologias

HTML, CSS, JavaScript · Supabase (PostgreSQL, Auth, Edge Functions em Deno) ·
API do TMDB · Open Library · Google Books · Wikidata · Chart.js · GitHub Pages ·
Python/pandas (migração dos dados da planilha)

## Arquitetura

```
Navegador (GitHub Pages) ──► Supabase Auth + PostgreSQL (com RLS)
                         ├─► Edge Function "tmdb" ──► API do TMDB (busca, detalhes e capas
                         │                            em português e em inglês)
                         ├─► Edge Function "feed" ──► API do TMDB (listas de filmes)
                         │                        ├─► RSS dos sites de notícias
                         │                        └─► página da notícia (texto para ler no Feed)
                         └─► Edge Function "livros" ─► Google Books (com chave) ou Open Library (busca)
                                                   ├─► API do TMDB (estreias baseadas em livro)
                                                   └─► Wikidata (obra em que o filme se baseia)
```

### Como o idioma do título é escolhido

A função `tmdb` busca o título digitado em português e em inglês ao mesmo tempo e compara o que
foi digitado com o título de cada idioma (semelhança por pares de letras). O idioma mais parecido
vence; no empate, fica o português. A escolha pode ser trocada na prévia antes de salvar.

### Capas dos registros antigos

Ao abrir um ano, os registros sem capa são enviados à função `tmdb` (até 25 por vez). Ela usa o
`tmdb_id` do registro; sem ele, só aceita o resultado quando há **um único** título igual ao
registrado (e o mesmo ano de lançamento, quando conhecido), para não salvar a capa de outro filme.
A capa encontrada é salva no registro. Os que não tiveram capa encontrada só são procurados de
novo depois de 30 dias (a data da tentativa fica guardada no navegador).

### Leitura das notícias dentro do Feed

O RSS traz só um resumo. Para mostrar o texto inteiro, a função `feed` baixa a página da notícia
e separa o texto do resto (menus, anúncios, links de "leia também") com o
[Readability](https://github.com/mozilla/readability), a mesma biblioteca do modo leitura do
Firefox, e o `linkedom`. No g1, que tem um formato próprio, o texto é lido direto dos blocos da
matéria. O resultado volta só como parágrafos, intertítulos, listas e citações em texto puro e
fica guardado por 6 horas. Se o site não deixar baixar a página, o g1 e o Cinema com Rapadura
usam o texto completo que vem no próprio RSS; nos outros, aparece o resumo com o link para o site.

### Como o Feed decide a relevância

- **Filmes:** a popularidade do TMDB, que mede buscas, visitas, votos e listas da semana.
  - "Em cartaz" usa a lista de filmes em exibição no Brasil.
  - "Lançamentos recentes" são filmes que estrearam nos cinemas do Brasil entre 3 semanas e
    6 meses atrás e que não estão mais nessa lista.
  - "Em breve" são as estreias dos próximos 6 meses no Brasil.
  - Relançamentos de filmes antigos ficam de fora.
- **Notícias:** notícia não tem uma popularidade pública, então a nota junta dois sinais.
  - O frescor: a nota cai pela metade a cada 30 horas.
  - O assunto: a notícia ganha bônus quando cita um filme das listas do Feed ou um ator ou diretor
    em alta no TMDB.
  - Os filmes e pessoas citados aparecem como etiquetas na notícia.

### Como a aba Livros confirma o livro de um filme

O TMDB marca os filmes baseados em livro com palavras-chave ("based on novel or book", "based on short story",
"based on children's book", "based on young adult novel" e "based on graphic novel"), mas não diz **qual** é o
livro. A função `livros` busca as estreias dos próximos 6 meses com essas palavras-chave, confere o nome da
palavra-chave em cada filme e só mostra o título do livro quando ele é confirmado:

1. **Wikidata:** o filme (pelo id do TMDB, propriedade P4947) aponta para a obra em que se baseia (P144), e a
   obra tem autor (P50) e título. Quando o filme aponta para mais de uma obra (*Wicked* aponta para o musical
   e para *O Mágico de Oz*), vale só a que tem o mesmo título do filme; se nenhuma tiver, a Wikidata não
   confirma. O "título original" vem da propriedade P1476.
2. **TMDB + Open Library:** o TMDB diz quem escreveu a obra (equipe com cargo "Novel", "Book", "Author",
   "Short Story" ou "Graphic Novel"), e a Open Library tem um livro desse autor com exatamente o mesmo título
   original do filme.
3. **TMDB + Google Books** (só com a chave do Google): existe uma edição em português com o título do filme
   no Brasil e o mesmo autor.

Sem confirmação, o filme aparece como "livro não confirmado", com o autor quando o TMDB o informa. Nada é
preenchido por palpite. Em dezembro de 2026, a Wikidata tinha a obra de origem de só 8 dos 115 filmes com
estreia nos 6 meses seguintes, por isso os outros caminhos são importantes. A busca tem um prazo de 30
segundos: se as fontes de livros demorarem, os filmes que faltam voltam sem conferir, o site avisa, e o
resultado fica guardado por só 30 minutos (o normal são 12 horas).

### Limitação: sessões por cinema

Não existe uma API pública e gratuita com as sessões de cada cinema do Brasil. A Ingresso.com só
libera os dados por contrato comercial, e as APIs internacionais de horários são pagas. Por isso,
cada filme em cartaz tem o botão **"Ver sessões perto de mim"**, que abre a busca do Google com os
cinemas e horários da sua localização. Para mostrar as sessões dentro do site, seria preciso
contratar uma API de horários (por exemplo, a SerpApi, que tem um plano gratuito pequeno) e
adaptar a função `feed`.

## Segurança

- **Row Level Security:** cada linha só pode ser lida ou alterada pelo próprio dono (`auth.uid()`),
  inclusive nas tabelas `perfil`, `favoritos` e `livros`. Editar e excluir registros exige regra e
  permissão (`grant`) de UPDATE e DELETE em `filmes` e `series`; o site confere se o banco alterou
  mesmo a linha e avisa quando a regra não deixa (veja `supabase/alteracoes-editar-registros.sql`).
- As views de KPI usam `security_invoker`, então também respeitam o RLS.
- A chave `sb_publishable` no `app.js` é pública por natureza. Sem login, ela não dá acesso a dados.
- O token do TMDB fica guardado como secret das Edge Functions e nunca vai para o navegador.
  As três funções só atendem usuários logados e não devolvem detalhes técnicos de erro.
  A chave do Google Books também é um secret e vai no cabeçalho das consultas, não no endereço.
- **Content Security Policy** no `index.html`: o navegador só executa scripts do próprio site e do
  jsDelivr, só conecta ao Supabase do projeto e só carrega imagens do TMDB e das fotos de notícias
  de quatro domínios fixos (g1, Cinema com Rapadura, Variety e Deadline), além das capas de livros
  da Open Library (que redireciona para o Internet Archive, `archive.org`) e do Google Books.
- Os sites de notícias são lidos pela Edge Function `feed`, e não pelo navegador. A função aceita
  só links `https` e só usa fotos dos domínios permitidos para cada fonte. Os links de notícias abrem
  em nova aba, sem repassar de onde veio o clique (`noopener noreferrer`).
- Para ler uma notícia dentro do Feed, a função `feed` só baixa páginas dos sites das seis fontes
  (qualquer outro endereço é recusado), segue redirecionamentos apenas para esses mesmos sites
  (no máximo 4), para de ler páginas acima de 6 MB e descarta scripts antes de analisar o HTML.
  O texto chega ao navegador como texto puro e entra na página com `textContent`.
- **Subresource Integrity** nos scripts do CDN: se o arquivo for alterado, o navegador não o executa.
- Todo texto vindo do banco ou do TMDB entra na página com `textContent`, nunca como HTML. As resenhas são
  texto puro (as quebras de linha são mantidas pelo CSS).
- A função `livros` só consulta a Open Library, a Wikidata, o Google Books e o TMDB, com endereços fixos.
  As consultas levam só o termo buscado ou ids públicos de filmes. As capas de livros só são aceitas desses
  dois domínios, no site e no banco (`check` na tabela `livros`).
- Ao sair, a página é recarregada para não deixar dados pessoais na tela.
- Arquivos com dados pessoais (CSV) e scripts locais estão no `.gitignore`.

## Banco de dados

Tabelas `filmes` e `series` (com `temporada` e as colunas da resenha: `resenha`, `resenha_spoiler` e
`resenha_em`), `perfil`, `favoritos` e `livros` (a estante), e views de KPI
(`kpi_geral`, `kpi_ano`, `kpi_mes`, `kpi_genero`, `kpi_plataforma`).

O código das Edge Functions está em [`supabase/functions/tmdb/index.ts`](supabase/functions/tmdb/index.ts),
[`supabase/functions/feed/index.ts`](supabase/functions/feed/index.ts) e
[`supabase/functions/livros/index.ts`](supabase/functions/livros/index.ts), e as alterações do banco em
[`supabase/alteracoes-temporadas-perfil-favoritos.sql`](supabase/alteracoes-temporadas-perfil-favoritos.sql),
[`supabase/alteracoes-resenhas-livros.sql`](supabase/alteracoes-resenhas-livros.sql) e
[`supabase/alteracoes-editar-registros.sql`](supabase/alteracoes-editar-registros.sql) (opcional: regras de
UPDATE e DELETE para editar e excluir registros, com consultas de conferência antes).

## Como rodar sua própria cópia

1. Crie um projeto no [Supabase](https://supabase.com) e as tabelas `filmes` e `series` com RLS.
2. Rode no SQL Editor, nesta ordem: `supabase/alteracoes-temporadas-perfil-favoritos.sql` e
   `supabase/alteracoes-resenhas-livros.sql`. Para editar e excluir registros, o RLS e o `grant` precisam
   permitir UPDATE e DELETE em `filmes` e `series`: confira com o passo 0 de
   `supabase/alteracoes-editar-registros.sql` e rode o arquivo se faltar alguma coisa.
3. Salve seu token do TMDB como secret `TMDB_TOKEN` (em Edge Functions → Secrets). As três funções usam o mesmo.
   Opcional: uma chave da API do Google Books como secret `GOOGLE_BOOKS_KEY` (sem ela, a busca de livros
   usa só a Open Library e não procura edições em português dos livros das próximas estreias).
4. Publique as Edge Functions `tmdb`, `feed` e `livros` (pastas `supabase/functions/tmdb`,
   `supabase/functions/feed` e `supabase/functions/livros`).
   Pelo painel: Edge Functions → Deploy a new function → Via Editor, use o nome da pasta e cole o `index.ts`.
   Pela linha de comando: `supabase functions deploy feed`.
   Sempre que o `index.ts` de uma função mudar, publique de novo (no painel: abra a função →
   Code → cole o arquivo novo → Deploy).
5. No `app.js`, troque `URL_SUPABASE` e `CHAVE_PUBLICAVEL` pelos dados do seu projeto,
   e no `index.html` troque o endereço do Supabase em `connect-src` (Content Security Policy).
6. Publique a pasta no GitHub Pages (ou abra o `index.html` com um servidor local).

## O que aprendi

- Modelar tabelas e escrever consultas SQL
- Proteger dados com RLS em vez de esconder chaves
- Consumir uma API externa sem expor o token
- Tratar erros de conexão com mensagens claras para o usuário
- Usar git e publicar no GitHub Pages

## Próximos passos

- [ ] Conectar o Power BI ao banco
- [ ] Sessões por cinema dentro do site (depende de uma API de horários paga)

## Créditos

This product uses the TMDB API but is not endorsed or certified by TMDB.
Dados de onde assistir: JustWatch. As notícias mostram a fonte e o link para o texto original em cada site.
Livros: [Open Library](https://openlibrary.org), Google Books e [Wikidata](https://www.wikidata.org).
Cores: [Catppuccin](https://github.com/catppuccin/palette) (licença MIT).
