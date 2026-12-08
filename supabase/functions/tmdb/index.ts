// Setup type definitions for built-in Supabase Runtime APIs
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
// Edge Function "tmdb": busca filmes e séries no TMDB sem expor o token no site.
// Corpo { tipo?, titulo, ano? } devolve candidatos. Corpo { tipo?, id } devolve os detalhes.
// tipo = "serie" busca séries; sem tipo, busca filmes.
// O token fica no secret TMDB_TOKEN e nunca é enviado ao navegador.
import { withSupabase } from 'npm:@supabase/server@1'

const TMDB = 'https://api.themoviedb.org/3'
const TAMANHO_MAXIMO_TITULO = 100

// Só aceita caminhos de imagem no formato do TMDB ("/abc123.jpg").
// O site monta a URL completa com o domínio fixo image.tmdb.org.
const CAMINHO_POSTER = /^\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/

function poster(caminho?: string | null) {
  return typeof caminho === 'string' && CAMINHO_POSTER.test(caminho) ? caminho : null
}

async function tmdb(caminho: string, parametros: Record<string, string> = {}) {
  const url = new URL(TMDB + caminho)
  url.search = new URLSearchParams({ language: 'pt-BR', ...parametros }).toString()
  const resposta = await fetch(url, {
    headers: { Authorization: `Bearer ${Deno.env.get('TMDB_TOKEN')}` },
  })
  if (!resposta.ok) throw new Error(`TMDB respondeu ${resposta.status}`)
  return resposta.json()
}

function anoDe(data?: string) {
  return data ? Number(data.slice(0, 4)) : null
}

async function buscar(tipo: string, titulo: string, ano?: number) {
  const serie = tipo === 'serie'
  const parametros: Record<string, string> = { query: titulo, include_adult: 'false' }
  if (ano) parametros[serie ? 'first_air_date_year' : 'primary_release_year'] = String(ano)

  const dados = await tmdb(serie ? '/search/tv' : '/search/movie', parametros)
  return {
    candidatos: dados.results.slice(0, 5).map((f: any) => ({
      id: f.id,
      titulo: serie ? f.name : f.title,
      titulo_original: serie ? f.original_name : f.original_title,
      ano_lancamento: anoDe(serie ? f.first_air_date : f.release_date),
      poster: poster(f.poster_path),
    })),
  }
}

async function detalhesFilme(id: number) {
  const f = await tmdb(`/movie/${id}`)
  return {
    tmdb_id: f.id,
    titulo: f.title,
    ano_lancamento: anoDe(f.release_date),
    minutos: f.runtime || null,
    generos: f.genres.map((g: any) => g.name),
    nota_tmdb: f.vote_average ?? null,
    poster: poster(f.poster_path),
  }
}

async function detalhesSerie(id: number) {
  const s = await tmdb(`/tv/${id}`)
  return {
    tmdb_id: s.id,
    titulo: s.name,
    ano_lancamento: anoDe(s.first_air_date),
    temporadas: s.number_of_seasons ?? null,
    generos: s.genres.map((g: any) => g.name),
    nota_tmdb: s.vote_average ?? null,
    poster: poster(s.poster_path),
    // O TMDB divide cada série em temporadas. A temporada 0 ("Especiais") fica de fora.
    lista_temporadas: (s.seasons ?? [])
      .filter((t: any) => Number.isInteger(t.season_number) && t.season_number > 0)
      .map((t: any) => ({
        numero: t.season_number,
        nome: t.name,
        ano: anoDe(t.air_date),
        episodios: t.episode_count ?? null,
        poster: poster(t.poster_path),
      })),
  }
}

export default {
  fetch: withSupabase({ auth: 'user' }, async (req) => {
    let corpo: any
    try {
      corpo = await req.json()
    } catch {
      return Response.json({ erro: 'Corpo inválido.' }, { status: 400 })
    }

    const tipo = corpo.tipo === 'serie' ? 'serie' : 'filme'
    const id = Number(corpo.id)
    const titulo = String(corpo.titulo ?? '').trim().slice(0, TAMANHO_MAXIMO_TITULO)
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
