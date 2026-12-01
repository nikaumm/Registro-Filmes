"use strict";

// =====================================================================
// 1. Configuração do projeto
// A chave publicável é pública por natureza: sem login ela não lê nada,
// porque todas as tabelas têm RLS (cada linha só é visível para o dono).
// =====================================================================
const URL_SUPABASE = "https://omdjovzztlopcwemmklf.supabase.co";
const CHAVE_PUBLICAVEL = "sb_publishable_dj9sF1vqTv9RP6LQq5m_ow_LSNhzDiS";
const banco = supabase.createClient(URL_SUPABASE, CHAVE_PUBLICAVEL);

const IMAGEM_TMDB = "https://image.tmdb.org/t/p/";
const CAMINHO_POSTER = /^\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/;
const LIMITE_FAVORITOS = 6;
const LIMITE_GENEROS = 5;
const ABAS = ["painel", "registrar", "ano", "perfil"];

let usuarioId = null;

// =====================================================================
// 2. Utilidades
// =====================================================================
const elemento = (id) => document.getElementById(id);

function criar(tag, classe, texto) {
  const novo = document.createElement(tag);
  if (classe) novo.className = classe;
  if (texto !== undefined && texto !== null) novo.textContent = texto;
  return novo;
}

function criarBotao(texto, aoClicar, classe = "secundario") {
  const botao = criar("button", classe, texto);
  botao.type = "button";
  botao.addEventListener("click", aoClicar);
  return botao;
}

const formatoNumero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });

function formatarNumero(valor) {
  if (valor === null || valor === undefined || valor === "") return "–";
  const numero = Number(valor);
  return Number.isFinite(numero) ? formatoNumero.format(numero) : String(valor);
}

// "2026-10-12" → "12/10/2026" (ou "12/10" sem o ano)
function formatarData(iso, comAno = true) {
  if (!iso) return "";
  const [ano, mes, dia] = iso.split("-");
  return comAno ? `${dia}/${mes}/${ano}` : `${dia}/${mes}`;
}

function nomeSerie(serie) {
  return serie.temporada ? `${serie.titulo} · T${serie.temporada}` : serie.titulo;
}

function numeroOuNulo(valor) {
  return valor === "" ? null : Number(valor);
}

function textoOuNulo(valor) {
  const limpo = valor.trim();
  return limpo === "" ? null : limpo;
}

function hoje() {
  const agora = new Date();
  const mes = String(agora.getMonth() + 1).padStart(2, "0");
  const dia = String(agora.getDate()).padStart(2, "0");
  return `${agora.getFullYear()}-${mes}-${dia}`;
}

function media(valores) {
  const validos = valores.filter((v) => v !== null && v !== undefined).map(Number);
  if (validos.length === 0) return null;
  return Math.round((validos.reduce((a, b) => a + b, 0) / validos.length) * 100) / 100;
}

function ordenarTexto(lista) {
  return [...lista].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

// Capas do TMDB: só aceita caminhos no formato "/abc123.jpg" e monta a URL
// com o domínio fixo, para nunca carregar imagem de outro endereço.
function urlPoster(caminho, tamanho = "w342") {
  return typeof caminho === "string" && CAMINHO_POSTER.test(caminho)
    ? `${IMAGEM_TMDB}${tamanho}${caminho}`
    : null;
}

function criarPoster(caminho, titulo, tamanho = "w342") {
  const url = urlPoster(caminho, tamanho);
  if (url) {
    const imagem = criar("img", "poster");
    imagem.src = url;
    imagem.alt = `Capa de ${titulo}`;
    imagem.loading = "lazy";
    imagem.decoding = "async";
    imagem.referrerPolicy = "no-referrer";
    return imagem;
  }
  // Sem capa: um bloco neutro do mesmo tamanho (o título já aparece ao lado ou embaixo).
  const vazio = criar("div", "poster poster-vazio");
  vazio.setAttribute("aria-hidden", "true");
  return vazio;
}

// =====================================================================
// 3. Avisos e erros
// =====================================================================
let esperaAviso;

function avisar(mensagem, duracao = 4000) {
  const caixa = elemento("aviso");
  caixa.textContent = mensagem;
  caixa.classList.toggle("visivel", Boolean(mensagem));
  clearTimeout(esperaAviso);
  if (mensagem && duracao) {
    esperaAviso = setTimeout(() => caixa.classList.remove("visivel"), duracao);
  }
}

// O Supabase gratuito pausa o projeto depois de 7 dias sem uso.
// Pausado, o servidor não responde e toda chamada falha antes de chegar ao banco.
function ehFalhaDeConexao(error) {
  if (!error) return false;
  if (error.name === "AuthRetryableFetchError" || error.name === "FunctionsFetchError") return true;
  return /failed to fetch|networkerror|load failed|fetch failed/i.test(error.message ?? "");
}

function mostrarPausado() {
  elemento("aviso-pausado-texto").textContent = navigator.onLine
    ? "O banco de dados não respondeu. Provavelmente o projeto do Supabase está pausado " +
      "(projetos gratuitos pausam depois de 7 dias sem uso). Abra o painel, clique em " +
      "\"Restore project\", espere alguns minutos e tente de novo."
    : "Você está sem internet. Confira a conexão e tente de novo.";
  elemento("aviso-pausado").hidden = false;
  avisar("");
}

// Mostra o erro: se for falha de conexão, abre o aviso de banco pausado.
// mostrarDetalhe = false esconde a mensagem técnica do erro.
function explicarErro(texto, error, mostrarDetalhe = true) {
  if (ehFalhaDeConexao(error)) {
    mostrarPausado();
    return;
  }
  avisar(mostrarDetalhe && error?.message ? `${texto}: ${error.message}` : `${texto}.`, 8000);
}

// Pergunta ao servidor se ele está no ar, sem precisar de login.
async function verificarServidor() {
  try {
    const resposta = await fetch(`${URL_SUPABASE}/auth/v1/health`, {
      headers: { apikey: CHAVE_PUBLICAVEL },
    });
    if (resposta.status >= 500) mostrarPausado();
  } catch {
    mostrarPausado();
  }
}

const idProjeto = new URL(URL_SUPABASE).hostname.split(".")[0];
elemento("link-supabase").href = `https://supabase.com/dashboard/project/${idProjeto}`;
elemento("tentar-de-novo").addEventListener("click", () => location.reload());

// =====================================================================
// 4. Telas e abas
// =====================================================================
const abasCarregadas = new Set();

function mostrarTelas(logado) {
  elemento("tela-login").hidden = logado;
  elemento("tela-app").hidden = !logado;
  elemento("abas").hidden = !logado;
  elemento("sair").hidden = !logado;
}

function abaDoEndereco() {
  const nome = location.hash.slice(1);
  return ABAS.includes(nome) ? nome : "painel";
}

function abrirAba(nome) {
  for (const aba of ABAS) elemento(`aba-${aba}`).hidden = aba !== nome;
  for (const link of document.querySelectorAll("#abas a")) {
    if (link.dataset.aba === nome) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  carregarAba(nome);
}

async function carregarAba(nome) {
  if (abasCarregadas.has(nome)) return;
  abasCarregadas.add(nome);
  if (nome === "painel") await carregarPainel();
  if (nome === "registrar") await Promise.all([carregarUltimos(), carregarUltimasSeries()]);
  if (nome === "ano") await carregarAnos();
  if (nome === "perfil") await carregarPerfil();
}

// Depois de salvar algo, as outras abas recarregam na próxima vez que forem abertas.
function marcarDesatualizado() {
  abasCarregadas.clear();
  abasCarregadas.add(abaDoEndereco());
}

window.addEventListener("hashchange", () => {
  if (!elemento("tela-app").hidden) abrirAba(abaDoEndereco());
});

// =====================================================================
// 5. Painel
// =====================================================================
const graficos = {};
const dadosGraficos = {};

function criarCartao(rotulo, valor) {
  const cartao = criar("div", "kpi");
  cartao.append(criar("strong", "", formatarNumero(valor)), criar("span", "", rotulo));
  return cartao;
}

function corDoTema(nome) {
  return getComputedStyle(document.documentElement).getPropertyValue(nome).trim();
}

// opcoes: { horizontal, maximo, destaque, titulos (rótulos completos para a dica) }
function desenharGrafico(id, rotulos, valores, opcoes = {}) {
  dadosGraficos[id] = { rotulos, valores, opcoes };
  const { horizontal = false, maximo, destaque = false, titulos } = opcoes;
  const texto = corDoTema("--cor-texto-suave");
  const linha = corDoTema("--cor-linha");
  const eixoValor = { beginAtZero: true, grid: { color: linha }, border: { display: false }, ticks: { color: texto, precision: 0 } };
  const eixoRotulo = { grid: { display: false }, border: { display: false }, ticks: { color: texto } };
  if (maximo) eixoValor.max = maximo;

  graficos[id]?.destroy();
  graficos[id] = new Chart(elemento(id), {
    type: "bar",
    data: {
      labels: rotulos,
      datasets: [{
        data: valores,
        backgroundColor: corDoTema(destaque ? "--cor-grafico-destaque" : "--cor-grafico"),
        borderRadius: 6,
        maxBarThickness: horizontal ? 18 : 40,
      }],
    },
    options: {
      maintainAspectRatio: false,
      indexAxis: horizontal ? "y" : "x",
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: (itens) => (titulos ? titulos[itens[0].dataIndex] : itens[0].label),
            label: (item) => formatarNumero(horizontal ? item.parsed.x : item.parsed.y),
          },
        },
      },
      scales: horizontal ? { x: eixoValor, y: eixoRotulo } : { x: eixoRotulo, y: eixoValor },
    },
  });
}

