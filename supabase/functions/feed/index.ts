// Setup type definitions for built-in Supabase Runtime APIs
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
// Edge Function "feed": monta a aba Feed do site. Só atende usuários logados.
//
// Corpo { secao: "filmes" } devolve três listas do TMDB, ordenadas por relevância
// (a popularidade do TMDB, que mede buscas, visitas, votos e listas da semana):
//   em_cartaz  filmes em exibição nos cinemas do Brasil
//   recentes   estrearam nos cinemas do Brasil nos últimos meses e já saíram de cartaz
//   em_breve   estreias nos cinemas do Brasil nos próximos meses
//
// Corpo { secao: "noticias" } devolve as notícias de cinema dos últimos dias, lidas do RSS
// de seis sites, cada uma com uma nota de relevância (ver calcularRelevancia).
//
// Corpo { secao: "artigo", link } devolve o texto de uma notícia, para ler dentro do site
// (ver obterArtigo). Só aceita links dos seis sites de notícias.
//
// O token do TMDB fica no secret TMDB_TOKEN (o mesmo da função "tmdb") e nunca vai para o navegador.
import { withSupabase } from 'npm:@supabase/server@1'
import { XMLParser } from 'npm:fast-xml-parser@4'
import { Readability } from 'npm:@mozilla/readability@0.6.0'
import { parseHTML } from 'npm:linkedom@0.18.12'

// =====================================================================
// Cache em memória
// Enquanto a função continua de pé, as respostas são reaproveitadas.
// Isso deixa o feed rápido e evita repetir chamadas ao TMDB e aos sites.
// =====================================================================
const cache = new Map<string, { expira: number; valor: Promise<unknown> }>()
const LIMITE_CACHE = 150

// Cada notícia lida vira uma entrada: o cache não pode crescer sem limite.
function abrirEspacoNoCache() {
  if (cache.size < LIMITE_CACHE) return
  const agora = Date.now()
  for (const [chave, guardado] of cache) {
    if (guardado.expira <= agora) cache.delete(chave)
  }
  // O Map guarda a ordem de inserção: as primeiras chaves são as mais antigas.
  for (const chave of cache.keys()) {
    if (cache.size < LIMITE_CACHE) break
    cache.delete(chave)
  }
}

function lembrar<T>(chave: string, minutos: number, gerar: () => Promise<T>): Promise<T> {
  const guardado = cache.get(chave)
  if (guardado && guardado.expira > Date.now()) return guardado.valor as Promise<T>

  abrirEspacoNoCache()
  const valor = gerar()
  cache.set(chave, { expira: Date.now() + minutos * 60_000, valor })
  // Erro não fica guardado: a próxima chamada tenta de novo.
  valor.catch(() => {
    if (cache.get(chave)?.valor === valor) cache.delete(chave)
  })
  return valor
}

// Executa no máximo `limite` tarefas ao mesmo tempo, para não sobrecarregar o TMDB.
async function emLotes<T, R>(itens: T[], limite: number, tarefa: (item: T) => Promise<R>): Promise<R[]> {
  const resultados: R[] = new Array(itens.length)
  let proximo = 0
  async function trabalhador() {
    while (proximo < itens.length) {
      const indice = proximo++
      resultados[indice] = await tarefa(itens[indice])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limite, itens.length) }, trabalhador))
  return resultados
}

// Data "AAAA-MM-DD" no fuso de Brasília, deslocada em dias a partir de hoje.
const formatoDataBrasil = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
})

function dataBrasil(dias = 0) {
  return formatoDataBrasil.format(new Date(Date.now() + dias * 86_400_000))
}

function limitar(texto: string, tamanho: number) {
  if (texto.length <= tamanho) return texto
  const corte = texto.slice(0, tamanho)
  const ultimoEspaco = corte.lastIndexOf(' ')
  return `${corte.slice(0, ultimoEspaco > tamanho * 0.6 ? ultimoEspaco : tamanho).replace(/[\s,;:.–-]+$/, '')}…`
}

// =====================================================================
// TMDB
// =====================================================================
const TMDB = 'https://api.themoviedb.org/3'
const TAMANHO_FILEIRA = 20

// Só aceita caminhos de imagem no formato do TMDB ("/abc123.jpg").
// O site monta a URL completa com o domínio fixo image.tmdb.org.
const CAMINHO_IMAGEM = /^\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/

function imagem(caminho?: string | null) {
  return typeof caminho === 'string' && CAMINHO_IMAGEM.test(caminho) ? caminho : null
}

