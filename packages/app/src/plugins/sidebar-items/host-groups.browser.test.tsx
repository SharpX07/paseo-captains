import { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CoreRegistriesProvider } from "@/core-actions/testing";
import { ToastProvider } from "@/contexts/toast-context";
import { defaultHostAppearance } from "@/hosts/appearance";
import {
  getHostRuntimeStore,
  type HostRuntimeController,
  type HostRuntimeSnapshot,
} from "@/runtime/host-runtime";
import type { HostProfile } from "@/types/host-connection";
import { pluginExecutionApprovals } from "../execution-approval";
import { pluginRegistry, useInstalledPlugins } from "../registry";
import { groupPluginSidebarItems } from "../sidebar-groups";
import { PluginSidebarItem } from "./index";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
beforeEach(() => vi.stubGlobal("React", React));

const HOSTS = ["header-host-a", "header-host-b"];
const PLUGIN_ID = "header-hosts-plugin";
const noop = () => {};

let root: Root | null = null;
let container: HTMLDivElement | null = null;
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

function seedConfiguredHosts(serverIds: readonly string[], loaded = true) {
  const store = getHostRuntimeStore() as unknown as {
    setHostsAndSync: (hosts: HostProfile[]) => void;
    markHostRegistryLoaded: () => void;
    hostRegistryLoaded: boolean;
  };
  store.hostRegistryLoaded = loaded;
  store.setHostsAndSync(
    serverIds.map((serverId) => ({
      serverId,
      label: serverId,
      appearance: defaultHostAppearance(),
      lifecycle: {},
      connections: [],
      preferredConnectionId: null,
      createdAt: "2026-09-01T00:00:00.000Z",
      updatedAt: "2026-09-01T00:00:00.000Z",
    })),
  );
  if (loaded) store.markHostRegistryLoaded();
}

function setHostRuntimeSnapshot(
  serverId: string,
  patch: Partial<Omit<HostRuntimeSnapshot, "serverId" | "clientGeneration">>,
) {
  const controllers = (
    getHostRuntimeStore() as unknown as {
      controllers: Map<string, HostRuntimeController>;
    }
  ).controllers;
  const controller = controllers.get(serverId);
  if (!controller) throw new Error(`Missing controller for ${serverId}`);
  (
    controller as unknown as {
      updateSnapshot: (
        patch: Partial<Omit<HostRuntimeSnapshot, "serverId" | "clientGeneration">>,
      ) => void;
    }
  ).updateSnapshot(patch);
}

function createFakeClient() {
  const client = new DaemonClient({
    url: "ws://127.0.0.1:1",
    clientId: "sidebar-header-hosts-test",
    reconnect: { enabled: false },
  });
  Object.assign(client, {
    observeEvents: () => ({
      ready: Promise.resolve({ subscriptionId: "events" }),
      subscribe: () => noop,
      release: async () => undefined,
    }),
  });
  return client;
}

function Harness() {
  const groups = groupPluginSidebarItems(useInstalledPlugins(), "header");
  const anchor = React.useRef(null);
  return (
    <>
      {groups.map((group) => (
        <PluginSidebarItem
          key={group.key}
          group={group}
          section="header"
          fallbackAnchorRef={anchor}
        />
      ))}
    </>
  );
}

async function mountOnHosts(
  statuses: Record<string, "online" | "offline">,
  hosts: readonly string[] = HOSTS,
) {
  seedConfiguredHosts(hosts);
  for (const serverId of hosts) {
    setHostRuntimeSnapshot(serverId, {
      client: createFakeClient(),
      connectionStatus: statuses[serverId],
    });
    pluginExecutionApprovals.setDecision(serverId, PLUGIN_ID, "approved");
  }
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      <QueryClientProvider client={queryClient}>
        <CoreRegistriesProvider>
          <ToastProvider>
            <Harness />
          </ToastProvider>
        </CoreRegistriesProvider>
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    for (const serverId of hosts) {
      const client = createFakeClient();
      pluginRegistry.installCatalog(
        serverId,
        [
          {
            id: PLUGIN_ID,
            requirements: { paseo: ">=0.8.0" },
            clientBundle: `(function(require) {
              const React = require("react");
              const { Text } = require("react-native");
              return { default: function(client) {
                client.addSidebarHeaderItem({
                  id: "status",
                  title: "Fleet",
                  Component: function Item() {
                    return React.createElement(Text, { testID: "header-item-body" }, "Fleet item");
                  },
                });
                return function() {};
              }};
            })`,
          },
        ],
        { client, audio: { play: async () => 0 } },
      );
      pluginRegistry.setCatalogStatus(serverId, "ready");
    }
  });
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  queryClient.clear();
  void AsyncStorage.clear();
  seedConfiguredHosts([], false);
  for (const serverId of HOSTS) pluginRegistry.removeHost(serverId);
});

describe("plugin header items on several hosts", () => {
  it("draws one item per host under its host heading", async () => {
    await mountOnHosts({ "header-host-a": "online", "header-host-b": "online" });

    for (const serverId of HOSTS) {
      expect(
        container?.querySelector(`[data-testid="plugin-host-heading-${serverId}"]`),
      ).not.toBeNull();
    }
    expect(container?.querySelectorAll('[data-testid="header-item-body"]')).toHaveLength(2);
  });

  it("dims an offline host's heading and makes only that host's row inert", async () => {
    await mountOnHosts({ "header-host-a": "online", "header-host-b": "offline" });

    const groups = Array.from(
      container?.querySelectorAll('[data-testid="plugin-sidebar-host-group"]') ?? [],
    );
    expect(groups).toHaveLength(2);
    const inertBodies = (group: Element) =>
      Array.from(group.querySelectorAll('[data-testid="header-item-body"]')).filter((body) => {
        for (let node: Element | null = body; node && node !== group; node = node.parentElement) {
          if (getComputedStyle(node).pointerEvents === "none") return true;
        }
        return false;
      });
    const [groupA, groupB] = groups;
    expect(
      groupA?.querySelector('[data-testid="plugin-host-heading-header-host-a"]'),
    ).not.toBeNull();
    expect(inertBodies(groupA!)).toHaveLength(0);
    expect(
      groupB?.querySelector('[data-testid="plugin-host-heading-header-host-b"]')?.textContent,
    ).toContain("Offline");
    expect(inertBodies(groupB!)).toHaveLength(1);
    expect(groupA?.textContent).not.toContain("Offline");
  });

  it("leaves a lone installation as it was when its host is down", async () => {
    await mountOnHosts({ "header-host-a": "offline" }, ["header-host-a"]);

    expect(container?.querySelector('[data-testid="plugin-sidebar-host-group"]')).toBeNull();
    const bodies = Array.from(
      container?.querySelectorAll('[data-testid="header-item-body"]') ?? [],
    );
    expect(bodies).toHaveLength(1);
    for (let node: Element | null = bodies[0] ?? null; node; node = node.parentElement) {
      expect(getComputedStyle(node).pointerEvents).not.toBe("none");
    }
  });
});
