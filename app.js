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
// A primeira aba é a página inicial. O Perfil não fica na barra de abas: abre pelo menu de configurações.
const ABAS = ["feed", "painel", "registrar", "ano", "livros", "perfil"];

let usuarioId = null;
let emailUsuario = "";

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
  if (faltaColunaNova(error)) {
    avisar("Esta função ainda não foi ativada no banco. Rode o arquivo supabase/alteracoes-resenhas-livros.sql " +
      "no SQL Editor do Supabase (passo a passo no README).", 12000);
    return;
  }
  avisar(mostrarDetalhe && error?.message ? `${texto}: ${error.message}` : `${texto}.`, 8000);
}

// Colunas e tabelas criadas pelo SQL das resenhas e dos livros. Se o SQL ainda não
// foi rodado, o Supabase responde que a coluna (ou a tabela) não existe.
function faltaColunaNova(error) {
  const mensagem = String(error?.message ?? "");
  return /resenha|livros/.test(mensagem) && /schema cache|does not exist|não existe/i.test(mensagem);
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
  // Sem login, o menu de configurações mostra só o tema.
  elemento("config-perfil").hidden = !logado;
  elemento("sair").hidden = !logado;
}

function abaDoEndereco() {
  const nome = location.hash.slice(1);
  return ABAS.includes(nome) ? nome : ABAS[0];
}

