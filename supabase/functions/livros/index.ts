// Setup type definitions for built-in Supabase Runtime APIs
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
// Edge Function "livros": livros sobre cinema para a aba Livros. Só atende usuários logados.
//
// Corpo { secao: "buscar", termo } procura livros pelo título ou autor.
//   Usa o Google Books quando o secret GOOGLE_BOOKS_KEY existe; sem ele (ou se o Google
//   falhar), usa a Open Library. Os livros em português vêm primeiro.
//
// Corpo { secao: "proximos" } devolve os livros que são a base das próximas estreias nos
// cinemas do Brasil. Nada é adivinhado: o livro só aparece quando é confirmado por
//   1) Wikidata: o filme (pelo id do TMDB, propriedade P4947) aponta para a obra em que se
//      baseia (P144), e a obra tem autor (P50) e título. Se o filme aponta para mais de uma
//      obra, vale a que tem o mesmo título do filme; se nenhuma (ou mais de uma) tiver,
//      a Wikidata não confirma; ou
//   2) TMDB + Open Library: o TMDB diz quem é o autor do livro (equipe com cargo "Novel",
//      "Book", "Author", "Short Story" ou "Graphic Novel") e a Open Library tem um livro
//      desse autor com exatamente o mesmo título original do filme; ou
//   3) TMDB + Google Books: há uma edição em português com o título brasileiro do filme
//      e o mesmo autor.
//   Sem confirmação, o filme aparece com o autor (se o TMDB souber) e "livro não confirmado".
//   A busca tem um prazo total: o que não deu tempo de conferir volta sem confirmação e a
//   resposta fica guardada por menos tempo.
//
// Corpo { secao: "capas", isbns } devolve a capa de cada ISBN (edições brasileiras da
//   lista curada), quando o Google Books ou a Open Library tiverem.
//
// Os tokens ficam nos secrets TMDB_TOKEN (o mesmo das outras funções) e GOOGLE_BOOKS_KEY
// (opcional) e nunca vão para o navegador. As consultas levam só o termo digitado ou ids
// públicos de filmes: nenhum dado pessoal sai daqui.
import { withSupabase } from 'npm:@supabase/server@1'

// =====================================================================
// Utilidades
// =====================================================================
// A Open Library e a Wikidata pedem que cada aplicativo se identifique.
const AGENTE = 'RegistroFilmes/1.0 (site pessoal; poucas consultas, com cache)'

class PedidoInvalido extends Error {}

const cache = new Map<string, { expira: number; valor: Promise<unknown> }>()
const LIMITE_CACHE = 200

// "duracao", se dada, recalcula o tempo de guarda pelo resultado (resposta parcial dura menos).
function lembrar<T>(
  chave: string,
  minutos: number,
  gerar: () => Promise<T>,
  duracao?: (valor: T) => number,
): Promise<T> {
  const guardado = cache.get(chave)
  if (guardado && guardado.expira > Date.now()) return guardado.valor as Promise<T>
  if (cache.size >= LIMITE_CACHE) {
    // O Map guarda a ordem de inserção: as primeiras chaves são as mais antigas.
    for (const antiga of cache.keys()) {
      cache.delete(antiga)
      if (cache.size < LIMITE_CACHE * 0.8) break
    }
  }
  const valor = gerar()
  const guardado2 = { expira: Date.now() + minutos * 60_000, valor: valor as Promise<unknown> }
  cache.set(chave, guardado2)
  valor.then(
    (resultado) => {
      if (duracao) guardado2.expira = Date.now() + duracao(resultado) * 60_000
    },
    // Erro não fica guardado: a próxima chamada tenta de novo.
    () => {
      if (cache.get(chave)?.valor === valor) cache.delete(chave)
    },
  )
  return valor
}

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

async function buscarJson(url: URL | string, cabecalhos: Record<string, string> = {}, segundos = 8) {
  const resposta = await fetch(url, {
    headers: { 'User-Agent': AGENTE, Accept: 'application/json', ...cabecalhos },
    signal: AbortSignal.timeout(segundos * 1000),
  })
  if (!resposta.ok) throw new Error(`${new URL(url).hostname} respondeu ${resposta.status}`)
  return resposta.json()
}

