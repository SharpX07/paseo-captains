import { Icon } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Image,
  Modal,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { listenForEscape } from "./web";

// Same role as Paseo's AttachmentLightbox (packages/app/src/components/attachment-lightbox.tsx):
// the picture over a dark backdrop, closed by Esc, back, a tap outside it or the X. Paseo's version
// leans on app-only modules (overlay registry, zoomable viewport), so this one is plain React
// Native. The back gesture arrives as onRequestClose; Esc on web is caught by `listenForEscape`.
const PADDING = 16;
const BACKDROP = "rgba(0,0,0,0.9)";

interface ViewerImage {
  uri: string;
  label: string;
}

interface Size {
  width: number;
  height: number;
}

/** The largest size with the picture's proportions that fits the room, never above its own size. */
function fitWithin(picture: Size, room: Size): Size {
  const scale = Math.min(room.width / picture.width, room.height / picture.height, 1);
  return { width: Math.round(picture.width * scale), height: Math.round(picture.height * scale) };
}

interface Insets {
  top: number;
  bottom: number;
  side: number;
}

// The plugin SDK does not expose the safe area (Paseo's lightbox reads it with useSafeAreaInsets),
// so the margins are fixed guesses per platform. iOS is sized for the worst common case, a Dynamic
// Island iPhone: ~59 pt at the top, the home indicator at the bottom and the notch side in
// landscape. Older iPhones just get a little extra margin. Android reads the status bar height.
function viewerInsets(landscape: boolean): Insets {
  if (Platform.OS === "ios") {
    return { top: 60, bottom: 34, side: landscape ? 48 : PADDING };
  }
  if (Platform.OS === "android") {
    return { top: (StatusBar.currentHeight ?? 24) + 8, bottom: PADDING, side: PADDING };
  }
  return { top: PADDING, bottom: PADDING, side: PADDING };
}

function usePictureSize(uri: string | null) {
  const [size, setSize] = useState<{ uri: string; size: Size } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
    if (!uri) return;
    let alive = true;
    Image.getSize(
      uri,
      (width, height) => alive && setSize({ uri, size: { width, height } }),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [uri]);
  return { size: size?.uri === uri ? size.size : null, failed };
}

/** Opens `image` large over the chat; `null` keeps it closed. */
export function ImageViewer({
  image,
  onClose,
}: {
  image: ViewerImage | null;
  onClose: () => void;
}) {
  const window = useWindowDimensions();
  const insets = useMemo(() => viewerInsets(window.width > window.height), [window]);
  const { size, failed } = usePictureSize(image?.uri ?? null);
  const source = useMemo(() => (image ? { uri: image.uri } : null), [image]);
  const fitted = useMemo(
    () =>
      size
        ? fitWithin(size, {
            width: window.width - insets.side * 2,
            height: window.height - insets.top - insets.bottom,
          })
        : null,
    [size, window.width, window.height, insets],
  );
  const stageStyle = useMemo(
    () => [
      styles.stage,
      { paddingTop: insets.top, paddingBottom: insets.bottom, paddingHorizontal: insets.side },
    ],
    [insets],
  );
  const closeStyle = useMemo(
    () => [styles.close, { top: insets.top - 4, right: insets.side }],
    [insets],
  );
  useEffect(() => (image ? listenForEscape(onClose) : undefined), [image, onClose]);
  const imageStyle = useMemo(() => [styles.image, fitted], [fitted]);
  // Android lays a modal out below the system bars first; size it to the window from frame one.
  const frame = useMemo(
    () => (Platform.OS === "android" ? { width: window.width, height: window.height } : null),
    [window.width, window.height],
  );
  const rootStyle = useMemo(() => [styles.root, frame], [frame]);
  const noop = useCallback(() => undefined, []);
  if (!image || !source) return null;
  return (
    <Modal
      transparent
      animationType="fade"
      statusBarTranslucent
      visible
      onRequestClose={onClose}
      supportedOrientations={ORIENTATIONS}
    >
      <View style={rootStyle}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Cerrar imagen"
          onPress={onClose}
          style={styles.backdrop}
        />
        <View pointerEvents="box-none" style={stageStyle}>
          {failed ? <Text style={styles.error}>No se pudo abrir</Text> : null}
          {fitted ? (
            <Pressable accessible={false} onPress={noop}>
              <Image
                accessibilityLabel={image.label}
                source={source}
                style={imageStyle}
                resizeMode="contain"
              />
            </Pressable>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Cerrar"
          onPress={onClose}
          style={closeStyle}
        >
          <Icon name="X" size={20} color="#ffffff" />
        </Pressable>
      </View>
    </Modal>
  );
}

// React Native pins an iPhone modal to portrait unless told otherwise.
const ORIENTATIONS: ("portrait" | "portrait-upside-down" | "landscape-left" | "landscape-right")[] =
  ["portrait", "portrait-upside-down", "landscape-left", "landscape-right"];

const styles = StyleSheet.create({
  root: { flex: 1 },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: BACKDROP },
  stage: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  image: { borderRadius: 4 },
  error: { fontSize: 14, color: "#ffffff" },
  close: {
    position: "absolute",
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.18)",
  },
});