function abrirAba(nome) {
  for (const aba of ABAS) elemento(`aba-${aba}`).hidden = aba !== nome;
  for (const link of document.querySelectorAll("#abas a")) {
    if (link.dataset.aba === nome) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (nome === "perfil") elemento("config-perfil").setAttribute("aria-current", "page");
  else elemento("config-perfil").removeAttribute("aria-current");
  // Com a aba escondida as fileiras não têm largura: as setas (e o texto de notícia aberto)
  // são recalculados ao voltar.
  if (nome === "feed") {
    FILEIRAS.forEach(atualizarSetas);
    reposicionarLeitor();
  }
  // O Painel já carregado só repete a entrada dos cartões e dos gráficos.
  if (nome === "painel" && abasCarregadas.has("painel")) animarPainel();
  carregarAba(nome);
}

async function carregarAba(nome) {
  if (abasCarregadas.has(nome)) return;
  abasCarregadas.add(nome);
  if (nome === "feed") await carregarFeed();
  if (nome === "painel") await carregarPainel();
  if (nome === "registrar") await Promise.all([carregarUltimos(), carregarUltimasSeries(), carregarSeriesEmAndamento()]);
  if (nome === "ano") await carregarAnos();
  if (nome === "livros") await carregarLivros();
  if (nome === "perfil") await carregarPerfil();
}

// Depois de salvar algo, as outras abas recarregam na próxima vez que forem abertas.
// abaAtual = a aba que já foi atualizada à mão (por padrão, a que está aberta).
function marcarDesatualizado(abaAtual = abaDoEndereco()) {
  abasCarregadas.clear();
  abasCarregadas.add(abaAtual);
}

window.addEventListener("hashchange", () => {
  if (elemento("tela-app").hidden) return;
  abrirMenuConfig(false);
  if (elemento("detalhe-filme").open) elemento("detalhe-filme").close();
  if (elemento("dialogo-resenha").open) fecharResenha(true);
  abrirAba(abaDoEndereco());
  // Cada aba começa do topo, e não na altura em que a anterior estava.
  window.scrollTo(0, 0);
});

// =====================================================================
// 5. Feed: notícias e filmes do momento (Edge Function "feed")
// =====================================================================
// Começa com 5 notícias (1 em destaque + 4 ao lado); cada "Mostrar mais" acrescenta 6.
const NOTICIAS_INICIAIS = 5;
const NOTICIAS_POR_CLIQUE = 6;
const FILEIRAS = ["em_cartaz", "recentes", "em_breve"];
// Mesmos domínios do img-src da Content Security Policy (index.html) e da Edge Function.
const HOSTS_IMAGEM_NOTICIA = new Set(["s2-g1.glbimg.com", "cinemacomrapadura.com.br", "variety.com", "deadline.com"]);

const estadoFeed = {
  filmes: null,
  noticias: null,
  idioma: "todas",
  ordem: "relevancia",
  mostrando: NOTICIAS_INICIAIS,
  // link da notícia aberta para leitura (só uma por vez)
  aberta: null,
  // tmdb_id → registro mais recente do filme na minha lista
  registrados: new Map(),
};

// link → pedido do texto da notícia. Abrir de novo a mesma notícia não repete a busca.
const textosDasNoticias = new Map();

const formatoDataCurta = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", timeZone: "UTC" });
const formatoNotaTmdb = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const formatoRelativo = new Intl.RelativeTimeFormat("pt-BR", { numeric: "auto" });

// "2026-12-18" → "18 de dez."
function formatarDataCurta(iso) {
  return iso ? formatoDataCurta.format(new Date(`${iso}T00:00:00Z`)) : "";
}

// Data de uma notícia → "há 3 horas", "ontem", "há 4 dias"
function tempoRelativo(iso) {
  // Nunca no futuro (o relógio do aparelho pode estar adiantado ou atrasado).
  const minutos = Math.min(0, Math.round((Date.parse(iso) - Date.now()) / 60000));
  if (Math.abs(minutos) < 1) return "agora";
  if (Math.abs(minutos) < 60) return formatoRelativo.format(minutos, "minute");
  const horas = Math.round(minutos / 60);
  if (Math.abs(horas) < 24) return formatoRelativo.format(horas, "hour");
  return formatoRelativo.format(Math.round(horas / 24), "day");
}

function formatarDuracao(minutos) {
  if (!minutos) return null;
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  if (horas === 0) return `${resto} min`;
  return resto ? `${horas} h ${resto} min` : `${horas} h`;
}

function formatarClassificacao(valor) {
  if (!valor) return null;
  return valor === "L" ? "Livre" : `${valor} anos`;
}

// Links externos: só https, sempre em nova aba e sem repassar de onde veio o clique.
function criarLinkExterno(texto, url, classe = "") {
  const link = criar("a", classe, texto);
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function urlHttps(valor, hosts) {
  try {
    const url = new URL(valor);
    if (url.protocol !== "https:") return null;
    if (hosts && !hosts.has(url.hostname)) return null;
    return url.href;
  } catch {
    return null;
  }
}

async function chamarFeed(secao, extras = {}) {
  const { data, error } = await banco.functions.invoke("feed", { body: { secao, ...extras } });
  if (error) throw error;
  return data;
}

// Explica a falha dentro da própria seção, com um botão para tentar de novo.
function mostrarFalhaFeed(lista, error, tentarDeNovo) {
  if (ehFalhaDeConexao(error)) mostrarPausado();
  const naoPublicada = error?.context?.status === 404;
  const item = criar("li", "falha-feed");
  item.append(
    criar("p", "", naoPublicada
      ? "A função “feed” ainda não foi publicada no Supabase. Veja o passo a passo no README."
      : "Não consegui carregar esta parte agora."),
    criarBotao("Tentar de novo", tentarDeNovo)
  );
  lista.replaceChildren(item);
  lista.removeAttribute("aria-busy");
}

async function carregarFeed() {
  await Promise.all([
    estadoFeed.noticias ? mostrarNoticias() : carregarNoticias(),
    estadoFeed.filmes ? atualizarRegistrados().then(mostrarFileiras) : carregarFilmesDoFeed(),
  ]);
}

// ---------- Notícias ----------
async function carregarNoticias() {
  const lista = elemento("lista-noticias");
  lista.setAttribute("aria-busy", "true");
  // Esqueleto no mesmo formato da lista: o destaque com foto e quatro notícias ao lado.
  lista.replaceChildren(...Array.from({ length: NOTICIAS_INICIAIS }, (_, i) => {
    const item = criar("li", i === 0 ? "noticia destaque esqueleto" : "noticia esqueleto");
    if (i === 0) item.append(criar("span", "noticia-imagem"));
    item.append(criar("span", "linha curta"), criar("span", "linha"), criar("span", "linha media"));
    return item;
  }));
  estadoFeed.aberta = null;
  elemento("mais-noticias").hidden = true;
  elemento("fontes-noticias").textContent = "";

  try {
    estadoFeed.noticias = await chamarFeed("noticias");
  } catch (error) {
    mostrarFalhaFeed(lista, error, carregarNoticias);
    return;
  }
  lista.removeAttribute("aria-busy");
  mostrarNoticias();
}

function noticiasFiltradas() {
  const { idioma, ordem } = estadoFeed;
  const lista = estadoFeed.noticias.noticias.filter((n) => idioma === "todas" || n.idioma === idioma);
  return ordem === "data"
    ? lista.sort((a, b) => b.data.localeCompare(a.data))
    : lista.sort((a, b) => b.relevancia - a.relevancia);
}

function criarFotoNoticia(noticia) {
  const imagem = urlHttps(noticia.imagem ?? "", HOSTS_IMAGEM_NOTICIA);
  if (!imagem) return null;
  const foto = criar("img", "noticia-imagem");
  foto.src = imagem;
  foto.alt = "";
  foto.decoding = "async";
  foto.referrerPolicy = "no-referrer";
  // Se a imagem não carregar, a notícia fica só com o texto.
  foto.addEventListener("error", () => foto.remove());
  return foto;
}

function criarMetaNoticia(noticia, tag = "span") {
  const meta = criar(tag, "noticia-meta");
  meta.append(criar("strong", "", noticia.fonte));
  const quando = criar("time", "", tempoRelativo(noticia.data));
  quando.dateTime = noticia.data;
  quando.title = new Date(noticia.data).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  meta.append(" · ", quando);
  if (noticia.idioma === "en") {
    const idioma = criar("span", "selo-idioma", "EN");
    idioma.title = "Notícia em inglês";
    meta.append(idioma);
  }
  return meta;
}

// Cada notícia é um botão que abre o texto ali mesmo, no Feed. O link para o site
// original fica dentro do texto aberto. A primeira notícia aparece em destaque.
function criarNoticia(noticia, posicao) {
  const link = urlHttps(noticia.link);
  if (!link) return null;
  const destaque = posicao === 0;
  const item = criar("li", destaque ? "noticia destaque" : "noticia");
  item.dataset.link = link;

  const botao = criarBotao("", () => alternarLeitura(item, noticia), "noticia-abrir");
  botao.setAttribute("aria-expanded", "false");
  const idTitulo = `noticia-${posicao}-titulo`;
  const idMeta = `noticia-${posicao}-meta`;
  botao.setAttribute("aria-labelledby", idTitulo);
  botao.setAttribute("aria-describedby", idMeta);

  const texto = criar("span", "noticia-texto");
  const meta = criarMetaNoticia(noticia);
  meta.id = idMeta;
  const titulo = criar("span", "noticia-titulo", noticia.titulo);
  titulo.id = idTitulo;
  texto.append(meta, titulo);
  if (noticia.resumo) texto.append(criar("span", "noticia-resumo", noticia.resumo));
  if (noticia.sobre?.length) {
    const sobre = criar("span", "noticia-sobre");
    sobre.append(...noticia.sobre.map((nome) => criar("span", "chip", nome)));
    texto.append(sobre);
  }
  texto.append(criar("span", "noticia-acao", "Ler aqui"));

  const foto = criarFotoNoticia(noticia);
  // Só o destaque carrega a foto de imediato; as outras esperam aparecer na tela.
  if (foto && !destaque) foto.loading = "lazy";
  botao.append(...(foto ? (destaque ? [foto, texto] : [texto, foto]) : [texto]));
  item.append(botao);
  return item;
}

function mostrarNoticias() {
  if (!estadoFeed.noticias) return;
  const lista = elemento("lista-noticias");
  const noticias = noticiasFiltradas();
  const visiveis = noticias.slice(0, estadoFeed.mostrando).map(criarNoticia).filter(Boolean);

  lista.replaceChildren(...(visiveis.length
    ? visiveis
    : [criar("li", "vazio", "Nenhuma notícia nos últimos dias.")]));

  // A notícia que estava aberta continua aberta (por exemplo, depois de "Mostrar mais").
  const aberta = visiveis.find((item) => item.dataset.link === estadoFeed.aberta);
  if (aberta) abrirLeitura(aberta, noticias.find((n) => urlHttps(n.link) === estadoFeed.aberta), { rolar: false });
  else estadoFeed.aberta = null;

  const restantes = noticias.length - estadoFeed.mostrando;
  const mais = elemento("mais-noticias");
  mais.hidden = restantes <= 0;
  mais.textContent = `Mostrar mais notícias (${restantes})`;

  const falharam = estadoFeed.noticias.fontes.filter((f) => !f.ok).map((f) => f.nome);
  elemento("fontes-noticias").textContent = falharam.length
    ? `Não consegui ler agora: ${falharam.join(", ")}.`
    : "";
}

// ---------- Ler a notícia dentro do Feed ----------
// O texto aparece num bloco da largura do cartão, logo abaixo da linha da notícia.
// No computador, o destaque e as quatro notícias ao lado formam um grupo: o texto
// abre abaixo do grupo todo, para não desmontar a grade. No celular, logo abaixo da notícia.
function ultimoDaLinha(item) {
  const itens = [...item.parentElement.querySelectorAll(":scope > .noticia")];
  const caixas = itens.map((outro) => outro.getBoundingClientRect());
  let { top: topo, bottom: base } = caixas[itens.indexOf(item)];
  let ultimo = itens.indexOf(item);
  let cresceu = true;
  while (cresceu) {
    cresceu = false;
    caixas.forEach(({ top: outroTopo, bottom: outraBase }, indice) => {
      // Notícias que só se encostam (uma embaixo da outra) não estão na mesma linha.
      if (outroTopo >= base - 1 || outraBase <= topo + 1) return;
      if (outroTopo < topo) { topo = outroTopo; cresceu = true; }
      if (outraBase > base) { base = outraBase; cresceu = true; }
      ultimo = Math.max(ultimo, indice);
    });
  }
  return itens[ultimo];
}

function alturaDoTopo() {
  return document.querySelector(".topo").offsetHeight + 12;
}

function rolarAte(alvo) {
  const destino = alvo.getBoundingClientRect().top + window.scrollY - alturaDoTopo();
  window.scrollTo({ top: Math.max(0, destino), behavior: reduzirMovimento.matches ? "auto" : "smooth" });
}

function fecharLeitura(devolverFoco = false) {
  const leitor = elemento("leitor-noticia");
  const item = document.querySelector("#lista-noticias > .noticia.aberta");
  leitor?.remove();
  estadoFeed.aberta = null;
  if (!item) return;
  item.classList.remove("aberta");
  item.querySelector(".noticia-acao").textContent = "Ler aqui";
  const botao = item.querySelector(".noticia-abrir");
  botao.setAttribute("aria-expanded", "false");
  botao.removeAttribute("aria-controls");
  if (devolverFoco) {
    botao.focus({ preventScroll: true });
    const caixa = item.getBoundingClientRect();
    if (caixa.top < alturaDoTopo() || caixa.bottom > window.innerHeight) rolarAte(item);
  }
}

function alternarLeitura(item, noticia) {
  if (estadoFeed.aberta === item.dataset.link) fecharLeitura(true);
  else abrirLeitura(item, noticia, { rolar: true });
}

// rolar: leva a notícia para o topo da tela. focar: põe o foco do teclado no texto aberto.
function abrirLeitura(item, noticia, { rolar, focar = rolar }) {
  fecharLeitura();
  const link = item.dataset.link;
  estadoFeed.aberta = link;
  item.classList.add("aberta");
  item.querySelector(".noticia-acao").textContent = "Recolher";
  const botao = item.querySelector(".noticia-abrir");
  botao.setAttribute("aria-expanded", "true");
  botao.setAttribute("aria-controls", "leitor-noticia");

  const leitor = criar("li", "leitor");
  leitor.id = "leitor-noticia";
  leitor.tabIndex = -1;
  leitor.setAttribute("role", "region");
  leitor.setAttribute("aria-label", `Texto da notícia: ${noticia.titulo}`);

  const cabeca = criar("div", "leitor-cabeca");
  const titulos = criar("div", "leitor-titulos");
  titulos.append(criarMetaNoticia(noticia, "p"), criar("h3", "", noticia.titulo));
  const fechar = criarBotao("✕", () => fecharLeitura(true), "botao-icone");
  fechar.setAttribute("aria-label", "Recolher a notícia");
  cabeca.append(titulos, fechar);

  const corpo = criar("div", "leitor-corpo");
  const foto = criarFotoNoticia(noticia);
  if (foto) corpo.append(foto);
  const texto = criar("div", "leitor-texto");
  texto.setAttribute("aria-busy", "true");
  texto.append(...Array.from({ length: 5 }, (_, i) => criar("span", i === 4 ? "linha media" : "linha")));
  texto.classList.add("esqueleto");
  corpo.append(texto);

  const rodape = criar("div", "leitor-rodape");
  rodape.append(
    criarLinkExterno(`Ler no site ${noticia.fonte} ↗`, link, "botao-link"),
    criarBotao("Recolher", () => fecharLeitura(true))
  );

  leitor.append(cabeca, corpo, rodape);
  // Esc dentro do texto recolhe a notícia e devolve o foco para ela.
  leitor.addEventListener("keydown", (evento) => {
    if (evento.key === "Escape") fecharLeitura(true);
  });
  ultimoDaLinha(item).after(leitor);

  if (rolar) {
    // Se o texto abriu logo abaixo da notícia, a notícia fica no topo da tela; se abriu
    // abaixo do grupo, o próprio texto fica no topo.
    rolarAte(leitor.previousElementSibling === item ? item : leitor);
  }
  if (focar) leitor.focus({ preventScroll: true });
  preencherLeitura(leitor, texto, noticia, link);
}

async function preencherLeitura(leitor, texto, noticia, link) {
  let pedido = textosDasNoticias.get(link);
  if (!pedido) {
    pedido = chamarFeed("artigo", { link });
    textosDasNoticias.set(link, pedido);
    // Falhou: a próxima tentativa busca de novo.
    pedido.catch(() => textosDasNoticias.delete(link));
  }

  let artigo = null;
  let falha = null;
  try {
    artigo = await pedido;
  } catch (error) {
    falha = error;
  }
  // Enquanto o texto chegava, a notícia pode ter sido fechada ou trocada.
  if (!leitor.isConnected || estadoFeed.aberta !== link) return;

  texto.classList.remove("esqueleto");
  texto.removeAttribute("aria-busy");
  const blocos = Array.isArray(artigo?.blocos) ? artigo.blocos.filter((b) => typeof b?.texto === "string") : [];

  if (blocos.length === 0) {
    if (falha && ehFalhaDeConexao(falha)) mostrarPausado();
    const desatualizada = falha?.context?.status === 400 || falha?.context?.status === 404;
    const partes = [];
    if (noticia.resumo) partes.push(criar("p", "", noticia.resumo));
    partes.push(criar("p", "leitor-aviso", desatualizada
      ? "Para ler aqui, publique a versão nova da função “feed” no Supabase (veja o README). Enquanto isso, leia no site."
      : "Não consegui trazer o texto completo desta notícia agora. Você pode ler no site ou tentar de novo."));
    if (!desatualizada) {
      partes.push(criarBotao("Tentar de novo", () => {
        const item = document.querySelector(`#lista-noticias > .noticia[data-link="${CSS.escape(link)}"]`);
        if (item) abrirLeitura(item, noticia, { rolar: false, focar: true });
      }));
    }
    texto.replaceChildren(...partes);
    return;
  }

  const TAG = { paragrafo: "p", titulo: "h4", item: "li", citacao: "blockquote" };
  const nos = [];
  let listaAtual = null;
  for (const bloco of blocos) {
    const tag = TAG[bloco.tipo] ?? "p";
    if (tag === "li") {
      // Itens seguidos formam uma lista só.
      if (!listaAtual) {
        listaAtual = criar("ul");
        nos.push(listaAtual);
      }
      listaAtual.append(criar("li", "", bloco.texto));
      continue;
    }
    listaAtual = null;
    nos.push(criar(tag, "", bloco.texto));
  }
  if (artigo.cortado) nos.push(criar("p", "leitor-aviso", "O texto continua no site original."));
  texto.replaceChildren(...nos);
}

// Ao virar o celular ou redimensionar a janela, a grade muda: o texto aberto muda de lugar junto.
function reposicionarLeitor() {
  const leitor = elemento("leitor-noticia");
  const item = document.querySelector("#lista-noticias > .noticia.aberta");
  // Com o Feed escondido não há medidas; a posição é refeita quando ele volta.
  if (!leitor || !item || elemento("aba-feed").hidden) return;
  leitor.remove();
  ultimoDaLinha(item).after(leitor);
}

let esperaRedimensionar;
window.addEventListener("resize", () => {
  clearTimeout(esperaRedimensionar);
  esperaRedimensionar = setTimeout(reposicionarLeitor, 150);
});

function trocarFiltroNoticias() {
  estadoFeed.mostrando = NOTICIAS_INICIAIS;
  estadoFeed.aberta = null;
  mostrarNoticias();
}

for (const botao of document.querySelectorAll("[data-idioma]")) {
  botao.addEventListener("click", () => {
    estadoFeed.idioma = botao.dataset.idioma;
    for (const outro of document.querySelectorAll("[data-idioma]")) {
      outro.setAttribute("aria-pressed", String(outro === botao));
    }
    trocarFiltroNoticias();
  });
}

elemento("ordem-noticias").addEventListener("change", (evento) => {
  estadoFeed.ordem = evento.target.value;
  trocarFiltroNoticias();
});

elemento("mais-noticias").addEventListener("click", () => {
  const primeiraNova = estadoFeed.mostrando;
  estadoFeed.mostrando += NOTICIAS_POR_CLIQUE;
  mostrarNoticias();
  // Leva o foco para a primeira notícia nova, para quem navega pelo teclado não voltar ao topo.
  document.querySelectorAll("#lista-noticias > .noticia")[primeiraNova]
    ?.querySelector(".noticia-abrir")?.focus({ preventScroll: true });
});

// ---------- Filmes: em cartaz, recentes e em breve ----------
function fileira(chave) {
  return document.querySelector(`[data-fileira="${chave}"]`);
}

async function carregarFilmesDoFeed() {
  for (const chave of FILEIRAS) {
    const lista = fileira(chave).querySelector(".fileira");
    lista.setAttribute("aria-busy", "true");
    lista.replaceChildren(...Array.from({ length: 8 }, () => {
      const item = criar("li", "filme-card esqueleto");
      item.append(criar("span", "poster"), criar("span", "linha"), criar("span", "linha curta"));
      return item;
    }));
    atualizarSetas(chave);
  }

  try {
    estadoFeed.filmes = await chamarFeed("filmes");
  } catch (error) {
    for (const chave of FILEIRAS) {
      mostrarFalhaFeed(fileira(chave).querySelector(".fileira"), error, carregarFilmesDoFeed);
      atualizarSetas(chave);
    }
    return;
  }

  await atualizarRegistrados();
  mostrarFileiras();
}

// Marca os filmes do feed que já estão na minha lista.
async function atualizarRegistrados() {
  const ids = FILEIRAS.flatMap((chave) => (estadoFeed.filmes?.[chave] ?? []).map((f) => f.id));
  if (ids.length === 0) return;

  const { data, error } = await banco
    .from("filmes")
    .select("tmdb_id, nota, data_assistido")
    .in("tmdb_id", [...new Set(ids)])
    .order("data_assistido", { ascending: false, nullsFirst: false });

  // As marcações são um extra: se a consulta falhar, o feed aparece sem elas.
  if (error) return;
  estadoFeed.registrados = new Map();
  for (const registro of data) {
    if (!estadoFeed.registrados.has(registro.tmdb_id)) estadoFeed.registrados.set(registro.tmdb_id, registro);
  }
}

// Linha embaixo do título. Para leitores de tela, a estrela vira "nota … no TMDB".
function infoDoCartao(filme, chave, acessivel = false) {
  if (chave === "em_breve") return filme.estreia ? `Estreia ${formatarDataCurta(filme.estreia)}` : "Em breve";
  const nota = filme.nota_tmdb ? formatoNotaTmdb.format(filme.nota_tmdb) : null;
  return [nota && (acessivel ? `nota ${nota} no TMDB` : `★ ${nota}`), filme.generos[0]]
    .filter(Boolean).join(acessivel ? ", " : " · ") || (filme.ano ? String(filme.ano) : "");
}

function criarCartaoFilme(filme, posicao, chave) {
  const item = criar("li", "filme-card");
  const botao = criarBotao("", () => abrirDetalhe(filme, chave), "filme-botao");
  const info = infoDoCartao(filme, chave);
  const registro = estadoFeed.registrados.get(filme.id);

  const capa = criar("span", "filme-capa");
  const poster = criarPoster(filme.poster, filme.titulo, "w342");
  poster.alt = "";
  capa.append(poster, criar("span", "posicao", String(posicao)));
  if (registro) capa.append(criar("span", "selo-visto", registro.nota !== null ? `Visto · ${formatarNumero(registro.nota)}` : "Visto"));

  // Nos lançamentos recentes, o logo do primeiro streaming onde o filme está.
  const streaming = chave === "recentes" ? filme.onde_assistir?.assinatura?.[0] : null;
  const logo = streaming && urlPoster(streaming.logo, "w92");
  if (logo) {
    const imagem = criar("img", "logo-streaming");
    imagem.src = logo;
    imagem.alt = "";
    imagem.title = streaming.nome;
    imagem.loading = "lazy";
    imagem.referrerPolicy = "no-referrer";
    capa.append(imagem);
  }

  botao.append(capa, criar("span", "filme-titulo", filme.titulo), criar("span", "filme-info", info));
  botao.setAttribute("aria-label", [
    `${posicao}º`, filme.titulo, infoDoCartao(filme, chave, true),
    streaming ? `no ${streaming.nome}` : null,
    registro ? "você já viu" : null,
  ].filter(Boolean).join(", "));

  item.append(botao);
  return item;
}

const VAZIO_FILEIRA = {
  em_cartaz: "Nenhum filme em cartaz encontrado.",
  recentes: "Nenhum lançamento recente encontrado.",
  em_breve: "Nenhuma estreia prevista encontrada.",
};

function mostrarFileiras() {
  for (const chave of FILEIRAS) {
    const lista = fileira(chave).querySelector(".fileira");
    const filmes = estadoFeed.filmes?.[chave] ?? [];
    lista.removeAttribute("aria-busy");
    lista.replaceChildren(...(filmes.length
      ? filmes.map((filme, i) => criarCartaoFilme(filme, i + 1, chave))
      : [criar("li", "vazio", VAZIO_FILEIRA[chave])]));
    atualizarSetas(chave);
  }
}

// Setas para rolar as fileiras com o mouse (no celular, basta arrastar).
function atualizarSetas(chave) {
  const secao = fileira(chave);
  const lista = secao.querySelector(".fileira");
  const fim = lista.scrollWidth - lista.clientWidth - 1;
  secao.querySelector('[data-rolar="-1"]').disabled = lista.scrollLeft <= 0;
  secao.querySelector('[data-rolar="1"]').disabled = lista.scrollLeft >= fim;
}

const reduzirMovimento = matchMedia("(prefers-reduced-motion: reduce)");

for (const chave of FILEIRAS) {
  const secao = fileira(chave);
  const lista = secao.querySelector(".fileira");
  for (const seta of secao.querySelectorAll("[data-rolar]")) {
    seta.addEventListener("click", () => {
      lista.scrollBy({
        left: Number(seta.dataset.rolar) * lista.clientWidth * 0.85,
        behavior: reduzirMovimento.matches ? "auto" : "smooth",
      });
    });
  }
  lista.addEventListener("scroll", () => atualizarSetas(chave), { passive: true });
}

window.addEventListener("resize", () => {
  if (!elemento("aba-feed").hidden) FILEIRAS.forEach(atualizarSetas);
});

// ---------- Detalhes de um filme ----------
function situacaoDoFilme(filme, chave) {
  if (chave === "em_cartaz") {
    if (!filme.estreia) return "Em cartaz nos cinemas";
    // A lista "em cartaz" inclui pré-estreias, com a estreia oficial ainda por vir.
    return filme.estreia > hoje()
      ? `Pré-estreia · estreia em ${formatarData(filme.estreia)}`
      : `Em cartaz desde ${formatarData(filme.estreia)}`;
  }
  if (chave === "recentes") return filme.estreia ? `Estreou nos cinemas em ${formatarData(filme.estreia)}` : "Lançamento recente";
  return filme.estreia ? `Estreia nos cinemas em ${formatarData(filme.estreia)}` : "Estreia em breve";
}

function criarListaProvedores(titulo, provedores) {
  const grupo = criar("div", "provedores");
  grupo.append(criar("span", "config-rotulo", titulo));
  const lista = criar("ul", "lista-provedores");
  for (const provedor of provedores) {
    const item = criar("li");
    const logo = urlPoster(provedor.logo, "w92");
    if (logo) {
      const imagem = criar("img");
      imagem.src = logo;
      imagem.alt = "";
      imagem.loading = "lazy";
      imagem.referrerPolicy = "no-referrer";
      item.append(imagem);
    }
    item.append(criar("span", "", provedor.nome));
    lista.append(item);
  }
  grupo.append(lista);
  return grupo;
}

function abrirDetalhe(filme, chave) {
  const dialogo = elemento("detalhe-filme");

  const fundo = dialogo.querySelector(".detalhe-fundo");
  const urlFundo = urlPoster(filme.fundo, "w780");
  fundo.replaceChildren();
  fundo.hidden = !urlFundo;
  if (urlFundo) {
    const imagem = criar("img");
    imagem.src = urlFundo;
    imagem.alt = "";
    imagem.referrerPolicy = "no-referrer";
    fundo.append(imagem);
  }
  dialogo.querySelector(".detalhe-capa").replaceChildren(criarPoster(filme.poster, filme.titulo, "w342"));

  elemento("detalhe-situacao").textContent = situacaoDoFilme(filme, chave);
  elemento("detalhe-titulo").textContent = filme.titulo;
  elemento("detalhe-original").textContent = filme.titulo_original ? `Título original: ${filme.titulo_original}` : "";
  elemento("detalhe-original").hidden = !filme.titulo_original;

  const meta = [
    filme.nota_tmdb ? `★ ${formatoNotaTmdb.format(filme.nota_tmdb)} no TMDB` : null,
    filme.ano ? String(filme.ano) : null,
    formatarDuracao(filme.minutos),
    filme.generos.join(", ") || null,
    formatarClassificacao(filme.classificacao),
  ].filter(Boolean);
  elemento("detalhe-meta").textContent = meta.join(" · ");

  const registro = estadoFeed.registrados.get(filme.id);
  const textoRegistro = elemento("detalhe-registro");
  textoRegistro.hidden = !registro;
  if (registro) {
    textoRegistro.textContent = [
      "Você já viu",
      registro.data_assistido ? `em ${formatarData(registro.data_assistido)}` : null,
      registro.nota !== null ? `e deu nota ${formatarNumero(registro.nota)}` : null,
    ].filter(Boolean).join(" ") + ".";
  }

  elemento("detalhe-sinopse").textContent = filme.sinopse ?? "Sinopse ainda não disponível em português.";
  elemento("detalhe-sinopse").classList.toggle("sutil", !filme.sinopse);

  // Onde assistir (só nos lançamentos que já saíram dos cinemas)
  const onde = elemento("detalhe-onde");
  const provedores = chave === "recentes" ? filme.onde_assistir : null;
  onde.replaceChildren();
  onde.hidden = !provedores;
  if (provedores) {
    if (provedores.assinatura.length) onde.append(criarListaProvedores("No streaming", provedores.assinatura));
    if (provedores.aluguel_ou_compra.length) onde.append(criarListaProvedores("Para alugar ou comprar", provedores.aluguel_ou_compra));
    onde.append(criar("p", "dica", "Dados de onde assistir: JustWatch."));
  }

  // Ações
  const acoes = [];
  if (chave === "em_cartaz") {
    const busca = encodeURIComponent(`${filme.titulo} sessões cinema`);
    acoes.push(criarLinkExterno("Ver sessões perto de mim", `https://www.google.com/search?q=${busca}`, "botao-link"));
  }
  if (chave === "recentes") {
    acoes.push(criarLinkExterno("Onde assistir", `https://www.themoviedb.org/movie/${filme.id}/watch?locale=BR`, "botao-link"));
  }
  if (chave !== "em_breve") {
    acoes.push(criarBotao(registro ? "Registrar de novo" : "Registrar este filme", () => registrarDoFeed(filme)));
  }
  acoes.push(criarLinkExterno("Ver no TMDB", `https://www.themoviedb.org/movie/${filme.id}?language=pt-BR`, "botao-link secundario"));
  elemento("detalhe-acoes").replaceChildren(...acoes);

  dialogo.showModal();
  dialogo.scrollTop = 0;
  elemento("fechar-detalhe").focus();
}

// Leva o filme para a aba Registrar, já com os dados do TMDB preenchidos.
async function registrarDoFeed(filme) {
  elemento("detalhe-filme").close();
  location.hash = "#registrar";
  document.querySelector('[data-registro="filme"]').click();
  elemento("form-filme").reset();
  elemento("titulo").value = filme.titulo;
  await escolherFilme(filme.id);
  elemento("nota").focus();
}

elemento("fechar-detalhe").addEventListener("click", () => elemento("detalhe-filme").close());

// Clicar fora da caixa (no fundo escurecido) fecha os detalhes. O clique precisa começar
// fora também: selecionar o texto da sinopse e soltar o mouse fora não fecha.
let inicioDoClique = null;
elemento("detalhe-filme").addEventListener("pointerdown", (evento) => { inicioDoClique = evento.target; });
elemento("detalhe-filme").addEventListener("click", (evento) => {
  const dialogo = evento.currentTarget;
  if (evento.target === dialogo && inicioDoClique === dialogo) dialogo.close();
});

// =====================================================================
// 6. Painel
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

// Entrada dos gráficos: cada barra cresce com uma desaceleração suave, uma logo depois
// da outra. Só na primeira vez que o gráfico aparece (modo "default"); passar o mouse
// e redimensionar continuam rápidos.
function animacaoDeEntrada(animar) {
  if (!animar || reduzirMovimento.matches) return false;
  return {
    duration: 850,
    easing: "easeOutQuart",
    delay: (contexto) => (contexto.type === "data" && contexto.mode === "default" ? 120 + contexto.dataIndex * 45 : 0),
  };
}

// opcoes: { horizontal, maximo, destaque, titulos (rótulos completos para a dica) }
// animar = false redesenha sem animação (por exemplo, ao trocar o tema).
function desenharGrafico(id, rotulos, valores, opcoes = {}, animar = true) {
  dadosGraficos[id] = { rotulos, valores, opcoes };
  const { horizontal = false, maximo, destaque = false, titulos } = opcoes;
  const texto = corDoTema("--cor-texto-suave");
  const linha = corDoTema("--cor-linha");
  const eixoValor = { beginAtZero: true, grid: { color: linha }, border: { display: false }, ticks: { color: texto, precision: 0 } };
  const eixoRotulo = { grid: { display: false }, border: { display: false }, ticks: { color: texto } };
  if (maximo) eixoValor.max = maximo;
  // Nos gráficos deitados, o nome fica à esquerda e o Chart.js limita a largura dessa coluna:
  // nome longo demais seria cortado. Ele é encurtado conforme a largura do gráfico
  // (a dica, ao passar o mouse, mostra o nome inteiro).
  if (horizontal) {
    eixoRotulo.ticks.callback = function (valor) {
      return encurtar(String(this.getLabelForValue(valor)), this.chart.width < 480 ? 17 : 26);
    };
  }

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
      animation: animacaoDeEntrada(animar),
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
    desenharGrafico(id, rotulos, valores, opcoes, false);
  }
}

// Cartões e gráficos entram juntos: os cartões sobem e aparecem (CSS, classe "entrando")
// e as barras crescem do zero. Roda ao carregar o Painel e a cada vez que a aba é aberta.
function animarPainel() {
  const painel = document.querySelector("#aba-painel .painel");
  painel.classList.remove("aguardando");
  if (reduzirMovimento.matches) return;
  painel.classList.remove("entrando");
  void painel.offsetWidth; // reinicia a animação CSS
  painel.classList.add("entrando");
  for (const grafico of Object.values(graficos)) {
    // A aba acabou de aparecer: o gráfico mede o espaço antes de animar.
    grafico.options.animation = animacaoDeEntrada(true);
    grafico.resize();
    grafico.reset();
    grafico.update();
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
  ]);

  const erro = geral.error || anos.error || generos.error || ultimos.error;
  if (erro) {
    abasCarregadas.delete("painel");
    document.querySelector("#aba-painel .painel").classList.remove("aguardando");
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
    recentes.map((f) => f.titulo),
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

  animarPainel();
}

// =====================================================================
// 7. Registrar: listas dos últimos registros
// =====================================================================
// Capa pequena ao lado do título: o título já está escrito ao lado, então a imagem
// não precisa ser lida pelo leitor de tela.
function capaDecorativa(caminho, titulo) {
  const poster = criarPoster(caminho, titulo, "w92");
  if (poster.tagName === "IMG") poster.alt = "";
  return poster;
}

// capa: caminho da capa no TMDB; undefined = linha sem capa (listas da aba Registrar).
function criarLinhaRegistro(titulo, detalhe, nota, data = "", capa) {
  const item = criar("li", "linha-registro");
  if (capa !== undefined) {
    const moldura = criar("span", "capa-linha");
    moldura.append(capaDecorativa(capa, titulo));
    item.appendChild(moldura);
  }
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

// Séries em andamento (aba Registrar, modo Série), com botão para concluir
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
  await Promise.all([carregarSeriesEmAndamento(), carregarUltimasSeries()]);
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

// ---------- Campos de um registro (usados no registro novo e na edição) ----------
// Registro e edição montam as colunas pela mesma função: assim as regras não divergem.
// Recebem os valores digitados (texto, como vêm dos campos) e devolvem { campos } ou
// { erro, campo } (campo = chave do valor que precisa ser corrigido).
const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const ERRO_NOTA = "Informe uma nota de 0 a 10.";

function temporadaValida(valor) {
  const numero = Number(valor);
  return Number.isInteger(numero) && numero > 0 ? numero : null;
}

// O campo de data aceita anos com mais de 4 dígitos em alguns navegadores: só AAAA-MM-DD passa.
function dataInvalida(valor) {
  return valor !== "" && !DATA_ISO.test(valor);
}

// exigirNota / exigirData: sempre no registro novo; na edição, só se o registro já tinha
// (um registro antigo sem data pode ter outro campo corrigido sem inventar uma data).
function camposDoFilme(valores, { exigirNota = true, exigirData = true } = {}) {
  // Título só com espaços viraria null, e um registro sem título some de todas as listas.
  const titulo = textoOuNulo(valores.titulo);
  if (!titulo) return { erro: "Informe o título.", campo: "titulo" };
  const nota = valores.nota === "" ? null : Number(valores.nota);
  if ((nota === null && exigirNota) || (nota !== null && !(nota >= 0 && nota <= 10))) {
    return { erro: ERRO_NOTA, campo: "nota" };
  }
  if ((valores.data === "" && exigirData) || dataInvalida(valores.data)) {
    return { erro: "Informe uma data válida.", campo: "data" };
  }
  const campos = {
    titulo,
    nota,
    data_assistido: valores.data === "" ? null : valores.data,
    genero: textoOuNulo(valores.genero),
    minutos: numeroOuNulo(valores.minutos),
    ano_lancamento: numeroOuNulo(valores.lancamento),
    plataforma: textoOuNulo(valores.plataforma),
  };
  // A aba Por ano filtra por esta coluna: ela acompanha a data.
  if (valores.data !== "") campos.ano_assistido = Number(valores.data.slice(0, 4));
  return { campos };
}

function camposDaSerie(valores, { exigirInicio = true } = {}) {
  let titulo = textoOuNulo(valores.titulo);
  if (!titulo) return { erro: "Informe o título.", campo: "titulo" };
  const nota = numeroOuNulo(valores.nota);
  if (nota !== null && !(nota >= 0 && nota <= 10)) return { erro: ERRO_NOTA, campo: "nota" };
  if ((valores.inicio === "" && exigirInicio) || dataInvalida(valores.inicio)) {
    return { erro: "Informe uma data de início válida.", campo: "inicio" };
  }
  if (dataInvalida(valores.fim)) return { erro: "Informe uma data de fim válida.", campo: "fim" };
  if (valores.fim && valores.inicio && valores.fim < valores.inicio) {
    return { erro: "O fim precisa ser depois do início.", campo: "fim" };
  }
  // Sem temporada, ainda aceita "Nome S2" digitado à mão.
  let temporada = temporadaValida(valores.temporada);
  if (!temporada) {
    const separado = separarTemporada(titulo);
    titulo = separado.nome;
    temporada = separado.temporada;
  }
  const campos = {
    titulo,
    temporada,
    nota,
    inicio: valores.inicio === "" ? null : valores.inicio,
    fim: valores.fim === "" ? null : valores.fim,
    genero: textoOuNulo(valores.genero),
    plataforma: textoOuNulo(valores.plataforma),
  };
  // O ano da série na aba Por ano é o do fim (ou do início, se ainda não terminou).
  const base = valores.fim || valores.inicio;
  if (base) campos.ano_referencia = Number(base.slice(0, 4));
  return { campos };
}

// =====================================================================
// 8. Registrar filme (com busca no TMDB)
// =====================================================================
let dadosTmdb = {};
let posterFilme = null;
let esperaFilme;
let ultimaBuscaFilme = 0;
// Título e capa do filme escolhido em português e em inglês, e o idioma em uso.
let versoesFilme = null;
let idiomaFilme = "pt";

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

// extra: elemento mostrado à direita da prévia (a escolha do idioma do título).
function mostrarPrevia(id, poster, titulo, detalhe, extra = null) {
  const previa = elemento(id);
  const texto = criar("div", "previa-texto", titulo);
  if (detalhe) texto.appendChild(criar("small", "", detalhe));
  previa.replaceChildren(criarPoster(poster, titulo, "w92"), texto, ...(extra ? [extra] : []));
  previa.hidden = false;
}

// ---------- Idioma do título (português ou inglês) ----------
// A função "tmdb" devolve o título e a capa nos dois idiomas. A resposta da versão
// antiga da função, sem o inglês, continua funcionando: fica só o português.
function capaNoIdioma(item, idioma) {
  if (!item) return null;
  const portugues = item.poster_pt ?? item.poster ?? null;
  return idioma === "en" ? item.poster_en ?? portugues : portugues;
}

function versoesDoTitulo(dados) {
  const pt = { titulo: dados.titulo_pt ?? dados.titulo, poster: capaNoIdioma(dados, "pt") };
  const en = dados.titulo_en ? { titulo: dados.titulo_en, poster: capaNoIdioma(dados, "en") } : null;
  return { pt, en };
}

// A escolha só aparece quando o inglês muda alguma coisa (o título ou a capa).
function temDuasVersoes(versoes) {
  return Boolean(versoes?.en) && (versoes.en.titulo !== versoes.pt.titulo || versoes.en.poster !== versoes.pt.poster);
}

function criarEscolhaIdioma(idPrevia, atual, aoTrocar) {
  const caixa = criar("div", "previa-idioma");
  const rotulo = criar("span", "config-rotulo", "Título em");
  const grupo = criar("div", "alternador");
  grupo.setAttribute("role", "group");
  grupo.setAttribute("aria-label", "Idioma do título e da capa");
  for (const [idioma, nome] of [["pt", "Português"], ["en", "Inglês"]]) {
    const botao = criarBotao(nome, () => {
      if (idioma === atual) return;
      aoTrocar(idioma);
      // A prévia é recriada: o foco volta para o botão escolhido.
      elemento(idPrevia).querySelector(`[data-idioma-titulo="${idioma}"]`)?.focus();
    }, "");
    botao.dataset.idiomaTitulo = idioma;
    botao.setAttribute("aria-pressed", String(idioma === atual));
    grupo.append(botao);
  }
  caixa.append(rotulo, grupo);
  return caixa;
}

function aplicarIdiomaFilme(idioma) {
  if (!versoesFilme) return;
  idiomaFilme = idioma === "en" && versoesFilme.en ? "en" : "pt";
  const versao = versoesFilme[idiomaFilme];
  posterFilme = versao.poster;
  elemento("titulo").value = versao.titulo;
  mostrarPrevia("previa-filme", posterFilme, versao.titulo, versoesFilme.detalhe,
    temDuasVersoes(versoesFilme) ? criarEscolhaIdioma("previa-filme", idiomaFilme, aplicarIdiomaFilme) : null);
}

function limparTmdb() {
  dadosTmdb = {};
  posterFilme = null;
  versoesFilme = null;
  idiomaFilme = "pt";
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

  // Cada candidato já vem no idioma em que o título foi digitado.
  elemento("candidatos").replaceChildren(
    ...data.candidatos.map((c) => criarCandidato(c, () => escolherFilme(c.id, c.idioma)))
  );
}

async function escolherFilme(id, idioma = "pt") {
  clearTimeout(esperaFilme);
  ultimaBuscaFilme++;
  const { data, error } = await banco.functions.invoke("tmdb", { body: { id } });

  if (error) {
    explicarErro("Não consegui trazer os detalhes do filme", error, false);
    return;
  }

  limparTmdb();
  dadosTmdb = { tmdb_id: data.tmdb_id, tmdb_generos: data.generos, nota_tmdb: data.nota_tmdb };
  versoesFilme = { ...versoesDoTitulo(data), detalhe: data.ano_lancamento ? String(data.ano_lancamento) : "" };

  elemento("minutos").value = data.minutos ?? "";
  elemento("lancamento").value = data.ano_lancamento ?? "";
  aplicarIdiomaFilme(idioma);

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
  setTimeout(() => {
    elemento("data").value = hoje();
    atualizarContadorResenha("resenha");
  });
});

elemento("form-filme").addEventListener("submit", async (evento) => {
  evento.preventDefault();

  const lido = camposDoFilme({
    titulo: elemento("titulo").value,
    nota: elemento("nota").value,
    data: elemento("data").value,
    genero: elemento("genero").value,
    minutos: elemento("minutos").value,
    lancamento: elemento("lancamento").value,
    plataforma: elemento("plataforma").value,
  });
  if (lido.erro) {
    avisar(lido.erro);
    return;
  }

  const novoFilme = {
    ...lido.campos,
    poster: urlPoster(posterFilme) ? posterFilme : null,
    ...dadosDaResenha("resenha", "resenha-spoiler"),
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
// 9. Registrar série (com busca no TMDB e escolha da temporada)
// =====================================================================
let dadosTmdbSerie = {};
let posterSerie = null;
let temporadasTmdb = [];
let esperaSerie;
let ultimaBuscaSerie = 0;
// Título e capa da série em português e em inglês, e o idioma em uso.
let versoesSerie = null;
let idiomaSerie = "pt";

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
  return temporadaValida(campo.value);
}

// Capa da temporada no idioma escolhido; sem ela, a capa da série.
function posterDaTemporada() {
  const temporada = temporadasTmdb.find((t) => t.numero === lerTemporada());
  return capaNoIdioma(temporada, idiomaSerie) || posterSerie;
}

function atualizarPreviaSerie() {
  if (!dadosTmdbSerie.tmdb_id) return;
  const titulo = elemento("serie-titulo").value;
  const temporada = temporadasTmdb.find((t) => t.numero === lerTemporada());
  const detalhe = temporada
    ? [temporada.nome, temporada.ano, temporada.episodios ? `${temporada.episodios} episódios` : null].filter(Boolean).join(" · ")
    : "";
  const capasDiferentes = temporadasTmdb.some((t) => capaNoIdioma(t, "en") !== capaNoIdioma(t, "pt"));
  const escolha = temDuasVersoes(versoesSerie) || (versoesSerie?.en && capasDiferentes)
    ? criarEscolhaIdioma("previa-serie", idiomaSerie, aplicarIdiomaSerie)
    : null;
  mostrarPrevia("previa-serie", posterDaTemporada(), titulo, detalhe, escolha);
}

function aplicarIdiomaSerie(idioma) {
  if (!versoesSerie) return;
  idiomaSerie = idioma === "en" && versoesSerie.en ? "en" : "pt";
  const versao = versoesSerie[idiomaSerie];
  posterSerie = versao.poster;
  elemento("serie-titulo").value = versao.titulo;
  atualizarPreviaSerie();
}

function limparTmdbSerie() {
  dadosTmdbSerie = {};
  posterSerie = null;
  temporadasTmdb = [];
  versoesSerie = null;
  idiomaSerie = "pt";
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

  // Cada candidato já vem no idioma em que o título foi digitado.
  elemento("candidatos-serie").replaceChildren(
    ...data.candidatos.map((c) => criarCandidato(c, () => escolherSerie(c.id, temporada, c.idioma)))
  );
}

async function escolherSerie(id, temporadaDigitada, idioma = "pt") {
  clearTimeout(esperaSerie);
  ultimaBuscaSerie++;
  const { data, error } = await banco.functions.invoke("tmdb", { body: { tipo: "serie", id } });

  if (error) {
    explicarErro("Não consegui trazer os detalhes da série", error, false);
    return;
  }

  limparTmdbSerie();
  dadosTmdbSerie = { tmdb_id: data.tmdb_id, tmdb_generos: data.generos, nota_tmdb: data.nota_tmdb };
  versoesSerie = versoesDoTitulo(data);
  idiomaSerie = idioma === "en" && versoesSerie.en ? "en" : "pt";
  posterSerie = versoesSerie[idiomaSerie].poster;
  temporadasTmdb = Array.isArray(data.lista_temporadas) ? data.lista_temporadas : [];
  elemento("serie-titulo").value = versoesSerie[idiomaSerie].titulo;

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
  setTimeout(() => {
    elemento("serie-inicio").value = hoje();
    atualizarContadorResenha("serie-resenha");
  });
});

elemento("form-serie").addEventListener("submit", async (evento) => {
  evento.preventDefault();

  const lido = camposDaSerie({
    titulo: elemento("serie-titulo").value,
    temporada: String(lerTemporada() ?? ""),
    nota: elemento("serie-nota").value,
    inicio: elemento("serie-inicio").value,
    fim: elemento("serie-fim").value,
    genero: elemento("serie-genero").value,
    plataforma: elemento("serie-plataforma").value,
  });
  if (lido.erro) {
    avisar(lido.erro);
    return;
  }

  const poster = posterDaTemporada();
  const novaSerie = {
    ...lido.campos,
    poster: urlPoster(poster) ? poster : null,
    ...dadosDaResenha("serie-resenha", "serie-resenha-spoiler"),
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
    carregarSeriesEmAndamento(),
    preencherSugestoes("genero", "generos"),
    preencherSugestoes("plataforma", "plataformas"),
  ]);
});

// =====================================================================
// 10. Por ano (lista com filtros)
// =====================================================================
const estadoAno = { tipo: "filme", ano: null, anos: { filme: [], serie: [] }, registros: [], consulta: 0 };

// Lê os anos que têm filmes e séries. Devolve o erro (ou null). Separada de carregarAnos
// porque a edição e a exclusão de um registro também precisam refazer a lista de anos.
async function lerAnos() {
  const [filmes, series] = await Promise.all([
    banco.from("kpi_ano").select("ano"),
    banco.from("series").select("ano_referencia").not("titulo", "is", null),
  ]);

  const erro = filmes.error || series.error;
  if (erro) return erro;

  const decrescente = (lista) => [...new Set(lista.filter(Boolean).map(Number))].sort((a, b) => b - a);
  estadoAno.anos.filme = decrescente(filmes.data.map((l) => l.ano));
  estadoAno.anos.serie = decrescente(series.data.map((l) => l.ano_referencia));
  return null;
}

async function carregarAnos() {
  const erro = await lerAnos();
  if (erro) {
    abasCarregadas.delete("ano");
    explicarErro("Não consegui carregar os anos", erro, false);
    return;
  }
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

  // "*" porque algumas colunas podem não existir ainda: o id dos filmes (usado para salvar
  // capas e resenhas) e as colunas da resenha (criadas pelo SQL das resenhas).
  // Assim a lista funciona com ou sem elas.
  const consulta = estadoAno.tipo === "filme"
    ? banco.from("filmes")
      .select("*")
      .eq("ano_assistido", ano)
    : banco.from("series")
      .select("*")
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
  completarCapas(estadoAno.tipo, data);
}

// ---------- Capas que faltam (registros antigos) ----------
// Registros feitos antes das capas não têm a imagem. A função "tmdb" procura cada uma
// (pelo tmdb_id ou, sem ele, só quando título e ano batem com um único resultado) e a capa
// encontrada é salva no registro. Quem não teve capa encontrada só é procurado de novo
// depois de 30 dias, para não repetir a busca toda vez que o ano é aberto.
const CAPAS_TENTADAS = "capas-tentadas";
const DIAS_ATE_TENTAR_DE_NOVO = 30;
const PEDIDOS_POR_VEZ = 25;
const capasEmBusca = new Set();

function chaveCapa(tipo, registro) {
  const identificador = registro.id ?? `${registro.titulo}|${registro.data_assistido ?? registro.inicio ?? ""}|${registro.temporada ?? ""}`;
  return `${tipo}:${identificador}`;
}

function lerCapasTentadas() {
  try {
    const salvo = JSON.parse(localStorage.getItem(CAPAS_TENTADAS) ?? "{}");
    return salvo && typeof salvo === "object" ? salvo : {};
  } catch {
    return {};
  }
}

function guardarCapasTentadas(chaves) {
  const tentadas = lerCapasTentadas();
  const limite = Date.now() - DIAS_ATE_TENTAR_DE_NOVO * 86_400_000;
  // Aproveita para esquecer as tentativas vencidas.
  for (const [chave, quando] of Object.entries(tentadas)) {
    if (!(quando > limite)) delete tentadas[chave];
  }
  for (const chave of chaves) tentadas[chave] = Date.now();
  try {
    localStorage.setItem(CAPAS_TENTADAS, JSON.stringify(tentadas));
  } catch {
    // Sem espaço no navegador: a busca só será repetida da próxima vez.
  }
}

// O título (ou o ano) de um registro sem capa foi corrigido: a capa volta a ser procurada
// já na próxima vez, sem esperar os 30 dias da tentativa que falhou com o título antigo.
function esquecerTentativaDeCapa(chave) {
  const tentadas = lerCapasTentadas();
  if (!(chave in tentadas)) return;
  delete tentadas[chave];
  try {
    localStorage.setItem(CAPAS_TENTADAS, JSON.stringify(tentadas));
  } catch {
    // nada a fazer: só fica valendo a tentativa antiga
  }
}

async function completarCapas(tipo, registros) {
  const tentadas = lerCapasTentadas();
  const limite = Date.now() - DIAS_ATE_TENTAR_DE_NOVO * 86_400_000;
  const pendentes = registros.filter((registro) => {
    const chave = chaveCapa(tipo, registro);
    return !urlPoster(registro.poster) && registro.titulo && !capasEmBusca.has(chave) && !(tentadas[chave] > limite);
  });
  if (pendentes.length === 0) return;

  const tabela = tipo === "filme" ? "filmes" : "series";
  for (const registro of pendentes) capasEmBusca.add(chaveCapa(tipo, registro));

  try {
    for (let inicio = 0; inicio < pendentes.length; inicio += PEDIDOS_POR_VEZ) {
      const lote = pendentes.slice(inicio, inicio + PEDIDOS_POR_VEZ);
      const porChave = new Map(lote.map((registro) => [chaveCapa(tipo, registro), registro]));
      const pedidos = lote.map((registro) => ({
        chave: chaveCapa(tipo, registro),
        tipo,
        tmdb_id: registro.tmdb_id ?? null,
        titulo: registro.titulo,
        ano: tipo === "filme" ? registro.ano_lancamento ?? null : null,
        temporada: tipo === "serie" ? registro.temporada ?? null : null,
      }));

      const { data, error } = await banco.functions.invoke("tmdb", { body: { capas: pedidos } });
      // Sem a versão nova da função (ou com falha), as capas ficam para a próxima vez.
      if (error || !Array.isArray(data?.capas)) return;

      const semCapa = [];
      const salvar = [];
      for (const { chave, poster } of data.capas) {
        const registro = porChave.get(chave);
        if (!registro) continue;
        if (!urlPoster(poster)) {
          semCapa.push(chave);
          continue;
        }
        registro.poster = poster;
        trocarCapaNaLista(chave, registro);
        if (registro.id !== undefined && registro.id !== null) {
          salvar.push(banco.from(tabela).update({ poster }).eq("id", registro.id));
        }
      }
      guardarCapasTentadas(semCapa);
      // A capa já aparece na tela; se não der para salvar agora, ela é procurada de novo depois.
      await Promise.all(salvar);
    }
  } finally {
    for (const registro of pendentes) capasEmBusca.delete(chaveCapa(tipo, registro));
  }
}

function trocarCapaNaLista(chave, registro) {
  const linha = document.querySelector(`#lista-ano [data-capa="${CSS.escape(chave)}"]`);
  const moldura = linha?.querySelector(".capa-linha");
  if (!moldura) return;
  const poster = capaDecorativa(registro.poster, registro.titulo);
  poster.classList.add("surgindo");
  moldura.replaceChildren(poster);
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
  const resenha = elemento("filtro-resenha").value;

  const lista = estadoAno.registros.filter((r) =>
    (!busca || r.titulo.toLocaleLowerCase("pt-BR").includes(busca)) &&
    (!genero || r.genero === genero) &&
    (!plataforma || r.plataforma === plataforma) &&
    (!notaMinima || (r.nota !== null && Number(r.nota) >= Number(notaMinima))) &&
    (!resenha || (resenha === "com") === temResenha(r))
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
    // Capa inválida ou ausente vira um bloco vazio do mesmo tamanho (ver criarPoster).
    const capa = urlPoster(r.poster) ? r.poster : null;
    let linha;
    if (filme) {
      linha = criarLinhaRegistro(r.titulo, detalhe, r.nota, r.data_assistido ? formatarData(r.data_assistido, false) : "–", capa);
    } else {
      const periodo = periodoSerie(r, false);
      const andamento = r.status === "Em andamento";
      linha = criarLinhaRegistro(nomeSerie(r), [periodo, detalhe].filter(Boolean).join(" · "), andamento ? null : r.nota, null, capa);
    }
    linha.dataset.capa = chaveCapa(estadoAno.tipo, r);
    return linhaComResenha(linha, estadoAno.tipo, r);
  }));
}

