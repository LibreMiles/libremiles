# Documentation site

**Implemented.** The handbook builds from the Markdown in `docs/`. Docusaurus configuration and its lockfile live in `docs/site/`. Links between guides are checked during the build. Links to repository files outside `docs/` are rewritten to GitHub only when that path exists on a remote ref GitHub can serve.

If the path already exists on `main`, the link uses `main`. If the path exists only on a pushed feature branch, a local or pull-request preview uses that branch. After the change merges, the next `main` build switches those links back to `main`.

A local commit that has not been pushed is not on GitHub. Pinning a link to that unpublished SHA returns 404, even when the file exists in the checkout. Uncommitted files are also absent from GitHub. In those cases the handbook keeps the checkout-relative source link, and **Edit this page** is omitted until the file exists on `main` or on the pushed branch. GitHub then shows the last pushed content, not uncommitted local edits.

```mermaid
flowchart LR
    Markdown["docs/*.md"] --> Build["Docusaurus build and link check"]
    Build --> PR["Pull request: build only"]
    Build --> Main["Push to main: deploy"]
    Main --> Pages["Cloudflare Pages libremiles-docs"]
    Pages --> Site["docs.libremiles.com"]
    classDef hold stroke-width:1.5px
    classDef ok stroke-width:1.5px
    classDef private stroke-width:1.5px
    classDef public stroke-width:1.5px
    class PR hold
    class Main ok
    class Pages private
    class Site public
```

## Preview and build

Use Node.js 24. From the repository root:

```sh
make docs-install # first run or after dependencies change
make docs-build   # build the static site and check links
make docs-test    # rebuild and check key pages and the search index
make docs-serve   # preview the last build
```

Open [the local preview](http://127.0.0.1:3000/), or override the port with `make docs-serve DOCS_PORT=3001`. The static output is `docs/site/build/`. For a live preview while editing Markdown, use `npm run start --prefix docs/site` instead.

`make docs-test` checks that key handbook routes render and appear in the search index.

## Images and diagrams

Markdown images open in an enlarged overlay on click. Images outside links can also be focused and opened with Enter or Space. Escape closes the overlay.

Mermaid diagrams open in a viewer with zoom, pan and reset. Drag with a pointer or touch to pan. Use the toolbar, mouse wheel, or the + and - keys to zoom. Press 0 to reset or Escape to close. The viewer follows the selected light or dark theme.

Diagram colors mark meaning, not decoration. The same roles are used on every page:

<ul class="diagram-legend">
  <li class="ok"><span></span> Success or completed gate</li>
  <li class="bad"><span></span> Failure, rejection, or preserved last-good state</li>
  <li class="warn"><span></span> Partial, paused, or fallback path</li>
  <li class="hold"><span></span> Waiting, unknown, or sample-only</li>
  <li class="private"><span></span> Private or owner-scoped data</li>
  <li class="public"><span></span> Public or reader-facing surface</li>
  <li class="planned"><span></span> Planned, not implemented</li>
</ul>

## Publishing on Cloudflare Pages

The [documentation workflow](../.github/workflows/deploy-docs.yml) checks the build on relevant pull requests and deploys documentation changes on `main`. It uploads the static output to the Direct Upload project **libremiles-docs** in the LibreMiles Cloudflare account. The website deploys through its own workflow. Publishing the handbook does not deploy Supabase or the mobile app.

For the initial setup or recovery in a new Cloudflare account:

1. Create a **Direct Upload** Pages project named `libremiles-docs` with `main` as its production branch. See [Cloudflare Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/).
2. In GitHub’s `production` environment, use the existing `CLOUDFLARE_ACCOUNT_ID` variable and the `CLOUDFLARE_API_TOKEN` secret. The token needs Cloudflare Pages Edit in the LibreMiles account. See [Cloudflare’s CI setup](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/).
3. Open the Pages project’s **Custom domains**, enter `docs.libremiles.com`, and confirm the DNS record Cloudflare proposes. Associate the domain with the Pages project before routing traffic. See [Cloudflare custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/).
4. Run **Build and deploy documentation** on `main` or merge a docs change. Check the run in GitHub Actions, then open [the handbook](https://docs.libremiles.com/) once the domain is active. Verify the Wallet and Feed pages and search.

When changing Wallet, Feed, authentication, or deployment behavior, update the relevant handbook page in the same PR. Put plans and decisions on the wiki and link to them when they explain a tradeoff.