async function tmdb(caminho: string, parametros: Record<string, string> = {}) {
  const url = new URL(TMDB + caminho)
  url.search = new URLSearchParams({ language: 'pt-BR', ...parametros }).toString()
  const resposta = await fetch(url, {
    headers: { Authorization: `Bearer ${Deno.env.get('TMDB_TOKEN')}` },
    signal: AbortSignal.timeout(8000),
  })
  if (!resposta.ok) throw new Error(`TMDB respondeu ${resposta.status} em ${caminho}`)
  return resposta.json()
}

// Junta as páginas de uma lista do TMDB, sem repetir filmes e sem filmes sem capa.
async function listar(caminho: string, parametros: Record<string, string>, paginas: number) {
  const respostas = await Promise.all(
    Array.from({ length: paginas }, (_, i) => tmdb(caminho, { ...parametros, page: String(i + 1) })),
  )
  const vistos = new Set<number>()
  const filmes: any[] = []
  for (const resposta of respostas) {
    for (const filme of resposta.results ?? []) {
      if (!Number.isInteger(filme.id) || vistos.has(filme.id) || !imagem(filme.poster_path)) continue
      vistos.add(filme.id)
      filmes.push(filme)
    }
  }
  return filmes.sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
}

// Tipos de lançamento do TMDB: 2 = cinema (limitado), 3 = cinema, 4 = digital.
function lancamentosNoBrasil(detalhes: any) {
  const brasil = (detalhes.release_dates?.results ?? []).find((r: any) => r.iso_3166_1 === 'BR')
  return (brasil?.release_dates ?? [])
    .map((r: any) => ({ tipo: r.type, data: String(r.release_date ?? '').slice(0, 10), classificacao: r.certification }))
    .filter((r: any) => /^\d{4}-\d{2}-\d{2}$/.test(r.data))
    .sort((a: any, b: any) => a.data.localeCompare(b.data))
}

// Estreia nos cinemas do Brasil. Prefere o lançamento comercial (tipo 3) ao limitado
// (festivais, pré-estreias). Com `aPartirDe`, pega a primeira estreia a partir dessa data.
function estreiaNoBrasil(lancamentos: any[], aPartirDe?: string) {
  const validos = (tipo: number) =>
    lancamentos.filter((l) => l.tipo === tipo && (!aPartirDe || l.data >= aPartirDe))
  return (validos(3)[0] ?? validos(2)[0])?.data ?? null
}

// Classificação indicativa brasileira: "L", "10", "12", "14", "16" ou "18".
function classificacaoNoBrasil(lancamentos: any[]) {
  const valor = lancamentos.map((l) => String(l.classificacao ?? '').trim().toUpperCase())
    .find((c) => /^(L|10|12|14|16|18)$/.test(c))
  return valor ?? null
}

function provedores(lista: any[] | undefined) {
  const vistos = new Set<string>()
  const resultado: { nome: string; logo: string | null }[] = []
  for (const p of lista ?? []) {
    const nome = String(p.provider_name ?? '').trim()
    if (!nome || vistos.has(nome)) continue
    vistos.add(nome)
    resultado.push({ nome: nome.slice(0, 60), logo: imagem(p.logo_path) })
  }
  return resultado.slice(0, 4)
}

// Onde assistir no Brasil (dados da JustWatch, repassados pelo TMDB).
function ondeAssistir(detalhes: any) {
  const brasil = detalhes['watch/providers']?.results?.BR
  if (!brasil) return null
  const assinatura = provedores(brasil.flatrate)
  const nomesAssinatura = new Set(assinatura.map((p) => p.nome))
  const aluguelOuCompra = provedores([...(brasil.rent ?? []), ...(brasil.buy ?? [])])
    .filter((p) => !nomesAssinatura.has(p.nome))
  if (assinatura.length === 0 && aluguelOuCompra.length === 0) return null
  return { assinatura, aluguel_ou_compra: aluguelOuCompra }
}

async function detalhes(id: number) {
  try {
    return await tmdb(`/movie/${id}`, { append_to_response: 'release_dates,watch/providers' })
  } catch (erro) {
    console.error(erro)
    return null
  }
}

