import { useMemo, useState } from "react";
import { t, type MessageKey } from "../../i18n";
import type { CommandId } from "../../shared/commands";
import { ContextMenu } from "../../shared/ContextMenu";
import { collectionName, usePersonalCollections, type PersonalCollection } from "../../shared/personalCollections";
import type { LibraryProblemQuery } from "../../shared/problemLibrary";
import { SidebarBranch, type SidebarBranchMenuPosition } from "../../workspace/SidebarBranch";
import type { SidebarRowProps } from "../../workspace/sidebarMenu";
import { ProblemMenuItems, useProblemMenu } from "../catalog/ProblemMenuItems";
import { favoriteGroupTarget } from "./navigationTargets";
import { PersonalCollectionDialog } from "./PersonalCollectionDialog";

type FavoriteDialogMode = "edit" | "delete";

interface FavoriteMenuAction {
  id: string;
  label: MessageKey;
  mode: FavoriteDialogMode;
  command?: CommandId;
}

const favoriteMenuActions: Record<"root" | "collection", readonly FavoriteMenuAction[]> = {
  root: [{ id: "create", label: "personalCreateFavorite", mode: "edit" }],
  collection: [
    { id: "rename", label: "personalRename", mode: "edit", command: "workbench.rename" },
    { id: "delete", label: "personalDelete", mode: "delete" },
  ],
};

interface FavoriteGroupProps extends Omit<SidebarRowProps, "title" | "target"> {
  collection: PersonalCollection;
  onMenu(position: SidebarBranchMenuPosition): void;
  onRename(): void;
}

function FavoriteGroup({ collection, depth, onMenu, onRename, ...navigation }: FavoriteGroupProps) {
  const [expanded, setExpanded] = useState(false);
  const { id, problemCount } = collection;
  const personal = useMemo<LibraryProblemQuery["personal"]>(() => ({ kind: "favorite", id }), [id]);
  const menu = useProblemMenu({ personal }, expanded);

  return (
    <SidebarBranch {...navigation} title={collectionName(collection)} target={favoriteGroupTarget(collection)}
      count={problemCount} depth={depth} expanded={expanded} onToggle={() => setExpanded((open) => !open)}
      loading={menu.initialLoading} onMenu={collection.builtin ? undefined : onMenu}
      shortcutHandlers={collection.builtin ? undefined : { "workbench.rename": onRename }}>
      {menu.page.items.length === 0 && !menu.failed && !menu.initialLoading && (
        <li className="workbench-sidebar__status">{t("problemListEmpty")}</li>
      )}
      <ProblemMenuItems {...navigation} menu={menu} />
    </SidebarBranch>
  );
}

export function FavoritesNavigation({ depth, title, target, ...navigation }: SidebarRowProps) {
  const [expanded, setExpanded] = useState(false);
  const { collections, loading, failed, retry } = usePersonalCollections();
  const [menu, setMenu] = useState<SidebarBranchMenuPosition & { current?: PersonalCollection }>();
  const [dialog, setDialog] = useState<{ mode: FavoriteDialogMode; current?: PersonalCollection }>();

  function openDialog(mode: FavoriteDialogMode, current?: PersonalCollection, anchor?: HTMLButtonElement) {
    anchor?.focus({ preventScroll: true });
    setDialog({ mode, current });
  }

  return (
    <>
      <SidebarBranch {...navigation} title={title} target={target}
        depth={depth} expanded={expanded} onToggle={() => setExpanded((open) => !open)} loading={loading && !collections}
        onMenu={setMenu}>
        {collections?.map((collection) => <FavoriteGroup {...navigation} key={collection.id} collection={collection} depth={depth + 1}
          onMenu={(position) => setMenu({ ...position, current: collection })}
          onRename={() => openDialog("edit", collection)} />)}
        {failed && <li><button type="button" onClick={retry}>{t("personalCollectionLoadFailed")} · {t("retry")}</button></li>}
        {!failed && collections?.length === 0 && <li className="workbench-sidebar__status">{t("personalCollectionEmpty")}</li>}
      </SidebarBranch>
      {menu && <ContextMenu x={menu.x} y={menu.y} label={t("personalCollectionActions")}
        onDismiss={(restoreFocus) => {
          setMenu(undefined);
          if (restoreFocus) menu.anchor.focus({ preventScroll: true });
        }}
        items={favoriteMenuActions[menu.current ? "collection" : "root"].map(({ id, label, mode, command }) => ({
          id,
          label: t(label),
          command,
          onSelect: () => openDialog(mode, menu.current, menu.anchor),
        }))} />}
      {dialog && <PersonalCollectionDialog {...dialog} onClose={() => setDialog(undefined)}
        onSaved={dialog.current ? (collection) => navigation.onOpen(favoriteGroupTarget(collection)) : undefined} />}
    </>
  );
}
