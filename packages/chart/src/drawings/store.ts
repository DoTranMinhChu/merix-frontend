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

/** Sai dạng, neo không hữu hạn, hoặc sửa hình đang khoá. */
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
    // Đường thứ hai có độ dốc riêng, nên cần đủ hai đầu.
    disjointChannel: 4,
    horizontalChannel: 3,
    crossLine: 1,
    infoLine: 2,
    // Số neo tối thiểu; không có tối đa.
    path: 2,
    // Số neo tối thiểu.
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

/** Số neo trong bảng là tối thiểu, không phải chính xác. */
const VARIABLE_ANCHORS = new Set<DrawingKind>(['path', 'freehand', 'highlighter']);

// Đóng băng vì host nhận đúng mảng này.
export const DRAWING_KINDS: readonly DrawingKind[] = Object.freeze(
    Object.keys(ANCHOR_COUNTS) as DrawingKind[],
);

/** `kind` đọc từ dữ liệu lưu chỉ là chuỗi. */
export function isDrawingKind(kind: string): kind is DrawingKind {
    return Object.hasOwn(ANCHOR_COUNTS, kind);
}

export function isVariableAnchorKind(kind: DrawingKind): boolean {
    return VARIABLE_ANCHORS.has(kind);
}

/** Vẽ bằng một lần kéo, thả là xong. */
export function isStrokeKind(kind: DrawingKind): boolean {
    return STROKE_KINDS.has(kind);
}

export function anchorCountFor(kind: DrawingKind): number {
    return ANCHOR_COUNTS[kind];
}

export interface NewDrawing {
    readonly kind: DrawingKind;
    readonly anchors: readonly DrawingAnchor[];
    readonly style?: Partial<DrawingStyle>;
    readonly text?: string;
    /** Vắng hay rỗng là mọi nơi. */
    readonly symbols?: readonly string[];
    readonly timeframes?: readonly string[];
    readonly pattern?: readonly PatternBar[];
}

export interface DrawingPatch {
    readonly anchors?: readonly DrawingAnchor[];
    readonly style?: Partial<DrawingStyle>;
    readonly locked?: boolean;
    readonly visible?: boolean;
    readonly text?: string;
    /** Rỗng là mọi khung thời gian. */
    readonly timeframes?: readonly string[];
    /** Rỗng là mọi mã. */
    readonly symbols?: readonly string[];
    /** Rỗng thì bỏ tên. */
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

/** Thứ tự chèn là thứ tự chồng: hình thêm sau nằm trên. */
export class DrawingStore {
    #drawings: Drawing[] = [];
    #selectedId: string | null = null;
    /** Mới nhất ở cuối; `selectedId` là phần tử cuối. */
    #selection: string[] = [];
    #nextGroup = 1;
    #hoveredId: string | null = null;
    #highlightedId: string | null = null;
    #nextId = 1;
    readonly #listeners = new Set<() => void>();
    readonly #newId: (() => string) | undefined;
    /** Vắng thì `g1`, `g2`… trong store này. */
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

    /** Thay toàn bộ, giữ nguyên id. */
    restore(drawings: readonly Drawing[]): void {
        this.#drawings = drawings.map((drawing) => ({ ...drawing, anchors: [...drawing.anchors] }));
        // Giữ phần lựa chọn còn hình, bỏ id không còn.
        const present = new Set(this.#drawings.map((drawing) => drawing.id));
        this.#selection = this.#selection.filter((id) => present.has(id));
        if (this.#selectedId === null || !present.has(this.#selectedId)) {
            this.#selectedId = this.#selection.at(-1) ?? null;
        }
        if (this.#hoveredId !== null && !present.has(this.#hoveredId)) this.#hoveredId = null;
        if (this.#highlightedId !== null && !present.has(this.#highlightedId)) {
            this.#highlightedId = null;
        }

        // Id sinh ra phải lớn hơn mọi id vừa nạp, kẻo trùng.
        let highest = 0;
        let highestGroup = 0;
        for (const drawing of drawings) {
            const numeric = Number(drawing.id.replace(/^d/, ''));
            if (Number.isFinite(numeric)) highest = Math.max(highest, numeric);
            const group = /^g(\d+)$/.exec(drawing.groupId ?? '');
            if (group !== null) highestGroup = Math.max(highestGroup, Number(group[1]));
        }
        // Không bao giờ giảm: hoàn tác không được để hình mới nhận id của hình đã xoá.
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

        // Khoá giữ hình dạng; ẩn và mở khoá vẫn được.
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
     * Null: về mặc định. Loại hình không có mức thì bỏ qua, vì bảng thuộc tính gọi cho mọi hình.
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

    /** Khác lựa chọn. */
    setHovered(id: string | null): void {
        if (this.#hoveredId === id) return;
        this.#hoveredId = id;
        this.#emit();
    }

    hoveredId(): string | null {
        return this.#hoveredId;
    }

    /** Vẽ có tay nắm như đang chọn, nhưng không chọn. */
    setHighlighted(id: string | null): void {
        // Không báo thay đổi: chỉ hình ảnh đổi, người nghe sẽ lưu và dựng lại vô ích.
        this.#highlightedId = id;
    }

    highlightedId(): string | null {
        return this.#highlightedId;
    }

    remove(id: string): void {
        const index = this.#drawings.findIndex((drawing) => drawing.id === id);
        if (index === -1) return;

        this.#drawings.splice(index, 1);
        // Id của hình đã xoá không được ở lại trong lựa chọn.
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
        // Chọn một hình là chọn cả nhóm của nó.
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

    /** Đặt lại lựa chọn đã chụp; id không còn hình thì bỏ. */
    setSelection(ids: readonly string[], primary: string | null): void {
        this.#selection = ids.filter((id) => this.get(id) !== undefined);
        this.#selectedId =
            primary !== null && this.#selection.includes(primary)
                ? primary
                : (this.#selection.at(-1) ?? null);
        this.#emit();
    }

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

    /** Nhận hàm lọc vì store không biết toạ độ màn hình. */
    selectWithin(matches: (drawing: Drawing) => boolean): void {
        this.#selection = this.#drawings.filter(matches).map((drawing) => drawing.id);
        this.#selectedId = this.#selection.at(-1) ?? null;
        this.#emit();
    }

    /** Cuối mảng vẽ sau cùng, nên nằm trên. */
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

    group(ids: readonly string[]): void {
        const members = ids.filter((id) => this.get(id) !== undefined);
        // Nhóm phải có từ hai hình.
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
            // Bỏ hẳn khoá thay vì gán undefined, để JSON không còn `groupId`.
            const rest: Drawing = { ...drawing };
            delete (rest as { groupId?: string }).groupId;
            return rest;
        });
        this.#emit();
    }

    /** Vắng hay rỗng nghĩa là mọi nơi. */
    appliesTo(drawing: Drawing, context: DrawingContext): boolean {
        const timeframes = drawing.timeframes ?? [];
        const symbols = drawing.symbols ?? [];

        if (timeframes.length > 0 && !timeframes.includes(context.timeframe)) return false;
        if (symbols.length > 0 && !symbols.includes(context.symbol)) return false;
        return true;
    }

    copy(ids: readonly string[]): readonly Drawing[] {
        return ids
            .map((id) => this.get(id))
            .filter((drawing): drawing is Drawing => drawing !== undefined)
            .map((drawing) => ({ ...drawing, anchors: [...drawing.anchors] }));
    }

    /** Cấp id mới (trùng id thì thay mất bản gốc) và chọn các bản vừa dán. */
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
