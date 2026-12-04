import { t, type MessageKey } from "../../../../i18n";

const errorMessages: Readonly<Partial<Record<string, MessageKey>>> = {
  invalid_directory: "libraryManagementInvalidDirectory",
  invalid_zip: "libraryManagementInvalidZip",
  invalid_import_source: "libraryManagementInvalidSource",
  missing_manifest: "libraryManagementMissingManifest",
  package_too_large: "libraryManagementPackageTooLarge",
  package_encoding: "libraryManagementPackageEncoding",
  package_file_read: "libraryManagementPackageFileRead",
  native_picker_unavailable: "libraryManagementPickerUnavailable",
  unsupported_database: "libraryManagementUnsupportedDatabase",
  invalid_package: "libraryManagementInvalidPackage",
  stale_release: "libraryManagementStaleRelease",
  release_conflict: "libraryManagementReleaseConflict",
  package_identity_conflict: "libraryManagementPackageIdentityConflict",
  missing_prerequisite: "libraryManagementMissingPrerequisite",
  invalid_mount: "libraryManagementInvalidMount",
  retired_node: "libraryManagementRetiredNode",
  package_in_use: "libraryManagementPackageInUse",
  dependency_cycle: "libraryDownloadCycle",
  library_not_found: "libraryManagementNotFound",
  library_uninstalled: "libraryManagementNeedsReinstall",
  cloud_connection: "libraryDownloadConnectionFailed",
  cloud_release_changed: "libraryDownloadPlanChanged",
  cloud_cycle: "libraryDownloadCycle",
  cloud_checksum: "libraryDownloadChecksum",
};

export function operationError(error: unknown, fallback: MessageKey) {
  const result = typeof error === "object" && error !== null ? error : undefined;
  const code = result && "code" in result && typeof result.code === "string" ? result.code : undefined;
  const detail = result && "message" in result && typeof result.message === "string"
    ? result.message : typeof error === "string" ? error : undefined;
  return { title: code && Object.hasOwn(errorMessages, code) ? errorMessages[code] ?? fallback : fallback, detail };
}

export function ErrorDetails({ detail }: { detail: string }) {
  return (
    <details>
      <summary>{t("libraryManagementErrorDetails")}</summary>
      <p data-selectable>{detail}</p>
    </details>
  );
}
