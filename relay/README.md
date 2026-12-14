# Relay: watch-together-bp8.pages.dev

Some Nigerian networks can't connect to Render, so the app is served through
Cloudflare (reachable everywhere). See `public/_worker.js`. Free plan.

Deploy (only needed when `_worker.js` changes), from this repo's root:

    npx wrangler pages deploy relay/public --project-name watch-together --branch main
