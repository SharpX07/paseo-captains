import { describe, expect, it } from "vitest";
import { PluginTranslationRuntime } from "@getpaseo/plugin/client/host";
import type { InstalledPlugin } from "../types";
import { hostStatusLabelKey, isHostConnectionReachable, sidebarViews } from "./catalog";

function installed(serverId: string, pluginId: string, viewIds: string[]): InstalledPlugin {
  return {
    id: pluginId,
    serverId,
    locale: "en",
    i18n: new PluginTranslationRuntime({ getLocale: () => "en", subscribe: () => () => {} }),
    sidebarViews: viewIds.map((id) => ({ id, title: `View ${id}`, Component: () => null })),
  } as unknown as InstalledPlugin;
}

describe("sidebarViews", () => {
  it("keeps one entry per view and one installation per host that installs it", () => {
    const entries = sidebarViews([
      installed("host-a", "fleet", ["board"]),
      installed("host-b", "fleet", ["board"]),
    ]);

    expect(entries).toHaveLength(1);
    expect(entries[0]?.id).toBe("fleet/board");
    expect(entries[0]?.plugin.serverId).toBe("host-a");
    expect(entries[0]?.installations.map((item) => item.plugin.serverId)).toEqual([
      "host-a",
      "host-b",
    ]);
  });

  it("gives a single installation exactly one section", () => {
    const [entry] = sidebarViews([installed("host-a", "fleet", ["board"])]);
    expect(entry?.installations).toHaveLength(1);
  });

  it("keeps different views and plugins apart", () => {
    const entries = sidebarViews([
      installed("host-a", "fleet", ["board", "queue"]),
      installed("host-b", "other", ["board"]),
    ]);
    expect(entries.map((entry) => entry.id)).toEqual(["fleet/board", "fleet/queue", "other/board"]);
  });
});

describe("isHostConnectionReachable", () => {
  it("treats only offline and error hosts as unreachable", () => {
    expect(isHostConnectionReachable("online")).toBe(true);
    expect(isHostConnectionReachable("connecting")).toBe(true);
    expect(isHostConnectionReachable("idle")).toBe(true);
    expect(isHostConnectionReachable("offline")).toBe(false);
    expect(isHostConnectionReachable("error")).toBe(false);
  });
});

describe("hostStatusLabelKey", () => {
  const statuses = ["idle", "connecting", "online", "offline", "error"] as const;

  it("says Offline exactly for the hosts that are dimmed", () => {
    for (const status of statuses) {
      expect(hostStatusLabelKey(status) === "sidebar.view.hostOffline").toBe(
        !isHostConnectionReachable(status),
      );
    }
  });

  it("labels only connecting and unreachable hosts", () => {
    expect(hostStatusLabelKey("online")).toBeNull();
    expect(hostStatusLabelKey("idle")).toBeNull();
    expect(hostStatusLabelKey("connecting")).toBe("sidebar.view.hostConnecting");
  });
});