function montarFilme(d: any, estreia: string | null, lancamentos: any[]) {
  const votos = Number(d.vote_count) || 0
  return {
    id: d.id,
    titulo: String(d.title ?? '').slice(0, 200),
    titulo_original: d.original_title && d.original_title !== d.title ? String(d.original_title).slice(0, 200) : null,
    ano: d.release_date ? Number(String(d.release_date).slice(0, 4)) : null,
    poster: imagem(d.poster_path),
    fundo: imagem(d.backdrop_path),
    sinopse: d.overview ? limitar(String(d.overview), 700) : null,
    generos: (d.genres ?? []).map((g: any) => String(g.name)).slice(0, 3),
    minutos: Number(d.runtime) || null,
    // Com poucos votos a média do TMDB não diz muito; nesse caso fica sem nota.
    nota_tmdb: votos >= 20 && d.vote_average ? Math.round(d.vote_average * 10) / 10 : null,
    estreia,
    classificacao: classificacaoNoBrasil(lancamentos),
    onde_assistir: ondeAssistir(d),
  }
}

function obterFilmes() {
  return lembrar('filmes', 180, async () => {
    const hoje = dataBrasil()
    const lancamentosRecentes = dataBrasil(-540) // descarta relançamentos de filmes antigos
    const cinemaNoBrasil = {
      region: 'BR', include_adult: 'false', include_video: 'false',
      sort_by: 'popularity.desc', with_release_type: '2|3',
    }

    const [cartaz, recentes, emBreve] = await Promise.all([
      listar('/movie/now_playing', { region: 'BR' }, 2),
      listar('/discover/movie', {
        ...cinemaNoBrasil, 'release_date.gte': dataBrasil(-180), 'release_date.lte': dataBrasil(-21),
      }, 2),
      listar('/discover/movie', {
        ...cinemaNoBrasil, 'release_date.gte': dataBrasil(1), 'release_date.lte': dataBrasil(180),
      }, 2),
    ])

    // A lista "em cartaz" do TMDB serve de referência para saber o que ainda está nos cinemas.
    const idsCartaz = new Set(cartaz.map((f) => f.id))
    const candidatos = {
      em_cartaz: cartaz.slice(0, TAMANHO_FILEIRA),
      recentes: recentes.filter((f) => !idsCartaz.has(f.id)).slice(0, TAMANHO_FILEIRA + 8),
      em_breve: emBreve.filter((f) => !idsCartaz.has(f.id)).slice(0, TAMANHO_FILEIRA + 8),
    }

    // Os detalhes trazem a data de estreia no Brasil, duração, classificação e onde assistir.
    const ids = [...new Set(Object.values(candidatos).flat().map((f) => f.id))]
    const todos = await emLotes(ids, 10, detalhes)
    const porId = new Map(todos.filter(Boolean).map((d: any) => [d.id, d]))

    const fileira = (lista: any[], escolher: (d: any, lancamentos: any[]) => string | null | false) => {
      const resultado = []
      for (const filme of lista) {
        const d = porId.get(filme.id)
        if (!d) continue
        const lancamentos = lancamentosNoBrasil(d)
        const estreia = escolher(d, lancamentos)
        if (estreia === false) continue
        resultado.push(montarFilme(d, estreia, lancamentos))
        if (resultado.length === TAMANHO_FILEIRA) break
      }
      return resultado
    }

    return {
      em_cartaz: fileira(candidatos.em_cartaz, (_, l) => estreiaNoBrasil(l)),
      // Estreou nos cinemas do Brasil entre 3 semanas e 6 meses atrás e não está mais em cartaz.
      recentes: fileira(candidatos.recentes, (d, l) => {
        const estreia = estreiaNoBrasil(l)
        if (!estreia || estreia < dataBrasil(-180) || estreia > dataBrasil(-21)) return false
        if (!d.release_date || d.release_date < lancamentosRecentes) return false
        return estreia
      }),
      // Estreia nos cinemas do Brasil depois de hoje.
      em_breve: fileira(candidatos.em_breve, (d, l) => {
        const estreia = estreiaNoBrasil(l, dataBrasil(1))
        if (!estreia) return false
        if (d.release_date && d.release_date < lancamentosRecentes) return false
        return estreia
      }),
      atualizado_em: new Date().toISOString(),
      hoje,
    }
  })
}

// Atores e diretores em alta no TMDB: notícias sobre eles ganham relevância.
function obterPessoas() {
  return lembrar('pessoas', 720, async () => {
    const resposta = await tmdb('/person/popular')
    return (resposta.results ?? [])
      .filter((p: any) => ['Acting', 'Directing'].includes(p.known_for_department))
      .map((p: any) => String(p.name ?? '').trim())
      .filter((nome: string) => nome.includes(' '))
      .slice(0, 30) as string[]
  })
}

