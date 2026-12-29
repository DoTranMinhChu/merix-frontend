/**
 * Host thật của chỉ báo do người dùng viết: nạp bản nháp hay phiên bản thư viện, chạy trong hộp cát.
 * Nạp chậm: chỉ `import()` file này, vì nó kéo theo client thư viện và phần quản lý worker.
 */
import { positionAt } from '@merix/formula';
import * as library from '../../library/client';
import type { BundleVersion } from '../../library/types';
import { getDraft, onDraftsChange } from '../indicators/drafts';
import { toColumns } from './columns';
import type { EngineReply, EngineRequest } from './engine';
import { createFormulaHost, spawnFormulaWorker, type FormulaHost } from './host';
import {
    PREVIEW_ID,
    type Checked,
    type DebugStep,
    type Described,
    type Failure,
    type ProgramBundle,
    type Ran,
    type UserDefId,
    type UserInfo,
    type Workbench,
} from './protocol';
import { cleanText, MAX_TITLE } from './sanitise';

type Ready = Extract<UserInfo, { state: 'ready' }>;
type About = Pick<Ready, 'name' | 'origin' | 'newer'>;
interface Linked {
    readonly ok: true;
    readonly bundle: ProgramBundle;
}
type Built = (Linked & { readonly described: Described }) | Failure;

interface Entry {
    info: UserInfo;
    /** Chương trình của `info` khi `ready`. */
    bundle: ProgramBundle | null;
    /** Mã nguồn của lần nạp gần nhất, có thể mới hơn `bundle`; `null` với phiên bản thư viện. */
    source: string | null;
    /** Lần nạp gần nhất dừng vì mạng: tự thử lại khi có mạng. */
    offline: boolean;
    /** Tăng mỗi lần nạp: kết quả của lần cũ về trễ thì bỏ. */
    turn: number;
}

const DRAFT = 'custom:';
const failure = (reason: Failure['reason'], more?: Partial<Failure>): Failure => ({
    ok: false,
    reason,
    diagnostics: [],
    ...more,
});
/** Chỉ khi có lỗi lập trình hay câu trả lời sai dạng; không để chỉ báo "đang tải" mãi. */
const crashed = () => failure('crashed');
const nameOf = (raw: string) => cleanText(raw, MAX_TITLE) || null;

/** `null`: có phiên bản không kèm mã (công thức ẩn), nên không chạy được ở trình duyệt. */
function sourcesOf(versions: readonly BundleVersion[]): ProgramBundle['library'] | null {
    const sources = versions.flatMap(({ versionId, source, imports }) =>
        typeof source === 'string' ? [{ versionId, source, imports }] : [],
    );
    return sources.length === versions.length ? sources : null;
}

