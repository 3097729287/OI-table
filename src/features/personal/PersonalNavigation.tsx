import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { t } from "../../i18n";
import type { CommandHandlers } from "../../shared/commands";
import { ContextMenu, type MenuCommands } from "../../shared/ContextMenu";
import { collectionName, usePersonalCollections, type PersonalCollection } from "../../shared/personalCollections";
import type { LibraryProblemQuery } from "../../shared/problemLibrary";
import { SidebarBranch } from "../../workspace/SidebarBranch";
import { SidebarBranchRow, type SidebarBranchMenuPosition } from "../../workspace/SidebarBranchRow";
import type { SidebarRowProps } from "../../workspace/sidebarMenu";
import { ProblemMenuItems, useProblemMenu } from "../../shared/library-navigation/ProblemMenuItems";
import { favoriteGroupTarget } from "./navigationTargets";
import { CollectionNameEditor } from "./CollectionNameEditor";
import { DeleteCollectionDialog } from "./DeleteCollectionDialog";

interface NameEdit {
  collection?: PersonalCollection;
  anchor: HTMLElement | null;
}

interface FavoriteGroupProps extends Omit<SidebarRowProps, "title" | "target"> {
  collection: PersonalCollection;
  labelEditor?: ReactNode;
  onMenu(position: SidebarBranchMenuPosition): void;
  shortcutHandlers: CommandHandlers<"workspace">;
}

function FavoriteGroup({ collection, depth, onMenu, shortcutHandlers, labelEditor, ...navigation }: FavoriteGroupProps) {
  const [expanded, setExpanded] = useState(false);
  const { id, problemCount } = collection;
  const personal = useMemo<LibraryProblemQuery["personal"]>(() => ({ kind: "favorite", id }), [id]);
  const menu = useProblemMenu({ personal }, expanded);

  return (
    <SidebarBranch {...navigation} title={collectionName(collection)} target={favoriteGroupTarget(collection)}
      labelEditor={labelEditor} count={problemCount} depth={depth} expanded={expanded} onToggle={() => setExpanded((open) => !open)}
      loading={menu.initialLoading} onMenu={collection.builtin || labelEditor ? undefined : onMenu}
      shortcutHandlers={collection.builtin ? undefined : shortcutHandlers}>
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
  const [edit, setEdit] = useState<NameEdit>();
  const [deleting, setDeleting] = useState<PersonalCollection>();
  const returnFocus = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (!edit && returnFocus.current) {
      returnFocus.current.focus({ preventScroll: true });
      returnFocus.current = null;
    }
  }, [edit]);

  function editName(collection?: PersonalCollection, anchor?: HTMLElement) {
    setExpanded(true);
    setEdit({ collection, anchor: anchor ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null) });
  }

  function groupCommands(collection: PersonalCollection, anchor?: HTMLButtonElement) {
    return {
      "workbench.rename": () => editName(collection, anchor),
      "favorites.deleteGroup": () => {
        anchor?.focus({ preventScroll: true });
        setDeleting(collection);
      },
    } satisfies MenuCommands;
  }

  const nameEditor = edit && <CollectionNameEditor collection={edit.collection} onFinish={(restoreFocus, saved) => {
    returnFocus.current = restoreFocus ? edit.anchor : null;
    setEdit(undefined);
    if (saved && edit.collection) navigation.onUpdateTarget(favoriteGroupTarget(saved));
  }} />;

  return (
    <>
      <SidebarBranch {...navigation} title={title} target={target}
        depth={depth} expanded={expanded} onToggle={() => setExpanded((open) => !open)} loading={loading && !collections && !edit}
        onMenu={setMenu}>
        {edit && !edit.collection && <li>
          <SidebarBranchRow title={t("personalCreateFavorite")} count={0} expanded={false} labelEditor={nameEditor} />
        </li>}
        {collections?.map((collection) => <FavoriteGroup {...navigation} key={collection.id} collection={collection} depth={depth + 1}
          labelEditor={edit?.collection?.id === collection.id ? nameEditor : undefined}
          onMenu={(position) => setMenu({ ...position, current: collection })}
          shortcutHandlers={groupCommands(collection)} />)}
        {failed && <li><button type="button" onClick={retry}>{t("personalCollectionLoadFailed")} · {t("retry")}</button></li>}
        {!edit && !failed && collections?.length === 0 && <li className="workbench-sidebar__status">{t("personalCollectionEmpty")}</li>}
      </SidebarBranch>
      {menu && <ContextMenu x={menu.x} y={menu.y} label={t("personalCollectionActions")}
        onDismiss={(restoreFocus) => {
          setMenu(undefined);
          if (restoreFocus) menu.anchor.focus({ preventScroll: true });
        }}
        items={menu.current ? groupCommands(menu.current, menu.anchor) : {
          "favorites.createGroup": () => editName(undefined, menu.anchor),
        }} />}
      {deleting && <DeleteCollectionDialog collection={deleting} onClose={() => setDeleting(undefined)} />}
    </>
  );
}
