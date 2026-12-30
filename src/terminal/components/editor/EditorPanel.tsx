/**
 * Trình soạn công thức: gõ, xem trước, gỡ lỗi, lưu nháp, đăng, và thẻ "Kết quả". Dựa trên
 * broker_intelligence `ide/{IndicatorIDE,IndicatorEditor}.tsx` (`750b1eb`); đã sửa: viết lại bằng
 * Solid, công thức chỉ biên dịch và chạy trong worker, không `confirm()`, nháp sửa ở nơi khác không bị
 * ghi đè lặng lẽ. Luôn nạp chậm (`lazy`), nên nơi khác chỉ được `import type` từ đây.
 */
import '../../styles/editor.css';
import {
    batch,
    createEffect,
    createMemo,
    createSignal,
    createUniqueId,
    For,
    Match,
    on,
    onCleanup,
    Show,
    Switch,
    type JSX,
} from 'solid-js';
import type { Bar } from '@merix/chart';
import { typeName, type Signal } from '@merix/formula';
import type { Locale } from '@core/i18n';
import { bundleById } from '../../../library/client';
import type { Published } from '../../../library/types';
import type { KnownNames } from '../../editor/completion';
import { formatSource } from '../../editor/format';
import { noteTyped } from '../../editor/handover';
import {
    draftBuffer,
    forkBuffer,
    isDirty,
    loadBuffer,
    newBuffer,
    storeBuffer,
    takeSetAsideBuffer,
    type EditorBuffer,
} from '../../editor/session';
import { STARTERS } from '../../editor/starter';
import {
    PREVIEW_ID,
    type BarsRef,
    type Checked,
    type Failure,
    type UserDefId,
    type Workbench,
} from '../../formula/protocol';
import { terminalT } from '../../i18n';
import { editorT, type EditorKey } from '../../i18n/editor';
import {
    changedDraft,
    copyName,
    getDraft,
    loadDrafts,
    MAX_DRAFTS,
    newDraft,
    onDraftsChange,
    saveDraft,
    type Draft,
} from '../../indicators/drafts';
import { MAX_INDICATORS, type IndicatorInstance } from '../../indicators/instance';
import { effectiveParams } from '../../indicators/resolve';
import { MenuButton, MenuSeparator } from '../MenuButton';
import type { HandedTarget, OpenTool } from '../tools/types';
import { CodeInput, type CodeApi, type Range } from './CodeInput';
import { DebugPanel } from './DebugPanel';
import { DiagnosticList, listProblems } from './DiagnosticList';
import { FindBar } from './FindBar';
import { FunctionReference } from './FunctionReference';
import { exposedBy } from './LevelChoice';
import { ParameterPanel } from './ParameterPanel';
import { PreviewChart } from './PreviewChart';
import { libraryErrorText, PublishDialog, sending, type PublishDialogProps } from './PublishDialog';
import { ResultsTable, type Result } from './ResultsTable';

export type EditorTarget =
    { kind: 'new' } | { kind: 'draft'; id: string } | { kind: 'fork'; versionId: number };
/** `n` tăng mỗi lần yêu cầu: mở lại đúng thứ vừa đóng vẫn là yêu cầu mới. */
export type EditorRequest = EditorTarget & { n: number };

export interface EditorChart {
    symbol: string;
    timeframe: string;
    bars: readonly Bar[];
    /** `bars` là khoảng nào, cho công thức do máy chủ tính. */
    readonly ref?: BarsRef | null;
}

export interface EditorPanelProps {
    locale: Locale;
    storage: Storage | null;
    view: 'editor' | 'results';
    loadHost(): Promise<Workbench>;
    /** Ô đang chọn. */
    chart: EditorChart | null;
    request: EditorRequest | null;
    addToChart(defId: UserDefId): 'added' | 'present' | 'limit';
    /** Tải lại nến của ô đang chọn. */
    reloadBars(): Promise<void>;
    /** Đưa công thức đang soạn sang bảng khác; không có thì không có ba nút ấy. */
    onTool?: OpenTool;
    /** Lọc mã bằng công thức đang soạn; luôn đi cùng `onTool`. */
    onScan?(target: HandedTarget): void;
}

const CHECK_WAIT = 300;
/** Riêng của thẻ "Kết quả" trong host; lớp chỉ báo của khung xem trước tự đặt chuỗi của nó. */
const RUN_SLOT = 'editor';
const PREVIEW_INSTANCE = 'custom:preview:editor';
const TABS = ['preview', 'params', 'reference', 'debug'] as const;
type Tab = (typeof TABS)[number];