export function createUserHost(deps: {
    storage: Storage | null;
    api?: Pick<typeof library, 'bundleById' | 'bundleByRefs'>;
    spawn?: () => Worker;
}): Workbench {
    const { storage, api = library, spawn = spawnFormulaWorker } = deps;
    const chart = createFormulaHost(spawn);
    /** Worker riêng của trình soạn: mã đang gõ dở có treo cũng không chặn biểu đồ. */
    const editor = createFormulaHost(spawn);
    const entries = new Map<UserDefId, Entry>();
    const listeners = new Set<(defId: UserDefId) => void>();
    let disposed = false;
    let revs = 0;
    let keys = 0;
    let checks = 0;
    let debugTurn = 0;
    /** Worker đang giữ một phiên gỡ lỗi, hay sắp giữ. */
    let debugging = false;

    const tell = (defId: UserDefId) => {
        for (const listener of listeners) listener(defId);
    };
    const ask = <T extends EngineReply>(host: FormulaHost, request: EngineRequest, slot?: string) =>
        host.call(request, slot) as Promise<T | Failure>;
    /** Mỗi gói một khoá mới: hai nội dung khác nhau không bao giờ trùng khoá. */
    const newKey = () => `p${++keys}`;

    /** Kiểm một công thức rồi nạp mọi import của nó. */
    async function linkSource(
        host: FormulaHost,
        source: string,
        slot?: string,
    ): Promise<Linked | Failure> {
        const checked = await ask<Checked>(host, { kind: 'check', source }, slot);
        if (!checked.ok) return checked;
        if (!checked.valid) return failure('compile', { diagnostics: checked.diagnostics });
        const last = checked.imports.at(-1);
        const bundle = { key: newKey(), source, imports: [], library: [] };
        if (last === undefined) return { ok: true, bundle };

        const wanted = checked.imports.map(({ alias, slug, version }) => ({
            alias,
            ref: `${slug}@${version}`,
        }));
        const res = await api.bundleByRefs([...new Set(wanted.map(({ ref }) => ref))]);
        if (!res.ok) {
            if (res.code !== 'IMPORT_TOO_LARGE') return failure('offline');
            // Cùng lỗi mà engine báo khi các import cộng lại quá nặng (`editor/diagnostics.ts`).
            const diagnostic = {
                code: 'FL2004',
                severity: 'error',
                message: 'The imports are too large together.',
                name: last.alias,
                start: positionAt(source, last.start),
                end: positionAt(source, last.end),
            } as const;
            return failure('compile', { diagnostics: [diagnostic] });
        }
        const { roots, versions, problems } = res.data;
        if (problems.length > 0) {
            const removed = problems.some(({ code }) => code === 'INDICATOR_REMOVED');
            return failure(removed ? 'removed' : 'compile', { problems });
        }
        const sources = sourcesOf(versions);
        if (sources === null) return failure('unsupported');
        const ids = new Map(roots.map(({ ref, versionId }) => [ref, versionId]));
        // Import mà câu trả lời bỏ sót thì engine báo ở đúng dòng import.
        const imports = wanted.flatMap(({ alias, ref }) => {
            const versionId = ids.get(ref);
            return versionId === undefined ? [] : [{ alias, versionId }];
        });
        return { ok: true, bundle: { ...bundle, imports, library: sources } };
    }

    async function describe(
        host: FormulaHost,
        linked: Linked | Failure,
        slot?: string,
    ): Promise<Built> {
        if (!linked.ok) return linked;
        const { bundle } = linked;
        const described = await ask<Described>(host, { kind: 'describe', bundle }, slot);
        return described.ok ? { ok: true, bundle, described } : described;
    }

    async function fromLibrary(versionId: number): Promise<{ built: Built; about?: About }> {
        const res = await api.bundleById(versionId);
        if (!res.ok) {
            // `offline` là mọi lỗi thử lại được, kể cả phiên đã hết hay đã sang tài khoản khác.
            const reason =
                res.code === 'INDICATOR_REMOVED'
                    ? 'removed'
                    : res.code === 'INDICATOR_NOT_FOUND'
                      ? 'missing'
                      : 'offline';
            return { built: failure(reason) };
        }
        const { versions } = res.data;
        const root = versions.find((each) => each.versionId === versionId);
        if (root === undefined) return { built: failure('offline') };
        const { slug, version, latest } = root;
        const about = {
            name: nameOf(root.name),
            origin: { slug, version, author: root.author.handle },
            newer: latest.versionId === versionId ? null : latest,
        };
        const sources = sourcesOf(versions);
        if (sources === null || root.source === null)
            return { built: failure('unsupported'), about };
        const { source, imports } = root;
        const bundle = { key: newKey(), source, imports, library: sources };
        return { built: await describe(chart, { ok: true, bundle }), about };
    }

    /** Ghi kết quả của một lần nạp rồi báo. */
    function settle(defId: UserDefId, entry: Entry, built: Built, about?: About): void {
        const { name, origin, newer } = about ?? { ...entry.info, origin: null, newer: null };
        const rev = ++revs;
        if (built.ok) {
            const { overlay, inputs, sample } = built.described;
            entry.bundle = built.bundle;
            entry.info = {
                state: 'ready',
                rev,
                name,
                overlay,
                inputs,
                sample,
                origin,
                newer,
            };
        } else {
            entry.bundle = null;
            entry.info = { state: 'failed', rev, name, reason: built.reason };
        }
        tell(defId);
    }

    /** Lỗi của một lần nạp, và nó có phải do mạng không. */
    function checkedFailure(entry: Entry, built: Built): Built {
        // File worker cũng tải qua mạng: không tải được khi mất mạng thì công thức không có lỗi gì.
        const cut = !built.ok && built.reason === 'crashed' && navigator.onLine === false;
        const out = cut ? failure('offline') : built;
        entry.offline = !out.ok && out.reason === 'offline';
        return out;
    }

    function load(defId: UserDefId, entry: Entry): void {
        const turn = ++entry.turn;
        const { source } = entry;
        const loading: Promise<{ built: Built; about?: About }> =
            source === null
                ? fromLibrary(Number(defId.slice('lib:'.length)))
                : linkSource(chart, source)
                      .then((linked) => describe(chart, linked))
                      .then((built) => ({ built }));
        void loading
            .catch(() => ({ built: crashed(), about: undefined }))
            .then(({ built, about }) => {
                if (disposed || entry.turn !== turn) return;
                settle(defId, entry, checkedFailure(entry, built), about);
            });
    }

    /** Nạp từ đầu. Không báo: `info` cũng gọi hàm này. */
    function begin(defId: UserDefId, entry: Entry): void {
        const rev = ++revs;
        entry.bundle = null;
        entry.offline = false;
        let { name } = entry.info;
        if (defId.startsWith(DRAFT)) {
            const draft = getDraft(defId.slice(DRAFT.length), storage);
            entry.source = draft?.source ?? null;
            if (draft === null) {
                entry.turn += 1;
                entry.info = { state: 'failed', rev, name, reason: 'missing' };
                return;
            }
            name = nameOf(draft.name);
        }
        entry.info = { state: 'loading', rev, name };
        load(defId, entry);
    }

    function open(defId: UserDefId): Entry {
        const known = entries.get(defId);
        if (known !== undefined) return known;
        const entry: Entry = {
            info: { state: 'loading', rev: 0, name: null },
            bundle: null,
            source: null,
            offline: false,
            turn: 0,
        };
        entries.set(defId, entry);
        if (defId !== PREVIEW_ID && !disposed) begin(defId, entry);
        return entry;
    }

    function draftChanged(id: string): void {
        const defId: UserDefId = `${DRAFT}${id}`;
        const entry = entries.get(defId);
        if (entry === undefined || defId === PREVIEW_ID) return;
        const draft = getDraft(id, storage);
        if (draft === null || entry.source === null) {
            // Vẫn không có thì không có gì mới để báo.
            if (draft === null && entry.source === null) return;
            begin(defId, entry);
            return tell(defId);
        }
        const name = nameOf(draft.name);
        const renamed = name !== entry.info.name;
        if (renamed) entry.info = { ...entry.info, name };
        if (draft.source !== entry.source) {
            entry.source = draft.source;
            // Đường cũ ở lại tới khi bản mới sẵn sàng, kẻo mỗi lần lưu là một lần chớp.
            if (entry.info.state === 'ready') load(defId, entry);
            else {
                begin(defId, entry);
                return tell(defId);
            }
        }
        if (renamed) tell(defId);
    }

    async function setPreview(source: string): Promise<Described | Failure> {
        const entry = open(PREVIEW_ID);
        entry.source = source;
        const turn = ++entry.turn;
        const slot = 'preview';
        const built = await linkSource(editor, source, slot)
            .then((linked) => describe(editor, linked, slot))
            .catch(crashed);
        if (disposed || entry.turn !== turn) return failure('superseded');
        const out = checkedFailure(entry, built);
        // Mã đang gõ dở thì giữ bản chạy được gần nhất.
        if (out.ok || entry.info.state !== 'ready') {
            const name = out.ok ? out.described.title : null;
            settle(PREVIEW_ID, entry, out, { name, origin: null, newer: null });
        }
        return out.ok ? out.described : out;
    }

    function retry(defId: UserDefId): void {
        const entry = open(defId);
        const { info, bundle } = entry;
        if (info.state === 'ready' && bundle !== null) {
            // Chỉ lần chạy hỏng: khoá mới để hộp cát không từ chối nó như chương trình đã hỏng.
            entry.bundle = { ...bundle, key: newKey() };
            entry.info = { ...info, rev: ++revs };
        } else if (defId === PREVIEW_ID) {
            if (entry.source !== null) void setPreview(entry.source);
            return;
        } else begin(defId, entry);
        tell(defId);
    }

    /** Có mạng lại, hay người đọc quay lại thẻ (có thể vừa đăng nhập ở thẻ khác). */
    function recover(): void {
        for (const [defId, entry] of entries) {
            if (!entry.offline) continue;
            if (defId === PREVIEW_ID) void setPreview(entry.source!);
            else retry(defId);
        }
    }
    function seen(): void {
        if (document.visibilityState !== 'visible') return;
        // Thẻ bị đóng băng thì không nghe được lần ghi của thẻ khác.
        for (const defId of entries.keys())
            if (defId.startsWith(DRAFT)) draftChanged(defId.slice(DRAFT.length));
        recover();
    }
    const offDrafts = onDraftsChange(draftChanged);
    window.addEventListener('online', recover);
    document.addEventListener('visibilitychange', seen);

    function debugStop(): void {
        debugTurn += 1;
        if (!debugging) return;
        debugging = false;
        void editor.call({ kind: 'debugStop' });
    }

    return {
        info: (defId) => open(defId).info,
        async run(defId, params, bars, slot) {
            const { info, bundle } = open(defId);
            if (info.state === 'failed') return failure(info.reason);
            // Đang nạp: nạp xong thì `onChange` báo, và người gọi chạy lại.
            if (bundle === null) return failure('superseded');
            const columns = toColumns(bars);
            return ask<Ran>(
                defId === PREVIEW_ID ? editor : chart,
                { kind: 'run', bundle, params: { ...params }, bars: columns },
                // Tiền tố: không đụng `check` và `preview` của chính file này.
                slot === undefined ? undefined : `run ${slot}`,
            );
        },
        retry,
        onChange(cb) {
            listeners.add(cb);
            return () => void listeners.delete(cb);
        },
        async check(source) {
            const turn = ++checks;
            const out = await ask<Checked>(editor, { kind: 'check', source }, 'check');
            return turn === checks ? out : failure('superseded');
        },
        setPreview,
        async debugStart(source, params, bars) {
            debugStop();
            const turn = debugTurn;
            const preview = entries.get(PREVIEW_ID)?.bundle;
            const linked =
                preview?.source === source
                    ? ({ ok: true, bundle: preview } as const)
                    : await linkSource(editor, source).catch(crashed);
            if (turn !== debugTurn) return failure('superseded');
            if (!linked.ok) return linked;
            debugging = true;
            const out = await ask<DebugStep>(editor, {
                kind: 'debugStart',
                bundle: linked.bundle,
                params: { ...params },
                bars: toColumns(bars),
            });
            if (turn !== debugTurn) return failure('superseded');
            if ('ok' in out) debugging = false;
            return out;
        },
        async debugStep(to, barIndex) {
            if (!debugging) return failure('missing');
            const turn = debugTurn;
            const out = await ask<DebugStep>(editor, { kind: 'debugStep', to, barIndex });
            // Lỗi ở một bước nghĩa là worker đã mất phiên.
            if ('ok' in out && turn === debugTurn) debugging = false;
            return out;
        },
        debugStop,
        dispose() {
            disposed = true;
            offDrafts();
            window.removeEventListener('online', recover);
            document.removeEventListener('visibilitychange', seen);
            listeners.clear();
            chart.dispose();
            editor.dispose();
        },
    };
}
