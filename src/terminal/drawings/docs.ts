/**
 * Tài liệu hình vẽ theo mã trong `localStorage` (`merix.drawings.<MÃ>`), dùng chung cho mọi ô
 * biểu đồ đang mở mã đó và cho các tab khác qua sự kiện `storage`. Tài liệu theo một `priceBasis`;
 * khác `priceBasis` của nến thì tính lại giá neo trước khi cho ô thấy.
 *
 * Không import Solid hay `chartCell.ts`: task 6 nối file này vào ô.
 */
import { readDrawings, type Drawing } from '@merix/chart';
import { announceWrite } from '../../account/announce';
import type { fetchAdjustments as FetchAdjustments } from '../data/merixBars';
import { rebaseDrawings, toSegments } from './rebase';

export const DOC_VERSION = 1;
export const MAX_DOC_BYTES = 1_000_000;

const KEY_PREFIX = 'merix.drawings.';
const BACKUP_PREFIX = 'merix.drawingsBackup.';

export interface DrawingDoc {
    readonly version: 1;
    readonly symbol: string;
    readonly priceBasis: string | null;
    readonly updatedAt: string;
    readonly drawings: readonly Drawing[];
}

export type DocState = 'loading' | 'ready' | 'failed';
export type DocNotice =
    | 'drawing.notSaved'
    | 'drawing.tooLarge'
    | 'drawing.rebaseFailed'
    | 'drawing.replaced'
    | 'drawing.storedWins';

export interface DocSink {
    apply(drawings: readonly Drawing[]): void;
    state(s: DocState): void;
    /**
     * `priceBasis` của bản sắp đưa tới, báo trước `apply` và `state('ready')` mỗi lần mục `ready`.
     * Tài liệu có thể đi trước nến của ô (tab khác ghi basis mới hơn): ô phải biết để không sửa
     * hình theo đơn vị khác nến của nó.
     */
    basis?(basis: string | null): void;
}

export interface DrawingDocs {
    /** Gắn một ô vào tài liệu của mã; hàm trả về gỡ ô. */
    attach(symbol: string, basis: string | null, sink: DocSink): () => void;
    /** Ô `from` báo hình mới; ghi và đưa tới các ô khác cùng mã. */
    publish(symbol: string, drawings: readonly Drawing[], from: DocSink): void;
    /** Đưa một thông báo vào vùng thông báo của trang (ô hình vẽ báo lỗi của chính nó). */
    notify(n: DocNotice, params?: NoticeParams): void;
    dispose(): void;
}

/** Tham số của thông báo: `drawing.replaced` nêu mã, vì nó có thể đến khi mã ấy không còn trên màn hình. */
export type NoticeParams = { readonly symbol: string };

/** Hình ở dạng được ghi: bỏ `symbols`, vì tài liệu đã thuộc về một mã. */
export function storedForm(drawings: readonly Drawing[]): Drawing[] {
    return drawings.map((drawing) => {
        if (drawing.symbols === undefined) return drawing;
        const { symbols: _symbols, ...rest } = drawing;
        return rest;
    });
}

/** Chữ ký để so "cùng nội dung": JSON của dạng được ghi. */
export function signature(drawings: readonly Drawing[]): string {
    return JSON.stringify(storedForm(drawings));
}

/** Nội dung đọc được; `priceBasis` vắng nghĩa là hợp với mọi basis (khoá trống hoặc hỏng). */
interface Source {
    readonly priceBasis?: string | null;
    readonly drawings: readonly Drawing[];
    /** Chuỗi gốc cần sao lưu trước lần ghi kế tiếp, nếu đọc gặp hỏng. */
    readonly backup: string | null;
    /** `getItem` ném lỗi: không biết khoá đang chứa gì, nên không được ghi đè. */
    readonly unread?: boolean;
    /** Chuỗi của khoá lúc đọc; vắng khi không đọc được. */
    readonly raw?: string | null;
}

