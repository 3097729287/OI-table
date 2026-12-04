from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from .auth import logged_in, router as admin_router
from .config import Settings, load_settings
from .errors import ApiError
from .routes import management_router, router
from .service import LibraryService
from .sessions import AdminSessions
from .store import LibraryStore

WEB_DIR = Path(__file__).resolve().parents[1] / "web"
PAGE_HEADERS = {
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
}


class WebAssets(StaticFiles):
    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        response.headers["Cache-Control"] = "no-cache"
        return response


def create_app(settings: Settings | None = None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        config = settings if settings is not None else load_settings()
        app.state.admin_token = config.admin_token.encode("utf-8")
        app.state.admin_sessions = AdminSessions()
        app.state.library_service = LibraryService(LibraryStore(config.data_dir))
        yield

    app = FastAPI(title="OI-table 云端题库", lifespan=lifespan)
    app.include_router(admin_router)
    app.include_router(router)
    app.include_router(management_router)
    app.mount("/assets", WebAssets(directory=WEB_DIR / "assets"), name="web-assets")

    @app.get("/", include_in_schema=False)
    def index(request: Request):
        if not logged_in(request):
            return RedirectResponse("/login", status_code=303, headers={"Cache-Control": "no-store"})
        return FileResponse(WEB_DIR / "index.html", headers=PAGE_HEADERS)

    @app.get("/login", include_in_schema=False)
    def login_page(request: Request):
        if logged_in(request):
            return RedirectResponse("/", status_code=303, headers={"Cache-Control": "no-store"})
        return FileResponse(WEB_DIR / "login.html", headers=PAGE_HEADERS)

    @app.exception_handler(ApiError)
    async def api_error(_request: Request, error: ApiError):
        headers = {"Cache-Control": "no-store"}
        if error.status == 401:
            headers["WWW-Authenticate"] = 'Bearer realm="OI-table"'
        return JSONResponse(status_code=error.status, content=error.body, headers=headers)

    return app
