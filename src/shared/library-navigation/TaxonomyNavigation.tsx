import { useCallback, useState } from "react";
import { locale, localizedLabels, t } from "../../i18n";
import { LibraryNavigationRows, useLibraryNavigationRows } from "./LibraryNavigationRows";
import {
  libraryTextLabels, listLibraryNavigationChildren, localizedLibraryText,
  type LibraryNavigationDimension, type LibraryNavigationNode, type LibraryProblemQuery,
} from "../problemLibrary";
import type { WorkspaceTarget } from "../../workspace/layout";
import { SidebarBranch } from "../../workspace/SidebarBranch";
import type { SidebarNavigationProps } from "../../workspace/sidebarMenu";
import { ProblemMenuItems, useProblemMenu } from "./ProblemMenuItems";

interface TaxonomyProps extends SidebarNavigationProps {
  dimension: LibraryNavigationDimension;
  libraryId?: string;
}

const filtersByDimension = {
  archives: { id: "archiveId", missing: "unarchived", missingLabel: "unarchivedProblems" },
  tags: { id: "tagId", missing: "untagged", missingLabel: "untaggedProblems" },
} as const;

function nodeLocation(dimension: LibraryNavigationDimension, node: LibraryNavigationNode, libraryId?: string) {
  const filters = filtersByDimension[dimension];
  const key = node.id === null ? filters.missing : filters.id;
  const query: LibraryProblemQuery = { libraryId, [key]: node.id ?? true };
  const params: Record<string, string> = { [key]: node.id ?? "true" };
  if (libraryId) params.libraryId = libraryId;
  const { missingLabel } = filters;
  const label = node.name ? libraryTextLabels(node.name) : localizedLabels((language) => t(missingLabel, undefined, language));
  const title = node.name ? localizedLibraryText(node.name, locale) : t(missingLabel);
  const target: WorkspaceTarget = { id: "catalog", params, label };
  return { query, target, title };
}

function TaxonomyBranch({ dimension, libraryId, node, depth, ...navigation }: TaxonomyProps & { node: LibraryNavigationNode }) {
  const [expanded, setExpanded] = useState(false);
  const { query, target, title } = nodeLocation(dimension, node, libraryId);
  const hasProblems = node.problemCount > 0;
  const menu = useProblemMenu(query, expanded && hasProblems);
  return <SidebarBranch {...navigation} title={title} target={target} count={node.subtreeProblemCount} depth={depth}
    expanded={expanded} loading={hasProblems && menu.initialLoading} onToggle={() => setExpanded((open) => !open)}>
    {node.id !== null && <TaxonomyRows {...navigation} dimension={dimension} libraryId={libraryId}
      parentId={node.id} depth={depth + 1} active={expanded} showEmpty={!hasProblems} />}
    {hasProblems && <ProblemMenuItems {...navigation} menu={menu} />}
  </SidebarBranch>;
}

interface TaxonomyRowsProps extends TaxonomyProps {
  parentId?: string;
  active?: boolean;
  showEmpty?: boolean;
}

export function TaxonomyRows({ dimension, libraryId, parentId, active = true, showEmpty = true, ...navigation }: TaxonomyRowsProps) {
  const load = useCallback(() => listLibraryNavigationChildren(dimension, libraryId, parentId), [dimension, libraryId, parentId]);
  const nodes = useLibraryNavigationRows(load, active);
  const emptyLabel = dimension === "archives" && parentId === undefined ? "noLibraryArchives" : "emptyWorkspace";
  return <LibraryNavigationRows {...nodes} empty={showEmpty ? t(emptyLabel) : undefined}
    render={(node) => <TaxonomyBranch key={node.id ?? ""} {...navigation} dimension={dimension} libraryId={libraryId} node={node} />} />;
}

export function TagRows(props: SidebarNavigationProps) {
  return <TaxonomyRows {...props} dimension="tags" />;
}
