# How the profile cards work

A GitHub Action ([profile.yml](../.github/workflows/profile.yml)) rebuilds the cards on my profile every six hours, and whenever this folder changes.

1. **[collect.mjs](collect.mjs)** asks the GitHub GraphQL API for my activity and saves it to [data/stats.json](../data/stats.json):
   - the contribution calendar for every year since I joined (it already counts private work as totals),
   - my commits on the default branch of every repo I pushed to in the past six months, private and organisation repos included: only when each commit was written,
   - the language mix of those repos, weighted by how many commits I made in each (collected but not shown right now),
   - my public repos, for the "Lately in public" list (minus the ones in `HIDDEN_PUBLIC_REPOS` in collect.mjs).
2. **[render.mjs](render.mjs)** draws each card (the header's Bangkok scenes, temples, lanterns, river and tuk-tuk, live in [bangkok.mjs](bangkok.mjs) and are switched on in `HERO`) as a light and a dark SVG in [assets/](../assets), and refreshes the generated parts of the README (between the `<!-- name:start -->` and `<!-- name:end -->` markers). Everything else in the README is hand-written. It also draws `assets/x-banner.svg`, the same skyline zoomed in at X's 1500×500 for my X header (settings in `BANNER`).
3. **[x-banner.mjs](x-banner.mjs)** sets that banner, turned into `assets/x-banner.png` with `rsvg-convert`, as my X header. See [The X header](#the-x-header).

No dependencies: plain Node 22 (plus `rsvg-convert` for the X header's PNG).

## Privacy

Private repositories only ever leave the API as totals. No private repo name, file or path is written to `stats.json` or the cards, and commit messages are never read.

## The token

The commit numbers need to read my private repos, which the Actions `GITHUB_TOKEN` cannot. They use the `PROFILE_TOKEN` repository secret: a classic personal access token with the `repo` scope (it also covers organisation repos I contribute to). A fine-grained token with read-only **Contents** and **Metadata** on all my repositories works too, but it only sees repos I own.

Without `PROFILE_TOKEN` the job still refreshes the public parts and keeps the last saved commit totals.

GitHub has no API that creates tokens, so [setup-token.sh](setup-token.sh) does the rest around that one step: it opens the token form already filled in (read-only, no expiry), takes the token you paste and saves the secret. `setup-token.sh --gh` skips the form and reuses your `gh` login token instead, which works but can write to all your repos.

## The X header

The banner has no text (X shows my name under the header). The skyline is zoomed in (`BANNER.scale`) and sits on the right edge, so the oldest weeks go under my profile photo in the bottom-left corner.

The Action uploads it with the X API when the image changed, at most once every 20 hours, and saves what it sent in [data/x-banner.json](../data/x-banner.json). The X API is pay-per-use: each update is an upload and a banner change, a few cents a month in all. A failed upload never stops the cards; the next run tries again.

It uses the same X app as Focus Dot's X library (focus-dot repo), so both share its credits, but a different login: Focus Dot signs in with OAuth 2.0 (read-only scopes, and its refresh token rotates, so it can't be shared with the Action), while this uses the app's OAuth 1.0a keys, which never expire. It needs four repository secrets:

1. In the [X Developer Console](https://console.x.com), open that app and change **User authentication settings → App permissions** from **Read** to **Read and write**. Focus Dot asks for its own read-only scopes when it signs in, so its login is not affected.
2. On **Keys and tokens**, copy the **API Key and Secret** (generate them if there are none), then generate an **Access Token and Secret** for @lnmunhoz. Generate the token *after* step 1, or it can only read.
3. Save them as secrets (each command asks for the value):

   ```sh
   gh secret set X_API_KEY
   gh secret set X_API_SECRET
   gh secret set X_ACCESS_TOKEN
   gh secret set X_ACCESS_TOKEN_SECRET
   ```

4. Run the workflow once with **Upload the X header now** ticked: `gh workflow run profile.yml -f force_x_header=true`.

Without the secrets the step just says so and moves on.

## Run it locally

```sh
npm run build   # collect + render, using `gh auth token` when no token is set
npm test        # the pure helpers in stats.mjs, and the X request signing
npm run x-banner:png   # assets/x-banner.svg → .png (needs rsvg-convert: brew install librsvg)
npm run x-banner       # upload it, with the four X_* keys in the environment
```

Times are in `Asia/Bangkok`; change `TIME_ZONE` in [stats.mjs](stats.mjs) if I move.
