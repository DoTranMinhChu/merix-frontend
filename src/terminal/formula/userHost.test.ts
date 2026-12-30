// @vitest-environment happy-dom
import { rulesFor } from '@merix/analysis';
import type { Bar } from '@merix/chart';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibResult } from '../../library/client';
import type { BundleVersion, IndicatorBundle, RunInput, RunResult } from '../../library/types';
import { deleteDraft, DRAFT_PREFIX, newDraft, saveDraft, type Draft } from '../indicators/drafts';
import { output, plot } from '../indicators/fakeUserHost';
import { builtinById } from '../indicators/registry';
import { answer, createEngine, type EngineReply } from './engine';
import type { FromWorker, ToWorker } from './host';
import {
    PREVIEW_ID,
    type BarsRef,
    type Ran,
    type TestJob,
    type UserDefId,
    type Workbench,
} from './protocol';
import { createUserHost } from './userHost';

/** Worker thật thu gọn: engine chạy thẳng trong test, trả lời ở lượt sau. */
class EngineWorker {
    onmessage: ((event: { data: FromWorker }) => void) | null = null;
    onerror = null;
    onmessageerror = null;
    readonly got: ToWorker[] = [];
    private readonly engine = createEngine();
    constructor() {
        queueMicrotask(() => this.onmessage?.({ data: 'ready' }));
    }
    postMessage(message: ToWorker) {
        const { id, request } = structuredClone(message);
        this.got.push(message);
        void Promise.resolve(intercept?.(message)).then((other) => {
            const reply = other ?? answer(this.engine, request);
            this.onmessage?.({ data: { id, reply, held: this.engine.held() } });
        });
    }
    terminate() {}
    kinds = () => this.got.map(({ request }) => request.kind);
}

const SMA = 'indicator("S")\ninput n = int(2)\nplot(sma(close, n))';
const PLAIN = 'indicator("P", overlay = true)\nplot(close)';
const importing = (...refs: string[]) =>
    `indicator("I")\n${refs.map((ref, i) => `import ${ref} as l${i}\n`).join('')}` +
    `plot(${refs.map((_, i) => `l${i}()`).join(' + ')})`;
const BARS: Bar[] = [1, 2, 3, 4].map((close, i) => ({
    time: i * 86_400_000,
    open: close,
    high: close,
    low: close,
    close,
    volume: 1_000,
    isClosed: true,
}));

const version = (versionId: number, over: Partial<BundleVersion> = {}): BundleVersion => ({
    versionId,
    slug: `lib_${versionId}`,
    name: `Library ${versionId}`,
    version: '1.0.0',
    author: { handle: 'an', displayName: 'An' },
    visibility: 'OPEN',
    source: SMA,
    runsOnServer: false,
    signals: [],
    overlay: false,
    inputs: [],
    imports: [],
    latest: { versionId, version: '1.0.0' },
    derivedFrom: null,
    ...over,
});
const bundle = (over: Partial<IndicatorBundle>): LibResult<IndicatorBundle> => ({
    ok: true,
    data: { roots: [], versions: [], problems: [], ...over },
});
const byId = (root: BundleVersion, ...rest: BundleVersion[]) =>
    bundle({
        roots: [{ ref: String(root.versionId), versionId: root.versionId }],
        versions: [root, ...rest],
    });
const refused = (code: string, status = 404): LibResult<never> => ({ ok: false, status, code });
const OFFLINE = refused('NETWORK', 0);

/** Bản ẩn mã, đúng như bundle trả về. */
const HIDDEN = {
    visibility: 'PROTECTED',
    source: null,
    runsOnServer: true,
    inputs: [{ name: 'n', type: { kind: 'int' }, defaultValue: 5, title: 'Length', min: 1 }],
} as const satisfies Partial<BundleVersion>;
const REF: BarsRef = {
    symbol: 'FPT',
    timeframe: '1D',
    lastSession: '1970-01-04',
    priceBasis: null,
    plain: true,
};
/** Máy chủ giả: một đường toàn số 9 trên `BARS`, hay chỉ cấu trúc của nó. */
const served = ({ window }: RunInput): LibResult<RunResult> => ({
    ok: true,
    data: {
        times: window ? BARS.map((bar) => bar.time) : [],
        causal: true,
        output: output({ plots: [plot('Secret', window ? [9, 9, 9, 9] : [null])] }),
    },
});

/** Môi trường test không có `localStorage`. */
function memoryStorage(): Storage {
    const data = new Map<string, string>();
    return {
        getItem: (key) => data.get(key) ?? null,
        setItem: (key, value) => void data.set(key, value),
        removeItem: (key) => void data.delete(key),
        clear: () => data.clear(),
        key: (at) => [...data.keys()][at] ?? null,
        get length() {
            return data.size;
        },
    };
}

let storage: Storage;
let workers: EngineWorker[];
/** Thay câu trả lời của worker cho một yêu cầu; `undefined` thì engine trả lời. */
let intercept:
    ((message: ToWorker) => Promise<EngineReply | undefined> | EngineReply | undefined) | null;
let host: Workbench;
const api = {
    bundleById: vi.fn<(id: number) => Promise<LibResult<IndicatorBundle>>>(),
    bundleByRefs: vi.fn<(refs: readonly string[]) => Promise<LibResult<IndicatorBundle>>>(),
    runVersion: vi.fn<(id: number, input: RunInput) => Promise<LibResult<RunResult>>>(),
    runDraft: vi.fn<(input: RunInput & { source: string }) => Promise<LibResult<RunResult>>>(),
};
const changed = vi.fn<(id: UserDefId) => void>();
/** Biểu đồ còn vẽ các chỉ báo: như `layer.ts`, nó đọc lại `info` ngay khi được báo. */
let onChart: boolean;

const draftOf = (source: string, over: Partial<Draft> = {}): Draft => ({
    ...newDraft({ name: 'My line', source }),
    ...over,
});
const idOf = (draft: Draft): UserDefId => `custom:${draft.id}`;
function saved(source: string, over?: Partial<Draft>): Draft {
    const draft = draftOf(source, over);
    expect(saveDraft(draft, storage)).toBe('saved');
    return draft;
}
const reach = (id: UserDefId, state: string) =>
    vi.waitFor(() => expect(host.info(id).state).toBe(state), { interval: 1 });
