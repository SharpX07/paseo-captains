import { PluginTranslationRuntime } from "@getpaseo/plugin/client/host";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import type { InstalledPlugin } from "./types";
import {
  legacySidebarItemHostKey,
  pluginScreensHostKey,
  rememberPluginContributionHost,
} from "./contribution-host";
import {
  groupPluginSidebarItems,
  isPluginSidebarFooterIcon,
  scopePluginSidebarFooterGroup,
  selectPluginSidebarTarget,
  splitPluginSidebarGroupByHost,
} from "./sidebar-groups";

function installed(
  serverId: string,
  contributionId = "main",
  legacySidebarItems: InstalledPlugin["legacySidebarItems"] = [],
  pluginId = "example",
): InstalledPlugin {
  return {
    id: pluginId,
    cleanup: () => undefined,
    serverId,
    clientBundle: serverId,
    lifetime: new AbortController(),
    locale: "en",
    i18n: new PluginTranslationRuntime({ getLocale: () => "en", subscribe: () => () => {} }),
    queryClient: new QueryClient(),
    paseo: {} as InstalledPlugin["paseo"],
    invoke: async () => undefined,
    subscribe: () => {
      throw new Error("Subscriptions are not used here");
    },
    settingsScreens: [],
    surfaces: [{ id: "surface", title: "Surface", Component: () => null }],
    sidebarViews: [],
    sidebarItems: {
      header: [{ id: contributionId, title: "Example", Component: () => null }],
      footer: [{ id: "status", title: "Status", Component: () => null }],
    },
    legacySidebarItems,
    workspaceRowBadgeItems: [],
    filePanels: [],
    composerItems: [],
    composerPillItems: [],
    newWorkspaceItems: [],
    workspacePanels: [],
    actions: [],
    keybindings: [],
    commandCenterItems: [],
    clientSlashCommands: [],
    attachmentSources: [],
    themes: [],
    timelineTransformers: [],
    timelineRenderers: [],
    notificationOpenHandlers: [],
    chatFooterItems: [],
  };
}

describe("groupPluginSidebarItems", () => {
  it("coalesces the same plugin contribution across hosts", () => {
    const groups = groupPluginSidebarItems([installed("host-a"), installed("host-b")], "header");

    expect(groups).toHaveLength(1);
    expect(groups[0]?.targets.map((target) => target.plugin.serverId)).toEqual([
      "host-a",
      "host-b",
    ]);
  });

  it("keeps different contribution ids separate", () => {
    const groups = groupPluginSidebarItems(
      [installed("host-a", "main"), installed("host-b", "settings")],
      "header",
    );

    expect(groups.map((group) => group.key)).toEqual([
      "example/sidebar/main",
      "example/sidebar/settings",
    ]);
  });

  it("keeps a legacy addSidebarItem as its own kind, with its icon, in the header only", () => {
    const legacy = [{ id: "entry", title: "Legacy", icon: "Blocks", surface: "surface" }];
    const plugins = [installed("host-a", "main", legacy), installed("host-b", "main", legacy)];
    const [legacyGroup, itemGroup] = groupPluginSidebarItems(plugins, "header");

    expect(legacyGroup).toMatchObject({ kind: "legacy", title: "Legacy", icon: "Blocks" });
    expect(legacyGroup?.targets.map((target) => target.plugin.serverId)).toEqual([
      "host-a",
      "host-b",
    ]);
    expect(itemGroup?.kind).toBe("item");
    expect(groupPluginSidebarItems(plugins, "footer").map((group) => group.kind)).toEqual(["item"]);
  });

  it("groups only the requested section", () => {
    const groups = groupPluginSidebarItems([installed("host-a")], "footer");

    expect(groups.map((group) => group.key)).toEqual(["example/sidebar-footer/status"]);
    expect(isPluginSidebarFooterIcon(scopePluginSidebarFooterGroup(groups[0]!, null))).toBe(false);
  });
});