function redesenharGraficos() {
  for (const [id, { rotulos, valores, opcoes }] of Object.entries(dadosGraficos)) {
    desenharGrafico(id, rotulos, valores, opcoes);
  }
}

function encurtar(texto, limite = 26) {
  return texto.length > limite ? `${texto.slice(0, limite - 1)}…` : texto;
}

async function carregarPainel() {
  const [geral, anos, generos, ultimos] = await Promise.all([
    banco.from("kpi_geral").select("*").single(),
    banco.from("kpi_ano").select("*").order("ano"),
    banco.from("kpi_genero").select("*").order("filmes", { ascending: false }).limit(8),
    banco.from("filmes")
      .select("titulo, nota, data_assistido")
      .not("titulo", "is", null)
      .not("data_assistido", "is", null)
      .order("data_assistido", { ascending: false })
      .order("registrado_em", { ascending: false })
      .limit(10),
    carregarSeriesEmAndamento(),
  ]);

  const erro = geral.error || anos.error || generos.error || ultimos.error;
  if (erro) {
    abasCarregadas.delete("painel");
    explicarErro("Não consegui carregar o painel", erro, false);
    return;
  }

  const k = geral.data;
  elemento("kpis").replaceChildren(
    criarCartao("Filmes", k.filmes),
    criarCartao("Nota média", k.nota_media),
    criarCartao("Horas", k.horas),
    criarCartao("Favoritos", k.favoritos)
  );

  // O mais recente fica no topo do gráfico.
  const recentes = ultimos.data;
  desenharGrafico("grafico-ultimos",
    recentes.map((f) => encurtar(f.titulo)),
    recentes.map((f) => f.nota),
    {
      horizontal: true,
      maximo: 10,
      destaque: true,
      titulos: recentes.map((f) => `${f.titulo} (${formatarData(f.data_assistido)})`),
    });

  desenharGrafico("grafico-ano",
    anos.data.map((linha) => String(linha.ano)),
    anos.data.map((linha) => linha.filmes));

  desenharGrafico("grafico-genero",
    generos.data.map((linha) => linha.genero),
    generos.data.map((linha) => linha.filmes),
    { horizontal: true });
}

// Séries em andamento (com botão para concluir)
async function carregarSeriesEmAndamento() {
  const { data, error } = await banco
    .from("series")
    .select("id, titulo, temporada, inicio")
    .eq("status", "Em andamento")
    .not("titulo", "is", null)
    .order("inicio", { ascending: false });

  if (error) {
    explicarErro("Não consegui ler as séries em andamento", error);
    return;
  }

  const lista = elemento("series-andamento");
  lista.replaceChildren();

  if (data.length === 0) {
    lista.appendChild(criar("li", "vazio", "Nenhuma série em andamento."));
    return;
  }

  for (const serie of data) lista.appendChild(criarItemAndamento(serie));
}

