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

## Quick Start (Local Development)

### Prerequisites
- Node.js 18+ & npm
- Python 3.12+ with [uv](https://astral.sh/uv) installed

### 1. Start Backend (FastAPI + `uv`)
```bash
cd backend
uv run python main.py
```
Backend API will start at: `http://localhost:8000` (API docs at `http://localhost:8000/docs`).

### 2. Start Frontend Dev Server
```bash
cd frontend
npm run dev
```
Open `http://localhost:5173` on your browser.

---

## Production Deployment (Docker Compose)

Run both the frontend PWA and backend API from a single command:

```bash
docker compose up -d
```
Your app will be live at `http://localhost:8000`.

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
