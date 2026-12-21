import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContributionHostStorage } from "./contribution-host";

function memoryStorage(initial: string | null = null) {
  let stored = initial;
  const storage: ContributionHostStorage = {
    getItem: async () => stored,
    setItem: async (_key, value) => {
      stored = value;
    },
  };
  return { storage, read: () => stored };
}

async function freshModule() {
  vi.resetModules();
  return import("./contribution-host");
}

describe("remembered plugin hosts", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("survives an app restart", async () => {
    const { storage, read } = memoryStorage();
    const first = await freshModule();
    first.rememberPluginContributionHost("fleet/screens", "host-b", storage);
    await first.hydratePluginContributionHosts(storage);
    await vi.waitFor(() => expect(read()).not.toBeNull());

    const restarted = await freshModule();
    await restarted.hydratePluginContributionHosts(storage);
    expect(restarted.getPreferredPluginContributionHost("fleet/screens")).toBe("host-b");
  });

  it("keeps stored picks when another one is made before the read finishes", async () => {
    const { storage, read } = memoryStorage(JSON.stringify({ "a/screens": "host-a" }));
    const mod = await freshModule();
    mod.rememberPluginContributionHost("b/screens", "host-b", storage);
    await vi.waitFor(() => expect(read()).toContain("b/screens"));

    expect(JSON.parse(read() ?? "{}")).toEqual({ "a/screens": "host-a", "b/screens": "host-b" });
  });

  it("notifies subscribers once stored picks load", async () => {
    const { storage } = memoryStorage(JSON.stringify({ "a/screens": "host-a" }));
    const mod = await freshModule();
    const listener = vi.fn();
    const hydrating = mod.hydratePluginContributionHosts(storage);
    mod.subscribePluginContributionHosts(listener);
    await hydrating;
    expect(listener).toHaveBeenCalledTimes(1);
    expect(mod.getPreferredPluginContributionHost("a/screens")).toBe("host-a");
  });

  it("ignores unreadable stored data", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const mod = await freshModule();
    await mod.hydratePluginContributionHosts(memoryStorage("not json").storage);
    expect(mod.getPluginContributionHosts().size).toBe(0);
  });
});
