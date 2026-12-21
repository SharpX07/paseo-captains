import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { findMatches, findPosition } from "./find-model";

// Earlier pages read on their own while a query finds nothing, before waiting for ↑.
const AUTO_PAGES = 5;

interface Row {
  kind: string;
  key: string;
  text?: string;
}

// The find bar's state. The current match is held by row key, so earlier pages prepended above it
// do not move it.
export function useFind(
  rows: readonly Row[],
  loadOlder: () => Promise<boolean>,
  canLoadOlder: boolean,
) {
  const [open, setOpen] = useState(false);
  const [query, setQueryState] = useState("");
  const [currentKey, setCurrentKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const wantOlderThan = useRef<string | null>(null);
  const autoPages = useRef(0);

  const matches = useMemo(() => (open ? findMatches(rows, query) : []), [open, rows, query]);
  const found = currentKey ? matches.indexOf(currentKey) : -1;
  const index = found >= 0 ? found : matches.length - 1;
  const activeKey = index >= 0 ? (matches[index] ?? null) : null;

  const readBack = useCallback(() => {
    if (busy || !canLoadOlder) return;
    setBusy(true);
    loadOlder()
      .catch(() => false)
      .finally(() => setBusy(false));
  }, [busy, canLoadOlder, loadOlder]);

  const setQuery = useCallback((text: string) => {
    setQueryState(text);
    setCurrentKey(null);
    autoPages.current = 0;
  }, []);

  // A query that finds nothing reads back a few pages on its own.
  useEffect(() => {
    if (!open || !query.trim() || matches.length > 0 || busy || !canLoadOlder) return;
    if (autoPages.current >= AUTO_PAGES) return;
    autoPages.current += 1;
    readBack();
  }, [open, query, matches.length, busy, canLoadOlder, readBack]);

  // After ↑ at the oldest match read a page back, move to the match just above it.
  useEffect(() => {
    const anchor = wantOlderThan.current;
    if (!anchor || busy) return;
    wantOlderThan.current = null;
    const at = matches.indexOf(anchor);
    if (at > 0) setCurrentKey(matches[at - 1] ?? anchor);
  }, [matches, busy]);

  const older = useCallback(() => {
    if (index > 0) {
      setCurrentKey(matches[index - 1] ?? null);
      return;
    }
    if (activeKey) wantOlderThan.current = activeKey;
    readBack();
  }, [index, matches, activeKey, readBack]);

  const newer = useCallback(() => {
    if (index >= 0 && index < matches.length - 1) setCurrentKey(matches[index + 1] ?? null);
  }, [index, matches]);

  const show = useCallback(() => setOpen(true), []);
  const close = useCallback(() => {
    setOpen(false);
    setQueryState("");
    setCurrentKey(null);
  }, []);

  return {
    open,
    query,
    setQuery,
    busy,
    activeKey,
    position: findPosition(index, matches.length, query),
    older,
    newer,
    show,
    close,
  };
}
