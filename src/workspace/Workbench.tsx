import { useCallback, useContext, useLayoutEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type Dispatch, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { fallbackLocale, locale, t } from "../i18n";
import { ContextMenu, type MenuCommands } from "../shared/ContextMenu";
import { Icon } from "../shared/Icon";
import { registerShortcutScope } from "../shared/keybindings";
import { ScrollArea } from "../shared/ui/ScrollArea";
import { Scrollbar } from "../shared/ui/Scrollbar";
import { registerTabCommands } from "../shared/ui/tabCommands";
import {
  closePaneTabs, collectWorkspaceFrames, initialLayout, previewBounds, workspaceReducer, workspaceTabId,
  type LayoutAction, type Pane, type PaneBounds, type PaneFrame, type PaneId, type PaneSize, type TabCloseScope,
  type WorkspaceTarget,
} from "./layout";
import { PaneSeparator } from "./PaneSeparator";
import { WorkspaceSidebar } from "./sidebar";
import { workspaceSections } from "./sidebarMenu";
import { useSidebarResize } from "./useSidebarResize";
import { useTabDrag, type TabHitTest } from "./useTabDrag";
import { workspaceViews, type WorkspaceView } from "./views";
import { WorkspaceNavigator } from "./WorkspaceNavigator";
import "./workbench.css";

const workspaceProviders = workspaceSections.flatMap(({ Provider }) => Provider ? [Provider] : []);

interface TabMenuAnchor {
  pane: PaneId;
  tabId: string;
  x: number;
  y: number;
}

const hitWorkbenchTab: TabHitTest = (container, { clientX, clientY }) => {
  const target = container.ownerDocument.elementFromPoint(clientX, clientY);
  const region = target?.closest<HTMLElement>("[data-tablist-pane], [data-drop-pane]");
  if (!target || !region || !container.contains(region)) return null;
  const strip = region.dataset.tablistPane !== undefined;
  const tab = strip ? target.closest<HTMLElement>("[data-tab-view]") : null;
  return {
    region, strip, pane: (region.dataset.tablistPane ?? region.dataset.dropPane) as PaneId,
    viewport: strip ? region.querySelector<HTMLElement>("[data-tab-scrollport]") : null,
    tab, anchor: tab?.dataset.tabView,
  };
};

function position(bounds: PaneBounds, size: PaneSize) {
  return {
    "--pane-x": `${bounds.x}px`,
    "--pane-y": `${bounds.y}px`,
    "--pane-width": `${bounds.width}px`,
    "--pane-height": `${bounds.height}px`,
    "--pane-inline-divider-width": bounds.x + bounds.width < size.width - 0.5 ? "1px" : "0px",
    "--pane-block-divider-width": bounds.y + bounds.height < size.height - 0.5 ? "1px" : "0px",
  } as CSSProperties;
}

function tabLabel(tabId: string) {
  return document.getElementById(`workbench-tab-${tabId}`);
}

function revealTabInStrip(strip: HTMLElement, tab: HTMLElement) {
  const start = tab.offsetLeft;
  const end = start + tab.offsetWidth;
  if (start < strip.scrollLeft || tab.offsetWidth > strip.clientWidth) {
    strip.scrollLeft = start;
  } else if (end > strip.scrollLeft + strip.clientWidth) {
    strip.scrollLeft = end - strip.clientWidth;
  }
}

function revealTab(tabId: string) {
  const tab = tabLabel(tabId)?.closest<HTMLElement>(".workbench-tab");
  const strip = tab?.closest<HTMLElement>(".pane-tabs");
  if (tab && strip) revealTabInStrip(strip, tab);
}

function tabDetails(view: WorkspaceView, target: WorkspaceTarget) {
  const variant = view.singleton ? undefined : Object.values(view.variants ?? {}).find(({ params }) =>
    workspaceTabId({ id: view.id, params }) === workspaceTabId(target));
  const title = target.label?.[locale] ?? target.label?.[fallbackLocale]
    ?? Object.values(target.label ?? {}).find((label) => label !== undefined)
    ?? t(variant?.title ?? view.title);
  return { title, icon: variant?.icon ?? view.icon };
}

// Keep the mounted page and its scrollport together when moving between pane elements.
function PanePanelHost({ pane, active, children }: { pane: PaneId; active: boolean; children: ReactNode }) {
  const opened = useRef(false);
  const [host] = useState(() => {
    const element = document.createElement("div");
    element.className = "workbench-panel-host";
    return element;
  });
  useLayoutEffect(() => {
    const parent = document.getElementById(`workbench-${pane}`);
    if (parent && host.parentNode !== parent) {
      if (host.isConnected && "moveBefore" in parent && typeof parent.moveBefore === "function") parent.moveBefore(host, null);
      else parent.appendChild(host);
    }
  }, [host, pane]);
  useLayoutEffect(() => {
    if (!active || opened.current) return;
    opened.current = true;
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      host.firstElementChild?.animate([{ opacity: 0.5 }, { opacity: 1 }],
        { duration: 180, easing: "cubic-bezier(0.2, 0.75, 0.25, 1)" });
    }
  }, [active, host]);
  useLayoutEffect(() => () => host.remove(), [host]);
  return createPortal(children, host);
}

