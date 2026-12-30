/**
 * Dựa trên broker_intelligence `frontend/test/commands.test.ts` (`750b1eb`); đã sửa: bỏ chủ đề,
 * ngôn ngữ, cảnh báo, chỉ báo tự viết và thư viện; mã tìm ở máy chủ nên không còn ca lọc mã.
 */
// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { TOOL_GROUPS } from '../drawings/groups';
import { BUILTINS } from '../indicators/registry';
import { SIDEBAR_PAGES } from '../workspace/storage';
import type { ChartTemplate } from '../workspace/templates';
import {
    buildCommands,
    loadCommandRecents,
    rankCommands,
    rememberCommand,
    startsName,
    symbolCommands,
    type Command,
    type CommandContext,
} from './commands';
import { SHORTCUTS, shortcutFor } from './registry';

function row(id: string, label: string, extra: Partial<Command> = {}): Command {
    return { id, label, group: 'command', keywords: '', run: () => {}, ...extra };
}

function context(calls: string[], patch: Partial<CommandContext> = {}): CommandContext {
    const log =
        (name: string) =>
        (...args: unknown[]): void => {
            calls.push(
                [name, ...args.map((a) => (typeof a === 'object' ? 'obj' : String(a)))].join(':'),
            );
        };
    return {
        locale: 'en',
        actions: Object.fromEntries(SHORTCUTS.map((s) => [s.id, log(s.id)])),
        overrides: {},
        templates: [{ id: 'tpl-1', name: 'Morning scan' } as ChartTemplate],
        onTool: log('tool'),
        onIndicator: log('indicator'),
        onPage: log('page'),
        onTimeframe: log('timeframe'),
        onSeriesType: log('series'),
        onLayout: log('layout'),
        onTemplate: log('template'),
        onScreenshot: log('screenshot'),
        onShare: log('share'),
        ...patch,
    };
}

describe('ranking', () => {
    const rows = [
        row('noise', 'Language: Tiếng Việt'),
        row('contains', 'Backlog'),
        row('keyword', 'Something', { keywords: 'logarithmic' }),
        row('word', 'Toggle log scale'),
        row('prefix', 'Logarithmic scale'),
        row('exact', 'Log'),
    ];

    it("puts the whole name first, then its start, a word's start, anywhere, keywords", () => {
        expect(rankCommands(rows, 'log', []).map((c) => c.id)).toEqual([
            'exact',
            'prefix',
            'word',
            'contains',
            'keyword',
        ]);
    });

    it('does not match letters scattered through a name', () => {
        expect(rankCommands(rows, 'line', [])).toEqual([]);
        expect(rankCommands([row('wl', 'Watchlist and details')], 'line', [])).toEqual([]);
    });

    it('folds Vietnamese marks on both sides', () => {
        const found = rankCommands(
            [row('vhm', 'VHM', { detail: 'Vinhomes' }), row('hpg', 'HPG', { detail: 'Hòa Phát' })],
            'vinhom',
            [],
        );
        expect(found.map((c) => c.id)).toEqual(['vhm']);
        expect(
            rankCommands([row('hpg', 'HPG', { detail: 'Hoa Phat' })], 'hoà phát', []),
        ).toHaveLength(1);
        expect(rankCommands([row('d', 'Đường xu hướng')], 'duong', [])).toHaveLength(1);
    });

    it('matches every word of a query, wherever each one is', () => {
        expect(rankCommands([row('log', 'Logarithmic scale')], 'scale log', [])).toHaveLength(1);
    });

    it('leads with recent picks when nothing is typed, and lets them win a tie', () => {
        const list = [row('a', 'Alpha'), row('b', 'Alphabet'), row('c', 'Gamma')];
        expect(rankCommands(list, '', ['c']).map((c) => c.id)).toEqual(['c', 'a', 'b']);
        expect(rankCommands(list, 'alp', ['b']).map((c) => c.id)).toEqual(['b', 'a']);
    });
});

