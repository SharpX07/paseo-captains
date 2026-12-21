import { usePaseo } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import type { SlashCommand } from "./command-model";

// Paseo's cache policy for an agent's commands (packages/app/src/agent-commands/cache/index.ts).
const STALE_MS = 600_000;
const KEPT_MS = 1_800_000;
const RETRIES = 3;
const LOADING_REVEAL_MS = 300;

const commandsKey = (agentId: string | null) => ["captains", "commands", agentId] as const;

export interface Commands {
  commands: readonly SlashCommand[];
  /** `pending`: still on its way within the reveal delay, so the menu stays shut. */
  state: "pending" | "loading" | "ready" | "error";
  error: string | null;
  retry: () => void;
}

// The slash commands and skills the Capitán's session loaded, asked for only while `wanted`.
export function useCommands(agentId: string | null, wanted: boolean): Commands {
  const paseo = usePaseo();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: commandsKey(agentId),
    enabled: wanted && agentId !== null,
    staleTime: STALE_MS,
    gcTime: KEPT_MS,
    retry: RETRIES,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 5000),
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<SlashCommand[]> => {
      if (!agentId) return [];
      const result = await paseo.agents.ref(agentId).commands();
      if (result.error) throw new Error(result.error);
      return result.commands;
    },
  });
  const [revealed, setRevealed] = useState(false);
  const waiting = wanted && query.data === undefined && !query.isError;
  useEffect(() => {
    if (!waiting) {
      setRevealed(false);
      return undefined;
    }
    const timer = setTimeout(() => setRevealed(true), LOADING_REVEAL_MS);
    return () => clearTimeout(timer);
  }, [waiting]);
  // Reset rather than refetch: a refetch keeps the error status while it runs.
  const retry = useCallback(() => {
    void queryClient.resetQueries({ queryKey: commandsKey(agentId), exact: true });
  }, [queryClient, agentId]);
  const failed = query.isError && query.data === undefined;
  return {
    commands: query.data ?? NO_COMMANDS,
    state: pickState(failed, waiting, revealed),
    error: failed ? query.error.message : null,
    retry,
  };
}

const NO_COMMANDS: readonly SlashCommand[] = [];

function pickState(failed: boolean, waiting: boolean, revealed: boolean): Commands["state"] {
  if (failed) return "error";
  if (!waiting) return "ready";
  return revealed ? "loading" : "pending";
}
