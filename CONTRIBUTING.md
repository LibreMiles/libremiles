# Contributing to LibreMiles

Clone this repository, then follow [local setup and testing](docs/local-testing.md) and [environment setup](docs/environment.md). For a first mobile change run `make mobile-install`, `make mobile-lint`, `make mobile-typecheck` and `make mobile-test-unit` from the root. For the handbook use `make docs-install` and `make docs-test`.

Use synthetic accounts and inert fixtures for [partner integration tests](docs/partner-integrations.md). Never commit credentials, cookies, real member IDs, balances or unmasked captures. Separate fixture evidence from a live, authorized device test in your PR. State what changed, which checks you ran, and what remains untested.

Open a [bug report](https://github.com/LibreMiles/libremiles/issues/new?template=bug.yml) for ordinary defects. Report security issues [privately](SECURITY.md), not in public issues or Discord. The project is [Apache-2.0 licensed](LICENSE).
