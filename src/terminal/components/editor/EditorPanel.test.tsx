// @vitest-environment happy-dom
// Trình soạn với `Workbench` giả: mỗi lần kiểm, gắn hay gỡ lỗi chờ tới khi test trả lời.
import { createStore } from 'solid-js/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library';
import type { Bar } from '@merix/chart';
import type {
    Checked,
    DebugStep,
    Described,
    Failure,
    Ran,
    UserInfo,
    Workbench,
} from '../../formula/protocol';
import { PREVIEW_ID } from '../../formula/protocol';
import { terminalT } from '../../i18n';
import { editorT } from '../../i18n/editor';
import { DRAFT_PREFIX, getDraft, loadDrafts, newDraft, saveDraft } from '../../indicators/drafts';
import { fakeUserHost, failed, output, plot, ran, ready } from '../../indicators/fakeUserHost';
import { setUserHost } from '../../indicators/user';
import { STARTERS } from '../../editor/starter';
import { EditorPanel, type EditorPanelProps } from './EditorPanel';

const t = editorT('vi');
const tt = terminalT('vi');
const STARTER = STARTERS.vi;

const preview = vi.hoisted(() => ({ props: undefined as unknown }));
vi.mock('./PreviewChart', () => ({
    PreviewChart: (props: unknown) => {
        preview.props = props;
        return <p class="fake-preview" />;
    },
}));

const library = vi.hoisted(() => ({
    bundleById: vi.fn(),
    myIndicators: vi.fn(),
    publishNew: vi.fn(),
    publishVersion: vi.fn(),
    ownSource: vi.fn(),
}));
vi.mock('../../../library/client', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    ...library,
}));

const DAY = 86_400_000;
const bars = (count: number): Bar[] =>
    Array.from({ length: count }, (_, i) => ({
        time: Date.UTC(2026, 0, 1) + i * DAY,
        open: i,
        high: i,
        low: i,
        close: i + 0.5,
        volume: 100,
        isClosed: true,
    }));

const checkedOk = (patch: Partial<Checked> = {}): Checked => ({
    ok: true,
    title: 'Đường của tôi',
    overlay: true,
    inputs: [],
    functions: [],
    imports: [],
    usesForeign: false,
    diagnostics: [],
    valid: true,
    ...patch,
});
const error = (code: string, line: number, column: number, offset: number) => ({
    code,
    severity: 'error' as const,
    message: 'English only',
    start: { line, column, offset },
    end: { line, column: column + 3, offset: offset + 3 },
});

function memoryStorage() {
    const data = new Map<string, string>();
    const storage = {
        data,
        refuse: false,
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => {
            if (storage.refuse) throw new DOMException('full', 'QuotaExceededError');
            data.set(k, v);
        },
        removeItem: (k: string) => void data.delete(k),
        clear: () => data.clear(),
        key: (i: number) => [...data.keys()][i] ?? null,
        get length() {
            return data.size;
        },
    };
    return storage;
}

/** Lời gọi đang chờ, trả lời bằng tay. */
interface Call<T> {
    source: string;
    answer(reply: T | Failure): Promise<void>;
}
const tick = () => vi.advanceTimersByTimeAsync(0);

function fakeWorkbench() {
    const infos: Record<string, UserInfo> = {};
    const fake = fakeUserHost(infos);
    const checks: Call<Checked>[] = [];
    const previews: Call<Described>[] = [];
    const debugs: (Call<DebugStep> & { to?: string; bar?: number })[] = [];
    const later = <T,>(list: Call<T>[], source: string, more = {}) =>
        new Promise<T | Failure>((resolve) => {
            const answer = async (reply: T | Failure) => {
                resolve(reply);
                await tick();
            };
            list.push({ source, ...more, answer });
        });
    const debugStop = vi.fn();
    const workbench: Workbench = {
        ...fake.host,
        check: (source) => later(checks, source),
        setPreview: (source) => later(previews, source),
        debugStart: (source) => later(debugs, source),
        debugStep: (to, bar) => later(debugs, '', { to, bar }),
        debugStop,
        serverTarget: async () => failed('unsupported'),
        testRun: async () => failed('unsupported'),
    };
    return {
        workbench,
        checks,
        previews,
        debugs,
        debugStop,
        runs: fake.runs,
        /** Trả lời lần kiểm và lần gắn gần nhất như một công thức chạy được. */
        async accept(patch: Partial<Checked> = {}, info: Parameters<typeof ready>[0] = {}) {
            const checked = checkedOk(patch);
            await checks.at(-1)!.answer(checked);
            infos[PREVIEW_ID] = ready({ inputs: checked.inputs, rev: previews.length, ...info });
            await previews.at(-1)!.answer({ ...checked, sample: output(), signals: [] });
        },
    };
}

let storage: ReturnType<typeof memoryStorage>;
let bench: ReturnType<typeof fakeWorkbench>;
let addToChart: ReturnType<typeof vi.fn<EditorPanelProps['addToChart']>>;
const reloadBars = vi.fn<EditorPanelProps['reloadBars']>();

function open(patch: Partial<EditorPanelProps> = {}) {
    const [props, setProps] = createStore<EditorPanelProps>({
        locale: 'vi',
        storage: storage as unknown as Storage,
        view: 'editor',
        loadHost: async () => bench.workbench,
        chart: { symbol: 'FPT', timeframe: '1D', bars: bars(300) },
        request: null,
        addToChart,
        reloadBars,
        ...patch,
    });
    render(() => <EditorPanel {...props} />);
    return setProps;
}
/** `hidden`: form đăng che ô mã. */
const code = () =>
    screen.getByRole<HTMLTextAreaElement>('textbox', { name: t('editor.code'), hidden: true });
function type(text: string, init: InputEventInit = {}) {
    const el = code();
    el.value = text;
    el.setSelectionRange(text.length, text.length);
    el.dispatchEvent(new InputEvent('input', { bubbles: true, ...init }));
}
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const wait = (ms = 300) => vi.advanceTimersByTimeAsync(ms);
/** Trả lời lần chạy gần nhất; host giả chờ bằng đồng hồ, mà đồng hồ ở đây là giả. */
const answerRun = async (reply: Ran | Failure) => {
    void bench.runs.at(-1)!.answer(reply);
    await tick();
};
/** Lưu lần đầu với tên này. */
function saveAs(name: string) {
    fireEvent.click(button(t('editor.save')));
    const field = screen.getByRole('textbox', { name: t('editor.name') });
    fireEvent.input(field, { target: { value: name } });
    fireEvent.submit(field.closest('form')!);
}
const seed = (name: string, source: string) => {
    const draft = newDraft({ name, source });
    saveDraft(draft, storage as unknown as Storage);
    return getDraft(draft.id, storage as unknown as Storage)!;
};
const stored = () => loadDrafts(storage as unknown as Storage);

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-30T03:00:00Z'));
    sessionStorage.clear();
    storage = memoryStorage();
    bench = fakeWorkbench();
    setUserHost(bench.workbench);
    addToChart = vi.fn<EditorPanelProps['addToChart']>(() => 'added');
    for (const each of [reloadBars, ...Object.values(library)]) each.mockReset();
    reloadBars.mockResolvedValue();
    library.myIndicators.mockResolvedValue({ ok: true, data: [] });
});
afterEach(() => {
    cleanup();
    setUserHost(null);
    vi.useRealTimers();
});