/** Câu hỏi đang chờ trả lời, ngay trong trình soạn. */
type Ask = { readonly after?: () => void } & (
    | { readonly kind: 'discard'; readonly go: () => void }
    | { readonly kind: 'changed' }
    | { readonly kind: 'name'; readonly name: string }
    | { readonly kind: 'taken'; readonly name: string; readonly id: string }
);

const nameKey = (name: string) => name.normalize('NFC').trim().toLocaleLowerCase('vi');
/** Nháp vẫn mang đúng mã và tham số mà trình soạn đã mở hay lưu. */
const asOpened = (draft: Draft, b: EditorBuffer) =>
    draft.source === b.savedSource &&
    JSON.stringify(draft.params) === JSON.stringify(b.savedParams);

function initialBuffer(locale: Locale): EditorBuffer {
    let session: Storage | null = null;
    try {
        session = sessionStorage;
    } catch {
        // Bị chặn: chữ chỉ còn trong trang.
    }
    const kept = loadBuffer(session) ?? newBuffer(STARTERS[locale]);
    return isDirty(kept) ? kept : (takeSetAsideBuffer() ?? kept);
}

/**
 * Nơi nhận câu trả lời của lần đăng: trình soạn gắn gần nhất, vì bảng có thể đã đóng hay mở lại trong
 * lúc chờ.
 */
let latest: Pick<PublishDialogProps, 'onPublished' | 'onLost' | 'onLevel'>;