const readyOf = async (id: UserDefId) => {
    await reach(id, 'ready');
    const info = host.info(id);
    if (info.state !== 'ready') throw new Error('not ready');
    return info;
};
const settle = () => new Promise((done) => setTimeout(done, 5));
const lastOf = async (run: Promise<unknown>) => ((await run) as Ran).output.plots[0]!.values.at(-1);

beforeEach(() => {
    storage = memoryStorage();
    workers = [];
    intercept = null;
    changed.mockReset();
    api.bundleById.mockReset().mockResolvedValue(OFFLINE);
    api.bundleByRefs.mockReset().mockResolvedValue(OFFLINE);
    api.runVersion.mockReset().mockImplementation(async (_id, input) => served(input));
    api.runDraft.mockReset().mockImplementation(async (input) => served(input));
    onChart = true;
    openHost(api);
});
/** Không đưa `library` thì host dùng client thật. */
function openHost(library?: typeof api) {
    host = createUserHost({
        storage,
        ...(library && { api: library }),
        spawn: () => {
            const worker = new EngineWorker();
            workers.push(worker);
            return worker as unknown as Worker;
        },
    });
    host.onChange((id) => {
        changed(id);
        if (onChart) host.info(id);
    });
}
afterEach(() => {
    host.dispose();
    vi.unstubAllGlobals();
});

describe('drafts', () => {
    it('loads a draft on first sight and never notifies from inside info()', async () => {
        const id = idOf(saved(PLAIN));
        const gone: UserDefId = 'custom:00000000-0000-4000-8000-000000000000';
        expect(host.info(id)).toMatchObject({ state: 'loading', name: 'My line' });
        expect(host.info(gone)).toMatchObject({ state: 'failed', reason: 'missing' });
        expect(changed).not.toHaveBeenCalled();
        expect(await readyOf(id)).toMatchObject({
            name: 'My line',
            overlay: true,
            inputs: [],
            origin: null,
            newer: null,
            sample: { plots: [{}] },
        });
        expect(changed.mock.calls).toEqual([[id]]);
        expect(api.bundleByRefs).not.toHaveBeenCalled();
    });

    it('a draft with imports resolves them once', async () => {
        const id = idOf(saved(importing('lib_1@1.0.0', 'lib_2@1.0.0', 'lib_1@1.0.0')));
        api.bundleByRefs.mockResolvedValue(
            bundle({
                roots: [
                    { ref: 'lib_1@1.0.0', versionId: 1 },
                    { ref: 'lib_2@1.0.0', versionId: 2 },
                ],
                versions: [
                    version(1, { source: PLAIN }),
                    version(2, {
                        source: importing('lib_3@1.0.0'),
                        imports: [{ alias: 'l0', versionId: 3 }],
                    }),
                    version(3, { source: PLAIN }),
                ],
            }),
        );
        host.info(id);
        await readyOf(id);
        expect(api.bundleByRefs.mock.calls).toEqual([[['lib_1@1.0.0', 'lib_2@1.0.0']]]);
        expect(await lastOf(host.run(id, {}, BARS))).toBe(12);
        expect(api.bundleByRefs).toHaveBeenCalledTimes(1);
    });

    it('saving a draft bumps rev and notifies, keeping the old line until the new one is ready', async () => {
        const draft = saved(PLAIN);
        const id = idOf(draft);
        const { rev } = await readyOf(id);
        changed.mockClear();
        saveDraft({ ...draft, source: 'indicator("P")\nplot(close * 2)' }, storage);
        expect(host.info(id)).toMatchObject({ state: 'ready', rev });
        await vi.waitFor(() => expect(host.info(id).rev).toBeGreaterThan(rev));
        // Lần đầu, `rev` còn cũ, chỉ để hỏi xem biểu đồ nào còn dùng.
        expect(changed.mock.calls).toEqual([[id], [id]]);
        expect(await lastOf(host.run(id, {}, BARS))).toBe(8);
    });

    it('a draft that left every chart is not loaded again when it is saved', async () => {
        const draft = saved(PLAIN);
        const id = idOf(draft);
        await readyOf(id);
        const asked = workers[0]!.got.length;
        onChart = false;
        saveDraft({ ...draft, source: SMA }, storage);
        await settle();
        expect(workers[0]!.got).toHaveLength(asked);
        // Đặt lại lên biểu đồ thì có bản mới nhất.
        expect(host.info(id).state).toBe('loading');
        expect((await readyOf(id)).inputs).toMatchObject([{ name: 'n' }]);
    });

    it('retry while a saved text is still loading loads that text, not the old formula', async () => {
        const draft = saved(PLAIN);
        const id = idOf(draft);
        await readyOf(id);
        api.bundleByRefs.mockReturnValue(new Promise(() => {}));
        saveDraft({ ...draft, source: importing('lib_1@1.0.0') }, storage);
        await vi.waitFor(() => expect(api.bundleByRefs).toHaveBeenCalledTimes(1));
        host.retry(id);
        expect(host.info(id).state).toBe('loading');
        await vi.waitFor(() => expect(api.bundleByRefs).toHaveBeenCalledTimes(2));
    });

    it('says what a draft is based on, cleaned and cut like a name', async () => {
        const dirty = `\u202ea${'b'.repeat(100)}`;
        const from = { versionId: 3, slug: 'rsi', version: dirty, name: dirty, author: dirty };
        const draft = saved(PLAIN, { derivedFrom: from });
        const clean = `a${'b'.repeat(59)}`;
        const basedOn = { name: clean, version: clean, author: clean };
        expect((await readyOf(idOf(draft))).basedOn).toEqual(basedOn);
        const { rev } = host.info(idOf(draft));
        saveDraft({ ...draft, source: SMA }, storage);
        await vi.waitFor(() => expect(host.info(idOf(draft)).rev).toBeGreaterThan(rev));
        expect((await readyOf(idOf(draft))).basedOn).toEqual(basedOn);
        expect((await readyOf(idOf(saved(PLAIN)))).basedOn).toBeNull();
    });

    it('saving a formula that is broken says so', async () => {
        const draft = saved(PLAIN);
        const { rev } = await readyOf(idOf(draft));
        saveDraft({ ...draft, source: 'indicator("P")\nplot(nope)' }, storage);
        await reach(idOf(draft), 'failed');
        expect(host.info(idOf(draft))).toMatchObject({ reason: 'compile', name: 'My line' });
        expect(host.info(idOf(draft)).rev).toBeGreaterThan(rev);
    });

    it('a new name is shown without running the formula again', async () => {
        const draft = saved(PLAIN);
        const { rev } = await readyOf(idOf(draft));
        const asked = workers[0]!.got.length;
        changed.mockClear();
        saveDraft({ ...draft, name: 'Đường mới', params: { n: 3 } }, storage);
        expect(host.info(idOf(draft))).toMatchObject({ state: 'ready', rev, name: 'Đường mới' });
        expect(changed).toHaveBeenCalledTimes(1);
        await settle();
        expect(workers[0]!.got).toHaveLength(asked);
    });

    it('follows a draft edited in another tab', async () => {
        const draft = saved(PLAIN);
        const { rev } = await readyOf(idOf(draft));
        const key = DRAFT_PREFIX + draft.id;
        storage.setItem(key, JSON.stringify({ ...draft, source: SMA }));
        window.dispatchEvent(new StorageEvent('storage', { key }));
        await vi.waitFor(() => expect(host.info(idOf(draft)).rev).toBeGreaterThan(rev));
        expect((await readyOf(idOf(draft))).inputs).toMatchObject([{ name: 'n' }]);
    });

    it('catches up with a draft that changed while the page was frozen', async () => {
        const draft = saved(PLAIN);
        const { rev } = await readyOf(idOf(draft));
        storage.setItem(DRAFT_PREFIX + draft.id, JSON.stringify({ ...draft, source: SMA }));
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.waitFor(() => expect(host.info(idOf(draft)).rev).toBeGreaterThan(rev));
    });

    it('a draft deleted while its indicator is on the chart is missing at once, and may come back', async () => {
        const draft = saved(PLAIN);
        const id = idOf(draft);
        await readyOf(id);
        changed.mockClear();
        deleteDraft(draft.id, storage);
        expect(host.info(id)).toMatchObject({
            state: 'failed',
            reason: 'missing',
            name: 'My line',
        });
        expect(changed.mock.calls).toEqual([[id]]);
        expect(await host.run(id, {}, BARS)).toMatchObject({ ok: false, reason: 'missing' });
        saveDraft(draft, storage);
        await readyOf(id);
    });

    it('a slow answer for an older text never replaces the newer one', async () => {
        const draft = saved(importing('lib_1@1.0.0'));
        const id = idOf(draft);
        let reply!: (value: LibResult<IndicatorBundle>) => void;
        api.bundleByRefs.mockReturnValue(new Promise((done) => (reply = done)));
        host.info(id);
        await vi.waitFor(() => expect(api.bundleByRefs).toHaveBeenCalled());
        saveDraft({ ...draft, source: PLAIN }, storage);
        const { rev } = await readyOf(id);
        reply(bundle({ problems: [{ ref: 'lib_1@1.0.0', code: 'INDICATOR_REMOVED' }] }));
        await settle();
        expect(host.info(id)).toMatchObject({ state: 'ready', rev });
    });

    it('two indicators with the same draft share one program and both get their lines', async () => {
        const id = idOf(saved(SMA));
        await readyOf(id);
        const [two, three] = await Promise.all([
            lastOf(host.run(id, { n: 2 }, BARS, '1:a')),
            lastOf(host.run(id, { n: 3 }, BARS, '1:b')),
        ]);
        expect([two, three]).toEqual([3.5, 3]);
        expect(workers).toHaveLength(1);
        expect(workers[0]!.kinds()).toEqual(['check', 'describe', 'run', 'run']);
    });

    it('cuts and cleans a name', async () => {
        const id = idOf(saved(PLAIN, { name: `\u202e${'😀'.repeat(59)}` }));
        expect((await readyOf(id)).name).toBe('😀'.repeat(59));
        api.bundleById.mockResolvedValue(byId(version(5, { name: `a\u200b${'😀'.repeat(200)}` })));
        expect((await readyOf('lib:5')).name).toBe(`a${'😀'.repeat(59)}`);
    });
});

