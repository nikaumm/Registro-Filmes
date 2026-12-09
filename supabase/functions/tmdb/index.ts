// Setup type definitions for built-in Supabase Runtime APIs
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
// Edge Function "tmdb": busca filmes e séries no TMDB sem expor o token no site.
//   { tipo?, titulo, ano? }  devolve até 5 candidatos.
//   { tipo?, id }            devolve os detalhes de um título.
//   { capas: [...] }         devolve as capas de registros antigos (ver buscarCapas).
// tipo = "serie" busca séries; sem tipo, busca filmes.
//
// Idioma do título: o TMDB é consultado em português (pt-BR) e em inglês (en-US).
// Cada candidato traz o título e a capa nos dois idiomas, e "idioma" diz qual deles
// se parece mais com o que foi digitado. O gênero vem sempre em português.
//
// O token fica no secret TMDB_TOKEN e nunca é enviado ao navegador.
import { withSupabase } from 'npm:@supabase/server@1'

const TMDB = 'https://api.themoviedb.org/3'
const TAMANHO_MAXIMO_TITULO = 100
const MAXIMO_CAPAS = 25

// Só aceita caminhos de imagem no formato do TMDB ("/abc123.jpg").
// O site monta a URL completa com o domínio fixo image.tmdb.org.
const CAMINHO_POSTER = /^\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/

type Idioma = 'pt' | 'en'

