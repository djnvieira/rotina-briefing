# rotina-briefing

Backend "sempre ligado" da área **Aprender** do app de rotina. Um workflow do
GitHub Actions roda todo dia, busca feeds públicos de uma allowlist, higieniza e
deduplica, e publica `public/briefing.json` no GitHub Pages. Roda na
infraestrutura do GitHub — não depende de nenhum computador ligado.

## Como funciona

- `scripts/sources.js` — allowlist de fontes (RSS/Atom públicos) + checagem anti-SSRF.
- `scripts/parse.js` — análise de feed e higienização de HTML por allowlist de tags.
- `scripts/generate.js` — busca tudo, monta `public/briefing.json`.
- `.github/workflows/briefing.yml` — cron diário + publicação no Pages.

## Rodar localmente

```bash
node scripts/generate.js   # escreve public/briefing.json
```

## Publicar (uma vez)

1. Settings → Pages → Source: **GitHub Actions**.
2. A aba **Actions** roda o workflow no cron; use **Run workflow** para disparar na hora.
3. O briefing fica em `https://<usuario>.github.io/rotina-briefing/briefing.json`.

## Configurar as fontes

Edite `scripts/sources.js`. Cada fonte precisa ser um feed público http(s); a
função `isSafePublicUrl` recusa esquemas não-http e destinos internos. Não há
segredo nem chave de API — todas as fontes atuais são públicas. Se um dia entrar
uma fonte com credencial, use um *secret* do repositório (Settings → Secrets) e
leia via `process.env`, nunca hardcoded.

## Consumir no app

No app de rotina, defina a origem deste Pages em `BRIEFING_API_ORIGIN` (ver o
`.env.example` e o README do app) e acrescente a origem ao `connect-src` da CSP.
O app espera a rota `/api/briefing`; este repo serve o JSON direto, então aponte
para o arquivo (ou publique atrás de um caminho `/api/briefing`).