describe('library versions', () => {
    it('loads a bundle once however many cells use it', async () => {
        api.bundleById.mockResolvedValue(byId(version(7)));
        host.info('lib:7');
        host.info('lib:7');
        expect(await readyOf('lib:7')).toMatchObject({
            name: 'Library 7',
            origin: { slug: 'lib_7', version: '1.0.0', author: 'an' },
            newer: null,
        });
        await Promise.all([host.run('lib:7', {}, BARS, '1:a'), host.run('lib:7', {}, BARS, '2:a')]);
        expect(api.bundleById.mock.calls).toEqual([[7]]);
    });

    it('a newer version is reported, not applied', async () => {
        api.bundleById.mockResolvedValue(
            byId(version(7, { latest: { versionId: 9, version: '2.0.0' } })),
        );
        expect(await readyOf('lib:7')).toMatchObject({
            newer: { versionId: 9, version: '2.0.0' },
            origin: { version: '1.0.0' },
        });
        expect(await lastOf(host.run('lib:7', {}, BARS))).toBe(3.5);
    });

    it.each([
        ['INDICATOR_REMOVED', 404, 'removed'],
        ['INDICATOR_NOT_FOUND', 404, 'missing'],
        ['NETWORK', 0, 'offline'],
        ['BAD_GATEWAY', 503, 'offline'],
        ['RATE_LIMITED', 429, 'offline'],
        ['UNKNOWN', 408, 'offline'],
        ['UNAUTHORIZED', 401, 'offline'],
        ['ACCOUNT_MISMATCH', 401, 'offline'],
    ])('removed, missing and offline are told apart: %s', async (code, status, reason) => {
        api.bundleById.mockResolvedValue(refused(code, status));
        await reach('lib:7', 'failed');
        expect(host.info('lib:7')).toMatchObject({ reason });
        expect(await host.run('lib:7', {}, BARS)).toMatchObject({ ok: false, reason });
    });

    it('cuts and cleans where a version comes from', async () => {
        const dirty = `\u202ea${'b'.repeat(100)}`;
        const author = { handle: dirty, displayName: 'An' };
        const base = { versionId: 3, slug: 'rsi', name: dirty, version: dirty, author };
        const latest = { versionId: 9, version: dirty };
        const derivedFrom = { ...base, authorLocked: false, state: 'LISTED' } as const;
        api.bundleById.mockResolvedValue(
            byId(version(7, { slug: dirty, version: dirty, author, latest, derivedFrom })),
        );
        const clean = `a${'b'.repeat(59)}`;
        expect(await readyOf('lib:7')).toMatchObject({
            origin: { slug: clean, version: clean, author: clean },
            basedOn: { name: clean, version: clean, author: clean },
            newer: { versionId: 9, version: clean },
        });
    });

    it('a version based on a removed one is based on nothing', async () => {
        const author = { handle: 'an', displayName: 'An' };
        const gone = { versionId: 3, slug: '', name: '', version: '1.0.0', author } as const;
        api.bundleById.mockResolvedValue(
            byId(version(7, { derivedFrom: { ...gone, authorLocked: false, state: 'REMOVED' } })),
        );
        expect((await readyOf('lib:7')).basedOn).toBeNull();
        api.bundleById.mockResolvedValue(byId(version(8)));
        expect((await readyOf('lib:8')).basedOn).toBeNull();
    });

    it('an answer without the version asked for is a failure, not an endless wait', async () => {
        api.bundleById.mockResolvedValue(bundle({ versions: [version(1)] }));
        await reach('lib:7', 'failed');
        api.bundleById.mockResolvedValue({ ok: true, data: { versions: [version(8)] } } as never);
        await readyOf('lib:8');
    });
});

