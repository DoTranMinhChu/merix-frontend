/**
 * Host thật của chỉ báo do người dùng viết: nạp bản nháp hay phiên bản thư viện, chạy trong hộp cát.
 * Nạp chậm: chỉ `import()` file này, vì nó kéo theo client thư viện và phần quản lý worker.
 */
import { positionAt, type Type } from '@merix/formula';
import * as library from '../../library/client';
import type { BundleVersion } from '../../library/types';
import { getDraft, onDraftsChange } from '../indicators/drafts';
import { builtinById } from '../indicators/registry';
import { isUserDefId } from '../indicators/user';
import { toColumns } from './columns';
import type { BarColumns, EngineReply, EngineRequest } from './engine';
import { createFormulaHost, spawnFormulaWorker, type FormulaHost } from './host';
import {
    PREVIEW_ID,
    type Checked,
    type DebugStep,
    type Described,
    type Failure,
    type ProgramBundle,
    type Ran,
    type SafeOutput,
    type TestPart,
    type UserDefId,
    type UserInfo,
    type Workbench,
} from './protocol';
import { createRemote, type RemoteTarget } from './remote';
import { cleanText, MAX_TITLE } from './sanitise';

type Ready = Extract<UserInfo, { state: 'ready' }>;
type BasedOn = NonNullable<Ready['basedOn']>;
type About = Pick<Ready, 'name' | 'origin' | 'basedOn' | 'newer' | 'hidden'>;
/** Gói chạy trong hộp cát, hay thứ phải nhờ máy chủ tính. */
type Program = ProgramBundle | RemoteTarget;
type Outline = Omit<Described, 'sample'>;
type Linked =
    | { readonly ok: true; readonly program: ProgramBundle }
    | { readonly ok: true; readonly program: RemoteTarget; readonly checked: Outline };
type Built =
    { readonly ok: true; readonly program: Program; readonly described: Described } | Failure;