// =====================================================================
// Notícias (RSS)
// =====================================================================
// `imagens`: domínios de onde o site aceita imagens dessa fonte. Precisam estar também no
// img-src da Content Security Policy do index.html. Imagens de outros domínios são ignoradas.
// `redimensionar`: os sites da PMC (Variety, Deadline) entregam a imagem menor com ?w=.
const FONTES = [
  { nome: 'g1', idioma: 'pt', url: 'https://g1.globo.com/rss/g1/pop-arte/cinema/', imagens: ['s2-g1.glbimg.com'] },
  { nome: 'CinePOP', idioma: 'pt', url: 'https://cinepop.com.br/feed/', imagens: [] },
  { nome: 'Cinema com Rapadura', idioma: 'pt', url: 'https://cinemacomrapadura.com.br/noticias/feed/', imagens: ['cinemacomrapadura.com.br'] },
  { nome: 'Variety', idioma: 'en', url: 'https://variety.com/v/film/feed/', imagens: ['variety.com'], redimensionar: true },
  { nome: 'Deadline', idioma: 'en', url: 'https://deadline.com/v/film/feed/', imagens: ['deadline.com'], redimensionar: true },
  { nome: 'The Hollywood Reporter', idioma: 'en', url: 'https://www.hollywoodreporter.com/c/movies/feed/', imagens: [] },
] as const

type Fonte = (typeof FONTES)[number]

const POR_FONTE = 15
const DIAS_NOTICIAS = 10
const TOTAL_NOTICIAS = 90 // 6 fontes × 15

const leitorXml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  processEntities: false, // as entidades são decodificadas uma única vez em decodificar()
  parseTagValue: false, // mantém "1917" como texto, e não como número
  parseAttributeValue: false,
  trimValues: true,
  isArray: (nome) => ['item', 'media:content', 'media:thumbnail', 'enclosure'].includes(nome),
})

const ENTIDADES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', middot: '·',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', atilde: 'ã', otilde: 'õ',
  acirc: 'â', ecirc: 'ê', ocirc: 'ô', agrave: 'à', ccedil: 'ç', uuml: 'ü',
}

function decodificar(texto: string) {
  return texto.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (original, codigo: string) => {
    if (codigo[0] === '#') {
      const numero = codigo[1] === 'x' || codigo[1] === 'X'
        ? parseInt(codigo.slice(2), 16)
        : parseInt(codigo.slice(1), 10)
      return numero > 0 && numero <= 0x10ffff ? String.fromCodePoint(numero) : ''
    }
    return ENTIDADES[codigo.toLowerCase()] ?? original
  })
}

// O leitor de XML devolve texto, objeto (quando a tag tem atributos) ou lista.
function texto(valor: unknown): string {
  if (typeof valor === 'string') return valor
  if (typeof valor === 'number') return String(valor)
  if (Array.isArray(valor)) return texto(valor[0])
  if (valor && typeof valor === 'object') return texto((valor as Record<string, unknown>)['#text'])
  return ''
}

// HTML → texto simples (o site mostra tudo com textContent, nunca como HTML).
function semHtml(html: string) {
  return decodificar(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]*>/g, ' '),
  ).replace(/\s+/g, ' ').trim()
}

function resumoDe(html: string) {
  const limpo = semHtml(html)
    // Rodapé automático do WordPress: "O post X apareceu primeiro em Y."
    .replace(/\s*(O post|The post)\s.*?(apareceu primeiro em|appeared first on)\s.*$/i, '')
    .replace(/\s*\[(…|\.\.\.)\]\s*$/, '…')
  return limpo ? limitar(limpo, 260) : null
}

function urlSegura(valor: string, hostsPermitidos?: readonly string[]) {
  try {
    const url = new URL(decodificar(valor.trim()))
    if (url.protocol !== 'https:') return null
    if (hostsPermitidos && !hostsPermitidos.includes(url.hostname)) return null
    return url
  } catch {
    return null
  }
}