describe('formulas the browser may not hold', () => {
    const CALLS_HIDDEN = importing('lib_7@1.0.0');
    const answersHidden = () =>
        api.bundleByRefs.mockResolvedValue(
            bundle({
                roots: [{ ref: 'lib_7@1.0.0', versionId: 7 }],
                versions: [version(7, HIDDEN)],
            }),
        );

    it('a hidden version is never compiled here', async () => {
        api.bundleById.mockResolvedValue(byId(version(7, HIDDEN)));
        expect(await readyOf('lib:7')).toMatchObject({
            name: 'Library 7',
            server: true,
            hidden: true,
            overlay: false,
            inputs: [{ name: 'n', defaultValue: 5, title: 'Length', min: 1 }],
            sample: { plots: [{ title: 'Secret' }] },
            origin: { slug: 'lib_7' },
        });
        expect(await lastOf(host.run('lib:7', { n: 3 }, BARS, '1:a', REF))).toBe(9);
        expect(api.runVersion.mock.calls.map(([id, { params }]) => [id, params])).toEqual([
            [7, {}],
            [7, { n: 3 }],
        ]);
        expect(workers).toHaveLength(0);
    });

    it('an open version that calls a hidden one goes to the server', async () => {
        const imports = [{ alias: 'l0', versionId: 7 }];
        const caller = version(8, { source: CALLS_HIDDEN, runsOnServer: true, imports });
        api.bundleById.mockResolvedValue(byId(caller, version(7, HIDDEN)));
        expect(await readyOf('lib:8')).toMatchObject({ server: true, hidden: false });
        expect(await lastOf(host.run('lib:8', {}, BARS, '1:a', REF))).toBe(9);
        // Máy chủ nói phải tính ở đó thì theo, kể cả khi mọi mã trong gói đều đọc được.
        api.bundleById.mockResolvedValue(byId(version(9, { runsOnServer: true })));
        expect(await readyOf('lib:9')).toMatchObject({ server: true, hidden: false });
        expect(workers).toHaveLength(0);
    });

    it('a preview the server refused says that it was the server', async () => {
        answersHidden();
        api.runDraft.mockResolvedValue(refused('RUN_FAILED', 400));
        expect(await host.setPreview(CALLS_HIDDEN)).toMatchObject({ ok: false, server: true });
        expect(await host.setPreview('indicator("X")\nplot(nope)')).not.toHaveProperty('server');
    });

    it('a draft that calls a hidden one needs a session', async () => {
        answersHidden();
        api.runDraft.mockResolvedValue(refused('UNAUTHORIZED', 401));
        const id = idOf(saved(CALLS_HIDDEN));
        await reach(id, 'failed');
        expect(host.info(id)).toMatchObject({ reason: 'signIn', name: 'My line' });

        // Đăng nhập lại ở thẻ khác rồi quay về: không phải tải lại trang.
        api.runDraft.mockImplementation(async (input) => served(input));
        document.dispatchEvent(new Event('visibilitychange'));
        expect(await readyOf(id)).toMatchObject({ server: true, hidden: false });
        expect(await lastOf(host.run(id, {}, BARS, '1:a', REF))).toBe(9);
        expect(api.runDraft.mock.lastCall![0]).toMatchObject({
            source: CALLS_HIDDEN,
            window: { symbol: 'FPT', from: '1970-01-01', to: '1970-01-04' },
        });
        expect(workers[0]!.kinds()).toEqual(['check', 'check']);
    });

    it('syntax errors are found without sending the draft', async () => {
        answersHidden();
        const out = await host.setPreview(`${CALLS_HIDDEN}\nplot(nope)`);
        expect(out).toMatchObject({ reason: 'compile', diagnostics: [{ code: 'FL2001' }] });
        expect(api.runDraft).not.toHaveBeenCalled();
    });

    it('previews on the server, and cannot be debugged step by step', async () => {
        answersHidden();
        expect(await host.setPreview(CALLS_HIDDEN)).toMatchObject({
            ok: true,
            title: 'I',
            sample: { plots: [{ title: 'Secret' }] },
        });
        expect(await lastOf(host.run(PREVIEW_ID, {}, BARS, 'editor', REF))).toBe(9);
        const debug = () => host.debugStart(CALLS_HIDDEN, {}, BARS, '1D');
        expect(await debug()).toMatchObject({ reason: 'unsupported' });
        await host.setPreview(PLAIN);
        expect(await debug()).toMatchObject({ reason: 'unsupported' });
        expect(workers[0]!.kinds()).not.toContain('debugStart');
    });

    it('everything else still runs in the worker', async () => {
        api.bundleById.mockResolvedValue(byId(version(7)));
        expect(await readyOf('lib:7')).toMatchObject({ server: false, hidden: false });
        expect(await lastOf(host.run('lib:7', {}, BARS, '1:a', REF))).toBe(3.5);
        const id = idOf(saved(PLAIN));
        expect(await readyOf(id)).toMatchObject({ server: false, hidden: false });
        await host.setPreview(PLAIN);
        await host.run(PREVIEW_ID, {}, BARS, 'editor', REF);
        expect(api.runVersion).not.toHaveBeenCalled();
        expect(api.runDraft).not.toHaveBeenCalled();
    });

    it('used-up settings do not keep the indicator from loading: known ones still run', async () => {
        api.bundleById.mockResolvedValue(byId(version(7, HIDDEN)));
        api.runVersion.mockImplementation(async (_id, input) =>
            input.window ? served(input) : refused('PARAMS_LIMIT', 403),
        );
        expect((await readyOf('lib:7')).sample.plots).toEqual([]);
        expect(await lastOf(host.run('lib:7', { n: 3 }, BARS, '1:a', REF))).toBe(9);
    });

    it('a run stopped by the network is asked again when it is back', async () => {
        api.bundleById.mockResolvedValue(byId(version(7, HIDDEN)));
        const { rev } = await readyOf('lib:7');
        api.runVersion.mockResolvedValueOnce(OFFLINE);
        expect(await host.run('lib:7', {}, BARS, '1:a', REF)).toMatchObject({ reason: 'offline' });
        window.dispatchEvent(new Event('online'));
        const now = host.info('lib:7').rev;
        expect(now).toBeGreaterThan(rev);
        expect(await lastOf(host.run('lib:7', {}, BARS, '1:a', REF))).toBe(9);
        window.dispatchEvent(new Event('online'));
        expect(host.info('lib:7').rev).toBe(now);
        expect(api.bundleById).toHaveBeenCalledTimes(1);
    });
});