// "O Poderoso Chefão!" → "o poderoso chefao"
function normalizar(texto: string) {
  return String(texto ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

// Texto curto e limpo: sem caracteres de controle e com tamanho máximo.
function texto(valor: unknown, tamanho: number): string | null {
  if (typeof valor !== 'string') return null
  const limpo = valor.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  return limpo ? limpo.slice(0, tamanho) : null
}

function ano(valor: unknown): number | null {
  const numero = Number(String(valor ?? '').slice(0, 4))
  return Number.isInteger(numero) && numero >= 1000 && numero <= 2100 ? numero : null
}

// "Frank Herbert" bate com "Herbert, Frank" e com "F. Herbert", mas não com "Brian Herbert":
// o mesmo sobrenome e o mesmo primeiro nome (ou a mesma inicial, quando um dos dois é só a inicial).
function mesmoAutor(a: string, b: string) {
  const partes = (nome: string) => normalizar(nome.includes(',') ? nome.split(',').reverse().join(' ') : nome)
    .split(' ').filter(Boolean)
  const x = partes(a)
  const y = partes(b)
  if (x.length === 0 || y.length === 0) return false
  if (x.join(' ') === y.join(' ')) return true
  if (x.length < 2 || y.length < 2 || x.at(-1) !== y.at(-1)) return false
  if (x[0] === y[0]) return true
  return (x[0].length === 1 || y[0].length === 1) && x[0][0] === y[0][0]
}

const ISBN = /^(\d{9}[\dX]|\d{13})$/

// =====================================================================
// Livros: Google Books e Open Library no mesmo formato
// =====================================================================
type Livro = {
  fonte: 'googlebooks' | 'openlibrary'
  fonte_id: string
  titulo: string
  autores: string[]
  ano: number | null
  idioma: string | null
  capa: string | null
  isbn: string | null
}

const ID_FONTE = /^[A-Za-z0-9_-]{1,40}$/
const IDIOMAS_OL: Record<string, string> = { por: 'pt', eng: 'en', spa: 'es', fre: 'fr', ita: 'it', ger: 'de' }

function livroDoGoogle(item: any): Livro | null {
  const info = item?.volumeInfo ?? {}
  const id = String(item?.id ?? '')
  const titulo = texto([info.title, info.subtitle].filter(Boolean).join(': '), 300)
  if (!ID_FONTE.test(id) || !titulo) return null
  const isbns = (info.industryIdentifiers ?? [])
    .filter((i: any) => i?.type === 'ISBN_13' || i?.type === 'ISBN_10')
    .map((i: any) => String(i?.identifier ?? '').replace(/[^\dX]/gi, '').toUpperCase())
    .filter((i: string) => ISBN.test(i))
  return {
    fonte: 'googlebooks',
    fonte_id: id,
    titulo,
    autores: (info.authors ?? []).map((a: unknown) => texto(a, 100)).filter(Boolean).slice(0, 4) as string[],
    ano: ano(info.publishedDate),
    idioma: texto(info.language, 5),
    // Endereço montado aqui, com domínio fixo e https (o Google devolve http).
    capa: info.imageLinks?.thumbnail || info.imageLinks?.smallThumbnail
      ? `https://books.google.com/books/content?id=${id}&printsec=frontcover&img=1&zoom=1`
      : null,
    isbn: isbns.find((i: string) => i.length === 13) ?? isbns[0] ?? null,
  }
}

function capaDaOpenLibrary(idCapa: unknown) {
  const numero = Number(idCapa)
  return Number.isInteger(numero) && numero > 0 ? `https://covers.openlibrary.org/b/id/${numero}-M.jpg` : null
}

function livroDaOpenLibrary(doc: any): Livro | null {
  const id = String(doc?.key ?? '').replace('/works/', '')
  const titulo = texto(doc?.title, 300)
  if (!/^OL\d+W$/.test(id) || !titulo) return null
  const idiomas = (doc.language ?? []) as string[]
  return {
    fonte: 'openlibrary',
    fonte_id: id,
    titulo,
    autores: (doc.author_name ?? []).map((a: unknown) => texto(a, 100)).filter(Boolean).slice(0, 4) as string[],
    ano: ano(doc.first_publish_year),
    // Uma obra tem edições em vários idiomas: "pt" só se houver edição em português.
    idioma: idiomas.includes('por') ? 'pt' : (IDIOMAS_OL[idiomas[0]] ?? null),
    capa: capaDaOpenLibrary(doc.cover_i),
    isbn: null,
  }
}

const chaveGoogle = () => Deno.env.get('GOOGLE_BOOKS_KEY') ?? ''

async function google(q: string, extras: Record<string, string> = {}): Promise<Livro[]> {
  const url = new URL('https://www.googleapis.com/books/v1/volumes')
  url.search = new URLSearchParams({ q, maxResults: '12', printType: 'books', ...extras }).toString()
  // A chave vai no cabeçalho, e não no endereço (endereços costumam aparecer em logs).
  const dados = await buscarJson(url, { 'x-goog-api-key': chaveGoogle() })
  return (dados.items ?? []).map(livroDoGoogle).filter(Boolean) as Livro[]
}

async function openLibrary(q: string, limite = 12): Promise<Livro[]> {
  const url = new URL('https://openlibrary.org/search.json')
  url.search = new URLSearchParams({
    q, limit: String(limite), fields: 'key,title,author_name,first_publish_year,cover_i,language',
  }).toString()
  const dados = await buscarJson(url, {}, 10)
  return (dados.docs ?? []).map(livroDaOpenLibrary).filter(Boolean) as Livro[]
}

// Português primeiro; dentro de cada grupo, a ordem de relevância da fonte.
function portuguesPrimeiro(livros: Livro[]) {
  return livros.map((l, i) => ({ l, i }))
    .sort((a, b) => Number(b.l.idioma === 'pt') - Number(a.l.idioma === 'pt') || a.i - b.i)
    .map(({ l }) => l)
}

function buscarLivros(termo: string) {
  return lembrar(`buscar:${normalizar(termo)}`, 360, async () => {
    if (chaveGoogle()) {
      try {
        return { livros: portuguesPrimeiro(await google(termo)), fonte: 'googlebooks' }
      } catch (erro) {
        // Cota esgotada ou chave inválida: a Open Library responde no lugar.
        console.error(erro)
      }
    }
    return { livros: portuguesPrimeiro(await openLibrary(termo)), fonte: 'openlibrary' }
  })
}

// =====================================================================
// Capas das edições brasileiras da lista curada (por ISBN)
// =====================================================================
const MAXIMO_ISBNS = 60

// Devolve null só quando as fontes responderam que não têm a capa. Se alguma falhou
// (rede, cota), dá erro: assim o "sem capa" não fica guardado e a próxima visita tenta de novo.
async function capaDoIsbn(isbn: string): Promise<string | null> {
  let falhou = false
  if (chaveGoogle()) {
    try {
      const livros = await google(`isbn:${isbn}`, { maxResults: '1' })
      if (livros[0]?.capa) return livros[0].capa
    } catch (erro) {
      console.error(erro)
      falhou = true
    }
  }
  // "default=false" faz a Open Library responder 404 quando não tem a capa.
  try {
    const url = `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false`
    const resposta = await fetch(url, { method: 'HEAD', headers: { 'User-Agent': AGENTE }, signal: AbortSignal.timeout(8000) })
    if (resposta.ok) return `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg`
    if (resposta.status !== 404) falhou = true
  } catch (erro) {
    console.error(erro)
    falhou = true
  }
  if (falhou) throw new Error(`capa do ISBN ${isbn} não conferida`)
  return null
}

function lerIsbns(lista: unknown) {
  if (!Array.isArray(lista) || lista.length === 0 || lista.length > MAXIMO_ISBNS) {
    throw new PedidoInvalido(`Envie de 1 a ${MAXIMO_ISBNS} ISBNs.`)
  }
  const isbns = [...new Set(lista.map((i) => String(i ?? '').toUpperCase()))]
  if (!isbns.every((i) => ISBN.test(i))) throw new PedidoInvalido('ISBN inválido.')
  return isbns
}

async function capasDosIsbns(isbns: string[]) {
  // A Open Library limita as capas por ISBN: poucas consultas ao mesmo tempo.
  const capas = await emLotes(isbns, 3, (isbn) =>
    lembrar(`capa:${isbn}`, 1440, () => capaDoIsbn(isbn)).catch(() => null))
  return { capas: Object.fromEntries(isbns.map((isbn, i) => [isbn, capas[i]])) }
}

// =====================================================================
// Livros das próximas estreias
// =====================================================================
const TMDB = 'https://api.themoviedb.org/3'
const CAMINHO_IMAGEM = /^\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/
const MAXIMO_FILMES = 20

// Palavras-chave do TMDB de filmes baseados em livros. A busca usa os ids, e cada filme
// é conferido também pelo nome da palavra-chave (se um id mudar, nenhum filme entra por engano).
const PALAVRAS_LIVRO: Record<string, string> = {
  'based on novel or book': 'romance ou livro',
  'based on short story': 'conto',
  "based on children's book": 'livro infantil',
  'based on young adult novel': 'romance juvenil',
  'based on graphic novel': 'graphic novel',
}
const IDS_PALAVRAS_LIVRO = '818|156866|15101|246466|18712'

// Cargos da equipe que, no TMDB, indicam o autor da obra original.
const CARGOS_AUTOR = new Set(['Novel', 'Book', 'Author', 'Short Story', 'Graphic Novel'])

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

const formatoDataBrasil = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
})

