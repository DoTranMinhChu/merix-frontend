import type { CommandStack } from './commands.js';
import {
    hitTest,
    MOUSE_TOLERANCE,
    type HitTolerance,
    type Point,
    type TextMeasure,
} from './hit-test.js';
import type { DrawingProjection } from './projection.js';
import { anchorCountFor, isStrokeKind, isVariableAnchorKind, type DrawingStore } from './store.js';
import type { Drawing, DrawingAnchor, DrawingKind, DrawingStyle, PatternBar } from './types.js';
import type { Rect } from '../types.js';

/** How far the pointer has to travel, in pixels, before freehand samples a new point. */
const FREEHAND_SAMPLE_DISTANCE = 6;

export interface DrawingToolsDeps {
    readonly store: DrawingStore;
    readonly commands: CommandStack;
    /** Read on demand: the projection changes with every pan, zoom and resize. */
    readonly projection: () => DrawingProjection;
    readonly rect?: () => Rect;
    /** The style a new drawing of this kind starts with (a note's 14px, K-90). */
    readonly style?: (kind: DrawingKind) => Partial<DrawingStyle>;
    /** How wide a note's words are, so its whole text is grabbable (review M-3). */
    readonly measure?: TextMeasure;
    /**
     * Pull a raw anchor onto a nearby significant price.
     *
     * The chart supplies it because only the chart knows the bars. Returning
     * the anchor unchanged is the off state, so the tool needs no mode of its
     * own to reason about.
     */
    readonly snap?: (anchor: DrawingAnchor) => DrawingAnchor;
    /**
     * A drawing's anchors as they are kept once placed or moved: a fixed-range
     * profile's sit on the high and low of the bars it spans, so its box, its
     * handles and what grabs it all frame the profile. The chart supplies it
     * because only the chart knows the bars. Absent keeps them as placed.
     */
    readonly settle?: (
        kind: DrawingKind,
        anchors: readonly DrawingAnchor[],
        style: Partial<DrawingStyle>,
    ) => DrawingAnchor[];
    /**
     * What a new drawing copies from the chart when it is made: a bars
     * pattern's bars, and its corners framing them. Only on creation; moved,
     * it keeps what it copied. Null keeps it as placed; no bars refuses it.
     */
    readonly capture?: (
        kind: DrawingKind,
        anchors: readonly DrawingAnchor[],
    ) => { readonly anchors: DrawingAnchor[]; readonly pattern: PatternBar[] } | null;
    /**
     * Whether these anchors make a drawing of this kind (a forecast's target
     * after its source). A creation that is not one is refused, the tool kept
     * armed; a move or reshape that is not one goes back. Absent accepts all.
     */
    readonly accepts?: (kind: DrawingKind, anchors: readonly DrawingAnchor[]) => boolean;
    /**
     * How near counts as touching a drawing, read per gesture: a finger needs a
     * far bigger target than a mouse. Defaults to the mouse's.
     */
    readonly tolerance?: () => HitTolerance;
    /**
     * Where a new drawing applies, read when it is committed: the chart it is
     * drawn on (K-81). Absent means everywhere.
     */
    readonly scope?: () => Pick<Drawing, 'symbols' | 'timeframes'>;
    /**
     * The drawings a press can land on. A drawing kept to another symbol is not
     * on this chart, and must not be grabbed where it is not drawn. Default:
     * every drawing in the store.
     */
    readonly drawings?: () => readonly Drawing[];
}

/**
 * Keys held with the pointer. `ctrl` is Ctrl, or Cmd on a Mac: the host
 * folds the two together, as every Mac app does for this gesture.
 */
export interface PointerKeys {
    readonly shift?: boolean;
    readonly ctrl?: boolean;
}

type KeyedPoint = Point & PointerKeys;

/** The point a pointer is placing or dragging, in pixels and in data. */
export interface Placement {
    readonly x: number;
    readonly y: number;
    readonly time: number;
    readonly price: number;
}