describe('recovering', () => {
    it.each([
        ['coming online', () => window.dispatchEvent(new Event('online'))],
        ['coming back to the tab', () => document.dispatchEvent(new Event('visibilitychange'))],
    ])('offline at start, then %s', async (_name, back) => {
        const id = idOf(saved(importing('lib_1@1.0.0')));
        host.info('lib:7');
        host.info(id);
        await reach('lib:7', 'failed');
        await reach(id, 'failed');
        expect(host.info(id)).toMatchObject({ reason: 'offline' });
        api.bundleById.mockResolvedValue(byId(version(7)));
        api.bundleByRefs.mockResolvedValue(
            bundle({
                roots: [{ ref: 'lib_1@1.0.0', versionId: 1 }],
                versions: [version(1)],
            }),
        );
        back();
        await readyOf('lib:7');
        await readyOf(id);
    });

    it('asks again only for what the network stopped', async () => {
        api.bundleById.mockResolvedValue(refused('INDICATOR_REMOVED'));
        await reach('lib:7', 'failed');
        api.bundleById.mockResolvedValue(byId(version(8)));
        const { rev } = await readyOf('lib:8');
        window.dispatchEvent(new Event('online'));
        await settle();
        expect(api.bundleById).toHaveBeenCalledTimes(2);
        expect(host.info('lib:8').rev).toBe(rev);
    });

    it.each([400, 403, 414, 431])(
        'a request refused for good is not asked again: %i',
        async (status) => {
            api.bundleById.mockResolvedValue(refused('UNKNOWN', status));
            api.bundleByRefs.mockResolvedValue(refused('UNKNOWN', status));
            const id = idOf(saved(importing('lib_1@1.0.0')));
            host.info(id);
            await reach('lib:7', 'failed');
            await reach(id, 'failed');
            expect(host.info('lib:7')).toMatchObject({ reason: 'crashed' });
            expect(host.info(id)).toMatchObject({ reason: 'crashed' });
            document.dispatchEvent(new Event('visibilitychange'));
            window.dispatchEvent(new Event('online'));
            await settle();
            expect(api.bundleById).toHaveBeenCalledTimes(1);
            expect(api.bundleByRefs).toHaveBeenCalledTimes(1);
            host.retry('lib:7');
            expect(api.bundleById).toHaveBeenCalledTimes(2);
        },
    );

    it('a stalled request ends as offline, also for a saved draft whose old line is shown', async () => {
        host.dispose();
        openHost();
        const limits: AbortController[] = [];
        const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
            const limit = new AbortController();
            limits.push(limit);
            return limit.signal;
        });
        const stalled = vi.fn(
            (_url: string, init: RequestInit) =>
                new Promise((_ok, fail) =>
                    init.signal?.addEventListener('abort', () => fail(new Error('stop'))),
                ),
        );
        vi.stubGlobal('fetch', stalled);
        const draft = saved(PLAIN);
        const id = idOf(draft);
        await readyOf(id);
        host.info('lib:7');
        saveDraft({ ...draft, source: importing('lib_1@1.0.0') }, storage);
        await vi.waitFor(() => expect(stalled).toHaveBeenCalledTimes(2));
        for (const limit of limits) limit.abort();
        await reach(id, 'failed');
        await reach('lib:7', 'failed');
        expect(host.info(id)).toMatchObject({ reason: 'offline' });
        expect(host.info('lib:7')).toMatchObject({ reason: 'offline' });
        window.dispatchEvent(new Event('online'));
        await vi.waitFor(() => expect(stalled).toHaveBeenCalledTimes(4));
        timeout.mockRestore();
    });

    it('coming back to the tab releases what no chart uses any more', async () => {
        api.bundleById.mockImplementation(async (id) => byId(version(id)));
        await readyOf('lib:7');
        await host.setPreview(PLAIN);
        const draft = idOf(saved(importing('lib_1@1.0.0')));
        await reach(draft, 'failed');
        document.dispatchEvent(new Event('visibilitychange'));
        await reach(draft, 'failed');
        expect(api.bundleById).toHaveBeenCalledTimes(1);
        expect(api.bundleByRefs).toHaveBeenCalledTimes(2);

        onChart = false;
        document.dispatchEvent(new Event('visibilitychange'));
        await settle();
        expect(api.bundleByRefs).toHaveBeenCalledTimes(2);
        expect(host.info(PREVIEW_ID).state).toBe('ready');
        expect(host.info('lib:7').state).toBe('loading');
        await readyOf('lib:7');
        expect(api.bundleById).toHaveBeenCalledTimes(2);
    });

    it('a worker that cannot load without a network is offline, not broken', async () => {
        const id = idOf(saved(PLAIN));
        const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
        intercept = () => ({ ok: false, reason: 'crashed', diagnostics: [] });
        await reach(id, 'failed');
        expect(host.info(id)).toMatchObject({ reason: 'offline' });
        online.mockRestore();
        intercept = null;
        window.dispatchEvent(new Event('online'));
        await readyOf(id);
    });

    it('retry always ends in another rev, and a program that crashed runs again', async () => {
        const id = idOf(saved(SMA));
        const { rev } = await readyOf(id);
        intercept = () => ({ ok: false, reason: 'crashed', diagnostics: [] });
        expect(await host.run(id, {}, BARS)).toMatchObject({ reason: 'crashed' });
        intercept = null;
        expect(await host.run(id, {}, BARS)).toMatchObject({ reason: 'crashed' });
        changed.mockClear();
        host.retry(id);
        expect(host.info(id)).toMatchObject({ state: 'ready' });
        expect(host.info(id).rev).toBeGreaterThan(rev);
        expect(changed.mock.calls).toEqual([[id]]);
        expect(await lastOf(host.run(id, {}, BARS))).toBe(3.5);
    });

    it('retry of a failed one loads it again, even to the same end', async () => {
        await reach('lib:7', 'failed');
        const { rev } = host.info('lib:7');
        host.retry('lib:7');
        expect(host.info('lib:7').state).toBe('loading');
        await reach('lib:7', 'failed');
        expect(host.info('lib:7').rev).toBeGreaterThan(rev);

        const gone: UserDefId = 'custom:00000000-0000-4000-8000-000000000000';
        const before = host.info(gone).rev;
        host.retry(gone);
        expect(host.info(gone)).toMatchObject({ state: 'failed', reason: 'missing' });
        expect(host.info(gone).rev).toBeGreaterThan(before);
    });
});

