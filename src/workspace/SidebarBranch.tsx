import { useId, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { t } from "../i18n";
import type { CommandHandlers } from "../shared/commands";
import { Icon } from "../shared/Icon";
import { registerShortcutScope } from "../shared/keybindings";
import { workspaceTabId } from "./layout";
import { SidebarDisclosure } from "./SidebarDisclosure";
import type { SidebarRowProps } from "./sidebarMenu";

export interface SidebarBranchMenuPosition {
  anchor: HTMLButtonElement;
  x: number;
  y: number;
}

interface SidebarBranchProps extends SidebarRowProps {
  count?: number;
  expanded: boolean;
  loading?: boolean;
  onToggle: () => void;
  onMenu?: (position: SidebarBranchMenuPosition) => void;
  shortcutHandlers?: CommandHandlers<"workspace">;
  children: ReactNode;
}

export function SidebarBranch({
  title, target, depth, selectedEntry, onOpen, count, expanded, loading, onToggle, onMenu, shortcutHandlers, children,
}: SidebarBranchProps) {
  const listId = useId();
  const row = useRef<HTMLDivElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const selected = selectedEntry === workspaceTabId(target);
  const toggleLabel = t("sidebarToggleBranch", { title });
  const indent = { "--menu-indent": `${Math.min((depth + 1) * 12, 60)}px` } as CSSProperties;

  useLayoutEffect(() => {
    if (row.current && shortcutHandlers) return registerShortcutScope(row.current, "workspace", shortcutHandlers);
  }, [shortcutHandlers]);

  return (
    <li>
      <div ref={row} className="workbench-sidebar__branch-row" data-current={selected || undefined}
        onContextMenu={onMenu && ((event) => {
          const anchor = openButton.current;
          if (!anchor) return;
          event.preventDefault();
          onMenu({ anchor, x: event.clientX, y: event.clientY });
        })}>
        <button type="button" className="workbench-sidebar__branch-toggle" aria-expanded={expanded}
          aria-controls={listId} aria-label={toggleLabel} title={toggleLabel} onClick={onToggle}>
          <Icon name="chevronRight" size={15} />
        </button>
        <button ref={openButton} type="button" className="workbench-sidebar__branch-open"
          aria-current={selected || undefined} aria-haspopup={onMenu ? "menu" : undefined}
          title={title} onClick={() => onOpen(target)} onKeyDown={onMenu && ((event) => {
            if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
            event.preventDefault();
            const anchor = event.currentTarget;
            const { left, bottom } = anchor.getBoundingClientRect();
            onMenu({ anchor, x: left, y: bottom });
          })}>
          <span className="workbench-sidebar__label">{title}</span>
          {count !== undefined && <span className="workbench-sidebar__branch-count">{count}</span>}
        </button>
      </div>
      <SidebarDisclosure id={listId} expanded={expanded} loading={loading}>
        <ul className="workbench-sidebar__items" style={indent}>{children}</ul>
      </SidebarDisclosure>
    </li>
  );
}