function dataBrasil(dias = 0) {
  return formatoDataBrasil.format(new Date(Date.now() + dias * 86_400_000))
}

// Primeira estreia nos cinemas do Brasil (tipo 3 = comercial, 2 = limitada) a partir de amanhã.
function estreiaNoBrasil(detalhes: any, aPartirDe: string) {
  const brasil = (detalhes.release_dates?.results ?? []).find((r: any) => r.iso_3166_1 === 'BR')
  const datas = (brasil?.release_dates ?? [])
    .map((r: any) => ({ tipo: r.type, data: String(r.release_date ?? '').slice(0, 10) }))
    .filter((r: any) => /^\d{4}-\d{2}-\d{2}$/.test(r.data) && r.data >= aPartirDe)
    .sort((a: any, b: any) => a.data.localeCompare(b.data))
  return (datas.find((r: any) => r.tipo === 3) ?? datas.find((r: any) => r.tipo === 2))?.data ?? null
}

function tipoDeLivro(detalhes: any): string | null {
  // Em /movie/{id} com append_to_response=keywords, a lista vem em keywords.keywords.
  const palavras = detalhes.keywords?.keywords ?? detalhes.keywords?.results ?? []
  for (const palavra of palavras) {
    const tipo = PALAVRAS_LIVRO[String(palavra?.name ?? '').toLowerCase()]
    if (tipo) return tipo
  }
  return null
}

