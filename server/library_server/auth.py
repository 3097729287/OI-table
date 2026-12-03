import hmac
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .errors import ApiError
from .sessions import SESSION_LIFETIME

router = APIRouter(prefix="/api/admin", tags=["管理员"])
bearer = HTTPBearer(auto_error=False)
Credentials = Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]
COOKIE_NAME = "oi_admin_session"


def token_matches(request: Request, credentials: HTTPAuthorizationCredentials | None) -> bool:
    return credentials is not None and hmac.compare_digest(
        credentials.credentials.encode("utf-8"), request.app.state.admin_token,
    )


def logged_in(request: Request) -> bool:
    return request.app.state.admin_sessions.valid(request.cookies.get(COOKIE_NAME))


def require_same_origin(request: Request):
    origin = request.headers.get("Origin")
    allowed_origin = f"{request.url.scheme}://{request.url.netloc}"
    if (origin is not None and origin != allowed_origin) or request.headers.get("Sec-Fetch-Site") == "cross-site":
        raise ApiError(403, "origin_not_allowed", "请从题库管理页发起此操作。")


def admin(request: Request, credentials: Credentials):
    if token_matches(request, credentials):
        return
    if logged_in(request):
        if request.method not in {"GET", "HEAD"}:
            require_same_origin(request)
        return
    raise ApiError(401, "unauthorized", "请先登录管理员账号。")


@router.post("/session", status_code=204)
def login(request: Request, credentials: Credentials):
    require_same_origin(request)
    if not token_matches(request, credentials):
        raise ApiError(401, "invalid_admin_token", "管理员令牌无效。")
    session = request.app.state.admin_sessions.create(request.cookies.get(COOKIE_NAME))
    response = Response(status_code=204, headers={"Cache-Control": "no-store"})
    response.set_cookie(
        COOKIE_NAME, session, max_age=SESSION_LIFETIME, httponly=True,
        secure=request.url.scheme == "https", samesite="strict",
    )
    return response


@router.delete("/session", status_code=204)
def logout(request: Request):
    require_same_origin(request)
    request.app.state.admin_sessions.revoke(request.cookies.get(COOKIE_NAME))
    response = Response(status_code=204, headers={"Cache-Control": "no-store"})
    response.delete_cookie(
        COOKIE_NAME, httponly=True, secure=request.url.scheme == "https", samesite="strict",
    )
    return response
