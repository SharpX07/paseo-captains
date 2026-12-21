import { useAgent, useRpc, useWorkspaceLayout } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { createContext, type ReactNode, useCallback, useContext } from "react";
import { openAttachmentRpc } from "../shared/rpc";

type OpenWorkspace = ((input: { workspaceId: string }) => void) | undefined;

const NOOP = () => undefined;
const OpenAttachmentContext = createContext<(path: string) => void>(NOOP);

/** Opens an attachment in Paseo's own file viewer (panel `paseo/file`, which brings zoom, Esc and
 * the back gesture), in the workspace of the Capitán's agent. The viewer reads only inside the
 * workspace, so the daemon first answers where the file sits in the Capitán's repo. */
export function OpenAttachmentProvider({
  captainId,
  agentId,
  openWorkspace,
  children,
}: {
  captainId: string;
  agentId: string | null;
  openWorkspace: OpenWorkspace;
  children: ReactNode;
}) {
  const toast = useToast();
  const locate = useRpc(openAttachmentRpc);
  const workspaceId = useAgent(agentId ?? "", (agent) => agent.workspaceId);
  const layout = useWorkspaceLayout(workspaceId ?? "");
  const open = useCallback(
    async (path: string) => {
      try {
        if (!workspaceId) throw new Error("El Capitán no tiene workspace todavía.");
        const inside = await locate({ captainId, path });
        layout.open({ panelId: "paseo/file", params: { path: inside.path } });
        openWorkspace?.({ workspaceId });
      } catch (error) {
        toast.error(
          `No se pudo abrir la imagen: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    },
    [captainId, layout, locate, openWorkspace, toast, workspaceId],
  );
  const run = useCallback(
    (path: string) => {
      void open(path);
    },
    [open],
  );
  return <OpenAttachmentContext.Provider value={run}>{children}</OpenAttachmentContext.Provider>;
}

export function useOpenAttachment() {
  return useContext(OpenAttachmentContext);
}