describe('the command list', () => {
    const find = (list: readonly Command[], id: string) => list.find((c) => c.id === id)!;

    it('English names keep a Vietnamese command ahead of a typed ticker, real tickers do not', () => {
        const list = buildCommands(context([], { locale: 'vi', onCompare: () => {} }));
        const leading = (query: string) =>
            list.filter((c) => startsName(c, query)).map((c) => c.id);
        expect(leading('replay')).toContain('shortcut:replay');
        expect(leading('screenshot')).toContain('screenshot');
        expect(leading('compare')).toContain('compare');
        for (const ticker of ['FPT', 'HPG', 'VNINDEX']) expect(leading(ticker)).toEqual([]);
    });

    it('only a name holds that place: category words leave the typed ticker first', () => {
        const list = buildCommands(
            context([], {
                locale: 'vi',
                onCompare: () => {},
                onChartSettings: () => {},
                onChartType: () => {},
            }),
        );
        const leading = (query: string) =>
            list.filter((c) => startsName(c, query)).map((c) => c.id);
        // Từ chỉ loại ("Layout", "Chart template") vẫn tìm ra, không giữ chỗ; "sha" cũng không.
        expect(rankCommands(list, 'lay', []).length).toBeGreaterThan(0);
        expect(leading('lay')).toEqual([]);
        expect(leading('sha')).toEqual([]);
        // Chỉ lệnh có chính tên bắt đầu bằng chữ đã gõ, không phải mọi chỉ báo hay công cụ vẽ.
        expect(leading('ind')).toEqual([
            'shortcut:indicatorSearch',
            'page:indicators',
            'indicator:mfi',
            'indicator:adx',
            'indicator:rsi',
            'indicator:cci',
        ]);
        expect(leading('com')).toEqual(['compare', 'indicator:cci', 'tool:elliottCombination']);
        expect(leading('pan')).toEqual([
            'shortcut:sidebar',
            'shortcut:panLeft',
            'shortcut:panRight',
        ]);
    });

    it("offers every wired shortcut but its own, a drawing tool's on the tool's row", () => {
        const ids = buildCommands(context([])).map((c) => c.id);
        for (const { id } of SHORTCUTS) {
            if (id === 'commandPalette') expect(ids).not.toContain(`shortcut:${id}`);
            else if (id.startsWith('tool.'))
                expect(ids).toContain(`tool:${id.slice('tool.'.length)}`);
            else expect(ids).toContain(`shortcut:${id}`);
        }
        // Chưa nối thì không liệt kê.
        const none = buildCommands(
            context([], { actions: {}, onScreenshot: undefined, onShare: undefined }),
        ).map((c) => c.id);
        expect(none.filter((id) => /^(shortcut:|screenshot|share|replay)/.test(id))).toEqual([]);
    });

    it('offers every drawing tool, indicator and sidebar page', () => {
        const ids = buildCommands(context([])).map((c) => c.id);
        for (const group of TOOL_GROUPS)
            for (const tool of group.tools) expect(ids).toContain(`tool:${tool.kind}`);
        expect(BUILTINS).toHaveLength(30);
        for (const def of BUILTINS) expect(ids).toContain(`indicator:${def.id}`);
        for (const page of SIDEBAR_PAGES) expect(ids).toContain(`page:${page}`);
        // Chưa nối thì không có dòng.
        expect(ids).not.toContain('scan');
        for (const id of ['screenshot', 'share', 'layout:quad', 'template:tpl-1', 'timeframe:1M'])
            expect(ids).toContain(id);
        // Phát lại chưa nối bằng phím thì theo `onReplay`; đã nối thì không lặp.
        expect(ids).not.toContain('replay');
        const replay = buildCommands(context([], { actions: {}, onReplay: () => {} }));
        expect(replay.map((c) => c.id)).toContain('replay');
    });

    it('chart settings is a row only when wired, and runs the opener', () => {
        expect(buildCommands(context([])).map((c) => c.id)).not.toContain('chartSettings');
        const calls: string[] = [];
        const rows = buildCommands(
            context([], { onChartSettings: () => calls.push('chartSettings') }),
        );
        find(rows, 'chartSettings').run();
        expect(calls).toEqual(['chartSettings']);
    });

    it('gives no two rows the same id', () => {
        const ids = buildCommands(context([], { onReplay: () => {} })).map((c) => c.id);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('rebound keys show in the label', () => {
        const plain = buildCommands(context([]));
        expect(find(plain, 'tool:trendline').detail).toBe('Alt + T');
        expect(find(plain, 'shortcut:logScale').detail).toBe('Alt + L');
        const rebound = buildCommands(
            context([], {
                overrides: {
                    logScale: { key: 'g', ctrl: true, alt: false, shift: false, meta: false },
                },
            }),
        );
        expect(find(rebound, 'shortcut:logScale').detail).toBe('Ctrl + G');
    });

    it('a rebound key reads like the shortcut help on a Mac', () => {
        vi.stubGlobal('navigator', { platform: 'MacIntel' });
        try {
            const rebound = buildCommands(
                context([], {
                    overrides: {
                        logScale: { key: 'g', ctrl: false, alt: false, shift: false, meta: true },
                    },
                }),
            );
            expect(find(rebound, 'shortcut:logScale').detail).toBe('⌘G');
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it("names everything in the reader's language and finds it by the other one too", () => {
        const vi = buildCommands(context([], { locale: 'vi' }));
        expect(find(vi, 'tool:trendline').label).toBe('Đường xu hướng');
        expect(rankCommands(vi, 'trend line', [])[0]?.id).toBe('tool:trendline');
        expect(rankCommands(vi, 'duong xu', [])[0]?.id).toBe('tool:trendline');
    });

    it('vietnamese without accents finds Phát lại', () => {
        const vi = buildCommands(context([], { locale: 'vi' }));
        const found = rankCommands(vi, 'phat lai', [])[0]!;
        expect(found.label).toBe('Phát lại');
    });

    it('finds timeframes and series types by their other-language names', () => {
        const vi = buildCommands(context([], { locale: 'vi' }));
        expect(rankCommands(vi, 'weekly', [])[0]?.id).toBe('timeframe:1W');
        expect(rankCommands(vi, 'candles', [])[0]?.id).toBe('series:candlestick');
        const en = buildCommands(context([]));
        expect(rankCommands(en, 'nen tuan', [])[0]?.id).toBe('timeframe:1W');
    });

    it('data types: rows only when wired, found by either language, and run with their type', () => {
        expect(buildCommands(context([])).some((c) => c.id.startsWith('dataType:'))).toBe(false);
        const calls: string[] = [];
        const onChartType = (type: string) => void calls.push(type);
        const vi = buildCommands(context([], { locale: 'vi', onChartType }));
        expect(vi.filter((c) => c.id.startsWith('dataType:'))).toHaveLength(6);
        expect(find(vi, 'dataType:regular').label).toBe('Thường');
        expect(rankCommands(vi, 'regular', [])[0]?.id).toBe('dataType:regular');
        const en = buildCommands(context([], { onChartType }));
        expect(find(en, 'dataType:regular').label).toBe('Regular');
        expect(rankCommands(en, 'thuong', [])[0]?.id).toBe('dataType:regular');
        find(en, 'dataType:renko').run();
        expect(calls).toEqual(['renko']);
    });

    it('compare: a row only when wired, found by either language', () => {
        expect(buildCommands(context([])).some((c) => c.id === 'compare')).toBe(false);
        let opened = 0;
        const onCompare = () => void opened++;
        const vi = buildCommands(context([], { locale: 'vi', onCompare }));
        expect(find(vi, 'compare').label).toBe('So sánh');
        expect(rankCommands(vi, 'compare', [])[0]?.id).toBe('compare');
        const en = buildCommands(context([], { onCompare }));
        expect(rankCommands(en, 'so sanh', [])[0]?.id).toBe('compare');
        find(en, 'compare').run();
        expect(opened).toBe(1);
    });

    it('runs what each row names', () => {
        const calls: string[] = [];
        const commands = buildCommands(context(calls));
        for (const id of [
            'tool:fib',
            'indicator:rsi',
            'page:objects',
            'timeframe:1W',
            'series:line',
            'layout:two',
            'shortcut:logScale',
            'screenshot',
            'template:tpl-1',
        ])
            find(commands, id).run();
        expect(calls).toEqual([
            'tool:fib',
            'indicator:rsi',
            'page:objects',
            'timeframe:1W',
            'series:line',
            'layout:two',
            'logScale',
            'screenshot',
            'template:obj',
        ]);
    });
});

describe('symbols', () => {
    const symbols = (query: string, recents: string[] = []) =>
        symbolCommands(query, [{ symbol: 'VIC', name: 'Vingroup' }], recents, 'en', () => {});

    it('shows only recent ones before anything is typed', () => {
        expect(symbols('', ['symbol:FPT', 'shortcut:help']).map((c) => c.label)).toEqual(['FPT']);
    });

    it('puts an exact ticker above commands that merely contain it', () => {
        const all = [...symbols('vic'), ...buildCommands(context([]))];
        expect(rankCommands(all, 'vic', [])[0]?.id).toBe('symbol:VIC');
    });
});

describe('Ctrl/Cmd + K', () => {
    const key = (init: KeyboardEventInit): KeyboardEvent =>
        ({
            key: 'k',
            code: 'KeyK',
            altKey: false,
            ctrlKey: false,
            metaKey: false,
            shiftKey: false,
            isComposing: false,
            keyCode: 75,
            target: null,
            ...init,
        }) as unknown as KeyboardEvent;

    it('opens the palette with Ctrl or Cmd', () => {
        expect(shortcutFor(key({ ctrlKey: true }))?.id).toBe('commandPalette');
        expect(shortcutFor(key({ metaKey: true }))?.id).toBe('commandPalette');
    });

    it("is not the symbol search's Alt+K", () => {
        expect(shortcutFor(key({ altKey: true }))?.id).toBe('symbolSearch');
    });

    it('waits while an input method is composing', () => {
        expect(shortcutFor(key({ ctrlKey: true, isComposing: true }))).toBeNull();
        expect(shortcutFor(key({ ctrlKey: true, keyCode: 229 }))).toBeNull();
    });
});

describe('recents', () => {
    const memory = () => {
        const data = new Map<string, string>();
        return {
            getItem: (k: string) => data.get(k) ?? null,
            setItem: (k: string, v: string) => void data.set(k, v),
        } as Storage;
    };

    it('keeps the newest eight, without repeats', () => {
        const storage = memory();
        for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'c'])
            rememberCommand(id, storage);
        expect(loadCommandRecents(storage)).toEqual(['c', 'i', 'h', 'g', 'f', 'e', 'd', 'b']);
        expect(JSON.parse(storage.getItem('merix.commandRecents')!).version).toBe(1);
    });

    it('reads broken or blocked storage as empty', () => {
        const storage = memory();
        for (const raw of ['{', '[1]', '{"version":2,"ids":["a"]}', '{"version":1,"ids":"a"}']) {
            storage.setItem('merix.commandRecents', raw);
            expect(loadCommandRecents(storage)).toEqual([]);
        }
        const blocked = () => {
            throw new Error('blocked');
        };
        const bad = { getItem: blocked, setItem: blocked } as unknown as Storage;
        expect(loadCommandRecents(bad)).toEqual([]);
        expect(() => rememberCommand('a', bad)).not.toThrow();
        expect(loadCommandRecents(null)).toEqual([]);
    });
});
