// Allowlist de fontes. É a única lista de origens que o servidor aceita
// buscar — não existe caminho para o cliente pedir uma URL arbitrária, o que
// elimina a classe inteira de SSRF por parâmetro.
//
// Só entram feeds RSS/Atom públicos e APIs oficiais que permitem uso
// programático. Nada de raspagem de página, nada atrás de paywall.
//
// `quality` (0..1) é um julgamento editorial sobre sinal/ruído da fonte; entra
// no ranking com peso pequeno, para desempatar, nunca para dominar.

export const SOURCES = [
  {
    id: 'hn-frontpage',
    name: 'Hacker News',
    url: 'https://hnrss.org/frontpage',
    kind: 'atualizar',
    tags: ['tecnologia', 'produtividade'],
    quality: 0.7,
    license: 'Títulos e links públicos; texto completo pertence ao site de destino.',
  },
  {
    id: 'lobsters',
    name: 'Lobsters',
    url: 'https://lobste.rs/rss',
    kind: 'atualizar',
    tags: ['tecnologia'],
    quality: 0.7,
    license: 'Feed público; resumo curto com atribuição.',
  },
  {
    id: 'mit-sloan',
    name: 'MIT Sloan Management Review',
    url: 'https://sloanreview.mit.edu/feed/',
    kind: 'aprender',
    tags: ['lideranca', 'vendas', 'produtividade'],
    quality: 0.9,
    license: 'Feed público com resumo; texto completo no site da publicação.',
  },
  {
    id: 'ars-technica',
    name: 'Ars Technica',
    url: 'https://feeds.arstechnica.com/arstechnica/index',
    kind: 'atualizar',
    tags: ['tecnologia', 'produtividade'],
    quality: 0.8,
    license: 'Feed público com resumo; texto completo no site da publicação.',
  },
  {
    id: 'guitar-world',
    name: 'Guitar World',
    url: 'https://feeds.feedburner.com/GuitarWorld',
    kind: 'praticar',
    tags: ['guitarra'],
    quality: 0.6,
    license: 'Feed público.',
  },
  {
    id: 'rideapart',
    name: 'RideApart',
    url: 'https://www.rideapart.com/rss/articles/all/',
    kind: 'atualizar',
    tags: ['moto'],
    quality: 0.6,
    license: 'Feed público.',
  },
]

const BY_ID = new Map(SOURCES.map((s) => [s.id, s]))

export function getSource(id) {
  return BY_ID.get(id) ?? null
}

/**
 * Só permite http(s) em host público. Bloqueia esquemas exóticos e destinos
 * internos (localhost, faixas privadas, link-local, metadados de nuvem) — a
 * segunda barreira contra SSRF, além da allowlist.
 */
export function isSafePublicUrl(raw) {
  let u
  try {
    u = new URL(raw)
  } catch {
    return false
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false

  // `URL` devolve IPv6 entre colchetes (`[::1]`); sem removê-los, toda a
  // checagem de IPv6 abaixo passaria batido.
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) return false
  if (host === '169.254.169.254' || host === 'metadata.google.internal') return false

  // IPv4 literal em faixa privada/loopback/link-local.
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])]
    if (a === 10 || a === 127 || a === 0) return false
    if (a === 172 && b >= 16 && b <= 31) return false
    if (a === 192 && b === 168) return false
    if (a === 169 && b === 254) return false
  }
  // IPv6 loopback / link-local / unique-local.
  if (host === '::1' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) return false

  return true
}

/** Todas as URLs da allowlist precisam passar na checagem — garantido em teste. */
export function validateAllSources() {
  return SOURCES.filter((s) => !isSafePublicUrl(s.url)).map((s) => s.id)
}
