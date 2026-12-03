from typing import Literal

from typing_extensions import TypedDict


class Dependency(TypedDict):
    libraryId: str
    minReleaseVersion: int


class LibraryMetadata(TypedDict):
    formatVersion: Literal[1]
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
    reason: Literal["missing", "outdated"]


class InstallPlan(TypedDict):
    ready: bool
    message: str
    missingPrerequisites: list[MissingPrerequisite]
    installationOrder: list[LibraryMetadata]


class LibraryList(TypedDict):
    libraries: list[LibraryMetadata]


class Publication(TypedDict):
    library: LibraryMetadata
    installPlan: InstallPlan


class DeletionPreview(TypedDict):
    libraryId: str
    affectedLibraries: list[str]
    message: str