describe("selectPluginSidebarTarget", () => {
  const legacy = [{ id: "entry", title: "Legacy", icon: "Blocks", surface: "surface" }];

  function hostsOf(section: "header" | "footer", pluginId: string) {
    const plugins = ["host-a", "host-b"].map((serverId) =>
      installed(serverId, "main", legacy, pluginId),
    );
    return groupPluginSidebarItems(plugins, section).map(
      (group) => selectPluginSidebarTarget(group, null).plugin.serverId,
    );
  }

  it("prefers the current route's host", () => {
    const [group] = groupPluginSidebarItems([installed("host-a"), installed("host-b")], "footer");
    expect(selectPluginSidebarTarget(group!, "host-b").plugin.serverId).toBe("host-b");
  });

  it("scopes footer presentation and rendering to the route host before the remembered host", () => {
    const rowHost = installed("row-host", "main", [], "mixed-footer");
    const iconHost = installed("icon-host", "main", [], "mixed-footer");
    iconHost.sidebarItems.footer[0].presentation = "icon";
    const [group] = groupPluginSidebarItems([iconHost, rowHost], "footer");
    rememberPluginContributionHost(pluginScreensHostKey("mixed-footer"), "icon-host");

    const routed = scopePluginSidebarFooterGroup(group, "row-host");
    expect(isPluginSidebarFooterIcon(routed)).toBe(false);
    expect(routed.target.plugin.serverId).toBe("row-host");

    const remembered = scopePluginSidebarFooterGroup(group, null);
    expect(isPluginSidebarFooterIcon(remembered)).toBe(true);
    expect(remembered.target.plugin.serverId).toBe("icon-host");
  });

  it("carries the host picked on any of a plugin's screens to all its items, but not legacy rows", () => {
    expect(hostsOf("header", "screens")).toEqual(["host-a", "host-a"]);
    rememberPluginContributionHost(pluginScreensHostKey("screens"), "host-b");
    // Header: the legacy row keeps its own host; the item follows the screens' host.
    expect(hostsOf("header", "screens")).toEqual(["host-a", "host-b"]);
    expect(hostsOf("footer", "screens")).toEqual(["host-b"]);
    expect(hostsOf("footer", "other")).toEqual(["host-a"]);
  });

  it("keeps a legacy row's host under its own key", () => {
    rememberPluginContributionHost(legacySidebarItemHostKey("legacy-row", "entry"), "host-b");
    expect(hostsOf("header", "legacy-row")).toEqual(["host-b", "host-a"]);
  });
});

describe("selectPluginSidebarTarget with unreachable hosts", () => {
  const down = new Set<string>();
  const setDown = (...serverIds: string[]) => {
    down.clear();
    for (const serverId of serverIds) down.add(serverId);
  };
  const reachable = (serverId: string) => !down.has(serverId);

  function pick(pluginId: string, currentHostId: string | null) {
    const [group] = groupPluginSidebarItems(
      [installed("host-a", "main", [], pluginId), installed("host-b", "main", [], pluginId)],
      "header",
    );
    return selectPluginSidebarTarget(group!, currentHostId, undefined, reachable).plugin.serverId;
  }

  it("skips the current route's host when it is down", () => {
    setDown("host-b");
    expect(pick("down-current", "host-b")).toBe("host-a");
  });

  it("skips the remembered host when it is down", () => {
    rememberPluginContributionHost(pluginScreensHostKey("down-remembered"), "host-b");
    setDown("host-b");
    expect(pick("down-remembered", null)).toBe("host-a");
    setDown();
    expect(pick("down-remembered", null)).toBe("host-b");
  });

  it("keeps the normal choice when every host is down", () => {
    setDown("host-a", "host-b");
    expect(pick("all-down", "host-b")).toBe("host-b");
  });
});

describe("splitPluginSidebarGroupByHost", () => {
  it("returns one group per host, in host order, for an item on several hosts", () => {
    const [group] = groupPluginSidebarItems(
      [installed("host-a", "main", [], "split"), installed("host-b", "main", [], "split")],
      "header",
    );
    const split = splitPluginSidebarGroupByHost(group!);

    expect(split.map((part) => part.targets[0]?.plugin.serverId)).toEqual(["host-a", "host-b"]);
    expect(split.map((part) => part.targets.length)).toEqual([1, 1]);
    expect(split.every((part) => part.key === group!.key)).toBe(true);
  });

  it("splits a legacy row the same way", () => {
    const legacy = [{ id: "entry", title: "Legacy", icon: "Blocks", surface: "surface" }];
    const row = groupPluginSidebarItems(
      [
        installed("host-a", "main", legacy, "split-l"),
        installed("host-b", "main", legacy, "split-l"),
      ],
      "header",
    ).find((group) => group.kind === "legacy");
    expect(splitPluginSidebarGroupByHost(row as never)).toHaveLength(2);
  });

  it("leaves a single installation untouched", () => {
    const [group] = groupPluginSidebarItems([installed("host-a", "main", [], "one")], "header");
    expect(splitPluginSidebarGroupByHost(group!)).toEqual([group]);
  });
});
