# Website

**Implemented** as a static public site. The pages in [`apps/website/`](../apps/website/) are exported from the LibreMiles Stitch website designs. They use example wallet information. Some copy still describes planned functionality, including provider sync and saved Feed stories. Review product copy and destinations before publishing.

```mermaid
flowchart TD
    Nav["Shared nav on every page"] --> Home["Home"]
    Nav --> Features["Features"]
    Nav --> Start["Getting started"]
    Nav --> Open["Open source"]
    Nav --> Community["Community"]
    Site["apps/website/"] --> Preview["make website · localhost:8000"]
    Site --> Gate{"main push of apps/website, or workflow_dispatch"}
    Gate --> Pages["Cloudflare Pages libremiles"]
    Pages --> Live["libremiles.com and www"]
    classDef public stroke-width:1.5px
    classDef hold stroke-width:1.5px
    classDef ok stroke-width:1.5px
    class Home,Features,Start,Open,Community,Nav,Preview,Live public
    class Site hold
    class Gate,Pages ok
```

Each page keeps the same five-link nav. Local preview and the public site serve the same static files. The handbook deploys through a separate workflow.

From the repository root:

```sh
make website
```

Open [http://localhost:8000/](http://localhost:8000/). Set another port with `make website WEBSITE_PORT=8001`.

| Page | File |
| --- | --- |
| Home | [`index.html`](../apps/website/index.html) |
| Features | [`features.html`](../apps/website/features.html) |
| Getting started | [`getting-started.html`](../apps/website/getting-started.html) |
| Open source | [`open-source.html`](../apps/website/open-source.html) |
| Community | [`community.html`](../apps/website/community.html) |

The website deploys independently from the handbook. See [Operations](operations.md) for the Cloudflare Pages workflow.
