import { useCallback, useMemo, type ReactNode } from "react";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useHostRuntimeConnectionStatuses } from "@/runtime/host-runtime";
import { isHostConnectionReachable } from "../sidebar-view/catalog";

/** Whether a host in `serverIds` can be reached now. A host with no status yet counts as connecting. */
export function useHostReachability(serverIds: readonly string[]): (serverId: string) => boolean {
  const statuses = useHostRuntimeConnectionStatuses(serverIds);
  return useCallback(
    (serverId) => isHostConnectionReachable(statuses.get(serverId) ?? "connecting"),
    [statuses],
  );
}

export function useHostUnreachable(serverId: string): boolean {
  const serverIds = useMemo(() => [serverId], [serverId]);
  return !useHostReachability(serverIds)(serverId);
}

/** A row whose host is down: dimmed and inert, so nothing in it opens that host. */
export function DimWhenUnreachable({
  unreachable,
  children,
}: {
  unreachable: boolean;
  children: ReactNode;
}) {
  return unreachable ? <View style={styles.unreachable}>{children}</View> : children;
}

const styles = StyleSheet.create({ unreachable: { opacity: 0.5, pointerEvents: "none" } });
