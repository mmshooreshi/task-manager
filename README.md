# WANDOS Tasks — Offline-First PWA & Mobile App

A modern, fast, and offline-first Task Manager Progressive Web App (PWA) designed to look, feel, and function like a native mobile app on both **iOS** and **Android**, with multi-device cloud synchronization.

---

## Features

- 📱 **Native Mobile Feel**: Full-screen standalone mode (`display: standalone`), iOS safe-area handling (notch / Dynamic Island), tactile buttons, and bottom tab navigation bar.
- ⚡ **Offline-First Resilience**: Powered by IndexedDB and Service Worker caching. View, create, check off, and edit tasks with zero network connection; changes automatically queue and sync to the cloud backend once reconnected.
- 🔄 **Real-Time Multi-Device Sync**: Use simultaneously on your iPhone, Android phone, Mac, and PC with instant JWT-backed synchronization.
- 📋 **Flexible Workspaces & Views**:
  - **Today View**: Focused daily checklist with overdue highlights.
  - **Upcoming**: Filter tasks by future deadlines.
  - **Interactive Kanban Board**: Drag/move tasks between *To Do*, *In Progress*, and *Completed*.
  - **Custom Projects**: Organize by categories (Work, Personal, etc.) with custom color palettes.
  - **Subtask Checklists**: Break down complex tasks into nested items with visual progress tracking.
  - **Tags & Search**: Instant client-side search across titles, descriptions, and tags.
- 🐍 **Modern Python Backend**: Built with **FastAPI** + **SQLModel** (SQLite with WAL mode or PostgreSQL), managed strictly via **`uv`**.
- 🐳 **Single-Container Deployment**: Multi-stage Docker build packaging both the PWA frontend and Python API into one lightweight image.

---

## Deploy (one command)

Needs Docker (Docker Desktop on Windows/Mac, or Docker Engine on Linux).

```bash
./deploy.sh          # Linux / macOS
.\deploy.ps1         # Windows PowerShell
```

The first run creates `.env` from `.env.example`, builds one image (PWA + API) and starts it on
`http://localhost:8000`. **The first account that signs up becomes the admin.** Everything that
must survive restarts lives in `./data` (database, uploads, generated secret key, backups).

| Command | What it does |
|---|---|
| `./deploy.sh update` | Back up, rebuild and restart after pulling new code |
| `./deploy.sh backup` | Write `data/backups/wandos-backup-<time>.zip` (DB + uploads) |
| `./deploy.sh admin` | Create an admin or reset an admin's password |
| `./deploy.sh logs` / `stop` | Follow logs / stop everything |

Optional extras, switched on in `.env`:

- **HTTPS**: `COMPOSE_PROFILES=https` and `DOMAIN=tasks.example.com` runs Caddy with automatic Let's Encrypt certificates.
- **Postgres**: `COMPOSE_PROFILES=postgres`, set `POSTGRES_PASSWORD` and uncomment `DATABASE_URL`.
- **Pre-made admin**: set `ADMIN_EMAIL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD` before the first start.

Database migrations run automatically on start (databases from the old version are upgraded in place;
the oldest existing user becomes admin and old projects stay private to their creator).

## Admin & roles

Admins get an **Admin** section: people (add, disable, reset password, change role), projects & access,
workspace settings (sign-up on/off, default role), backups and an activity log.

| Workspace role | Can |
|---|---|
| Admin | Everything, including the admin panel |
| Member | Create projects; edit tasks in projects they can access |
| Viewer | Read and comment |

Projects are **team** (everyone can see; members edit) or **private** (only listed members and admins).
Per-project roles are owner (manage project and members), editor and viewer.

Command line inside the container: `docker compose exec app python -m app.cli <migrate|create-admin|reset-password|backup|restore>`.

## Local Development

Prerequisites: Node.js 20+, Python 3.12+ with [uv](https://astral.sh/uv).

```bash
cd backend && uv run python main.py      # API on http://localhost:8000 (docs at /docs)
cd frontend && npm install && npm run dev # PWA on http://localhost:5173 (proxies /api)
```

---

## Installing on Mobile Devices (iOS & Android)

### On iOS (iPhone / iPad)
1. Open Safari and navigate to your deployed app URL (e.g. `https://tasks.yourdomain.com`).
2. Tap the **Share** button (box with an arrow pointing up at the bottom).
3. Scroll down and tap **"Add to Home Screen"**.
4. Tap **Add**. The app will now launch full-screen with no browser navigation bar, native status bar blending, and offline support.

### On Android
1. Open Google Chrome and navigate to your deployed app URL.
2. Tap the **Install App** popup banner at the bottom (or tap the 3 dots in the top-right and select **"Install app"** / **"Add to Home screen"**).
3. The app is installed as a native WebAPK with full offline launch capabilities.

---

## Automated Verification

Run backend test suite:
```bash
cd backend
uv run pytest -q
```
Verify frontend build:
```bash
cd frontend
npm run build
```