// A linha inteira vira um botão que abre a resenha. Quem tem resenha ganha um selo.
function linhaComResenha(linha, tipo, registro) {
  const botao = criarBotao("", () => abrirResenha(tipo, registro), "linha-abrir linha-registro");
  botao.append(...linha.childNodes);
  const tem = temResenha(registro);
  if (tem) {
    // Logo depois do título (antes da linha de detalhes): não aperta o título no celular.
    const nome = botao.querySelector(".nome");
    nome?.insertBefore(criar("span", "selo-resenha", "Resenha"), nome.querySelector("small"));
  }
  const titulo = tipo === "filme" ? registro.titulo : nomeSerie(registro);
  const quando = tipo === "filme"
    ? (registro.data_assistido ? `visto em ${formatarData(registro.data_assistido)}` : null)
    : periodoSerie(registro);
  const nota = tipo === "serie" && registro.status === "Em andamento"
    ? "assistindo"
    : (registro.nota !== null && registro.nota !== undefined ? `nota ${formatarNumero(registro.nota)}` : null);
  botao.setAttribute("aria-label", [titulo, quando, nota, tem ? "ler a resenha" : "escrever uma resenha"].filter(Boolean).join(", "));
  linha.className = "item-ano";
  linha.replaceChildren(botao);
  return linha;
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

for (const id of ["filtro-genero", "filtro-plataforma", "filtro-nota", "filtro-ordem", "filtro-resenha"]) {
  elemento(id).addEventListener("change", mostrarListaAno);
}
elemento("filtro-busca").addEventListener("input", mostrarListaAno);

// =====================================================================
// 11. Resenhas (formulários de registro e aba Por ano)
// Uma resenha por registro: cada vez que um filme é visto (ou cada temporada de uma
// série) tem a sua. Texto puro: entra na página com textContent e as quebras de linha
// são mantidas pelo CSS (white-space: pre-wrap).
// =====================================================================
const LIMITE_RESENHA = 5000;
// Registro aberto no diálogo, a tabela dele e o texto como estava ao abrir o editor.
// modo: "leitura" (resenha salva), "resenha" (editor da resenha) ou "dados" (edição dos dados).
// dados: valores dos campos ao abrir a edição dos dados (para saber se algo mudou).
// modoAnterior: para onde o Cancelar da edição dos dados volta.
const estadoResenha = {
  tipo: null, registro: null, original: null, revelada: false, salvando: false,
  modo: null, dados: null, modoAnterior: null,
};

// Um só lugar decide o que aparece em cada modo da janela.
function definirModoResenha(modo) {
  estadoResenha.modo = modo;
  elemento("resenha-leitura").hidden = modo !== "leitura";
  elemento("form-resenha").hidden = modo !== "resenha";
  elemento("form-dados").hidden = modo !== "dados";
  elemento("editar-dados").hidden = modo === "dados";
  elemento("resenha-rotulo").textContent = modo === "dados" ? "Editar dados" : "Resenha";
}

function temResenha(registro) {
  return typeof registro?.resenha === "string" && registro.resenha.trim() !== "";
}

function atualizarContadorResenha(idCampo) {
  const campo = elemento(idCampo);
  const saida = document.querySelector(`[data-contador="${idCampo}"]`);
  if (campo && saida) saida.textContent = `${campo.value.length} de ${LIMITE_RESENHA} caracteres`;
}

for (const id of ["resenha", "serie-resenha", "resenha-campo"]) {
  elemento(id).addEventListener("input", () => atualizarContadorResenha(id));
  atualizarContadorResenha(id);
}

// Campos da resenha para o insert de um registro novo. Sem texto, as colunas ficam de fora:
// assim o registro continua funcionando antes de o SQL das resenhas ser rodado.
function dadosDaResenha(idCampo, idSpoiler) {
  const texto = textoOuNulo(elemento(idCampo).value);
  if (!texto) return {};
  return { resenha: texto, resenha_spoiler: elemento(idSpoiler).checked, resenha_em: new Date().toISOString() };
}

function tituloDoRegistro(tipo, registro) {
  return tipo === "serie" ? nomeSerie(registro) : registro.titulo;
}

function metaDoRegistro(tipo, registro) {
  const partes = [];
  if (tipo === "filme") {
    if (registro.data_assistido) partes.push(`Visto em ${formatarData(registro.data_assistido)}`);
  } else {
    partes.push(periodoSerie(registro));
  }
  if (tipo === "serie" && registro.status === "Em andamento") partes.push("assistindo");
  else if (registro.nota !== null && registro.nota !== undefined) partes.push(`nota ${formatarNumero(registro.nota)}`);
  return partes.join(" · ");
}

function abrirResenha(tipo, registro) {
  // Sem as colunas novas (SQL não rodado) ou sem id não há como salvar no registro certo.
  if (!("resenha" in registro)) {
    explicarErro("", { message: "column resenha does not exist" });
    return;
  }
  if (registro.id === undefined || registro.id === null) {
    avisar("Este registro não tem id, então a resenha não teria onde ser salva. Rode o SQL das resenhas (README).", 10000);
    return;
  }

  estadoResenha.tipo = tipo;
  estadoResenha.registro = registro;
  estadoResenha.revelada = false;
  estadoResenha.dados = null;
  estadoResenha.modoAnterior = null;
  mensagemDados("");

  const titulo = tituloDoRegistro(tipo, registro);
  const capa = criarPoster(registro.poster, titulo, "w154");
  if (capa.tagName === "IMG") capa.alt = "";
  document.querySelector("#dialogo-resenha .resenha-capa").replaceChildren(capa);
  elemento("resenha-titulo").textContent = titulo;
  elemento("resenha-meta").textContent = metaDoRegistro(tipo, registro);

  const dialogo = elemento("dialogo-resenha");
  if (!dialogo.open) dialogo.showModal();
  // Com um rascunho guardado, abre direto no editor para continuar de onde parou.
  if (temResenha(registro) && !lerRascunho(tipo, registro)) mostrarLeituraResenha();
  else editarResenha();
}

function mostrarLeituraResenha() {
  const { registro } = estadoResenha;
  estadoResenha.original = null;
  definirModoResenha("leitura");

  const esconder = registro.resenha_spoiler && !estadoResenha.revelada;
  elemento("resenha-aviso-spoiler").hidden = !esconder;
  elemento("resenha-texto").hidden = esconder;
  elemento("resenha-texto").textContent = registro.resenha;
  elemento("resenha-data").textContent = registro.resenha_em
    ? `Escrita ou editada em ${formatarData(String(registro.resenha_em).slice(0, 10))}.`
    : "";
  elemento("resenha-data").hidden = !registro.resenha_em;

  elemento("dialogo-resenha").scrollTop = 0;
  (esconder ? elemento("resenha-revelar") : elemento("resenha-editar")).focus();
}

// Rascunho: o texto em edição fica guardado nesta aba do navegador até ser salvo ou descartado.
// Assim nada se perde se a página mudar de aba, voltar no navegador ou o diálogo fechar sem querer.
function chaveRascunho(tipo, registro) {
  return `rascunho-resenha:${tipo}:${registro.id}`;
}

function lerRascunho(tipo, registro) {
  try {
    const salvo = JSON.parse(sessionStorage.getItem(chaveRascunho(tipo, registro)) ?? "null");
    return salvo && typeof salvo.texto === "string" ? { texto: salvo.texto, spoiler: Boolean(salvo.spoiler) } : null;
  } catch {
    return null;
  }
}

function guardarRascunho() {
  const { tipo, registro } = estadoResenha;
  if (!registro || elemento("form-resenha").hidden) return;
  try {
    if (editandoComMudancas()) {
      sessionStorage.setItem(chaveRascunho(tipo, registro), JSON.stringify({
        texto: elemento("resenha-campo").value,
        spoiler: elemento("resenha-campo-spoiler").checked,
      }));
    } else {
      sessionStorage.removeItem(chaveRascunho(tipo, registro));
    }
  } catch {
    // Sem espaço no navegador: o rascunho só não fica guardado.
  }
}

function descartarRascunho(tipo, registro) {
  try {
    sessionStorage.removeItem(chaveRascunho(tipo, registro));
  } catch {
    // nada a fazer
  }
}

// silencioso: sem o aviso de rascunho recuperado (ao voltar da edição dos dados o texto
// só continua no campo; ele não "voltou").
function editarResenha(silencioso = false) {
  const { tipo, registro } = estadoResenha;
  const campo = elemento("resenha-campo");
  const spoiler = elemento("resenha-campo-spoiler");
  // "original" é o que está salvo; o rascunho, se houver, entra por cima.
  estadoResenha.original = { texto: registro.resenha ?? "", spoiler: Boolean(registro.resenha_spoiler) };
  const rascunho = lerRascunho(tipo, registro);
  campo.value = rascunho?.texto ?? estadoResenha.original.texto;
  spoiler.checked = rascunho?.spoiler ?? estadoResenha.original.spoiler;
  atualizarContadorResenha("resenha-campo");

  definirModoResenha("resenha");
  campo.focus();
  campo.setSelectionRange(campo.value.length, campo.value.length);
  if (!silencioso && rascunho && editandoComMudancas()) avisar("Rascunho recuperado: o texto que você não salvou voltou para o campo.", 6000);
}

function editandoComMudancas() {
  const { original } = estadoResenha;
  if (!original || estadoResenha.modo !== "resenha") return false;
  return elemento("resenha-campo").value !== original.texto ||
    elemento("resenha-campo-spoiler").checked !== original.spoiler;
}

elemento("resenha-campo").addEventListener("input", guardarRascunho);
elemento("resenha-campo-spoiler").addEventListener("change", guardarRascunho);

// Há algo alterado e não salvo no modo atual da janela?
function alteracoesPendentes() {
  if (estadoResenha.modo === "resenha") return editandoComMudancas();
  if (estadoResenha.modo === "dados") return dadosMudaram();
  return false;
}

// Pergunta antes de descartar um texto ou dados alterados. Devolve false se a pessoa quis continuar.
function podeDescartar() {
  if (!alteracoesPendentes()) return true;
  const dados = estadoResenha.modo === "dados";
  if (!confirm(dados ? "Descartar as alterações nos dados?" : "Descartar o que você escreveu?")) return false;
  // Descartar os dados não apaga o rascunho da resenha: ele é outra coisa e continua guardado.
  if (!dados) descartarRascunho(estadoResenha.tipo, estadoResenha.registro);
  return true;
}

// forcar = fecha sem perguntar (quando o endereço da página muda). O rascunho fica guardado.
// alternativa = chave da linha que recebe o foco se a do registro não estiver mais na lista.
function fecharResenha(forcar = false, alternativa = null) {
  const dialogo = elemento("dialogo-resenha");
  if (!forcar) {
    if (estadoResenha.salvando) {
      // O aviso de baixo da página fica atrás do fundo escuro da janela: a mensagem vai dentro dela.
      if (estadoResenha.modo === "dados") mensagemDados("Aguarde: salvando as alterações.");
      else avisar("Aguarde: salvando as alterações.");
      return false;
    }
    if (!podeDescartar()) return false;
  }
  if (dialogo.open) dialogo.close();
  limparResenha(alternativa);
  return true;
}

// Esquece o registro aberto e devolve o foco à linha dele na lista.
function limparResenha(alternativa = null) {
  const { tipo, registro } = estadoResenha;
  estadoResenha.registro = null;
  estadoResenha.original = null;
  estadoResenha.modo = null;
  estadoResenha.dados = null;
  estadoResenha.modoAnterior = null;
  // A lista pode ter sido redesenhada: o foco volta para a linha do mesmo registro.
  if (registro) focarNaListaAno([chaveCapa(tipo, registro), alternativa]);
}

// Tenta cada chave na ordem. Se nenhuma linha existir mais (registro excluído, mudou de ano
// ou saiu do filtro), o foco vai para o resumo do ano, e não se perde no começo da página.
function focarNaListaAno(chaves) {
  for (const chave of chaves) {
    const botao = chave && document.querySelector(`#lista-ano [data-capa="${CSS.escape(chave)}"] button`);
    if (botao) {
      botao.focus();
      return;
    }
  }
  if (!elemento("aba-ano").hidden) elemento("resumo-ano").focus();
}

// O navegador também pode fechar o diálogo sozinho (por exemplo, Esc apertado duas vezes seguidas,
// que ele não deixa impedir). O evento chega depois: se outra resenha já foi aberta, não mexe nela.
// O texto em edição continua guardado como rascunho.
elemento("dialogo-resenha").addEventListener("close", () => {
  if (estadoResenha.registro && !elemento("dialogo-resenha").open) limparResenha();
});

// Bloqueia (ou libera) os botões da janela enquanto algo é gravado.
function ocuparDialogo(ocupado) {
  const dialogo = elemento("dialogo-resenha");
  dialogo.setAttribute("aria-busy", String(ocupado));
  for (const botao of dialogo.querySelectorAll(".acoes button, #editar-dados")) botao.disabled = ocupado;
}

// Roda uma gravação com a janela bloqueada. "salvando" vira true antes de qualquer await:
// um segundo clique (ou Enter) que chegue no meio já encontra a janela ocupada.
async function comDialogoOcupado(acao) {
  estadoResenha.salvando = true;
  const ativo = document.activeElement;
  ocuparDialogo(true);
  try {
    return await acao();
  } finally {
    estadoResenha.salvando = false;
    ocuparDialogo(false);
    // Desabilitar o botão focado tira o foco dele: devolve, se a janela continua aberta.
    if (elemento("dialogo-resenha").open && ativo?.isConnected && document.activeElement !== ativo) ativo.focus();
  }
}

// Grava no registro aberto. Devolve o registro salvo, ou null se não salvou.
async function gravarResenha(dados, mensagem) {
  const { tipo, registro } = estadoResenha;
  if (!registro || estadoResenha.salvando) return null;
  return await comDialogoOcupado(async () => {
    const { data, error } = await banco
      .from(tipo === "filme" ? "filmes" : "series")
      .update(dados)
      .eq("id", registro.id)
      .select("id");

    if (error) {
      explicarErro("Não foi possível salvar a resenha", error);
      return null;
    }
    // Nenhuma linha alterada: o RLS da tabela não permite UPDATE (ver o passo 0 do SQL).
    if (!data || data.length === 0) {
      avisar("A resenha não foi salva: o banco não permitiu alterar este registro. Veja o passo 0 do SQL das resenhas.", 12000);
      return null;
    }

    Object.assign(registro, dados);
    descartarRascunho(tipo, registro);
    mostrarListaAno();
    avisar(mensagem);
    return registro;
  });
}

// O diálogo ainda mostra o registro que acabou de ser salvo?
function aindaAberto(registro) {
  return registro && estadoResenha.registro === registro && elemento("dialogo-resenha").open;
}

elemento("form-resenha").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const texto = textoOuNulo(elemento("resenha-campo").value);
  if (texto && texto.length > LIMITE_RESENHA) {
    avisar(`A resenha pode ter até ${LIMITE_RESENHA} caracteres.`);
    return;
  }
  const dados = texto
    ? { resenha: texto, resenha_spoiler: elemento("resenha-campo-spoiler").checked, resenha_em: new Date().toISOString() }
    : { resenha: null, resenha_spoiler: false, resenha_em: null };
  if (!texto && !temResenha(estadoResenha.registro)) {
    descartarRascunho(estadoResenha.tipo, estadoResenha.registro);
    fecharResenha(true);
    return;
  }

  const salvo = await gravarResenha(dados, texto ? "Resenha salva." : "Resenha apagada.");
  if (!aindaAberto(salvo)) return;
  if (texto) {
    // Quem acabou de escrever não precisa do aviso de spoiler.
    estadoResenha.revelada = true;
    mostrarLeituraResenha();
  } else {
    fecharResenha(true);
  }
});