function poster(caminho?: string | null) {
  return typeof caminho === 'string' && CAMINHO_POSTER.test(caminho) ? caminho : null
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

// A versão em inglês é um extra: se falhar, o título fica só em português.
async function emIngles(caminho: string, parametros: Record<string, string> = {}) {
  try {
    return await tmdb(caminho, { ...parametros, language: 'en-US' })
  } catch (erro) {
    console.error(erro)
    return null
  }
}

function anoDe(data?: string) {
  return data ? Number(data.slice(0, 4)) || null : null
}

// ---------------------------------------------------------------------
// Em que idioma o título foi digitado
// ---------------------------------------------------------------------
// "O Poderoso Chefão!" → "o poderoso chefao"
function normalizar(texto: string) {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function paresDeLetras(texto: string) {
  const pares = new Map<string, number>()
  for (let i = 0; i < texto.length - 1; i++) {
    const par = texto.slice(i, i + 2)
    pares.set(par, (pares.get(par) ?? 0) + 1)
  }
  return pares
}

// Semelhança entre 0 e 1 (coeficiente de Dice sobre pares de letras).
// Tolera erros de digitação e títulos digitados pela metade.
function semelhanca(a: string, b: string) {
  if (!a || !b) return 0
  if (a === b) return 1
  const paresA = paresDeLetras(a)
  const paresB = paresDeLetras(b)
  let comuns = 0
  for (const [par, quantidade] of paresA) comuns += Math.min(quantidade, paresB.get(par) ?? 0)
  const total = Math.max(a.length - 1, 0) + Math.max(b.length - 1, 0)
  return total ? (2 * comuns) / total : 0
}

// Em empate (inclusive quando o título é igual nos dois idiomas), fica o português.
function idiomaDigitado(digitado: string, tituloPt: string, tituloEn: string | null): Idioma {
  if (!tituloEn) return 'pt'
  const busca = normalizar(digitado)
  const pt = normalizar(tituloPt)
  const en = normalizar(tituloEn)
  if (pt === en) return 'pt'
  return semelhanca(busca, en) > semelhanca(busca, pt) ? 'en' : 'pt'
}

// ---------------------------------------------------------------------
// Busca por título
// ---------------------------------------------------------------------
async function pesquisar(serie: boolean, titulo: string, ano?: number) {
  const caminho = serie ? '/search/tv' : '/search/movie'
  const parametros: Record<string, string> = { query: titulo, include_adult: 'false' }
  if (ano) parametros[serie ? 'first_air_date_year' : 'primary_release_year'] = String(ano)
  const [pt, en] = await Promise.all([tmdb(caminho, parametros), emIngles(caminho, parametros)])
  const ingles = new Map<number, any>((en?.results ?? []).map((f: any) => [f.id, f]))
  return { resultados: (pt.results ?? []) as any[], ingles }
}

function nomeDe(serie: boolean, item: any): string {
  return String((serie ? item?.name : item?.title) ?? '').trim()
}

async function buscar(tipo: string, titulo: string, ano?: number) {
  const serie = tipo === 'serie'
  const { resultados, ingles } = await pesquisar(serie, titulo, ano)
  return {
    candidatos: resultados.slice(0, 5).map((f) => {
      const e = ingles.get(f.id)
      const tituloPt = nomeDe(serie, f)
      const tituloEn = nomeDe(serie, e) || null
      const posterPt = poster(f.poster_path)
      const posterEn = poster(e?.poster_path)
      const idioma = idiomaDigitado(titulo, tituloPt, tituloEn)
      return {
        id: f.id,
        titulo: idioma === 'en' ? tituloEn : tituloPt,
        titulo_pt: tituloPt,
        titulo_en: tituloEn,
        titulo_original: serie ? f.original_name : f.original_title,
        ano_lancamento: anoDe(serie ? f.first_air_date : f.release_date),
        poster: idioma === 'en' ? posterEn ?? posterPt : posterPt,
        poster_pt: posterPt,
        poster_en: posterEn,
        idioma,
      }
    }),
  }
}

// ---------------------------------------------------------------------
// Detalhes de um título
// "titulo" e "poster" continuam em português, como antes; as versões em
// inglês vêm em "titulo_en" e "poster_en".
// ---------------------------------------------------------------------
async function detalhesFilme(id: number) {
  const [f, e] = await Promise.all([tmdb(`/movie/${id}`), emIngles(`/movie/${id}`)])
  return {
    tmdb_id: f.id,
    titulo: f.title,
    titulo_pt: f.title,
    titulo_en: e?.title || null,
    ano_lancamento: anoDe(f.release_date),
    minutos: f.runtime || null,
    generos: (f.genres ?? []).map((g: any) => g.name),
    nota_tmdb: f.vote_average ?? null,
    poster: poster(f.poster_path),
    poster_pt: poster(f.poster_path),
    poster_en: poster(e?.poster_path),
  }
}

async function detalhesSerie(id: number) {
  const [s, e] = await Promise.all([tmdb(`/tv/${id}`), emIngles(`/tv/${id}`)])
  const temporadasEn = new Map<number, any>((e?.seasons ?? []).map((t: any) => [t.season_number, t]))
  return {
    tmdb_id: s.id,
    titulo: s.name,
    titulo_pt: s.name,
    titulo_en: e?.name || null,
    ano_lancamento: anoDe(s.first_air_date),
    temporadas: s.number_of_seasons ?? null,
    generos: (s.genres ?? []).map((g: any) => g.name),
    nota_tmdb: s.vote_average ?? null,
    poster: poster(s.poster_path),
    poster_pt: poster(s.poster_path),
    poster_en: poster(e?.poster_path),
    // O TMDB divide cada série em temporadas. A temporada 0 ("Especiais") fica de fora.
    lista_temporadas: (s.seasons ?? [])
      .filter((t: any) => Number.isInteger(t.season_number) && t.season_number > 0)
      .map((t: any) => ({
        numero: t.season_number,
        nome: t.name,
        ano: anoDe(t.air_date),
        episodios: t.episode_count ?? null,
        poster: poster(t.poster_path),
        poster_pt: poster(t.poster_path),
        poster_en: poster(temporadasEn.get(t.season_number)?.poster_path),
      })),
  }
}

// ---------------------------------------------------------------------
// Capas de registros antigos (aba Por ano)
// Com tmdb_id, a capa é certa. Sem ele, só aceita quando um único resultado
// tem exatamente o mesmo título (em português, inglês ou o original) e,
// se o ano de lançamento for conhecido, o mesmo ano. Na dúvida, fica sem capa.
// A capa segue o idioma do título registrado.
// ---------------------------------------------------------------------
type PedidoCapa = { chave: string; tipo: 'filme' | 'serie'; tmdb_id: number | null; titulo: string; ano: number | null; temporada: number | null }

async function encontrarId(pedido: PedidoCapa) {
  if (pedido.tmdb_id) return pedido.tmdb_id
  if (!pedido.titulo) return null
  const serie = pedido.tipo === 'serie'
  const { resultados, ingles } = await pesquisar(serie, pedido.titulo)
  const procurado = normalizar(pedido.titulo)
  const iguais = resultados.filter((f) => {
    const nomes = [nomeDe(serie, f), nomeDe(serie, ingles.get(f.id)), serie ? f.original_name : f.original_title]
    if (!nomes.some((nome) => nome && normalizar(String(nome)) === procurado)) return false
    return !pedido.ano || anoDe(serie ? f.first_air_date : f.release_date) === pedido.ano
  })
  return iguais.length === 1 ? iguais[0].id as number : null
}

async function capaDe(pedido: PedidoCapa) {
  const id = await encontrarId(pedido)
  if (!id) return null
  const detalhes = pedido.tipo === 'serie' ? await detalhesSerie(id) : await detalhesFilme(id)
  const registradoEmIngles = Boolean(detalhes.titulo_en) &&
    normalizar(pedido.titulo) === normalizar(detalhes.titulo_en!) &&
    normalizar(pedido.titulo) !== normalizar(detalhes.titulo_pt)
  const idioma: Idioma = registradoEmIngles ? 'en' : 'pt'
  const escolher = (item: { poster_pt: string | null; poster_en: string | null }) =>
    idioma === 'en' ? item.poster_en ?? item.poster_pt : item.poster_pt

  if (pedido.tipo === 'serie' && pedido.temporada && 'lista_temporadas' in detalhes) {
    const temporada = detalhes.lista_temporadas.find((t: any) => t.numero === pedido.temporada)
    const capaTemporada = temporada ? escolher(temporada) : null
    if (capaTemporada) return capaTemporada
  }
  return escolher(detalhes)
}

function lerPedidosDeCapa(lista: unknown): PedidoCapa[] | null {
  if (!Array.isArray(lista) || lista.length === 0 || lista.length > MAXIMO_CAPAS) return null
  const pedidos: PedidoCapa[] = []
  for (const item of lista as any[]) {
    const chave = String(item?.chave ?? '').slice(0, 60)
    const tmdbId = Number(item?.tmdb_id)
    const ano = Number(item?.ano)
    const temporada = Number(item?.temporada)
    if (!chave) return null
    pedidos.push({
      chave,
      tipo: item?.tipo === 'serie' ? 'serie' : 'filme',
      tmdb_id: Number.isInteger(tmdbId) && tmdbId > 0 ? tmdbId : null,
      titulo: String(item?.titulo ?? '').trim().slice(0, TAMANHO_MAXIMO_TITULO),
      ano: Number.isInteger(ano) && ano > 1800 ? ano : null,
      temporada: Number.isInteger(temporada) && temporada > 0 ? temporada : null,
    })
  }
  return pedidos
}

async function buscarCapas(pedidos: PedidoCapa[]) {
  const capas: { chave: string; poster: string | null }[] = new Array(pedidos.length)
  let proximo = 0
  // No máximo 4 consultas ao mesmo tempo, para não sobrecarregar o TMDB.
  async function trabalhador() {
    while (proximo < pedidos.length) {
      const indice = proximo++
      const pedido = pedidos[indice]
      let capa: string | null = null
      try {
        capa = await capaDe(pedido)
      } catch (erro) {
        console.error(erro)
      }
      capas[indice] = { chave: pedido.chave, poster: capa }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, pedidos.length) }, trabalhador))
  return { capas }
}