function imagemDaNoticia(item: Record<string, any>, fonte: Fonte) {
  if (fonte.imagens.length === 0) return null

  const candidatas: string[] = []
  for (const midia of item['media:content'] ?? []) {
    if (!midia?.medium || midia.medium === 'image') candidatas.push(texto(midia.url))
  }
  for (const miniatura of item['media:thumbnail'] ?? []) candidatas.push(texto(miniatura?.url))
  for (const anexo of item.enclosure ?? []) {
    if (String(anexo?.type ?? '').startsWith('image/')) candidatas.push(texto(anexo.url))
  }
  for (const html of [texto(item.description), texto(item['content:encoded'])]) {
    for (const achado of html.matchAll(/<img\b[^>]*?\bsrc=["']([^"']+)["']/gi)) candidatas.push(achado[1])
  }

  for (const candidata of candidatas) {
    const url = urlSegura(candidata, fonte.imagens)
    if (!url) continue
    if ('redimensionar' in fonte && fonte.redimensionar) {
      url.search = ''
      url.searchParams.set('w', '480')
    }
    return url.href
  }
  return null
}

function montarNoticia(item: Record<string, any>, fonte: Fonte) {
  const titulo = semHtml(texto(item.title))
  const link = urlSegura(texto(item.link))
  const data = Date.parse(texto(item.pubDate))
  if (!titulo || !link || !Number.isFinite(data)) return null

  // O g1 põe o resumo em atom:subtitle e só a foto na descrição.
  const resumo = resumoDe(texto(item['atom:subtitle']) || texto(item.description) || texto(item['content:encoded']))

  return {
    titulo: limitar(titulo, 300),
    link: link.href,
    fonte: fonte.nome,
    idioma: fonte.idioma,
    data: new Date(data).toISOString(),
    resumo,
    imagem: imagemDaNoticia(item, fonte),
  }
}

type Noticia = NonNullable<ReturnType<typeof montarNoticia>>

// Alguns sites (g1, Cinema com Rapadura) mandam o texto completo no RSS. Ele fica guardado
// aqui, só no servidor, como reserva para quando a página da notícia não puder ser lida.
const MINIMO_TEXTO_COMPLETO = 1500
let textoCompletoDoRss = new Map<string, string>()

function guardarTextoCompleto(item: Record<string, any>, noticia: Noticia, destino: Map<string, string>) {
  const html = [texto(item['content:encoded']), texto(item.description)]
    .sort((a, b) => b.length - a.length)[0]
  if (semHtml(html).length >= MINIMO_TEXTO_COMPLETO) destino.set(noticia.link, html)
}

async function lerFonte(fonte: Fonte, textos: Map<string, string>): Promise<Noticia[]> {
  const resposta = await fetch(fonte.url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; leitor de RSS)',
      Accept: 'application/rss+xml, application/xml;q=0.9, */*;q=0.8',
    },
    signal: AbortSignal.timeout(7000),
  })
  if (!resposta.ok) throw new Error(`${fonte.nome} respondeu ${resposta.status}`)
  const xml = await resposta.text()
  if (xml.length > 5_000_000) throw new Error(`${fonte.nome}: feed grande demais`)

  const itens: Record<string, any>[] = leitorXml.parse(xml)?.rss?.channel?.item ?? []
  const maisAntiga = Date.now() - DIAS_NOTICIAS * 86_400_000
  const futuro = Date.now() + 3_600_000

  const noticias = itens
    .map((item) => ({ item, noticia: montarNoticia(item, fonte) }))
    .filter((par): par is { item: Record<string, any>; noticia: Noticia } => {
      if (!par.noticia) return false
      const quando = Date.parse(par.noticia.data)
      return quando >= maisAntiga && quando <= futuro
    })
    .sort((a, b) => b.noticia.data.localeCompare(a.noticia.data))
    .slice(0, POR_FONTE)

  for (const { item, noticia } of noticias) guardarTextoCompleto(item, noticia, textos)
  return noticias.map(({ noticia }) => noticia)
}

// ---------------------------------------------------------------------
// Relevância das notícias
// Notícia não tem "popularidade" pública, então a nota combina dois sinais:
//  1. Frescor: cai pela metade a cada 30 horas.
//  2. Assunto em alta: a notícia cita um filme das listas do feed (em cartaz,
//     recentes, em breve) ou um ator/diretor em alta no TMDB. Quanto mais alto
//     o filme na lista, maior o bônus.
// ---------------------------------------------------------------------
type Termo = { rotulo: string; busca: RegExp; peso: number }