export interface DrawingPreview {
    readonly kind: DrawingKind;
    readonly anchors: readonly DrawingAnchor[];
}

type Gesture =
    | { readonly mode: 'idle' }
    | {
          readonly mode: 'creating';
          readonly anchors: DrawingAnchor[];
          readonly startedAt: Point;
          /** Where freehand last sampled a point, so it can measure from there rather than the start. */
          readonly lastSample?: Point;
      }
    | {
          readonly mode: 'moving';
          /** What moves: the drawing pressed, or the copy a Ctrl-drag made of it. */
          drawingId: string;
          readonly handle: number | null;
          readonly origin: DrawingAnchor;
          readonly before: readonly DrawingAnchor[];
          readonly startedAt: Point;
          /**
           * Whether the pointer has travelled past the click slop. Until it has,
           * the drawing stays put: a fingertip's wobble on a tap is a selection,
           * not a one-pixel move with an undo step of its own.
           */
          dragging: boolean;
          /** The drawing a Ctrl-drag copies, or null for a plain move. */
          readonly cloneOf: Drawing | null;
      };

const UNBOUNDED_RECT: Rect = {
    x: 0,
    y: 0,
    width: Number.MAX_SAFE_INTEGER,
    height: Number.MAX_SAFE_INTEGER,
};

/**
 * Turns pointer input into drawings.
 *
 * Two creation gestures are supported because both are muscle memory: press-
 * drag-release, and click-then-click. A release that has not travelled further
 * than the click slop leaves the tool waiting for a second point instead of
 * committing a zero-length line.
 *
 * Every edit is committed through the command stack as **one** action, so a
 * drag made of forty pointer moves undoes in a single step rather than forty.
 */
export class DrawingTools {
    readonly #deps: DrawingToolsDeps;
    #active: DrawingKind | null = null;
    #stayInDrawingMode = false;
    #gesture: Gesture = { mode: 'idle' };
    #preview: DrawingPreview | null = null;
    #placement: Placement | null = null;

    constructor(deps: DrawingToolsDeps) {
        this.#deps = deps;
    }

    activate(kind: DrawingKind): void {
        // Switching tools abandons whatever was half-drawn rather than leaving it
        // to be finished with the wrong tool.
        this.#reset();
        this.#active = kind;
    }

    active(): DrawingKind | null {
        return this.#active;
    }

    /**
     * Keep the tool armed after a shape is committed.
     *
     * Marking up a chart means drawing six levels, not one, and reaching back
     * to the rail between each is the friction this removes.
     */
    setStayInDrawingMode(on: boolean): void {
        this.#stayInDrawingMode = on;
    }

    stayInDrawingMode(): boolean {
        return this.#stayInDrawingMode;
    }

    preview(): DrawingPreview | null {
        return this.#preview;
    }

    /**
     * The anchor a drag is placing or reshaping right now, or null. The chart
     * draws a crosshair and a readout through it for a finger, which hides
     * the very point it is putting down (K-83).
     */
    placement(): Placement | null {
        return this.#placement;
    }

    cancel(): void {
        this.abortGesture();
        this.#reset();
    }

    /**
     * Abandon the gesture in flight, keeping the tool armed.
     *
     * What a browser cancelling the pointer, or a second finger turning the
     * gesture into a pinch, means: the half-made shape goes, a drawing being
     * dragged goes back where it was (its intermediate positions were never a
     * command, so nothing would undo them), and the reader can start again with
     * the same tool.
     */
    abortGesture(): void {
        const gesture = this.#gesture;
        const store = this.#deps.store;
        if (gesture.mode === 'moving' && store.get(gesture.drawingId) !== undefined) {
            // A half-made copy goes; a moved original goes back.
            if (gesture.cloneOf !== null && gesture.drawingId !== gesture.cloneOf.id) {
                store.remove(gesture.drawingId);
                const source = gesture.cloneOf.id;
                store.select(store.get(source) === undefined ? null : source);
            } else {
                store.update(gesture.drawingId, { anchors: gesture.before });
            }
        }
        this.#gesture = { mode: 'idle' };
        this.#preview = null;
        this.#placement = null;
    }

