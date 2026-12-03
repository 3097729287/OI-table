from typing import Literal

from pydantic import BaseModel, ConfigDict, StrictBool
from typing_extensions import TypedDict


class Dependency(TypedDict):
    libraryId: str
    minReleaseVersion: int


class LibraryMetadata(TypedDict):
    formatVersion: Literal[1]
    kind: Literal["problem-library", "archive-library", "tag-library"]
    libraryId: str
    name: dict[str, str]
    authorId: str
    authorName: dict[str, str] | None
    releaseVersion: int
    problemCount: int
    dependencies: list[Dependency]
    sizeBytes: int
    sha256: str


class MissingPrerequisite(Dependency):
    requiredBy: str
    availableReleaseVersion: int | None
    reason: Literal["missing", "outdated", "paused"]


class InstallPlan(TypedDict):
    ready: bool
    message: str
    missingPrerequisites: list[MissingPrerequisite]
    installationOrder: list[LibraryMetadata]


class LibraryList(TypedDict):
    libraries: list[LibraryMetadata]


class AdminLibraryMetadata(LibraryMetadata):
    enabled: bool
    available: bool


class AdminLibraryList(TypedDict):
    libraries: list[AdminLibraryMetadata]


class TaxonomyNode(TypedDict):
    id: str
    name: dict[str, str]
    parentId: str | None


class ArchiveNode(TaxonomyNode):
    sortOrder: int


class MountedNode(TypedDict):
    id: str
    packageId: str
    nodeId: str
    name: dict[str, str] | None
    parentId: str | None


class LibraryTaxonomy(TypedDict):
    archives: list[ArchiveNode]
    tags: list[TaxonomyNode]
    mountedArchives: list[MountedNode]
    mountedTags: list[MountedNode]


class LibraryDetails(LibraryMetadata):
    taxonomy: LibraryTaxonomy


class AdminLibraryDetails(AdminLibraryMetadata):
    taxonomy: LibraryTaxonomy


class DownloadAvailability(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: StrictBool


class Publication(TypedDict):
    library: AdminLibraryMetadata
    installPlan: InstallPlan


class BatchPublication(TypedDict):
    libraries: list[AdminLibraryMetadata]
    installPlan: InstallPlan


class DeletionPreview(TypedDict):
    libraryId: str
    affectedLibraries: list[str]
    message: str
