# Third-party software

Insider Ledger runs on Atlassian Forge and has no other runtime dependencies besides React.

## Shipped with the app

| Package | Version | Licence |
|---|---|---|
| `@forge/api` | 8.5.0 | Atlassian Developer Terms |
| `@forge/bridge` | 7.3.0 | Atlassian Developer Terms |
| `@forge/events` | 3.0.10 | Atlassian Developer Terms |
| `@forge/kvs` | 2.1.2 | Atlassian Developer Terms |
| `@forge/react` | 12.5.0 | Atlassian Developer Terms |
| `@forge/realtime` | 1.0.3 | Atlassian Developer Terms |
| `@forge/resolver` | 2.0.2 | Atlassian Developer Terms |
| `@forge/sql` | 4.0.10 | Atlassian Developer Terms |
| `react` | 18.3.1 | MIT |

The `@forge/*` packages are published by Atlassian under the
[Atlassian Developer Terms](https://developer.atlassian.com/platform/marketplace/atlassian-developer-terms/).

## Used only to build and test

| Package | Version | Licence |
|---|---|---|
| `esbuild` | 0.24.2 | MIT |
| `typescript` | 5.9.3 | Apache-2.0 |
| `vitest` | 2.1.9 | MIT |
| `@types/node` | 22.20.5 | MIT |
| `@types/react` | 18.3.31 | MIT |

Their transitive dependencies are under permissive licences (Apache-2.0, MIT, BSD-2-Clause, BSD-3-Clause, ISC,
BlueOak-1.0.0, 0BSD, Python-2.0), apart from the Forge packages above.

`tools/verify.html` is built from this repository's own code only; it loads nothing from the network.
