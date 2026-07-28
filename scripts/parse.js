// Análise e higienização de feeds — módulo PURO, sem rede, para ser testável.
//
// Premissa que atravessa o arquivo: TODO conteúdo que chega de um feed é
// hostil até prova em contrário. Nada daqui é inserido como HTML no cliente
// sem passar por `sanitizeHtml`, e o texto que sai é sempre limitado em
// tamanho — um feed pode devolver megabytes por item.

const MAX_TITLE = 300
const MAX_SUMMARY = 1200
const MAX_HTML = 40_000

/** Decodifica as entidades XML/HTML que aparecem em feeds. */
function decodeEntities(text) {
  return String(text)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&') // por último, senão desfaz as anteriores
}

function stripTags(html) {
  return decodeEntities(String(html).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
}

function firstMatch(xml, tags) {
  for (const tag of tags) {
    const cdata = new RegExp(`<${tag}[^>]*>\\s*<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>\\s*</${tag}>`, 'i').exec(xml)
    if (cdata) return cdata[1]
    const plain = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(xml)
    if (plain) return plain[1]
  }
  return ''
}

/** Extrai o link, cobrindo RSS (<link>texto</link>) e Atom (<link href="...">). */
function extractLink(xml) {
  const atom = /<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i.exec(xml)
    ?? /<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i.exec(xml)
  if (atom) return decodeEntities(atom[1]).trim()
  const rss = /<link[^>]*>([\s\S]*?)<\/link>/i.exec(xml)
  return rss ? decodeEntities(rss[1]).trim() : ''
}

/**
 * Conjunto MUITO restrito de marcação permitida no leitor: o suficiente para
 * um texto legível, nada que execute, carregue recurso externo ou reposicione
 * elementos na tela.
 */
const ALLOWED_TAGS = new Set(['p', 'br', 'strong', 'b', 'em', 'i', 'ul', 'ol', 'li', 'blockquote', 'h2', 'h3', 'code', 'pre', 'a'])

/**
 * Higieniza HTML de terceiros por allowlist.
 *
 * Remove por completo o conteúdo de `script`/`style`/`iframe` (e não só as
 * tags: deixar o miolo de um `<script>` viraria texto executável ao ser
 * reinserido). Em links, mantém apenas `href` http(s) — `javascript:` e `data:`
 * são descartados.
 */
export function sanitizeHtml(html) {
  if (typeof html !== 'string') return ''
  let out = html.slice(0, MAX_HTML)

  // Elementos perigosos: fora com conteúdo e tudo.
  out = out.replace(/<(script|style|iframe|object|embed|svg|math|form|template)[\s\S]*?<\/\1>/gi, '')
  out = out.replace(/<(script|style|iframe|object|embed|svg|math|form|template)[^>]*\/?>/gi, '')
  // Comentários podem esconder marcação condicional.
  out = out.replace(/<!--[\s\S]*?-->/g, '')

  out = out.replace(/<\/?([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g, (match, tagRaw, attrs) => {
    const tag = tagRaw.toLowerCase()
    if (!ALLOWED_TAGS.has(tag)) return ''
    if (match.startsWith('</')) return `</${tag}>`

    if (tag === 'a') {
      const href = /href\s*=\s*["']([^"']*)["']/i.exec(attrs)?.[1] ?? ''
      const seguro = /^https?:\/\//i.test(href.trim())
      return seguro
        ? `<a href="${href.trim().replace(/"/g, '&quot;')}" rel="noopener noreferrer nofollow" target="_blank">`
        : '<a>'
    }
    // Demais tags permitidas entram SEM atributo nenhum: nada de style, onload,
    // class ou id vindos de fora.
    return `<${tag}>`
  })

  return out.trim()
}

/** Converte um item de feed em resumo de texto puro, com limite de tamanho. */
export function toSummary(html, limit = MAX_SUMMARY) {
  const texto = stripTags(html)
  return texto.length > limit ? `${texto.slice(0, limit - 1).trimEnd()}…` : texto
}

/** Estimativa de leitura (200 palavras/min), mínimo de 1 minuto. */
export function estimateReadingMinutes(text) {
  const palavras = String(text).trim().split(/\s+/).filter(Boolean).length
  return Math.max(1, Math.round(palavras / 200))
}

function parseDate(raw) {
  const t = Date.parse(String(raw).trim())
  return Number.isNaN(t) ? null : new Date(t).toISOString()
}

/**
 * Converte XML de RSS/Atom em itens normalizados.
 * `source` traz id/nome/tags/qualidade da allowlist — nunca vem do feed.
 */
export function parseFeed(xml, source, { now = new Date(), maxItems = 20 } = {}) {
  if (typeof xml !== 'string' || xml.trim() === '') return []

  const blocos = xml.match(/<(item|entry)[\s\S]*?<\/\1>/gi) ?? []
  const itens = []

  for (const bloco of blocos.slice(0, maxItems)) {
    const title = stripTags(firstMatch(bloco, ['title'])).slice(0, MAX_TITLE)
    if (!title) continue

    const url = extractLink(bloco)
    if (!/^https?:\/\//i.test(url)) continue // sem link utilizável, o item não serve

    const corpoBruto = firstMatch(bloco, ['content:encoded', 'content', 'description', 'summary'])
    const publishedAt =
      parseDate(firstMatch(bloco, ['pubDate', 'published', 'updated', 'dc:date'])) ?? now.toISOString()

    const summary = toSummary(corpoBruto)

    itens.push({
      // Id estável: fonte + URL. Reprocessar o mesmo feed não duplica nem
      // "esquece" o que já foi lido.
      id: `${source.id}:${url}`,
      kind: source.kind,
      title,
      url,
      summary,
      // HTML higienizado para o leitor interno. Muitos feeds trazem só o
      // resumo — aí o leitor mostra o resumo e oferece o original.
      html: sanitizeHtml(corpoBruto),
      publishedAt,
      sourceId: source.id,
      sourceName: source.name,
      sourceQuality: source.quality,
      tags: source.tags,
      readingMinutes: estimateReadingMinutes(summary),
      license: source.license,
    })
  }
  return itens
}
