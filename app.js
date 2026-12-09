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
const ABAS = ["feed", "painel", "registrar", "ano", "perfil"];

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
  if (nome === "perfil") await carregarPerfil();
}

// Depois de salvar algo, as outras abas recarregam na próxima vez que forem abertas.
function marcarDesatualizado() {
  abasCarregadas.clear();
  abasCarregadas.add(abaDoEndereco());
}

window.addEventListener("hashchange", () => {
  if (elemento("tela-app").hidden) return;
  abrirMenuConfig(false);
  if (elemento("detalhe-filme").open) elemento("detalhe-filme").close();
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
  const valor = Number(campo.value);
  return Number.isInteger(valor) && valor > 0 ? valor : null;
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
    carregarSeriesEmAndamento(),
    preencherSugestoes("genero", "generos"),
    preencherSugestoes("plataforma", "plataformas"),
  ]);
});

// =====================================================================
// 10. Por ano (lista com filtros)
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

  // Filmes: "*" porque a capa antiga só é salva quando o registro tem a coluna id
  // (ver completarCapas); assim a lista funciona com ou sem ela.
  const consulta = estadoAno.tipo === "filme"
    ? banco.from("filmes")
      .select("*")
      .eq("ano_assistido", ano)
    : banco.from("series")
      .select("id, titulo, temporada, nota, inicio, fim, status, genero, plataforma, poster, tmdb_id")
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
    return linha;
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
// 11. Perfil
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
// 12. Login e saída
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
// 13. Menu de configurações (perfil, tema e saída)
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
// 14. Início: verifica se já existe uma sessão aberta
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