describe('checking what is typed', () => {
    it('errors show translated with line and column and jump on click', async () => {
        open();
        type('indicator("A")\nplot(abc)');
        await wait();
        await bench.checks.at(-1)!.answer(
            checkedOk({
                valid: false,
                diagnostics: [{ ...error('FL2001', 2, 6, 20), name: 'abc' }],
            }),
        );
        const item = button(/Dòng 2, cột 6/);
        expect(item.textContent).toContain('Tên này chưa được khai báo: “abc”.');
        expect(screen.queryByText(/English only/)).toBeNull();
        expect(bench.previews).toHaveLength(0);
        fireEvent.click(item);
        expect(document.activeElement).toBe(code());
        expect([code().selectionStart, code().selectionEnd]).toEqual([20, 23]);
        expect(document.querySelector('.code-error')?.textContent).toBe('abc');
        // Đang gõ tiếp: chỗ sai cũ không còn đúng chữ nên thôi gạch.
        type('indicator("A")\nplot( abc)');
        expect(document.querySelector('.code-error')).toBeNull();
    });

    it('errors that read the same at the same place show once', async () => {
        open();
        type('crossover(');
        await wait();
        const same = error('FL3002', 1, 1, 0);
        await bench.checks.at(-1)!.answer(
            checkedOk({
                valid: false,
                diagnostics: [
                    { ...same, name: 'missing a' },
                    { ...same, name: 'missing b' },
                    error('FL3002', 1, 5, 4),
                ],
            }),
        );
        expect(screen.getAllByRole('button', { name: /^Dòng 1/ })).toHaveLength(2);
    });

    it('a warning says that it is one, an error does not', async () => {
        open();
        type('plot(close)');
        await wait();
        await bench.checks.at(-1)!.answer(
            checkedOk({
                valid: false,
                diagnostics: [
                    { ...error('FL3002', 1, 1, 0), severity: 'warning' },
                    error('FL3002', 1, 6, 5),
                ],
            }),
        );
        expect(button(/^Cảnh báo Dòng 1, cột 1/)).toBeTruthy();
        expect(button(/^Dòng 1, cột 6/)).toBeTruthy();
    });

    it('asks once typing stops, not on every key', async () => {
        open();
        await wait();
        const before = bench.checks.length;
        type('a');
        await wait(200);
        type('ab');
        await wait(200);
        expect(bench.checks).toHaveLength(before);
        await wait(100);
        expect(bench.checks.slice(before).map((each) => each.source)).toEqual(['ab']);
    });

    it('a stale check never replaces a newer one', async () => {
        open();
        type('old');
        await wait();
        const old = bench.checks.at(-1)!;
        type('new');
        await wait();
        await bench.checks
            .at(-1)!
            .answer(checkedOk({ valid: false, diagnostics: [error('FL3003', 1, 1, 0)] }));
        await old.answer(checkedOk({ valid: false, diagnostics: [error('FL2006', 1, 1, 0)] }));
        expect(screen.getByText(/Không có hàm này/)).toBeTruthy();
        expect(screen.queryByText(/phải bắt đầu bằng dòng/)).toBeNull();
    });

    it('runs the preview only after it was accepted', async () => {
        open();
        await wait();
        await bench.checks.at(-1)!.answer(checkedOk());
        expect(bench.runs).toHaveLength(0);
        await bench.previews.at(-1)!.answer(failed('offline'));
        expect(bench.runs).toHaveLength(0);
        expect(screen.getByText(new RegExp(tt('legend.user.offline')))).toBeTruthy();
        type(STARTER + ' ');
        await wait();
        await bench.accept();
        expect(bench.runs.map(({ defId }) => defId)).toEqual([PREVIEW_ID]);
        expect(screen.getByText(t('editor.noErrors'))).toBeTruthy();
    });

    it('tells the host which bars the formula runs on', async () => {
        const ref = {
            symbol: 'FPT',
            timeframe: '1D',
            lastSession: '2026-01-05',
            priceBasis: null,
            plain: true,
        };
        open({ chart: { symbol: 'FPT', timeframe: '1D', bars: bars(3), ref } });
        await wait();
        await bench.accept();
        expect(bench.runs.map((run) => run.ref)).toEqual([ref]);
    });

    it('preview passes the bar reference', () => {
        const ref = {
            symbol: 'FPT',
            timeframe: '1D',
            lastSession: '2026-01-05',
            priceBasis: null,
            plain: true,
        };
        open({ chart: { symbol: 'FPT', timeframe: '1D', bars: bars(3), ref } });
        expect((preview.props as { barsRef: unknown }).barsRef).toEqual(ref);
    });

    it('an error the server found without a line says so', async () => {
        open();
        await wait();
        await bench.checks.at(-1)!.answer(checkedOk());
        await bench.previews.at(-1)!.answer(failed('compile'));
        expect(screen.getByText(t('publish.error.SOURCE_INVALID'))).toBeTruthy();
        expect(screen.queryByRole('button', { name: tt('legend.retry') })).toBeNull();
    });

    it('prices that changed are loaded again before the formula is', async () => {
        const setProps = open();
        await wait();
        await bench.accept();
        await answerRun(failed('barsChanged'));
        reloadBars.mockImplementation(async () =>
            setProps({ chart: { symbol: 'FPT', timeframe: '1D', bars: bars(301) } }),
        );
        fireEvent.click(button(tt('legend.retry')));
        await tick();
        expect(reloadBars).toHaveBeenCalledOnce();
        expect(bench.runs.at(-1)!.bars).toHaveLength(301);
        // Nến không đổi gì thì vẫn phải hỏi lại.
        expect(bench.checks).toHaveLength(2);
        await answerRun(failed('busy'));
        fireEvent.click(button(tt('legend.retry')));
        await tick();
        expect(reloadBars).toHaveBeenCalledOnce();
        expect(bench.checks).toHaveLength(3);
    });

    it('an import that is missing or removed is named at its line', async () => {
        open();
        const source = 'indicator("A")\nimport rsi_plus@1.0.0 as r';
        type(source);
        await wait();
        const imports = [
            { alias: 'r', slug: 'rsi_plus', version: '1.0.0', start: 15, end: source.length },
        ];
        await bench.checks.at(-1)!.answer(checkedOk({ imports }));
        await bench.previews.at(-1)!.answer({
            ...failed('removed'),
            problems: [{ ref: 'rsi_plus@1.0.0', code: 'INDICATOR_REMOVED' }],
        });
        const item = button(/Dòng 2, cột 1/);
        expect(item.textContent).toContain(t('editor.importRemoved', { ref: 'rsi_plus@1.0.0' }));
    });

    it('says what foreign and too much output mean', async () => {
        open();
        await wait();
        await bench.accept({ usesForeign: true });
        await answerRun(ran(output({ truncated: true })));
        expect(screen.getByText(t('editor.foreign'))).toBeTruthy();
        expect(screen.getByText(t('editor.truncated'))).toBeTruthy();
    });

    it('a host that cannot be loaded can be asked again', async () => {
        let fail = true;
        open({
            loadHost: async () => {
                if (fail) throw new Error('chunk failed');
                return bench.workbench;
            },
        });
        await wait();
        fail = false;
        fireEvent.click(button(tt('legend.retry')));
        await wait();
        expect(bench.checks).toHaveLength(1);
    });
});

