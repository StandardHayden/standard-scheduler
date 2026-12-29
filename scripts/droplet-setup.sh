#!/usr/bin/env bash
# Idempotent setup for a fresh Ubuntu 24.04 droplet.
# The GitHub repo is private. Provide either:
#   DEPLOY_KEY=/root/.ssh/standard-scheduler  (read-only deploy key already installed)
#   GITHUB_TOKEN=...                          (fine-grained token with contents:read)
# Optional:
#   REPO_DIR=/opt/standard-scheduler
#   BRANCH=cursor/standard-scheduler-v1-4a99
#   ENV_FILE=/root/standard-scheduler.env
set -euo pipefail

REPO_DIR="${REPO_DIR:-/opt/standard-scheduler}"
BRANCH="${BRANCH:-cursor/standard-scheduler-v1-4a99}"
ENV_FILE="${ENV_FILE:-/root/standard-scheduler.env}"
BACKUP_DIR="/var/backups/standard-scheduler"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run as root." >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y ca-certificates curl git ufw

if ! command -v docker >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  . /etc/os-release
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
fi

systemctl enable --now docker

if ! swapon --show | grep -q '/swapfile'; then
  if [[ ! -f /swapfile ]]; then
    fallocate -l 1G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=1024
    chmod 600 /swapfile
    mkswap /swapfile
  fi
  swapon /swapfile
fi
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab

ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

clone_url="https://github.com/StandardHayden/standard-scheduler.git"
if [[ -n "${GITHUB_TOKEN:-}" ]]; then
  clone_url="https://x-access-token:${GITHUB_TOKEN}@github.com/StandardHayden/standard-scheduler.git"
elif [[ -n "${DEPLOY_KEY:-}" ]]; then
  export GIT_SSH_COMMAND="ssh -i ${DEPLOY_KEY} -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
  clone_url="git@github.com:StandardHayden/standard-scheduler.git"
fi

if [[ ! -d "${REPO_DIR}/.git" ]]; then
  git clone --branch "${BRANCH}" "${clone_url}" "${REPO_DIR}"
else
  git -C "${REPO_DIR}" fetch origin "${BRANCH}"
  git -C "${REPO_DIR}" checkout "${BRANCH}"
  git -C "${REPO_DIR}" pull --ff-only origin "${BRANCH}"
fi

if [[ -f "${ENV_FILE}" ]]; then
  install -m 600 "${ENV_FILE}" "${REPO_DIR}/.env"
elif [[ ! -f "${REPO_DIR}/.env" ]]; then
  echo "Missing ${ENV_FILE}. Copy .env.droplet.example, fill secrets, and rerun." >&2
  exit 1
fi

cd "${REPO_DIR}"
docker compose up -d --build

mkdir -p "${BACKUP_DIR}"
cat > /etc/cron.d/standard-scheduler-backup <<EOF
15 3 * * * root cd ${REPO_DIR} && docker compose exec -T postgres pg_dump -U scheduler scheduler | gzip > ${BACKUP_DIR}/scheduler-\$(date +\%F).sql.gz
EOF
chmod 644 /etc/cron.d/standard-scheduler-backup

echo "Setup complete. Check: curl -fsS http://127.0.0.1/healthz"