function criarItemAndamento(serie) {
  const item = criar("li", "andamento");
  const titulo = nomeSerie(serie);

  const nome = criar("span", "nome", titulo);
  nome.appendChild(criar("small", "", serie.inicio ? `desde ${formatarData(serie.inicio)}` : "sem data de início"));

  const nota = criar("input");
  nota.type = "number";
  nota.min = "0";
  nota.max = "10";
  nota.step = "0.05";
  nota.placeholder = "Nota";
  nota.setAttribute("aria-label", `Nota de ${titulo}`);

  const fim = criar("input");
  fim.type = "date";
  fim.value = hoje();
  fim.setAttribute("aria-label", `Fim de ${titulo}`);

  const botao = criarBotao("Concluir", () => concluirSerie(serie, nota.value, fim.value), "");

  item.append(nome, nota, fim, botao);
  return item;
}

async function concluirSerie(serie, notaTexto, fim) {
  const nota = Number(notaTexto);

  if (notaTexto === "" || nota < 0 || nota > 10) {
    avisar("Informe uma nota de 0 a 10.");
    return;
  }
  if (!fim) {
    avisar("Informe a data de término.");
    return;
  }
  if (serie.inicio && fim < serie.inicio) {
    avisar("O fim precisa ser depois do início.");
    return;
  }

  const { error } = await banco
    .from("series")
    .update({ nota, fim, ano_referencia: Number(fim.slice(0, 4)) })
    .eq("id", serie.id);

  if (error) {
    explicarErro("Não foi possível concluir", error);
    return;
  }

  avisar(`${nomeSerie(serie)} foi concluída.`);
  marcarDesatualizado();
  await carregarSeriesEmAndamento();
}

// =====================================================================
// 6. Registrar: listas dos últimos registros
// =====================================================================
function criarLinhaRegistro(titulo, detalhe, nota, data = "") {
  const item = criar("li", "linha-registro");
  if (data !== null) item.appendChild(criar("span", "data", data));
  const nome = criar("span", "nome", titulo);
  if (detalhe) nome.appendChild(criar("small", "", detalhe));
  const selo = nota === null || nota === undefined
    ? criar("span", "nota pendente", "assistindo")
    : criar("span", "nota", formatarNumero(nota));
  item.append(nome, selo);
  return item;
}

function periodoSerie(serie, comAno = true) {
  if (serie.inicio && serie.fim) return `${formatarData(serie.inicio, comAno)} – ${formatarData(serie.fim, comAno)}`;
  if (serie.inicio) return `desde ${formatarData(serie.inicio, comAno)}`;
  if (serie.fim) return `até ${formatarData(serie.fim, comAno)}`;
  return "sem data";
}

async function carregarUltimos() {
  const { data, error } = await banco
    .from("filmes")
    .select("titulo, nota, data_assistido")
    .not("titulo", "is", null)
    .order("registrado_em", { ascending: false })
    .order("data_assistido", { ascending: false, nullsFirst: false })
    .limit(5);

  if (error) {
    explicarErro("Não consegui ler os filmes", error);
    return;
  }

  elemento("ultimos").replaceChildren(
    ...data.map((f) => criarLinhaRegistro(f.titulo, f.data_assistido ? formatarData(f.data_assistido) : "sem data", f.nota, null))
  );
}

async function carregarUltimasSeries() {
  const { data, error } = await banco
    .from("series")
    .select("titulo, temporada, nota, inicio, fim, status")
    .not("titulo", "is", null)
    .order("id", { ascending: false })
    .limit(5);

  if (error) {
    explicarErro("Não consegui ler as séries", error);
    return;
  }

  elemento("ultimas-series").replaceChildren(
    ...data.map((s) => criarLinhaRegistro(nomeSerie(s), periodoSerie(s), s.status === "Em andamento" ? null : s.nota, null))
  );
}

async function preencherSugestoes(coluna, idLista) {
  const { data, error } = await banco.from(coluna === "genero" ? "kpi_genero" : "kpi_plataforma").select(coluna);
  if (error) return [];

  const valores = data.map((linha) => linha[coluna]).filter(Boolean);
  elemento(idLista).replaceChildren(...valores.map((valor) => {
    const opcao = criar("option");
    opcao.value = valor;
    return opcao;
  }));
  return valores;
}

// Alternador Filme | Série
for (const botao of document.querySelectorAll("[data-registro]")) {
  botao.addEventListener("click", () => {
    const tipo = botao.dataset.registro;
    for (const outro of document.querySelectorAll("[data-registro]")) {
      outro.setAttribute("aria-pressed", String(outro === botao));
    }
    elemento("registro-filme").hidden = tipo !== "filme";
    elemento("registro-serie").hidden = tipo !== "serie";
  });
}

// =====================================================================
// 7. Registrar filme (com busca no TMDB)
// =====================================================================
let dadosTmdb = {};
let posterFilme = null;
let esperaFilme;
let ultimaBuscaFilme = 0;

function mostrarDica(idContainer, texto) {
  elemento(idContainer).replaceChildren(criar("p", "dica", texto));
}

function criarCandidato(candidato, aoClicar) {
  const botao = criarBotao("", aoClicar, "candidato");
  botao.append(
    criarPoster(candidato.poster, candidato.titulo, "w92"),
    criar("span", "", `${candidato.titulo} (${candidato.ano_lancamento ?? "sem ano"})`)
  );
  return botao;
}

function mostrarPrevia(id, poster, titulo, detalhe) {
  const previa = elemento(id);
  const texto = criar("div", "", titulo);
  if (detalhe) texto.appendChild(criar("small", "", detalhe));
  previa.replaceChildren(criarPoster(poster, titulo, "w92"), texto);
  previa.hidden = false;
}

function limparTmdb() {
  dadosTmdb = {};
  posterFilme = null;
  elemento("candidatos").replaceChildren();
  elemento("generos-tmdb").replaceChildren();
  elemento("previa-filme").hidden = true;
}

async function buscarNoTmdb() {
  const titulo = elemento("titulo").value.trim();
  const minhaBusca = ++ultimaBuscaFilme;

  if (titulo.length < 3) {
    limparTmdb();
    return;
  }

  mostrarDica("candidatos", "Buscando no TMDB…");
  const { data, error } = await banco.functions.invoke("tmdb", { body: { titulo } });

  if (minhaBusca !== ultimaBuscaFilme) return;

  if (error) {
    elemento("candidatos").replaceChildren();
    explicarErro("A busca no TMDB falhou. Preencha os campos manualmente", error, false);
    return;
  }

  if (data.candidatos.length === 0) {
    mostrarDica("candidatos", "Nenhum filme encontrado no TMDB. Preencha os campos manualmente.");
    return;
  }

  elemento("candidatos").replaceChildren(
    ...data.candidatos.map((c) => criarCandidato(c, () => escolherFilme(c.id)))
  );
}

