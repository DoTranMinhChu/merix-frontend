/**
 * Gắn hình vẽ của một ô biểu đồ vào tài liệu theo mã (`docs.ts`). Mọi ô cùng mã dùng chung một
 * tài liệu: ô sửa thì sau `debounceMs` tài liệu được ghi và các ô khác nhận ngay.
 *
 * - Ô gắn khi nến của đúng mã đã `ready` (cần `priceBasis` của nến). Lần gắn đầu chờ khung đầu vẽ
 *   xong, để đọc và dựng tài liệu không chặn nó; gắn lại vì basis đổi thì khoá ngay. Đổi khung không
 *   gắn lại.
 * - Bản nhận từ tài liệu (`apply`) không được ghi ngược lại: nhớ chữ ký của nó và so trước khi ghi.
 * - Trạng thái khác `ready` thì công cụ của ô bị khoá và không ghi gì.
 * - Tài liệu theo `priceBasis` khác nến của ô (tab khác đã ghi basis mới hơn) thì ô khoá và tải lại
 *   nến; lần `ready` sau mang basis mới và gắn lại như thường, còn mang basis cũ hay lỗi thì ô
 *   chuyển sang `failed` và báo `drawing.rebaseFailed`.
 * - Ô `failed` thử gắn lại khi mạng có lại (`online`) hay tab hiện lại (`visibilitychange`), và tự
 *   thử lại sau `RETRY_MS` (backend mất kết nối mà tab vẫn hiện, vẫn online thì không có sự kiện
 *   nào báo); hết các mốc thì chờ hai sự kiện kia.
 */
import type { CellStatus, ChartCell } from '../chartCell';
import { signature, type DocSink, type DocState, type DrawingDocs } from './docs';

export type CellDrawingState = DocState | 'idle';

/** Các lần tự thử gắn lại liên tiếp của ô `failed`, giãn dần; về đầu khi ô `ready` hay đổi mã. */
export const RETRY_MS = [5_000, 30_000, 120_000] as const;

export interface CellDrawings {
    /** Gọi **trước** `cell.setState({ symbol })`. */
    setSymbol(symbol: string): void;
    state(): CellDrawingState;
    onState(cb: (s: CellDrawingState) => void): () => void;
    /** Ghi ngay thay đổi đang chờ. */
    flush(): void;
    destroy(): void;
}

/**
 * Chạy `cb` ở khung hình kế sau khung hình tới: hàm của `requestAnimationFrame` chạy trước khi khung
 * được vẽ, nên phải chờ hai lượt mới chắc khung đầu đã lên màn hình. Trả hàm huỷ.
 */
