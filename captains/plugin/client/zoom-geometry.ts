// The geometry of the image viewer's zoom, as pure functions. It follows Paseo's zoomable viewport
// (packages/app/src/components/zoomable-viewport/geometry.ts): the picture is fitted to the room,
// centred in the viewport, and `x`/`y` move it from the centre while `scale` grows it about the
// centre. Points are measured from the viewport's top-left corner.

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Transform {
  scale: number;
  x: number;
  y: number;
}

/** The viewport, and the fitted picture that sits in the middle of it at scale 1. */
export interface Room {
  viewport: Size;
  fitted: Size;
}

export const FIT: Transform = { scale: 1, x: 0, y: 0 };
const MIN_SCALE = 1;
const MAX_SCALE = 8;
const DOUBLE_TAP_SCALE = 2;
const ZOOMED = 1.01;
const TAP_SLOP = 8;
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_DISTANCE = 32;
const WHEEL_STEP = 0.01;
const ORIGIN: Point = { x: 0, y: 0 };

/** The picture's own size from an Image `onLoad` event: native reports `source`, web a DOM event
 * whose target is the loaded <img>. Null when the event carries neither. */
export function naturalSizeOf(nativeEvent: unknown): Size | null {
  const event = nativeEvent as {
    source?: Partial<Size>;
    target?: { naturalWidth?: number; naturalHeight?: number };
  } | null;
  const width = event?.source?.width ?? event?.target?.naturalWidth ?? 0;
  const height = event?.source?.height ?? event?.target?.naturalHeight ?? 0;
  return width > 0 && height > 0 ? { width, height } : null;
}

/** The largest size with the picture's proportions that fits the room. */
export function fitContent(content: Size, room: Size): Size {
  const scale = Math.min(room.width / content.width, room.height / content.height);
  return { width: content.width * scale, height: content.height * scale };
}

function clamp(value: number, low: number, high: number) {
  return Math.min(high, Math.max(low, value));
}

/** How far the zoomed picture may move from the centre before it leaves a gap at that edge. */
function bounds({ viewport, fitted }: Room, scale: number): Point {
  return {
    x: Math.max(0, (fitted.width * scale - viewport.width) / 2),
    y: Math.max(0, (fitted.height * scale - viewport.height) / 2),
  };
}

export function canPan(transform: Transform, room: Room) {
  const limit = bounds(room, transform.scale);
  return limit.x > 0 || limit.y > 0;
}

export function clampTransform(transform: Transform, room: Room): Transform {
  const scale = clamp(transform.scale, MIN_SCALE, MAX_SCALE);
  const limit = bounds(room, scale);
  return {
    scale,
    x: clamp(transform.x, -limit.x, limit.x),
    y: clamp(transform.y, -limit.y, limit.y),
  };
}

/** Changes the scale keeping the picture point under `focal` where it is. */
export function zoomAt(transform: Transform, scale: number, focal: Point, room: Room): Transform {
  const next = clamp(scale, MIN_SCALE, MAX_SCALE);
  const centerX = room.viewport.width / 2;
  const centerY = room.viewport.height / 2;
  const pictureX = (focal.x - centerX - transform.x) / transform.scale;
  const pictureY = (focal.y - centerY - transform.y) / transform.scale;
  return clampTransform(
    { scale: next, x: focal.x - centerX - pictureX * next, y: focal.y - centerY - pictureY * next },
    room,
  );
}

export function panBy(transform: Transform, delta: Point, room: Room): Transform {
  return clampTransform({ ...transform, x: transform.x + delta.x, y: transform.y + delta.y }, room);
}

export function isInside(point: Point, transform: Transform, { viewport, fitted }: Room) {
  const halfWidth = (fitted.width * transform.scale) / 2;
  const halfHeight = (fitted.height * transform.scale) / 2;
  const centerX = viewport.width / 2 + transform.x;
  const centerY = viewport.height / 2 + transform.y;
  return Math.abs(point.x - centerX) <= halfWidth && Math.abs(point.y - centerY) <= halfHeight;
}

/** A double tap or click: fit when zoomed, otherwise zoom in on the point. */
export function toggleZoom(transform: Transform, point: Point, room: Room): Transform {
  return transform.scale > ZOOMED ? FIT : zoomAt(transform, DOUBLE_TAP_SCALE, point, room);
}

/** The zoom step of one wheel notch: scrolling up zooms in. */
export function wheelScale(transform: Transform, deltaY: number) {
  return transform.scale * clamp(Math.exp(-deltaY * WHEEL_STEP), 0.8, 1.25);
}

export interface Tap {
  at: number;
  point: Point;
}

/** What a tap does: a second tap close to the first zooms; one outside the unzoomed picture closes. */
export function resolveTap(
  previous: Tap | null,
  tap: Tap,
  transform: Transform,
  room: Room,
): "toggle" | "close" | "wait" {
  if (previous && tap.at - previous.at <= DOUBLE_TAP_MS) {
    if (distance([previous.point, tap.point]) <= DOUBLE_TAP_DISTANCE) return "toggle";
  }
  if (transform.scale <= ZOOMED && !isInside(tap.point, transform, room)) return "close";
  return "wait";
}

function distance(points: readonly Point[]) {
  return points.length < 2 ? 0 : Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
}

function midpoint(points: readonly Point[]): Point {
  if (points.length < 2) return points[0] ?? ORIGIN;
  return { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 };
}

/** One touch gesture from the first finger down to the last one up. */
export interface Session {
  fingers: 1 | 2;
  /** One finger: where it went down, and the transform then. */
  anchor: Point;
  base: Transform;
  /** Two fingers: how far apart and where, at the last step. */
  spread: number;
  center: Point;
  /** The finger travelled past the tap slop, or a second one joined: it is not a tap. */
  moved: boolean;
}

export function beginSession(
  points: readonly Point[],
  transform: Transform,
  moved = false,
): Session {
  const fingers = points.length >= 2 ? 2 : 1;
  return {
    fingers,
    anchor: points[0] ?? ORIGIN,
    base: transform,
    spread: distance(points),
    center: midpoint(points),
    moved: moved || fingers === 2,
  };
}

/** Moves the gesture to the fingers' new positions. A finger joining or leaving starts over from
 * where the picture is now, so it never jumps. */
export function moveSession(
  session: Session,
  points: readonly Point[],
  transform: Transform,
  room: Room,
): { session: Session; transform: Transform } {
  if (points.length === 0) return { session, transform };
  if ((points.length >= 2 ? 2 : 1) !== session.fingers) {
    return { session: beginSession(points, transform, session.moved), transform };
  }
  if (session.fingers === 2) {
    const center = midpoint(points);
    const spread = distance(points);
    const dragged = panBy(
      transform,
      { x: center.x - session.center.x, y: center.y - session.center.y },
      room,
    );
    const ratio = session.spread > 0 ? spread / session.spread : 1;
    const next = zoomAt(dragged, dragged.scale * ratio, center, room);
    return { session: { ...session, spread, center }, transform: next };
  }
  const delta = { x: points[0].x - session.anchor.x, y: points[0].y - session.anchor.y };
  const moved = session.moved || Math.hypot(delta.x, delta.y) > TAP_SLOP;
  return {
    session: { ...session, moved },
    transform: moved ? panBy(session.base, delta, room) : transform,
  };
}