function normalizar(texto: string) {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

function escaparRegex(texto: string) {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// Evita falsos positivos: título de uma palavra só conta se for longo
// (ex.: "Superman"), porque títulos como "Mãe" ou "Família" aparecem em qualquer texto.
function termoUtil(nome: string) {
  const palavras = nome.trim().split(/\s+/)
  return palavras.length >= 2 ? nome.length >= 6 : nome.length >= 8
}

function criarTermo(rotulo: string, nome: string, peso: number): Termo | null {
  if (!termoUtil(nome)) return null
  const busca = new RegExp(`(^|[^\\p{L}\\p{N}])${escaparRegex(normalizar(nome))}($|[^\\p{L}\\p{N}])`, 'u')
  return { rotulo, busca, peso }
}

function montarTermos(filmes: any | null, pessoas: string[]) {
  const termos: Termo[] = []
  if (filmes) {
    const listas: [any[], number][] = [[filmes.em_cartaz, 1], [filmes.em_breve, 0.9], [filmes.recentes, 0.7]]
    for (const [lista, pesoLista] of listas) {
      lista.forEach((filme: any, posicao: number) => {
        const peso = pesoLista * (1 - posicao / (TAMANHO_FILEIRA * 2))
        for (const nome of [filme.titulo, filme.titulo_original]) {
          const termo = nome && criarTermo(filme.titulo, nome, peso)
          if (termo) termos.push(termo)
        }
      })
    }
  }
  pessoas.forEach((nome, posicao) => {
    const termo = criarTermo(nome, nome, 0.6 * (1 - posicao / 60))
    if (termo) termos.push(termo)
  })
  return termos
}

function calcularRelevancia(noticia: Noticia, termos: Termo[], agora: number) {
  const conteudo = normalizar(`${noticia.titulo} ${noticia.resumo ?? ''}`)
  const sobre = new Map<string, number>()
  for (const termo of termos) {
    if (!termo.busca.test(conteudo)) continue
    sobre.set(termo.rotulo, Math.max(sobre.get(termo.rotulo) ?? 0, termo.peso))
  }
  const bonus = Math.min(1.5, [...sobre.values()].reduce((a, b) => a + b, 0))
  const horas = Math.max(0, (agora - Date.parse(noticia.data)) / 3_600_000)
  const frescor = Math.pow(0.5, horas / 30)
  return {
    relevancia: Math.round(frescor * (1 + bonus) * 10_000) / 10_000,
    sobre: [...sobre.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([rotulo]) => rotulo),
  }
}

function obterNoticias() {
  return lembrar('noticias', 15, async () => {
    const textos = new Map<string, string>()
    const [leituras, filmes, pessoas] = await Promise.all([
      Promise.allSettled(FONTES.map((fonte) => lerFonte(fonte, textos))),
      obterFilmes().catch((erro) => { console.error(erro); return null }),
      obterPessoas().catch((erro) => { console.error(erro); return [] as string[] }),
    ])

    const fontes = FONTES.map((fonte, i) => {
      const leitura = leituras[i]
      if (leitura.status === 'rejected') console.error(leitura.reason)
      return { nome: fonte.nome, idioma: fonte.idioma, ok: leitura.status === 'fulfilled' }
    })
    if (fontes.every((f) => !f.ok)) throw new Error('Nenhuma fonte de notícias respondeu.')

    const termos = montarTermos(filmes, pessoas)
    const agora = Date.now()
    const vistos = new Set<string>()
    const noticias = []

    for (const leitura of leituras) {
      if (leitura.status !== 'fulfilled') continue
      for (const noticia of leitura.value) {
        // A mesma notícia às vezes aparece duas vezes no feed (ou em duas categorias).
        const chave = normalizar(noticia.titulo)
        if (vistos.has(noticia.link) || vistos.has(chave)) continue
        vistos.add(noticia.link)
        vistos.add(chave)
        noticias.push({ ...noticia, ...calcularRelevancia(noticia, termos, agora) })
      }
    }

    noticias.sort((a, b) => b.relevancia - a.relevancia)
    textoCompletoDoRss = textos
    return { noticias: noticias.slice(0, TOTAL_NOTICIAS), fontes, atualizado_em: new Date().toISOString() }
  })
}

// =====================================================================
// Ler uma notícia dentro do site
// A página da notícia é baixada aqui e passa pelo Readability (o mesmo "modo leitura"
// do Firefox), que separa o texto do resto da página (menus, anúncios, comentários).
// O site recebe só texto puro, em blocos, e o mostra com textContent.
// Se a página não puder ser lida, usa o texto completo do RSS, quando o site o envia.
// =====================================================================
const HOSTS_DAS_FONTES = new Set(FONTES.map((fonte) => new URL(fonte.url).hostname))
const TAMANHO_MAXIMO_PAGINA = 6_000_000
const MAXIMO_BLOCOS = 300
const MAXIMO_CARACTERES = 40_000

type Bloco = { tipo: 'paragrafo' | 'titulo' | 'item' | 'citacao'; texto: string }

class PedidoInvalido extends Error {}

async function lerComLimite(resposta: Response, limite: number) {
  const declarado = Number(resposta.headers.get('content-length'))
  if (declarado > limite) throw new Error('Página grande demais')
  const leitor = resposta.body?.getReader()
  if (!leitor) return ''
  const partes: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await leitor.read()
    if (done) break
    total += value.length
    if (total > limite) {
      await leitor.cancel()
      throw new Error('Página grande demais')
    }
    partes.push(value)
  }
  const tudo = new Uint8Array(total)
  let posicao = 0
  for (const parte of partes) {
    tudo.set(parte, posicao)
    posicao += parte.length
  }
  return new TextDecoder().decode(tudo)
}

// Segue redirecionamentos à mão, só para os mesmos sites (nunca para outro endereço).
async function baixarPagina(url: URL) {
  let atual = url
  for (let saltos = 0; saltos < 4; saltos++) {
    const resposta = await fetch(atual, {
      redirect: 'manual',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; leitor de notícias)',
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
        'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
      },
      signal: AbortSignal.timeout(8000),
    })
    if (resposta.status >= 300 && resposta.status < 400) {
      await resposta.body?.cancel()
      const destino = resposta.headers.get('location')
      const proximo = destino ? urlSegura(new URL(destino, atual).href) : null
      if (!proximo || !HOSTS_DAS_FONTES.has(proximo.hostname)) throw new Error(`Redirecionamento recusado em ${atual.href}`)
      atual = proximo
      continue
    }
    if (!resposta.ok) {
      await resposta.body?.cancel()
      throw new Error(`${atual.hostname} respondeu ${resposta.status}`)
    }
    if (!(resposta.headers.get('content-type') ?? '').includes('html')) {
      await resposta.body?.cancel()
      throw new Error(`${atual.href} não é uma página`)
    }
    return await lerComLimite(resposta, TAMANHO_MAXIMO_PAGINA)
  }
  throw new Error(`Redirecionamentos demais em ${url.href}`)
}