function PaneToolbar({ frame, focused, number, targets, dispatch, drag, onOpenTabMenu }: {
  frame: PaneFrame;
  focused: boolean;
  number: number;
  targets: ReadonlyMap<string, WorkspaceTarget>;
  dispatch: Dispatch<LayoutAction>;
  drag: ReturnType<typeof useTabDrag>;
  onOpenTabMenu: (anchor: TabMenuAnchor) => void;
}) {
  const { pane: group } = frame;
  const pane = group.id;
  const list = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const listId = `workbench-tabs-${pane}`;
  const label = t("editorPane", { number });
  const tabOffsets = useRef(new Map<string, number>());
  const destination = drag.destination?.type === "place" &&
    drag.destination.placement.pane === pane ? drag.destination.placement : null;

  useLayoutEffect(() => {
    const strip = list.current;
    const tab = tabLabel(group.active)?.closest<HTMLElement>(".workbench-tab");
    if (!strip || !tab) return;

    revealTabInStrip(strip, tab);
    const panes = strip.closest<HTMLElement>("[data-tab-dragging]");

    const isVisible = (width: number) => {
      const left = strip.scrollLeft;
      const start = tab.offsetLeft;
      return start >= left - 1 && start + tab.offsetWidth <= left + width + 1;
    };

    let width = strip.clientWidth;
    let wasVisible = isVisible(width);

    const onScroll = () => {
      // A scroll event from layout can arrive before the resize notification.
      if (strip.clientWidth === width) wasVisible = isVisible(width);
    };

    const observer = new ResizeObserver(() => {
      const nextWidth = strip.clientWidth;
      if (nextWidth === width) return;
      if (nextWidth < width && wasVisible && panes?.dataset.tabDragging !== "true") {
        revealTabInStrip(strip, tab);
      }
      width = nextWidth;
      wasVisible = isVisible(width);
    });

    strip.addEventListener("scroll", onScroll, { passive: true });
    observer.observe(strip);
    return () => {
      strip.removeEventListener("scroll", onScroll);
      observer.disconnect();
    };
  }, [group.active, locale]);

  useLayoutEffect(() => {
    const next = new Map<string, number>();
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const tab of row.current?.querySelectorAll<HTMLElement>("[data-tab-view]") ?? []) {
      const id = tab.dataset.tabView!;
      const previous = tabOffsets.current.get(id);
      next.set(id, tab.offsetLeft);
      if (!reduceMotion && previous !== undefined && previous !== tab.offsetLeft) {
        tab.animate(
          [{ transform: `translateX(${previous - tab.offsetLeft}px)` }, { transform: "none" }],
          { duration: 150, easing: "ease-out" },
        );
      }
    }
    tabOffsets.current = next;
  }, [group.tabs]);

  function closeTab(tabId: string) {
    const tab = tabLabel(tabId)?.parentElement;
    if (group.active === tabId || tab?.contains(document.activeElement)) {
      const next = closePaneTabs(group, tabId)?.active;
      if (next !== undefined) tabLabel(next)?.focus({ preventScroll: true });
    }

    dispatch({ type: "close", pane, tabId });
  }

  useLayoutEffect(() => {
    const strip = list.current;
    if (!strip) return;
    return registerTabCommands(strip, {
      select(tab) {
        const tabId = tab.parentElement?.dataset.tabView;
        if (tabId === undefined) return;
        dispatch({ type: "select", pane, tabId });
        tab.focus({ preventScroll: true });
        revealTab(tabId);
      },
      openMenu(tab) {
        const tabId = tab.parentElement?.dataset.tabView;
        if (tabId === undefined) return;
        const { left, bottom } = tab.getBoundingClientRect();
        onOpenTabMenu({ pane, tabId, x: left, y: bottom });
      },
    });
  }, [group, dispatch, onOpenTabMenu]);

  return (
    <div className="pane-toolbar scrollbar-host" data-tablist-pane={pane} data-focused={focused}
      data-scrollbar-placement="outside"
      onPointerDown={() => dispatch({ type: "focus", pane })}
      onFocusCapture={() => dispatch({ type: "focus", pane })}>
      <div ref={list} id={listId} className="pane-tabs" role="tablist" data-tab-scrollport
        data-drop-end={destination?.anchor === null} aria-label={label}>
        <div ref={row} className="pane-tab-row" role="presentation">
          {group.tabs.map((id) => {
            const target = targets.get(id);
            const view = target && workspaceViews.get(target.id);
            if (!target || !view) return null;
            const { title, icon } = tabDetails(view, target);
            const closeLabel = t("closeView", { title });
            const selected = group.active === id;
            const dropEdge = destination?.anchor === id && drag.draggedTabId !== id
              ? destination.after ? "after" : "before"
              : undefined;
            return (
              <div key={id} className="workbench-tab" role="presentation" data-selected={selected}
                data-tab-view={id} data-dragged={drag.draggedTabId === id} data-drop-edge={dropEdge}
                onContextMenu={(event) => {
                  event.preventDefault();
                  if (drag.draggedTabId !== undefined) return;
                  onOpenTabMenu({ pane, tabId: id, x: event.clientX, y: event.clientY });
                }}
                onMouseDown={(event) => {
                  if (event.button === 1) event.preventDefault();
                }}
                onAuxClick={(event) => {
                  if (event.button !== 1) return;
                  event.preventDefault();
                  closeTab(id);
                }}>
                <button type="button" className="workbench-tab__label" role="tab" id={`workbench-tab-${id}`}
                  title={title} aria-label={title}
                  aria-haspopup="menu"
                  aria-controls={`workbench-panel-${id}`} aria-selected={selected} tabIndex={selected ? 0 : -1}
                  onClick={() => dispatch({ type: "select", pane, tabId: id })}
                  onPointerDown={(event) => drag.start(event, pane, id)}>
                  <Icon name={icon} size={14} />
                  <span className="workbench-tab__title">{title}</span>
                </button>
                <button type="button" className="workbench-tab__close"
                  title={closeLabel} aria-label={closeLabel}
                  tabIndex={selected ? 0 : -1}
                  onMouseDown={(event) => {
                    if (event.button === 0) event.preventDefault();
                  }}
                  onClick={() => closeTab(id)}><Icon name="close" size={14} /></button>
              </div>
            );
          })}
        </div>
      </div>
      <Scrollbar viewport={list} content={row} controls={listId} className="pane-tab-scrollbar"
        orientation="horizontal" wheelOnParent
        label={t("scrollEditorTabs", { pane: label })} />
    </div>
  );
}