    pointerDown(point: KeyedPoint): void {
        if (this.#active !== null) {
            const needed = anchorCountFor(this.#active);
            const gesture = this.#gesture;

            if (gesture.mode === 'creating') {
                if (this.#finishesPath(this.#active, gesture, point)) return;
                const anchor = this.#toAnchor(point, gesture.anchors.at(-1));
                // Another point in a click-by-click gesture. A shape is committed only
                // once it has every anchor its kind calls for — a parallel channel
                // needs three, and committing at two threw the drawing away.
                this.#addAnchor(this.#active, gesture, anchor, point, needed);
                return;
            }

            const anchor = this.#toAnchor(point);
            this.#gesture = { mode: 'creating', anchors: [anchor], startedAt: point };
            this.#preview = needed === 1 ? { kind: this.#active, anchors: [anchor] } : null;
            return;
        }

        this.#beginEdit(point, this.#toAnchor(point));
    }

    pointerMove(point: KeyedPoint): void {
        const gesture = this.#gesture;

        if (gesture.mode === 'creating' && this.#active !== null) {
            if (isStrokeKind(this.#active)) {
                this.#sampleFreehand(this.#active, gesture, this.#toAnchor(point), point);
                return;
            }
            const anchor = this.#toAnchor(point, gesture.anchors.at(-1));
            this.#preview = { kind: this.#active, anchors: [...gesture.anchors, anchor] };
            this.#place(anchor);
            return;
        }

        if (gesture.mode === 'moving') {
            if (!gesture.dragging && distance(point, gesture.startedAt) < this.#slop()) return;
            if (this.#dropIfGone(gesture)) return;
            if (!gesture.dragging && gesture.cloneOf !== null) this.#makeClone(gesture);
            gesture.dragging = true;
            const anchor = this.#toAnchor(point, this.#neighbour(gesture));
            this.#applyMove(gesture, anchor);
            if (gesture.handle !== null) this.#place(anchor);
        }
    }

    pointerUp(point: KeyedPoint): void {
        const gesture = this.#gesture;
        this.#placement = null;

        if (gesture.mode === 'creating' && this.#active !== null) {
            if (isStrokeKind(this.#active)) {
                this.#finishFreehand(this.#active, gesture, this.#toAnchor(point), point);
                return;
            }
            const anchor = this.#toAnchor(point, gesture.anchors.at(-1));

            const needed = anchorCountFor(this.#active);

            if (needed === 1) {
                this.#commitCreate([gesture.anchors[0]!]);
                return;
            }

            // A release that has not travelled is a click: wait for the next point.
            if (distance(point, gesture.startedAt) < this.#slop()) return;

            this.#addAnchor(this.#active, gesture, anchor, point, needed);
            return;
        }

        if (gesture.mode === 'moving') {
            if (this.#dropIfGone(gesture)) return;
            const dragged = gesture.dragging || distance(point, gesture.startedAt) >= this.#slop();
            if (dragged && !gesture.dragging && gesture.cloneOf !== null) this.#makeClone(gesture);
            this.#commitMove(
                gesture,
                dragged ? this.#toAnchor(point, this.#neighbour(gesture)) : null,
            );
            return;
        }

        if (gesture.mode === 'idle' && this.#active === null) {
            // A plain click with nothing under it clears the selection.
            this.#selectAt(point);
        }
    }

    /**
     * Finish a variable-anchor drawing with whatever has been placed so far.
     *
     * A path cannot know in advance how many points it will have, so nothing
     * else tells it when to stop — not reaching a count, which would make it a
     * fixed-anchor tool with a different name. This is that stop.
     */
    finishCreate(): boolean {
        const gesture = this.#gesture;
        if (gesture.mode !== 'creating' || this.#active === null) return false;
        if (!isVariableAnchorKind(this.#active)) return false;
        if (gesture.anchors.length < anchorCountFor(this.#active)) return false;

        this.#commitCreate(gesture.anchors);
        return true;
    }

    /**
     * Delete everything selected that is not locked, as one step: a group, or
     * rows picked together in the object tree (K-88), go and come back whole.
     */
    deleteSelected(): void {
        const store = this.#deps.store;
        const selected = store.selectedId();
        const ids =
            store.selectedIds().length > 0
                ? store.selectedIds()
                : selected === null
                  ? []
                  : [selected];
        const snapshots: Drawing[] = ids
            .map((id) => store.get(id))
            .filter((drawing): drawing is Drawing => drawing !== undefined && !drawing.locked)
            .map((drawing) => ({ ...drawing, anchors: [...drawing.anchors] }));
        if (snapshots.length === 0) return;

        this.#deps.commands.execute({
            label: snapshots.length === 1 ? 'delete drawing' : 'delete drawings',
            do: () => {
                for (const snapshot of snapshots) store.remove(snapshot.id);
            },
            undo: () => {
                store.restore([...store.all(), ...snapshots]);
                // Restoring the drawing without its selection leaves the user looking
                // at something they cannot act on until they click it again.
                store.select(snapshots[0]!.id);
                for (const snapshot of snapshots.slice(1)) store.addToSelection(snapshot.id);
            },
        });
    }

    // ------------------------------------------------------------- internals

    /**
     * The anchor a point means. With Shift held and a point to measure from,
     * the segment from that point is snapped to 0, 45 or 90 degrees on screen,
     * and the magnet stands aside: the angle is what the analyst asked for.
     */
    #toAnchor(point: KeyedPoint, from?: DrawingAnchor): DrawingAnchor {
        const projection = this.#deps.projection();
        if (point.shift === true && from !== undefined) {
            const origin = { x: projection.timeToX(from.time), y: projection.priceToY(from.price) };
            const snapped = constrainAngle(origin, point);
            return { time: projection.xToTime(snapped.x), price: projection.yToPrice(snapped.y) };
        }
        const raw = { time: projection.xToTime(point.x), price: projection.yToPrice(point.y) };
        return this.#deps.snap?.(raw) ?? raw;
    }

    #place(anchor: DrawingAnchor): void {
        const projection = this.#deps.projection();
        this.#placement = {
            x: projection.timeToX(anchor.time),
            y: projection.priceToY(anchor.price),
            time: anchor.time,
            price: anchor.price,
        };
    }

    /** What a dragged handle's angle is measured from: the anchor before it, or after the first. */
    #neighbour(gesture: Extract<Gesture, { mode: 'moving' }>): DrawingAnchor | undefined {
        if (gesture.handle === null) return undefined;
        return gesture.before[gesture.handle === 0 ? 1 : gesture.handle - 1];
    }

    /**
     * Whether this press ends a path: a press on its last point, which is what
     * the second click of a double-click, the second tap of a double-tap, and
     * a deliberate tap on the end all are. A press on the only point so far is
     * swallowed rather than doubling it.
     */
    #finishesPath(
        kind: DrawingKind,
        gesture: Extract<Gesture, { mode: 'creating' }>,
        point: Point,
    ): boolean {
        if (!isVariableAnchorKind(kind) || isStrokeKind(kind)) return false;
        const last = gesture.anchors.at(-1);
        if (last === undefined) return false;
        const projection = this.#deps.projection();
        const at = { x: projection.timeToX(last.time), y: projection.priceToY(last.price) };
        const reach = (this.#deps.tolerance?.() ?? MOUSE_TOLERANCE).handle;
        if (distance(point, at) > reach) return false;
        if (gesture.anchors.length >= anchorCountFor(kind)) this.#commitCreate(gesture.anchors);
        return true;
    }

    #hittable(): readonly Drawing[] {
        return this.#deps.drawings?.() ?? this.#deps.store.all();
    }

    /** The click slop for whatever is pressing: a finger's is twice a mouse's. */
    #slop(): number {
        return (this.#deps.tolerance?.() ?? MOUSE_TOLERANCE).slop;
    }

    #rect(): Rect {
        return this.#deps.rect?.() ?? UNBOUNDED_RECT;
    }

    /**
     * Take one more anchor, committing once a fixed-count kind has them all.
     *
     * A variable-anchor kind never commits here: reaching the floor is not
     * reaching the end, and only `finishCreate` — or switching tools, which
     * abandons it — ends one of those.
     */
    #addAnchor(
        kind: DrawingKind,
        gesture: Extract<Gesture, { mode: 'creating' }>,
        anchor: DrawingAnchor,
        point: Point,
        needed: number,
    ): void {
        const anchors = [...gesture.anchors, anchor];

        if (anchors.length >= needed && !isVariableAnchorKind(kind)) {
            this.#commitCreate(anchors);
            return;
        }

        this.#gesture = { mode: 'creating', anchors, startedAt: point };
        this.#preview = { kind, anchors: [...anchors, anchor] };
    }

    /**
     * Add a freehand point once the pointer has travelled far enough from the
     * last one sampled.
     *
     * Sampling by distance rather than every `pointermove` keeps a long stroke
     * from becoming hundreds of anchors: a brush across the whole chart fires
     * that event every pixel, and a point per pixel is detail nothing reads.
     */
    #sampleFreehand(
        kind: DrawingKind,
        gesture: Extract<Gesture, { mode: 'creating' }>,
        anchor: DrawingAnchor,
        point: Point,
    ): void {
        const last = gesture.lastSample ?? gesture.startedAt;

        if (distance(point, last) < FREEHAND_SAMPLE_DISTANCE) {
            this.#preview = { kind, anchors: [...gesture.anchors, anchor] };
            return;
        }

        const anchors = [...gesture.anchors, anchor];
        this.#gesture = {
            mode: 'creating',
            anchors,
            startedAt: gesture.startedAt,
            lastSample: point,
        };
        this.#preview = { kind, anchors };
    }

    /**
     * End a freehand stroke on release.
     *
     * A tap with no movement is not a stroke, so it is discarded rather than
     * stored as a one-point "path" nothing can see or select.
     */
    #finishFreehand(
        kind: DrawingKind,
        gesture: Extract<Gesture, { mode: 'creating' }>,
        anchor: DrawingAnchor,
        point: Point,
    ): void {
        const last = gesture.lastSample ?? gesture.startedAt;
        const anchors =
            distance(point, last) < FREEHAND_SAMPLE_DISTANCE
                ? gesture.anchors
                : [...gesture.anchors, anchor];

        if (anchors.length < anchorCountFor(kind)) {
            // Not a full reset: the tool stays armed, because an accidental tap is
            // not a reason to make the reader go back to the rail and reselect it.
            this.#gesture = { mode: 'idle' };
            this.#preview = null;
            return;
        }

        this.#commitCreate(anchors);
    }

    #commitCreate(placed: readonly DrawingAnchor[]): void {
        const kind = this.#active;
        if (kind === null) return;
        const style = this.#deps.style?.(kind) ?? {};
        const captured = this.#deps.capture?.(kind, placed) ?? null;
        const anchors = captured?.anchors ?? this.#deps.settle?.(kind, placed, style) ?? placed;
        // A bars pattern over no bars, or a forecast drawn backwards, is no
        // drawing: nothing is committed and the tool stays armed to try again.
        if (captured?.pattern.length === 0 || this.#deps.accepts?.(kind, anchors) === false) {
            this.#gesture = { mode: 'idle' };
            this.#preview = null;
            this.#placement = null;
            return;
        }

        // Reset before executing, not after. Executing notifies subscribers, and
        // a toolbar reading active() during that notification would still see the
        // tool selected — so it would stay armed and the next click would draw a
        // second shape instead of selecting the first.
        this.#reset();
        if (this.#stayInDrawingMode) this.#active = kind;

        const store = this.#deps.store;
        const scope = this.#deps.scope?.() ?? {};
        let created: Drawing | null = null;

        this.#deps.commands.execute({
            label: `draw ${kind}`,
            do: () => {
                if (created === null) {
                    created = store.add({
                        kind,
                        anchors,
                        style,
                        ...scope,
                        ...(captured === null ? {} : { pattern: captured.pattern }),
                    });
                } else {
                    // Redo must restore the same id, or anything holding a reference to
                    // the drawing — a selection, a properties panel — points at nothing.
                    store.restore([...store.all(), created]);
                }
                store.select(created.id);
            },
            undo: () => {
                if (created !== null) store.remove(created.id);
            },
            creates: () => created?.id ?? null,
        });
    }

    #beginEdit(point: KeyedPoint, anchor: DrawingAnchor): void {
        const store = this.#deps.store;
        const hit = hitTest(
            point,
            this.#hittable(),
            this.#deps.projection(),
            this.#rect(),
            this.#deps.tolerance?.(),
            this.#deps.measure,
        );

        if (hit === null) {
            this.#gesture = { mode: 'idle' };
            return;
        }

        store.select(hit.drawingId);
        const drawing = store.get(hit.drawingId)!;
        if (drawing.locked) {
            this.#gesture = { mode: 'idle' };
            return;
        }

        const clone = point.ctrl === true;
        this.#gesture = {
            mode: 'moving',
            drawingId: hit.drawingId,
            // A clone is dragged whole, wherever on the drawing the press landed.
            handle: clone ? null : hit.handle,
            origin: anchor,
            before: [...drawing.anchors],
            startedAt: point,
            dragging: false,
            cloneOf: clone ? drawing : null,
        };
    }

    /**
     * Put the copy a Ctrl-drag drags into the store, where the original is.
     * Not yet a command: the release makes the one undoable step of it.
     */
    #makeClone(gesture: Extract<Gesture, { mode: 'moving' }>): void {
        const source = gesture.cloneOf!;
        const store = this.#deps.store;
        const copy = store.add({
            kind: source.kind,
            anchors: source.anchors,
            style: source.style,
            ...(source.text === undefined ? {} : { text: source.text }),
            ...(source.symbols === undefined ? {} : { symbols: source.symbols }),
            ...(source.timeframes === undefined ? {} : { timeframes: source.timeframes }),
            ...(source.pattern === undefined ? {} : { pattern: source.pattern }),
        });
        if (source.levels !== undefined) store.setLevels(copy.id, source.levels);
        store.select(copy.id);
        gesture.drawingId = copy.id;
    }

    #movedAnchors(
        gesture: Extract<Gesture, { mode: 'moving' }>,
        to: DrawingAnchor,
    ): DrawingAnchor[] {
        if (gesture.handle !== null) {
            // One handle moves one anchor. Dragging a handle is reshaping, not moving.
            return gesture.before.map((anchor, index) => (index === gesture.handle ? to : anchor));
        }

        const deltaTime = to.time - gesture.origin.time;
        const deltaPrice = to.price - gesture.origin.price;
        return gesture.before.map((anchor) => ({
            time: anchor.time + deltaTime,
            price: anchor.price + deltaPrice,
        }));
    }

    /**
     * Bỏ thao tác kéo khi hình đang kéo (hay hình gốc, khi chưa kịp nhân bản) đã
     * bị `replaceAll` hoặc hoàn tác lấy mất, hoặc vừa bị khoá ở ô khác.
     */
    #dropIfGone(gesture: Extract<Gesture, { mode: 'moving' }>): boolean {
        const drawing = this.#deps.store.get(gesture.drawingId);
        if (drawing !== undefined && !drawing.locked) return false;
        this.#gesture = { mode: 'idle' };
        return true;
    }

    #applyMove(gesture: Extract<Gesture, { mode: 'moving' }>, to: DrawingAnchor): void {
        this.#deps.store.update(gesture.drawingId, { anchors: this.#movedAnchors(gesture, to) });
    }

    /** `to` is null for a press that never became a drag: a selection, not an edit. */
    #commitMove(gesture: Extract<Gesture, { mode: 'moving' }>, to: DrawingAnchor | null): void {
        const store = this.#deps.store;
        const before = gesture.before;
        const id = gesture.drawingId;
        // `pointerUp` đã bỏ thao tác kéo hình không còn qua `#dropIfGone`.
        const drawing = store.get(id)!;
        const moved = to === null ? null : this.#movedAnchors(gesture, to);
        const settled =
            moved === null
                ? before
                : (this.#deps.settle?.(drawing.kind, moved, drawing.style) ?? moved);
        // Reshaped into something it cannot be, it goes back where it was.
        const after = this.#deps.accepts?.(drawing.kind, settled) === false ? before : settled;

        this.#gesture = { mode: 'idle' };

        if (gesture.cloneOf !== null && id !== gesture.cloneOf.id) {
            this.#commitClone(gesture.cloneOf.id, id, before, after);
            return;
        }

        if (sameAnchors(before, after)) {
            // A click that happened to land on a drawing is a selection, not an edit;
            // recording it would fill the undo stack with no-ops.
            store.update(id, { anchors: before });
            return;
        }

        this.#deps.commands.execute({
            label: 'move drawing',
            do: () => store.update(id, { anchors: after }),
            undo: () => store.update(id, { anchors: before }),
        });
    }

    /** A Ctrl-drag's copy, as one step that undo takes away and redo puts back. */
    #commitClone(
        sourceId: string,
        copyId: string,
        before: readonly DrawingAnchor[],
        after: readonly DrawingAnchor[],
    ): void {
        const store = this.#deps.store;
        // Dropped back where it started, a copy would sit unseen on its original.
        if (sameAnchors(before, after)) {
            store.remove(copyId);
            store.select(sourceId);
            return;
        }

        let placed: Drawing | null = null;
        this.#deps.commands.execute({
            label: 'clone drawing',
            do: () => {
                if (placed === null) placed = store.update(copyId, { anchors: after });
                else store.restore([...store.all(), placed]);
                store.select(copyId);
            },
            undo: () => {
                store.remove(copyId);
                // Hình gốc có thể đã bị xoá sau khi nhân bản.
                store.select(store.get(sourceId) === undefined ? null : sourceId);
            },
        });
    }

    #selectAt(point: Point): void {
        const store = this.#deps.store;
        const hit = hitTest(
            point,
            this.#hittable(),
            this.#deps.projection(),
            this.#rect(),
            this.#deps.tolerance?.(),
            this.#deps.measure,
        );
        store.select(hit?.drawingId ?? null);
    }

    #reset(): void {
        this.#active = null;
        this.#gesture = { mode: 'idle' };
        this.#preview = null;
        this.#placement = null;
    }
}

