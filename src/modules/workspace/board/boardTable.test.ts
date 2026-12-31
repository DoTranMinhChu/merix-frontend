// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type { BoardItem } from '@core/api/marketBoard';
import { useTranslations } from '@core/i18n';
import {
    billions,
    chance,
    netFlow,
    points,
    rowHtml,
    signClass,
    sparkPath,
    toneClass,
} from './boardTable';
import { boardItem } from './fixture';

const row = (over: Partial<BoardItem> = {}, locale: 'vi' | 'en' = 'vi') => {
    const table = document.createElement('table');
    table.innerHTML = rowHtml(boardItem(over), useTranslations(locale));
    return table.querySelector('tr')!;
};
const cells = (tr: HTMLTableRowElement) => [...tr.children].map((c) => c.textContent);

describe('cách viết số của bảng giá', () => {
    it('writes – for a missing number and never colours a zero', () => {
        expect(points(null)).toBe('–');
        expect(points(1.234)).toBe('+1.23%');
        expect(points(-0.97)).toBe('\u22120.97%');
        expect(billions(null)).toBe('–');
        expect(billions(7_325_498_203_600)).toBe('7,325.5');
        // Có tiền thì không viết ra số 0; không có đồng nào thì đúng là 0.
        expect([0, 40_000_000, 60_000_000].map((v) => billions(v))).toEqual(['0.0', '<0.1', '0.1']);
        expect([0, 400_000_000, 600_000_000].map((v) => billions(v, 0))).toEqual(['0', '<1', '1']);
        expect(cells(row({ valueVnd: 1_000_000 }))).toContain('<0.1');
        // Màu theo số viết ra: 0.00% không xanh cũng không đỏ.
        expect([null, 0, 0.004, -0.004, 0.01, -0.01].map(signClass)).toEqual([
            '',
            '',
            '',
            '',
            'tone-up',
            'tone-down',
        ]);
        expect(netFlow(-56_827_970_000)).toEqual({ text: '\u221256.8', tone: 'tone-down' });
        expect(netFlow(-40_000_000)).toEqual({ text: '0.0', tone: '' });
        expect(netFlow(null)).toEqual({ text: '–', tone: '' });
        expect(chance(null)).toBe('–');
        expect(chance(0.5169)).toBe('52%');
    });
});

describe('sparkPath', () => {
    it('draws relative whole steps from the first to the last price', () => {
        expect(sparkPath([1, 3, 2], 4, 10)).toBe('M0 10l2-10 2 5');
        expect(sparkPath([5, 5], 4, 10)).toBe('M0 5l4 0');
        expect(sparkPath([5], 4, 10)).toBe('');
        expect(sparkPath([], 4, 10)).toBe('');
    });
});

describe('rowHtml', () => {
    it('puts the twelve columns in the order of the board', () => {
        expect(cells(row())).toEqual([
            '',
            'VIC',
            'Vingroup',
            '245.00',
            '+0.41%',
            '52%',
            '+2.00%',
            '+3.38%',
            '450.4',
            '1,843,800',
            '\u221256.8',
            '',
        ]);
    });

    it('a stock without history, forecast or foreign figure shows – and stays whole', () => {
        const tr = row({
            weekPct: null,
            monthPct: null,
            probabilityUp: null,
            foreignNetVnd: null,
            valueVnd: null,
            volume: null,
            volumeRatio: null,
            spark: [100],
            sector: null,
        });
        expect(cells(tr).slice(5)).toEqual(['–', '–', '–', '–', '–', '–', '']);
        expect(tr.outerHTML).not.toMatch(/NaN|null|undefined/);
    });

    it('colours the ceiling and says it only to a screen reader', () => {
        const tr = row({ tone: 'CEILING' });
        expect(tr.querySelector('a')!.className).toBe(toneClass('CEILING'));
        expect(tr.children[3]!.querySelector('.sr-only')!.textContent).toBe(' giá trần');
        expect(row({ tone: 'UP' }).querySelector('.sr-only')).toBeNull();
    });

    it('an unvalidated chance of a rise never looks like a signal', () => {
        const cls = (over: Partial<BoardItem>) => row(over).children[5]!.className;
        expect(cls({ forecastState: 'NOT_VALIDATED', probabilityUp: 0.8 })).toBe('');
        expect(cls({ forecastState: 'NO_SIGNAL', probabilityUp: 0.8 })).toBe('ok');
        expect(cls({ forecastState: 'SIGNAL', probabilityUp: 0.69 })).toBe('sig');
        expect(cls({ forecastState: 'SIGNAL', probabilityUp: 0.7 })).toBe('sig hot');
        expect(cls({ forecastState: 'ABSTAIN', probabilityUp: null })).toBe('none');
        expect(cls({ forecastState: null, probabilityUp: null })).toBe('none');
    });

    it('marks a volume of twice the average, not less', () => {
        expect(row({ volumeRatio: 2 }).querySelector('.burst title')!.textContent).toContain('20');
        expect(row({ volumeRatio: 1.99 }).querySelector('.burst')).toBeNull();
    });

    it('escapes the name and links inside the open language', () => {
        const tr = row({ name: '<b>"A" & B' }, 'en');
        expect(tr.querySelector('b')).toBeNull();
        expect(tr.children[2]!.getAttribute('title')).toBe('<b>"A" & B');
        expect(tr.querySelector('a')!.getAttribute('href')).toBe('/en/asset/VIC');
    });
});
