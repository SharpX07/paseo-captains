import type { HostRuntimeConnectionStatus } from "@/runtime/host-runtime";
import type { PluginCatalogStatus } from "../registry";
import type { InstalledPlugin } from "../types";

/** One host's copy of a view. */
export interface SidebarViewInstallation {
  plugin: InstalledPlugin;
  view: InstalledPlugin["sidebarViews"][number];
}

/**
 * A view as the user picks it: one per plugin and view id, however many hosts install it. The
 * selection stores `id`, so it does not name a host; the sidebar draws one section per installation.
 */
export interface SidebarViewEntry {
  id: string;
  title: string;
  /** The first installation; its title names the view in the picker. */
  plugin: InstalledPlugin;
  view: InstalledPlugin["sidebarViews"][number];
  installations: SidebarViewInstallation[];
}

/** A host the app cannot reach right now. A host still connecting counts as reachable. */
export function isHostConnectionReachable(status: HostRuntimeConnectionStatus): boolean {
  return status !== "offline" && status !== "error";
}

/** The status word shown beside a host: set exactly when the host is not plainly up. */
export function hostStatusLabelKey(
  status: HostRuntimeConnectionStatus,
): "sidebar.view.hostConnecting" | "sidebar.view.hostOffline" | null {
  if (!isHostConnectionReachable(status)) return "sidebar.view.hostOffline";
  return status === "connecting" ? "sidebar.view.hostConnecting" : null;
}

export function hasLoadingPluginCatalog(input: {
  hosts: readonly { serverId: string }[];
  hostRegistryLoaded: boolean;
  getConnectionStatus(serverId: string): HostRuntimeConnectionStatus;
  getCatalogStatus(serverId: string): PluginCatalogStatus;
}): boolean {
  if (input.hosts.length === 0) return !input.hostRegistryLoaded;
  return input.hosts.some((host) => {
    if (input.getCatalogStatus(host.serverId) !== "loading") return false;
    const connectionStatus = input.getConnectionStatus(host.serverId);
    return connectionStatus !== "offline" && connectionStatus !== "error";
  });
}

export function sidebarViews(plugins: readonly InstalledPlugin[]): SidebarViewEntry[] {
  const entries = new Map<string, SidebarViewEntry>();
  for (const plugin of plugins) {
    for (const view of plugin.sidebarViews) {
      const id = `${plugin.id}/${view.id}`;
      const existing = entries.get(id);
      if (existing) {
        existing.installations.push({ plugin, view });
        continue;
      }
      entries.set(id, {
        id,
        title: plugin.i18n.resolve(view.title, plugin.locale),
        plugin,
        view,
        installations: [{ plugin, view }],
      });
    }
  }
  return [...entries.values()];
}