function autoresNoTmdb(detalhes: any): string[] {
  const nomes = (detalhes.credits?.crew ?? [])
    .filter((p: any) => CARGOS_AUTOR.has(String(p?.job ?? '')))
    .map((p: any) => texto(p.name, 100))
    .filter(Boolean) as string[]
  return [...new Set(nomes)].slice(0, 4)
}

type ObraWikidata = {
  wikidata: string
  titulo_pt: string | null
  titulo_en: string | null
  // Título na língua original (P1476). Pode haver mais de um (traduções cadastradas por engano).
  titulos_originais: string[]
  autores: string[]
}

// Uma consulta só para todos os filmes. Exige autor (P50): assim ficam de fora obras-base
// que não são livros (filmes, jogos, séries), que não têm autor nessa propriedade.
async function obrasNaWikidata(idsTmdb: number[]): Promise<Map<number, ObraWikidata[]>> {
  const valores = idsTmdb.map((id) => `"${id}"`).join(' ')
  const consulta = `SELECT ?tmdb ?obra ?tituloPtBr ?tituloPt ?tituloEn ?tituloOriginal ?autorNome WHERE {
    VALUES ?tmdb { ${valores} }
    ?filme wdt:P4947 ?tmdb ; wdt:P144 ?obra .
    ?obra wdt:P50 ?autor .
    OPTIONAL { ?obra rdfs:label ?tituloPtBr FILTER(LANG(?tituloPtBr) = "pt-br") }
    OPTIONAL { ?obra rdfs:label ?tituloPt FILTER(LANG(?tituloPt) = "pt") }
    OPTIONAL { ?obra rdfs:label ?tituloEn FILTER(LANG(?tituloEn) = "en") }
    OPTIONAL { ?obra wdt:P1476 ?tituloOriginal }
    OPTIONAL { ?autor rdfs:label ?autorNome FILTER(LANG(?autorNome) = "en") }
  }`
  const url = new URL('https://query.wikidata.org/sparql')
  url.search = new URLSearchParams({ query: consulta }).toString()
  const dados = await buscarJson(url, { Accept: 'application/sparql-results+json' }, 12)

  // filme → (obra → dados)
  const porFilme = new Map<number, Map<string, ObraWikidata & { ptbr: string | null }>>()
  for (const linha of dados.results?.bindings ?? []) {
    const id = Number(linha.tmdb?.value)
    const wikidata = String(linha.obra?.value ?? '').split('/').pop() ?? ''
    if (!Number.isInteger(id) || !/^Q\d+$/.test(wikidata)) continue
    const obras = porFilme.get(id) ?? new Map()
    porFilme.set(id, obras)
    const obra = obras.get(wikidata) ??
      { wikidata, ptbr: null, titulo_pt: null, titulo_en: null, titulos_originais: [], autores: [] }
    obras.set(wikidata, obra)
    obra.ptbr ??= texto(linha.tituloPtBr?.value, 300)
    obra.titulo_pt ??= texto(linha.tituloPt?.value, 300)
    obra.titulo_en ??= texto(linha.tituloEn?.value, 300)
    const original = texto(linha.tituloOriginal?.value, 300)
    if (original && !obra.titulos_originais.includes(original)) obra.titulos_originais.push(original)
    const autor = texto(linha.autorNome?.value, 100)
    if (autor && !obra.autores.includes(autor)) obra.autores.push(autor)
  }

  const resultado = new Map<number, ObraWikidata[]>()
  for (const [id, obras] of porFilme) {
    resultado.set(id, [...obras.values()]
      .map(({ ptbr, ...obra }) => ({ ...obra, titulo_pt: ptbr ?? obra.titulo_pt }))
      // Sem nenhum título e sem autor com nome, não há o que mostrar: não conta como confirmação.
      .filter((obra) => (obra.titulo_pt || obra.titulo_en || obra.titulos_originais.length) && obra.autores.length))
  }
  return resultado
}