// Chamadas para outras matérias e convites que não fazem parte do texto.
const CHAMADA = /^(leia (também|mais)|saiba mais|veja (também|mais)|assista( também)?|related|read more|more from|sign up|subscribe|click here)\b/i
// Rótulos soltos de caixas do site ("Confira:" antecede um vídeo, que não aparece no leitor).
const ROTULO_SOLTO = /^(confira|assista|veja|watch|thr newsletters|newsletters?|mais do g1|adicionar|adicione o g1 .*)[:.!]?$/i

// O g1 marca o corpo da matéria com classes próprias. Recortar por elas evita legendas de foto
// e as listas "Mais do G1" do fim da página, que o Readability mantém.
const CORPO_POR_SITE: Record<string, string> = {
  'g1.globo.com': '.content-text__container, .content-intertitle, .content-unordered-list',
}

function limparTexto(valor: string) {
  return valor
    .replace(/[ \t\r\f\v ]+/g, ' ')
    .split('\n').map((linha) => linha.trim()).filter(Boolean).join('\n')
}

// HTML do texto → blocos de texto puro. <br> vira quebra de linha (listas de indicados, por exemplo).
// O linkedom não traz os tipos do DOM para o Deno: o "any" evita erros que seriam só de tipagem.
type Texto = { blocos: Bloco[]; cortado: boolean }

