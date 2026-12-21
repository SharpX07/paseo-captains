import { router, usePathname } from "expo-router";
import { useCallback, useMemo } from "react";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { SidebarHeaderRow } from "@/components/sidebar/sidebar-header-row";
import { useHostRuntimeConnectionStatuses } from "@/runtime/host-runtime";
import { usePanelStore } from "@/stores/panel-store";
import { rememberPluginContributionHost } from "../contribution-host";
import { pluginIconComponent } from "../icons";
import { buildPluginSurfaceRoute, hostIdFromPathname } from "../routes";
import { isHostConnectionReachable } from "../sidebar-view/catalog";
import { selectPluginSidebarTarget, type PluginSidebarGroup } from "../sidebar-groups";

// COMPAT(pluginSidebarAliases): added in v0.11.0, remove after 2027-03-29
/**
 * An `addSidebarItem({ id, title, icon, surface })` row. It opens `/sidebar/<id>`, so the screen's
 * header and host switcher belong to this item.
 */
export function LegacyPluginSidebarRow({
  group,
  onBeforeNavigate,
}: {
  group: Extract<PluginSidebarGroup, { kind: "legacy" }>;
  onBeforeNavigate?: () => void;
}) {
  const pathname = usePathname();
  const identity = { kind: "sidebar", id: group.contributionId } as const;
  const serverIds = useMemo(
    () => group.targets.map((candidate) => candidate.plugin.serverId),
    [group.targets],
  );
  const statuses = useHostRuntimeConnectionStatuses(serverIds);
  const target = selectPluginSidebarTarget(
    group,
    hostIdFromPathname(pathname),
    undefined,
    (serverId) => isHostConnectionReachable(statuses.get(serverId) ?? "connecting"),
  );
  const unreachable = !isHostConnectionReachable(
    statuses.get(target.plugin.serverId) ?? "connecting",
  );
  const route = buildPluginSurfaceRoute(target.plugin.serverId, group.pluginId, identity);
  const isActive = group.targets.some(
    (candidate) =>
      pathname === buildPluginSurfaceRoute(candidate.plugin.serverId, group.pluginId, identity),
  );
  const navigate = useCallback(() => {
    rememberPluginContributionHost(group.key, target.plugin.serverId);
    onBeforeNavigate?.();
    usePanelStore.getState().showMobileAgent();
    router.push(route);
  }, [group.key, onBeforeNavigate, route, target.plugin.serverId]);
  const row = (
    <SidebarHeaderRow
      icon={pluginIconComponent(group.icon)}
      label={group.title}
      onPress={navigate}
      isActive={isActive}
      testID={`plugin-sidebar-${group.pluginId}-${group.contributionId}`}
      variant="compact"
    />
  );
  // Every host with this row is down: dimmed and inert rather than opening a dead host.
  return unreachable ? (
    <View style={styles.unreachable} pointerEvents="none">
      {row}
    </View>
  ) : (
    row
  );
}

const styles = StyleSheet.create({ unreachable: { opacity: 0.5 } });
