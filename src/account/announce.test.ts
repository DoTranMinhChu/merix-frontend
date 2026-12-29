// @vitest-environment happy-dom
import { sessionTime } from '@merix/market';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountAssetChart } from '../terminal/assetChart';
import { createDrawingDocs } from '../terminal/drawings/docs';
import { toggleFavourite } from '../terminal/drawings/favourites';
import { saveTemplate } from '../terminal/drawings/templates';
import { pushRecentIndicator, toggleFavouriteIndicator } from '../terminal/indicators/prefs';
import { saveIndicatorSet } from '../terminal/indicators/sets';
import { saveShortcutOverrides } from '../terminal/shortcuts/overrides';
import { DEFAULT_WORKSPACE, writeWorkspace } from '../terminal/workspace/storage';
import { saveChartTemplate } from '../terminal/workspace/templates';
import { loadWatchlists, saveWatchlists } from '../terminal/workspace/watchlists';
import { announceWrite, LOCAL_WRITE_EVENT, quietly } from './announce';

vi.mock('../terminal/chartCell', () => ({
    mountChartCell: () => ({
        chart: { addPriceLine: () => {} },
        onStatus: () => () => {},
        setState: async () => {},
        destroy: () => {},
    }),
}));

function memoryStorage(fail = false): Storage {
    const map = new Map<string, string>();
    return {
        get length() {
            return map.size;
        },
        key: (i) => [...map.keys()][i] ?? null,
        getItem: (k) => map.get(k) ?? null,
        setItem: (k, v) => {
            if (fail) throw new DOMException('full', 'QuotaExceededError');
            map.set(k, v);
        },
        removeItem: (k) => void map.delete(k),
        clear: () => map.clear(),
    };
}

const style = {
    color: '#60A5FA',
    lineWidth: 1.5,
    lineStyle: 'solid',
    opacity: 1,
    fill: true,
    fontSize: 12,
} as const;

function saveDrawing(storage: Storage): void {
    const docs = createDrawingDocs({ storage, fetchAdjustments: vi.fn(), notify: vi.fn() });
    const sink = { apply: vi.fn(), state: vi.fn() };
    docs.attach('FPT', 'T1', sink);
    const anchor = { time: sessionTime('2026-01-05'), price: 100 };
    docs.publish(
        'FPT',
        [
            {
                id: 'd-1',
                kind: 'trendline',
                anchors: [anchor, anchor],
                style,
                locked: false,
                visible: true,
            },
        ],
        sink,
    );
    docs.dispose();
}

function saveAssetChart(storage: Storage): void {
    vi.stubGlobal('localStorage', storage);
    void mountAssetChart(document.createElement('div'), {
        symbol: 'FPT',
        level: 'STOCK',
        locale: 'vi',
        limits: null,
        ref: null,
    }).setState({ range: '1Y' });
}

const SAVES: [string, (storage: Storage) => void][] = [
    ['merix.workspace', (s) => writeWorkspace(DEFAULT_WORKSPACE, s)],
    ['merix.chartTemplates', (s) => saveChartTemplate('A', DEFAULT_WORKSPACE.slots[0]!, s)],
    ['merix.watchlists', (s) => saveWatchlists(loadWatchlists(null), s)],
    ['merix.drawings.FPT', saveDrawing],
    ['merix.drawingTemplates', (s) => saveTemplate('A', {}, s)],
    ['merix.drawingFavourites', (s) => toggleFavourite([], 'trendline', s)],
    [
        'merix.indicatorSets',
        (s) => saveIndicatorSet('A', [{ id: 'sma:a', defId: 'sma', params: { length: 50 } }], s),
    ],
    ['merix.indicatorFavourites', (s) => toggleFavouriteIndicator('sma', s)],
    ['merix.shortcuts', (s) => saveShortcutOverrides({}, s)],
    ['merix.assetChart', saveAssetChart],
];

let keys: string[];
const listen = (event: Event) => keys.push((event as CustomEvent<string>).detail);

beforeEach(() => {
    keys = [];
    globalThis.addEventListener(LOCAL_WRITE_EVENT, listen);
});
afterEach(() => {
    globalThis.removeEventListener(LOCAL_WRITE_EVENT, listen);
    vi.unstubAllGlobals();
});

describe('announceWrite', () => {
    it.each(SAVES)('%s is announced once', (key, save) => {
        save(memoryStorage());
        expect(keys).toEqual([key]);
    });

    it.each(SAVES)('%s: a failed write announces nothing', (_key, save) => {
        save(memoryStorage(true));
        expect(keys).toEqual([]);
    });

    it('recent indicators are not synced, so not announced', () => {
        pushRecentIndicator('sma', memoryStorage());
        expect(keys).toEqual([]);
    });

    it('removing the legacy watchlist is announced', () => {
        const storage = memoryStorage();
        storage.setItem('merix-watchlist', '["FPT"]');
        loadWatchlists(storage);
        expect(keys).toEqual(['merix.watchlists', 'merix-watchlist']);
    });

    it('quietly suppresses announcements', () => {
        expect(
            quietly(() => {
                quietly(() => announceWrite('a'));
                announceWrite('b');
                return 7;
            }),
        ).toBe(7);
        expect(() =>
            quietly(() => {
                throw new Error('x');
            }),
        ).toThrow('x');
        announceWrite('c');
        expect(keys).toEqual(['c']);
    });

    it('is silent without dispatchEvent (SSR)', () => {
        vi.stubGlobal('dispatchEvent', undefined);
        expect(() => announceWrite('a')).not.toThrow();
    });
});