interface Entry {
    readonly symbol: string;
    state: DocState;
    basis: string | null;
    /** basis mà ô gắn sau cùng xin, dùng khi mục chưa `ready`. */
    want: string | null;
    drawings: readonly Drawing[];
    sig: string;
    backup: string | null;
    unread: boolean;
    /**
     * Thông báo của lần ghi sau cùng không xuống được khoá (null: khoá giữ đúng bản trong bộ nhớ).
     * Khác null thì bộ nhớ mới hơn khoá: đọc lại khoá sẽ làm mất hình chưa ghi được.
     */
    unsaved: DocNotice | null;
    /**
     * Chuỗi của khoá ở lần tab này đọc hay ghi được sau cùng (undefined: chưa đọc được lần nào).
     * Khoá khác chuỗi này nghĩa là tab khác đã ghi.
     */
    raw: string | null | undefined;
    /** Mỗi ô kèm chữ ký của bản nó đã nhận (null: chưa nhận), để không `apply` lại bản y hệt. */
    readonly sinks: Map<DocSink, string | null>;
    /** Lượt tính lại đang chạy; kết quả của lượt không còn là lượt này thì bị bỏ. */
    pass: AbortController | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Đọc chuỗi của khoá; mọi kiểu hỏng cho tài liệu rỗng kèm chuỗi gốc để sao lưu. */
function parse(symbol: string, raw: string | null): Source {
    if (raw === null) return { drawings: [], backup: null };
    const corrupt: Source = { drawings: [], backup: raw };
    let value: unknown;
    try {
        value = JSON.parse(raw);
    } catch {
        return corrupt;
    }
    // Bản ứng dụng mới hơn đã lưu: chưa đọc được, và không được ghi đè.
    if (isRecord(value) && Number(value['version']) > DOC_VERSION)
        return { drawings: [], backup: null, unread: true };
    if (
        !isRecord(value) ||
        value['version'] !== DOC_VERSION ||
        value['symbol'] !== symbol ||
        !(typeof value['priceBasis'] === 'string' || value['priceBasis'] === null)
    )
        return corrupt;
    const read = readDrawings(value['drawings']);
    if (read.notArray) return corrupt;
    return {
        priceBasis: value['priceBasis'],
        drawings: read.drawings,
        backup: read.dropped > 0 ? raw : null,
    };
}

/**
 * Giữ chuỗi gốc của một tài liệu có phần không đọc được, trước khi ghi đè khoá chính. Chỉ bản hỏng
 * đầu tiên của mã được giữ. Ném lỗi khi không ghi được, để người gọi không ghi đè.
 */
export function keepBackup(
    storage: Pick<Storage, 'getItem' | 'setItem'>,
    symbol: string,
    raw: string,
): void {
    const key = BACKUP_PREFIX + symbol;
    if (storage.getItem(key) === null) storage.setItem(key, raw);
}

export function createDrawingDocs(deps: {
    storage: Storage | null;
    fetchAdjustments: typeof FetchAdjustments;
    notify: (n: DocNotice, params?: NoticeParams) => void;
    now?: () => Date;
    target?: Window;
}): DrawingDocs {
    const { storage, notify } = deps;
    const now = deps.now ?? (() => new Date());
    const target = deps.target ?? (typeof window === 'undefined' ? undefined : window);
    const entries = new Map<string, Entry>();

    function readStored(symbol: string): Source {
        try {
            const raw = storage?.getItem(KEY_PREFIX + symbol) ?? null;
            return { ...parse(symbol, raw), raw };
        } catch {
            // `localStorage` bị chặn: hiện rỗng, và không ghi đè thứ chưa đọc được.
            return { drawings: [], backup: null, unread: true };
        }
    }

    /** Tab khác đã lưu đè: báo kèm mã, vì mục có thể của một mã không còn trên màn hình. */
    const replaced = (entry: Entry) => notify('drawing.replaced', { symbol: entry.symbol });

    /**
     * Khoá của một mục có hình chưa ghi được (bộ nhớ mới hơn khoá), theo chuỗi `raw` vừa đọc hay vừa
     * nhận qua sự kiện `storage`. Trả bản cần nạp, `'merged'` khi đã gộp vào bộ nhớ, null khi giữ bộ
     * nhớ như cũ.
     *
     * - Khoá y như lần tab này đọc hay ghi được sau cùng: giữ bộ nhớ.
     * - Khoá trước đây chưa đọc được lần nào: nội dung của nó có thể là bản có sẵn từ đầu, không phải
     *   tab khác vừa ghi. Gộp theo id (bản của tab này thắng khi trùng id) rồi ghi, không báo gì.
     * - Khoá đã đổi so với lần đọc hay ghi sau cùng: tab khác đã lưu, bản ấy thắng (giữ bộ nhớ thì
     *   lần ghi được kế tiếp âm thầm đè lên nó). Hình chưa ghi được của tab này mất, kèm thông báo.
     */
    function storedOver(entry: Entry, raw: string | null): Source | 'merged' | null {
        if (raw === entry.raw) return null;
        if (entry.unread) {
            const stored = parse(entry.symbol, raw);
            if (stored.unread) return null;
            // shortcut: bản đã lưu theo basis khác bộ nhớ thì không gộp được nếu không tính lại,
            // nên bản đã lưu thắng, với thông báo không đổ cho tab khác (có thể là bản có sẵn từ
            // đầu); nâng cấp nếu gặp ca này thật.
            if (stored.priceBasis !== undefined && stored.priceBasis !== entry.basis) {
                notify('drawing.storedWins', { symbol: entry.symbol });
                return { ...stored, raw };
            }
            const mine = new Set(entry.drawings.map((d) => d.id));
            entry.drawings = [...stored.drawings.filter((d) => !mine.has(d.id)), ...entry.drawings];
            entry.sig = JSON.stringify(entry.drawings);
            entry.backup = stored.backup ?? entry.backup;
            entry.unread = false;
            entry.raw = raw;
            write(entry);
            return 'merged';
        }
        replaced(entry);
        return { ...parse(entry.symbol, raw), raw };
    }

    /** `storedOver` theo khoá đọc lại lúc này; khoá không đọc được thì giữ bộ nhớ. */
    function changedSince(entry: Entry): Source | 'merged' | null {
        let raw: string | null;
        try {
            raw = storage?.getItem(KEY_PREFIX + entry.symbol) ?? null;
        } catch {
            return null;
        }
        return storedOver(entry, raw);
    }

    /**
     * Áp kết quả của `storedOver` cho một mục đang có ô xem. Bản gộp phải tới các ô (ô đã có bản y
     * hệt thì `deliver` không áp lại). Mục đang tính lại cho basis mới thì tính lại từ bản gộp: lượt
     * đang chạy đã chụp bản trước khi gộp, để nó xong thì nó ghi đè bản gộp. Mục hỏng chờ lần gắn sau
     * (gắn lại cũng tính từ bộ nhớ).
     */
    function applyStored(entry: Entry, result: Source | 'merged' | null): void {
        if (result === null) return;
        if (result !== 'merged') return reread(entry, result);
        if (entry.state === 'ready') deliver(entry);
        else if (entry.state === 'loading') load(entry, entry.want, null);
    }

    function write(entry: Entry): void {
        // Báo một lần mỗi khi việc ghi chuyển sang hỏng (hay đổi lý do), không phải mỗi lần sửa:
        // khoá chưa đọc được thì mọi lần ghi đều hỏng.
        const unsaved = (n: DocNotice) => {
            if (entry.unsaved !== n) notify(n);
            entry.unsaved = n;
        };
        const doc: DrawingDoc = {
            version: DOC_VERSION,
            symbol: entry.symbol,
            priceBasis: entry.basis,
            updatedAt: now().toISOString(),
            drawings: entry.drawings,
        };
        const json = JSON.stringify(doc);
        if (new TextEncoder().encode(json).length > MAX_DOC_BYTES)
            return unsaved('drawing.tooLarge');
        if (!storage || entry.unread) return unsaved('drawing.notSaved');
        try {
            if (entry.backup !== null) {
                keepBackup(storage, entry.symbol, entry.backup);
                entry.backup = null;
            }
            storage.setItem(KEY_PREFIX + entry.symbol, json);
            announceWrite(KEY_PREFIX + entry.symbol);
            entry.unsaved = null;
            entry.raw = json;
        } catch {
            unsaved('drawing.notSaved');
        }
    }

    function settle(entry: Entry, basis: string | null, drawings: readonly Drawing[]): void {
        entry.state = 'ready';
        entry.basis = basis;
        entry.drawings = storedForm(drawings);
        entry.sig = JSON.stringify(entry.drawings);
    }

    /** Đưa bản hiện tại tới ô; ô đã có bản y hệt thì chỉ báo `ready`, giữ lịch sử hoàn tác của nó. */
    function deliverTo(entry: Entry, sink: DocSink): void {
        sink.basis?.(entry.basis);
        if (entry.sinks.get(sink) !== entry.sig) {
            entry.sinks.set(sink, entry.sig);
            sink.apply(entry.drawings);
        }
        sink.state('ready');
    }

    function deliver(entry: Entry): void {
        for (const sink of entry.sinks.keys()) deliverTo(entry, sink);
    }

    /**
     * Đưa `source` về `basis`: cùng basis thì xong ngay, khác thì xin các lần tính lại. `source`
     * null là bản trong bộ nhớ, chụp **sau** khi mục đã `loading`.
     */
    function load(entry: Entry, basis: string | null, source: Source | null): void {
        entry.pass?.abort();
        entry.pass = null;
        entry.want = basis;
        if (source) {
            entry.backup = source.backup ?? entry.backup;
            entry.unread = source.unread ?? false;
            entry.unsaved = null;
            entry.raw = source.raw;
            if (source.priceBasis === undefined || source.priceBasis === basis) {
                settle(entry, basis, source.drawings);
                deliver(entry);
                return;
            }
        }
        // Đặt `loading` trước khi báo ô: ô ghi vội trong `state()` thì `publish` bỏ qua, thay vì
        // ghi rồi bị kết quả tính lại của bản cũ ghi đè.
        const wasLoading = entry.state === 'loading';
        entry.state = 'loading';
        if (!wasLoading) for (const sink of entry.sinks.keys()) sink.state('loading');
        const from = source ?? { priceBasis: entry.basis, drawings: entry.drawings, backup: null };
        const pass = new AbortController();
        entry.pass = pass;
        deps.fetchAdjustments(entry.symbol, from.priceBasis ?? null, pass.signal)
            .then((result) => {
                if (entry.pass !== pass) return;
                // Tính trước khi xoá lượt: đoạn hỏng ném lỗi thì vẫn rơi vào nhánh `failed`.
                const drawings = rebaseDrawings(from.drawings, toSegments(result.items));
                entry.pass = null;
                settle(entry, result.basis, drawings);
                // Không có gì đổi (không có đoạn nào, basis như cũ) thì không ghi.
                if (entry.sig !== signature(from.drawings) || result.basis !== from.priceBasis)
                    write(entry);
                deliver(entry);
            })
            .catch(() => {
                if (entry.pass !== pass) return;
                entry.pass = null;
                entry.state = 'failed';
                for (const sink of entry.sinks.keys()) sink.state('failed');
                notify('drawing.rebaseFailed');
            });
    }

    function drop(entry: Entry): void {
        entry.pass?.abort();
        entry.pass = null;
        if (entries.get(entry.symbol) === entry) entries.delete(entry.symbol);
    }

    /** Khoá đổi sau lưng mục (tab khác ghi, hay trang vừa về từ bfcache): nạp lại theo khoá. */
    function reread(entry: Entry, source: Source): void {
        // Không còn ô nào xem: bỏ mục, lần gắn sau đọc lại khoá.
        if (entry.sinks.size === 0) return drop(entry);
        load(entry, entry.state === 'ready' ? entry.basis : entry.want, source);
    }

    function onStorage(event: Event): void {
        const { key, newValue, storageArea } = event as StorageEvent;
        if (!key?.startsWith(KEY_PREFIX)) return;
        // `sessionStorage` của một khung cùng nguồn không phải tài liệu dùng chung.
        if (storage && storageArea && storageArea !== storage) return;
        const entry = entries.get(key.slice(KEY_PREFIX.length));
        // Tab khác vừa ghi: bản đã lưu của nó thắng hình chưa ghi được của tab này (có thông báo),
        // trừ khi tab này chưa đọc được khoá lần nào: khi ấy gộp, như lúc về từ bfcache.
        if (!entry) return;
        if (entry.unsaved !== null) applyStored(entry, storedOver(entry, newValue));
        else reread(entry, { ...parse(entry.symbol, newValue), raw: newValue });
    }

    /** Trang ở bfcache không nhận sự kiện `storage`: về lại thì đọc lại mọi khoá. */
    function onPageShow(event: Event): void {
        if (!(event as PageTransitionEvent).persisted) return;
        for (const entry of entries.values()) {
            if (entry.unsaved !== null) {
                applyStored(entry, changedSince(entry));
                continue;
            }
            const source = readStored(entry.symbol);
            // Khoá không đọc được: không biết nó chứa gì, giữ bản đang hiện thay vì áp danh sách rỗng.
            if (source.unread) continue;
            reread(entry, source);
        }
    }
    target?.addEventListener('storage', onStorage);
    target?.addEventListener('pageshow', onPageShow);

    return {
        attach(symbol, basis, sink) {
            sink.state('loading');
            let entry = entries.get(symbol);
            if (!entry) {
                entry = {
                    symbol,
                    state: 'loading',
                    basis,
                    want: basis,
                    drawings: [],
                    sig: '[]',
                    backup: null,
                    unread: false,
                    unsaved: null,
                    raw: undefined,
                    sinks: new Map(),
                    pass: null,
                };
                entries.set(symbol, entry);
                load(entry, basis, readStored(symbol));
            } else if (entry.state === 'ready') {
                // Basis khác thì tính lại cả mục từ bản trong bộ nhớ.
                if (entry.basis !== basis) load(entry, basis, null);
            } else if (entry.state === 'failed' || entry.want !== basis) {
                // Hỏng thì thử lại từ khoá; đang tải cho basis khác thì tải lại cho basis này. Bộ nhớ có
                // hình chưa ghi được thì tính lại từ bộ nhớ, trừ khi khoá đã đổi (`changedSince`;
                // khoá trước đây không đọc được cũng được đọc lại ở đó).
                const result = entry.unsaved === null ? readStored(symbol) : changedSince(entry);
                load(entry, basis, result === 'merged' ? null : result);
            }
            // Đang tải đúng basis này thì ô mới chờ cùng lượt. Thêm ô sau `load` để nó không nhận
            // `loading` hai lần.
            entry.sinks.set(sink, null);
            if (entry.state === 'ready') deliverTo(entry, sink);
            const owner = entry;
            return () => {
                if (!owner.sinks.delete(sink) || owner.sinks.size > 0) return;
                // Mục `ready` được giữ để hình chưa ghi được (quá cỡ) còn trong phiên.
                if (owner.state === 'ready') return;
                drop(owner);
            };
        },

        publish(symbol, drawings, from) {
            const entry = entries.get(symbol);
            if (!entry || entry.state !== 'ready' || !entry.sinks.has(from)) return;
            const stored = storedForm(drawings);
            const sig = JSON.stringify(stored);
            if (sig === entry.sig) return;
            entry.drawings = stored;
            entry.sig = sig;
            write(entry);
            for (const sink of entry.sinks.keys()) {
                entry.sinks.set(sink, sig);
                if (sink !== from) sink.apply(stored);
            }
        },

        notify,

        dispose() {
            target?.removeEventListener('storage', onStorage);
            target?.removeEventListener('pageshow', onPageShow);
            for (const entry of entries.values()) entry.pass?.abort();
            entries.clear();
        },
    };
}