// Sem passar o evento: editarResenha(silencioso) leria o evento como "true".
elemento("resenha-editar").addEventListener("click", () => editarResenha());

elemento("resenha-apagar").addEventListener("click", async () => {
  const titulo = tituloDoRegistro(estadoResenha.tipo, estadoResenha.registro);
  if (!confirm(`Apagar a resenha de ${titulo}? Não dá para desfazer.`)) return;
  const salvo = await gravarResenha({ resenha: null, resenha_spoiler: false, resenha_em: null }, "Resenha apagada.");
  if (aindaAberto(salvo)) fecharResenha(true);
});

elemento("resenha-revelar").addEventListener("click", () => {
  estadoResenha.revelada = true;
  mostrarLeituraResenha();
  elemento("resenha-texto").focus();
});

elemento("resenha-cancelar").addEventListener("click", () => {
  if (!podeDescartar()) return;
  descartarRascunho(estadoResenha.tipo, estadoResenha.registro);
  if (temResenha(estadoResenha.registro)) mostrarLeituraResenha();
  else fecharResenha(true);
});

elemento("fechar-resenha").addEventListener("click", () => fecharResenha());

// Esc: pergunta antes de descartar um texto em edição.
elemento("dialogo-resenha").addEventListener("cancel", (evento) => {
  evento.preventDefault();
  fecharResenha();
});

