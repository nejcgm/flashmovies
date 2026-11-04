# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react/README.md) uses [Babel](https://babeljs.io/) for Fast Refresh
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react-swc) uses [SWC](https://swc.rs/) for Fast Refresh

INSTRUCTIONS TO SETUP
Create your own .env file in root 
add TMDB api Key in .env file
Example:
VITE_API_KEY =Bearer APIKEY

Crawler HTML (replaces prerender.io) lives in `workers/prerender-worker`. See that folder's README for wrangler deploy. The worker reuses this same `VITE_API_KEY`.

## IndexNow

`npm run deploy:sitemap` builds the site, deploys Firebase Hosting, then submits the sitemap page URLs to `https://api.indexnow.org/indexnow` (`host` `flashmovies.xyz`, batches of at most 10,000). The ownership key is the static file `public/4ce3866fbd727f83e8bb47d8e4594e1d.txt`, copied into `dist/` and served as `text/plain` at `https://flashmovies.xyz/4ce3866fbd727f83e8bb47d8e4594e1d.txt`. Firebase's SPA rewrite applies only when no file exists at that path, and the prerender worker passes the key URL through to origin for every user agent.

IndexNow errors are logged and do not fail the sitemap deploy. Set `INDEXNOW_DRY_RUN=1` or `INDEXNOW_SKIP=1` to log the batches without POSTing.

To submit the sitemap already published at `https://flashmovies.xyz/sitemap.xml` without rebuilding or redeploying, from `apps/web` run:

```
node scripts/sitemap/notify-indexnow.js --live
```

## Hosting deploy

`npm run build` is a production Vite build. It requires non-empty `VITE_API_KEY` and `VITE_API_URL`, from `apps/web/.env` (including mode-specific env files) or from the process environment. If either value is missing or blank, the build throws before it writes the client bundle. That stops a fresh clone with no `.env` from shipping a client that calls TMDB with no `Authorization` header and sends API requests to `http://localhost:3000`. Copy `apps/web/.env.example` to `apps/web/.env` and set both values before deploying. `npm run dev` and non-production modes are not checked.

`npm run deploy` builds the site, runs `npm run sync:sitemap-live` (downloads `https://flashmovies.xyz/sitemap.xml` and its child sitemaps into `dist/`, unchanged), then `firebase deploy --only hosting`.

Firebase Hosting `predeploy` runs `node scripts/sitemap/guard-live.js`. The guard fetches the live sitemap and refuses the deploy if `dist/sitemap.xml` or any child sitemap has an older max `lastmod` or fewer URLs than live. A failed live fetch fails the deploy as well. Set `SITEMAP_GUARD_SKIP=1` to bypass the guard.

`npm run deploy:sitemap` still regenerates sitemaps before the hosting deploy. Existing URLs keep their previous `lastmod`; new URLs use the run date. The guard allows that publish when the generated files are not older or smaller than live.

## Monthly sitemap deploy

Do this before or with the monthly sitemap deploy. The crawler homepage "Popular titles" block is Worker-only. Do not add it back to the SPA.

1. In Google Search Console, take the `/movie-info` URLs with the most impressions.
2. Update `workers/prerender-worker/src/popular-titles.json`. Each entry is an `id`, a `type` (`movie`, `tv`, or `person`), and a `title` for the link label. Use the TMDB display title (`title`, otherwise `name`, otherwise `original_title`). If an id stays on the list, keep the title already stored for it.
3. Bump `CACHE_KEY_VERSION` in `workers/prerender-worker/wrangler.toml` so cached crawler HTML is not reused.
4. Redeploy the Worker from `workers/prerender-worker` (`npm test`, then `npx wrangler deploy`).
5. From `apps/web`, deploy the sitemap: `npm run deploy:sitemap`.