function distance(a: Point, b: Point): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
}

/** tan(22.5 deg) and tan(67.5 deg): the borders between flat, diagonal and upright. */
const FLAT_BELOW = Math.tan(Math.PI / 8);
const UPRIGHT_ABOVE = Math.tan((3 * Math.PI) / 8);

/**
 * Snap the segment from `origin` to `to` onto the nearest of 0, 45 and 90
 * degrees, in pixels. A diagonal keeps the pointer's x, so the line still
 * ends on the bar the pointer is over.
 */
export function constrainAngle(origin: Point, to: Point): Point {
    const dx = to.x - origin.x;
    const dy = to.y - origin.y;
    const slope = Math.abs(dy) / Math.max(Math.abs(dx), Number.EPSILON);
    if (slope < FLAT_BELOW) return { x: to.x, y: origin.y };
    if (slope > UPRIGHT_ABOVE) return { x: origin.x, y: to.y };
    return { x: to.x, y: origin.y + Math.sign(dy) * Math.abs(dx) };
}

function sameAnchors(a: readonly DrawingAnchor[], b: readonly DrawingAnchor[]): boolean {
    return (
        a.length === b.length &&
        a.every(
            (anchor, index) => anchor.time === b[index]!.time && anchor.price === b[index]!.price,
        )
    );
}