function titulosDaObra(obra: ObraWikidata) {
  return [...obra.titulos_originais, obra.titulo_en, obra.titulo_pt].filter(Boolean) as string[]
}

// Qual das obras é a base do filme. Com uma só, é ela. Com várias (Wicked aponta para o
// musical e também para O Mágico de Oz), só vale a única que tem o mesmo título do filme.
function escolherObra(obras: ObraWikidata[], titulosDoFilme: string[]): ObraWikidata | null {
  if (obras.length === 1) return obras[0]
  const procurados = new Set(titulosDoFilme.map(normalizar).filter(Boolean))
  const iguais = obras.filter((obra) => titulosDaObra(obra).some((t) => procurados.has(normalizar(t))))
  return iguais.length === 1 ? iguais[0] : null
}

// Título original da obra: o P1476, se houver um só; havendo vários, o que coincide com
// algum rótulo (os outros costumam ser traduções). Sem certeza, nenhum.
function tituloOriginalDaObra(obra: ObraWikidata): string | null {
  const originais = obra.titulos_originais
  if (originais.length === 1) return originais[0]
  const rotulos = new Set([obra.titulo_en, obra.titulo_pt].filter(Boolean).map((t) => normalizar(t as string)))
  const iguais = originais.filter((t) => rotulos.has(normalizar(t)))
  return iguais.length === 1 ? iguais[0] : null
}