describe('typing', () => {
    const items = () =>
        screen.queryAllByRole('option').map((each) => each.firstElementChild?.textContent);

    it('offers names, and Enter takes one', async () => {
        open();
        type('plot(cros');
        expect(items()).toContain('crossover');
        fireEvent.keyDown(code(), { key: 'Enter' });
        expect(code().value).toBe('plot(cross');
        expect(items()).toEqual([]);
    });

    it('leaves the caret after the name it put in', () => {
        open();
        type('plot(ma');
        const at = items().indexOf('ema');
        expect(at).toBeGreaterThan(0);
        for (let i = 0; i < at; i++) fireEvent.keyDown(code(), { key: 'ArrowDown' });
        // Trình duyệt thật chỉ được đưa phần đổi ("e"), vì hoàn tác của nó làm mất chữ khi thay cả đoạn.
        const inserted: string[] = [];
        document.execCommand = (_command, _ui, text = '') => {
            inserted.push(text);
            code().setRangeText(text, code().selectionStart, code().selectionEnd, 'end');
            code().dispatchEvent(new InputEvent('input', { bubbles: true }));
            return true;
        };
        fireEvent.keyDown(code(), { key: 'Enter' });
        Reflect.deleteProperty(document, 'execCommand');
        expect(inserted).toEqual(['e']);
        expect(code().value).toBe('plot(ema');
        expect(code().selectionStart).toBe('plot(ema'.length);
    });

    it('a name typed in full leaves Enter to the text', () => {
        open();
        type('plot(close');
        expect(items()).toEqual([]);
    });

    it('Vietnamese composition does not open completion', () => {
        open();
        type('plot(cros', { isComposing: true });
        expect(items()).toEqual([]);
        fireEvent.keyDown(code(), { key: 'Enter', isComposing: true });
        expect(code().value).toBe('plot(cros');
    });

    it('Tab inserts spaces, Escape then Tab leaves the field', () => {
        open();
        type('1');
        expect(fireEvent.keyDown(code(), { key: 'Tab' })).toBe(false);
        expect(code().value).toBe('1    ');
        fireEvent.keyDown(code(), { key: 'Escape' });
        expect(fireEvent.keyDown(code(), { key: 'Tab' })).toBe(true);
        expect(code().value).toBe('1    ');
    });

    it('Tab indents every selected line instead of deleting them', () => {
        open();
        type('a\nb\nc');
        // Chọn bằng bàn phím: danh sách gợi ý của chữ "c" phải đóng, không nhận phím.
        expect(items()).not.toEqual([]);
        expect(fireEvent.keyDown(code(), { key: 'ArrowUp', shiftKey: true })).toBe(true);
        expect(items()).toEqual([]);
        code().setSelectionRange(0, 3);
        fireEvent.keyDown(code(), { key: 'Tab' });
        expect(code().value).toBe('    a\n    b\nc');
    });

    it('shows the signature of the call around the caret', () => {
        open();
        type('sma(close, ');
        expect(document.querySelector('.code-signature')?.textContent).toMatch(/sma.*length: int/);
        expect(document.querySelector('.code-signature strong')?.textContent).toMatch(/length/);
    });

    it('find walks the matches and replaces them all', () => {
        open();
        type('sma + SMA + smart');
        fireEvent.click(button(t('editor.find')));
        const field = screen.getByRole('searchbox', { name: t('find.text') });
        fireEvent.input(field, { target: { value: 'sma' } });
        expect(screen.getByText('1/3')).toBeTruthy();
        fireEvent.keyDown(field, { key: 'Enter' });
        expect(screen.getByText('2/3')).toBeTruthy();
        fireEvent.click(screen.getByRole('checkbox', { name: t('find.word') }));
        fireEvent.input(screen.getByRole('textbox', { name: t('find.replacement') }), {
            target: { value: 'ema' },
        });
        fireEvent.click(button(t('find.replaceAll')));
        expect(code().value).toBe('ema + ema + smart');
    });
});

