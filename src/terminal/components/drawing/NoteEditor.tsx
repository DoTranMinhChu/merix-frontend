/**
 * Chữ của hình ghi chú gõ ngay tại hình (K-90). Dựa trên broker_intelligence
 * `components/NoteEditor.tsx` (`750b1eb`); đã sửa: viết lại bằng Solid, dùng `textarea` (Shift+Enter
 * xuống dòng) đặt trong ô thay vì cổng ra `body`, lưu một lần khi Enter hay rời ô qua
 * `actions.update` (kiểm `ready`) thay vì mỗi phím, Esc huỷ, chữ màu `--color-ink` (đạt AA) thay vì
 * màu của hình. Thêm `watchTextEdits` (hình chữ vừa đặt, nhấn đúp) thay cho `awaitingText` của BI
 * `App.tsx`.
 */
import { createSignal, onCleanup, onMount, type JSX } from 'solid-js';
import { TEXT_KINDS, type Drawing, type IDrawings } from '@merix/chart';
import type { ChartCell } from '../../chartCell';
import type { TerminalT } from '../../i18n';
import type { DrawingStore } from '../../state/drawing';
import type { NoticeStore } from '../../state/notices';

/** How far above its anchor each kind writes its words (render.ts). */
const RISE: Partial<Record<Drawing['kind'], number>> = { note: 18, signpost: 18, priceNote: 8 };
/** Khoảng chừa với mép ô, và bề rộng nhỏ nhất của ô sửa (`min-width` 140px, đệm và viền). */
const EDGE = 4;
const MIN_WIDTH = 150;

/**
 * Gọi `open(id)` khi một hình chữ trống vừa được đặt (engine thêm hình rồi chọn nó), hay khi nhấn
 * đúp lên một hình chữ không khoá; nhấn đúp lên hình khác (kể cả chữ đã khoá) gọi `properties(id)`.
 * Trả hàm gỡ.
 */
export function watchTextEdits(
    d: IDrawings,
    host: HTMLElement,
    open: (id: string) => void,
    properties?: (id: string) => void,
): () => void {
    let known = new Set(d.all().map((x) => x.id));
    let fresh: readonly string[] = [];
    const offChange = d.onChange(() => {
        const all = d.all();
        const added = all
            .filter((x) => !known.has(x.id) && TEXT_KINDS.has(x.kind) && !x.text)
            .map((x) => x.id);
        known = new Set(all.map((x) => x.id));
        const sel = d.selectedId();
        // Engine thêm hình rồi mới chọn nó (hai lần báo): hình mới của lần báo trước cũng tính.
        const placed = sel !== null && (added.includes(sel) || fresh.includes(sel));
        fresh = placed ? [] : added;
        if (placed) open(sel);
    });
    const onDouble = (e: MouseEvent) => {
        const r = host.getBoundingClientRect();
        const id = d.drawingAt({ x: e.clientX - r.left, y: e.clientY - r.top });
        const x = id === null ? undefined : d.get(id);
        if (!x) return;
        if (TEXT_KINDS.has(x.kind) && !x.locked) open(x.id);
        else properties?.(x.id);
    };
    host.addEventListener('dblclick', onDouble);
    return () => {
        offChange();
        host.removeEventListener('dblclick', onDouble);
    };
}

export interface NoteEditorProps {
    store: DrawingStore;
    cell: ChartCell;
    /** Khung biểu đồ của ô: `points` tính theo nó, ô sửa đặt trong phần tử cha của nó. */
    host: HTMLElement;
    id: string;
    t: TerminalT;
    /** Báo `drawing.textNotSaved` khi chữ vừa gõ không vào được hình. */
    notices?: Pick<NoticeStore, 'push'>;
    onDone: () => void;
}

/** Trình duyệt chưa có `field-sizing` (Firefox, Safari): ô sửa tự cao theo chữ bằng tay. */
const autoSize = (el: HTMLTextAreaElement) => {
    if (globalThis.CSS?.supports?.('field-sizing', 'content')) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
};

