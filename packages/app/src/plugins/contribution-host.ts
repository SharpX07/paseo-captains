import AsyncStorage from "@react-native-async-storage/async-storage";

const STORAGE_KEY = "plugin.contribution-hosts";

export interface ContributionHostStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

let preferredHosts = new Map<string, string>();
let hydration: Promise<void> | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function parseStoredHosts(raw: string | null): Map<string, string> {
  const parsed = new Map<string, string>();
  if (!raw) return parsed;
  const value: unknown = JSON.parse(raw);
  if (typeof value !== "object" || value === null || Array.isArray(value)) return parsed;
  for (const [key, serverId] of Object.entries(value)) {
    if (typeof serverId === "string") parsed.set(key, serverId);
  }
  return parsed;
}

/**
 * Loads the remembered hosts once. A host picked before the read finishes wins over the stored one.
 * A failed read leaves the in-memory map as it is; the next pick overwrites the stored value.
 */
export function hydratePluginContributionHosts(
  storage: ContributionHostStorage = AsyncStorage,
): Promise<void> {
  hydration ??= (async () => {
    try {
      const stored = parseStoredHosts(await storage.getItem(STORAGE_KEY));
      if (stored.size === 0) return;
      preferredHosts = new Map([...stored, ...preferredHosts]);
      notify();
    } catch (error) {
      console.warn("[Plugins] Could not read remembered plugin hosts", error);
    }
  })();
  return hydration;
}

export function subscribePluginContributionHosts(listener: () => void): () => void {
  listeners.add(listener);
  void hydratePluginContributionHosts();
  return () => listeners.delete(listener);
}

export function getPluginContributionHosts(): ReadonlyMap<string, string> {
  return preferredHosts;
}

export function getPreferredPluginContributionHost(contributionId: string): string | null {
  return preferredHosts.get(contributionId) ?? null;
}

export function rememberPluginContributionHost(
  contributionId: string,
  serverId: string,
  storage: ContributionHostStorage = AsyncStorage,
): void {
  if (preferredHosts.get(contributionId) === serverId) return;
  preferredHosts = new Map(preferredHosts).set(contributionId, serverId);
  notify();
  // Wait for the stored picks first, or this write would drop the ones not yet loaded.
  void hydratePluginContributionHosts(storage)
    .then(() => storage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(preferredHosts))))
    .catch((error: unknown) => {
      console.warn("[Plugins] Could not save remembered plugin hosts", error);
    });
}

/**
 * The host a plugin's screens and sidebar items share: the host last picked on one of its screens
 * or last opened from one of its items.
 */
export function pluginScreensHostKey(pluginId: string): string {
  return `${pluginId}/screens`;
}

// COMPAT(pluginSidebarAliases): added in v0.11.0, remove after 2027-03-29
/** The host an `addSidebarItem` row last opened, which its screen's host switcher also sets. */
export function legacySidebarItemHostKey(pluginId: string, itemId: string): string {
  return `${pluginId}/sidebar/${itemId}`;
}