describe('running', () => {
    it('gives a bar without volume to the formula as a gap', async () => {
        const id = idOf(saved('indicator("V")\nplot(volume)'));
        await readyOf(id);
        const bars = BARS.map((bar, i) => (i === 1 ? { ...bar, volume: undefined } : bar));
        const out = await host.run(id, {}, bars as Bar[]);
        expect(out.ok && out.output.plots[0]!.values).toEqual([1_000, null, 1_000, 1_000]);
    });

    it('a newer run replaces the one waiting in the same slot, not in another cell', async () => {
        const id = idOf(saved(SMA));
        await readyOf(id);
        const [running, waiting, other, newest] = [
            host.run(id, {}, BARS, '1:a'),
            host.run(id, {}, BARS, '1:a'),
            host.run(id, {}, BARS, '2:a'),
            host.run(id, {}, BARS, '1:a'),
        ];
        expect(await waiting).toMatchObject({ ok: false, reason: 'superseded' });
        for (const each of [running, other, newest]) expect((await each)!.ok).toBe(true);
    });

    it('a run asked for before the formula is ready is told to wait for the next change', async () => {
        const id = idOf(saved(PLAIN));
        expect(await host.run(id, {}, BARS)).toMatchObject({ ok: false, reason: 'superseded' });
        await readyOf(id);
    });
});

describe('strategy tests', () => {
    const STRATEGY = 'indicator("B")\ninput n = int(2)\nbuy(close > n)\nsell(close < n)';
    const JOB: TestJob = {
        params: {},
        bars: { key: '1', rows: BARS.map((bar) => ({ ...bar, high: bar.high + 1 })) },
        rules: rulesFor('1D', { capital: 100_000, size: 1, fee: 0, tax: 0, slippage: 0 }),
        timeframe: '1D',
        ranges: [[0, 3]],
        trades: true,
    };
    const callsHidden = (source: string) => {
        api.bundleByRefs.mockResolvedValue(
            bundle({
                roots: [{ ref: 'lib_7@1.0.0', versionId: 7 }],
                versions: [version(7, HIDDEN)],
            }),
        );
        return idOf(saved(`${importing('lib_7@1.0.0')}\n${source}`));
    };

    it('signals are known before running', async () => {
        expect(await readyOf(idOf(saved(STRATEGY)))).toMatchObject({ signals: ['BUY', 'SELL'] });
        expect(await host.setPreview('indicator("F")\nfilter(close > 1)')).toMatchObject({
            signals: ['FILTER'],
        });
        // Bản ẩn: thư viện nói. Bản mở gọi bản ẩn: mã của nó nói.
        api.bundleById.mockResolvedValue(byId(version(7, { ...HIDDEN, signals: ['BUY'] })));
        expect(await readyOf('lib:7')).toMatchObject({ server: true, signals: ['BUY'] });
        expect(await readyOf(callsHidden('buy(close > 1)'))).toMatchObject({
            server: true,
            signals: ['BUY'],
        });
        expect(workers.flatMap((worker) => worker.kinds())).not.toContain('run');
    });

    it('a formula is tested without being on the chart, and waits until it is loaded', async () => {
        onChart = false;
        const id = idOf(saved(STRATEGY));
        const parts = await host.testRun(id, JOB);
        expect(parts).toMatchObject([{ trades: [{ entryTime: BARS[3]!.time, open: true }] }]);
        expect(await host.testRun('custom:gone', JOB)).toMatchObject({ reason: 'missing' });
        expect(await host.testRun(PREVIEW_ID, JOB)).toMatchObject({ reason: 'missing' });
    });

    it('a test that hangs stops neither the line on the chart nor the next test', async () => {
        const id = idOf(saved(STRATEGY));
        await readyOf(id);
        intercept = ({ request }) =>
            request.kind === 'test' ? { ok: false, reason: 'crashed', diagnostics: [] } : undefined;
        expect(await host.testRun(id, JOB)).toMatchObject({ reason: 'crashed' });
        intercept = null;
        expect(await host.run(id, {}, BARS)).toMatchObject({ ok: true });
        expect(await host.testRun(id, JOB)).toHaveLength(1);
    });

    it('a formula still loading when the host goes away is answered', async () => {
        api.bundleById.mockReturnValue(new Promise(() => {}));
        const waiting = [host.serverTarget('lib:9'), host.testRun('lib:9', JOB)];
        host.dispose();
        for (const each of waiting) expect(await each).toMatchObject({ reason: 'crashed' });
        expect(await host.serverTarget('lib:9')).toMatchObject({ reason: 'crashed' });
    });

    it('names what the server needs, whatever holds the formula', async () => {
        const id = idOf(saved(STRATEGY));
        expect(await host.serverTarget(id)).toEqual({
            target: { source: STRATEGY },
            hidden: false,
        });
        const rsi = await host.serverTarget('rsi');
        expect(rsi).toEqual({ target: { source: builtinById('rsi')!.source }, hidden: false });
        expect(await host.serverTarget('volume')).toMatchObject({ reason: 'unsupported' });

        api.bundleById.mockResolvedValue(byId(version(5)));
        expect(await host.serverTarget('lib:5')).toEqual({
            target: { versionId: 5 },
            hidden: false,
        });
        api.bundleById.mockResolvedValue(byId(version(7, HIDDEN)));
        expect(await host.serverTarget('lib:7')).toEqual({
            target: { versionId: 7 },
            hidden: true,
        });
        expect(await host.testRun('lib:7', JOB)).toMatchObject({ reason: 'unsupported' });
        const caller = callsHidden('buy(close > 1)');
        expect(await host.serverTarget(caller)).toMatchObject({ hidden: true });

        api.bundleById.mockResolvedValue(refused('INDICATOR_REMOVED', 410));
        expect(await host.serverTarget('lib:8')).toMatchObject({ reason: 'removed' });
    });
});