export function NoteEditor(props: NoteEditorProps): JSX.Element {
    const d = props.cell.chart.drawings();
    const drawing = d.get(props.id);
    const anchorAt = () => d.points(props.id)[drawing?.kind === 'callout' ? 1 : 0];
    const at = drawing && anchorAt();
    let el: HTMLTextAreaElement | undefined;
    // Enter, then the blur of the field going away: one finish, not two.
    let done = false;
    const finish = (save: boolean) => {
        if (done) return;
        done = true;
        let text: string | null = null;
        try {
            // Hình có thể đã mất (bản mới từ ô khác): không sửa gì.
            const now = d.get(props.id);
            if (now && el) {
                const typed = save ? el.value : (now.text ?? '');
                // Nothing typed: take back the placing rather than leave an invisible note.
                if (now.kind === 'text' && typed === '') props.store.actions.remove(props.id);
                else if (typed !== (now.text ?? '')) {
                    text = typed;
                    props.store.actions.update(props.id, { text });
                }
            }
        } catch {
            // Tab khác vừa khoá hình: engine từ chối đổi chữ. Chữ đang gõ bỏ, ô sửa vẫn đóng.
        } finally {
            // Store từ chối (ô vừa khoá khi tính lại giá) hay engine ném: nói ra, đừng lặng lẽ bỏ chữ.
            if (text !== null && d.get(props.id)?.text !== text)
                props.notices?.push('drawing.textNotSaved');
            props.onDone();
        }
    };
    // Bấm ra ngoài lưu trước khi lần bấm đổi ô đang chọn (pha capture của `document` đi trước pha
    // capture của ô): mọi action của store chạy trên ô đang chọn.
    let pressed = false;
    const onOutside = (e: Event) => {
        pressed = true;
        if (e.target !== el) finish(true);
    };
    // Lần chạm vừa đặt ghi chú còn gửi một mousedown giả sau khi ô sửa đã mở: nó kéo tiêu điểm về
    // biểu đồ, `blur` lưu chữ rỗng và ghi chú mất. Mousedown thật luôn có pointerdown đi trước.
    const onMouse = (e: MouseEvent) => {
        if (!pressed) e.preventDefault();
    };
    onMount(() => {
        if (!at) return props.onDone();
        el?.focus();
        document.addEventListener('pointerdown', onOutside, true);
        document.addEventListener('mousedown', onMouse, true);
    });
    onCleanup(() => {
        document.removeEventListener('pointerdown', onOutside, true);
        document.removeEventListener('mousedown', onMouse, true);
    });

    const onKey = (e: KeyboardEvent) => {
        // Bộ gõ đang ghép chữ: Enter thuộc về bộ gõ.
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key !== 'Escape' && (e.key !== 'Enter' || e.shiftKey)) return;
        e.preventDefault();
        e.stopPropagation();
        finish(e.key === 'Enter');
        props.host.focus();
    };

    if (!drawing || !at) return null;
    const size = drawing.style.fontSize;
    const height = size + 10;
    const kind = drawing.kind;
    /** Chỗ ô sửa, kẹp trong ô; neo đã ra khỏi biểu đồ thì giữ chỗ cũ. */
    const place = (p: { x: number; y: number } | undefined, last: { x: number; y: number }) => {
        if (!p) return last;
        // The text's own left edge and vertical middle, as the renderer lays it out.
        const left =
            props.host.offsetLeft + p.x + (kind === 'text' ? 0 : kind === 'callout' ? 6 : 4);
        const middle =
            props.host.offsetTop + p.y - (kind === 'text' ? size / 2 : (RISE[kind] ?? 0));
        const box = props.host.parentElement;
        return {
            x: Math.max(EDGE, Math.min(left - 5, (box?.clientWidth ?? 0) - MIN_WIDTH - EDGE)),
            y: Math.max(
                EDGE,
                Math.min(middle - height / 2, (box?.clientHeight ?? 0) - height - EDGE),
            ),
        };
    };
    // Theo hình mỗi khung hình như thanh chọn nhanh: cuộn bánh xe hay phóng to lúc đang gõ dời hình
    // mà không báo `onChange`.
    const [pos, setPos] = createSignal(place(at, { x: EDGE, y: EDGE }), {
        equals: (a, b) => a.x === b.x && a.y === b.y,
    });
    let frame = 0;
    const tick = () => {
        setPos((last) => place(anchorAt(), last));
        frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    onCleanup(() => cancelAnimationFrame(frame));
    return (
        <textarea
            ref={(node) => (el = node)}
            class="note-editor"
            rows={1}
            aria-label={props.t('drawing.noteText')}
            placeholder={props.t('drawing.textPlaceholder')}
            value={drawing.text ?? ''}
            style={{
                left: `${pos().x}px`,
                top: `${pos().y}px`,
                'min-height': `${height}px`,
                'font-size': `${size}px`,
                'font-weight': drawing.style.bold === true ? 700 : 400,
                'font-style': drawing.style.italic === true ? 'italic' : 'normal',
            }}
            onInput={(e) => autoSize(e.currentTarget)}
            onKeyDown={onKey}
            onBlur={() => finish(true)}
        />
    );
}
