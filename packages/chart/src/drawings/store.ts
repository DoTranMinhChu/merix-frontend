import { hasLevels, normalizeLevels } from './levels.js';
import {
    DEFAULT_DRAWING_STYLE,
    STROKE_KINDS,
    type Drawing,
    type DrawingAnchor,
    type DrawingKind,
    type DrawingStyle,
    type FibLevel,
    type DrawingContext,
    type PatternBar,
} from './types.js';

export type { DrawingKind };

/** A drawing was rejected: wrong shape, non-finite anchor, or a locked edit. */
export class InvalidDrawingError extends Error {
    readonly field: string;

    constructor(field: string, message: string) {
        super(message);
        this.name = 'InvalidDrawingError';
        this.field = field;
    }
}

const ANCHOR_COUNTS: Record<DrawingKind, number> = {
    horizontal: 1,
    horizontalRay: 1,
    vertical: 1,
    trendline: 2,
    ray: 2,
    extended: 2,
    arrow: 2,
    parallelChannel: 3,
    // Two lines with nothing in common: a parallel channel's third anchor
    // only offsets the first line, but a disjoint channel's second line has
    // its own slope and needs both of its own ends.
    disjointChannel: 4,
    horizontalChannel: 3,
    crossLine: 1,
    infoLine: 2,
    // The smallest path worth drawing. The cap is the analyst's patience.
    path: 2,
    // The smallest stroke worth keeping; a tap with no movement is discarded
    // before it ever reaches the store.
    freehand: 2,
    highlighter: 2,
    trendAngle: 2,
    rectangle: 2,
    ellipse: 2,
    circle: 2,
    fib: 2,
    fibExtension: 3,
    fibChannel: 3,
    fibTimeZone: 2,
    fibSpeedFan: 2,
    pitchfork: 3,
    pitchforkSchiff: 3,
    pitchforkModifiedSchiff: 3,
    pitchforkInside: 3,
    triangle: 3,
    rotatedRectangle: 3,
    arc: 2,
    curve: 3,
    doubleCurve: 4,
    projection: 3,
    regressionTrend: 2,
    fixedRangeVolumeProfile: 2,
    gannFan: 2,
    gannBox: 2,
    gannSquare: 2,
    gannAngles: 1,
    elliottImpulse: 6,
    elliottCorrection: 4,
    elliottTriangle: 5,
    elliottCombination: 4,
    harmonicABCD: 4,
    trianglePattern: 4,
    harmonicXABCD: 5,
    cypherPattern: 5,
    harmonicThreeDrives: 6,
    harmonicHeadShoulders: 7,
    barsPattern: 2,
    forecast: 2,
    priceRange: 2,
    dateRange: 2,
    dateAndPriceRange: 2,
    longPosition: 3,
    shortPosition: 3,
    text: 1,
    callout: 2,
    note: 1,
    priceNote: 1,
    signpost: 1,
    flag: 1,
    stamp: 1,
};

/**
 * Kinds whose anchor count is a floor rather than an exact number.
 *
 * A polyline is however long the analyst drew it; a fixed count would make
 * the tool a four-point tool with a different name.
 */
const VARIABLE_ANCHORS = new Set<DrawingKind>(['path', 'freehand', 'highlighter']);

/** Every kind the engine draws, in the order of its anchor table. */
// Đóng băng: host nhận đúng mảng này, sửa nó sẽ làm hỏng danh sách của engine.
export const DRAWING_KINDS: readonly DrawingKind[] = Object.freeze(
    Object.keys(ANCHOR_COUNTS) as DrawingKind[],
);

/** Whether a string names a kind this engine draws: a saved payload's kind is only a string. */
export function isDrawingKind(kind: string): kind is DrawingKind {
    return Object.hasOwn(ANCHOR_COUNTS, kind);
}

export function isVariableAnchorKind(kind: DrawingKind): boolean {
    return VARIABLE_ANCHORS.has(kind);
}

/** A brush or a highlighter: drawn in one drag, finished on release, with no Done. */
export function isStrokeKind(kind: DrawingKind): boolean {
    return STROKE_KINDS.has(kind);
}

