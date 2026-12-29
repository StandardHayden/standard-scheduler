# Deploy Standard Scheduler on DigitalOcean App Platform

This guide is for a person or another agent deploying this repo. Do not commit secret values.

## What this app needs

- Node 20
- A Postgres database. On DigitalOcean, use a managed Postgres cluster or the App Platform dev database in `.do/app.yaml`.
- The app listens on `PORT` (default `8080`) and `0.0.0.0`.
- `GET /healthz` returns `{"ok":true}` when the database answers.

The app is public. Customer pages such as `/book/<tech>/<event>` do not require a password. `/admin`, `/tech`, and `GET /api/bookings` require `STAFF_PASSWORD`.

On startup the app runs SQL files in `migrations/` against `DATABASE_URL`. Do not rely on local disk. `.pglite/` is only for local development when `DATABASE_URL` is unset.

## Before you deploy

PR #1 is on branch `cursor/standard-scheduler-v1-4a99`. `.do/app.yaml` points at `main`.

Choose one:

1. Merge PR #1 to `main`, then deploy `main`.
2. Leave the PR open and change `services.web.github.branch` in `.do/app.yaml` to `cursor/standard-scheduler-v1-4a99` before creating the app.

## Environment variables

| Name | Secret? | Value |
| --- | --- | --- |
| `NODE_ENV` | no | `production` |
| `PORT` | no | `8080` |
| `DATABASE_URL` | yes, injected | `${db.DATABASE_URL}` from the database component |
| `STAFF_PASSWORD` | yes | Staff login password. Set it in App Platform. |
| `GRAPH_CLIENT_SECRET` | yes | Entra client secret **Value**, not the Secret ID |
| `GRAPH_TENANT_ID` | no | `b2050f50-12ec-4411-9c63-7531d5de553f` |
| `GRAPH_CLIENT_ID` | no | `a9506a9b-3672-4f0e-bd1f-9af7109adbeb` |
| `GRAPH_MAILBOX` | no | `support@standardcomputer.com` |
| `GRAPH_NOTIFY_TO` | no | `support@standardcomputer.com` |
| `GRAPH_CALENDAR_ID` | no | Leave empty for the default calendar |
| `PUBLIC_BASE_URL` | no | Optional public URL, for example `https://book.standardcomputer.com` |
| `DATABASE_CA_CERT` | no | Optional PEM for the DigitalOcean database CA, if you want certificate verification |

`DATABASE_URL` from DigitalOcean usually includes `sslmode=require`. The app enables SSL for that setting.

## Create the app with doctl

Install and authenticate `doctl`, then from the repo root:

```bash
doctl apps create --spec .do/app.yaml
```

Then set the secret values. Replace the app id and the secret values. Do not echo the secrets into logs or the repo.

```bash
doctl apps list
doctl apps update <app-id> --spec .do/app.yaml
```

In the control panel, open the app → Settings → App-Level Environment Variables, or the `web` component environment variables, and set `STAFF_PASSWORD` and `GRAPH_CLIENT_SECRET` as encrypted secrets.

If you deploy from the PR branch, update the spec branch first:

```yaml
github:
  repo: StandardHayden/standard-scheduler
  branch: cursor/standard-scheduler-v1-4a99
```

## Custom domain

1. In App Platform, open the app → Settings → Domains → Add Domain.
2. Enter `book.standardcomputer.com`.
3. At the DNS host for `standardcomputer.com`, create a CNAME from `book` to the App Platform hostname shown in the control panel, often something like `standard-scheduler-xxxxx.ondigitalocean.app`.
4. Wait for the certificate to become active.
5. Set `PUBLIC_BASE_URL` to `https://book.standardcomputer.com` if you want copied booking links to use that host.

## Verify

Replace `<app-url>` with the App Platform URL or the custom domain.

```bash
curl -fsS https://<app-url>/healthz
```

Expect `{"ok":true}`.

Then:

1. Open `https://<app-url>/book/standard/computer-installation` and confirm the public calendar loads without a password.
2. Open `https://<app-url>/admin` and confirm it redirects to `/staff/login`.
3. Sign in at `/staff/login` with `STAFF_PASSWORD`.
4. On `/admin`, click **Send test notification**. A success means Graph mail and calendar both worked. A failure shows the Graph step and error code.

## Roll back

1. `doctl apps list-deployments <app-id>`
2. In the control panel, open the app → Activity, choose the last good deployment, and use Rollback if it is offered.
3. Or redeploy a known good commit:

```bash
doctl apps create-deployment <app-id> --force-rebuild
```

To pin a previous commit, set the GitHub branch or commit in the app spec and deploy again. Database migrations in this repo are additive. Rolling back app code does not undo schema changes.

## Local Docker check

```bash
docker build -t standard-scheduler .
docker run --rm -p 8080:8080 \
  -e PORT=8080 \
  -e NODE_ENV=production \
  -e STAFF_PASSWORD=local-only \
  -e DATABASE_URL=postgres://scheduler:scheduler@host.docker.internal:5432/scheduler \
  standard-scheduler
curl -fsS http://127.0.0.1:8080/healthz
```