function afterPaint(cb: () => void): () => void {
    let id = requestAnimationFrame(() => {
        id = requestAnimationFrame(cb);
    });
    return () => cancelAnimationFrame(id);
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
    /** Tài liệu đi trước nến của ô và ô đang chờ nến tải lại. */
    let behind = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending: (() => void) | null = null;
    let last: CellStatus = { kind: 'loading' };
    let dead = false;
    /** Số lần tự thử lại đã hẹn từ lần `ready` sau cùng. */
    let retries = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    function stopRetrying(): void {
        clearTimeout(retryTimer);
        retryTimer = undefined;
        retries = 0;
    }

    function setState(next: CellDrawingState): void {
        if (next === 'ready' || next === 'idle') stopRetrying();
        if (next !== 'ready') {
            // Thay đổi chưa ghi mà tài liệu không còn `ready` thì `publish` cũng bỏ qua nó.
            clearTimeout(timer);
            timer = undefined;
            drawings.cancel();
        } else if (state !== 'ready' && sink && signature(drawings.all()) !== applied) {
            // Lượt `loading` đã huỷ hẹn ghi mà bản nhận về không đè lên (tính lại không đổi gì):
            // hình đang hiện thì phải được ghi, nên hẹn ghi lại.
            clearTimeout(timer);
            timer = setTimeout(flush, debounceMs);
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

    function cancelPending(): void {
        pending?.();
        pending = null;
    }

    function unbind(): void {
        cancelPending();
        flush();
        detach?.();
        detach = null;
        sink = null;
    }

    /**
     * Ô không hiện hình theo giá khác nến của nó. Gỡ sink để lần gắn sau (mã khác rồi quay lại, hay
     * `priceBasis` mới) thử lại từ khoá, không nhận nhầm bản của lượt khác.
     */
    function fail(): void {
        behind = false;
        setState('failed');
        drawings.replaceAll([]);
        detach?.();
        detach = null;
        sink = null;
        clearTimeout(retryTimer);
        const delay = RETRY_MS[retries];
        if (delay === undefined) return;
        retries++;
        retryTimer = setTimeout(() => {
            retryTimer = undefined;
            retry();
        }, delay);
    }

    function attach(priceBasis: string | null): void {
        unbind();
        behind = false;
        const current = symbol!;
        /** Basis của bản tài liệu; khác basis nến của ô thì ô không nhận bản ấy. */
        let docBasis = priceBasis;
        const fits = () => docBasis === priceBasis;
        const mine: DocSink = {
            basis(next) {
                if (sink !== mine) return;
                docBasis = next;
                if (fits() || behind) return;
                // Hình trên ô vẫn theo đơn vị của nến cũ; khoá tới khi nến tải lại xong. Nến tải
                // lại mà vẫn theo basis cũ, hay lỗi, thì `consider` chuyển ô sang `failed`.
                behind = true;
                setState('loading');
                void cell.reload();
            },
            apply(next) {
                if (sink !== mine || !fits()) return;
                // shortcut: thay đổi của ô này còn chờ ghi (trong `debounceMs`) thua bản ô hay tab
                // khác vừa ghi, vì tài liệu là ảnh chụp cả bộ. Không ghi vội ở đây được: `apply`
                // chạy trong vòng lặp `publish` của `docs`, ghi lồng vào đó làm các ô thấy hai bản
                // khác nhau. Nâng cấp khi dự án 2 gộp theo từng hình.
                applied = signature(next);
                drawings.replaceAll(next);
            },
            state(next) {
                if (sink !== mine) return;
                if (next === 'ready' && !fits()) return;
                if (next === 'failed') fail();
                else setState(next);
            },
        };
        sink = mine;
        basis = priceBasis;
        const off = docs.attach(current, priceBasis, mine);
        // `failed` có thể đến ngay trong `attach`: khi ấy sink đã bị bỏ, gỡ luôn.
        if (sink === mine) detach = off;
        else off();
    }

    /** Có cần gắn (hay gắn lại) theo trạng thái nến `s` không. */
    function wants(s: CellStatus): s is Extract<CellStatus, { kind: 'ready' }> {
        if (dead || s.kind !== 'ready' || s.symbol !== symbol) return false;
        // Đã gắn (hay đã hỏng) với đúng `priceBasis` này: đổi khung, nối trang cũ không gắn lại.
        return state === 'idle' || s.priceBasis !== basis;
    }

    function consider(s: CellStatus): void {
        last = s;
        if (dead) return;
        if (
            behind &&
            (s.kind === 'error' || s.kind === 'empty' || (s.kind === 'ready' && !wants(s)))
        ) {
            // Nến tải lại không theo kịp tài liệu (vẫn basis cũ, hay lỗi): báo, không khoá mãi.
            fail();
            docs.notify('drawing.rebaseFailed');
            return;
        }
        if (!wants(s)) return;
        // Gắn lại khi nến đã hiện sang basis khác: khoá ngay, không để một lần sửa theo giá mới rơi
        // vào tài liệu theo giá cũ. Chỉ lần gắn đầu chờ khung đầu.
        if (state !== 'idle') return attach(s.priceBasis);
        if (pending) return;
        // shortcut: tab nền không có khung hình nên chỉ gắn khi được mở lại; không sửa được gì
        // khi tab ẩn nên không mất gì, nâng cấp nếu cần hình sẵn sàng trước khi tab hiện.
        pending = afterPaint(() => {
            pending = null;
            if (wants(last)) attach(last.priceBasis);
        });
    }

    /**
     * Tài liệu hỏng (API điều chỉnh giá lỗi, nến tải lại vẫn theo basis cũ): mạng có lại hay tab
     * hiện lại thì gắn lại một lần; hỏng nữa thì chờ lần sau.
     */
    function retry(): void {
        if (dead || state !== 'failed' || globalThis.document?.visibilityState === 'hidden') return;
        if (last.kind === 'ready' && last.symbol === symbol) attach(last.priceBasis);
    }

    const offStatus = cell.onStatus(consider);
    /** Các hình (theo tham chiếu) lúc đổi trước: engine thay hình khi sửa, không sửa tại chỗ. */
    let seen: readonly unknown[] = [];
    const offChange = drawings.onChange(() => {
        // Rê chuột, chọn, làm sáng cũng báo đổi: không hình nào đổi thì khỏi hẹn ghi (ghi phải
        // tuần tự hoá cả tài liệu chỉ để thấy không có gì mới).
        const all = drawings.all();
        if (all.length === seen.length && all.every((d, i) => d === seen[i])) return;
        seen = [...all];
        if (state !== 'ready') return;
        clearTimeout(timer);
        timer = setTimeout(flush, debounceMs);
    });
    // Điện thoại có thể huỷ tab ở nền mà không phát `pagehide`: ghi luôn khi trang bị ẩn.
    target.addEventListener('pagehide', flush);
    target.addEventListener('visibilitychange', flush);
    target.addEventListener('visibilitychange', retry);
    target.addEventListener('online', retry);

    return {
        setSymbol(next) {
            if (dead || next === symbol) return;
            unbind();
            symbol = next;
            basis = null;
            applied = null;
            behind = false;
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
            stopRetrying();
            offStatus();
            offChange();
            target.removeEventListener('pagehide', flush);
            target.removeEventListener('visibilitychange', flush);
            target.removeEventListener('visibilitychange', retry);
            target.removeEventListener('online', retry);
            listeners.clear();
        },
    };
}
