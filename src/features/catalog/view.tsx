import { useMemo } from "react";
import { ProblemListPage, type ProblemListFilters } from "../../shared/ProblemListPage";
import type { WorkspaceViewOptions, WorkspaceViewProps } from "../../workspace/views";

export const workspaceView = {
  id: "catalog",
  title: "catalog",
  icon: "problems",
} satisfies WorkspaceViewOptions;

export default function CatalogView({ params, title, open }: WorkspaceViewProps) {
  const { libraryId, archiveId, tagId, untagged, unarchived } = params;
  const filters = useMemo<ProblemListFilters>(() => ({
    libraryId, archiveId, tagId, includeDescendants: archiveId || tagId ? true : undefined,
    untagged: untagged === "true" || undefined, unarchived: unarchived === "true" || undefined,
  }), [libraryId, archiveId, tagId, untagged, unarchived]);

  return <ProblemListPage title={title} open={open} filters={filters} />;
}
