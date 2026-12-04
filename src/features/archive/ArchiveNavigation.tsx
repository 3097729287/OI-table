import { useState } from "react";
import { locale, t } from "../../i18n";
import { LibraryNavigationRows, useLibraryNavigationRows } from "../../shared/library-navigation/LibraryNavigationRows";
import { libraryTextLabels, listProblemLibraries, localizedLibraryText, type ProblemLibrary } from "../../shared/problemLibrary";
import { SidebarBranch } from "../../workspace/SidebarBranch";
import type { SidebarNavigationProps } from "../../workspace/sidebarMenu";
import { TaxonomyRows } from "../../shared/library-navigation/TaxonomyNavigation";

export function ArchiveRows(props: SidebarNavigationProps) {
  return <TaxonomyRows {...props} dimension="archives" />;
}

function LibraryBranch({ library, depth, ...navigation }: SidebarNavigationProps & { library: ProblemLibrary }) {
  const [expanded, setExpanded] = useState(false);
  const libraryId = library.id;
  const target = { id: "catalog", params: { libraryId }, label: libraryTextLabels(library.name) };
  return <SidebarBranch {...navigation} depth={depth} title={localizedLibraryText(library.name, locale)}
    target={target} count={library.problemCount} expanded={expanded} onToggle={() => setExpanded((open) => !open)}>
    <TaxonomyRows {...navigation} depth={depth + 1} dimension="archives" libraryId={libraryId} active={expanded} />
  </SidebarBranch>;
}

async function listEnabledProblemLibraries() {
  return (await listProblemLibraries()).filter((library) => library.status === "enabled" && library.kind === "problem-library");
}

export function LibraryArchiveRows(navigation: SidebarNavigationProps) {
  const libraries = useLibraryNavigationRows(listEnabledProblemLibraries, true);
  return <LibraryNavigationRows {...libraries} empty={t("noEnabledLibraries")}
    render={(library) => <LibraryBranch key={library.id} {...navigation} library={library} />} />;
}
