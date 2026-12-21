/**
 * Gắn hình vẽ của một ô biểu đồ vào tài liệu theo mã (`docs.ts`). Mọi ô cùng mã dùng chung một
 * tài liệu: ô sửa thì sau `debounceMs` tài liệu được ghi và các ô khác nhận ngay.
 *
 * - Ô gắn khi nến của đúng mã đã `ready` (cần `priceBasis` của nến); đổi khung không gắn lại.
 * - Bản nhận từ tài liệu (`apply`) không được ghi ngược lại: nhớ chữ ký của nó và so trước khi ghi.
 * - Trạng thái khác `ready` thì công cụ của ô bị khoá và không ghi gì.
 */
import type { CellStatus, ChartCell } from '../chartCell';
import { signature, type DocSink, type DocState, type DrawingDocs } from './docs';

export type CellDrawingState = DocState | 'idle';

export interface CellDrawings {
    /** Gọi **trước** `cell.setState({ symbol })`. */
    setSymbol(symbol: string): void;
    state(): CellDrawingState;
    onState(cb: (s: CellDrawingState) => void): () => void;
    /** Ghi ngay thay đổi đang chờ. */
    flush(): void;
    destroy(): void;
}

export function bindCellDrawings(
    cell: ChartCell,
    docs: DrawingDocs,
    opts: { debounceMs?: number; target?: Window } = {},
): CellDrawings {
    const debounceMs = opts.debounceMs ?? 150;
    const target = opts.target ?? window;
    const drawings = cell.chart.drawings();
    const listeners = new Set<(s: CellDrawingState) => void>();

    let symbol: string | null = null;
    let state: CellDrawingState = 'idle';
    /** Sink đang gắn; mỗi lần gắn một sink mới, nên lời gọi tới sink cũ bị bỏ. */
    let sink: DocSink | null = null;
    let detach: (() => void) | null = null;
    /** `priceBasis` của lần gắn sau cùng, kể cả lần gắn đã hỏng. */
    let basis: string | null = null;
    /** Chữ ký dạng lưu của bản tài liệu ô đang hiện: khác thì mới ghi. */
    let applied: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last: CellStatus = { kind: 'loading' };
    let dead = false;

    function setState(next: CellDrawingState): void {
        if (next !== 'ready') {
            // Thay đổi chưa ghi mà tài liệu không còn `ready` thì `publish` cũng bỏ qua nó.
            clearTimeout(timer);
            timer = undefined;
            drawings.cancel();
        }
        if (next === state) return;
        state = next;
        for (const cb of listeners) cb(next);
    }

    function flush(): void {
        if (timer === undefined) return;
        clearTimeout(timer);
        timer = undefined;
        if (state !== 'ready' || !sink || symbol === null) return;
        const all = drawings.all();
        const sig = signature(all);
        if (sig === applied) return;
        applied = sig;
        docs.publish(symbol, all, sink);
    }

    function unbind(): void {
        flush();
        detach?.();
        detach = null;
        sink = null;
    }

    function attach(priceBasis: string | null): void {
        unbind();
        const current = symbol!;
        const mine: DocSink = {
            apply(next) {
                if (sink !== mine) return;
                applied = signature(next);
                drawings.replaceAll(next);
            },
            state(next) {
                if (sink !== mine) return;
                setState(next);
                if (next !== 'failed') return;
                // Tính lại hỏng: ô không hiện hình theo giá cũ. Gỡ sink để lần gắn sau (mã khác rồi
                // quay lại, hay `priceBasis` mới) thử lại từ khoá, không nhận nhầm bản của lượt khác.
                drawings.replaceAll([]);
                detach?.();
                detach = null;
                sink = null;
            },
        };
        sink = mine;
        basis = priceBasis;
        const off = docs.attach(current, priceBasis, mine);
        // `failed` có thể đến ngay trong `attach`: khi ấy sink đã bị bỏ, gỡ luôn.
        if (sink === mine) detach = off;
        else off();
    }

    function consider(s: CellStatus): void {
        last = s;
        if (dead || s.kind !== 'ready' || s.symbol !== symbol) return;
        // Đã gắn (hay đã hỏng) với đúng `priceBasis` này: đổi khung, nối trang cũ không gắn lại.
        if (state !== 'idle' && s.priceBasis === basis) return;
        attach(s.priceBasis);
    }

    const offStatus = cell.onStatus(consider);
    const offChange = drawings.onChange(() => {
        if (state !== 'ready') return;
        clearTimeout(timer);
        timer = setTimeout(flush, debounceMs);
    });
    target.addEventListener('pagehide', flush);

    return {
        setSymbol(next) {
            if (dead || next === symbol) return;
            unbind();
            symbol = next;
            basis = null;
            applied = null;
            setState('idle');
            // Hình của mã cũ không được đứng trên nến mã mới; `replaceAll` cũng xoá lịch sử hoàn tác.
            drawings.replaceAll([]);
            consider(last);
        },
        state: () => state,
        onState(cb) {
            listeners.add(cb);
            return () => void listeners.delete(cb);
        },
        flush,
        destroy() {
            if (dead) return;
            unbind();
            dead = true;
            offStatus();
            offChange();
            target.removeEventListener('pagehide', flush);
            listeners.clear();
        },
    };
}