describe('drafts', () => {
    it('Ctrl+S saves and does not reach the chart', () => {
        const chartKeys = vi.fn();
        document.addEventListener('keydown', chartKeys);
        open();
        type('plot(close)');
        fireEvent.keyDown(code(), { key: 'z', ctrlKey: true });
        expect(fireEvent.keyDown(code(), { key: 's', ctrlKey: true })).toBe(false);
        expect(chartKeys).not.toHaveBeenCalled();
        document.removeEventListener('keydown', chartKeys);
        const field = screen.getByRole('textbox', { name: t('editor.name') });
        fireEvent.input(field, { target: { value: 'Đà giá' } });
        fireEvent.submit(field.closest('form')!);
        expect(stored()).toMatchObject([{ name: 'Đà giá', source: 'plot(close)' }]);
        expect(screen.queryByText(t('editor.unsaved'))).toBeNull();
        // Lần sau không hỏi tên nữa.
        type('plot(open)');
        expect(screen.getByText(t('editor.unsaved'))).toBeTruthy();
        fireEvent.keyDown(code(), { key: 's', ctrlKey: true });
        expect(stored()).toMatchObject([{ name: 'Đà giá', source: 'plot(open)' }]);
    });

    it('opening another draft asks first', async () => {
        const a = seed('A', 'plot(close)');
        const b = seed('B', 'plot(open)');
        const setProps = open({ request: { kind: 'draft', id: a.id, n: 1 } });
        expect(code().value).toBe('plot(close)');
        type('plot(close + 1)');
        setProps('request', { kind: 'draft', id: b.id, n: 2 });
        expect(screen.getByText(t('editor.discardAsk'))).toBeTruthy();
        fireEvent.click(button(t('editor.keep')));
        expect(code().value).toBe('plot(close + 1)');
        setProps('request', { kind: 'draft', id: b.id, n: 3 });
        fireEvent.click(button(t('editor.discard')));
        expect(code().value).toBe('plot(open)');
        // Đúng bản đang mở thì không có gì để hỏi.
        type('plot(open + 1)');
        setProps('request', { kind: 'draft', id: b.id, n: 4 });
        expect(code().value).toBe('plot(open + 1)');
        expect(screen.queryByText(t('editor.discardAsk'))).toBeNull();
    });

    it('the menu opens drafts and starts a new formula', async () => {
        seed('A', 'plot(close)');
        open();
        fireEvent.click(button(t('editor.open')));
        fireEvent.click(await screen.findByRole('menuitem', { name: 'A' }));
        expect(code().value).toBe('plot(close)');
        // Con trỏ ở đầu: ở cuối thì lấy tiêu điểm là cuộn tới dòng cuối của công thức vừa mở.
        expect(code().selectionStart).toBe(0);
        fireEvent.click(button(t('editor.open')));
        fireEvent.click(await screen.findByRole('menuitem', { name: t('editor.new') }));
        expect(code().value).toBe(STARTER);
    });

    it('unsaved text is still there when the panel opens again', () => {
        open();
        type('plot(high)');
        cleanup();
        open();
        expect(code().value).toBe('plot(high)');
        expect(screen.getByText(t('editor.unsaved'))).toBeTruthy();
    });

    it('a name another draft has is replaced only when asked', () => {
        const old = seed('Đà giá', 'plot(close)');
        open();
        type('plot(open)');
        saveAs('đà giá');
        expect(stored()).toHaveLength(1);
        fireEvent.click(button(t('editor.useName', { name: 'đà giá (2)' })));
        expect(
            stored()
                .map((each) => each.name)
                .sort(),
        ).toEqual(['đà giá (2)', 'Đà giá'].sort());
        cleanup();
        sessionStorage.clear();
        open();
        type('plot(low)');
        saveAs('Đà giá');
        fireEvent.click(button(t('editor.replace')));
        expect(stored()).toHaveLength(2);
        expect(getDraft(old.id, storage as unknown as Storage)!.source).toBe('plot(low)');
    });

    it('a full store says so and keeps the text', () => {
        open();
        type('plot(close)');
        storage.refuse = true;
        saveAs('A');
        expect(screen.getByText(t('editor.saveFailed'))).toBeTruthy();
        expect(code().value).toBe('plot(close)');
        expect(screen.getByText(t('editor.unsaved'))).toBeTruthy();
        storage.refuse = false;
        for (let i = 0; i < 100; i++) seed(`Nháp ${i}`, 'x');
        saveAs('A');
        expect(screen.getByText(t('editor.draftsFull', { max: 100 }))).toBeTruthy();
    });

    it('a draft changed elsewhere is not overwritten without asking', () => {
        const draft = seed('A', 'plot(close)');
        open({ request: { kind: 'draft', id: draft.id, n: 1 } });
        type('plot(mine)');
        vi.setSystemTime(new Date('2026-12-30T04:00:00Z'));
        saveDraft({ ...draft, source: 'plot(theirs)' }, storage as unknown as Storage);
        fireEvent.click(button(t('editor.save')));
        expect(screen.getByText(t('editor.changedAsk'))).toBeTruthy();
        expect(stored()).toMatchObject([{ source: 'plot(theirs)' }]);
        fireEvent.click(button(t('editor.overwrite')));
        expect(stored()).toMatchObject([{ source: 'plot(mine)' }]);
        // Đã đọc lại giờ lưu: lần sau không hỏi nữa.
        type('plot(mine2)');
        fireEvent.click(button(t('editor.save')));
        expect(stored()).toMatchObject([{ source: 'plot(mine2)' }]);
    });

    it('a rename elsewhere is kept, and an untouched editor follows the newer text', () => {
        const draft = seed('A', 'plot(close)');
        open({ request: { kind: 'draft', id: draft.id, n: 1 } });
        vi.setSystemTime(new Date('2026-12-30T04:00:00Z'));
        saveDraft({ ...draft, source: 'plot(theirs)' }, storage as unknown as Storage);
        expect(code().value).toBe('plot(theirs)');
        type('plot(mine)');
        vi.setSystemTime(new Date('2026-12-30T05:00:00Z'));
        saveDraft({ ...draft, name: 'B', source: 'plot(theirs)' }, storage as unknown as Storage);
        fireEvent.click(button(t('editor.save')));
        expect(stored()).toMatchObject([{ name: 'B', source: 'plot(mine)' }]);
    });

    it('a draft deleted elsewhere leaves its text here as unsaved', () => {
        const draft = seed('A', 'plot(close)');
        open({ request: { kind: 'draft', id: draft.id, n: 1 } });
        storage.removeItem(DRAFT_PREFIX + draft.id);
        window.dispatchEvent(new StorageEvent('storage', { key: DRAFT_PREFIX + draft.id }));
        expect(code().value).toBe('plot(close)');
        expect(screen.getByText(t('editor.unsaved'))).toBeTruthy();
    });

    it('adding to the chart saves first', () => {
        open();
        type('plot(close)');
        fireEvent.click(button(t('editor.addToChart')));
        const field = screen.getByRole('textbox', { name: t('editor.name') });
        fireEvent.input(field, { target: { value: 'A' } });
        fireEvent.submit(field.closest('form')!);
        expect(addToChart).toHaveBeenCalledWith(`custom:${stored()[0]!.id}`);
        addToChart.mockReturnValue('present');
        fireEvent.click(button(t('editor.addToChart')));
        expect(screen.getByText(t('editor.onChart'))).toBeTruthy();
        addToChart.mockReturnValue('limit');
        fireEvent.click(button(t('editor.addToChart')));
        expect(screen.getByText(tt('indicators.limit', { max: 12 }))).toBeTruthy();
    });

    it('the editor offers only what the formula can do', async () => {
        const [onTool, onScan] = [vi.fn(), vi.fn()];
        const setProps = open({ onTool, onScan });
        const [scan, test, alert] = [t('editor.scan'), t('editor.test'), t('editor.alert')];
        const offered = () =>
            [scan, test, alert].filter((name) => screen.queryByRole('button', { name }));
        const accept = async (
            source: string,
            signals: ('FILTER' | 'COLUMN' | 'BUY')[],
            title: string | null = null,
        ) => {
            type(source);
            await wait();
            await bench.accept({ title }, { signals });
        };
        await accept('plot(close)', []);
        expect(offered()).toEqual([]);
        await accept('column(close)', ['COLUMN']);
        expect(offered()).toEqual([scan]);
        await accept('buy(close > open)', ['BUY']);
        expect(offered()).toEqual([test]);
        await accept('filter(close > open)', ['FILTER']);
        expect(offered()).toEqual([scan, alert]);

        fireEvent.click(button(scan));
        const target = {
            defId: PREVIEW_ID,
            params: {},
            name: t('editor.new'),
            source: 'filter(close > open)',
        };
        expect(onScan).toHaveBeenLastCalledWith(target);
        fireEvent.click(button(alert));
        const asked = { kind: 'FORMULA', symbol: 'FPT', target };
        expect(onTool).toHaveBeenLastCalledWith('alerts', asked);
        const draft = onTool.mock.lastCall![1];
        // Bấm hai lần là hai yêu cầu.
        const first = onScan.mock.calls[0]![0];
        fireEvent.click(button(scan));
        expect(onScan.mock.lastCall![0]).not.toBe(first);

        // Đang gõ dở: nút còn đó nhưng tắt, vì bảng kia sẽ chạy bản cũ.
        type('filter(close > ope');
        expect(button(scan)).toHaveProperty('disabled', true);
        await accept('filter(close > open)', ['FILTER']);
        setProps('chart', null);
        expect(button(scan)).toHaveProperty('disabled', false);
        expect(button(alert)).toHaveProperty('disabled', true);

        // Chưa lưu thì gọi bằng tên khai báo trong mã; đã lưu thì bằng tên đã lưu.
        await accept('indicator("Sóng")', ['FILTER'], 'Sóng');
        fireEvent.click(button(scan));
        const second = onScan.mock.lastCall![0];
        expect(second.name).toBe('Sóng');
        saveAs('Tên mới');
        fireEvent.click(button(scan));
        expect(onScan.mock.lastCall![0].name).toBe('Tên mới');

        // Yêu cầu là bản chụp: đổi tên công thức, sửa mã, đóng trình soạn đều không đụng tới.
        expect([first.name, second.name]).toEqual([t('editor.new'), 'Sóng']);
        expect(draft).toEqual(asked);
        cleanup();
        expect(draft).toEqual(asked);
    });

    it('a fork opens with its origin and keeps it when saved', async () => {
        const version = {
            versionId: 7,
            slug: 'rsi_plus',
            name: 'RSI Plus',
            version: '1.2.0',
            author: { handle: 'an', displayName: 'An' },
            source: 'plot(close)',
        };
        library.bundleById.mockResolvedValue({ ok: true, data: { versions: [version] } });
        const setProps = open({ request: { kind: 'fork', versionId: 7, n: 1 } });
        await tick();
        expect(code().value).toBe('plot(close)');
        const origin = { name: 'RSI Plus', version: '1.2.0', author: 'an' };
        expect(screen.getByText(t('editor.basedOn', origin))).toBeTruthy();
        saveAs('Bản sửa');
        expect(stored()[0]!.derivedFrom).toMatchObject({ versionId: 7, ...origin });

        library.bundleById.mockResolvedValue({ ok: false, status: 404, code: 'INDICATOR_REMOVED' });
        setProps('request', { kind: 'fork', versionId: 8, n: 2 });
        await tick();
        expect(screen.getByText(t('publish.error.SOURCE_NOT_OPEN'))).toBeTruthy();
        expect(code().value).toBe('plot(close)');
    });

    it('text typed while a fork is loading is not thrown away', async () => {
        let arrive = (_: unknown) => {};
        library.bundleById.mockReturnValue(new Promise((done) => (arrive = done)));
        open({ request: { kind: 'fork', versionId: 7, n: 1 } });
        type('plot(typed)');
        arrive({
            ok: true,
            data: { versions: [{ versionId: 7, name: 'A', source: 'x', author: { handle: 'a' } }] },
        });
        await tick();
        expect(code().value).toBe('plot(typed)');
        expect(screen.getByText(t('editor.discardAsk'))).toBeTruthy();
    });
});

