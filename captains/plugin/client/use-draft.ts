import { type SetStateAction, useCallback, useRef, useState } from "react";
import { readDraft, writeDraft } from "./draft-store";

// The composer's text for one Capitán. It behaves like useState("") but is stored per Capitán, so
// it survives switching chats and, on web and Electron, reloading the app. Setting it to "" (what
// sending does) clears the stored copy.
export function useDraft(captainId: string) {
  const [text, setText] = useState(() => readDraft(captainId));
  const latest = useRef(text);
  const setDraft = useCallback(
    (next: SetStateAction<string>) => {
      const value = typeof next === "function" ? next(latest.current) : next;
      latest.current = value;
      setText(value);
      writeDraft(captainId, value);
    },
    [captainId],
  );
  return [text, setDraft] as const;
}
