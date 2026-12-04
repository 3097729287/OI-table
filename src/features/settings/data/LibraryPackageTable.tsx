import { useId, type ReactNode } from "react";
import { formatNumber, locale, t, type MessageKey } from "../../../i18n";
import { localizedLibraryText, type CloudLibrary, type LibraryPackageKind, type ProblemLibrary } from "../../../shared/problemLibrary";
import "../../../shared/ui/fields.css";

type LibraryPackage = ProblemLibrary | CloudLibrary;

const kindLabels = {
  "problem-library": "libraryKindProblems",
  "archive-library": "libraryKindArchives",
  "tag-library": "libraryKindTags",
} satisfies Record<LibraryPackageKind, MessageKey>;

export function libraryPackageName(library: LibraryPackage) {
  return localizedLibraryText(library.name, locale) || ("id" in library ? library.id : library.libraryId);
}

interface LibraryPackageTableProps<T extends LibraryPackage> {
  libraries: readonly T[];
  stateLabel: string;
  renderState(library: T): ReactNode;
  renderActions(library: T, nameId: string): ReactNode;
}

export function LibraryPackageTable<T extends LibraryPackage>({
  libraries, stateLabel, renderState, renderActions,
}: LibraryPackageTableProps<T>) {
  const idPrefix = useId();
  const kindLabel = t("libraryManagementColumnKind");
  const organizerLabel = t("libraryManagementColumnOrganizer");
  const countLabel = t("libraryManagementColumnProblemCount");

  return (
    <table className="library-management__table" role="table">
      <thead role="rowgroup">
        <tr role="row">
          <th scope="col" role="columnheader">{t("libraryManagementColumnLibrary")}</th>
          <th scope="col" className="library-management__kind-cell" role="columnheader">{kindLabel}</th>
          <th scope="col" className="library-management__organizer-cell" role="columnheader">{organizerLabel}</th>
          <th scope="col" className="library-management__count-cell" role="columnheader">{countLabel}</th>
          <th scope="col" className="library-management__state-cell" role="columnheader">{stateLabel}</th>
          <th scope="col" className="library-management__action-cell" role="columnheader">{t("libraryManagementColumnActions")}</th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {libraries.map((library, index) => {
          const id = "id" in library ? library.id : library.libraryId;
          const nameId = `${idPrefix}-${index}`;
          const organizer = (library.authorName && localizedLibraryText(library.authorName, locale)) || library.authorId;

          return (
            <tr key={id} className="library-management__row" role="row">
              <th scope="row" className="library-management__identity-cell" role="rowheader">
                <div className="library-management__identity" data-selectable>
                  <div className="library-management__name-line">
                    <span className="library-management__name" id={nameId}>{libraryPackageName(library)}</span>{" "}
                    <span className="library-management__version"
                      title={t("libraryManagementVersion", { version: library.releaseVersion })}>
                      v{library.releaseVersion}
                    </span>
                  </div>
                  <span className="library-management__id">{id}</span>
                  {library.dependencies.length > 0 && <details className="library-management__dependencies">
                    <summary>{t("libraryDirectDependencies", { count: library.dependencies.length })}</summary>
                    <ul>{library.dependencies.map((dependency) => (
                      <li key={dependency.libraryId}>{dependency.libraryId} ≥ v{dependency.minReleaseVersion}</li>
                    ))}</ul>
                  </details>}
                </div>
              </th>
              <td className="library-management__kind-cell" role="cell">
                <span className="library-management__cell-label" aria-hidden="true">{kindLabel}</span>
                {t(kindLabels[library.kind])}
              </td>
              <td className="library-management__organizer-cell" role="cell">
                <span className="library-management__cell-label" aria-hidden="true">{organizerLabel}</span>
                <span data-selectable title={library.authorId}>{organizer}</span>
              </td>
              <td className="library-management__count-cell" role="cell">
                <span className="library-management__cell-label" aria-hidden="true">{countLabel}</span>
                {library.kind === "problem-library" ? formatNumber(library.problemCount) : "—"}
              </td>
              <td className="library-management__state-cell" role="cell">
                <span className="library-management__cell-label" aria-hidden="true">{stateLabel}</span>
                {renderState(library)}
              </td>
              <td className="library-management__action-cell" role="cell">{renderActions(library, nameId)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