/** How many anchors a kind is defined by. */
export function anchorCountFor(kind: DrawingKind): number {
    return ANCHOR_COUNTS[kind];
}

export interface NewDrawing {
    readonly kind: DrawingKind;
    readonly anchors: readonly DrawingAnchor[];
    readonly style?: Partial<DrawingStyle>;
    readonly text?: string;
    /** Symbols and timeframes it appears on; absent or empty means all of them. */
    readonly symbols?: readonly string[];
    readonly timeframes?: readonly string[];
    /** A bars pattern's copied bars. */
    readonly pattern?: readonly PatternBar[];
}

export interface DrawingPatch {
    readonly anchors?: readonly DrawingAnchor[];
    readonly style?: Partial<DrawingStyle>;
    readonly locked?: boolean;
    readonly visible?: boolean;
    readonly text?: string;
    /** Timeframes this drawing appears on; empty means all of them. */
    readonly timeframes?: readonly string[];
    /** Symbols this drawing appears on; empty means all of them. */
    readonly symbols?: readonly string[];
    /** What to call it; blank takes the name off. */
    readonly name?: string;
}

function validateAnchors(kind: DrawingKind, anchors: readonly DrawingAnchor[]): void {
    const expected = ANCHOR_COUNTS[kind];

    if (VARIABLE_ANCHORS.has(kind)) {
        if (anchors.length < expected) {
            throw new InvalidDrawingError(
                'anchors',
                `A ${kind} drawing needs at least ${expected} anchor(s), received ${anchors.length}`,
            );
        }
        return;
    }

    if (anchors.length !== expected) {
        throw new InvalidDrawingError(
            'anchors',
            `A ${kind} drawing needs ${expected} anchor(s), received ${anchors.length}`,
        );
    }

    for (const [index, anchor] of anchors.entries()) {
        if (!Number.isFinite(anchor.time)) {
            throw new InvalidDrawingError('time', `anchor[${index}].time must be finite`);
        }
        if (!Number.isFinite(anchor.price)) {
            throw new InvalidDrawingError('price', `anchor[${index}].price must be finite`);
        }
    }
}

/**
 * Ordered storage for a chart's drawings.
 *
 * Insertion order is z-order: a drawing added later sits on top, and
 * hit-testing walks the list backwards so the thing a user sees on top is the
 * thing their click selects.
 */
export class DrawingStore {
    #drawings: Drawing[] = [];
    #selectedId: string | null = null;
    /**
     * Everything selected, newest last.
     *
     * `selectedId` is the last of these rather than a second field: the
     * floating toolbar reads one and the bulk operations read the set, and two
     * sources of truth would mean a toolbar acting on something the reader did
     * not select.
     */
    #selection: string[] = [];
    #nextGroup = 1;
    #hoveredId: string | null = null;
    #highlightedId: string | null = null;
    #nextId = 1;
    readonly #listeners = new Set<() => void>();
    /** The host's id for a new drawing; absent, `d1`, `d2`… in this store. */
    readonly #newId: (() => string) | undefined;
    /** Mã nhóm mới do host cấp (`g-<uuid>`); không có thì `g1`, `g2`… trong store này. */
    readonly #newGroupId: (() => string) | undefined;

    constructor(newId?: () => string, newGroupId?: () => string) {
        this.#newId = newId;
        this.#newGroupId = newGroupId;
    }

