import logging
import os
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from sqlmodel import Session
from app.core.config import settings
from app.database import engine, run_migrations
from app.core.workspace import bootstrap_admin
from app.api.auth import router as auth_router
from app.api.projects import router as projects_router
from app.api.tasks import router as tasks_router
from app.api.admin import router as admin_router
from app.api.hub import router as hub_router, start_printer_links
from app.api.library import router as library_router
from app.api.push import router as push_router
from app.core.printer_link import printers

logging.basicConfig(level=logging.INFO)
VERSION = "2.0.0"


@asynccontextmanager
async def lifespan(app: FastAPI):
    if os.getenv("WANDOS_SKIP_MIGRATIONS") != "1":
        run_migrations()
        with Session(engine) as session:
            bootstrap_admin(session)
            start_printer_links(session)
    yield
    printers.stop_all()


app = FastAPI(title=settings.PROJECT_NAME, version=VERSION, lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

for r in (auth_router, projects_router, tasks_router, admin_router, hub_router, library_router, push_router):
    app.include_router(r, prefix="/api")


@app.get("/health", tags=["system"])
def health_check():
    return {"status": "ok", "app": settings.PROJECT_NAME, "version": VERSION}


@app.get("/api/{rest:path}", include_in_schema=False)
def api_not_found(rest: str):
    return JSONResponse({"detail": "Not found"}, status_code=404)


# Serve the built PWA (frontend/dist) from the same server in production
FRONTEND_DIST_DIR = os.getenv("FRONTEND_DIST") or os.path.join(
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "frontend", "dist"
)

if os.path.exists(FRONTEND_DIST_DIR):
    assets = os.path.join(FRONTEND_DIST_DIR, "assets")
    if os.path.isdir(assets):
        app.mount("/assets", StaticFiles(directory=assets), name="assets")

    dist_root = os.path.realpath(FRONTEND_DIST_DIR)

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str):
        file_path = os.path.realpath(os.path.join(dist_root, full_path))
        if full_path and file_path.startswith(dist_root) and os.path.isfile(file_path):
            headers = {"Cache-Control": "no-cache"} if full_path in ("sw.js", "manifest.webmanifest") else None
            return FileResponse(file_path, headers=headers)
        return FileResponse(os.path.join(dist_root, "index.html"), headers={"Cache-Control": "no-cache"})