async function escolherFilme(id) {
  clearTimeout(esperaFilme);
  ultimaBuscaFilme++;
  const { data, error } = await banco.functions.invoke("tmdb", { body: { id } });

  if (error) {
    explicarErro("Não consegui trazer os detalhes do filme", error, false);
    return;
  }

  limparTmdb();
  dadosTmdb = { tmdb_id: data.tmdb_id, tmdb_generos: data.generos, nota_tmdb: data.nota_tmdb };
  posterFilme = data.poster ?? null;

  elemento("titulo").value = data.titulo;
  elemento("minutos").value = data.minutos ?? "";
  elemento("lancamento").value = data.ano_lancamento ?? "";
  mostrarPrevia("previa-filme", posterFilme, data.titulo, data.ano_lancamento ? String(data.ano_lancamento) : "");

  elemento("generos-tmdb").replaceChildren(
    ...data.generos.map((genero) => criarBotao(genero, () => { elemento("genero").value = genero; }, ""))
  );

  avisar("Dados preenchidos. Confira antes de salvar.");
}

elemento("titulo").addEventListener("input", () => {
  if (dadosTmdb.tmdb_id) {
    elemento("genero").value = "";
    elemento("minutos").value = "";
    elemento("lancamento").value = "";
  }
  limparTmdb();
  clearTimeout(esperaFilme);
  esperaFilme = setTimeout(buscarNoTmdb, 500);
});

elemento("form-filme").addEventListener("reset", () => {
  limparTmdb();
  setTimeout(() => { elemento("data").value = hoje(); });
});

elemento("form-filme").addEventListener("submit", async (evento) => {
  evento.preventDefault();

  const data = elemento("data").value;
  const novoFilme = {
    ano_assistido: Number(data.slice(0, 4)),
    titulo: textoOuNulo(elemento("titulo").value),
    nota: Number(elemento("nota").value),
    data_assistido: data,
    genero: textoOuNulo(elemento("genero").value),
    minutos: numeroOuNulo(elemento("minutos").value),
    ano_lancamento: numeroOuNulo(elemento("lancamento").value),
    plataforma: textoOuNulo(elemento("plataforma").value),
    poster: urlPoster(posterFilme) ? posterFilme : null,
  };

  const { error } = await banco.from("filmes").insert({ ...novoFilme, ...dadosTmdb });

  if (error) {
    explicarErro("Não foi possível salvar", error);
    return;
  }

  avisar(`${novoFilme.titulo} foi salvo.`);
  evento.target.reset();
  marcarDesatualizado();
  await Promise.all([
    carregarUltimos(),
    preencherSugestoes("genero", "generos"),
    preencherSugestoes("plataforma", "plataformas"),
  ]);
});

// =====================================================================
// 8. Registrar série (com busca no TMDB e escolha da temporada)
// =====================================================================
let dadosTmdbSerie = {};
let posterSerie = null;
let temporadasTmdb = [];
let esperaSerie;
let ultimaBuscaSerie = 0;

// Aceita o formato antigo digitado à mão: "Invencível S2".
function separarTemporada(texto) {
  const partes = texto.match(/^(.*\S)\s+S(\d+)$/i);
  return partes ? { nome: partes[1], temporada: Number(partes[2]) } : { nome: texto, temporada: null };
}

function usarListaDeTemporadas(usar) {
  elemento("serie-temporada-lista").hidden = !usar;
  elemento("serie-temporada").hidden = usar;
  elemento("serie-temporada").disabled = usar;
}

function lerTemporada() {
  const campo = elemento("serie-temporada-lista").hidden ? elemento("serie-temporada") : elemento("serie-temporada-lista");
  const valor = Number(campo.value);
  return Number.isInteger(valor) && valor > 0 ? valor : null;
}

function posterDaTemporada() {
  const temporada = temporadasTmdb.find((t) => t.numero === lerTemporada());
  return temporada?.poster || posterSerie;
}

function atualizarPreviaSerie() {
  if (!dadosTmdbSerie.tmdb_id) return;
  const titulo = elemento("serie-titulo").value;
  const temporada = temporadasTmdb.find((t) => t.numero === lerTemporada());
  const detalhe = temporada
    ? [temporada.nome, temporada.ano, temporada.episodios ? `${temporada.episodios} episódios` : null].filter(Boolean).join(" · ")
    : "";
  mostrarPrevia("previa-serie", posterDaTemporada(), titulo, detalhe);
}

function limparTmdbSerie() {
  dadosTmdbSerie = {};
  posterSerie = null;
  temporadasTmdb = [];
  elemento("candidatos-serie").replaceChildren();
  elemento("generos-tmdb-serie").replaceChildren();
  elemento("previa-serie").hidden = true;
  elemento("serie-temporada-lista").replaceChildren();
  usarListaDeTemporadas(false);
}

async function buscarSerieNoTmdb() {
  const { nome, temporada } = separarTemporada(elemento("serie-titulo").value.trim());
  const minhaBusca = ++ultimaBuscaSerie;

  if (nome.length < 3) {
    limparTmdbSerie();
    return;
  }

  mostrarDica("candidatos-serie", "Buscando no TMDB…");
  const { data, error } = await banco.functions.invoke("tmdb", { body: { tipo: "serie", titulo: nome } });

  if (minhaBusca !== ultimaBuscaSerie) return;

  if (error) {
    elemento("candidatos-serie").replaceChildren();
    explicarErro("A busca no TMDB falhou. Preencha os campos manualmente", error, false);
    return;
  }

  if (data.candidatos.length === 0) {
    mostrarDica("candidatos-serie", "Nenhuma série encontrada no TMDB. Preencha os campos manualmente.");
    return;
  }

  elemento("candidatos-serie").replaceChildren(
    ...data.candidatos.map((c) => criarCandidato(c, () => escolherSerie(c.id, temporada)))
  );
}

