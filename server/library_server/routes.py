from typing import Annotated

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from fastapi.concurrency import run_in_threadpool

from .auth import admin
from .errors import ApiError
from .identity import package_key
from .package import MAX_UPLOAD
from .schemas import (
    AdminLibraryDetails, AdminLibraryList, AdminLibraryMetadata, BatchPublication, DeletionPreview,
    DownloadAvailability, InstallPlan, LibraryDetails, LibraryList, Publication,
)
from .service import LibraryService

def no_store(response: Response):
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(prefix="/api/libraries", tags=["题库"], dependencies=[Depends(no_store)])
management_router = APIRouter(prefix="/api/admin/libraries", tags=["题库管理"],
                              dependencies=[Depends(admin), Depends(no_store)])


def get_service(request: Request) -> LibraryService:
    return request.app.state.library_service


Service = Annotated[LibraryService, Depends(get_service)]


@router.get("")
def list_libraries(service: Service) -> LibraryList:
    return {"libraries": service.list()}


@router.get("/{library_id}")
def library(library_id: str, service: Service) -> LibraryDetails:
    return service.get(library_id.replace("~", "/"))


@router.get("/{library_id}/plan")
def plan(library_id: str, service: Service) -> InstallPlan:
    return service.plan(library_id.replace("~", "/"))


@management_router.get("")
def admin_list_libraries(service: Service) -> AdminLibraryList:
    return {"libraries": service.admin_list()}


@management_router.get("/{library_id}")
def admin_library(library_id: str, service: Service) -> AdminLibraryDetails:
    return service.admin_get(library_id.replace("~", "/"))


@management_router.get("/{library_id}/plan")
def admin_plan(library_id: str, service: Service) -> InstallPlan:
    return service.admin_plan(library_id.replace("~", "/"))


@management_router.patch("/{library_id}/availability")
def set_availability(library_id: str, availability: DownloadAvailability, service: Service) -> AdminLibraryMetadata:
    return service.set_download_enabled(library_id.replace("~", "/"), availability.enabled)


@router.post(
    "",
    status_code=201,
    dependencies=[Depends(admin)],
    responses={200: {"model": Publication | BatchPublication, "description": "更新或重复上传"}},
    openapi_extra={"requestBody": {"required": True, "content": {
        "application/zip": {"schema": {"type": "string", "format": "binary"}},
    }}},
)
async def publish(request: Request, response: Response, service: Service) -> Publication | BatchPublication:
    content_type = request.headers.get("Content-Type", "").split(";", 1)[0].strip().lower()
    if content_type != "application/zip":
        raise ApiError(415, "unsupported_media_type", "上传请求正文必须是 application/zip。")
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_UPLOAD:
            raise ApiError(413, "package_too_large", "ZIP 上传不能超过 40 MiB。")
        data.extend(chunk)
    created, libraries, install_plan = await run_in_threadpool(service.publish, data)
    response.status_code = 201 if created else 200
    if len(libraries) == 1:
        return {"library": libraries[0], "installPlan": install_plan}
    return {"libraries": libraries, "installPlan": install_plan}


@router.get(
    "/{library_id}/download",
    response_class=Response,
    responses={200: {"content": {"application/zip": {"schema": {"type": "string", "format": "binary"}}}}},
)
def download(library_id: str, service: Service, sha256: Annotated[str | None, Query(pattern=r"^[0-9a-f]{64}$")] = None):
    metadata, data = service.download(library_id.replace("~", "/"), sha256)
    filename = f"{package_key(metadata['libraryId'])}-{metadata['releaseVersion']}.zip"
    return Response(data, media_type="application/zip", headers={
        "Content-Disposition": f'attachment; filename="{filename}"',
        "ETag": '"' + metadata["sha256"] + '"',
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
    })


@router.get("/{library_id}/deletion", dependencies=[Depends(admin)])
def deletion(library_id: str, response: Response, service: Service) -> DeletionPreview:
    preview, etag = service.deletion(library_id.replace("~", "/"))
    response.headers["ETag"] = etag
    response.headers["Cache-Control"] = "no-store"
    return preview


@router.delete("/{library_id}", dependencies=[Depends(admin)])
def delete(library_id: str, service: Service, if_match: Annotated[str | None, Header()] = None) -> DeletionPreview:
    return service.delete(library_id.replace("~", "/"), if_match)