describe('the editor', () => {
    it('check answers only the last source', async () => {
        const [first, second, third] = [
            host.check(PLAIN),
            host.check('indicator("X")\nplot('),
            host.check(SMA),
        ];
        expect(await first).toMatchObject({ ok: false, reason: 'superseded' });
        expect(await second).toMatchObject({ ok: false, reason: 'superseded' });
        expect(await third).toMatchObject({ ok: true, valid: true, inputs: [{ name: 'n' }] });
        // Worker đã sẵn sàng nên lần này chạy ngay: xong rồi thì câu trả lời của nó vẫn là cũ.
        const running = host.check(PLAIN);
        const newest = host.check(SMA);
        expect(await running).toMatchObject({ ok: false, reason: 'superseded' });
        expect(await newest).toMatchObject({ ok: true });
    });

    it('previews in its own worker and keeps the last good formula', async () => {
        await readyOf(idOf(saved(PLAIN)));
        expect(host.info(PREVIEW_ID)).toMatchObject({ state: 'loading' });
        changed.mockClear();
        expect(await host.setPreview(SMA)).toMatchObject({ ok: true, title: 'S', sample: {} });
        expect(changed.mock.calls).toEqual([[PREVIEW_ID]]);
        const good = await readyOf(PREVIEW_ID);
        expect(good.name).toBe('S');
        expect(await lastOf(host.run(PREVIEW_ID, {}, BARS, 'results'))).toBe(3.5);
        expect(workers).toHaveLength(2);

        const broken = await host.setPreview('indicator("X")\nplot(nope)');
        expect(broken).toMatchObject({ reason: 'compile', diagnostics: [{ code: 'FL2001' }] });
        expect(host.info(PREVIEW_ID)).toBe(good);
    });

    it('the preview chart and the results share one run of the same formula', async () => {
        await host.setPreview(SMA);
        const ask = (n: number, slot: string, bars: readonly Bar[] = BARS) =>
            host.run(PREVIEW_ID, { n }, [...bars], slot);
        const kinds = () => workers[0]!.kinds().filter((kind) => kind === 'run').length;
        expect(await Promise.all([lastOf(ask(2, 'chart')), lastOf(ask(2, 'results'))])).toEqual([
            3.5, 3.5,
        ]);
        expect(kinds()).toBe(1);
        expect(await lastOf(ask(3, 'results'))).toBe(3);
        expect(await lastOf(ask(3, 'results', BARS.slice(0, -1)))).toBe(2);
        expect(kinds()).toBe(3);

        // Lần chạy chung bị chính khung kia thay: nơi còn chờ vẫn có kết quả của mình.
        const [, first, second] = [
            ask(1, 'busy'),
            ask(2, 'chart'),
            ask(2, 'results'),
            ask(3, 'chart'),
        ];
        expect(await first).toMatchObject({ reason: 'superseded' });
        expect(await lastOf(second!)).toBe(3.5);
    });

    it('a preview with nothing good before it is a failure', async () => {
        await host.setPreview('indicator("X")\nplot(nope)');
        expect(host.info(PREVIEW_ID)).toMatchObject({ state: 'failed', reason: 'compile' });
    });

    it('only the last preview counts', async () => {
        const [first, second] = [host.setPreview(PLAIN), host.setPreview(SMA)];
        expect(await first).toMatchObject({ ok: false, reason: 'superseded' });
        expect(await second).toMatchObject({ ok: true });
        expect(await readyOf(PREVIEW_ID)).toMatchObject({ name: 'S' });

        let reply!: (value: LibResult<IndicatorBundle>) => void;
        api.bundleByRefs.mockReturnValue(new Promise((done) => (reply = done)));
        const loading = host.setPreview(importing('lib_1@1.0.0'));
        await vi.waitFor(() => expect(api.bundleByRefs).toHaveBeenCalled());
        await host.setPreview(PLAIN);
        reply(bundle({ roots: [{ ref: 'lib_1@1.0.0', versionId: 1 }], versions: [version(1)] }));
        expect(await loading).toMatchObject({ ok: false, reason: 'superseded' });
        expect(host.info(PREVIEW_ID)).toMatchObject({ name: 'P' });
    });

    it('an older preview never takes the place of the newest one waiting', async () => {
        // Như lúc gõ: A vừa kiểm xong thì B còn chờ sau một lần kiểm khác.
        await host.check(PLAIN);
        intercept = () => settle().then(() => undefined);
        const older = host.setPreview(PLAIN);
        const checking = host.check(SMA);
        const newest = host.setPreview(SMA);
        expect(await older).toMatchObject({ ok: false, reason: 'superseded' });
        expect(await checking).toMatchObject({ ok: true });
        expect(await newest).toMatchObject({ ok: true, title: 'S' });
        expect(host.info(PREVIEW_ID)).toMatchObject({ state: 'ready', name: 'S' });
    });

    it('coming online does not cancel a preview the editor is waiting for', async () => {
        const source = importing('lib_1@1.0.0');
        expect(await host.setPreview(source)).toMatchObject({ reason: 'offline' });
        const waiting = host.setPreview(PLAIN);
        window.dispatchEvent(new Event('online'));
        expect(await waiting).toMatchObject({ ok: true, title: 'P' });
    });

    it('says which imports are gone', async () => {
        const missing = { ref: 'lib_1@1.0.0', code: 'INDICATOR_NOT_FOUND' };
        const removed = { ref: 'lib_2@1.0.0', code: 'INDICATOR_REMOVED' };
        const source = importing('lib_1@1.0.0', 'lib_2@1.0.0');
        api.bundleByRefs.mockResolvedValue(bundle({ problems: [missing] }));
        expect(await host.setPreview(source)).toMatchObject({
            reason: 'compile',
            problems: [missing],
        });
        api.bundleByRefs.mockResolvedValue(bundle({ problems: [missing, removed] }));
        expect(await host.setPreview(source)).toMatchObject({
            reason: 'removed',
            problems: [missing, removed],
        });
    });

    it('imports the server refuses as too large point at the last import', async () => {
        api.bundleByRefs.mockResolvedValue(refused('IMPORT_TOO_LARGE', 400));
        const out = await host.setPreview(importing('lib_1@1.0.0', 'lib_2@1.0.0'));
        expect(out).toMatchObject({
            reason: 'compile',
            diagnostics: [{ code: 'FL2004', name: 'l1', start: { line: 3 } }],
        });
    });

    it('a preview stopped by the network comes back with it', async () => {
        const source = importing('lib_1@1.0.0');
        expect(await host.setPreview(source)).toMatchObject({ reason: 'offline' });
        api.bundleByRefs.mockResolvedValue(
            bundle({ roots: [{ ref: 'lib_1@1.0.0', versionId: 1 }], versions: [version(1)] }),
        );
        window.dispatchEvent(new Event('online'));
        await readyOf(PREVIEW_ID);
    });
});

