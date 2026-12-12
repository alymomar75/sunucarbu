# SunuCarbu reports Worker

The Worker is deployed at
`https://sunucarbu-reports.alymomardiallo75.workers.dev`. It proxies the public
reports API so the JSONBin master key is never sent to visitors' browsers.
The production Worker stores `JSONBIN_MASTER_KEY` as a Cloudflare secret and
uses two rate-limit bindings. Do not put the key in `wrangler.toml`,
`reports-config.js`, or chat messages.

For future deployments from the repository root:

1. If rotating the JSONBin key, replace it in JSONBin and update the
   `JSONBIN_MASTER_KEY` Worker secret in Cloudflare.
2. Run `npx wrangler login`.
3. Run `npx wrangler deploy --config wrangler.toml`.
4. Keep `window.SUNUCARBU_REPORTS_API` in `reports-config.js` set to the
   deployed Worker URL.
5. After publishing site changes, check that `GET <Worker URL>/reports`
   succeeds from the site and that a report submission updates the shared map.

The Cloudflare rate limits are approximate and are applied per Cloudflare
location.