// Procura o livro na fonte de livros: só aceita o mesmo título (sem acentos e sinais)
// e um dos autores conhecidos. Na dúvida, devolve null.
async function livroConfirmado(titulos: string[], autores: string[], prazo: number): Promise<Livro | null> {
  const procurados = new Set(titulos.map(normalizar).filter(Boolean))
  if (procurados.size === 0 || autores.length === 0) return null
  const bate = (livro: Livro) => {
    const titulo = normalizar(livro.titulo.split(':')[0])
    return (procurados.has(titulo) || procurados.has(normalizar(livro.titulo))) &&
      livro.autores.some((a) => autores.some((b) => mesmoAutor(a, b)))
  }
  for (const titulo of new Set(titulos)) {
    if (Date.now() > prazo) return null
    try {
      const livros = await openLibrary(`title:"${titulo}" author:"${autores[0]}"`, 5)
      const achado = livros.find(bate)
      if (achado) return achado
    } catch (erro) {
      console.error(erro)
    }
  }
  return null
}

// Edição em português: o título brasileiro do filme costuma ser o do livro no Brasil.
// Só no Google Books (a Open Library tem poucas edições brasileiras), e só com o mesmo
// título e o mesmo autor.
async function edicaoEmPortugues(tituloFilme: string, autores: string[]): Promise<Livro | null> {
  if (!chaveGoogle() || autores.length === 0) return null
  try {
    const livros = await google(`intitle:"${tituloFilme}" inauthor:"${autores[0]}"`, { langRestrict: 'pt', maxResults: '5' })
    const procurado = normalizar(tituloFilme)
    return livros.find((l) =>
      l.idioma === 'pt' &&
      normalizar(l.titulo.split(':')[0]) === procurado &&
      l.autores.some((a) => autores.some((b) => mesmoAutor(a, b)))) ?? null
  } catch (erro) {
    console.error(erro)
    return null
  }
}

// Prazo total da busca dos próximos lançamentos. Depois dele, os filmes que faltam não são
// mais conferidos na Open Library e no Google Books (o site desiste em 75 s).
const PRAZO_PROXIMOS_MS = 30_000

