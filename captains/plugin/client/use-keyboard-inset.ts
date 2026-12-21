import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Dimensions,
  Keyboard,
  type KeyboardEvent,
  LayoutAnimation,
  Platform,
  type StyleProp,
  type View,
  type ViewStyle,
} from "react-native";

/**
 * How far the keyboard reaches into a pane, in points. Both numbers are window
 * coordinates, so the answer does not depend on what the host puts around the
 * screen (header, bottom safe-area padding) or on whether the system already
 * resized the window for the keyboard: in that case the pane ends above the
 * keyboard and this is 0.
 */
export function keyboardOverlap(paneBottom: number, keyboardTop: number | null): number {
  if (keyboardTop === null) return 0;
  return Math.max(0, Math.round(paneBottom - keyboardTop));
}

/**
 * Keeps a chat pane clear of the on-screen keyboard.
 *
 * The plugin SDK exposes no keyboard or safe-area values, and `KeyboardAvoidingView`
 * guesses the pane's position from its layout inside its parent, which is wrong below a
 * host header and does nothing on Android (edge-to-edge, so the window is not resized).
 * This reads the keyboard's top edge from React Native's keyboard events and measures the
 * pane in the window, then pads the pane's bottom by the overlap. The message list inside
 * shrinks by the same amount and keeps scrolling; the composer stays above the keyboard.
 *
 * On web there is no on-screen keyboard to track, so the pane keeps its style untouched.
 */
export function useKeyboardPane(base: StyleProp<ViewStyle>) {
  const ref = useRef<View>(null);
  const keyboardTop = useRef<number | null>(null);
  const duration = useRef(0);
  const [inset, setInset] = useState(0);

  const measure = useCallback(() => {
    const top = keyboardTop.current;
    if (top === null) {
      setInset(0);
      return;
    }
    ref.current?.measureInWindow((_x, y, _width, height) => {
      if (Platform.OS === "ios" && duration.current > 0) {
        LayoutAnimation.configureNext(
          LayoutAnimation.create(duration.current, "keyboard", "opacity"),
        );
      }
      setInset(keyboardOverlap(y + height, top));
    });
  }, []);

  useEffect(() => {
    if (Platform.OS === "web") return undefined;
    const ios = Platform.OS === "ios";
    const onFrame = (event: KeyboardEvent) => {
      const { screenY, height } = event.endCoordinates;
      // A floating or split iPad keyboard does not reach the bottom edge, so it covers no pane.
      const docked = !ios || screenY + height >= Dimensions.get("window").height - 1;
      keyboardTop.current = docked ? screenY : null;
      duration.current = event.duration;
      measure();
    };
    const onHide = () => {
      keyboardTop.current = null;
      measure();
    };
    // iOS reports every frame change (show, hide, resize) before it animates; Android only
    // reports once the keyboard has settled and has a separate hide event.
    const subscriptions = ios
      ? [Keyboard.addListener("keyboardWillChangeFrame", onFrame)]
      : [
          Keyboard.addListener("keyboardDidShow", onFrame),
          Keyboard.addListener("keyboardDidHide", onHide),
        ];
    return () => {
      for (const subscription of subscriptions) subscription.remove();
    };
  }, [measure]);

  const style = useMemo(() => (inset > 0 ? [base, { paddingBottom: inset }] : base), [base, inset]);
  return { ref, style, onLayout: measure };
}