// Clicar fora da caixa fecha (o clique precisa começar fora, como nos detalhes do Feed).
let inicioDoCliqueResenha = null;
elemento("dialogo-resenha").addEventListener("pointerdown", (evento) => { inicioDoCliqueResenha = evento.target; });
elemento("dialogo-resenha").addEventListener("click", (evento) => {
  const dialogo = evento.currentTarget;
  if (evento.target === dialogo && inicioDoCliqueResenha === dialogo) fecharResenha();
});

// ---------- Editar e excluir o registro (lápis da janela) ----------
// A edição muda só os dados digitados pela pessoa. A ligação com o TMDB (tmdb_id, gêneros e
// nota do TMDB) e a capa ficam como estão, e o status da série é calculado pelo próprio banco.
const IDS_DADOS = {
  filme: {
    titulo: "dados-titulo", nota: "dados-nota", data: "dados-data", genero: "dados-genero",
    minutos: "dados-minutos", lancamento: "dados-lancamento", plataforma: "dados-plataforma",
  },
  serie: {
    titulo: "dados-serie-titulo", temporada: "dados-serie-temporada", nota: "dados-serie-nota",
    inicio: "dados-serie-inicio", fim: "dados-serie-fim", genero: "dados-serie-genero",
    plataforma: "dados-serie-plataforma",
  },
};
// Lista branca: o UPDATE só leva estas colunas (mais a coluna do ano, que acompanha a data).
const COLUNAS_EDITAVEIS = {
  filme: ["titulo", "nota", "data_assistido", "genero", "minutos", "ano_lancamento", "plataforma"],
  serie: ["titulo", "temporada", "nota", "inicio", "fim", "genero", "plataforma"],
};
const COLUNA_ANO = { filme: "ano_assistido", serie: "ano_referencia" };
const TABELA = { filme: "filmes", serie: "series" };

function mensagemDados(texto) {
  elemento("dados-mensagem").textContent = texto;
}

// Registro do banco → texto de cada campo do formulário.
function valoresDoRegistro(tipo, registro) {
  const texto = (valor) => (valor === null || valor === undefined ? "" : String(valor));
  return tipo === "filme"
    ? {
      titulo: texto(registro.titulo), nota: texto(registro.nota), data: texto(registro.data_assistido),
      genero: texto(registro.genero), minutos: texto(registro.minutos),
      lancamento: texto(registro.ano_lancamento), plataforma: texto(registro.plataforma),
    }
    : {
      titulo: texto(registro.titulo), temporada: texto(registro.temporada), nota: texto(registro.nota),
      inicio: texto(registro.inicio), fim: texto(registro.fim), genero: texto(registro.genero),
      plataforma: texto(registro.plataforma),
    };
}

function lerCamposDados(tipo) {
  return Object.fromEntries(Object.entries(IDS_DADOS[tipo]).map(([chave, id]) => [chave, elemento(id).value]));
}

function dadosMudaram() {
  const { tipo, dados } = estadoResenha;
  return Boolean(dados) && JSON.stringify(lerCamposDados(tipo)) !== JSON.stringify(dados);
}

// Nota antiga fora do passo de 0,05 (por exemplo 7,18) não pode travar a edição de outro campo.
function passoDaNota(nota) {
  return Math.round(Number(nota ?? 0) * 100) % 5 === 0 ? "0.05" : "any";
}