    onChange(listener: () => void): () => void {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    add(drawing: NewDrawing): Drawing {
        validateAnchors(drawing.kind, drawing.anchors);

        const created: Drawing = {
            id: this.#newId?.() ?? `d${this.#nextId}`,
            kind: drawing.kind,
            anchors: [...drawing.anchors],
            style: { ...DEFAULT_DRAWING_STYLE, ...drawing.style },
            locked: false,
            visible: true,
            ...(drawing.text === undefined ? {} : { text: drawing.text }),
            ...((drawing.symbols ?? []).length > 0 ? { symbols: [...drawing.symbols!] } : {}),
            ...((drawing.timeframes ?? []).length > 0
                ? { timeframes: [...drawing.timeframes!] }
                : {}),
            ...(drawing.pattern === undefined ? {} : { pattern: drawing.pattern }),
        };
        this.#nextId += 1;

        this.#drawings.push(created);
        this.#emit();
        return created;
    }

    /** Restore a loaded set, replacing everything. Ids are kept as persisted. */
    restore(drawings: readonly Drawing[]): void {
        this.#drawings = drawings.map((drawing) => ({ ...drawing, anchors: [...drawing.anchors] }));
        // Giữ phần lựa chọn còn hình: hoàn tác hay bản mới từ ô khác không được
        // làm mất thứ người dùng đang chọn, cũng không để lại id treo.
        const present = new Set(this.#drawings.map((drawing) => drawing.id));
        this.#selection = this.#selection.filter((id) => present.has(id));
        if (this.#selectedId === null || !present.has(this.#selectedId)) {
            this.#selectedId = this.#selection.at(-1) ?? null;
        }
        if (this.#hoveredId !== null && !present.has(this.#hoveredId)) this.#hoveredId = null;
        if (this.#highlightedId !== null && !present.has(this.#highlightedId)) {
            this.#highlightedId = null;
        }

        // Keep generated ids clear of restored ones, or a new drawing could
        // collide with a persisted one and silently replace it in lookups.
        let highest = 0;
        let highestGroup = 0;
        for (const drawing of drawings) {
            const numeric = Number(drawing.id.replace(/^d/, ''));
            if (Number.isFinite(numeric)) highest = Math.max(highest, numeric);
            const group = /^g(\d+)$/.exec(drawing.groupId ?? '');
            if (group !== null) highestGroup = Math.max(highestGroup, Number(group[1]));
        }
        // Never lowered: an undo restoring older drawings must not hand a removed
        // drawing's id to the next one (an alert bound to it would follow; M-1).
        this.#nextId = Math.max(this.#nextId, highest + 1);
        this.#nextGroup = Math.max(this.#nextGroup, highestGroup + 1);

        this.#emit();
    }

    update(id: string, patch: DrawingPatch): Drawing {
        const index = this.#drawings.findIndex((drawing) => drawing.id === id);
        if (index === -1) {
            throw new InvalidDrawingError('id', `No drawing with id "${id}"`);
        }

        const current = this.#drawings[index]!;

        // Locking protects shape, not existence: hiding and unlocking stay allowed,
        // because otherwise a user who locks a drawing can never undo that.
        if (current.locked && (patch.anchors !== undefined || patch.text !== undefined)) {
            throw new InvalidDrawingError(
                'locked',
                `Drawing "${id}" is locked and cannot be reshaped`,
            );
        }

        if (patch.anchors !== undefined) validateAnchors(current.kind, patch.anchors);

        const next: Drawing = {
            ...current,
            ...(patch.anchors === undefined ? {} : { anchors: [...patch.anchors] }),
            ...(patch.style === undefined ? {} : { style: { ...current.style, ...patch.style } }),
            ...(patch.locked === undefined ? {} : { locked: patch.locked }),
            ...(patch.visible === undefined ? {} : { visible: patch.visible }),
            ...(patch.text === undefined ? {} : { text: patch.text }),
            ...(patch.timeframes === undefined ? {} : { timeframes: [...patch.timeframes] }),
            ...(patch.symbols === undefined ? {} : { symbols: [...patch.symbols] }),
        };
        if (patch.name !== undefined) {
            const name = patch.name.trim();
            if (name === '') delete (next as { name?: string }).name;
            else (next as { name?: string }).name = name;
        }

        this.#drawings[index] = next;
        this.#emit();
        return next;
    }

    /**
     * Replace a fib's level set, or hand it back to the defaults with `null`.
     *
     * A kind with no levels is left alone rather than refused: the properties
     * panel asks for the levels of whatever is selected, and a thrown error
     * there would be a crash on a trendline.
     */
    setLevels(id: string, levels: readonly FibLevel[] | null): void {
        const index = this.#drawings.findIndex((drawing) => drawing.id === id);
        if (index === -1) {
            throw new InvalidDrawingError('id', `No drawing with id "${id}"`);
        }

        const current = this.#drawings[index]!;
        if (!hasLevels(current.kind)) return;

        const next: Drawing = { ...current };
        if (levels === null) delete (next as { levels?: readonly FibLevel[] }).levels;
        else (next as { levels?: readonly FibLevel[] }).levels = normalizeLevels(levels);

        this.#drawings[index] = next;
        this.#emit();
    }

    /**
     * What the pointer is over, which is not what is selected.
     *
     * A chart with forty drawings gives no sign which one a click will take
     * until it has taken it, and selecting the wrong trendline and dragging it
     * is a mistake the reader then has to notice and undo.
     */
    setHovered(id: string | null): void {
        if (this.#hoveredId === id) return;
        this.#hoveredId = id;
        this.#emit();
    }

    hoveredId(): string | null {
        return this.#hoveredId;
    }

    /**
     * A drawing pointed out from outside the chart (a row of the object tree
     * under the pointer), drawn with handles as if selected, without being so.
     */
    setHighlighted(id: string | null): void {
        // Not an emit: only the picture changes, and every listener (a chart-state
        // save, the object tree) would redo its work per row hovered (review M-4).
        this.#highlightedId = id;
    }

    highlightedId(): string | null {
        return this.#highlightedId;
    }

    remove(id: string): void {
        const index = this.#drawings.findIndex((drawing) => drawing.id === id);
        if (index === -1) return;

        this.#drawings.splice(index, 1);
        // A selection pointing at a removed drawing is a dangling reference, and
        // every consumer would have to defend against it.
        this.#selection = this.#selection.filter((candidate) => candidate !== id);
        if (this.#selectedId === id) this.#selectedId = this.#selection.at(-1) ?? null;
        if (this.#highlightedId === id) this.#highlightedId = null;
        this.#emit();
    }

    clear(): void {
        this.#drawings = [];
        this.#selectedId = null;
        this.#emit();
    }

    get(id: string): Drawing | undefined {
        return this.#drawings.find((drawing) => drawing.id === id);
    }

    all(): readonly Drawing[] {
        return this.#drawings;
    }

    select(id: string | null): void {
        if (id !== null && this.get(id) === undefined) {
            throw new InvalidDrawingError('id', `Cannot select unknown drawing "${id}"`);
        }
        // Selecting a grouped drawing selects its group: that is what a group
        // is for, and a member that could be dragged out of one would make the
        // grouping decorative.
        this.#selection = id === null ? [] : this.#withGroup(id);
        this.#selectedId = id;
        this.#emit();
    }

    selectedId(): string | null {
        return this.#selectedId;
    }

    selectedIds(): readonly string[] {
        return this.#selection;
    }

    /** Đặt lại đúng phần lựa chọn đã chụp (hoàn tác, làm lại); id không còn hình thì bỏ. */
    setSelection(ids: readonly string[], primary: string | null): void {
        this.#selection = ids.filter((id) => this.get(id) !== undefined);
        this.#selectedId =
            primary !== null && this.#selection.includes(primary)
                ? primary
                : (this.#selection.at(-1) ?? null);
        this.#emit();
    }

    /** Add to the selection, as ctrl-click does. */
    addToSelection(id: string): void {
        if (this.get(id) === undefined) return;
        for (const member of this.#withGroup(id)) {
            if (!this.#selection.includes(member)) this.#selection.push(member);
        }
        this.#selectedId = id;
        this.#emit();
    }

    removeFromSelection(id: string): void {
        const dropped = new Set(this.#withGroup(id));
        this.#selection = this.#selection.filter((candidate) => !dropped.has(candidate));
        this.#selectedId = this.#selection.at(-1) ?? null;
        this.#emit();
    }

    /**
     * Select everything a predicate accepts, as a marquee does.
     *
     * A predicate rather than a rect, because the store knows prices and times
     * and the caller is the one holding a projection.
     */
    selectWithin(matches: (drawing: Drawing) => boolean): void {
        this.#selection = this.#drawings.filter(matches).map((drawing) => drawing.id);
        this.#selectedId = this.#selection.at(-1) ?? null;
        this.#emit();
    }

    /** Last in the array is drawn last, so this is the top. */
    bringToFront(id: string): void {
        const index = this.#drawings.findIndex((drawing) => drawing.id === id);
        if (index === -1) return;
        const [moved] = this.#drawings.splice(index, 1);
        this.#drawings.push(moved!);
        this.#emit();
    }

    sendToBack(id: string): void {
        const index = this.#drawings.findIndex((drawing) => drawing.id === id);
        if (index === -1) return;
        const [moved] = this.#drawings.splice(index, 1);
        this.#drawings.unshift(moved!);
        this.#emit();
    }

    /** Bind drawings so they move and select together. */
    group(ids: readonly string[]): void {
        const members = ids.filter((id) => this.get(id) !== undefined);
        // A group of one is a drawing with extra bookkeeping.
        if (members.length < 2) return;

        let groupId = this.#newGroupId?.();
        if (groupId === undefined) {
            groupId = `g${this.#nextGroup}`;
            this.#nextGroup += 1;
        }
        this.#drawings = this.#drawings.map((drawing) =>
            members.includes(drawing.id) ? { ...drawing, groupId } : drawing,
        );
        this.#emit();
    }

    ungroup(id: string): void {
        const groupId = this.get(id)?.groupId;
        if (groupId === undefined) return;

        this.#drawings = this.#drawings.map((drawing) => {
            if (drawing.groupId !== groupId) return drawing;
            // Rebuilt without the key rather than set to undefined: an absent
            // `groupId` is what every reader checks for, and `{ groupId: undefined }`
            // serializes as a key that is there and means nothing.
            const rest: Drawing = { ...drawing };
            delete (rest as { groupId?: string }).groupId;
            return rest;
        });
        this.#emit();
    }

    /**
     * Whether a drawing belongs on this chart.
     *
     * Absent or empty means everywhere. Empty is the state an analyst leaves
     * behind when they clear a restriction, and reading it as "nowhere" would
     * make the drawing disappear instead of coming back.
     */
    appliesTo(drawing: Drawing, context: DrawingContext): boolean {
        const timeframes = drawing.timeframes ?? [];
        const symbols = drawing.symbols ?? [];

        if (timeframes.length > 0 && !timeframes.includes(context.timeframe)) return false;
        if (symbols.length > 0 && !symbols.includes(context.symbol)) return false;
        return true;
    }

    /** Drawings as plain data, for a clipboard. */
    copy(ids: readonly string[]): readonly Drawing[] {
        return ids
            .map((id) => this.get(id))
            .filter((drawing): drawing is Drawing => drawing !== undefined)
            .map((drawing) => ({ ...drawing, anchors: [...drawing.anchors] }));
    }

    /**
     * Add copies of drawings from a clipboard, and select them.
     *
     * New ids, because a paste into the same chart that reused them would
     * silently replace what was copied. Selecting what landed is the whole of
     * the annoyance this removes.
     */
    paste(drawings: readonly Drawing[]): readonly Drawing[] {
        const added = drawings.map((drawing) =>
            this.add({
                kind: drawing.kind,
                anchors: drawing.anchors,
                style: drawing.style,
                ...(drawing.text === undefined ? {} : { text: drawing.text }),
                ...(drawing.symbols === undefined ? {} : { symbols: drawing.symbols }),
                ...(drawing.timeframes === undefined ? {} : { timeframes: drawing.timeframes }),
                ...(drawing.pattern === undefined ? {} : { pattern: drawing.pattern }),
            }),
        );

        this.#selection = added.map((drawing) => drawing.id);
        this.#selectedId = this.#selection.at(-1) ?? null;
        this.#emit();
        return added;
    }

    /** A drawing's id plus every other member of its group. */
    #withGroup(id: string): string[] {
        const groupId = this.get(id)?.groupId;
        if (groupId === undefined) return [id];
        return this.#drawings
            .filter((drawing) => drawing.groupId === groupId)
            .map((drawing) => drawing.id);
    }

    #emit(): void {
        for (const listener of this.#listeners) listener();
    }
}
