import { describe, expect, it } from 'vitest';
import { LOCAL_BACKUP_KEY } from '../../account/announce';
import { DEFAULT_WORKSPACE, type ChartSlot } from './storage';
import {
    applyChartTemplate,
    CHART_TEMPLATES_KEY,
    deleteChartTemplate,
    loadChartTemplates,
    restoreChartTemplate,
    saveChartTemplate,
} from './templates';

function memory(initial?: string): Storage {
    const data = new Map<string, string>();
    if (initial !== undefined) data.set(CHART_TEMPLATES_KEY, initial);
    return {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
    } as Storage;
}

const slot: ChartSlot = {
    ...DEFAULT_WORKSPACE.slots[0]!,
    symbol: 'FPT',
    timeframe: '1W',
    seriesType: 'line',
    chartType: 'heikinAshi',
    realPrices: false,
    scale: { mode: 'logarithmic', inverted: true, side: 'left' },
    indicators: [{ id: 'rsi:a', defId: 'rsi', params: { length: 7 } }],
};
const names = (s: Storage) => loadChartTemplates(s).map((t) => t.name);

describe('chart templates', () => {
    it('saves, replaces by name without case, deletes and restores in place', () => {
        const storage = memory();
        expect(saveChartTemplate(' Xu hướng ', slot, storage)).toBe('saved');
        expect(saveChartTemplate('B', slot, storage)).toBe('saved');
        const [first] = loadChartTemplates(storage);
        expect(first).toMatchObject({ name: 'Xu hướng', timeframe: '1W', realPrices: false });
        expect(first!.id).toMatch(/^tpl-/);
        expect(first).not.toHaveProperty('symbol');
        expect(first).not.toHaveProperty('compare');

        expect(saveChartTemplate('XU HƯỚNG', { ...slot, timeframe: '1M' }, storage)).toBe(
            'replaced',
        );
        expect(names(storage)).toEqual(['XU HƯỚNG', 'B']);
        expect(loadChartTemplates(storage)[0]).toMatchObject({ id: first!.id, timeframe: '1M' });

        const removed = loadChartTemplates(storage)[0]!;
        deleteChartTemplate(removed.id, storage);
        expect(names(storage)).toEqual(['B']);
        restoreChartTemplate(removed, 0, storage);
        expect(names(storage)).toEqual(['XU HƯỚNG', 'B']);
    });

    it('refuses an empty name, a 51st template and a broken storage', () => {
        const storage = memory();
        expect(saveChartTemplate('  ', slot, storage)).toBe('empty');
        for (let i = 0; i < 50; i++) saveChartTemplate(`t${i}`, slot, storage);
        expect(saveChartTemplate('more', slot, storage)).toBe('full');
        expect(saveChartTemplate('t3', slot, storage)).toBe('replaced');
        expect(saveChartTemplate('x', slot, null)).toBe('failed');
    });

    it('reads a damaged store one template at a time', () => {
        const ok = (n: number) => ({ id: `tpl-${n}`, name: `n${n}`, indicators: [] });
        expect(loadChartTemplates(memory('{'))).toEqual([]);
        expect(loadChartTemplates(memory('{"version":2,"templates":[]}'))).toEqual([]);
        const loaded = loadChartTemplates(
            memory(
                JSON.stringify({
                    version: 1,
                    templates: [
                        { id: 'tpl-x', indicators: [] },
                        {
                            ...ok(0),
                            indicators: [{ id: 'nope:1', defId: 'nope' }],
                            timeframe: '5H',
                        },
                        ...Array.from({ length: 60 }, (_, i) => ok(i + 1)),
                    ],
                }),
            ),
        );
        expect(loaded).toHaveLength(50);
        expect(loaded[0]).toMatchObject({ name: 'n0', timeframe: '1D', indicators: [] });
    });

    it('never overwrites templates of a newer version', () => {
        const newer = '{"version":2,"templates":[{"id":"tpl-1"}]}';
        const storage = memory(newer);
        expect(saveChartTemplate('t', slot, storage)).toBe('newer');
        expect(storage.getItem(CHART_TEMPLATES_KEY)).toBe(newer);
    });

    it('keeps a copy of a store it reads only in part before the first overwrite', () => {
        const broken = JSON.stringify({ version: 1, templates: [{ id: 'tpl-x', next: 1 }] });
        const storage = memory(broken);
        expect(saveChartTemplate('t', slot, storage)).toBe('saved');
        expect(saveChartTemplate('u', slot, storage)).toBe('saved');
        const { entries } = JSON.parse(storage.getItem(LOCAL_BACKUP_KEY)!);
        expect(entries).toMatchObject([{ key: CHART_TEMPLATES_KEY, value: broken }]);
    });

    it('indicators this version does not know survive saving another template', () => {
        const indicators = [
            { id: 'next:a', defId: 'next' },
            { id: 'rsi:a', defId: 'rsi' },
        ];
        const storage = memory(
            JSON.stringify({ version: 1, templates: [{ id: 'tpl-1', name: 'a', indicators }] }),
        );
        saveChartTemplate('b', slot, storage);
        const { templates } = JSON.parse(storage.getItem(CHART_TEMPLATES_KEY)!);
        expect(templates[0].indicators).toEqual(indicators);
        expect(storage.getItem(LOCAL_BACKUP_KEY)).toBeNull();
    });

    it('keeps user indicators, even ones this device cannot load', () => {
        const storage = memory();
        const mine: ChartSlot['indicators'] = [
            { id: 'custom:gone:a', defId: 'custom:gone', params: { length: 7 } },
            { id: 'lib:42:a', defId: 'lib:42', pane: 'own', height: 0.3 },
        ];
        saveChartTemplate('t', { ...slot, indicators: mine }, storage);
        const applied = applyChartTemplate(slot, loadChartTemplates(storage)[0]!).indicators;
        expect(applied).toEqual(mine.map((each, i) => ({ ...each, id: applied[i]!.id })));
        expect(applied[1]!.id).toMatch(/^lib:42:/);
        expect(applied[1]!.id).not.toBe('lib:42:a');
    });

    it('apply keeps symbol, range and comparisons and mints new ids', () => {
        const storage = memory();
        saveChartTemplate('t', slot, storage);
        const template = loadChartTemplates(storage)[0]!;
        const target: ChartSlot = {
            ...DEFAULT_WORKSPACE.slots[1]!,
            range: 'ALL',
            compare: [{ symbol: 'VNINDEX' }],
            scaleBeforeCompare: 'linear',
        };
        const a = applyChartTemplate(target, template);
        const b = applyChartTemplate(target, template);
        expect(a).toMatchObject({
            symbol: target.symbol,
            range: 'ALL',
            compare: target.compare,
            scaleBeforeCompare: 'logarithmic',
            timeframe: '1W',
            chartType: 'heikinAshi',
            scale: { ...slot.scale, mode: 'percentage' },
        });
        expect(a.indicators[0]).toMatchObject({ defId: 'rsi', params: { length: 7 } });
        expect(a.indicators[0]!.id).not.toBe(b.indicators[0]!.id);
        expect(a.indicators[0]!.params).not.toBe(b.indicators[0]!.params);
        expect(a.scale).not.toBe(b.scale);
        expect(a.chartTypeParams).not.toBe(b.chartTypeParams);
    });
});

describe('chart templates on a comparing slot', () => {
    it('keeps the percentage scale and remembers the template mode', () => {
        const storage = memory();
        saveChartTemplate('t', slot, storage);
        const out = applyChartTemplate(
            {
                ...DEFAULT_WORKSPACE.slots[1]!,
                compare: [{ symbol: 'VNINDEX' }],
                scale: { mode: 'percentage', inverted: false, side: 'right' },
                scaleBeforeCompare: 'linear',
            },
            loadChartTemplates(storage)[0]!,
        );
        expect(out.scale).toEqual({ mode: 'percentage', inverted: true, side: 'left' });
        expect(out.scaleBeforeCompare).toBe('logarithmic');
    });
});