describe('publishing', () => {
    const link = { indicatorId: 9, slug: 'ban_a' };
    let answer: (reply: unknown) => Promise<void>;
    beforeEach(() => {
        document.documentElement.dataset.account = '3';
        library.publishNew.mockImplementation(
            () =>
                new Promise((resolve) => {
                    answer = async (reply) => {
                        resolve(reply);
                        await tick();
                    };
                }),
        );
    });
    afterEach(() => {
        delete document.documentElement.dataset.account;
    });
    const published = { ok: true, data: { ...link, versionId: 30, version: '1.0.0' } };
    const toggle = () => button(t('publish.open')) as HTMLButtonElement;
    const submit = () => {
        fireEvent.click(screen.getByRole('radio', { name: t('library.open') }));
        fireEvent.submit(document.querySelector('.editor-publish form')!);
    };
    async function send() {
        await wait();
        await bench.accept();
        fireEvent.click(toggle());
        await tick();
        submit();
        await tick();
        expect(library.publishNew).toHaveBeenCalledOnce();
    }
    const publishedOf = (id: string) => getDraft(id, storage as unknown as Storage)!.published;

    it('links the draft that was sent, and opens no other one meanwhile', async () => {
        const a = seed('Bản A', 'plot(close)');
        const b = seed('Bản B', 'plot(open)');
        const setProps = open({ request: { kind: 'draft', id: a.id, n: 1 } });
        await send();
        // Thư viện và nút bút chì trên biểu đồ cũng yêu cầu mở được.
        setProps('request', { kind: 'draft', id: b.id, n: 2 });
        expect(code().value).toBe('plot(close)');
        expect(screen.getByText(t('publish.wait'))).toBeTruthy();
        for (const name of [t('editor.open'), t('publish.open'), tt('settings.close')])
            expect((button(name) as HTMLButtonElement).disabled, name).toBe(true);

        await answer(published);
        expect(publishedOf(a.id)).toEqual(link);
        expect(publishedOf(b.id)).toBeNull();
        expect(screen.queryByText(t('publish.wait'))).toBeNull();
        expect(toggle().disabled).toBe(false);
        setProps('request', { kind: 'draft', id: b.id, n: 3 });
        expect(code().value).toBe('plot(open)');
    });

    it('a question asked before sending cannot open another draft either', async () => {
        const a = seed('Bản A', 'plot(close)');
        const b = seed('Bản B', 'plot(open)');
        const setProps = open({ request: { kind: 'draft', id: a.id, n: 1 } });
        type('plot(close + 1)');
        setProps('request', { kind: 'draft', id: b.id, n: 2 });
        await send();
        fireEvent.click(button(t('editor.discard')));
        expect(code().value).toBe('plot(close + 1)');
        await answer(published);
        expect([publishedOf(a.id), publishedOf(b.id)]).toEqual([link, null]);
    });

    it('a copy saved meanwhile is not linked', async () => {
        const a = seed('Bản A', 'plot(close)');
        open({ request: { kind: 'draft', id: a.id, n: 1 } });
        await send();
        fireEvent.click(button(t('editor.saveAs')));
        const field = screen.getByRole('textbox', { name: t('editor.name') });
        fireEvent.input(field, { target: { value: 'Bản C' } });
        fireEvent.submit(field.closest('form')!);
        await answer(published);
        const links = stored().map((each) => [each.name, each.published]);
        expect(Object.fromEntries(links)).toEqual({ 'Bản A': link, 'Bản C': null });
        fireEvent.click(button(t('editor.save')));
        expect(stored().find(({ name }) => name === 'Bản C')!.published).toBeNull();
    });

    it('closing and opening the panel does not allow a second request', async () => {
        open();
        type('indicator("A")\nplot(close)');
        await wait();
        await bench.accept();
        fireEvent.click(toggle());
        await tick();
        fireEvent.input(screen.getByLabelText(t('publish.name')), { target: { value: 'Bản A' } });
        submit();
        cleanup();
        open();
        expect(toggle().disabled).toBe(true);
        await answer(published);
        expect(toggle().disabled).toBe(false);
        expect(stored()).toMatchObject([{ name: 'Bản A', published: link }]);
        expect(screen.queryByText(t('editor.unsaved'))).toBeNull();
        fireEvent.click(button(t('editor.save')));
        expect(stored()).toHaveLength(1);
    });

    it('an answer that arrives while the panel is closed is there when it opens', async () => {
        open();
        type('indicator("A")\nplot(close)');
        await wait();
        await bench.accept();
        fireEvent.click(toggle());
        await tick();
        fireEvent.input(screen.getByLabelText(t('publish.name')), { target: { value: 'Bản A' } });
        submit();
        cleanup();
        await answer(published);
        open();
        expect(screen.queryByText(t('editor.unsaved'))).toBeNull();
        fireEvent.click(button(t('editor.save')));
        expect(stored()).toMatchObject([{ name: 'Bản A', published: link }]);
    });

    const lostAnswer = { ok: false, status: 504, code: 'TIMEOUT' };
    const card = {
        ...link,
        latestVersion: '1.0.0',
        latestVersionId: 30,
        name: 'Bản A',
        visibility: 'OPEN',
    };
    const mine = (patch = {}) => ({
        ok: true,
        data: [
            {
                card: { ...card, ...patch },
                state: 'LISTED',
                derivedFromVersionId: null,
                sourceReads: [],
            },
        ],
    });
    const arrived = () => library.myIndicators.mockResolvedValue(mine());

    it('a lost try survives a reload and a visit to another draft', async () => {
        const a = seed('Bản A', 'plot(close)');
        const b = seed('Bản B', 'plot(open)');
        const setProps = open({ request: { kind: 'draft', id: a.id, n: 1 } });
        await send();
        await answer(lostAnswer);
        setProps('request', { kind: 'draft', id: b.id, n: 2 });
        cleanup();
        arrived();
        const again = open();
        fireEvent.click(toggle());
        await tick();
        expect([publishedOf(a.id), publishedOf(b.id)]).toEqual([null, null]);
        again('request', { kind: 'draft', id: a.id, n: 1 });
        fireEvent.click(toggle());
        await tick();
        expect([publishedOf(a.id), publishedOf(b.id)]).toEqual([link, null]);
        expect(
            screen.getByText(t('publish.done', { slug: 'ban_a', version: '1.0.0' })),
        ).toBeTruthy();
        expect(library.publishNew).toHaveBeenCalledOnce();
    });

    it('a lost try goes with unsaved text into its first draft, not into another formula', async () => {
        const publishUnsaved = async () => {
            open();
            type('indicator("A")\nplot(close)');
            await wait();
            await bench.accept();
            fireEvent.click(toggle());
            await tick();
            const name = screen.getByLabelText(t('publish.name'));
            fireEvent.input(name, { target: { value: 'Bản A' } });
            submit();
            await answer(lostAnswer);
            // Đóng form: ô tên của nó trùng nhãn với ô tên nháp.
            fireEvent.click(toggle());
        };
        await publishUnsaved();
        saveAs('Bản A');
        arrived();
        fireEvent.click(toggle());
        await tick();
        expect(stored()).toMatchObject([{ name: 'Bản A', published: link }]);

        cleanup();
        sessionStorage.clear();
        library.myIndicators.mockResolvedValue({ ok: true, data: [] });
        await publishUnsaved();
        fireEvent.click(button(t('editor.open')));
        fireEvent.click(await screen.findByRole('menuitem', { name: t('editor.new') }));
        fireEvent.click(button(t('editor.discard')));
        arrived();
        fireEvent.click(toggle());
        await tick();
        expect(stored()).toHaveLength(1);
        expect(screen.queryByText(/^Đã đăng/)).toBeNull();
    });

    const level = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name });
    const isHidden = () => level(tt('indicator.user.hidden')).checked;
    const press = async () => {
        fireEvent.submit(document.querySelector('.editor-publish form')!);
        await tick();
    };

    it('a level that was picked stays while the formula is fixed, until it is published', async () => {
        const draft = seed('Bản A', 'plot(close)');
        saveDraft({ ...draft, published: link }, storage as unknown as Storage);
        arrived();
        library.publishVersion.mockResolvedValue({
            ok: false,
            status: 400,
            code: 'SOURCE_INVALID',
        });
        open({ request: { kind: 'draft', id: draft.id, n: 1 } });
        await wait();
        await bench.accept();
        fireEvent.click(toggle());
        await tick();
        expect(isHidden()).toBe(false);
        fireEvent.click(level(tt('indicator.user.hidden')));
        await press();
        // Form che ô mã: phải đóng nó mới sửa được, rồi lưu; tải lại trang cũng vậy.
        fireEvent.click(toggle());
        type('plot(open)');
        await wait();
        await bench.accept();
        fireEvent.click(button(t('editor.save')));
        cleanup();
        open();
        await wait();
        await bench.accept();
        fireEvent.click(toggle());
        await tick();
        expect(isHidden()).toBe(true);
        library.publishVersion.mockResolvedValue({
            ok: true,
            data: { ...link, versionId: 31, version: '1.0.1' },
        });
        await press();
        expect(library.publishVersion.mock.lastCall![1]).toMatchObject({ visibility: 'PROTECTED' });

        // Đăng xong thì lần sau lại theo phiên bản mới nhất.
        fireEvent.click(toggle());
        fireEvent.click(toggle());
        await tick();
        expect(isHidden()).toBe(false);
    });

    it('a level that was picked is not for the next formula that is opened', async () => {
        const b = seed('Bản B', 'plot(open)');
        const setProps = open();
        fireEvent.click(toggle());
        await tick();
        fireEvent.click(level(tt('indicator.user.hidden')));
        setProps('request', { kind: 'draft', id: b.id, n: 1 });
        fireEvent.click(toggle());
        await tick();
        expect(isHidden()).toBe(false);
        expect(level(t('library.open')).checked).toBe(false);
    });

    it('a picked open does not follow the text into another draft, a picked hidden does', async () => {
        const draft = seed('Bản A', 'plot(close)');
        open({ request: { kind: 'draft', id: draft.id, n: 1 } });
        const copyWith = async (picked: string, name: string) => {
            fireEvent.click(toggle());
            await tick();
            fireEvent.click(level(picked));
            fireEvent.click(toggle());
            fireEvent.click(button(t('editor.saveAs')));
            const field = screen.getByRole('textbox', { name: t('editor.name') });
            fireEvent.input(field, { target: { value: name } });
            fireEvent.submit(field.closest('form')!);
            fireEvent.click(toggle());
            await tick();
            const open = level(t('library.open')).checked;
            const hidden = isHidden();
            fireEvent.click(toggle());
            return [open, hidden];
        };
        expect(await copyWith(t('library.open'), 'Bản B')).toEqual([false, false]);
        expect(await copyWith(tt('indicator.user.hidden'), 'Bản C')).toEqual([false, true]);
    });

    it('a picked open is dropped when the text takes over a hidden indicator', async () => {
        const old = seed('Bản A', 'plot(close)');
        saveDraft({ ...old, published: link }, storage as unknown as Storage);
        library.myIndicators.mockResolvedValue(mine({ visibility: 'PROTECTED' }));
        open();
        type('plot(open)');
        fireEvent.click(toggle());
        await tick();
        fireEvent.click(level(t('library.open')));
        fireEvent.click(toggle());
        saveAs('Bản A');
        fireEvent.click(button(t('editor.replace')));
        fireEvent.click(toggle());
        await tick();
        expect(isHidden()).toBe(true);
    });

    it('two lost answers: what arrived as open does not undo the choice to hide', async () => {
        const a = seed('Bản A', 'plot(close)');
        const b = seed('Bản B', 'plot(open)');
        const setProps = open({ request: { kind: 'draft', id: a.id, n: 1 } });
        await send();
        await answer(lostAnswer);
        fireEvent.click(level(tt('indicator.user.hidden')));
        await press();
        await answer(lostAnswer);
        // Qua một nháp khác rồi quay lại: chỉ còn lần đăng ấy nhớ mức đã chọn.
        setProps('request', { kind: 'draft', id: b.id, n: 2 });
        setProps('request', { kind: 'draft', id: a.id, n: 3 });
        arrived();
        fireEvent.click(toggle());
        expect(isHidden()).toBe(true);
        await tick();
        expect(publishedOf(a.id)).toEqual(link);
        expect(isHidden()).toBe(true);
        expect(screen.getByText(t('publish.staysOpen', { version: '1.0.0' }))).toBeTruthy();
        expect(screen.queryByText(/^Đã đăng/)).toBeNull();
    });

    it('my hidden source saved over a draft of that name keeps its own indicator', async () => {
        const other = { indicatorId: 4, slug: 'khac' };
        const old = seed('Bản A', 'plot(close)');
        saveDraft({ ...old, published: other }, storage as unknown as Storage);
        library.myIndicators.mockResolvedValue(mine({ visibility: 'PROTECTED' }));
        library.ownSource.mockResolvedValue({ ok: true, data: { source: 'plot(low)' } });
        open();
        fireEvent.click(toggle());
        await tick();
        fireEvent.click(button(`${t('publish.ownSource')} Bản A`));
        await tick();
        saveAs('Bản A');
        fireEvent.click(button(t('editor.replace')));
        expect(getDraft(old.id, storage as unknown as Storage)).toMatchObject({
            source: 'plot(low)',
            published: link,
        });

        // Bản khác của một nháp đã đăng thì không mang chỉ báo của nháp ấy theo.
        const c = seed('Bản C', 'plot(open)');
        saveDraft({ ...c, published: other }, storage as unknown as Storage);
        fireEvent.click(button(t('editor.saveAs')));
        const field = screen.getByRole('textbox', { name: t('editor.name') });
        fireEvent.input(field, { target: { value: 'Bản C' } });
        fireEvent.submit(field.closest('form')!);
        fireEvent.click(button(t('editor.replace')));
        expect(publishedOf(c.id)).toEqual(other);
    });

    it('tells the form what others will see of a hidden formula', async () => {
        const line = (title: string) => plot(title, [1]);
        const sample = output({
            plots: [line('Trên'), line('Trên'), line('')],
            columns: [{ name: 'Đổi' }] as never,
        });
        const input = { type: { kind: 'int' }, defaultValue: 1, span: { start: 0, end: 1 } };
        open();
        await wait();
        await bench.accept(
            {
                inputs: [
                    { ...input, name: 'length', title: 'Độ dài' },
                    { ...input, name: 'k' },
                ] as Checked['inputs'],
                imports: [{ alias: 'r', slug: 'rsi_plus', version: '1.0.0', start: 0, end: 1 }],
            },
            { sample, signals: ['BUY'] },
        );
        fireEvent.click(toggle());
        await tick();
        fireEvent.click(screen.getByRole('radio', { name: tt('indicator.user.hidden') }));
        for (const text of ['Độ dài (length), k', 'Trên, Đổi', 'rsi_plus@1.0.0'])
            expect(
                screen.getByText(new RegExp(`: ${text.replace(/[()]/g, '\\$&')}$`)),
            ).toBeTruthy();
        expect(screen.getByText(t('publish.disclosureSignals'))).toBeTruthy();
    });

    it('my hidden source opens like another draft, asking about unsaved text first', async () => {
        library.myIndicators.mockResolvedValue(mine({ visibility: 'PROTECTED' }));
        library.ownSource.mockResolvedValue({ ok: true, data: { source: 'plot(low)' } });
        open();
        type('plot(typed)');
        fireEvent.click(toggle());
        await tick();
        fireEvent.click(button(`${t('publish.ownSource')} Bản A`));
        await tick();
        expect(code().value).toBe('plot(typed)');
        fireEvent.click(button(t('editor.discard')));
        expect(code().value).toBe('plot(low)');
        expect(document.querySelector('.editor-publish')).toBeNull();
        fireEvent.click(toggle());
        await tick();
        expect(
            screen.getByText(t('publish.nextVersion', { name: 'Bản A', version: '1.0.0' })),
        ).toBeTruthy();
    });

    it('format and find are off while the code is hidden', () => {
        open();
        const off = () =>
            [t('editor.format'), t('editor.find')].map(
                (name) => (button(name) as HTMLButtonElement).disabled,
            );
        expect(off()).toEqual([false, false]);
        fireEvent.click(toggle());
        expect(off()).toEqual([true, true]);
    });
});

