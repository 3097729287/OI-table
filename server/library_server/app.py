from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from .auth import router as admin_router
from .config import Settings, load_settings
from .errors import ApiError
from .routes import router
from .service import LibraryService
from .sessions import AdminSessions
from .store import LibraryStore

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

    @app.exception_handler(ApiError)
    async def api_error(_request: Request, error: ApiError):
        headers = {"WWW-Authenticate": 'Bearer realm="OI-table"'} if error.status == 401 else None
        return JSONResponse(status_code=error.status, content=error.body, headers=headers)

    return app