async function escolherSerie(id, temporadaDigitada) {
  clearTimeout(esperaSerie);
  ultimaBuscaSerie++;
  const { data, error } = await banco.functions.invoke("tmdb", { body: { tipo: "serie", id } });

  if (error) {
    explicarErro("Não consegui trazer os detalhes da série", error, false);
    return;
  }

  limparTmdbSerie();
  dadosTmdbSerie = { tmdb_id: data.tmdb_id, tmdb_generos: data.generos, nota_tmdb: data.nota_tmdb };
  posterSerie = data.poster ?? null;
  temporadasTmdb = Array.isArray(data.lista_temporadas) ? data.lista_temporadas : [];
  elemento("serie-titulo").value = data.titulo;

  if (temporadasTmdb.length > 0) {
    const lista = elemento("serie-temporada-lista");
    lista.replaceChildren(...temporadasTmdb.map((t) => {
      const opcao = criar("option", "", `Temporada ${t.numero}${t.ano ? ` (${t.ano})` : ""}`);
      opcao.value = String(t.numero);
      return opcao;
    }));
    const preferida = temporadaDigitada ?? Number(elemento("serie-temporada").value);
    if (temporadasTmdb.some((t) => t.numero === preferida)) lista.value = String(preferida);
    usarListaDeTemporadas(true);
  } else if (temporadaDigitada) {
    elemento("serie-temporada").value = temporadaDigitada;
  }

  elemento("generos-tmdb-serie").replaceChildren(
    ...data.generos.map((genero) => criarBotao(genero, () => { elemento("serie-genero").value = genero; }, ""))
  );

  atualizarPreviaSerie();
  avisar("Dados preenchidos. Confira a temporada antes de salvar.");
}

elemento("serie-temporada-lista").addEventListener("change", atualizarPreviaSerie);

elemento("serie-titulo").addEventListener("input", () => {
  if (dadosTmdbSerie.tmdb_id) elemento("serie-genero").value = "";
  limparTmdbSerie();
  clearTimeout(esperaSerie);
  esperaSerie = setTimeout(buscarSerieNoTmdb, 500);
});

elemento("form-serie").addEventListener("reset", () => {
  limparTmdbSerie();
  setTimeout(() => { elemento("serie-inicio").value = hoje(); });
});

elemento("form-serie").addEventListener("submit", async (evento) => {
  evento.preventDefault();

  const inicio = elemento("serie-inicio").value;
  const fim = elemento("serie-fim").value;
  if (fim && fim < inicio) {
    avisar("O fim precisa ser depois do início.");
    return;
  }

  // Sem TMDB, ainda aceita "Nome S2" digitado à mão.
  let titulo = textoOuNulo(elemento("serie-titulo").value);
  let temporada = lerTemporada();
  if (titulo && !temporada) {
    const separado = separarTemporada(titulo);
    titulo = separado.nome;
    temporada = separado.temporada;
  }

  const poster = posterDaTemporada();
  const novaSerie = {
    ano_referencia: Number((fim || inicio).slice(0, 4)),
    titulo,
    temporada,
    nota: numeroOuNulo(elemento("serie-nota").value),
    inicio,
    fim: fim === "" ? null : fim,
    genero: textoOuNulo(elemento("serie-genero").value),
    plataforma: textoOuNulo(elemento("serie-plataforma").value),
    poster: urlPoster(poster) ? poster : null,
  };

  const { error } = await banco.from("series").insert({ ...novaSerie, ...dadosTmdbSerie });

  if (error) {
    explicarErro("Não foi possível salvar", error);
    return;
  }

  avisar(`${nomeSerie(novaSerie)} foi salva.`);
  evento.target.reset();
  marcarDesatualizado();
  await Promise.all([
    carregarUltimasSeries(),
    preencherSugestoes("genero", "generos"),
    preencherSugestoes("plataforma", "plataformas"),
  ]);
});

// =====================================================================
// 9. Por ano (lista com filtros)
// =====================================================================
const estadoAno = { tipo: "filme", ano: null, anos: { filme: [], serie: [] }, registros: [], consulta: 0 };

async function carregarAnos() {
  const [filmes, series] = await Promise.all([
    banco.from("kpi_ano").select("ano"),
    banco.from("series").select("ano_referencia").not("titulo", "is", null),
  ]);

  const erro = filmes.error || series.error;
  if (erro) {
    abasCarregadas.delete("ano");
    explicarErro("Não consegui carregar os anos", erro, false);
    return;
  }

  const decrescente = (lista) => [...new Set(lista.filter(Boolean).map(Number))].sort((a, b) => b - a);
  estadoAno.anos.filme = decrescente(filmes.data.map((l) => l.ano));
  estadoAno.anos.serie = decrescente(series.data.map((l) => l.ano_referencia));
  await trocarTipoAno(estadoAno.tipo);
}

async function trocarTipoAno(tipo) {
  estadoAno.tipo = tipo;
  for (const botao of document.querySelectorAll("[data-ano-tipo]")) {
    botao.setAttribute("aria-pressed", String(botao.dataset.anoTipo === tipo));
  }

  const anos = estadoAno.anos[tipo];
  const seletor = elemento("ano-escolhido");
  seletor.replaceChildren(...anos.map((ano) => {
    const opcao = criar("option", "", String(ano));
    opcao.value = String(ano);
    return opcao;
  }));

  if (!anos.includes(estadoAno.ano)) estadoAno.ano = anos[0] ?? null;
  await escolherAno(estadoAno.ano);
}

async function escolherAno(ano) {
  estadoAno.ano = ano;
  const anos = estadoAno.anos[estadoAno.tipo];
  const posicao = anos.indexOf(ano);
  elemento("ano-escolhido").value = ano === null ? "" : String(ano);
  // A lista está em ordem decrescente: "anterior" é o próximo item.
  elemento("ano-anterior").disabled = posicao === -1 || posicao >= anos.length - 1;
  elemento("ano-seguinte").disabled = posicao <= 0;

  if (ano === null) {
    estadoAno.registros = [];
    preencherFiltros();
    mostrarListaAno();
    return;
  }

  const consulta = estadoAno.tipo === "filme"
    ? banco.from("filmes")
      .select("titulo, nota, data_assistido, genero, minutos, plataforma")
      .eq("ano_assistido", ano)
    : banco.from("series")
      .select("titulo, temporada, nota, inicio, fim, status, genero, plataforma")
      .eq("ano_referencia", ano);

  const minhaConsulta = ++estadoAno.consulta;
  const { data, error } = await consulta.not("titulo", "is", null);

  // Evita mostrar uma resposta atrasada de outro ano ou tipo.
  if (minhaConsulta !== estadoAno.consulta) return;

  if (error) {
    explicarErro("Não consegui carregar a lista do ano", error, false);
    return;
  }

  estadoAno.registros = data;
  preencherFiltros();
  mostrarListaAno();
}

function preencherSelect(id, rotuloTodos, valores) {
  const seletor = elemento(id);
  const atual = seletor.value;
  const todos = criar("option", "", rotuloTodos);
  todos.value = "";
  seletor.replaceChildren(todos, ...valores.map((valor) => {
    const opcao = criar("option", "", valor);
    opcao.value = valor;
    return opcao;
  }));
  seletor.value = valores.includes(atual) ? atual : "";
}