describe('a formula that calls a hidden indicator', () => {
    it('a formula calling a hidden indicator says it is sent to the server', async () => {
        open();
        await wait();
        await bench.accept();
        expect(screen.queryByText(t('editor.serverRun'))).toBeNull();
        type(STARTER + ' ');
        await wait();
        await bench.accept({}, { server: true });
        expect(screen.getByText(t('editor.serverRun'))).toBeTruthy();
    });

    it('a refused argument is listed at its line', async () => {
        document.documentElement.dataset.account = '3';
        open();
        await wait();
        await bench.checks.at(-1)!.answer(checkedOk());
        await bench.previews.at(-1)!.answer({
            ...failed('argument'),
            server: true,
            diagnostics: [error('FL5001', 2, 6, 20)],
        });
        expect(button(/Dòng 2, cột 6/).textContent).toContain(t('diag.FL5001'));
        expect(screen.getByText(t('editor.serverRun'))).toBeTruthy();
        // Hỏi lại cũng vẫn sai, và không đăng được.
        expect(screen.queryByRole('button', { name: tt('legend.retry') })).toBeNull();
        fireEvent.click(button(t('publish.open')));
        await tick();
        expect(screen.getByText(t('publish.fixFirst'))).toBeTruthy();
        delete document.documentElement.dataset.account;
    });

    it('says so too when the first request to the server fails', async () => {
        open();
        await wait();
        await bench.checks.at(-1)!.answer(checkedOk());
        await bench.previews.at(-1)!.answer({ ...failed('busy'), server: true });
        expect(screen.getByText(t('editor.serverRun'))).toBeTruthy();
        fireEvent.click(screen.getByRole('tab', { name: t('editor.debug') }));
        expect(screen.getByText(t('editor.debugHidden'))).toBeTruthy();
    });

    it.each(['EXTEND_PROTECTED', 'PROTECTED_ARGUMENT', 'PROTECTED_CALLS'] as const)(
        'a wrong use with no line of its own says which: %s',
        async (code) => {
            open();
            await wait();
            await bench.checks.at(-1)!.answer(checkedOk());
            await bench.previews.at(-1)!.answer({ ...failed('argument'), code });
            expect(screen.getByText(t(`publish.error.${code}`))).toBeTruthy();
            expect(screen.queryByRole('button', { name: tt('legend.retry') })).toBeNull();
        },
    );

    it('stepping explains why it is off', async () => {
        open();
        await wait();
        await bench.accept({}, { server: true });
        fireEvent.click(screen.getByRole('tab', { name: t('editor.debug') }));
        expect(screen.getByText(t('editor.debugHidden'))).toBeTruthy();
        expect(screen.queryByRole('button', { name: t('debug.start') })).toBeNull();
    });
});

