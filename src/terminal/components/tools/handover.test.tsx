// @vitest-environment happy-dom
// Trình soạn thật đưa công thức sang ba bảng lọc mã, kiểm thử, cảnh báo thật. Host giả giữ bản chạy
// được gần nhất như `setPreview` của `userHost.ts`; mã có chữ `BAD` thì không biên dịch được.
import { createStore } from 'solid-js/store';
import { cleanup, fireEvent, render, screen, waitFor } from '@solidjs/testing-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AlertInput, ScanRequest } from '../../../tools/types';
import { PREVIEW_ID, type Checked, type UserInfo, type Workbench } from '../../formula/protocol';
import { alertsT } from '../../i18n/alerts';
import { editorT } from '../../i18n/editor';
import { scanT } from '../../i18n/scan';
import { testerT } from '../../i18n/tester';
import { failed, fakeUserHost, output, ready } from '../../indicators/fakeUserHost';
import { setUserHost } from '../../indicators/user';
import { EditorPanel } from '../editor/EditorPanel';
import { AlertsPanel } from './AlertsPanel';
import { ScanPanel } from './ScanPanel';
import { TesterPanel } from './TesterPanel';
import type { AlertDraft, ToolTarget } from './types';

const sent = vi.hoisted(() => [] as { name?: string; source: string }[]);
/** Mã mà host đang chạy cho `custom:preview`. */
let running = '';

vi.mock('../../../tools/client', () => ({
    createToolsClient: () => ({
        startScan: async ({ target }: ScanRequest) => {
            sent.push({ source: (target as { source: string }).source });
            return {
                ok: true,
                data: {
                    scanId: 'a',
                    state: 'DONE',
                    ahead: 0,
                    done: 1,
                    total: 1,
                    reason: null,
                    session: '2026-12-29',
                    current: 1,
                    columns: [],
                    rows: [],
                    skipped: { quiet: 0, adjusting: 0 },
                    failed: 0,
                },
            };
        },
        cancelScan: () => {},
        alerts: async () => ({ ok: true, data: [] }),
        fires: async () => ({ ok: true, data: [] }),
        createAlert: async (input: AlertInput) => {
            sent.push({ source: (input.target as { source: string }).source });
            const state = { state: 'ACTIVE', checkedSession: '2026-12-29', lastFire: null };
            return { ok: true, data: { ...input, ...state, alertId: '1' } };
        },
    }),
}));
vi.mock('../../data/merixBars', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    dailyHistory: () => ({ ensure: async () => {}, priceBasis: null, unit: 'VND', bars: () => [] }),
}));
vi.mock('../../formula/tester', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    createTester: () => ({
        test: async () => {
            sent.push({ source: running });
            return { ok: false, reason: 'noBars', diagnostics: [] };
        },
    }),
}));
vi.mock('../editor/PreviewChart', () => ({ PreviewChart: () => null }));

const formula = (name: string, body = '') =>
    `indicator("${name}")\nfilter(true)\nbuy(true)\n${body}`;

function bench(): Workbench {
    const infos: Record<string, UserInfo> = {};
    const fake = fakeUserHost(infos);
    let rev = 0;
    const checked = (source: string): Checked => ({
        ok: true,
        title: /"(.*?)"/.exec(source)?.[1] ?? null,
        overlay: true,
        inputs: [],
        functions: [],
        imports: [],
        usesForeign: false,
        diagnostics: [],
        valid: !source.includes('BAD'),
    });
    const unsupported = async () => failed('unsupported');
    return {
        ...fake.host,
        check: async (source) => checked(source),
        setPreview: async (source) => {
            running = source;
            const { title } = checked(source);
            fake.change(PREVIEW_ID, ready({ name: title, rev: ++rev, signals: ['FILTER', 'BUY'] }));
            return { ...checked(source), sample: output(), signals: ['FILTER', 'BUY'] };
        },
        serverTarget: async () => ({ target: { source: running }, hidden: false }),
        debugStart: unsupported,
        debugStep: unsupported,
        debugStop: () => {},
        testRun: unsupported,
    };
}

let host: Workbench;
const t = editorT('vi');
const PANELS = {
    scan: {
        send: t('editor.scan'),
        run: scanT('vi')('scan.run'),
    },
    tester: {
        send: t('editor.test'),
        run: testerT('vi')('tester.run'),
    },
    alerts: {
        send: t('editor.alert'),
        run: alertsT('vi')('alerts.form.save'),
    },
} as const;
const CHANGED = 'Công thức trong trình soạn đã khác lúc bạn đưa sang đây.';
const BROKEN = 'Công thức trong trình soạn đang có lỗi.';