export function Workbench() {
  const [layout, dispatch] = useReducer(workspaceReducer, initialLayout);
  const [sidebarSection, setSidebarSection] = useState<string | undefined>(workspaceSections[0]?.id);
  const [tabMenu, setTabMenu] = useState<TabMenuAnchor | null>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<PaneSize>({ width: 0, height: 0 });
  const hasPanes = layout.root !== null;
  const movedTabToFocus = useRef<string>(undefined);

  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;

    function measure({ width, height }: PaneSize) {
      setSize((current) => current.width === width && current.height === height ? current : { width, height });
    }

    measure(element.getBoundingClientRect());
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect));
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasPanes]);

  useLayoutEffect(() => {
    const tabId = movedTabToFocus.current;
    if (!tabId) return;
    movedTabToFocus.current = undefined;
    tabLabel(tabId)?.focus({ preventScroll: true });
  }, [layout.root]);

  function dispatchDrag(action: LayoutAction) {
    if ((action.type === "split" || (action.type === "place" && action.from !== action.destination.pane)) &&
      document.activeElement === tabLabel(action.tabId)) movedTabToFocus.current = action.tabId;
    dispatch(action);
  }

  const { panes: frames, splits } = useMemo(() => collectWorkspaceFrames(layout.root, size), [layout.root, size]);
  const frameByPane = useMemo(() => new Map(frames.map((frame) => [frame.pane.id, frame])), [frames]);
  const frameByView = useMemo(() => new Map(frames.flatMap((frame) =>
    frame.pane.tabs.map((id) => [id, frame] as const))), [frames]);
  const focusedPane = layout.focused ? frameByPane.get(layout.focused)?.pane : undefined;
  const activeTarget = focusedPane && layout.targets.get(focusedPane.active);
  const previewSplit = useCallback((action: Extract<LayoutAction, { type: "split" }>, bounds: PaneBounds) =>
    previewBounds(layout, action, size, bounds), [layout, size]);
  const drag = useTabDrag(dispatchDrag, frameByPane, previewSplit, hitWorkbenchTab);
  const destination = drag.destination;
  const dockPreview = destination?.type === "split" ? destination.bounds
    : destination?.type === "content" ? frameByPane.get(destination.pane)?.bounds : undefined;
  const sidebar = useContext(WorkspaceSidebar);
  const sidebarResize = useSidebarResize(sidebar.visible);
  const tabMenuPane = tabMenu ? frameByPane.get(tabMenu.pane)?.pane : undefined;

  function openSidebar(id: string) {
    setSidebarSection(id);
    sidebar.show();
  }

  function revealTarget(target: WorkspaceTarget) {
    const view = workspaceViews.get(target.id);
    if (!view) return;
    const id = workspaceTabId(target, view.singleton);
    revealTab(id);
    dispatch({ type: "select", tabId: id });
  }

  function openTarget(target: WorkspaceTarget) {
    const view = workspaceViews.get(target.id);
    if (!view) return;
    const id = workspaceTabId(target, view.singleton);
    revealTab(id);
    dispatch({ type: "open", tabId: id, target });
  }

  function dismissTabMenu(restoreFocus: boolean) {
    if (restoreFocus && tabMenu) tabLabel(tabMenu.tabId)?.focus({ preventScroll: true });
    setTabMenu(null);
  }

  const tabCommands = useCallback((group: Pane, tab: string) => {
    function close(scope: TabCloseScope) {
      const next = closePaneTabs(group, tab, scope);
      if (next === group) return undefined;
      return () => {
        const fallback = frames.find(({ pane }) => pane.id !== group.id && pane.id === layout.focused)
          ?? frames.find(({ pane }) => pane.id !== group.id);
        const tabId = next?.active ?? fallback?.pane.active;
        if (tabId !== undefined) {
          tabLabel(tabId)?.focus({ preventScroll: true });
        } else {
          const rail = sidebarResize.workbench.current?.querySelector(".workspace-rail nav");
          const button = rail?.querySelector<HTMLButtonElement>("[aria-pressed=true]")
            ?? rail?.querySelector<HTMLButtonElement>("button");
          button?.focus({ preventScroll: true });
        }
        dispatch({ type: "close", pane: group.id, tabId: tab, scope });
      };
    }
    return {
      "workbench.closeActiveTab": close("current"),
      "workbench.closeTabsToRight": close("right"),
      "workbench.closeTabsToLeft": close("left"),
      "workbench.closeOtherTabs": close("others"),
      "workbench.closePaneTabs": close("all"),
    } satisfies MenuCommands;
  }, [frames, layout.focused, sidebarResize.workbench]);

  useLayoutEffect(() => {
    if (!focusedPane) return;
    const handlers = tabCommands(focusedPane, focusedPane.active);
    return registerShortcutScope(window, "workspace", () =>
      sidebarResize.workbench.current?.closest("[inert]") ? undefined : handlers);
  }, [focusedPane, tabCommands, sidebarResize.workbench]);

  const workbench = (
    <main ref={sidebarResize.workbench} className="workbench"
      data-sidebar-resizing={sidebarResize.resizing}
      style={{ "--sidebar-width": `${sidebar.visible ? sidebarResize.width : 0}px` } as CSSProperties}>
      <WorkspaceNavigator sectionId={sidebarSection} onSelectSection={setSidebarSection} onOpen={openTarget} />
      {sidebar.visible && (
        <div className="workbench-sidebar-resizer" role="separator" tabIndex={0}
          aria-orientation="vertical" aria-controls="workspace-sidebar" aria-label={t("resizeSidebar")}
          aria-valuemin={sidebarResize.minWidth} aria-valuemax={sidebarResize.maxWidth}
          aria-valuenow={sidebarResize.width}
          onPointerDown={sidebarResize.start} onPointerMove={sidebarResize.track}
          onPointerUp={sidebarResize.stop} onPointerCancel={sidebarResize.stop}
          onLostPointerCapture={sidebarResize.stop} onKeyDown={sidebarResize.handleKeyDown} />
      )}
      {layout.root ? (
        <div ref={canvas} className="workbench-panes"
          data-single-pane={layout.root.kind === "pane"}
          data-tab-dragging={drag.draggedTabId !== undefined}
          onPointerDownCapture={drag.onPointerDownCapture} onClickCapture={drag.onClickCapture}
          onPointerMove={drag.track} onPointerUp={drag.finish} onPointerCancel={drag.cancel}
          onLostPointerCapture={drag.cancel}>
          {frames.map((frame, index) => (
            <div key={frame.pane.id} id={`workbench-${frame.pane.id}`} className="workbench-pane"
              style={position(frame.bounds, size)}>
              <PaneToolbar frame={frame} number={index + 1} focused={layout.focused === frame.pane.id}
                targets={layout.targets} dispatch={dispatch} drag={drag} onOpenTabMenu={setTabMenu} />
            </div>
          ))}
          {Array.from(layout.targets, ([id, target]) => {
            const frame = frameByView.get(id);
            const view = workspaceViews.get(target.id);
            if (!frame || !view) return null;
            const { pane } = frame;
            const { Page } = view;
            return (
              <PanePanelHost key={id} pane={pane.id} active={pane.active === id}>
                <ScrollArea as="section" id={`workbench-panel-${id}`} className="workbench-panel"
                  data-drop-pane={pane.id}
                  role="tabpanel" aria-labelledby={`workbench-tab-${id}`} tabIndex={0}
                  hidden={pane.active !== id} onFocusCapture={() => dispatch({ type: "focus", pane: pane.id })}
                  onPointerDown={() => dispatch({ type: "focus", pane: pane.id })}>
                  <Page {...target} title={tabDetails(view, target).title} open={openTarget} />
                </ScrollArea>
              </PanePanelHost>
            );
          })}
          {splits.map((split) => (
            <PaneSeparator key={`${split.id}:${split.primaryPane}`} frame={split} controls={`workbench-tabs-${split.primaryPane}`}
              onResize={(ratio) => dispatch({ type: "resize", frame: split, ratio })} />
          ))}
          {dockPreview && (
            <div className="workbench-dock-preview" style={position(dockPreview, size)}
              aria-hidden="true" />
          )}
        </div>
      ) : (
        <div className="workbench-empty-mark" aria-hidden="true" />
      )}
      {tabMenu && tabMenuPane?.tabs.includes(tabMenu.tabId) && (
        <ContextMenu key={`${tabMenu.pane}:${tabMenu.tabId}`} x={tabMenu.x} y={tabMenu.y}
          label={t("tabActions")} onDismiss={dismissTabMenu}
          items={tabCommands(tabMenuPane, tabMenu.tabId)} />
      )}
    </main>
  );

  return workspaceProviders.reduceRight<ReactNode>((children, Provider) => (
    <Provider activeTarget={activeTarget} openSidebar={openSidebar} revealTarget={revealTarget}>{children}</Provider>
  ), workbench);
}
