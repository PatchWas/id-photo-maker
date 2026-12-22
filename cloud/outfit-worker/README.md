# Cloud AI outfit Worker (opt-in)

A small Cloudflare Worker behind the Outfit tab's **Better quality (cloud)** switch. The app
sends a head-and-shoulders copy of the photo (under 512×512, JPEG); the Worker asks
**FLUX.2 [klein] 4B** (Black Forest Labs, Apache-2.0) on **Cloudflare Workers AI** to change the
clothes and sends the picture back. The app keeps only the new clothes: the face, the hair and
the background stay the user's own pixels.

- The switch shows only on a site built with `VITE_CLOUD_OUTFIT_URL`. There it is the first
  choice, but nothing is sent until the user agrees in a dialog (once; "Use this device instead"
  turns it off). When the day's free allowance is used up (Workers AI error 3036, the Worker answers
  429 `quota`), the app makes outfits with the on-device model until 00:00 UTC (07:00 in Thailand);
  any other cloud error also falls back to the on-device model for that outfit.
- Nothing is stored. The Worker keeps no copy, and Cloudflare lists the model with zero data
  retention (https://developers.cloudflare.com/workers-ai/models/flux-2-klein-4b/).
- Prompts are fixed in `src/index.ts`. Callers pick outfit 0, 1 or 2, not free text, so the
  Worker can't be used as a general image generator.
- Guards: allowed origins only (`ALLOWED_ORIGINS`, plus localhost for testing), 6 requests per
  minute per IP address, input size checks, and an optional Cloudflare Turnstile bot check.

## Cost

Workers AI gives 10,000 free "neurons" a day. One outfit at the app's full size (about
1024×960 out, one input picture) is about 110 neurons, so roughly **90 outfits a day free**.
On the free Workers plan, requests past the daily allowance fail instead of being charged, and
the app switches to the on-device model for the rest of the day. On the paid plan the extra is $0.011 per 1,000 neurons, about
$0.0012 an outfit. Prices read 22 Dec 2026 from
https://developers.cloudflare.com/workers-ai/platform/pricing/ — check them again before you
rely on them.

## Deploy (one time, about 15 minutes)

You need Node.js 20 or newer and a free Cloudflare account (https://dash.cloudflare.com/sign-up).

1. Deploy the Worker:
   ```sh
   cd cloud/outfit-worker
   npm install
   npx wrangler login      # opens the browser to sign in to Cloudflare
   npx wrangler deploy
   ```
   It prints the Worker's address, such as `https://idp-outfit.<your-name>.workers.dev`.
2. Bot check (recommended): in the Cloudflare dashboard open **Turnstile → Add widget**. Name it
   "ID Photo Maker", add the hostname `patchwas.github.io`, mode **Managed**. Copy both keys, then
   ```sh
   npx wrangler secret put TURNSTILE_SECRET   # paste the secret key
   ```
3. Tell the site where the Worker is: on GitHub open the repository's
   **Settings → Secrets and variables → Actions → Variables** and add
   - `VITE_CLOUD_OUTFIT_URL` = the Worker address from step 1
   - `VITE_TURNSTILE_SITEKEY` = the Turnstile site key from step 2 (leave it out if you skipped step 2)
4. Re-run the latest **Deploy to GitHub Pages** workflow (Actions tab → the run → Re-run all jobs),
   or merge any change to `main`. The Outfit tab then shows **Better quality (cloud)**.

To turn the feature off, delete the `VITE_CLOUD_OUTFIT_URL` variable and redeploy the site, or
run `npx wrangler delete` to remove the Worker.

If you host the site somewhere else, add its address to `ALLOWED_ORIGINS` in `wrangler.toml`
(comma-separated) and to the Turnstile widget's hostnames, then deploy again.

## Test

`npx vitest run cloud` from the repository root runs the Worker's tests with a fake model.
`npm run dev` here runs the Worker on Cloudflare (`wrangler dev --remote`; Workers AI has no
local mode); start the app with `VITE_CLOUD_OUTFIT_URL=http://localhost:8787 npm run dev`.