function preencherFiltros() {
  const unicos = (coluna) => ordenarTexto([...new Set(estadoAno.registros.map((r) => r[coluna]).filter(Boolean))]);
  preencherSelect("filtro-genero", "Todos os gêneros", unicos("genero"));
  preencherSelect("filtro-plataforma", "Todas as plataformas", unicos("plataforma"));
}

function dataDoRegistro(registro) {
  return estadoAno.tipo === "filme" ? registro.data_assistido : (registro.fim || registro.inicio);
}

function mostrarListaAno() {
  const filme = estadoAno.tipo === "filme";
  const busca = elemento("filtro-busca").value.trim().toLocaleLowerCase("pt-BR");
  const genero = elemento("filtro-genero").value;
  const plataforma = elemento("filtro-plataforma").value;
  const notaMinima = elemento("filtro-nota").value;
  const ordem = elemento("filtro-ordem").value;

  const lista = estadoAno.registros.filter((r) =>
    (!busca || r.titulo.toLocaleLowerCase("pt-BR").includes(busca)) &&
    (!genero || r.genero === genero) &&
    (!plataforma || r.plataforma === plataforma) &&
    (!notaMinima || (r.nota !== null && Number(r.nota) >= Number(notaMinima)))
  );

  const comparar = {
    "data-desc": (a, b) => (dataDoRegistro(b) ?? "").localeCompare(dataDoRegistro(a) ?? ""),
    "data-asc": (a, b) => (dataDoRegistro(a) ?? "9999").localeCompare(dataDoRegistro(b) ?? "9999"),
    "nota-desc": (a, b) => (b.nota ?? -1) - (a.nota ?? -1),
    "nota-asc": (a, b) => (a.nota ?? 11) - (b.nota ?? 11),
    "titulo": (a, b) => a.titulo.localeCompare(b.titulo, "pt-BR"),
  };
  lista.sort(comparar[ordem]);

  // Resumo do que está na tela
  const resumo = elemento("resumo-ano");
  resumo.replaceChildren();
  if (estadoAno.ano !== null) {
    const quantidade = lista.length;
    const partes = [
      `${quantidade} ${filme ? (quantidade === 1 ? "filme" : "filmes") : (quantidade === 1 ? "série" : "séries")}`,
    ];
    const notaMedia = media(lista.map((r) => r.nota));
    if (notaMedia !== null) partes.push(`nota média ${formatarNumero(notaMedia)}`);
    if (filme) {
      const minutos = lista.reduce((total, r) => total + (Number(r.minutos) || 0), 0);
      if (minutos > 0) partes.push(`${formatarNumero(Math.round(minutos / 60))} h`);
    } else {
      const andamento = lista.filter((r) => r.status === "Em andamento").length;
      if (andamento > 0) partes.push(`${andamento} em andamento`);
    }
    resumo.appendChild(criar("strong", "", partes[0]));
    if (partes.length > 1) resumo.append(` · ${partes.slice(1).join(" · ")}`);
  }

  const ol = elemento("lista-ano");
  if (estadoAno.ano === null) {
    ol.replaceChildren(criar("li", "vazio", filme ? "Nenhum filme registrado ainda." : "Nenhuma série registrada ainda."));
    return;
  }
  if (lista.length === 0) {
    ol.replaceChildren(criar("li", "vazio", "Nenhum registro com esses filtros."));
    return;
  }

  ol.replaceChildren(...lista.map((r) => {
    const detalhe = [r.genero, r.plataforma].filter(Boolean).join(" · ");
    if (filme) {
      return criarLinhaRegistro(r.titulo, detalhe, r.nota, r.data_assistido ? formatarData(r.data_assistido, false) : "–");
    }
    const periodo = periodoSerie(r, false);
    const andamento = r.status === "Em andamento";
    return criarLinhaRegistro(nomeSerie(r), [periodo, detalhe].filter(Boolean).join(" · "), andamento ? null : r.nota, null);
  }));
}

for (const botao of document.querySelectorAll("[data-ano-tipo]")) {
  botao.addEventListener("click", () => trocarTipoAno(botao.dataset.anoTipo));
}

elemento("ano-escolhido").addEventListener("change", (evento) => escolherAno(Number(evento.target.value)));

elemento("ano-anterior").addEventListener("click", () => {
  const anos = estadoAno.anos[estadoAno.tipo];
  const posicao = anos.indexOf(estadoAno.ano);
  if (posicao < anos.length - 1) escolherAno(anos[posicao + 1]);
});

elemento("ano-seguinte").addEventListener("click", () => {
  const anos = estadoAno.anos[estadoAno.tipo];
  const posicao = anos.indexOf(estadoAno.ano);
  if (posicao > 0) escolherAno(anos[posicao - 1]);
});

for (const id of ["filtro-genero", "filtro-plataforma", "filtro-nota", "filtro-ordem"]) {
  elemento(id).addEventListener("change", mostrarListaAno);
}
elemento("filtro-busca").addEventListener("input", mostrarListaAno);

// =====================================================================
// 10. Perfil
// =====================================================================
const estadoPerfil = { nome: "", descricao: "", generos: [], todosGeneros: [], favoritos: [] };

async function carregarPerfil() {
  const [perfil, geral, generos, series, favoritos] = await Promise.all([
    banco.from("perfil").select("nome, descricao, generos_favoritos").maybeSingle(),
    banco.from("kpi_geral").select("*").single(),
    banco.from("kpi_genero").select("*").order("filmes", { ascending: false }),
    banco.from("series").select("id", { count: "exact", head: true }).not("titulo", "is", null),
    banco.from("favoritos").select("id, tipo, tmdb_id, titulo, ano, poster").order("criado_em"),
  ]);

  const erro = perfil.error || geral.error || generos.error || series.error || favoritos.error;
  if (erro) {
    abasCarregadas.delete("perfil");
    explicarErro("Não consegui carregar o perfil", erro, false);
    return;
  }

  estadoPerfil.nome = perfil.data?.nome ?? "";
  estadoPerfil.descricao = perfil.data?.descricao ?? "";
  estadoPerfil.generos = perfil.data?.generos_favoritos ?? [];
  estadoPerfil.todosGeneros = generos.data.map((g) => g.genero).filter(Boolean);
  estadoPerfil.favoritos = favoritos.data;

  mostrarCabecaPerfil();

  const k = geral.data;
  elemento("perfil-numeros").replaceChildren(
    criarCartao("Filmes", k.filmes),
    criarCartao("Séries", series.count),
    criarCartao("Horas de filme", k.horas),
    criarCartao("Nota média", k.nota_media)
  );

  mostrarChips("perfil-generos-escolhidos", estadoPerfil.generos, "Nenhum escolhido. Use “Editar perfil”.");
  mostrarChips("perfil-generos-automaticos", estadoPerfil.todosGeneros.slice(0, 3), "Ainda sem dados.");

  mostrarVitrine("filme");
  mostrarVitrine("serie");
}