function abrirEdicaoDados() {
  const { tipo, registro } = estadoResenha;
  const filme = tipo === "filme";
  // O grupo do outro tipo fica desabilitado: campo desabilitado não entra na validação do formulário
  // (um campo obrigatório escondido impediria o envio sem mostrar nada).
  elemento("dados-filme").hidden = !filme;
  elemento("dados-filme").disabled = !filme;
  elemento("dados-serie").hidden = filme;
  elemento("dados-serie").disabled = filme;

  const valores = valoresDoRegistro(tipo, registro);
  for (const [chave, id] of Object.entries(IDS_DADOS[tipo])) elemento(id).value = valores[chave];
  // Registro antigo sem nota, data ou início pode continuar sem: a edição não obriga a inventar.
  if (filme) {
    elemento("dados-nota").required = registro.nota !== null && registro.nota !== undefined;
    elemento("dados-data").required = Boolean(registro.data_assistido);
    elemento("dados-nota").step = passoDaNota(registro.nota);
  } else {
    elemento("dados-serie-inicio").required = Boolean(registro.inicio);
    elemento("dados-serie-nota").step = passoDaNota(registro.nota);
  }

  // Lido de volta depois de preencher: é com isto que "mudou alguma coisa?" compara.
  estadoResenha.dados = lerCamposDados(tipo);
  estadoResenha.modoAnterior = estadoResenha.modo;
  mensagemDados("");
  definirModoResenha("dados");
  elemento("dialogo-resenha").scrollTop = 0;
  const campo = elemento(IDS_DADOS[tipo].titulo);
  campo.focus();
  campo.setSelectionRange(campo.value.length, campo.value.length);
}

// Cancelar: volta ao modo de onde o lápis foi clicado, e o foco volta para o lápis.
function voltarParaResenha() {
  const { registro, modoAnterior } = estadoResenha;
  estadoResenha.dados = null;
  mensagemDados("");
  if (modoAnterior === "leitura" && temResenha(registro)) mostrarLeituraResenha();
  else editarResenha(true);
  elemento("editar-dados").focus();
}

// Compara o valor salvo com o novo ("" e null contam como vazio; números com 2 casas).
function mesmoValor(salvo, novo) {
  const vazio = (valor) => valor === null || valor === undefined || valor === "";
  if (vazio(salvo) || vazio(novo)) return vazio(salvo) && vazio(novo);
  if (typeof novo === "number") return Math.round(Number(salvo) * 100) === Math.round(novo * 100);
  return String(salvo) === String(novo);
}

// Só as colunas que mudaram: o UPDATE não sobrescreve o que outra parte do site gravou
// nesse meio-tempo (a capa encontrada agora, por exemplo) e "nada mudou" não chega ao banco.
function mudancasDoRegistro(tipo, registro, campos) {
  const mudou = {};
  for (const coluna of COLUNAS_EDITAVEIS[tipo]) {
    if (coluna in campos && !mesmoValor(registro[coluna], campos[coluna])) mudou[coluna] = campos[coluna];
  }
  const ano = COLUNA_ANO[tipo];
  if (Object.keys(mudou).length > 0 && campos[ano] !== undefined && Number(registro[ano]) !== campos[ano]) {
    mudou[ano] = campos[ano];
  }
  return mudou;
}

// Copia do banco só as colunas enviadas (e o status, que o banco recalcula). Copiar a linha
// inteira poderia trocar uma capa recém-encontrada pelo valor antigo.
function aplicarNaLista(registro, linha, colunas) {
  const copiar = (alvo) => {
    for (const coluna of colunas) if (coluna in linha) alvo[coluna] = linha[coluna];
    if ("status" in linha) alvo.status = linha.status;
  };
  copiar(registro);
  // A lista pode ter sido recarregada com a janela aberta: o objeto dela pode ser outro.
  for (const outro of estadoAno.registros) if (outro !== registro && outro.id === registro.id) copiar(outro);
}

// Chave da linha que recebe o foco se a do registro sair da lista: a seguinte, ou a anterior.
function chaveDoVizinho(tipo, registro) {
  const chaves = [...document.querySelectorAll("#lista-ano > li[data-capa]")].map((li) => li.dataset.capa);
  const posicao = chaves.indexOf(chaveCapa(tipo, registro));
  if (posicao === -1) return null;
  return chaves[posicao + 1] ?? chaves[posicao - 1] ?? null;
}

function preencherSugestoesDeNovo() {
  preencherSugestoes("genero", "generos");
  preencherSugestoes("plataforma", "plataformas");
}

// O registro saiu do ano aberto (mudou de ano ou foi excluído): refaz a lista de anos.
// Se o ano aberto ficou vazio, segue o registro para o ano novo (ou para o mais recente).
async function mudouDeAno(tipo, registro, anoNovo) {
  estadoAno.registros = estadoAno.registros.filter((r) => r.id !== registro.id);
  const erro = await lerAnos();
  if (erro) {
    abasCarregadas.delete("ano");
    explicarErro("Não consegui atualizar a lista de anos", erro, false);
    preencherFiltros();
    mostrarListaAno();
    return;
  }
  if (!estadoAno.anos[tipo].includes(estadoAno.ano)) estadoAno.ano = anoNovo;
  await trocarTipoAno(tipo);
}

// Erro do banco ao editar ou excluir, explicado dentro da janela (o aviso de baixo da página
// ficaria atrás do fundo escuro dela). O que foi digitado continua nos campos.
function falhaDeEdicao(texto, error) {
  if (ehFalhaDeConexao(error)) {
    mostrarPausado();
    mensagemDados("Sem resposta do banco de dados. Confira a internet ou se o projeto do Supabase está " +
      "pausado (o aviso aparece no topo da página ao fechar esta janela). O que você digitou continua aqui.");
    return;
  }
  const motivo = {
    "23514": "o banco recusou algum valor (confira a nota, as datas e os tamanhos)",
    "23505": "já existe um registro igual a este",
    "23502": "falta um campo obrigatório",
    "22003": "um número está fora do limite",
    "22007": "uma data é inválida",
    "22008": "uma data é inválida",
    "22P02": "um valor é inválido",
    "42501": "o banco não deu permissão (veja no README como liberar a edição)",
  }[error?.code];
  if (motivo) mensagemDados(`${texto}: ${motivo}.`);
  else mensagemDados(error?.message ? `${texto}: ${error.message}` : `${texto}.`);
}

async function salvarDados() {
  const { tipo, registro } = estadoResenha;
  if (!registro || estadoResenha.modo !== "dados") return;
  if (estadoResenha.salvando) {
    mensagemDados("Aguarde: salvando as alterações.");
    return;
  }
  mensagemDados("");

  const opcoes = tipo === "filme"
    ? { exigirNota: registro.nota !== null && registro.nota !== undefined, exigirData: Boolean(registro.data_assistido) }
    : { exigirInicio: Boolean(registro.inicio) };
  const lido = (tipo === "filme" ? camposDoFilme : camposDaSerie)(lerCamposDados(tipo), opcoes);
  if (lido.erro) {
    mensagemDados(lido.erro);
    elemento(IDS_DADOS[tipo][lido.campo]).focus();
    return;
  }
  const mudancas = mudancasDoRegistro(tipo, registro, lido.campos);
  if (Object.keys(mudancas).length === 0) {
    mensagemDados("Nenhuma alteração para salvar.");
    return;
  }

  // Calculados antes de a lista ser redesenhada.
  const vizinho = chaveDoVizinho(tipo, registro);
  const anoAntes = Number(registro[COLUNA_ANO[tipo]]);
  const statusAntes = registro.status;

  const resultado = await comDialogoOcupado(async () => {
    // select("*"): devolve o status recalculado pelo banco, e 0 linhas quer dizer que
    // o RLS não deixou alterar (o Supabase não dá erro nesse caso).
    const { data, error } = await banco.from(TABELA[tipo]).update(mudancas).eq("id", registro.id).select("*");
    if (error) {
      falhaDeEdicao("Não foi possível salvar", error);
      return null;
    }
    if (!data || data.length !== 1) {
      mensagemDados("O banco não alterou o registro: ou a regra de acesso (RLS) não permite editar, " +
        "ou ele não existe mais. Veja no README como liberar a edição no Supabase.");
      return null;
    }
    const linha = data[0];
    const anoDepois = Number(linha[COLUNA_ANO[tipo]]);
    aplicarNaLista(registro, linha, Object.keys(mudancas));
    // "ano", e não a aba do endereço: se a pessoa trocou de aba durante o salvamento, a aba
    // nova já carregou os dados antigos e precisa recarregar na próxima vez.
    marcarDesatualizado("ano");
    if ("genero" in mudancas || "plataforma" in mudancas) preencherSugestoesDeNovo();
    if (["titulo", "ano_lancamento", "temporada"].some((coluna) => coluna in mudancas) && !urlPoster(registro.poster)) {
      esquecerTentativaDeCapa(chaveCapa(tipo, registro));
    }
    // Object.is: NaN igual a NaN (registro antigo sem ano não conta como mudança de ano).
    if (!Object.is(anoDepois, anoAntes)) await mudouDeAno(tipo, registro, anoDepois);
    else {
      preencherFiltros();
      mostrarListaAno();
    }
    return { linha, anoDepois };
  });
  if (!resultado) return;

  const feminino = tipo === "serie";
  const partes = [`${tituloDoRegistro(tipo, registro)} foi ${feminino ? "atualizada" : "atualizado"}.`];
  if (!Object.is(resultado.anoDepois, anoAntes) && Number.isFinite(resultado.anoDepois)) {
    partes.push(`Agora está em ${resultado.anoDepois}.`);
  }
  // Só o valor "Em andamento" é conhecido: a regra do status é do banco, e não daqui.
  if (feminino && "status" in resultado.linha && resultado.linha.status !== statusAntes) {
    if (resultado.linha.status === "Em andamento") partes.push("Voltou para em andamento.");
    else if (statusAntes === "Em andamento") partes.push("Agora está concluída.");
  }
  if (aindaAberto(registro)) fecharResenha(true, vizinho);
  // Depois de fechar: com a janela aberta o aviso ficaria atrás do fundo escuro.
  avisar(partes.join(" "), 6000);
}

async function excluirRegistro() {
  const { tipo, registro } = estadoResenha;
  if (!registro || estadoResenha.salvando) return;
  const titulo = tituloDoRegistro(tipo, registro);
  const oQue = temResenha(registro) ? "O registro e a resenha serão apagados" : "O registro será apagado";
  if (!confirm(`Excluir ${titulo}? ${oQue}. Não dá para desfazer.`)) return;

  const vizinho = chaveDoVizinho(tipo, registro);
  const excluiu = await comDialogoOcupado(async () => {
    const { data, error } = await banco.from(TABELA[tipo]).delete().eq("id", registro.id).select("id");
    if (error) {
      falhaDeEdicao("Não foi possível excluir", error);
      return false;
    }
    // Como no UPDATE: 0 linhas = o RLS não deixou excluir (ou o registro já não existia).
    if (!data || data.length === 0) {
      mensagemDados("O banco não excluiu o registro: ou a regra de acesso (RLS) não permite excluir, " +
        "ou ele já não existe. Veja no README como liberar a exclusão no Supabase.");
      return false;
    }
    descartarRascunho(tipo, registro);
    marcarDesatualizado("ano");
    preencherSugestoesDeNovo();
    estadoAno.registros = estadoAno.registros.filter((r) => r.id !== registro.id);
    // O ano ficou vazio: ele sai do seletor.
    if (estadoAno.registros.length === 0) await mudouDeAno(tipo, registro, null);
    else {
      preencherFiltros();
      mostrarListaAno();
    }
    return true;
  });
  if (!excluiu) return;
  if (aindaAberto(registro)) fecharResenha(true, vizinho);
  avisar(`${titulo} foi ${tipo === "serie" ? "excluída" : "excluído"}.`, 6000);
}

elemento("editar-dados").addEventListener("click", () => {
  if (!estadoResenha.registro || estadoResenha.salvando || estadoResenha.modo === "dados") return;
  // Se o editor da resenha estava aberto, o texto fica guardado como rascunho.
  guardarRascunho();
  abrirEdicaoDados();
});

elemento("dados-cancelar").addEventListener("click", () => {
  if (estadoResenha.salvando || !podeDescartar()) return;
  voltarParaResenha();
});

elemento("form-dados").addEventListener("submit", (evento) => {
  evento.preventDefault();
  salvarDados();
});

elemento("dados-excluir").addEventListener("click", excluirRegistro);
// Uma mensagem antiga ("Nenhuma alteração", um erro) some assim que a pessoa mexe nos campos.
elemento("form-dados").addEventListener("input", () => mensagemDados(""));

// =====================================================================
// 12. Livros (recomendações por categoria e estante)
// A lista curada fica em livros-curados.js: cada livro foi conferido em fontes públicas
// (o link de cada fonte está no próprio item). "Base dos próximos lançamentos" vem da
// Edge Function "livros", que só mostra o livro quando ele é confirmado (ver README).
// =====================================================================
const CATEGORIAS_LIVROS = [
  { chave: "estudo", nome: "Estudo do cinema", descricao: "Teoria, linguagem, história e crítica de cinema." },
  { chave: "entretenimento", nome: "Entretenimento", descricao: "Leitura leve sobre cinema: curiosidades, histórias de Hollywood, cultura pop e guias de filmes." },
  { chave: "proximos", nome: "Base dos próximos lançamentos", descricao: "Livros que viraram filmes com estreia nos cinemas do Brasil nos próximos 6 meses." },
  { chave: "roteiro", nome: "Roteiro e técnica", descricao: "Roteiro, direção, fotografia e montagem." },
  { chave: "bastidores", nome: "Bastidores e biografias", descricao: "Memórias, making-of, biografias e entrevistas de cineastas." },
  { chave: "brasileiro", nome: "Cinema brasileiro", descricao: "História, crítica e cineastas do cinema nacional." },
  { chave: "adaptados", nome: "Clássicos adaptados", descricao: "Livros consagrados que viraram filmes conhecidos." },
];

const STATUS_LIVRO = { quero_ler: "Quero ler", lendo: "Lendo", lido: "Lido" };
// Mesmos domínios do img-src da Content Security Policy (index.html).
const HOSTS_CAPA_LIVRO = new Set(["covers.openlibrary.org", "books.google.com", "books.googleusercontent.com"]);
const NOMES_IDIOMA = { en: "inglês", fr: "francês", es: "espanhol", it: "italiano", de: "alemão" };

const estadoLivros = {
  categoria: "estudo",
  filtroEstante: "todos",
  // "fonte:fonte_id" → linha da tabela livros
  estante: new Map(),
  estanteCarregada: false,
  proximos: null,
  // pedido em andamento de "proximos" (dois cliques não fazem duas chamadas)
  pedidoProximos: null,
  // ISBN → endereço da capa (ou null), já procurados nesta visita
  capasIsbn: new Map(),
};

const curados = () => (typeof LIVROS_CURADOS !== "undefined" && Array.isArray(LIVROS_CURADOS) ? LIVROS_CURADOS : []);

function urlCapaLivro(valor) {
  return urlHttps(valor, HOSTS_CAPA_LIVRO);
}

function urlCapaOpenLibrary(idCapa) {
  return Number.isInteger(idCapa) && idCapa > 0 ? `https://covers.openlibrary.org/b/id/${idCapa}-M.jpg` : null;
}

// Página do livro na fonte de onde ele veio.
function linkDoLivro(fonte, id) {
  const seguro = /^[A-Za-z0-9_-]{1,40}$/.test(String(id ?? "")) ? id : null;
  if (!seguro) return null;
  if (fonte === "openlibrary") return `https://openlibrary.org/works/${seguro}`;
  if (fonte === "googlebooks") return `https://books.google.com/books?id=${seguro}`;
  // Livros sem obra na Open Library: a página do ISBN no Google Livros.
  if (fonte === "isbn") return `https://books.google.com/books?vid=ISBN${seguro}`;
  return null;
}

// Capa de livro: imagem só dos domínios permitidos. Se não carregar, vira um bloco neutro.
function criarCapaLivro(url, titulo) {
  const valida = urlCapaLivro(url);
  const vazio = () => {
    const bloco = criar("div", "poster poster-vazio capa-livro");
    bloco.setAttribute("aria-hidden", "true");
    return bloco;
  };
  if (!valida) return vazio();
  const imagem = criar("img", "poster capa-livro");
  imagem.src = valida;
  imagem.alt = `Capa de ${titulo}`;
  imagem.loading = "lazy";
  imagem.decoding = "async";
  imagem.referrerPolicy = "no-referrer";
  imagem.addEventListener("error", () => imagem.replaceWith(vazio()), { once: true });
  return imagem;
}

function chaveLivro(fonte, id) {
  return `${fonte}:${id}`;
}

