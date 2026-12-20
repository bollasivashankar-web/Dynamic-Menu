# AI Knowledge | Dynamic Menu Management System

Manage navigation groups in a React workspace. Create links, nest or reorder branches, edit permissions and preview drafts before publishing. A separate website renders the current published tree. No starter links are inserted. Internal destinations render a basic page using the title and description. Integrate DynamicMenu into your own route components for richer pages.

## Start locally

Use Docker Desktop in Linux container mode with Compose v2. From the repository root in PowerShell, generate local secrets once if there is no .env. The existing local installation already has this file.

```powershell
if (!(Test-Path .env)) {
  function New-MenuSecret {
    $buffer = New-Object byte[] 36
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($buffer)
    [Convert]::ToBase64String($buffer)
  }
  (Get-Content .env.example) -replace '^JWT_SECRET=$',("JWT_SECRET="+(New-MenuSecret)) -replace '^ADMIN_PASSWORD=$',("ADMIN_PASSWORD="+(New-MenuSecret)) | Set-Content -Encoding ascii .env
}
docker compose up -d --build
docker compose ps
```

Open [sign in](http://127.0.0.1:8080/admin/login), [website](http://127.0.0.1:8080/) or [API reference](http://127.0.0.1:8010/docs). Use 127.0.0.1 consistently for cookies and origin checks. Sign in with ADMIN_USER (admin) and ADMIN_PASSWORD from the ignored .env. Initialization creates the Menus table, roles and first administrator once. Changing ADMIN_PASSWORD later does not reset an existing password. To change your password, sign in, open Settings and enter the current password and the new password twice. All sessions end immediately. Use your new password from then on. The bootstrap value in .env is not updated by Settings. To add a user, run `docker compose exec api python -m app.auth alice VIEWER` and enter at least 8 characters at the prompt. Assign roles under Roles and configure grants under Permissions.

1. Select a group or use + to name a new one. Its first save registers it.
2. Choose Add link. Give it a title, slug and internal path or absolute HTTPS address. Icons use Lucide names. Use the row + button for children.
3. Drag a grip to a sibling position or onto ↳ to nest. Alternatively edit Parent and Position. A branch moves as a unit. When deleting a branch choose promote or recursive and confirm.
4. Check Preview and Publish. Open View website in a separate tab. Use a private window for anonymous visibility. The rollback API restores both live navigation and draft. Unsaved edits and the prior working draft are not merged.

Stop with `docker compose stop`, resume with `docker compose start` or `docker compose up -d`. DynamoDB Local uses a named volume. Removing that volume destroys local data.

## Development and testing

Use Python 3.12 and Node 24+ with npm. Keep .env as above. Start in the repository root. Development Vite uses 5173 and proxies to 8000. The Compose web and API pair use 8080 and 8010.

```powershell
docker compose up -d db redis
py -3.12 -m venv .venv
$env:Path=(Resolve-Path .venv/Scripts).Path+';'+$env:Path
python -m pip install -r backend/requirements-dev.txt -c backend/constraints.txt
Set-Location backend
python -m app.auth
python -m pytest -q
ruff check .
Set-Location ../frontend
npm.cmd ci
npm.cmd test
npm.cmd run build
npm.cmd run e2e
```

Playwright uses installed Edge and launches its own API and Vite on dedicated ports 8029 and 5189. To use Chromium run `npx.cmd playwright install chromium` and set `$env:BROWSER_CHANNEL='chromium'`. Pytest creates and deletes a randomized TestMenus table on localhost. Browser tests write to a random tenant in MenuBrowserTests on localhost. Redis DB 1 is reserved for tests.

Run manually in two separate terminals from root after tests.

```powershell
Set-Location backend
../.venv/Scripts/python -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
```
```powershell
Set-Location frontend
npm.cmd run dev -- --host 127.0.0.1 --strictPort
```

Visit http://127.0.0.1:5173/ for the public menu. Choose Sign in to open the workspace. Signed-out visits to /admin return to the homepage. Compose forces local endpoints. In native development set REDIS_URL empty to disable caching.

## Project map

| Location | Responsibility |
|---|---|
| backend/main.py | FastAPI application, CORS, errors, request logging, health |
| backend/app/auth.py | Argon2, JWT rotation, session revocation, RBAC and bootstrap |
| backend/app/tree.py | Pydantic contracts and hierarchy algorithms |
| backend/app/api.py | Versioned routes and SSE |
| backend/app/service.py | Drafts, publication, cache, snapshots and audit |
| backend/app/store.py | Boto3 repository and table provisioning |
| frontend/src | React, TypeScript, Tailwind, Query, Axios, dnd-kit, React Hook Form, Zod, Lucide and React Router |
| backend/tests, frontend/src/menu.test.tsx, frontend/e2e | pytest, Vitest/Testing Library, Playwright |
| infrastructure, docker-compose.yml | IAM template and local services |

See [architecture](docs/architecture.md), [database](docs/database-design.md), [API](docs/api-documentation.md), [security](docs/security.md), [AWS and environment](docs/deployment.md) and [audit](docs/audit.md).

## Troubleshooting

- Startup failure – check `docker compose logs init api`, Docker Linux engine, .env values, ports and free space. Local DynamoDB listens on 8100, Redis on 6381. Initialize again with `docker compose run --rm init`.
- 401 or 403 – check origin, cookies, username and role. Login is limited to 30 attempts per source per minute. Behind an untrusted proxy that counter may be shared.
- 409 – close any stale editor, load the latest draft and reapply the change. Never force the revision.
- 422 – check URL type, slug, parent, depth and If-Match. If public links are missing check publication, visibility, activation and permissions on every ancestor.
- SSE delayed – disable proxy buffering, check /api/v1/events and allow long connections. The client also polls every 30 seconds in active tabs.
