#!/usr/bin/env sh
# WANDOS Tasks deploy helper.
#   ./deploy.sh            build and start (first run creates .env)
#   ./deploy.sh update     pull latest code, rebuild, restart
#   ./deploy.sh backup     write a backup zip into ./data/backups
#   ./deploy.sh admin      create or reset an admin account
#   ./deploy.sh logs       follow the app logs
#   ./deploy.sh stop       stop everything
set -e
cd "$(dirname "$0")"

ensure_env() {
  if [ -f .env ] && grep -q "VIKUNJA_" .env && ! grep -q "APP_PORT" .env; then
    mv .env .env.vikunja-old
    echo "Moved an old Vikunja .env aside to .env.vikunja-old"
  fi
  if [ ! -f .env ]; then
    cp .env.example .env
    echo "Created .env from .env.example (edit it any time, then run ./deploy.sh again)."
  fi
  mkdir -p data
}

case "${1:-up}" in
  up)
    ensure_env
    docker compose up -d --build
    port=$(grep -E '^APP_PORT=' .env | cut -d= -f2); port=${port:-8000}
    echo ""
    echo "WANDOS Tasks is starting on http://localhost:${port}"
    echo "No admin yet? The first account you sign up becomes admin."
    ;;
  update)
    git pull --ff-only || true
    docker compose exec app python -m app.cli backup || true
    docker compose up -d --build
    ;;
  backup) docker compose exec app python -m app.cli backup ;;
  admin)
    printf "Admin email: "; read -r email
    printf "Username: "; read -r username
    docker compose exec app python -m app.cli create-admin --email "$email" --username "$username"
    ;;
  logs) docker compose logs -f app ;;
  stop) docker compose down ;;
  *) echo "Usage: ./deploy.sh [up|update|backup|admin|logs|stop]"; exit 1 ;;
esac