// Identidade de um livro da lista curada: a obra na Open Library ou, sem ela, o ISBN.
function chaveDoCurado(livro) {
  if (livro.ol_obra) return { fonte: "openlibrary", fonte_id: livro.ol_obra };
  if (livro.edicao?.isbn) return { fonte: "isbn", fonte_id: livro.edicao.isbn };
  return null;
}

// A função tem prazo de 30 s para conferir os livros; aqui sobra folga para a resposta chegar.
const TEMPO_LIMITE_LIVROS = 75_000;

async function chamarLivros(secao, extras = {}) {
  let espera;
  const limite = new Promise((_, rejeitar) => {
    espera = setTimeout(() => rejeitar(Object.assign(new Error("tempo esgotado"), { tempoEsgotado: true })), TEMPO_LIMITE_LIVROS);
  });
  try {
    const { data, error } = await Promise.race([
      banco.functions.invoke("livros", { body: { secao, ...extras } }),
      limite,
    ]);
    if (error) throw error;
    return data;
  } finally {
    clearTimeout(espera);
  }
}

async function carregarLivros() {
  mostrarCategorias();
  // A estante vem antes: os livros que já estão nela aparecem marcados, sem o botão "Quero ler".
  await carregarEstante();
  await mostrarCategoria(estadoLivros.categoria);
}

// ---------- Categorias ----------
function mostrarCategorias() {
  elemento("categorias-livros").replaceChildren(...CATEGORIAS_LIVROS.map((categoria) => {
    const botao = criarBotao(categoria.nome, () => mostrarCategoria(categoria.chave), "");
    botao.dataset.categoria = categoria.chave;
    botao.setAttribute("aria-pressed", String(categoria.chave === estadoLivros.categoria));
    return botao;
  }));
}

async function mostrarCategoria(chave) {
  estadoLivros.categoria = chave;
  const categoria = CATEGORIAS_LIVROS.find((c) => c.chave === chave);
  for (const botao of document.querySelectorAll("#categorias-livros [data-categoria]")) {
    botao.setAttribute("aria-pressed", String(botao.dataset.categoria === chave));
  }
  elemento("descricao-categoria").textContent = categoria?.descricao ?? "";

  if (chave === "proximos") {
    await mostrarProximos();
    return;
  }

  const livros = curados().filter((livro) => livro.categoria === chave);
  const lista = elemento("lista-livros");
  lista.removeAttribute("aria-busy");
  elemento("nota-livros").textContent = livros.length
    ? "Cada livro foi conferido em fontes públicas na data indicada; os links estão em “Fontes”."
    : "";
  if (livros.length === 0) {
    lista.replaceChildren(criar("li", "vazio", curados().length === 0
      ? "A lista de livros recomendados não foi carregada. Confira se o arquivo livros-curados.js foi publicado junto com o site."
      : "Nenhum livro nesta categoria ainda."));
    return;
  }
  lista.replaceChildren(...livros.map(criarLivroCurado));
  completarCapasIsbn(livros);
}

function criarAcaoEstante(dados, rotuloTitulo) {
  if (!dados) return null;
  const linha = estadoLivros.estante.get(chaveLivro(dados.fonte, dados.fonte_id));
  if (linha) {
    const marca = criar("span", "selo-estante", `Na estante: ${STATUS_LIVRO[linha.status] ?? "Quero ler"}`);
    // Recebe o foco quando substitui o botão "Quero ler" que acabou de ser usado.
    marca.tabIndex = -1;
    marca.dataset.chaveEstante = chaveLivro(dados.fonte, dados.fonte_id);
    return marca;
  }
  const botao = criarBotao("Quero ler", () => adicionarNaEstante(dados, botao), "secundario botao-pequeno");
  botao.setAttribute("aria-label", `Pôr ${rotuloTitulo} na estante como “Quero ler”`);
  return botao;
}

// Capa de um livro curado: a da edição mostrada (pelo ISBN), se já foi encontrada; senão,
// a da obra na Open Library, que pode ser de outra edição (e é marcada assim).
function capaDoCurado(livro) {
  const daEdicao = livro.edicao?.isbn ? estadoLivros.capasIsbn.get(livro.edicao.isbn) : null;
  if (daEdicao) return { url: daEdicao, outraEdicao: false };
  const daObra = urlCapaOpenLibrary(livro.capa_ol);
  return { url: daObra, outraEdicao: Boolean(daObra && livro.edicao) };
}

function preencherCapaCurado(moldura, livro) {
  const { url, outraEdicao } = capaDoCurado(livro);
  const capa = criarCapaLivro(url, livro.titulo);
  if (outraEdicao && capa.tagName === "IMG") capa.alt = `Capa de outra edição de ${livro.titulo}`;
  moldura.replaceChildren(capa);
  if (outraEdicao) moldura.append(criar("span", "selo-capa-filme", "outra edição"));
  moldura.dataset.capa = url ?? "";
}

function criarLivroCurado(livro) {
  const item = criar("li", "livro");
  const moldura = criar("div", "livro-capa");
  preencherCapaCurado(moldura, livro);
  const capaInicial = capaDoCurado(livro).url;
  if (livro.edicao?.isbn) item.dataset.isbn = livro.edicao.isbn;

  const corpo = criar("div", "livro-texto");
  corpo.append(criar("h3", "livro-titulo", livro.titulo));
  if (livro.titulo_original) corpo.append(criar("p", "livro-original", `Título original: ${livro.titulo_original}`));
  if (livro.autores?.length) corpo.append(criar("p", "livro-autores", livro.autores.join(", ")));

  const detalhes = [
    livro.edicao?.editora && livro.edicao?.ano ? `${livro.edicao.editora}, ${livro.edicao.ano}` : livro.edicao?.editora,
    livro.ano_original && livro.ano_original !== livro.edicao?.ano ? `publicado em ${livro.ano_original}` : null,
    livro.idioma && livro.idioma !== "pt" ? `em ${NOMES_IDIOMA[livro.idioma] ?? livro.idioma}` : null,
  ].filter(Boolean);
  if (detalhes.length) corpo.append(criar("p", "livro-detalhe", detalhes.join(" · ")));
  if (livro.filme?.titulo) {
    corpo.append(criar("p", "livro-filme", `Filme: ${livro.filme.titulo}${livro.filme.ano ? ` (${livro.filme.ano})` : ""}`));
  }
  if (livro.sobre) corpo.append(criar("p", "livro-sobre", livro.sobre));

  const acoes = criar("div", "livro-acoes");
  const identidade = chaveDoCurado(livro);
  const acao = identidade && criarAcaoEstante({
    ...identidade,
    titulo: livro.titulo,
    autores: livro.autores ?? [],
    ano: livro.edicao?.ano ?? livro.ano_original ?? null,
    capa: capaInicial,
    categoria: livro.categoria,
  }, livro.titulo);
  if (acao) acoes.append(acao);

  const fontes = (livro.fontes ?? []).map((url) => urlHttps(url)).filter(Boolean);
  if (fontes.length) {
    const detalhesFontes = criar("details", "livro-fontes");
    detalhesFontes.append(criar("summary", "", `Fontes${livro.verificado_em ? ` (conferido em ${formatarData(livro.verificado_em)})` : ""}`));
    const listaFontes = criar("ul");
    for (const url of fontes) {
      const li = criar("li");
      li.append(criarLinkExterno(new URL(url).hostname.replace(/^www\./, ""), url));
      listaFontes.append(li);
    }
    detalhesFontes.append(listaFontes);
    acoes.append(detalhesFontes);
  }
  corpo.append(acoes);

  item.append(moldura, corpo);
  return item;
}

// Capas das edições brasileiras (por ISBN), pela função "livros". Sem a função publicada
// ou sem capa, fica a capa da obra na Open Library (de outra edição).
async function completarCapasIsbn(livros) {
  const faltam = [...new Set(livros.map((l) => l.edicao?.isbn).filter((isbn) => isbn && !estadoLivros.capasIsbn.has(isbn)))];
  if (faltam.length) {
    try {
      const capas = (await chamarLivros("capas", { isbns: faltam.slice(0, 60) }))?.capas ?? {};
      for (const isbn of faltam) estadoLivros.capasIsbn.set(isbn, urlCapaLivro(capas[isbn]) ?? null);
    } catch {
      // Sem resposta (rede, função não publicada): ficam as capas da obra, e a próxima
      // vez que a categoria abrir tenta de novo.
      return;
    }
  }
  for (const livro of livros) {
    const isbn = livro.edicao?.isbn;
    if (!isbn) continue;
    const item = document.querySelector(`#lista-livros [data-isbn="${CSS.escape(isbn)}"]`);
    const moldura = item?.querySelector(".livro-capa");
    if (!moldura) continue;
    if ((capaDoCurado(livro).url ?? "") !== moldura.dataset.capa) preencherCapaCurado(moldura, livro);
  }
}

// ---------- Base dos próximos lançamentos ----------
async function mostrarProximos() {
  const lista = elemento("lista-livros");
  elemento("nota-livros").textContent = "";
  if (!estadoLivros.proximos) {
    lista.setAttribute("aria-busy", "true");
    lista.replaceChildren(...Array.from({ length: 3 }, () => {
      const item = criar("li", "livro esqueleto");
      item.append(criar("span", "poster"), criar("span", "linha"));
      return item;
    }));
    try {
      estadoLivros.pedidoProximos ??= chamarLivros("proximos");
      estadoLivros.proximos = await estadoLivros.pedidoProximos;
    } catch (error) {
      if (estadoLivros.categoria !== "proximos" || estadoLivros.proximos) return;
      if (ehFalhaDeConexao(error)) mostrarPausado();
      const naoPublicada = error?.context?.status === 404;
      const falha = criar("li", "falha-feed");
      falha.append(
        criar("p", "", naoPublicada
          ? "A função “livros” ainda não foi publicada no Supabase. Veja o passo a passo no README."
          : error?.tempoEsgotado
            ? "A busca dos livros dos próximos lançamentos demorou demais. Tente de novo daqui a pouco."
            : "Não consegui carregar os livros dos próximos lançamentos agora."),
        criarBotao("Tentar de novo", () => mostrarCategoria("proximos"))
      );
      lista.replaceChildren(falha);
      lista.removeAttribute("aria-busy");
      return;
    } finally {
      estadoLivros.pedidoProximos = null;
    }
  }
  // Outra categoria foi escolhida enquanto esta carregava.
  if (estadoLivros.categoria !== "proximos") return;

  lista.removeAttribute("aria-busy");
  const itens = Array.isArray(estadoLivros.proximos?.proximos) ? estadoLivros.proximos.proximos : [];
  if (itens.length === 0) {
    lista.replaceChildren(criar("li", "vazio", "Nenhuma estreia baseada em livro encontrada para os próximos meses."));
    return;
  }
  // Os confirmados primeiro; a ordem de popularidade é mantida dentro de cada grupo.
  const ordenados = [...itens].sort((a, b) => Number(Boolean(b.livro)) - Number(Boolean(a.livro)));
  lista.replaceChildren(...ordenados.map(criarLivroProximo));
  elemento("nota-livros").textContent =
    "Filmes do TMDB marcados como baseados em livro. O título do livro só aparece quando é confirmado " +
    "pela Wikidata, pela Open Library (mesmo título e mesmo autor) ou por uma edição em português no " +
    "Google Books (título do filme e mesmo autor); senão, aparece “não confirmado”." +
    (estadoLivros.proximos?.parcial
      ? " As fontes de livros demoraram a responder agora, então alguns filmes ficaram sem conferir: volte mais tarde."
      : "");
}

const TEXTO_CONFIRMACAO = {
  wikidata: "Livro confirmado pela Wikidata",
  openlibrary: "Livro confirmado pela Open Library (mesmo título e autor)",
  googlebooks: "Livro confirmado pelo Google Books (edição em português com o título do filme e o mesmo autor)",
};

function criarLivroProximo(item) {
  const filme = item.filme ?? {};
  const livro = item.livro;
  const obra = livro?.obra ?? null;
  const edicao = item.edicao_pt ?? null;
  const autores = Array.isArray(item.autores) ? item.autores : [];
  const titulo = livro?.titulo ?? null;

  const li = criar("li", "livro livro-proximo");
  const moldura = criar("div", "livro-capa");
  const capaLivro = edicao?.capa || obra?.capa || null;
  if (urlCapaLivro(capaLivro)) {
    moldura.append(criarCapaLivro(capaLivro, titulo ?? edicao?.titulo ?? "livro"));
  } else {
    // Sem capa do livro, a capa do filme (marcada como tal).
    const poster = criarPoster(filme.poster, filme.titulo ?? "", "w185");
    if (poster.tagName === "IMG") poster.alt = `Capa do filme ${filme.titulo ?? ""}`;
    moldura.append(poster, criar("span", "selo-capa-filme", "capa do filme"));
  }

  const corpo = criar("div", "livro-texto");
  corpo.append(criar("h3", "livro-titulo", titulo ?? "Livro não confirmado"));
  if (livro?.titulo_original) corpo.append(criar("p", "livro-original", `Título original: ${livro.titulo_original}`));
  if (autores.length) corpo.append(criar("p", "livro-autores", autores.join(", ")));
  corpo.append(criar("p", "livro-detalhe", `Base: ${item.tipo ?? "livro"}`));

  const estreia = filme.estreia ? `estreia ${formatarDataCurta(filme.estreia)}` : "estreia em breve";
  corpo.append(criar("p", "livro-filme", `Filme: ${filme.titulo ?? "–"} · ${estreia}`));

  if (livro) {
    corpo.append(criar("p", "livro-confirmacao", TEXTO_CONFIRMACAO[livro.confirmado_por] ?? ""));
  } else {
    corpo.append(criar("p", "livro-confirmacao pendente",
      autores.length
        ? `O TMDB indica que o filme é baseado em obra de ${autores.join(", ")}, mas o título do livro não foi confirmado.`
        : "O TMDB indica que o filme é baseado em livro, mas o livro não foi confirmado."));
  }
  if (edicao?.titulo && edicao.titulo !== titulo) corpo.append(criar("p", "livro-edicao", `Edição em português: ${edicao.titulo}${edicao.ano ? ` (${edicao.ano})` : ""}`));

  const acoes = criar("div", "livro-acoes");
  // Para a estante: a edição em português, se houver; senão, a obra na Open Library.
  const paraEstante = edicao ?? obra;
  const acao = paraEstante && criarAcaoEstante({
    fonte: paraEstante.fonte,
    fonte_id: paraEstante.fonte_id,
    titulo: paraEstante.titulo,
    autores: paraEstante.autores ?? autores,
    ano: paraEstante.ano ?? null,
    capa: paraEstante.capa ?? null,
    categoria: "proximos",
  }, paraEstante.titulo);
  if (acao) acoes.append(acao);

  const paginaLivro = paraEstante ? linkDoLivro(paraEstante.fonte, paraEstante.fonte_id) : null;
  if (paginaLivro) acoes.append(criarLinkExterno(paraEstante.fonte === "googlebooks" ? "Ver no Google Books" : "Ver na Open Library", paginaLivro, "link-pequeno"));
  if (livro?.wikidata && /^Q\d+$/.test(livro.wikidata)) {
    acoes.append(criarLinkExterno("Ver na Wikidata", `https://www.wikidata.org/wiki/${livro.wikidata}`, "link-pequeno"));
  }
  if (Number.isInteger(filme.id)) {
    acoes.append(criarLinkExterno("Filme no TMDB", `https://www.themoviedb.org/movie/${filme.id}?language=pt-BR`, "link-pequeno"));
  }
  if (!livro && autores.length) {
    const busca = encodeURIComponent(`${autores[0]}`);
    acoes.append(criarLinkExterno("Procurar livros do autor", `https://openlibrary.org/search?author=${busca}`, "link-pequeno"));
  }
  corpo.append(acoes);

  li.append(moldura, corpo);
  return li;
}