/** Trình soạn và một bảng, như hai thẻ của bảng dưới. */
function open(kind: keyof typeof PANELS) {
    const [state, set] = createStore<{
        target: ToolTarget | null;
        draft: (AlertDraft & { n: number }) | null;
    }>({ target: null, draft: null });
    let n = 0;
    const onTool = (tool: string, ask: ToolTarget | AlertDraft) =>
        tool === 'alerts'
            ? set({ draft: { ...(ask as AlertDraft), n: ++n } })
            : set({ target: ask as ToolTarget });
    const openEditor = () =>
        render(() => (
            <EditorPanel
                locale="vi"
                storage={localStorage}
                view="editor"
                loadHost={async () => host}
                chart={{ symbol: 'FPT', timeframe: '1D', bars: [] }}
                request={null}
                addToChart={() => 'added'}
                reloadBars={async () => {}}
                onTool={onTool as never}
                onScan={(target) => onTool('scan', target)}
            />
        ));
    let editor = openEditor();
    const panel = render(() =>
        kind === 'alerts' ? (
            <AlertsPanel
                locale="vi"
                symbol="FPT"
                signedIn
                draft={state.draft}
                lastClose={() => 40}
                loadHost={async () => host}
                openSymbol={() => {}}
            />
        ) : kind === 'scan' ? (
            <ScanPanel
                locale="vi"
                target={state.target}
                signedIn={false}
                loadHost={async () => host}
                addToWatchlist={() => {}}
                removeFromWatchlist={() => {}}
                watchlist={() => []}
                watchlistId=""
                watchlistName=""
            />
        ) : (
            <TesterPanel
                locale="vi"
                target={state.target}
                signedIn={false}
                loadHost={async () => host}
                chart={{ symbol: 'FPT', timeframe: '1D' }}
                choices={() => []}
            />
        ),
    );
    const inPanel = (name: string) =>
        [...panel.container.querySelectorAll('button')].find((b) => b.textContent === name)!;
    const inEditor = (name: string) =>
        [...editor.container.querySelectorAll('button')].find((b) => b.textContent === name)!;
    return {
        words: () => panel.container.textContent!,
        canRun: () => !inPanel(PANELS[kind].run).disabled,
        async write(source: string) {
            const code = screen.getByRole<HTMLTextAreaElement>('textbox', {
                name: t('editor.code'),
            });
            code.value = source;
            code.setSelectionRange(source.length, source.length);
            code.dispatchEvent(new InputEvent('input', { bubbles: true }));
            // Chờ trình soạn kiểm xong mã này.
            if (source.includes('BAD')) await new Promise((done) => setTimeout(done, 400));
            else await waitFor(() => expect(running).toBe(source));
        },
        async send() {
            await waitFor(() => expect(inEditor(PANELS[kind].send).disabled).toBe(false));
            fireEvent.click(inEditor(PANELS[kind].send));
        },
        async run() {
            // Bảng kiểm thử nạp chậm: chạy được, hay đã nói vì sao không.
            await waitFor(() =>
                expect(
                    !inPanel(PANELS[kind].run).disabled ||
                        panel.container.textContent!.includes('Công thức trong trình soạn'),
                ).toBe(true),
            );
            fireEvent.click(inPanel(PANELS[kind].run));
            await new Promise((done) => setTimeout(done, 50));
        },
        /** Đóng rồi mở lại trình soạn: nó nạp lại đúng mã đang gõ dở. */
        async reopenEditor() {
            editor.unmount();
            running = '';
            editor = openEditor();
            await waitFor(() => expect(running).not.toBe(''));
        },
        close: () => (editor.unmount(), panel.unmount()),
    };
}

beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => void data.set(key, value),
        removeItem: (key: string) => void data.delete(key),
        key: (i: number) => [...data.keys()][i] ?? null,
        get length() {
            return data.size;
        },
    });
    sessionStorage.clear();
    sent.length = 0;
    running = '';
    host = bench();
    setUserHost(host);
    // Bảng cảnh báo cần biết ai đang đăng nhập.
    document.documentElement.dataset.account = '3';
});
afterEach(() => {
    cleanup();
    delete document.documentElement.dataset.account;
    setUserHost(null);
    vi.unstubAllGlobals();
});

describe.each(['scan', 'tester', 'alerts'] as const)('a formula handed to the %s panel', (kind) => {
    it('still runs after the editor was reopened, and after an edit that was undone', async () => {
        const tab = open(kind);
        await tab.write(formula('Alpha'));
        await tab.send();
        await tab.reopenEditor();
        await waitFor(() => expect(tab.canRun()).toBe(true));
        await tab.write(formula('Alpha', '1'));
        expect(tab.words()).toContain(CHANGED);
        await tab.write(formula('Alpha'));
        expect(tab.words()).not.toContain(CHANGED);
        await tab.run();
        await waitFor(() => expect(sent).toEqual([{ source: formula('Alpha') }]));
    });

    it('runs with its own name', async () => {
        const tab = open(kind);
        await tab.write(formula('Alpha'));
        await tab.send();
        await tab.run();
        await waitFor(() => expect(sent).toEqual([{ source: formula('Alpha') }]));
        expect(tab.words()).toContain('Alpha');
    });

    it('is not run when the editor now holds one with an error', async () => {
        const tab = open(kind);
        await tab.write(formula('Alpha'));
        await tab.send();
        await tab.write(formula('Beta', 'BAD'));
        await tab.run();
        expect(sent).toEqual([]);
        expect(tab.words()).toContain(BROKEN);
        expect(tab.words()).not.toContain('Beta');
    });

    it('is not run when the editor now holds another, until it is handed over again', async () => {
        const tab = open(kind);
        await tab.write(formula('Alpha'));
        await tab.send();
        await tab.write(formula('Beta'));
        await tab.run();
        expect(sent).toEqual([]);
        expect(tab.words()).toContain(CHANGED);
        expect(tab.words()).not.toContain('Beta');
        await tab.send();
        expect(tab.words()).not.toContain(CHANGED);
        await tab.run();
        await waitFor(() => expect(sent).toEqual([{ source: formula('Beta') }]));
        expect(tab.words()).toContain('Beta');
        expect(tab.words()).not.toContain('Alpha');
    });
});

it('a panel opened again does not run the formula of another draft under the kept name', async () => {
    const first = open('scan');
    await first.write(formula('Alpha'));
    await first.send();
    first.close();
    const again = open('scan');
    await again.write(formula('Beta'));
    expect(again.words()).toContain('Vừa chọn: Alpha');
    await again.run();
    expect(sent).toEqual([]);
    expect(again.words()).toContain(CHANGED);
});
