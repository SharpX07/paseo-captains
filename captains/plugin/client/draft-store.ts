import { Platform } from "react-native";

// A plugin client has no storage API (no AsyncStorage, and useSettings is one host-wide document),
// so drafts live in a module map that outlives the chat screen, and in the browser's localStorage
// on web and Electron so a reload keeps them. Native keeps them in memory only: they survive
// switching chats, not a restart of the app.

// This plugin typechecks without the DOM library. Declare only what this module uses.
declare const localStorage: {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

const PREFIX = "captains.draft.";
const memory = new Map<string, string>();

// Storage can be missing or refuse a write (private mode, full quota). The map still holds the
// draft then, so a failure here costs only the reload.
function withStorage(run: () => void) {
  if (Platform.OS !== "web") return;
  try {
    run();
  } catch {
    // Keep the in-memory draft.
  }
}

export function readDraft(captainId: string): string {
  const held = memory.get(captainId);
  if (held !== undefined) return held;
  let stored = "";
  withStorage(() => {
    stored = localStorage.getItem(PREFIX + captainId) ?? "";
  });
  if (stored) memory.set(captainId, stored);
  return stored;
}

// An empty draft is removed, so sending leaves nothing behind.
export function writeDraft(captainId: string, text: string) {
  if (text === "") {
    memory.delete(captainId);
    withStorage(() => localStorage.removeItem(PREFIX + captainId));
    return;
  }
  memory.set(captainId, text);
  withStorage(() => localStorage.setItem(PREFIX + captainId, text));
}
