// Gerador do briefing diário.
//
// Roda no GitHub Actions (cron), não no computador de ninguém. Busca a
// allowlist de feeds, analisa e higieniza com os mesmos módulos do app
// (`parse.js`/`sources.js`), deduplica por data e escreve `public/briefing.json`
// — que o GitHub Pages serve estático. O front-end só consome esse JSON.
//
// Falha de uma fonte não derruba o resto: cada feed é buscado isolado, e o
// resultado registra quais deram certo.

import { writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SOURCES, isSafePublicUrl } from './sources.js'
import { parseFeed } from './parse.js'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const OUT = path.join(root, 'public', 'briefing.json')

const FETCH_TIMEOUT_MS = 12_000
const MAX_BYTES = 3_000_000
const MAX_ITEMS_TOTAL = 60

/** Busca com timeout e teto de tamanho: feed lento ou gigante não trava o job. */
async function fetchLimited(url) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: {
        accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml',
        'user-agent': 'rotina-briefing/1.0 (+github actions)',
      },
      redirect: 'follow',
    })
    if (!resp.ok) return { ok: false, status: resp.status }
    const buf = await resp.arrayBuffer()
    if (buf.byteLength > MAX_BYTES) return { ok: false, status: 413 }
    return { ok: true, text: new TextDecoder('utf-8').decode(buf) }
  } catch (err) {
    return { ok: false, status: err?.name === 'AbortError' ? 504 : 502 }
  } finally {
    clearTimeout(timer)
  }
}

async function collect(now = new Date()) {
  const resultados = await Promise.all(
    SOURCES.map(async (source) => {
      // Segunda checagem, mesmo vindo da allowlist (defesa em profundidade).
      if (!isSafePublicUrl(source.url)) return { sourceId: source.id, ok: false, erro: 'url_rejeitada' }
      const resp = await fetchLimited(source.url)
      if (!resp.ok) return { sourceId: source.id, ok: false, erro: `http_${resp.status}` }
      try {
        return { sourceId: source.id, ok: true, itens: parseFeed(resp.text, source, { now }) }
      } catch {
        return { sourceId: source.id, ok: false, erro: 'parse' }
      }
    }),
  )

  const itens = resultados.flatMap((r) => (r.ok ? r.itens : []))
  itens.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))

  return {
    generatedAt: now.toISOString(),
    itens: itens.slice(0, MAX_ITEMS_TOTAL),
    fontes: resultados.map((r) => ({ id: r.sourceId, ok: r.ok, erro: r.erro ?? null })),
  }
}

const payload = await collect()
await mkdir(path.dirname(OUT), { recursive: true })
await writeFile(OUT, JSON.stringify(payload), 'utf8')

const ok = payload.fontes.filter((f) => f.ok).length
console.log(`briefing.json: ${payload.itens.length} itens de ${ok}/${payload.fontes.length} fontes`)

// Se NENHUMA fonte respondeu, sai com erro para o Actions sinalizar — mas só
// depois de já ter gravado o arquivo (mantém o último bom se o commit for
// condicional). Zero itens não é catástrofe: o app mostra "nada novo".
if (ok === 0) {
  console.error('Nenhuma fonte respondeu nesta execução.')
  process.exitCode = 1
}