function mostrarCabecaPerfil() {
  const nome = estadoPerfil.nome || "Meu perfil";
  elemento("perfil-nome").textContent = nome;
  elemento("perfil-avatar").textContent = (estadoPerfil.nome.trim()[0] ?? "?").toLocaleUpperCase("pt-BR");
  const descricao = elemento("perfil-descricao");
  descricao.textContent = estadoPerfil.descricao || "Sem descrição. Use “Editar perfil” para escrever uma.";
}

function mostrarChips(id, valores, textoVazio) {
  const caixa = elemento(id);
  if (valores.length === 0) {
    caixa.replaceChildren(criar("p", "dica", textoVazio));
    return;
  }
  caixa.replaceChildren(...valores.map((valor) => criar("span", "chip", valor)));
}

// Edição do perfil
function atualizarContador() {
  const tamanho = elemento("perfil-campo-descricao").value.length;
  elemento("perfil-contador").textContent = `${tamanho} de 400 caracteres`;
}

function abrirEdicaoPerfil(abrir) {
  elemento("form-perfil").hidden = !abrir;
  elemento("editar-perfil").hidden = abrir;
  if (!abrir) return;

  elemento("perfil-campo-nome").value = estadoPerfil.nome;
  elemento("perfil-campo-descricao").value = estadoPerfil.descricao;
  atualizarContador();

  // Gêneros já usados nos registros + os escolhidos antes (caso não apareçam mais nos registros)
  const opcoes = ordenarTexto([...new Set([...estadoPerfil.todosGeneros, ...estadoPerfil.generos])]);
  elemento("perfil-campo-generos").replaceChildren(...opcoes.map((genero) => {
    const botao = criarBotao(genero, () => {
      const marcado = botao.getAttribute("aria-pressed") === "true";
      const total = document.querySelectorAll("#perfil-campo-generos [aria-pressed='true']").length;
      if (!marcado && total >= LIMITE_GENEROS) {
        avisar(`Escolha até ${LIMITE_GENEROS} gêneros.`);
        return;
      }
      botao.setAttribute("aria-pressed", String(!marcado));
    }, "");
    botao.setAttribute("aria-pressed", String(estadoPerfil.generos.includes(genero)));
    return botao;
  }));
  elemento("perfil-campo-nome").focus();
}

elemento("editar-perfil").addEventListener("click", () => abrirEdicaoPerfil(true));
elemento("cancelar-perfil").addEventListener("click", () => abrirEdicaoPerfil(false));
elemento("perfil-campo-descricao").addEventListener("input", atualizarContador);

elemento("form-perfil").addEventListener("submit", async (evento) => {
  evento.preventDefault();

  const generos = [...document.querySelectorAll("#perfil-campo-generos [aria-pressed='true']")]
    .map((botao) => botao.textContent)
    .slice(0, LIMITE_GENEROS);

  const dados = {
    user_id: usuarioId,
    nome: textoOuNulo(elemento("perfil-campo-nome").value),
    descricao: textoOuNulo(elemento("perfil-campo-descricao").value),
    generos_favoritos: generos,
    atualizado_em: new Date().toISOString(),
  };

  const { error } = await banco.from("perfil").upsert(dados, { onConflict: "user_id" });

  if (error) {
    explicarErro("Não foi possível salvar o perfil", error);
    return;
  }

  estadoPerfil.nome = dados.nome ?? "";
  estadoPerfil.descricao = dados.descricao ?? "";
  estadoPerfil.generos = generos;
  mostrarCabecaPerfil();
  mostrarChips("perfil-generos-escolhidos", generos, "Nenhum escolhido. Use “Editar perfil”.");
  abrirEdicaoPerfil(false);
  avisar("Perfil salvo.");
});

// Vitrine de favoritos
const edicaoVitrine = { filme: false, serie: false };
const esperaFavorito = {};
const ultimaBuscaFavorito = { filme: 0, serie: 0 };

function cartaoVitrine(tipo) {
  return document.querySelector(`[data-vitrine="${tipo}"]`);
}

function mostrarVitrine(tipo) {
  const cartao = cartaoVitrine(tipo);
  const lista = cartao.querySelector(".vitrine");
  const itens = estadoPerfil.favoritos.filter((f) => f.tipo === tipo);
  const editando = edicaoVitrine[tipo];

  if (itens.length === 0) {
    const texto = tipo === "filme" ? "Nenhum filme favorito ainda." : "Nenhuma série favorita ainda.";
    lista.replaceChildren(criar("li", "vazio", editando ? `${texto} Busque acima para adicionar.` : `${texto} Clique em “Editar” para adicionar.`));
  } else {
    lista.replaceChildren(...itens.map((favorito) => {
      const item = criar("li");
      item.append(criarPoster(favorito.poster, favorito.titulo), criar("p", "", favorito.titulo));
      item.title = favorito.ano ? `${favorito.titulo} (${favorito.ano})` : favorito.titulo;
      if (editando) {
        const remover = criarBotao("Remover", () => removerFavorito(favorito), "remover");
        remover.setAttribute("aria-label", `Remover ${favorito.titulo} dos favoritos`);
        item.appendChild(remover);
      }
      return item;
    }));
  }

  const busca = cartao.querySelector(".busca-favorito input");
  const cheio = itens.length >= LIMITE_FAVORITOS;
  busca.disabled = cheio;
  busca.placeholder = cheio
    ? `Limite de ${LIMITE_FAVORITOS}. Remova um para adicionar outro.`
    : (tipo === "filme" ? "Buscar filme no TMDB" : "Buscar série no TMDB");
}

