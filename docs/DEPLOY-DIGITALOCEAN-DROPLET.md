# Deploy Standard Scheduler on one DigitalOcean Droplet

This is the recommended path: the cheapest option that still makes sense. One Ubuntu droplet runs the app, Postgres, and Caddy. App Platform is the pricier alternative in [DEPLOY-DIGITALOCEAN.md](DEPLOY-DIGITALOCEAN.md).

Do not commit `.env` or secret values.

## Size and region

- Official recommendation: Basic droplet, **$6/month, 1 GiB RAM**, 1 vCPU. This is the cheapest size that makes sense for the app, Postgres, and Caddy together.
- Not recommended: the **$4/month, 512 MiB** droplet. Do not use it for this app.
- The setup script still creates a 1 GB swapfile as a safety margin on the recommended droplet.
- Region: pick the region closest to the dental offices. `nyc3` is a reasonable default for a US Central business only if latency is acceptable; `nyc1` or `nyc3` are fine starting points. The region does not change the app's `America/Chicago` calendar.

## Create the droplet

```bash
doctl compute droplet create standard-scheduler \
  --image ubuntu-24-04-x64 \
  --size s-1vcpu-1gb \
  --region nyc3 \
  --ssh-keys <ssh-key-fingerprint>
```

Note the public IPv4 address.

## DNS

For `book.standardcomputer.com`, create an **A** record pointing at the droplet IPv4 address. Wait until it resolves before expecting HTTPS.

If there is no domain yet, leave `APP_DOMAIN` empty. Caddy then serves plain HTTP on the droplet IP.

## Private repo access

`StandardHayden/standard-scheduler` is private. The droplet needs one of:

- a read-only GitHub deploy key, saved on the droplet, and `DEPLOY_KEY=/root/.ssh/standard-scheduler`
- a fine-grained personal access token with Contents: Read, passed as `GITHUB_TOKEN`

Until PR #1 is merged, deploy branch `cursor/standard-scheduler-v1-4a99`. After merge, use `main`.

## Run the setup script

Copy the filled env file to the droplet first:

```bash
cp .env.droplet.example /tmp/standard-scheduler.env
# edit /tmp/standard-scheduler.env and set STAFF_PASSWORD, GRAPH_CLIENT_SECRET, POSTGRES_PASSWORD
scp /tmp/standard-scheduler.env root@<droplet-ip>:/root/standard-scheduler.env
scp scripts/droplet-setup.sh root@<droplet-ip>:/root/droplet-setup.sh
ssh root@<droplet-ip> 'chmod +x /root/droplet-setup.sh && ENV_FILE=/root/standard-scheduler.env BRANCH=cursor/standard-scheduler-v1-4a99 DEPLOY_KEY=/root/.ssh/standard-scheduler /root/droplet-setup.sh'
```

The script installs Docker and the Compose plugin, creates 1 GB swap, opens ports 22, 80, and 443, clones the repo, copies `.env`, and starts the stack. It also installs a nightly `pg_dump` cron.

Required secrets in `.env`:

- `STAFF_PASSWORD`
- `GRAPH_CLIENT_SECRET` (the Entra secret Value, not the Secret ID)
- `POSTGRES_PASSWORD`

Plain values are already filled in `.env.droplet.example`. Set `APP_DOMAIN=book.standardcomputer.com` and `PUBLIC_BASE_URL=https://book.standardcomputer.com` after DNS works.

## Update

```bash
cd /opt/standard-scheduler
git pull
docker compose up -d --build
```

## Backups and restore

Nightly dumps land in `/var/backups/standard-scheduler/scheduler-YYYY-MM-DD.sql.gz`.

Restore:

```bash
cd /opt/standard-scheduler
gunzip -c /var/backups/standard-scheduler/scheduler-YYYY-MM-DD.sql.gz \
  | docker compose exec -T postgres psql -U scheduler scheduler
```

## Verify

```bash
curl -fsS http://<droplet-ip>/healthz
# or, after DNS and APP_DOMAIN:
curl -fsS https://book.standardcomputer.com/healthz
```

Expect `{"ok":true}`.

1. Open `/book/standard/computer-installation` and confirm the calendar is public.
2. Open `/admin` and confirm it redirects to `/staff/login`.
3. Sign in with `STAFF_PASSWORD`.
4. On `/admin`, click **Send test notification**.

## Cost note

A $6 droplet replaces App Platform plus a database. The App Platform path is about $12/month with a $5 container and a $7 dev database.
