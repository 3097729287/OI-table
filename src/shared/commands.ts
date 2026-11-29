import type { MessageKey } from "../i18n";

export const scopeLabels = {
  editor: "editor",
  workspace: "workspace",
  tab: "shortcutTabScope",
  window: "shortcutWindowScope",
} as const satisfies Record<string, MessageKey>;
export type CommandScope = keyof typeof scopeLabels;

type CommandDefinition = {
  scope: CommandScope;
  defaultKey: string;
  repeat?: true;
} & (
  | { label: MessageKey; alternateKey?: never }
  | { label?: never; alternateKey?: string }
);

// A label makes a command available in shortcut settings. IDs are persisted in user profiles.
export const commands = {
  "editor.toggleBreakpoint": { scope: "editor", label: "problemDebugToggleBreakpoint", defaultKey: "F9" },
  "workbench.toggleSidebar": { scope: "workspace", label: "sidebarToggle", defaultKey: "Mod+B" },
  "workbench.closeActiveTab": { scope: "workspace", label: "closeTab", defaultKey: "Ctrl+F4" },
  "workbench.closePaneTabs": { scope: "workspace", label: "closeAllTabs", defaultKey: "Ctrl+K" },
  "workbench.rename": { scope: "workspace", label: "personalRename", defaultKey: "F2" },
  "tabs.previous": { scope: "tab", defaultKey: "ArrowLeft", repeat: true },
  "tabs.next": { scope: "tab", defaultKey: "ArrowRight", repeat: true },
  "tabs.first": { scope: "tab", defaultKey: "Home" },
  "tabs.last": { scope: "tab", defaultKey: "End" },
  "tabs.openMenu": { scope: "tab", defaultKey: "Shift+F10", alternateKey: "ContextMenu" },
} as const satisfies Record<string, CommandDefinition>;

type Catalog = typeof commands;
export type CommandId = keyof Catalog;
type CommandsMatching<Definition> = {
  [Id in CommandId]: Catalog[Id] extends Definition ? Id : never
}[CommandId];
export type ConfigurableCommandId = CommandsMatching<{ label: MessageKey }>;
export type ShortcutOverrides = Partial<Record<ConfigurableCommandId, string | null>>;
export type CommandHandlers<Scope extends CommandScope = CommandScope> =
  Partial<Record<CommandId, () => void>> &
  Partial<Record<Exclude<CommandId, CommandsMatching<{ scope: Scope }>>, never>>;

export const commandIds = Object.keys(commands) as CommandId[];
function isConfigurable(id: CommandId): id is ConfigurableCommandId {
  return "label" in commands[id];
}
export const configurableCommandIds = commandIds.filter(isConfigurable);

function platformKey(key: string) {
  if (!key.startsWith("Mod+")) return key;
  const mac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);
  return (mac ? "Meta+" : "Ctrl+") + key.slice(4);
}

export function shortcutFor(id: CommandId, overrides?: ShortcutOverrides): string | null {
  const override = isConfigurable(id) ? overrides?.[id] : undefined;
  return override === undefined ? platformKey(commands[id].defaultKey) : override;
}

export function matchesShortcut(id: CommandId, shortcut: string, overrides?: ShortcutOverrides) {
  const definition = commands[id];
  return shortcutFor(id, overrides) === shortcut ||
    ("alternateKey" in definition && platformKey(definition.alternateKey) === shortcut);
}

export function planShortcutChange(id: ConfigurableCommandId, binding: string | null | undefined, overrides: ShortcutOverrides) {
  const defaultKey = shortcutFor(id);
  const effective = binding === undefined ? defaultKey : binding;
  const keybindings = { ...overrides };
  if (effective === defaultKey) delete keybindings[id];
  else keybindings[id] = effective;

  const conflicts: ConfigurableCommandId[] = [];
  if (effective !== null) {
    for (const other of commandIds) {
      if (other === id || commands[other].scope !== commands[id].scope || !matchesShortcut(other, effective, overrides)) continue;
      if (!isConfigurable(other)) return { reserved: true } as const;
      conflicts.push(other);
      keybindings[other] = null;
    }
  }
  return { reserved: false, conflicts, keybindings } as const;
}