describe('inputs, stepping and results', () => {
    const LENGTH = {
        name: 'length',
        title: 'Độ dài',
        type: { kind: 'int' },
        defaultValue: 20,
        span: { start: 0, end: 1 },
    } as Checked['inputs'][number];

    it('a changed input runs again with it', async () => {
        open();
        await wait();
        await bench.accept({ inputs: [LENGTH] });
        fireEvent.click(screen.getByRole('tab', { name: t('editor.params') }));
        const field = screen.getByRole('spinbutton', { name: 'Độ dài' });
        fireEvent.change(field, { target: { value: '9' } });
        expect(bench.runs.at(-1)!.params).toEqual({ length: 9 });
    });

    it('debug steps highlight the line and stop when the source changes', async () => {
        open();
        type('a = close\nplot(a)');
        await wait();
        await bench.accept();
        fireEvent.click(screen.getByRole('tab', { name: t('editor.debug') }));
        fireEvent.click(button(t('debug.start')));
        await tick();
        const at = { names: [], done: false, values: [{ name: 'a', value: null }] };
        await bench.debugs.at(-1)!.answer({ ...at, line: null });
        fireEvent.click(button(t('debug.next')));
        await tick();
        expect(bench.debugs.at(-1)).toMatchObject({ to: 'next', bar: 299 });
        await bench.debugs
            .at(-1)!
            .answer({ ...at, line: 1, names: ['a'], values: [{ name: 'a', value: 12.5 }] });
        const line = () => document.querySelector('.code-line.at-debug-line')?.textContent;
        expect(line()).toBe('1');
        expect(screen.getByText('12.5')).toBeTruthy();
        bench.debugStop.mockClear();
        type('a = open\nplot(a)');
        expect(line()).toBeUndefined();
        expect(bench.debugStop).toHaveBeenCalled();
        expect(screen.getByText(t('debug.fixFirst'))).toBeTruthy();
    });

    it('results list the last bars newest first', async () => {
        const setProps = open();
        await wait();
        await bench.accept();
        const values = Array.from({ length: 300 }, (_, i) => i / 4);
        await answerRun(
            ran(
                output({
                    plots: [plot('Đường', values)],
                    columns: [
                        {
                            columnId: 'c',
                            name: 'Đổi',
                            format: 'percent',
                            decimals: 1,
                            colorScale: 'none',
                            align: 'right',
                            values,
                        },
                    ],
                    buy: values.map((_, i) => i === 299),
                }),
            ),
        );
        setProps('view', 'results');
        const table = screen.getByRole('table');
        expect(
            within(table)
                .getAllByRole('columnheader')
                .map((th) => th.textContent),
        ).toEqual([t('results.date'), t('results.close'), 'Đường', 'Đổi', t('results.buy')]);
        const rows = within(table).getAllByRole('row').slice(1);
        expect(rows).toHaveLength(250);
        const cells = (row: HTMLElement) => [...row.children].map((cell) => cell.textContent);
        expect(cells(rows[0]!)).toEqual(['27/10/2026', '299.50', '74.75', '74.8%', 'Có']);
        expect(cells(rows[1]!)).toEqual(['26/10/2026', '298.50', '74.50', '74.5%', '']);
        expect(screen.getByText(t('results.latest', { count: 250, symbol: 'FPT' }))).toBeTruthy();
    });

    it('the last good result stays while the code is broken, but not for another symbol', async () => {
        const setProps = open({ view: 'results' });
        await wait();
        await bench.accept();
        await answerRun(ran(output({ plots: [plot('Đường', [1])] })));
        setProps('view', 'editor');
        type('broken');
        await wait();
        await bench.checks
            .at(-1)!
            .answer(checkedOk({ valid: false, diagnostics: [error('FL2006', 1, 1, 0)] }));
        expect(screen.queryByText(t('results.stale'))).toBeNull();
        setProps('view', 'results');
        expect(screen.getByRole('table')).toBeTruthy();
        expect(screen.getByText(t('results.stale'))).toBeTruthy();
        // Cả đối tượng: `setProps('chart', …)` sửa ngay trên đối tượng cũ.
        setProps({ chart: { symbol: 'VNM', timeframe: '1D', bars: bars(3) } });
        expect(screen.queryByRole('table')).toBeNull();
        setProps('chart', null);
        expect(screen.getByText(t('results.noBars'))).toBeTruthy();
    });
});