function blocosDoHtml(html: string): Texto {
  const { document }: any = parseHTML(`<!doctype html><html><body>${html.replace(/<br\s*\/?>/gi, '\n')}</body></html>`)
  for (const lixo of document.querySelectorAll('script, style, noscript, figure, figcaption, iframe, form, button, aside, nav')) {
    lixo.remove()
  }

  const blocos: Bloco[] = []
  let cortado = false
  let caracteres = 0
  const adicionar = (tipo: Bloco['tipo'], bruto: string) => {
    const textoLimpo = limparTexto(bruto)
    if (!textoLimpo || ROTULO_SOLTO.test(textoLimpo)) return
    if (textoLimpo.length < 140 && CHAMADA.test(textoLimpo)) return
    if (blocos.length >= MAXIMO_BLOCOS || caracteres >= MAXIMO_CARACTERES) {
      cortado = true
      return
    }
    blocos.push({ tipo, texto: textoLimpo.slice(0, 4000) })
    caracteres += textoLimpo.length
  }

  // h5 e h6 ficam de fora: os sites os usam para créditos ("Imagens: divulgação").
  const elementos = document.querySelectorAll('p, h2, h3, h4, li, blockquote')
  for (const el of elementos) {
    // Um parágrafo dentro de um item de lista ou de uma citação já entra no texto deles.
    if (el.parentElement?.closest('li, blockquote')) continue
    const nome = el.tagName.toLowerCase()
    const classe = String(el.getAttribute('class') ?? '')
    if (nome === 'blockquote' && /twitter|instagram|tiktok/i.test(classe)) continue
    const conteudo = String(el.textContent ?? '')
    // Linha curta que é quase toda um link: chamada para outra matéria ("ESNOBADOS: …").
    const emLinks = [...el.querySelectorAll('a')].reduce((total: number, a: any) => total + String(a.textContent ?? '').trim().length, 0)
    const tamanho = conteudo.trim().length
    if (tamanho > 0 && tamanho < 220 && emLinks / tamanho >= 0.6) continue
    const tipo: Bloco['tipo'] = nome === 'li' ? 'item' : nome === 'blockquote' ? 'citacao' : nome === 'p' ? 'paragrafo' : 'titulo'
    adicionar(tipo, conteudo)
  }

  // Texto sem parágrafos marcados (o RSS do g1): cada linha vira um parágrafo.
  // Quando ele começa com uma foto, as linhas curtas logo depois são a legenda e o crédito.
  if (elementos.length === 0) {
    const linhas = String(document.body?.textContent ?? '').split('\n').map((linha) => linha.trim()).filter(Boolean)
    let inicio = 0
    if (/^\s*<img\b/i.test(html)) {
      while (inicio < linhas.length && inicio < 3 && linhas[inicio].length < 80) inicio++
    }
    for (const linha of linhas.slice(inicio)) adicionar('paragrafo', linha)
  }
  return { blocos, cortado }
}

function extrairDaPagina(html: string, host: string) {
  // Scripts e estilos não fazem parte do texto e só deixariam a leitura mais lenta.
  const semScripts = html.replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, '')
  const { document }: any = parseHTML(semScripts)

  const seletor = CORPO_POR_SITE[host]
  if (seletor) {
    const partes = [...document.querySelectorAll(seletor)]
    if (partes.length >= 2) return blocosDoHtml(partes.map((parte: any) => parte.outerHTML).join('\n'))
  }

  const artigo = new Readability(document, { charThreshold: 300 }).parse()
  return artigo?.content ? blocosDoHtml(artigo.content) : { blocos: [], cortado: false }
}

function obterArtigo(link: unknown) {
  const url = typeof link === 'string' ? urlSegura(link) : null
  if (!url || !HOSTS_DAS_FONTES.has(url.hostname)) throw new PedidoInvalido('Link fora das fontes do feed.')

  return lembrar(`artigo ${url.href}`, 360, async () => {
    let texto: Texto = { blocos: [], cortado: false }
    try {
      texto = extrairDaPagina(await baixarPagina(url), url.hostname)
    } catch (erro) {
      console.error(erro)
    }
    let origem = 'pagina'
    const reserva = textoCompletoDoRss.get(url.href)
    if (texto.blocos.length < 2 && reserva) {
      texto = blocosDoHtml(reserva)
      origem = 'rss'
    }
    if (texto.blocos.length === 0) throw new Error(`Sem texto para ${url.href}`)
    // "cortado": o texto passou do limite e o restante só pode ser lido no site.
    return { ...texto, origem }
  })
}

// =====================================================================
// Entrada
// =====================================================================
export default {
  fetch: withSupabase({ auth: 'user' }, async (req) => {
    let corpo: any
    try {
      corpo = await req.json()
    } catch {
      return Response.json({ erro: 'Corpo inválido.' }, { status: 400 })
    }

    try {
      if (corpo?.secao === 'filmes') return Response.json(await obterFilmes())
      if (corpo?.secao === 'noticias') return Response.json(await obterNoticias())
      if (corpo?.secao === 'artigo') return Response.json(await obterArtigo(corpo.link))
      return Response.json({ erro: 'Envie secao: "filmes", "noticias" ou "artigo".' }, { status: 400 })
    } catch (erro) {
      if (erro instanceof PedidoInvalido) return Response.json({ erro: erro.message }, { status: 400 })
      // O detalhe vai só para o log da função; o site recebe uma mensagem genérica.
      console.error(erro)
      return Response.json({ erro: 'Falha ao montar o feed.' }, { status: 502 })
    }
  }),
}
