// Runs only for /assets/* (see run_worker_first in wrangler.jsonc); every
// other path is served straight from the static assets, with index.html as
// the single-page-app fallback.
//
// /assets/ holds only Vite's hashed build files. A tab opened before a deploy
// can still ask for a file the deploy removed; the single-page-app fallback
// would answer with index.html, which the browser then fails to run as a
// script, leaving a blank page. A real 404 lets the app's reload-once
// handler (src/lib/staleBuild.js and index.html) fetch the new build.
export default {
  async fetch(request, env) {
    const response = await env.ASSETS.fetch(request)
    const type = response.headers.get('content-type') || ''
    if (response.status === 404 || type.includes('text/html')) {
      return new Response('Not found', {
        status: 404,
        headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
      })
    }
    return response
  },
}