export function EditorPanel(props: EditorPanelProps): JSX.Element {
    const t = editorT(props.locale);
    const tt = terminalT(props.locale);
    const id = createUniqueId();
    const { storage } = props;
    let code!: CodeApi;

    const [buffer, setBuffer] = createSignal(initialBuffer(props.locale));
    const [notice, setNotice] = createSignal<{ text: string; bad?: boolean } | null>(null);
    const [ask, setAsk] = createSignal<Ask | null>(null);
    const [tab, setTab] = createSignal<Tab>('preview');
    const [finding, setFinding] = createSignal(false);
    const [publishing, setPublishing] = createSignal(false);
    const [matches, setMatches] = createSignal<{ list: readonly Range[]; at: number }>({
        list: [],
        at: 0,
    });
    const [debugLine, setDebugLine] = createSignal<number | null>(null);

    const source = createMemo(() => buffer().source);
    const say = (key: EditorKey) => setNotice({ text: t(key) });
    const complain = (text: string) => setNotice({ text, bad: true });
    const focusCode = () => {
        // Màn cảm ứng: lấy tiêu điểm là bàn phím ảo che mất nửa màn hình.
        if (!window.matchMedia?.('(pointer: coarse)').matches) code.focus();
    };
    // Trả lời xong thì nút vừa bấm bị gỡ: tiêu điểm về ô mã, kẻo rơi xuống `body`.
    createEffect(on(ask, (now, before) => before && !now && focusCode()));

    const [kept, setKept] = createSignal(true);
    createEffect(() => setKept(storeBuffer(buffer())));

    // --- Kiểm, xem trước và chạy -------------------------------------------------------------------

    const [hostFailed, setHostFailed] = createSignal(false);
    /** Lần kiểm gần nhất, và lần hỏng gần nhất của bước sau nó; mỗi thứ kèm mã mà nó nói về. */
    const [checked, setChecked] = createSignal<{ source: string; found: Checked } | null>(null);
    const [failure, setFailure] = createSignal<{ source: string; why: Failure } | null>(null);
    /** Công thức đang vẽ ở khung xem trước: bản chạy được gần nhất của tài liệu đang mở. */
    const [accepted, setAccepted] = createSignal<{ source: string; host: Workbench } | null>(null);
    const [result, setResult] = createSignal<Result | null>(null);
    let turn = 0;
    let runs = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const check = async () => {
        clearTimeout(timer);
        const mine = ++turn;
        const text = source();
        const fail = (why: Failure) => {
            if (mine === turn && why.reason !== 'superseded') setFailure({ source: text, why });
        };
        setHostFailed(false);
        const host = await props.loadHost().catch(() => null);
        if (mine !== turn) return;
        if (host === null) return void setHostFailed(true);
        const found = await host.check(text);
        if (!found.ok) return fail(found);
        if (mine !== turn) return;
        batch(() => {
            setChecked({ source: text, found });
            setFailure(null);
        });
        if (!found.valid) return;
        // Hỏng thì `PREVIEW_ID` vẫn là bản chạy được trước đó: chỉ chạy sau khi gắn được.
        const described = await host.setPreview(text);
        if (!described.ok) return fail(described);
        if (mine === turn) setAccepted({ source: text, host });
    };
    const checkSoon = () => {
        turn += 1;
        clearTimeout(timer);
        timer = setTimeout(() => void check(), CHECK_WAIT);
    };
    createEffect(on(source, checkSoon));
    const onOnline = () => {
        if (failure()?.why.reason === 'offline') void check();
    };
    window.addEventListener('online', onOnline);
    onCleanup(() => {
        turn += 1;
        runs += 1;
        clearTimeout(timer);
        window.removeEventListener('online', onOnline);
    });

    const instance = createMemo((): IndicatorInstance => ({
        id: PREVIEW_INSTANCE,
        defId: PREVIEW_ID,
        params: buffer().params,
    }));
    /** Đọc lại sau mỗi lần gắn: tham số không còn hợp với công thức mới thì về mặc định. */
    const runParams = createMemo(
        () => {
            accepted();
            return effectiveParams(instance());
        },
        undefined,
        { equals: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
    );
    createEffect(
        on([accepted, runParams, () => props.chart], async ([now, params, chart]) => {
            const mine = ++runs;
            if (now === null || chart === null || chart.bars.length === 0) return;
            const { bars, ref } = chart;
            const ran = await now.host.run(PREVIEW_ID, params, bars, RUN_SLOT, ref);
            if (mine !== runs) return;
            if (!ran.ok) {
                if (ran.reason !== 'superseded') setFailure({ source: now.source, why: ran });
                return;
            }
            batch(() => {
                setResult({ output: ran.output, chart });
                if (failure()?.source === now.source) setFailure(null);
            });
        }),
    );

    const known = createMemo((): KnownNames | null => {
        const found = checked()?.found;
        return found
            ? {
                  inputs: found.inputs.map(({ name, type }) => ({ name, type: typeName(type) })),
                  imports: found.imports.map(({ alias, slug, version }) => ({
                      name: alias,
                      path: `${slug}@${version}`,
                  })),
                  functions: found.functions,
              }
            : null;
    });

    const problems = createMemo(() => listProblems(checked(), failure(), hostFailed(), t, tt));
    const hasError = () => problems().some(({ warning }) => !warning);
    /** Lần kiểm gần nhất nói về đúng mã đang có. */
    const current = () => checked()?.source === source();
    const fine = () => accepted()?.source === source() && !hasError();
    /** Hỏng vì chính mã: hỏi lại vẫn thế, và không đăng được. */
    const codeFault = () =>
        ['compile', 'removed', 'argument'].includes(failure()?.why.reason ?? '');
    const canRetry = () => hostFailed() || (failure() !== null && !codeFault());
    const retry = async () => {
        // Nến đã đổi thì hỏi lại với nến cũ vẫn lệch, như nút của chú giải.
        if (failure()?.why.reason === 'barsChanged') await props.reloadBars();
        void check();
    };
    const blocked = () => {
        // Không kiểm được ở đây thì để máy chủ kiểm.
        if (!current()) return hostFailed() || failure() ? null : 'checking';
        const { valid, usesForeign } = checked()!.found;
        if (!valid || codeFault()) return 'errors';
        return usesForeign ? 'foreign' : null;
    };
    /** Bản đang xem trước, khi đã gắn. */
    const shownInfo = createMemo(() => {
        const info = accepted()?.host.info(PREVIEW_ID);
        return info?.state === 'ready' ? info : null;
    });
    const can = (signal: Signal) =>
        props.onTool !== undefined && shownInfo()?.signals.includes(signal);
    /** Công thức đang soạn, chụp lúc bấm: tên không bao giờ là của bản khác với mã. */
    const toolTarget = (): HandedTarget => ({
        defId: PREVIEW_ID,
        params: runParams(),
        name: buffer().name || checked()?.found.title || t('editor.new'),
        source: source(),
    });
    createEffect(() => noteTyped(source(), blocked() === 'errors'));
    /** Có gọi chỉ báo ẩn: chỉ máy chủ tính được. */
    const onServer = () => shownInfo()?.server || failure()?.why.server;
    const exposed = () =>
        exposedBy(
            current() ? checked()!.found : null,
            accepted()?.source === source() ? shownInfo() : null,
        );
    const marks = createMemo(() =>
        current() ? problems().flatMap(({ at }) => (at ? [at] : [])) : [],
    );
    const errorLines = createMemo(() => new Set(marks().map(({ line }) => line)));

    // --- Mở, lưu -----------------------------------------------------------------------------------

    /** Đang đăng thì chưa mở bản khác: câu trả lời phải về đúng bản đã gửi. */
    const locked = () => {
        if (sending()) say('publish.wait');
        return sending();
    };
    createEffect(
        on(sending, (now, before) => {
            if (before && !now && notice()?.text === t('publish.wait')) setNotice(null);
        }),
    );
    const open = (next: EditorBuffer) => {
        if (locked()) return;
        // Lần đăng chưa rõ kết quả của một nháp thì vẫn nhớ; của chữ chưa lưu thì chữ ấy vừa bị bỏ.
        const { lost } = buffer();
        batch(() => {
            setBuffer({ ...next, lost: lost?.draftId ? lost : null });
            setAsk(null);
            setNotice(null);
            setPublishing(false);
            // Không để hình và bảng của bản trước dưới tên bản này.
            setChecked(null);
            setFailure(null);
            setAccepted(null);
            setResult(null);
        });
        // Cùng mã với bản trước thì hiệu ứng theo `source` không chạy.
        checkSoon();
        code.home();
        queueMicrotask(focusCode);
    };
    const leave = (go: () => void) => {
        if (locked()) return;
        if (isDirty(buffer())) setAsk({ kind: 'discard', go });
        else go();
    };

    let forks = 0;
    onCleanup(() => (forks += 1));
    const fork = async (versionId: number) => {
        const mine = forks;
        say('editor.loading');
        const res = await bundleById(versionId);
        if (mine !== forks) return;
        const version = res.ok
            ? res.data.versions.find((each) => each.versionId === versionId)
            : undefined;
        if (typeof version?.source === 'string') {
            setNotice(null);
            return leave(() => open(forkBuffer(version)));
        }
        const gone = res.ok || res.code.startsWith('INDICATOR_');
        complain(gone ? t('publish.error.SOURCE_NOT_OPEN') : libraryErrorText(res.code, t));
    };
    const openTarget = (target: EditorTarget) => {
        forks += 1;
        if (target.kind === 'fork') return void fork(target.versionId);
        if (target.kind === 'new') return leave(() => open(newBuffer(STARTERS[props.locale])));
        if (target.id === buffer().draftId) return;
        const draft = getDraft(target.id, storage);
        if (draft === null) return complain(t('editor.draftMissing'));
        // Đọc lại: nháp có thể đã đổi trong lúc chờ trả lời.
        leave(() => open(draftBuffer(getDraft(draft.id, storage) ?? draft)));
    };
    createEffect(
        on(
            () => props.request?.n,
            () => {
                if (props.request) openTarget(props.request);
            },
        ),
    );

    /** Đang tự ghi: thông báo đổi nháp là của chính mình. */
    let writing = false;
    /** Bản đang mở vừa lưu hay vừa mất nháp: lần đăng chưa rõ kết quả của nó đi theo. */
    const become = (next: EditorBuffer) => {
        const { draftId, lost, level, published } = buffer();
        const kept = draftId === null || next.draftId === null;
        const moved = lost?.draftId === draftId && kept;
        // Sang nháp hay chỉ báo khác thì phải chọn lại "mở": đã đăng mở là không rút lại được.
        const elsewhere =
            (!kept && next.draftId !== draftId) ||
            next.published?.indicatorId !== published?.indicatorId;
        setBuffer({
            ...next,
            level: elsewhere && level === 'OPEN' ? null : level,
            lost: moved ? { ...lost!, draftId: next.draftId } : lost,
        });
    };
    /** Nháp đang mở có thể vừa đổi hay bị xoá ở nơi khác. */
    const follow = () => {
        const now = buffer();
        if (now.draftId === null || writing) return;
        const stored = getDraft(now.draftId, storage);
        if (stored === null)
            become({
                ...now,
                draftId: null,
                savedSource: null,
                savedParams: {},
                openedAt: null,
            });
        else if (!isDirty(now)) become(draftBuffer(stored));
    };
    follow();
    onCleanup(
        onDraftsChange((changed) => {
            if (changed === buffer().draftId) follow();
        }),
    );

    const saveTo = (draft: Draft): Draft | null => {
        writing = true;
        const outcome = saveDraft(draft, storage);
        writing = false;
        if (outcome === 'saved') return getDraft(draft.id, storage);
        if (outcome === 'full') complain(t('editor.draftsFull', { max: MAX_DRAFTS }));
        else complain(t(outcome === 'tooLarge' ? 'editor.tooLarge' : 'editor.saveFailed'));
        return null;
    };
    /** `to`: ghi đè nháp này; `null` là nháp mới. */
    const write = (
        to: string | null,
        name: string,
        published: Draft['published'],
        after?: () => void,
    ) => {
        const { source, params, derivedFrom } = buffer();
        const base = (to !== null && getDraft(to, storage)) || newDraft({ name, source });
        setAsk(null);
        const saved = saveTo({
            ...base,
            id: to ?? base.id,
            name,
            source,
            params,
            derivedFrom,
            published,
        });
        if (saved === null) return;
        // Đọc lại từ kho nên `openedAt` là giờ của lần lưu này.
        become(draftBuffer(saved));
        say('editor.saved');
        after?.();
    };
    const askName = (after?: () => void) => setAsk({ kind: 'name', name: buffer().name, after });
    const save = (after?: () => void, overwrite = false) => {
        const now = buffer();
        if (now.draftId === null) return askName(after);
        const theirs = changedDraft(now.draftId, now.openedAt, storage);
        // Nơi khác chỉ đổi tên hay đăng thì giữ cả hai, không cần hỏi.
        if (theirs && !overwrite && !asOpened(theirs, now))
            return setAsk({ kind: 'changed', after });
        const published = now.published ?? theirs?.published ?? null;
        write(now.draftId, theirs?.name ?? now.name, published, after);
    };
    const takenNames = () => loadDrafts(storage).map(({ name }) => name);
    const saveNew = (name: string, after?: () => void) => {
        // Bản khác của một nháp đã đăng là chỉ báo khác; nháp bị xoá ở nơi khác thì vẫn là nó.
        const { draftId, published } = buffer();
        write(null, name, draftId === null ? published : null, after);
    };
    const onName = (name: string, after?: () => void) => {
        const taken = loadDrafts(storage).find((each) => nameKey(each.name) === nameKey(name));
        if (taken) setAsk({ kind: 'taken', name, id: taken.id, after });
        else saveNew(name, after);
    };
    const replaceDraft = (target: string, name: string, after?: () => void) => {
        const { draftId, derivedFrom, published } = buffer();
        // Mã ẩn vừa mở lại chưa có nháp nào: chỉ báo của nó đi theo, như `saveNew`.
        const linked = draftId === null ? published : null;
        // Bản sửa của người khác không đăng tiếp được vào chỉ báo cũ.
        const theirs = derivedFrom ? null : getDraft(target, storage)?.published;
        write(target, name, linked ?? theirs ?? null, after);
    };

    const addToChart = () => {
        const add = () => {
            const { draftId, name } = buffer();
            const outcome = props.addToChart(`custom:${draftId!}`);
            if (outcome === 'present') say('editor.onChart');
            else if (outcome === 'added') setNotice({ text: tt('indicators.addedOne', { name }) });
            else complain(tt('indicators.limit', { max: MAX_INDICATORS }));
        };
        if (buffer().draftId === null || isDirty(buffer())) save(add);
        else add();
    };

    const link = ({ indicatorId, slug }: Published, name: string, sent: EditorBuffer) => {
        const published = { indicatorId, slug };
        // Lưu lần đầu trong lúc chờ thì nháp vừa có là của bản đã gửi; lưu thành bản khác thì không.
        const target = sent.draftId ?? buffer().draftId;
        if (buffer().lost?.draftId === target) setBuffer({ ...buffer(), lost: null });
        const now = buffer();
        const stored = target === null ? null : getDraft(target, storage);
        const same = now.draftId === target || now.draftId === null;
        if (same) setBuffer({ ...now, published, level: null });
        if (stored === null) {
            if (!same) return;
            const taken = takenNames();
            const clash = taken.some((each) => nameKey(each) === nameKey(name));
            return write(null, clash ? copyName(name, taken) : name, published);
        }
        const saved = saveTo({ ...stored, published });
        // Bản đã đổi ở nơi khác thì vẫn phải hỏi ở lần lưu sau.
        if (same && saved && stored.updatedAt === now.openedAt)
            setBuffer({ ...buffer(), openedAt: saved.updatedAt });
    };
    // Bảng đã đóng thì hiệu ứng tự cất không còn chạy.
    const keep = () => setKept(storeBuffer(buffer()));
    latest = {
        onPublished: (...answer) => {
            link(...answer);
            keep();
        },
        onLost: (lost) => {
            setBuffer({ ...buffer(), lost });
            keep();
        },
        onLevel: (level) => {
            setBuffer({ ...buffer(), level });
            keep();
        },
    };

    const format = () => {
        const text = source();
        const next = formatSource(text);
        if (next === text) return code.focus();
        // Định dạng giữ nguyên số dòng: con trỏ ở lại dòng cũ.
        const line = text.slice(0, code.caret()).split('\n').length;
        code.replace(0, text.length, next);
        const at = next.split('\n').slice(0, line).join('\n').length;
        code.select(at, at);
    };

    const onKeyDown = (event: KeyboardEvent) => {
        const mod = event.ctrlKey || event.metaKey;
        // Trình duyệt tự điền ô thì phát phím không có `key`.
        const key = event.key?.toLowerCase();
        if (mod && !event.altKey && !event.shiftKey && key === 's') {
            event.preventDefault();
            if (!event.repeat) save();
        }
        // Esc đóng ngăn kéo điện thoại, Ctrl+K mở bảng lệnh; phím khác không được tới biểu đồ.
        if (key !== 'escape' && !(mod && key === 'k')) event.stopPropagation();
    };
    const onTabKey = (event: KeyboardEvent) => {
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (step === 0) return;
        event.preventDefault();
        const next = TABS[(TABS.indexOf(tab()) + step + TABS.length) % TABS.length]!;
        setTab(next);
        document.getElementById(`${id}-${next}`)?.focus();
    };

    // --- Dựng --------------------------------------------------------------------------------------

    const Action = (own: {
        text: string;
        run: () => void;
        primary?: boolean;
        pressed?: boolean;
        disabled?: boolean;
    }) => (
        <button
            type="button"
            class="btn"
            classList={{ 'btn-primary': own.primary, 'btn-secondary': !own.primary }}
            aria-pressed={own.pressed}
            disabled={own.disabled}
            onClick={() => own.run()}
        >
            {own.text}
        </button>
    );
    const NameForm = (own: { name: string; after?: () => void }) => {
        let field!: HTMLInputElement;
        queueMicrotask(() => {
            field.focus();
            field.select();
        });
        return (
            <form
                class="editor-ask name-field"
                onSubmit={(event) => {
                    event.preventDefault();
                    const name = field.value.trim();
                    if (name) onName(name, own.after);
                    else field.focus();
                }}
                on:keydown={(event) => {
                    if (event.key !== 'Escape' || event.isComposing) return;
                    event.preventDefault();
                    setAsk(null);
                }}
            >
                <input
                    ref={field}
                    type="text"
                    maxLength={60}
                    required
                    aria-label={t('editor.name')}
                    placeholder={t('editor.name')}
                    value={own.name}
                />
                <button type="submit" class="btn btn-primary">
                    {t('editor.save')}
                </button>
                <Action text={tt('settings.cancel')} run={() => setAsk(null)} />
            </form>
        );
    };
    const Question = (own: { text: string; children: JSX.Element }) => (
        <div class="editor-ask" role="group" aria-label={own.text}>
            <p role="alert">{own.text}</p>
            {own.children}
        </div>
    );
    const question = (now: Ask): JSX.Element => {
        if (now.kind === 'name') return <NameForm name={now.name} after={now.after} />;
        if (now.kind === 'discard')
            return (
                <Question text={t('editor.discardAsk')}>
                    <Action text={t('editor.keep')} run={() => setAsk(null)} primary />
                    <Action text={t('editor.discard')} run={now.go} />
                </Question>
            );
        if (now.kind === 'changed')
            return (
                <Question text={t('editor.changedAsk')}>
                    <Action text={t('editor.saveAs')} run={() => askName(now.after)} primary />
                    <Action text={t('editor.overwrite')} run={() => save(now.after, true)} />
                </Question>
            );
        const free = copyName(now.name, takenNames());
        return (
            <Question text={t('editor.nameTaken', { name: now.name })}>
                <Action
                    text={t('editor.useName', { name: free })}
                    run={() => saveNew(free, now.after)}
                    primary
                />
                <Action
                    text={t('editor.replace')}
                    run={() => replaceDraft(now.id, now.name, now.after)}
                />
            </Question>
        );
    };
    const toolbar = () => (
        <div class="editor-row">
            <strong class="editor-name">
                <bdi>{buffer().name || t('editor.new')}</bdi>
            </strong>
            {/* Bản sửa vừa mở và nháp bị xoá ở nơi khác cũng chưa có ở đâu cả. */}
            <Show when={isDirty(buffer())}>
                <span class="editor-unsaved">{t('editor.unsaved')}</span>
            </Show>
            <MenuButton
                class="btn btn-secondary"
                label={t('editor.open')}
                disabled={sending()}
                menu={(close) => {
                    const item = (name: string, target: EditorTarget, active = false) => (
                        <button
                            type="button"
                            role="menuitem"
                            class="flyout-item"
                            classList={{ active }}
                            onClick={() => {
                                close();
                                openTarget(target);
                            }}
                        >
                            <bdi>{name}</bdi>
                        </button>
                    );
                    return (
                        <>
                            {item(t('editor.new'), { kind: 'new' })}
                            <MenuSeparator />
                            <For
                                each={loadDrafts(storage)}
                                fallback={<p class="editor-note">{t('mine.empty')}</p>}
                            >
                                {(draft) =>
                                    item(
                                        draft.name,
                                        { kind: 'draft', id: draft.id },
                                        draft.id === buffer().draftId,
                                    )
                                }
                            </For>
                        </>
                    );
                }}
            >
                {t('editor.open')}
            </MenuButton>
            <Action text={t('editor.save')} run={save} />
            <Show when={buffer().draftId !== null}>
                <Action text={t('editor.saveAs')} run={askName} />
            </Show>
            {/* Form đăng che ô mã: không sửa thứ không nhìn thấy. */}
            <Action text={t('editor.format')} run={format} disabled={publishing()} />
            <Action
                text={t('editor.find')}
                run={() => setFinding(!finding())}
                pressed={finding()}
                disabled={publishing()}
            />
            <Action text={t('editor.addToChart')} run={addToChart} primary />
            {/* Theo bản chạy được gần nhất: đang gõ dở thì nút tắt chứ không biến mất. */}
            <Show when={can('FILTER') || can('COLUMN')}>
                <Action
                    text={t('editor.scan')}
                    run={() => props.onScan!(toolTarget())}
                    disabled={!fine()}
                />
            </Show>
            <Show when={can('BUY')}>
                <Action
                    text={t('editor.test')}
                    run={() => props.onTool!('tester', toolTarget())}
                    disabled={!fine()}
                />
            </Show>
            <Show when={can('FILTER')}>
                <Action
                    text={t('editor.alert')}
                    run={() => {
                        const { symbol } = props.chart!;
                        props.onTool!('alerts', { kind: 'FORMULA', symbol, target: toolTarget() });
                    }}
                    disabled={!fine() || !props.chart}
                />
            </Show>
            <Action
                text={t('publish.open')}
                run={() => setPublishing(!publishing())}
                pressed={publishing()}
                disabled={sending()}
            />
        </div>
    );

    /** Kết quả của đúng mã và khung đang mở; mã đang gõ hỏng thì vẫn là bản chạy được gần nhất. */
    const shown = () => {
        const [now, chart] = [result(), props.chart];
        const same =
            chart?.symbol === now?.chart.symbol && chart?.timeframe === now?.chart.timeframe;
        return same ? now : null;
    };
    const results = () => (
        <div class="editor-results-view">
            <Show when={shown() && hasError()}>
                <p class="editor-note warn" role="status">
                    {t('results.stale')}
                </p>
            </Show>
            <Show when={shown()?.output.truncated}>
                <p class="editor-note warn">{t('editor.truncated')}</p>
            </Show>
            <Switch
                fallback={
                    <p class="editor-note" role="status">
                        {t(hasError() ? 'results.none' : 'results.running')}
                    </p>
                }
            >
                <Match when={!props.chart?.bars.length}>
                    <p class="editor-note">{t('results.noBars')}</p>
                </Match>
                <Match when={shown()}>
                    {(now) => <ResultsTable result={now()} locale={props.locale} t={t} />}
                </Match>
            </Switch>
        </div>
    );

    return (
        <div class="formula-editor">
            <Show when={props.view === 'results'}>{results()}</Show>
            <div class="editor-main" hidden={props.view === 'results'} on:keydown={onKeyDown}>
                {toolbar()}
                <Show when={ask()} keyed>
                    {question}
                </Show>
                <Show when={notice()}>
                    {(now) => (
                        <p
                            class="editor-note"
                            classList={{ bad: now().bad }}
                            role={now().bad ? 'alert' : 'status'}
                        >
                            {now().text}
                        </p>
                    )}
                </Show>
                <Show when={!kept() && isDirty(buffer())}>
                    <p class="editor-note warn">{t('editor.notKept')}</p>
                </Show>
                <Show when={publishing()}>
                    <PublishDialog
                        locale={props.locale}
                        buffer={buffer()}
                        blocked={blocked()}
                        exposed={exposed()}
                        onPublished={(...answer) => latest.onPublished(...answer)}
                        onLost={(lost) => latest.onLost(lost)}
                        onLevel={(level) => latest.onLevel(level)}
                        onOpen={(next) => leave(() => open(next))}
                        onClose={() => setPublishing(false)}
                    />
                </Show>
                <div class="editor-columns" hidden={publishing()}>
                    <div class="editor-code">
                        <Show when={buffer().derivedFrom}>
                            {(from) => (
                                <p class="editor-note">{t('editor.basedOn', { ...from() })}</p>
                            )}
                        </Show>
                        <Show when={finding()}>
                            <FindBar
                                source={source()}
                                code={code}
                                t={t}
                                onMatches={(list, at) => setMatches({ list, at })}
                                onClose={() => {
                                    setFinding(false);
                                    code.focus();
                                }}
                            />
                        </Show>
                        <CodeInput
                            source={source()}
                            onInput={(text) => {
                                setNotice(null);
                                setBuffer({ ...buffer(), source: text });
                            }}
                            known={known()}
                            errors={marks()}
                            errorLines={errorLines()}
                            matches={matches().list}
                            match={matches().at}
                            debugLine={debugLine()}
                            t={t}
                            api={(api) => (code = api)}
                        />
                        <div class="editor-status">
                            <DiagnosticList
                                problems={problems()}
                                fine={fine()}
                                t={t}
                                onJump={({ start, end }) => code.select(start, end)}
                            />
                            <Show when={canRetry()}>
                                <Action text={tt('legend.retry')} run={() => void retry()} />
                            </Show>
                            <Show when={onServer()}>
                                <p class="editor-note">{t('editor.serverRun')}</p>
                            </Show>
                            <Show when={checked()?.found.usesForeign}>
                                <p class="editor-note warn">{t('editor.foreign')}</p>
                            </Show>
                            <Show when={props.view === 'editor' && shown()?.output.truncated}>
                                <p class="editor-note warn">{t('editor.truncated')}</p>
                            </Show>
                        </div>
                    </div>
                    <div class="editor-side">
                        <div
                            class="tabs editor-tabs"
                            role="tablist"
                            aria-label={t('editor.title')}
                            on:keydown={onTabKey}
                        >
                            <For each={TABS}>
                                {(each) => (
                                    <button
                                        type="button"
                                        role="tab"
                                        id={`${id}-${each}`}
                                        class="tab"
                                        aria-selected={tab() === each}
                                        aria-controls={`${id}-side`}
                                        tabIndex={tab() === each ? 0 : -1}
                                        onClick={() => setTab(each)}
                                    >
                                        {t(`editor.${each}`)}
                                    </button>
                                )}
                            </For>
                        </div>
                        <div
                            id={`${id}-side`}
                            class="editor-side-body"
                            role="tabpanel"
                            aria-labelledby={`${id}-${tab()}`}
                            // Bảng hàm không có gì nhận tiêu điểm: bàn phím cuộn nó qua khung này.
                            tabIndex={tab() === 'reference' ? 0 : undefined}
                        >
                            {/* Ẩn chứ không gỡ: dựng lại biểu đồ là mất chỗ đang xem. */}
                            <div class="editor-preview-tab" hidden={tab() !== 'preview'}>
                                <PreviewChart
                                    locale={props.locale}
                                    instance={accepted() && instance()}
                                    bars={props.chart?.bars}
                                    barsRef={props.chart?.ref}
                                    label={t('editor.preview')}
                                />
                            </div>
                            <Switch>
                                <Match when={tab() === 'params'}>
                                    <ParameterPanel
                                        inputs={checked()?.found.inputs ?? []}
                                        values={runParams()}
                                        onChange={(name, value) =>
                                            setBuffer({
                                                ...buffer(),
                                                params: { ...buffer().params, [name]: value },
                                            })
                                        }
                                        t={tt}
                                        locale={props.locale}
                                    />
                                </Match>
                                <Match when={tab() === 'reference'}>
                                    <FunctionReference t={t} />
                                </Match>
                                <Match when={tab() === 'debug' && onServer()}>
                                    <p class="editor-note">{t('editor.debugHidden')}</p>
                                </Match>
                                <Match when={tab() === 'debug'}>
                                    <DebugPanel
                                        loadHost={() => props.loadHost()}
                                        source={source()}
                                        params={runParams()}
                                        chart={props.chart}
                                        fine={fine()}
                                        onLine={setDebugLine}
                                        locale={props.locale}
                                        t={t}
                                        tt={tt}
                                    />
                                </Match>
                            </Switch>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
