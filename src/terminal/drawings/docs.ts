/**
 * Tài liệu hình vẽ theo mã trong `localStorage` (`merix.drawings.<MÃ>`), dùng chung cho mọi ô
 * biểu đồ đang mở mã đó và cho các tab khác qua sự kiện `storage`. Tài liệu theo một `priceBasis`;
 * khác `priceBasis` của nến thì tính lại giá neo trước khi cho ô thấy.
 *
 * Không import Solid hay `chartCell.ts`: task 6 nối file này vào ô.
 */
import { readDrawings, type Drawing } from '@merix/chart';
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
export type DocNotice = 'drawing.notSaved' | 'drawing.rebaseFailed';

export interface DocSink {
    apply(drawings: readonly Drawing[]): void;
    state(s: DocState): void;
}

export interface DrawingDocs {
    /** Gắn một ô vào tài liệu của mã; hàm trả về gỡ ô. */
    attach(symbol: string, basis: string | null, sink: DocSink): () => void;
    /** Ô `from` báo hình mới; ghi và đưa tới các ô khác cùng mã. */
    publish(symbol: string, drawings: readonly Drawing[], from: DocSink): void;
    dispose(): void;
}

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
    readonly sinks: Set<DocSink>;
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

export function createDrawingDocs(deps: {
    storage: Storage | null;
    fetchAdjustments: typeof FetchAdjustments;
    notify: (n: DocNotice) => void;
    now?: () => Date;
    target?: Window;
}): DrawingDocs {
    const { storage, notify } = deps;
    const now = deps.now ?? (() => new Date());
    const target = deps.target ?? (typeof window === 'undefined' ? undefined : window);
    const entries = new Map<string, Entry>();

    function readStored(symbol: string): Source {
        try {
            return parse(symbol, storage?.getItem(KEY_PREFIX + symbol) ?? null);
        } catch {
            // `localStorage` bị chặn: coi như chưa có tài liệu.
            return { drawings: [], backup: null };
        }
    }

    function write(entry: Entry): void {
        const doc: DrawingDoc = {
            version: DOC_VERSION,
            symbol: entry.symbol,
            priceBasis: entry.basis,
            updatedAt: now().toISOString(),
            drawings: entry.drawings,
        };
        const json = JSON.stringify(doc);
        if (!storage || new TextEncoder().encode(json).length > MAX_DOC_BYTES) {
            notify('drawing.notSaved');
            return;
        }
        try {
            if (entry.backup !== null) {
                const key = BACKUP_PREFIX + entry.symbol;
                // Chỉ bản hỏng đầu tiên được giữ; sao lưu không được thì không ghi đè khoá chính.
                if (storage.getItem(key) === null) storage.setItem(key, entry.backup);
                entry.backup = null;
            }
            storage.setItem(KEY_PREFIX + entry.symbol, json);
        } catch {
            notify('drawing.notSaved');
        }
    }

    function settle(entry: Entry, basis: string | null, drawings: readonly Drawing[]): void {
        entry.state = 'ready';
        entry.basis = basis;
        entry.drawings = storedForm(drawings);
        entry.sig = JSON.stringify(entry.drawings);
    }

    function deliver(entry: Entry): void {
        for (const sink of entry.sinks) {
            sink.apply(entry.drawings);
            sink.state('ready');
        }
    }

    /** Đưa `source` về `basis`: cùng basis thì xong ngay, khác thì xin các lần tính lại. */
    function load(entry: Entry, basis: string | null, source: Source): void {
        entry.pass?.abort();
        entry.pass = null;
        entry.want = basis;
        entry.backup = source.backup ?? entry.backup;
        if (source.priceBasis === undefined || source.priceBasis === basis) {
            settle(entry, basis, source.drawings);
            deliver(entry);
            return;
        }
        if (entry.state !== 'loading') for (const sink of entry.sinks) sink.state('loading');
        entry.state = 'loading';
        const pass = new AbortController();
        entry.pass = pass;
        deps.fetchAdjustments(entry.symbol, source.priceBasis, pass.signal)
            .then((result) => {
                if (entry.pass !== pass) return;
                // Tính trước khi xoá lượt: đoạn hỏng ném lỗi thì vẫn rơi vào nhánh `failed`.
                const drawings = rebaseDrawings(source.drawings, toSegments(result.items));
                entry.pass = null;
                settle(entry, result.basis, drawings);
                write(entry);
                deliver(entry);
            })
            .catch(() => {
                if (entry.pass !== pass) return;
                entry.pass = null;
                entry.state = 'failed';
                for (const sink of entry.sinks) sink.state('failed');
                notify('drawing.rebaseFailed');
            });
    }

    function drop(entry: Entry): void {
        entry.pass?.abort();
        entry.pass = null;
        if (entries.get(entry.symbol) === entry) entries.delete(entry.symbol);
    }

    function onStorage(event: Event): void {
        const { key, newValue } = event as StorageEvent;
        if (!key?.startsWith(KEY_PREFIX)) return;
        const entry = entries.get(key.slice(KEY_PREFIX.length));
        if (!entry) return;
        // Không còn ô nào xem: bỏ mục, lần gắn sau đọc lại khoá.
        if (entry.sinks.size === 0) return drop(entry);
        load(
            entry,
            entry.state === 'ready' ? entry.basis : entry.want,
            parse(entry.symbol, newValue),
        );
    }
    target?.addEventListener('storage', onStorage);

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
                    sinks: new Set(),
                    pass: null,
                };
                entries.set(symbol, entry);
                load(entry, basis, readStored(symbol));
            } else if (entry.state === 'ready') {
                // Basis khác thì tính lại cả mục từ bản trong bộ nhớ.
                if (entry.basis !== basis)
                    load(entry, basis, {
                        priceBasis: entry.basis,
                        drawings: entry.drawings,
                        backup: null,
                    });
            } else if (entry.state === 'failed' || entry.want !== basis) {
                // Hỏng thì thử lại từ khoá; đang tải cho basis khác thì tải lại cho basis này.
                load(entry, basis, readStored(symbol));
            }
            // Đang tải đúng basis này thì ô mới chờ cùng lượt. Thêm ô sau `load` để nó không nhận
            // `loading` hai lần.
            entry.sinks.add(sink);
            if (entry.state === 'ready') {
                sink.apply(entry.drawings);
                sink.state('ready');
            }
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
            for (const sink of entry.sinks) if (sink !== from) sink.apply(stored);
        },

        dispose() {
            target?.removeEventListener('storage', onStorage);
            for (const entry of entries.values()) entry.pass?.abort();
            entries.clear();
        },
    };
}