// ---------- Estante ----------
async function carregarEstante() {
  const { data, error } = await banco
    .from("livros")
    .select("id, fonte, fonte_id, titulo, autores, ano, capa, categoria, status, nota, lido_em, criado_em")
    .order("criado_em", { ascending: false });

  const lista = elemento("estante");
  if (error) {
    estadoLivros.estanteCarregada = false;
    // Na próxima vez que a aba for aberta, a estante é lida de novo.
    abasCarregadas.delete("livros");
    if (ehFalhaDeConexao(error)) mostrarPausado();
    lista.replaceChildren(criar("li", "vazio", faltaColunaNova(error) || error.code === "42P01"
      ? "A estante ainda não foi ativada no banco. Rode o arquivo supabase/alteracoes-resenhas-livros.sql no Supabase (README)."
      : "Não consegui carregar a estante agora."));
    return;
  }
  estadoLivros.estante = new Map(data.map((linha) => [chaveLivro(linha.fonte, linha.fonte_id), linha]));
  estadoLivros.estanteCarregada = true;
  mostrarEstante();
}

function mostrarEstante() {
  const lista = elemento("estante");
  if (!estadoLivros.estanteCarregada) return;
  const filtro = estadoLivros.filtroEstante;
  const linhas = [...estadoLivros.estante.values()].filter((l) => filtro === "todos" || l.status === filtro);
  if (linhas.length === 0) {
    lista.replaceChildren(criar("li", "vazio", estadoLivros.estante.size === 0
      ? "Nenhum livro ainda. Use “Quero ler” nas recomendações ou busque abaixo."
      : "Nenhum livro com essa situação."));
    return;
  }
  lista.replaceChildren(...linhas.map(criarItemEstante));
}

function criarItemEstante(linha) {
  const chave = chaveLivro(linha.fonte, linha.fonte_id);
  const item = criar("li", "item-estante");
  item.dataset.chave = chave;
  const moldura = criar("div", "capa-linha");
  const capa = criarCapaLivro(linha.capa, linha.titulo);
  if (capa.tagName === "IMG") capa.alt = "";
  moldura.append(capa);

  const nome = criar("div", "nome");
  const pagina = linkDoLivro(linha.fonte, linha.fonte_id);
  nome.append(pagina ? criarLinkExterno(linha.titulo, pagina, "titulo-estante") : criar("span", "titulo-estante", linha.titulo));
  const detalhe = [linha.autores, linha.ano].filter(Boolean).join(" · ");
  if (detalhe) nome.append(criar("small", "", detalhe));

  const controles = criar("div", "controles-estante");
  const situacao = criar("select", "situacao-livro");
  situacao.setAttribute("aria-label", `Situação de ${linha.titulo}`);
  for (const [valor, rotulo] of Object.entries(STATUS_LIVRO)) {
    const opcao = criar("option", "", rotulo);
    opcao.value = valor;
    situacao.append(opcao);
  }
  situacao.value = linha.status;
  // A nota e a data de leitura ficam guardadas mesmo se a situação mudar: voltam ao marcar "Lido" de novo.
  situacao.addEventListener("change", () => atualizarLivro(linha, {
    status: situacao.value,
    ...(situacao.value === "lido" && !linha.lido_em ? { lido_em: hoje() } : {}),
  }));
  controles.append(situacao);

  if (linha.status === "lido") {
    const nota = criar("input", "nota-livro");
    nota.type = "number";
    nota.min = "0";
    nota.max = "10";
    nota.step = "0.05";
    nota.placeholder = "Nota";
    nota.value = linha.nota ?? "";
    nota.setAttribute("aria-label", `Nota de ${linha.titulo} (0 a 10)`);
    nota.addEventListener("change", () => {
      const valor = nota.value === "" ? null : Number(nota.value);
      if (valor !== null && !(valor >= 0 && valor <= 10)) {
        avisar("Informe uma nota de 0 a 10.");
        nota.value = linha.nota ?? "";
        return;
      }
      atualizarLivro(linha, { nota: valor === null ? null : Math.round(valor * 100) / 100 });
    });

    const data = criar("input", "data-livro");
    data.type = "date";
    data.max = hoje();
    data.value = linha.lido_em ?? "";
    data.setAttribute("aria-label", `Data em que terminou de ler ${linha.titulo}`);
    data.title = "Data em que terminou de ler";
    data.addEventListener("change", () => {
      if (data.value && data.value > hoje()) {
        avisar("A data de leitura não pode ser no futuro.");
        data.value = linha.lido_em ?? "";
        return;
      }
      atualizarLivro(linha, { lido_em: data.value || null });
    });
    controles.append(nota, data);
  }

  const remover = criarBotao("Remover", () => removerDaEstante(linha), "discreto");
  remover.setAttribute("aria-label", `Remover ${linha.titulo} da estante`);
  controles.append(remover);

  item.append(moldura, nome, controles);
  return item;
}

// Redesenha a estante e a categoria aberta (para atualizar os botões "Quero ler").
function atualizarTelasDeLivros() {
  mostrarEstante();
  if (estadoLivros.categoria === "proximos") {
    if (estadoLivros.proximos) mostrarProximos();
  } else {
    mostrarCategoria(estadoLivros.categoria);
  }
}

// Depois de redesenhar, o foco não pode cair no começo da página.
function focarNaEstante(chave) {
  const item = chave && document.querySelector(`#estante [data-chave="${CSS.escape(chave)}"] select`);
  if (item) item.focus();
  else elemento("t-estante").focus();
}

// Devolve true se o livro entrou na estante.
async function adicionarNaEstante(dados, botao) {
  if (!estadoLivros.estanteCarregada) {
    avisar("A estante não está disponível. Se o SQL dos livros ainda não foi rodado, veja o README.", 8000);
    return false;
  }
  const autores = (Array.isArray(dados.autores) ? dados.autores.join(", ") : String(dados.autores ?? "")).slice(0, 300);
  const novo = {
    fonte: dados.fonte,
    fonte_id: dados.fonte_id,
    titulo: String(dados.titulo ?? "").slice(0, 300),
    autores: autores || null,
    ano: Number.isInteger(dados.ano) && dados.ano >= 1000 && dados.ano <= 2100 ? dados.ano : null,
    capa: urlCapaLivro(dados.capa),
    categoria: dados.categoria ? String(dados.categoria).slice(0, 40) : null,
    status: "quero_ler",
  };
  if (!novo.titulo || !linkDoLivro(novo.fonte, novo.fonte_id)) {
    avisar("Este livro não tem identificação suficiente para entrar na estante.");
    return false;
  }

  if (botao) botao.disabled = true;
  const { data, error } = await banco.from("livros").insert(novo)
    .select("id, fonte, fonte_id, titulo, autores, ano, capa, categoria, status, nota, lido_em, criado_em").single();
  if (botao) botao.disabled = false;

  if (error) {
    if (error.code === "23505") avisar("Esse livro já está na estante.");
    else explicarErro("Não foi possível pôr o livro na estante", error);
    return false;
  }
  // O mais novo aparece primeiro.
  const chave = chaveLivro(data.fonte, data.fonte_id);
  estadoLivros.estante = new Map([[chave, data], ...estadoLivros.estante]);
  atualizarTelasDeLivros();
  // O botão "Quero ler" virou o selo "Na estante": o foco vai para o selo (ou para o livro na estante).
  const selo = document.querySelector(`#lista-livros [data-chave-estante="${CSS.escape(chave)}"]`);
  if (selo) selo.focus();
  else focarNaEstante(chave);
  avisar(`${data.titulo} entrou na estante.`);
  return true;
}

async function atualizarLivro(linha, mudancas) {
  const { error } = await banco.from("livros").update(mudancas).eq("id", linha.id);
  if (error) {
    explicarErro("Não foi possível atualizar o livro", error);
    mostrarEstante();
    return;
  }
  Object.assign(linha, mudancas);
  // Ao trocar a situação a linha muda (nota e data aparecem ou somem); o foco volta para ela
  // ou, se ela saiu do filtro escolhido, para o título da estante.
  atualizarTelasDeLivros();
  if ("status" in mudancas) focarNaEstante(chaveLivro(linha.fonte, linha.fonte_id));
}

async function removerDaEstante(linha) {
  if (!confirm(`Tirar ${linha.titulo} da estante? A nota e a data de leitura também serão apagadas.`)) return;
  const chave = chaveLivro(linha.fonte, linha.fonte_id);
  // O foco vai para o livro seguinte (ou o anterior) depois de remover.
  const itens = [...document.querySelectorAll("#estante .item-estante")];
  const posicao = itens.findIndex((item) => item.dataset.chave === chave);
  const vizinho = itens[posicao + 1] ?? itens[posicao - 1];

  const { error } = await banco.from("livros").delete().eq("id", linha.id);
  if (error) {
    explicarErro("Não foi possível remover", error);
    return;
  }
  estadoLivros.estante.delete(chave);
  atualizarTelasDeLivros();
  focarNaEstante(vizinho?.dataset.chave);
  avisar(`${linha.titulo} saiu da estante.`);
}

for (const botao of document.querySelectorAll("[data-estante]")) {
  botao.addEventListener("click", () => {
    estadoLivros.filtroEstante = botao.dataset.estante;
    for (const outro of document.querySelectorAll("[data-estante]")) {
      outro.setAttribute("aria-pressed", String(outro === botao));
    }
    mostrarEstante();
  });
}

// ---------- Busca para a estante ----------
let esperaBuscaLivro;
let ultimaBuscaLivro = 0;

async function buscarLivro() {
  const termo = elemento("busca-livro").value.trim();
  const caixa = elemento("resultados-livro");
  const minhaBusca = ++ultimaBuscaLivro;

  if (termo.length < 3) {
    caixa.replaceChildren();
    return;
  }

  caixa.replaceChildren(criar("p", "dica", "Buscando livros…"));
  let dados;
  try {
    dados = await chamarLivros("buscar", { termo });
  } catch (error) {
    if (minhaBusca !== ultimaBuscaLivro) return;
    caixa.replaceChildren();
    if (error?.context?.status === 404) avisar("A função “livros” ainda não foi publicada no Supabase (README).", 8000);
    else explicarErro("A busca de livros falhou", error, false);
    return;
  }
  if (minhaBusca !== ultimaBuscaLivro) return;

  const livros = Array.isArray(dados?.livros) ? dados.livros : [];
  if (livros.length === 0) {
    caixa.replaceChildren(criar("p", "dica", "Nenhum livro encontrado."));
    return;
  }
  const fonte = dados.fonte === "googlebooks" ? "Google Books" : "Open Library";
  caixa.replaceChildren(
    ...livros.map((livro) => {
      const botao = criarBotao("", () => {
        adicionarNaEstante({ ...livro, categoria: null }, botao).then((entrou) => {
          if (!entrou) return;
          elemento("busca-livro").value = "";
          caixa.replaceChildren();
        });
      }, "candidato candidato-livro");
      const capa = criarCapaLivro(livro.capa, livro.titulo);
      if (capa.tagName === "IMG") capa.alt = "";
      const idioma = livro.idioma && livro.idioma !== "pt" ? ` · ${NOMES_IDIOMA[livro.idioma] ?? livro.idioma}` : "";
      botao.append(capa, criar("span", "", [
        livro.titulo,
        livro.autores?.length ? `, de ${livro.autores.join(", ")}` : "",
        livro.ano ? ` (${livro.ano})` : "",
        idioma,
      ].join("")));
      botao.setAttribute("aria-label", `Pôr na estante: ${livro.titulo}${livro.autores?.length ? `, de ${livro.autores.join(", ")}` : ""}`);
      return botao;
    }),
    criar("p", "dica", `Resultados da ${fonte}. Clique num livro para pô-lo na estante como “Quero ler”.`)
  );
}

elemento("busca-livro").addEventListener("input", () => {
  clearTimeout(esperaBuscaLivro);
  esperaBuscaLivro = setTimeout(buscarLivro, 500);
});

// =====================================================================
// 13. Perfil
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
  elemento("perfil-avatar").textContent = inicialDoNome(estadoPerfil.nome);
  const descricao = elemento("perfil-descricao");
  descricao.textContent = estadoPerfil.descricao || "Sem descrição. Use “Editar perfil” para escrever uma.";
  mostrarContaNoMenu();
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
// 14. Login e saída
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
  emailUsuario = usuario.email ?? "";
  mostrarTelas(true);
  carregarNomeDoMenu();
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
// 15. Menu de configurações (perfil, tema e saída)
// =====================================================================
const botaoConfig = elemento("abrir-config");
const menuConfig = elemento("menu-config");

function abrirMenuConfig(abrir) {
  menuConfig.hidden = !abrir;
  botaoConfig.setAttribute("aria-expanded", String(abrir));
}

botaoConfig.addEventListener("click", () => abrirMenuConfig(menuConfig.hidden));

// Fecha ao clicar fora, ao apertar Esc ou quando o foco do teclado sai do menu.
document.addEventListener("click", (evento) => {
  if (!menuConfig.hidden && !menuConfig.contains(evento.target) && !botaoConfig.contains(evento.target)) {
    abrirMenuConfig(false);
  }
});

document.addEventListener("keydown", (evento) => {
  if (evento.key === "Escape" && !menuConfig.hidden) {
    abrirMenuConfig(false);
    botaoConfig.focus();
  }
});

menuConfig.addEventListener("focusout", (evento) => {
  const destino = evento.relatedTarget;
  if (destino && !menuConfig.contains(destino) && destino !== botaoConfig) abrirMenuConfig(false);
});

// Fecha também quando o Perfil já está aberto (aí o endereço não muda e o hashchange não acontece).
elemento("config-perfil").addEventListener("click", () => abrirMenuConfig(false));

function inicialDoNome(nome) {
  return (nome.trim()[0] ?? "?").toLocaleUpperCase("pt-BR");
}

function mostrarContaNoMenu() {
  elemento("config-nome").textContent = estadoPerfil.nome || "Meu perfil";
  elemento("config-avatar").textContent = inicialDoNome(estadoPerfil.nome || emailUsuario);
  elemento("config-email").textContent = emailUsuario;
}

// Só o nome, para o menu: o perfil completo carrega quando a aba Perfil é aberta.
async function carregarNomeDoMenu() {
  const { data, error } = await banco.from("perfil").select("nome").maybeSingle();
  if (!error && data?.nome && !estadoPerfil.nome) estadoPerfil.nome = data.nome;
  mostrarContaNoMenu();
}

// Tema: "claro", "escuro" ou "sistema" (segue o aparelho). O tema.js aplica a mesma regra
// antes de a página aparecer; aqui ela é aplicada de novo quando algo muda.
const temaEscuroNoAparelho = matchMedia("(prefers-color-scheme: dark)");

function preferenciaTema() {
  const salvo = localStorage.getItem("tema");
  return salvo === "claro" || salvo === "escuro" ? salvo : "sistema";
}

function aplicarTema() {
  const preferencia = preferenciaTema();
  const tema = preferencia === "sistema" ? (temaEscuroNoAparelho.matches ? "escuro" : "claro") : preferencia;
  const mudou = document.documentElement.dataset.tema !== tema;
  document.documentElement.dataset.tema = tema;
  for (const botao of document.querySelectorAll("[data-escolha-tema]")) {
    botao.setAttribute("aria-pressed", String(botao.dataset.escolhaTema === preferencia));
  }
  if (mudou) redesenharGraficos();
}

for (const botao of document.querySelectorAll("[data-escolha-tema]")) {
  botao.addEventListener("click", () => {
    if (botao.dataset.escolhaTema === "sistema") localStorage.removeItem("tema");
    else localStorage.setItem("tema", botao.dataset.escolhaTema);
    aplicarTema();
  });
}

temaEscuroNoAparelho.addEventListener("change", aplicarTema);
// Trocou o tema em outra aba do navegador: acompanha aqui também.
window.addEventListener("storage", (evento) => {
  if (evento.key === "tema" || evento.key === null) aplicarTema();
});

// =====================================================================
// 16. Início: verifica se já existe uma sessão aberta
// =====================================================================
async function iniciar() {
  aplicarTema();
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  elemento("data").value = hoje();
  elemento("serie-inicio").value = hoje();
  verificarServidor();

  const { data } = await banco.auth.getSession();
  if (data.session) entrarNoApp(data.session.user);
  else mostrarTelas(false);
}

iniciar();
