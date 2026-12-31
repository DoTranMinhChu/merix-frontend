/** Lưu một lần khi Enter hay rời ô, không theo từng phím; Esc huỷ; Shift+Enter xuống dòng. */
import { createSignal, onCleanup, onMount, type JSX } from 'solid-js';
import type { Drawing } from '@merix/chart';
import type { ChartCell } from '../../chartCell';
import type { TerminalT } from '../../i18n';
import '../../i18n/vi-panels';
import type { DrawingStore } from '../../state/drawing';
import type { NoticeStore } from '../../state/notices';

/** Khoảng từ neo lên tới chữ của mỗi loại hình, khớp `render.ts`. */
const RISE: Partial<Record<Drawing['kind'], number>> = { note: 18, signpost: 18, priceNote: 8 };
/** Khoảng chừa với mép ô, và bề rộng nhỏ nhất của ô sửa (`min-width` 140px, đệm và viền). */
const EDGE = 4;
const MIN_WIDTH = 150;

export interface NoteEditorProps {
    store: DrawingStore;
    cell: ChartCell;
    /** `points` tính theo nó, ô sửa đặt trong phần tử cha của nó. */
    host: HTMLElement;
    id: string;
    t: TerminalT;
    /** Báo khi chữ vừa gõ không vào được hình. */
    notices?: Pick<NoticeStore, 'push'>;
    onDone: () => void;
}

/** Trình duyệt chưa có `field-sizing`: tự chỉnh chiều cao theo chữ. */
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
    // Enter rồi `blur` của ô đang bị gỡ: chỉ kết thúc một lần.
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
                // Không gõ gì: hoàn tác lần đặt, tránh để lại một ghi chú không thấy.
                if (now.kind === 'text' && typed === '') props.store.actions.remove(props.id);
                else if (typed !== (now.text ?? '')) {
                    text = typed;
                    props.store.actions.update(props.id, { text });
                }
            }
        } catch {
            // Tab khác vừa khoá hình: engine từ chối đổi chữ. Ô sửa vẫn đóng.
        } finally {
            // Store từ chối hay engine ném: báo cho người dùng.
            if (text !== null && d.get(props.id)?.text !== text)
                props.notices?.push('drawing.textNotSaved');
            props.onDone();
        }
    };
    // Pha capture của `document`: bấm ra ngoài phải lưu trước khi lần bấm đổi ô đang chọn, vì mọi
    // action của store chạy trên ô đang chọn.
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
    /** Neo đã ra khỏi biểu đồ thì giữ chỗ cũ. */
    const place = (p: { x: number; y: number } | undefined, last: { x: number; y: number }) => {
        if (!p) return last;
        // Mép trái và giữa dòng của chữ, đúng như renderer đặt.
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
    // Đo mỗi khung hình: cuộn hay phóng to lúc đang gõ dời hình mà không báo `onChange`.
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