function obterProximos() {
  return lembrar('proximos', 720, async () => {
    const prazo = Date.now() + PRAZO_PROXIMOS_MS
    let parcial = false
    const amanha = dataBrasil(1)
    const parametros = {
      region: 'BR', include_adult: 'false', include_video: 'false', sort_by: 'popularity.desc',
      with_release_type: '2|3', 'release_date.gte': amanha, 'release_date.lte': dataBrasil(180),
      with_keywords: IDS_PALAVRAS_LIVRO,
    }
    const paginas = await Promise.all([1, 2].map((page) => tmdb('/discover/movie', { ...parametros, page: String(page) })))
    const vistos = new Set<number>()
    const candidatos = paginas.flatMap((p) => p.results ?? [])
      .filter((f: any) => Number.isInteger(f.id) && !vistos.has(f.id) && vistos.add(f.id))
      .slice(0, MAXIMO_FILMES + 10)

    const detalhes = (await emLotes(candidatos, 8, async (f: any) => {
      try {
        return await tmdb(`/movie/${f.id}`, { append_to_response: 'credits,keywords,release_dates' })
      } catch (erro) {
        console.error(erro)
        return null
      }
    })).filter(Boolean)

    const filmes = detalhes
      .map((d: any) => ({ d, tipo: tipoDeLivro(d), estreia: estreiaNoBrasil(d, amanha) }))
      .filter((f) => f.tipo && f.estreia)
      .slice(0, MAXIMO_FILMES)

    // A Wikidata é um extra: se falhar, os livros são confirmados só pelo TMDB + Open Library.
    let obras = new Map<number, ObraWikidata[]>()
    try {
      obras = await obrasNaWikidata(filmes.map((f) => f.d.id))
    } catch (erro) {
      console.error(erro)
      parcial = true
    }

    const itens = await emLotes(filmes, 3, async ({ d, tipo, estreia }) => {
      const tituloOriginal = texto(d.original_title, 300)
      const tituloFilme = texto(d.title, 300) ?? tituloOriginal ?? ''
      const obra = escolherObra(obras.get(d.id) ?? [], [tituloOriginal, tituloFilme].filter(Boolean) as string[])
      const autoresTmdb = autoresNoTmdb(d)
      const autores = obra?.autores.length ? obra.autores : autoresTmdb

      // Títulos aceitos para o livro: os da Wikidata ou, sem eles, o título original do filme.
      const titulos = obra ? titulosDaObra(obra) : [tituloOriginal].filter(Boolean) as string[]
      let livro: Livro | null = null
      let edicaoPt: Livro | null = null
      if (Date.now() < prazo) {
        ;[livro, edicaoPt] = await Promise.all([
          livroConfirmado(titulos, autores, prazo),
          edicaoEmPortugues(tituloFilme, autores),
        ])
      } else {
        parcial = true
      }

      // Wikidata confirma a obra mesmo sem a Open Library; sem Wikidata, a Open Library ou a
      // edição em português (mesmo título do filme e mesmo autor) confirmam.
      const confirmadoPor = obra ? 'wikidata' : livro ? 'openlibrary' : edicaoPt ? 'googlebooks' : null
      const tituloLivro = obra
        ? (obra.titulo_pt ?? edicaoPt?.titulo ?? obra.titulo_en ?? tituloOriginalDaObra(obra) ?? livro?.titulo ?? null)
        : (edicaoPt?.titulo ?? livro?.titulo ?? null)
      const original = obra ? tituloOriginalDaObra(obra) : livro?.titulo ?? null

      return {
        filme: {
          id: d.id,
          titulo: tituloFilme,
          titulo_original: tituloOriginal && tituloOriginal !== tituloFilme ? tituloOriginal : null,
          poster: typeof d.poster_path === 'string' && CAMINHO_IMAGEM.test(d.poster_path) ? d.poster_path : null,
          estreia,
        },
        tipo,
        autores,
        livro: confirmadoPor
          ? {
            titulo: tituloLivro,
            titulo_original: original && normalizar(original) !== normalizar(tituloLivro ?? '') ? original : null,
            confirmado_por: confirmadoPor,
            wikidata: obra?.wikidata ?? null,
            // Para "Quero ler" e para a capa: a obra na Open Library, se encontrada.
            obra: livro,
          }
          : null,
        edicao_pt: edicaoPt,
      }
    })

    return { proximos: itens, atualizado_em: new Date().toISOString(), parcial }
  }, (resultado) => resultado.parcial ? 30 : 720)
}

// =====================================================================
// Entrada
// =====================================================================
function lerTermo(valor: unknown) {
  const termo = texto(valor, 100)
  if (!termo || termo.length < 3) throw new PedidoInvalido('Digite pelo menos 3 letras.')
  return termo
}

export default {
  fetch: withSupabase({ auth: 'user' }, async (req) => {
    let corpo: any
    try {
      corpo = await req.json()
    } catch {
      return Response.json({ erro: 'Corpo inválido.' }, { status: 400 })
    }

    try {
      if (corpo?.secao === 'buscar') return Response.json(await buscarLivros(lerTermo(corpo.termo)))
      if (corpo?.secao === 'proximos') return Response.json(await obterProximos())
      if (corpo?.secao === 'capas') return Response.json(await capasDosIsbns(lerIsbns(corpo.isbns)))
      return Response.json({ erro: 'Envie secao: "buscar", "proximos" ou "capas".' }, { status: 400 })
    } catch (erro) {
      if (erro instanceof PedidoInvalido) return Response.json({ erro: erro.message }, { status: 400 })
      // O detalhe vai só para o log da função; o site recebe uma mensagem genérica.
      console.error(erro)
      return Response.json({ erro: 'Falha ao consultar os livros.' }, { status: 502 })
    }
  }),
}