export default {
  fetch: withSupabase({ auth: 'user' }, async (req) => {
    let corpo: any
    try {
      corpo = await req.json()
    } catch {
      return Response.json({ erro: 'Corpo inválido.' }, { status: 400 })
    }

    if (corpo?.capas !== undefined) {
      const pedidos = lerPedidosDeCapa(corpo.capas)
      if (!pedidos) return Response.json({ erro: `Envie de 1 a ${MAXIMO_CAPAS} pedidos de capa.` }, { status: 400 })
      return Response.json(await buscarCapas(pedidos))
    }

    const tipo = corpo?.tipo === 'serie' ? 'serie' : 'filme'
    const id = Number(corpo?.id)
    const titulo = String(corpo?.titulo ?? '').trim().slice(0, TAMANHO_MAXIMO_TITULO)
    if (!Number.isInteger(id) && !titulo) {
      return Response.json({ erro: 'Envie titulo ou id.' }, { status: 400 })
    }

    try {
      let resultado
      if (Number.isInteger(id) && id > 0) {
        resultado = tipo === 'serie' ? await detalhesSerie(id) : await detalhesFilme(id)
      } else {
        resultado = await buscar(tipo, titulo, Number(corpo.ano) || undefined)
      }
      return Response.json(resultado)
    } catch (erro) {
      // O detalhe vai só para o log da função; o site recebe uma mensagem genérica.
      console.error(erro)
      return Response.json({ erro: 'Falha ao consultar o TMDB.' }, { status: 502 })
    }
  }),
}