interface Entry {
    info: UserInfo;
    /** Chương trình của `info` khi `ready`. */
    program: Program | null;
    /** Mã nguồn của lần nạp gần nhất, có thể mới hơn `program`; `null` với phiên bản thư viện. */
    source: string | null;
    /** Bản gốc của nháp; `null` với phiên bản thư viện, vì bundle mới nói. */
    basedOn: BasedOn | null;
    /** Lần nạp hay lần chạy gần nhất dừng vì mạng hay vì máy chủ bận: tự thử lại. */
    stopped: boolean;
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
/** Khi có lỗi lập trình hay câu trả lời sai dạng: không để chỉ báo "đang tải" mãi. */
const crashed = () => failure('crashed');
const clean = (raw: string) => cleanText(raw, MAX_TITLE);
const nameOf = (raw: string) => clean(raw) || null;
/** Bản gốc đã bị gỡ hẳn thì không còn tên: coi như không có. */
const basedOnOf = (from: BasedOn | null): BasedOn | null =>
    from && nameOf(from.name)
        ? { name: clean(from.name), version: clean(from.version), author: clean(from.author) }
        : null;

/**
 * `offline` là mọi lỗi có thể tự hết, kể cả phiên đã hết hay đã sang tài khoản khác. Các mã 4xx còn
 * lại là từ chối hẳn: hỏi lại cũng vậy, nên không tự thử lại.
 */
const refusedFor = (status: number): Failure =>
    failure(
        status >= 400 && status < 500 && ![401, 408, 429].includes(status) ? 'crashed' : 'offline',
    );

/** Những lý do có thể tự hết: thử lại khi có mạng hay khi người đọc quay lại thẻ. */
const passing = (reason: Failure['reason']) =>
    ['offline', 'busy', 'limited', 'signIn'].includes(reason);

const NO_OUTPUT: SafeOutput = {
    plots: [],
    levels: [],
    fills: [],
    shapes: [],
    filter: null,
    buy: null,
    sell: null,
    columns: [],
    truncated: false,
};

/** Điều ai cũng biết về một phiên bản, thay cho kết quả kiểm: mã của nó không ở đây. */
const checkedOf = ({ overlay, inputs, signals }: BundleVersion): Outline => ({
    ok: true,
    title: null,
    overlay,
    inputs: inputs.map(({ name, type, defaultValue, title, min, max, step }) => ({
        name,
        type: type as Type,
        defaultValue,
        ...(title != null && { title: clean(title) }),
        ...(min != null && { min }),
        ...(max != null && { max }),
        ...(step != null && { step }),
        span: { start: 0, end: 0 },
    })),
    functions: [],
    imports: [],
    usesForeign: false,
    signals,
    diagnostics: [],
    valid: true,
});

/** `null`: có phiên bản phải nhờ máy chủ tính, vì là bản ẩn hay có gọi một bản ẩn. */
function sourcesOf(versions: readonly BundleVersion[]): ProgramBundle['library'] | null {
    const sources = versions.flatMap(({ versionId, source, imports, runsOnServer }) =>
        typeof source === 'string' && !runsOnServer ? [{ versionId, source, imports }] : [],
    );
    return sources.length === versions.length ? sources : null;
}

const sameBars = (a: BarColumns, b: BarColumns): boolean =>
    (Object.keys(a) as (keyof BarColumns)[]).every(
        (name) =>
            a[name].length === b[name].length &&
            a[name].every((value, i) => Object.is(value, b[name][i])),
    );

export function createUserHost(deps: {
    storage: Storage | null;
    api?: Pick<typeof library, 'bundleById' | 'bundleByRefs' | 'runVersion' | 'runDraft'>;
    spawn?: () => Worker;
}): Workbench {
    const { storage, api = library, spawn = spawnFormulaWorker } = deps;
    const chart = createFormulaHost(spawn);
    /** Worker riêng của trình soạn: mã đang gõ dở có treo cũng không chặn biểu đồ. */
    const editor = createFormulaHost(spawn);
    const remote = createRemote(api);
    const entries = new Map<UserDefId, Entry>();
    const listeners = new Set<(defId: UserDefId) => void>();
    /** Vừa báo mà chưa ai đọc lại, xem `stillUsed`. */
    const unread = new Set<UserDefId>();
    /** Trả lời những nơi đang chờ một lần nạp, xem `loadedOf`. */
    const waiting = new Set<() => void>();
    let disposed = false;
    let revs = 0;
    let keys = 0;
    let checks = 0;
    let debugTurn = 0;
    /**
     * Lần chạy xem trước gần nhất. Khung xem trước và trình soạn cùng hỏi một phép tính: chạy cả hai
     * lần thì lỗi "chạy quá lâu" tới chậm gấp đôi.
     */
    let previewed: {
        readonly bundle: ProgramBundle;
        readonly asked: string;
        readonly columns: BarColumns;
        readonly reply: Promise<Ran | Failure>;
    } | null = null;
    /** Worker đang giữ một phiên gỡ lỗi, hay sắp giữ. */
    let debugging = false;

    const tell = (defId: UserDefId) => {
        for (const listener of listeners) listener(defId);
    };
    /**
     * Báo, rồi thả chỉ báo không còn trên biểu đồ nào: lớp biểu đồ luôn đọc lại `info` ngay trong lúc
     * được báo. Thả nhầm thì lần đọc sau nạp lại từ đầu.
     */
    const stillUsed = (defId: UserDefId, entry: Entry): boolean => {
        unread.add(defId);
        tell(defId);
        if (!unread.delete(defId)) return true;
        entry.turn += 1;
        entries.delete(defId);
        return false;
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
        const checked = await ask<Outline>(host, { kind: 'check', source }, slot);
        if (!checked.ok) return checked;
        if (!checked.valid) return failure('compile', { diagnostics: checked.diagnostics });
        const last = checked.imports.at(-1);
        const bundle = { key: newKey(), source, imports: [], library: [] };
        if (last === undefined) return { ok: true, program: bundle };

        const wanted = checked.imports.map(({ alias, slug, version }) => ({
            alias,
            ref: `${slug}@${version}`,
        }));
        const res = await api.bundleByRefs([...new Set(wanted.map(({ ref }) => ref))]);
        if (!res.ok) {
            if (res.code !== 'IMPORT_TOO_LARGE') return refusedFor(res.status);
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
        if (sources === null) return { ok: true, program: { source }, checked };
        const ids = new Map(roots.map(({ ref, versionId }) => [ref, versionId]));
        // Import mà câu trả lời bỏ sót thì engine báo ở đúng dòng import.
        const imports = wanted.flatMap(({ alias, ref }) => {
            const versionId = ids.get(ref);
            return versionId === undefined ? [] : [{ alias, versionId }];
        });
        return { ok: true, program: { ...bundle, imports, library: sources } };
    }

    async function describe(
        host: FormulaHost,
        linked: Linked | Failure,
        slot?: string,
    ): Promise<Built> {
        if (!linked.ok) return linked;
        const { program } = linked;
        if ('checked' in linked) {
            const outline = await remote.outline(linked.program, slot);
            // Hết bộ tham số mới trong ngày thì các bộ đã dùng vẫn chạy: để lần chạy nói.
            const spent = !outline.ok && outline.reason === 'paramsLimit';
            if (!outline.ok && !spent) return { ...outline, server: true };
            const sample = outline.ok ? outline.sample : NO_OUTPUT;
            return { ok: true, program, described: { ...linked.checked, sample } };
        }
        const request = { kind: 'describe', bundle: linked.program } as const;
        const described = await ask<Described>(host, request, slot);
        return described.ok ? { ok: true, program, described } : described;
    }

    async function fromLibrary(versionId: number): Promise<{ built: Built; about?: About }> {
        const res = await api.bundleById(versionId);
        if (!res.ok) {
            if (res.code === 'INDICATOR_REMOVED') return { built: failure('removed') };
            if (res.code === 'INDICATOR_NOT_FOUND') return { built: failure('missing') };
            return { built: refusedFor(res.status) };
        }
        const { versions } = res.data;
        const root = versions.find((each) => each.versionId === versionId);
        if (root === undefined) return { built: failure('offline') };
        const { latest, derivedFrom } = root;
        const about = {
            name: nameOf(root.name),
            origin: {
                slug: clean(root.slug),
                version: clean(root.version),
                author: clean(root.author.handle),
            },
            basedOn: basedOnOf(
                derivedFrom && { ...derivedFrom, author: derivedFrom.author.handle },
            ),
            newer:
                latest.versionId === versionId
                    ? null
                    : { versionId: latest.versionId, version: clean(latest.version) },
            // Thiếu mức thì coi là ẩn, như các trang thư viện.
            hidden: root.visibility !== 'OPEN',
        };
        const sources = sourcesOf(versions);
        const { source, imports } = root;
        const linked: Linked =
            sources === null || source === null
                ? { ok: true, program: { versionId }, checked: checkedOf(root) }
                : { ok: true, program: { key: newKey(), source, imports, library: sources } };
        return { built: await describe(chart, linked), about };
    }

    /** Ghi kết quả của một lần nạp rồi báo. */
    function settle(defId: UserDefId, entry: Entry, built: Built, about?: About): void {
        const { name } = about ?? entry.info;
        const { origin, basedOn, newer, hidden } = about ?? {
            origin: null,
            basedOn: entry.basedOn,
            newer: null,
            hidden: false,
        };
        const rev = ++revs;
        if (built.ok) {
            const { overlay, inputs, sample, signals, runningTotal = false } = built.described;
            entry.program = built.program;
            entry.info = {
                state: 'ready',
                rev,
                name,
                overlay,
                inputs,
                sample,
                signals,
                runningTotal,
                origin,
                basedOn,
                newer,
                server: !('key' in built.program),
                hidden,
            };
        } else {
            entry.program = null;
            entry.info = { state: 'failed', rev, name, reason: built.reason };
        }
        tell(defId);
    }

    /** Lỗi của một lần nạp, và nó có thể tự hết không. */
    function checkedFailure(entry: Entry, built: Built): Built {
        // File worker cũng tải qua mạng: không tải được khi mất mạng thì công thức không có lỗi gì.
        const cut = !built.ok && built.reason === 'crashed' && navigator.onLine === false;
        const out = cut ? failure('offline') : built;
        entry.stopped = !out.ok && passing(out.reason);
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
        entry.program = null;
        entry.stopped = false;
        let { name } = entry.info;
        if (defId.startsWith(DRAFT)) {
            const draft = getDraft(defId.slice(DRAFT.length), storage);
            entry.source = draft?.source ?? null;
            entry.basedOn = basedOnOf(draft?.derivedFrom ?? null);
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
        unread.delete(defId);
        const known = entries.get(defId);
        if (known !== undefined) return known;
        const entry: Entry = {
            info: { state: 'loading', rev: 0, name: null },
            program: null,
            source: null,
            basedOn: null,
            stopped: false,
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
        if (draft === null) {
            // Vẫn không có thì không có gì mới để báo.
            if (entry.source === null) return;
            begin(defId, entry);
            return void stillUsed(defId, entry);
        }
        const name = nameOf(draft.name);
        const edited = draft.source !== entry.source;
        if (!edited && name === entry.info.name) return;
        entry.info = { ...entry.info, name };
        if (!stillUsed(defId, entry) || !edited) return;
        if (entry.info.state === 'ready') {
            // Đường cũ ở lại tới khi bản mới sẵn sàng, kẻo mỗi lần lưu là một lần chớp.
            entry.source = draft.source;
            entry.basedOn = basedOnOf(draft.derivedFrom);
            load(defId, entry);
        } else {
            begin(defId, entry);
            tell(defId);
        }
    }

    async function setPreview(source: string): Promise<Described | Failure> {
        const entry = open(PREVIEW_ID);
        entry.source = source;
        // Lần này đã là lần thử lại: có mạng lúc nó đang chạy thì không chạy đè lên nó.
        entry.stopped = false;
        const turn = ++entry.turn;
        const slot = 'preview';
        const built = await linkSource(editor, source, slot)
            .then((linked) =>
                // Cùng `slot`: bước hai của bản cũ sẽ đẩy bản mới đang chờ ra khỏi hàng.
                entry.turn === turn ? describe(editor, linked, slot) : failure('superseded'),
            )
            .catch(crashed);
        if (disposed || entry.turn !== turn) return failure('superseded');
        const out = checkedFailure(entry, built);
        // Mã đang gõ dở thì giữ bản chạy được gần nhất.
        if (out.ok || entry.info.state !== 'ready') {
            const name = out.ok ? out.described.title : null;
            const about = { name, origin: null, basedOn: null, newer: null, hidden: false };
            settle(PREVIEW_ID, entry, out, about);
        }
        return out.ok ? out.described : out;
    }

    function retry(defId: UserDefId): void {
        const entry = open(defId);
        const { info, program, source } = entry;
        const running = program !== null && 'source' in program ? program.source : null;
        /** Nháp vừa lưu còn đang nạp: nạp lại chính nó, không chạy lại bản cũ. */
        const reloading = defId !== PREVIEW_ID && source !== null && source !== running;
        if (info.state === 'ready' && program !== null && !reloading) {
            // Chỉ lần chạy hỏng: khoá mới để hộp cát không từ chối nó như chương trình đã hỏng.
            entry.program = 'key' in program ? { ...program, key: newKey() } : { ...program };
            entry.stopped = false;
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
            if (defId !== PREVIEW_ID && !stillUsed(defId, entry)) continue;
            if (!entry.stopped) continue;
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

    /** Chương trình của một chỉ báo; đang nạp thì chờ, kể cả khi nó không nằm trên biểu đồ nào. */
    const loadedOf = (defId: UserDefId) =>
        new Promise<{ readonly ok: true; readonly program: Program } | Failure>((resolve) => {
            if (disposed) return resolve(crashed());
            const stop = () => resolve(crashed());
            const look = (changed: UserDefId) => {
                if (changed !== defId) return;
                const { info, program, source } = open(defId);
                // Chưa ai gắn công thức xem trước: không có lần nạp nào để chờ.
                const unset = defId === PREVIEW_ID && source === null;
                if (info.state === 'loading' && !unset) return;
                listeners.delete(look);
                waiting.delete(stop);
                if (program !== null) resolve({ ok: true, program });
                else resolve(failure(info.state === 'failed' ? info.reason : 'missing'));
            };
            listeners.add(look);
            waiting.add(stop);
            look(defId);
        });

    function debugStop(): void {
        debugTurn += 1;
        if (!debugging) return;
        debugging = false;
        void editor.call({ kind: 'debugStop' });
    }

    return {
        info: (defId) => open(defId).info,
        async run(defId, params, bars, slot, ref = null) {
            const entry = open(defId);
            const { info, program } = entry;
            if (info.state === 'failed') return failure(info.reason);
            // Đang nạp: nạp xong thì `onChange` báo, và người gọi chạy lại.
            if (program === null) return failure('superseded');
            // Tiền tố: không đụng `check` và `preview` của chính file này.
            const place = slot === undefined ? undefined : `run ${slot}`;
            if ('key' in program) {
                const columns = toColumns(bars);
                const timeframe = ref?.timeframe;
                const start = () =>
                    ask<Ran>(
                        defId === PREVIEW_ID ? editor : chart,
                        {
                            kind: 'run',
                            bundle: program,
                            params: { ...params },
                            bars: columns,
                            timeframe,
                        },
                        place,
                    );
                if (defId !== PREVIEW_ID) return start();
                const asked = JSON.stringify([params, timeframe]);
                const last = previewed;
                if (
                    last?.bundle === program &&
                    last.asked === asked &&
                    sameBars(last.columns, columns)
                ) {
                    const shared = await last.reply;
                    // Nơi hỏi trước đã đổi ý, nơi này thì chưa chắc.
                    return !shared.ok && shared.reason === 'superseded' ? start() : shared;
                }
                const reply = start();
                previewed = { bundle: program, asked, columns, reply };
                return reply;
            }
            const out = await remote.run(program, { ...params }, bars, ref, place);
            // Trong lúc chờ có thể đã nạp lại: lỗi này không phải của lần sau.
            if (!out.ok && passing(out.reason) && entry.program === program) entry.stopped = true;
            return out;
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
        async debugStart(source, params, bars, timeframe) {
            debugStop();
            const turn = debugTurn;
            const preview = entries.get(PREVIEW_ID)?.program;
            const linked =
                preview && 'source' in preview && preview.source === source
                    ? ({ ok: true, program: preview } as const)
                    : await linkSource(editor, source).catch(crashed);
            if (turn !== debugTurn) return failure('superseded');
            if (!linked.ok) return linked;
            // Phần ẩn của công thức không ở đây để mà đi từng bước.
            if (!('key' in linked.program)) return failure('unsupported');
            debugging = true;
            const out = await ask<DebugStep>(editor, {
                kind: 'debugStart',
                bundle: linked.program,
                params: { ...params },
                bars: toColumns(bars),
                timeframe,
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
        async serverTarget(defId) {
            if (!isUserDefId(defId)) {
                const source = builtinById(defId)?.source ?? null;
                return source === null
                    ? failure('unsupported')
                    : { target: { source }, hidden: false };
            }
            const loaded = await loadedOf(defId);
            if (!loaded.ok) return loaded;
            const { program } = loaded;
            const target =
                defId.startsWith(DRAFT) && 'source' in program
                    ? { source: program.source }
                    : { versionId: Number(defId.slice('lib:'.length)) };
            return { target, hidden: !('key' in program) };
        },
        async testRun(defId, { bars, ...job }) {
            const loaded = await loadedOf(defId);
            if (!loaded.ok) return loaded;
            const { program } = loaded;
            if (!('key' in program)) return failure('unsupported');
            const host = defId === PREVIEW_ID ? editor : chart;
            // Khoá riêng: một bộ tham số làm treo worker thì hộp cát chỉ từ chối gói này, không từ
            // chối đường đang vẽ. `forget` để bộ tham số kế tiếp vẫn được thử.
            const key = `${program.key} test`;
            const out = await ask<readonly TestPart[]>(host, {
                ...job,
                kind: 'test',
                bundle: { ...program, key },
                params: { ...job.params },
                bars: { key: `bars ${bars.key}`, rows: bars.rows },
            });
            if ('reason' in out) host.forget(key);
            return out;
        },
        dispose() {
            disposed = true;
            offDrafts();
            window.removeEventListener('online', recover);
            document.removeEventListener('visibilitychange', seen);
            listeners.clear();
            for (const stop of waiting) stop();
            chart.dispose();
            editor.dispose();
            remote.dispose();
        },
    };
}
