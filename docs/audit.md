# Dynamic Menu audit · 17 December 2026

**Decision — suitable for local evaluation. Hold production deployment.** Tests ran against Amazon DynamoDB Local and Redis 7 on Docker Desktop, FastAPI on Python 3.12, Vite/React, and Edge via Playwright. No AWS account or hosted website was modified.

| Suite | Passed | Failed |
|---|---:|---:|
| pytest, including Uvicorn subprocesses | 37 | 0 |
| Vitest and React Testing Library | 5 | 0 |
| Playwright Edge | 2 | 0 |
| **Final total** | **44** | **0** |

Additional checks outside these totals passed. TypeScript and Vite production build, Ruff, Docker builds and Compose startup, /health, anonymous public HTTP request through Nginx, packaged Edge login and logout. npm audit --omit=dev reported zero known vulnerabilities at run time. Pytest emitted a Starlette warning about future replacement of httpx in TestClient. Vite emitted module directive warnings during bundling.

## Reproduced failures and fixes

Initial pytest run had 18 passes and 8 failures. The snapshot writer formatted DynamoDB Decimal positions with an integer format specifier. It now converts positions to integers before building ordered keys. All 26 tests then passed.

Four further targeted tests failed before fixes. Each passed after correction.

1. Nested reorder with omitted parent promoted the child. Reorder now passes only explicitly supplied fields and requires a position.
2. An incomplete PUT reset parent and order. Replacement now requires both values. PATCH preserves unspecified fields.
3. Public payload included internal author and tenant metadata. A dedicated recursive public schema removes it.
4. Stale role updates could overwrite changes. Conditional version checks now guard grant and assignment changes. The UI supplies current versions.

All 30 backend cases then passed. Seven additional tests covered cache outage, pagination, tenant separation, 51-item batches, origin and revision enforcement, subtree disabling and external URL validation. Final totals count only the last suite runs.

## Acceptance evidence

| # | Local result | Evidence |
|---|---|---|
| 1 | Pass | Parent ID and ordered children read back through API |
| 2 | Pass | 12 nested levels traversed and 11 ancestors checked |
| 3 | Pass | Self, descendant and missing parents rejected. Duplicate ID validation tested |
| 4 | Pass | Parent moved with child and grandchild IDs intact |
| 5 | Pass | Default reject, child promotion and recursive removal |
| 6 | Pass | Edge dragged a branch, reloaded and verified order. Repository read verified sort order |
| 7 | Pass | Anonymous website changed after publish without reload |
| 8 | Pass | Redis key present during draft edit, deleted on publish. Connection failure fell back to database |
| 9 | Pass | Actual HTTP event stream delivered revisions 0 and 2. Private stream rejected anonymous access |
| 10 | Pass | Reader denied all tested mutation classes. Restricted updater denied implicit move and reorder |
| 11 | Pass | Anonymous publish denied by API and browser request. Logout and refresh replay tested |
| 12 | Pass | Captured key queries, checked child prefix and guarded against Scan. Primary index supports both patterns |
| 13 | Pass | Two writers with same revision raced. One committed and one received 409. Stale grants rejected |
| 14 | Pass | Anonymous navigation stayed on prior release. Injected commit failure left draft and public unchanged |
| 15 | Pass | Earlier recursive snapshot restored as new release. Edge confirmed public rollback |
| 16 | Pass | Empty group renders no links. Source inspection found administrative controls only, with public links from API. Fixtures and docs contain examples |
| 17 | Pass | Uvicorn stopped and restarted, cache key evicted and published tree read back. Database disaster recovery remains untested |

## Release risks

- Actual AWS IAM, managed Redis, TLS, secrets delivery, remote latency, backup restoration and multi-instance behavior remain unverified. Run the staging runbook and independent security assessment before exposure.
- Configurable depth defaults to 64 and is capped at 100. The suite exercised 12. Each edit stages all nodes. Retained snapshots include abandoned writes. Implement retention and safe garbage collection and benchmark target group sizes and write rates.
- SSE reads the group head every two seconds per connection. Private streams also recheck authentication. Benchmark cost and throughput, add shared fan-out for high connection counts, and validate proxy timeouts and edge throttling.
- Menu audit covers menu mutations. Security administration needs separate durable audit and operational monitoring. No password recovery, MFA or SSO workflow is provided.
- Browser coverage is Edge including a mobile viewport. Cross-browser, assistive technology and sustained load testing remain open. Website content is a routing shell for navigation integration. External destinations were validated syntactically, not probed for availability.
- Local data is intentionally empty. Test records were isolated from the development tenant. The source checkout and distribution archive exclude local credentials from version control.