function alternarEdicaoVitrine(tipo) {
  edicaoVitrine[tipo] = !edicaoVitrine[tipo];
  const cartao = cartaoVitrine(tipo);
  const botao = cartao.querySelector("[data-gerenciar]");
  botao.textContent = edicaoVitrine[tipo] ? "Concluir" : "Editar";
  botao.setAttribute("aria-expanded", String(edicaoVitrine[tipo]));
  cartao.querySelector(".busca-favorito").hidden = !edicaoVitrine[tipo];
  if (!edicaoVitrine[tipo]) {
    cartao.querySelector(".busca-favorito input").value = "";
    cartao.querySelector(".candidatos-favorito").replaceChildren();
  }
  mostrarVitrine(tipo);
  if (edicaoVitrine[tipo]) cartao.querySelector(".busca-favorito input").focus();
}

async function buscarFavorito(tipo) {
  const cartao = cartaoVitrine(tipo);
  const caixa = cartao.querySelector(".candidatos-favorito");
  const titulo = cartao.querySelector(".busca-favorito input").value.trim();
  const minhaBusca = ++ultimaBuscaFavorito[tipo];

  if (titulo.length < 3) {
    caixa.replaceChildren();
    return;
  }

  caixa.replaceChildren(criar("p", "dica", "Buscando no TMDB…"));
  const corpo = tipo === "serie" ? { tipo: "serie", titulo } : { titulo };
  const { data, error } = await banco.functions.invoke("tmdb", { body: corpo });

  if (minhaBusca !== ultimaBuscaFavorito[tipo]) return;

  if (error) {
    caixa.replaceChildren();
    explicarErro("A busca no TMDB falhou", error, false);
    return;
  }

  if (data.candidatos.length === 0) {
    caixa.replaceChildren(criar("p", "dica", "Nada encontrado no TMDB."));
    return;
  }

  caixa.replaceChildren(...data.candidatos.map((c) => criarCandidato(c, () => adicionarFavorito(tipo, c))));
}

async function adicionarFavorito(tipo, candidato) {
  const atuais = estadoPerfil.favoritos.filter((f) => f.tipo === tipo).length;
  if (atuais >= LIMITE_FAVORITOS) {
    avisar(`Limite de ${LIMITE_FAVORITOS} favoritos. Remova um para adicionar outro.`);
    return;
  }

  const novo = {
    tipo,
    tmdb_id: candidato.id,
    titulo: String(candidato.titulo).slice(0, 200),
    ano: candidato.ano_lancamento ?? null,
    poster: urlPoster(candidato.poster) ? candidato.poster : null,
  };

  const { data, error } = await banco.from("favoritos").insert(novo).select("id, tipo, tmdb_id, titulo, ano, poster").single();

  if (error) {
    if (error.code === "23505") avisar("Esse título já está nos favoritos.");
    else explicarErro("Não foi possível adicionar", error);
    return;
  }

  estadoPerfil.favoritos.push(data);
  const cartao = cartaoVitrine(tipo);
  cartao.querySelector(".busca-favorito input").value = "";
  cartao.querySelector(".candidatos-favorito").replaceChildren();
  mostrarVitrine(tipo);
  avisar(`${data.titulo} entrou nos favoritos.`);
}

async function removerFavorito(favorito) {
  const { error } = await banco.from("favoritos").delete().eq("id", favorito.id);

  if (error) {
    explicarErro("Não foi possível remover", error);
    return;
  }

  estadoPerfil.favoritos = estadoPerfil.favoritos.filter((f) => f.id !== favorito.id);
  mostrarVitrine(favorito.tipo);
  avisar(`${favorito.titulo} saiu dos favoritos.`);
}

for (const tipo of ["filme", "serie"]) {
  const cartao = cartaoVitrine(tipo);
  cartao.querySelector("[data-gerenciar]").addEventListener("click", () => alternarEdicaoVitrine(tipo));
  cartao.querySelector(".busca-favorito input").addEventListener("input", () => {
    clearTimeout(esperaFavorito[tipo]);
    esperaFavorito[tipo] = setTimeout(() => buscarFavorito(tipo), 500);
  });
}

// =====================================================================
// 11. Login e saída
// =====================================================================
function definirSenhaVisivel(visivel) {
  elemento("senha").type = visivel ? "text" : "password";
  elemento("ver-senha").textContent = visivel ? "Ocultar" : "Mostrar";
  elemento("ver-senha").setAttribute("aria-pressed", String(visivel));
}

elemento("ver-senha").addEventListener("click", () => {
  definirSenhaVisivel(elemento("senha").type === "password");
});

function entrarNoApp(usuario) {
  usuarioId = usuario.id;
  mostrarTelas(true);
  preencherSugestoes("genero", "generos");
  preencherSugestoes("plataforma", "plataformas");
  abrirAba(abaDoEndereco());
}

elemento("form-login").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  definirSenhaVisivel(false);
  avisar("Entrando…", 0);

  const { data, error } = await banco.auth.signInWithPassword({
    email: elemento("email").value,
    password: elemento("senha").value,
  });

  if (error) {
    if (ehFalhaDeConexao(error)) mostrarPausado();
    else avisar("Não foi possível entrar. Confira e-mail e senha.", 6000);
    return;
  }

  avisar("");
  elemento("senha").value = "";
  entrarNoApp(data.user);
});

// Ao sair, recarrega a página para não deixar nenhum dado pessoal na tela ou na memória.
async function sair() {
  await banco.auth.signOut();
  location.replace(location.pathname);
}

elemento("sair").addEventListener("click", sair);

// Se a sessão expirar ou for encerrada em outra aba, volta para o login.
banco.auth.onAuthStateChange((evento) => {
  if (evento === "SIGNED_OUT" && usuarioId) location.replace(location.pathname);
});

// =====================================================================
// 12. Tema claro e escuro
// =====================================================================
function aplicarTema(tema) {
  document.documentElement.dataset.tema = tema;
  elemento("trocar-tema").textContent = tema === "escuro" ? "Modo claro" : "Modo escuro";
  redesenharGraficos();
}

elemento("trocar-tema").addEventListener("click", () => {
  const novoTema = document.documentElement.dataset.tema === "escuro" ? "claro" : "escuro";
  localStorage.setItem("tema", novoTema);
  aplicarTema(novoTema);
});

// =====================================================================
// 13. Início: verifica se já existe uma sessão aberta
// =====================================================================
async function iniciar() {
  aplicarTema(document.documentElement.dataset.tema);
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  elemento("data").value = hoje();
  elemento("serie-inicio").value = hoje();
  verificarServidor();

  const { data } = await banco.auth.getSession();
  if (data.session) entrarNoApp(data.session.user);
  else mostrarTelas(false);
}

iniciar();
