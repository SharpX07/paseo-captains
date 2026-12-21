import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useTranslation } from "react-i18next";
import { HostStatusDot } from "@/components/host-status-dot";
import { useHostRuntimeConnectionStatus, useHosts } from "@/runtime/host-runtime";
import { isHostConnectionReachable } from "./catalog";

/** A host's status dot, label and connection status. Dimmed while the host is unreachable. */
export function PluginHostHeading({ serverId }: { serverId: string }) {
  const { t } = useTranslation();
  const hosts = useHosts();
  const status = useHostRuntimeConnectionStatus(serverId);
  const label = hosts.find((host) => host.serverId === serverId)?.label ?? serverId;
  return (
    <View
      style={[styles.header, !isHostConnectionReachable(status) && styles.dimmed]}
      testID={`plugin-host-heading-${serverId}`}
    >
      <HostStatusDot serverId={serverId} />
      <Text style={styles.label} numberOfLines={1}>
        {label}
      </Text>
      {status === "online" ? null : (
        <Text style={styles.status}>
          {t(status === "connecting" ? "sidebar.view.hostConnecting" : "sidebar.view.hostOffline")}
        </Text>
      )}
    </View>
  );
}

/**
 * One host's copy of a sidebar view, under the host's heading. A host the app cannot reach is
 * dimmed with its status and its view is not mounted, so nothing in it opens a workspace on a dead
 * host.
 */
export function SidebarViewHostSection({
  serverId,
  children,
}: {
  serverId: string;
  children: ReactNode;
}) {
  const reachable = isHostConnectionReachable(useHostRuntimeConnectionStatus(serverId));
  return (
    <View
      style={[styles.section, reachable ? styles.reachable : styles.unreachable]}
      testID={`plugin-sidebar-view-host-${serverId}`}
    >
      <PluginHostHeading serverId={serverId} />
      {reachable ? <View style={styles.body}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  section: { flexShrink: 1, flexGrow: 1, minHeight: 0 },
  reachable: { flexBasis: 0 },
  unreachable: { flexGrow: 0 },
  dimmed: { opacity: 0.5 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
  },
  label: { flexShrink: 1, fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted },
  status: { fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted },
  body: { flex: 1, minHeight: 0 },
}));