describe('debugging', () => {
    const SOURCE = 'indicator("X")\na = close * 2\nplot(a)';

    it('steps through a formula and tells the worker to stop once', async () => {
        await host.setPreview(SOURCE);
        const asked = workers[0]!.got.length;
        expect(await host.debugStart(SOURCE, {}, BARS, '1D')).toMatchObject({ done: false });
        expect(await host.debugStep('end', 3)).toMatchObject({
            done: true,
            values: [{ name: 'a', value: 8 }],
        });
        host.debugStop();
        host.debugStop();
        expect(await host.debugStep('next', 0)).toMatchObject({ ok: false, reason: 'missing' });
        // Mã đã xem trước thì không kiểm hay nạp import lại.
        expect(workers[0]!.kinds().slice(asked)).toEqual(['debugStart', 'debugStep', 'debugStop']);
    });

    it('interval() is the timeframe of the chart, on the chart, in the preview and here', async () => {
        const source = 'indicator("I")\na = interval()\nplot(a)';
        const id = idOf(saved(source));
        await readyOf(id);
        await host.setPreview(source);
        for (const [timeframe, minutes] of [
            ['1W', 10_080],
            ['3D', 4_320],
        ] as const) {
            const ref = { ...REF, timeframe };
            expect(await lastOf(host.run(id, {}, BARS, 'cell', ref))).toBe(minutes);
            expect(await lastOf(host.run(PREVIEW_ID, {}, BARS, 'editor', ref))).toBe(minutes);
            await host.debugStart(source, {}, BARS, timeframe);
            expect(await host.debugStep('end', 0)).toMatchObject({ values: [{ value: minutes }] });
        }
    });

    it('stopping or stepping without a session wakes no worker', async () => {
        host.debugStop();
        expect(await host.debugStep('next', 0)).toMatchObject({ reason: 'missing' });
        expect(workers).toHaveLength(0);
    });

    it('a session stopped while its imports are loading never starts', async () => {
        let reply!: (value: LibResult<IndicatorBundle>) => void;
        api.bundleByRefs.mockReturnValue(new Promise((done) => (reply = done)));
        const start = host.debugStart(importing('lib_1@1.0.0'), {}, BARS, '1D');
        await vi.waitFor(() => expect(api.bundleByRefs).toHaveBeenCalled());
        host.debugStop();
        reply(bundle({ roots: [{ ref: 'lib_1@1.0.0', versionId: 1 }], versions: [version(1)] }));
        expect(await start).toMatchObject({ reason: 'superseded' });
        expect(workers[0]!.kinds()).toEqual(['check']);
    });

    it('a formula that cannot start leaves no older session behind', async () => {
        await host.debugStart(SOURCE, {}, BARS, '1D');
        const broken = await host.debugStart('indicator("X")\nplot(', {}, BARS, '1D');
        expect(broken).toMatchObject({ reason: 'compile' });
        expect(await host.debugStep('next', 0)).toMatchObject({ reason: 'missing' });
    });
});

it('dispose leaves nothing waiting, listening or loading', async () => {
    const draft = saved(PLAIN);
    host.info(idOf(draft));
    const preview = host.setPreview(SMA);
    host.dispose();
    expect(await preview).toMatchObject({ ok: false });
    saveDraft({ ...draft, source: SMA }, storage);
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(changed).not.toHaveBeenCalled();
    expect(host.info(idOf(draft)).state).toBe('loading');
});
