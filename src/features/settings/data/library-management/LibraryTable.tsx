import { t } from "../../../../i18n";
import type { ProblemLibrary } from "../../../../shared/problemLibrary";
import { LibraryPackageTable } from "../LibraryPackageTable";

interface LibraryTableProps {
  libraries: readonly ProblemLibrary[];
  pending?: { libraryId: string; action: "enable" | "disable" | "uninstall" };
  onSetEnabled(library: ProblemLibrary, enabled: boolean): void;
  onUninstall(library: ProblemLibrary): void;
}

export function LibraryTable({ libraries, pending, onSetEnabled, onUninstall }: LibraryTableProps) {
  const statusLabels = {
    enabled: t("libraryManagementEnabled"),
    disabled: t("libraryManagementDisabled"),
    uninstalled: t("libraryManagementUninstalled"),
  };
  const pendingLabels = {
    enable: t("libraryManagementEnabling"),
    disable: t("libraryManagementDisabling"),
    uninstall: t("libraryManagementUninstalling"),
  };

  return (
    <LibraryPackageTable libraries={libraries} stateLabel={t("libraryManagementColumnStatus")}
      renderState={(library) => (
        <span className="library-management__status" data-status={library.status}>{statusLabels[library.status]}</span>
      )}
      renderActions={(library, nameId) => {
        if (library.status === "uninstalled") return null;

        const enabled = library.status === "enabled";
        const toggleAction = enabled ? "disable" : "enable";
        const pendingAction = pending?.libraryId === library.id ? pending.action : undefined;
        const actionsDisabled = pending !== undefined;
        const toggling = pendingAction === toggleAction;
        const uninstalling = pendingAction === "uninstall";

        return (
          <div className="library-management__actions">
            <button
              type="button"
              className="ui-field library-management__button"
              data-variant="quiet"
              aria-describedby={nameId}
              aria-disabled={actionsDisabled || undefined}
              aria-busy={toggling || undefined}
              aria-label={toggling ? pendingLabels[toggleAction] : undefined}
              onClick={() => { if (!actionsDisabled) onSetEnabled(library, !enabled); }}
            >
              {t(enabled ? "libraryManagementDisable" : "libraryManagementEnable")}
            </button>
            <button
              type="button"
              className="ui-field library-management__button"
              data-variant="quiet"
              data-action="uninstall"
              aria-describedby={nameId}
              aria-disabled={actionsDisabled || undefined}
              aria-busy={uninstalling || undefined}
              aria-label={uninstalling ? pendingLabels.uninstall : undefined}
              onClick={() => { if (!actionsDisabled) onUninstall(library); }}
            >
              {t("libraryManagementUninstall")}
            </button>
          </div>
        );
      }}
    />
  );
}
