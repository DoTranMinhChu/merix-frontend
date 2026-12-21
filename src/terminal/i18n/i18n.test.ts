import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { localePath } from '../../core/i18n';
import { DIACRITIC, hardcodedLines } from '../../core/i18n/hardcoded';
import { en, terminalT, vi, type TerminalKey } from './index';
import { formatNumber } from './numbers';

const TERMINAL = new URL('../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

function terminalSources(dir: string, out: { path: string; src: string }[] = []) {
    for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) {
            if (name !== 'i18n') terminalSources(full, out);
        } else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name)) {
            out.push({ path: full.slice(TERMINAL.length), src: readFileSync(full, 'utf8') });
        }
    }
    return out;
}

const keys = Object.keys(vi) as TerminalKey[];
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('catalog terminal', () => {
    it('same keys', () => {
        expect(Object.keys(en).sort()).toEqual(Object.keys(vi).sort());
    });

    it('english has no Vietnamese marks', () => {
        expect(keys.filter((k) => DIACRITIC.test(en[k]))).toEqual([]);
    });

    it('same placeholders', () => {
        for (const k of keys) expect(placeholders(en[k]), k).toEqual(placeholders(vi[k]));
    });

    it('no forecast words', () => {
        // "Horizontal line" là tên công cụ vẽ, không phải "kỳ hạn" của dự báo.
        const banned = /probabilit|forecast|validat|\bhorizons?\b/i;
        expect('Horizontal line').not.toMatch(banned);
        expect('the 5-session horizon').toMatch(banned);
        for (const k of keys) {
            expect(vi[k], k).not.toMatch(/xác suất|dự báo|kiểm chứng|kỳ hạn/i);
            expect(en[k], k).not.toMatch(banned);
        }
    });

    it('drawing notices', () => {
        expect(terminalT('vi')('drawing.notSaved')).toBe(
            'Chưa lưu được hình vẽ: bộ nhớ trình duyệt đầy hoặc bị chặn',
        );
        expect(terminalT('vi')('drawing.rebaseFailed')).toBe(
            'Chưa tính lại được hình vẽ theo giá điều chỉnh mới; tải lại trang để thử lại',
        );
    });

    it('terminalT fills params', () => {
        expect(terminalT('vi')('watchlist.removed', { symbol: 'FPT' })).toBe('Đã bỏ FPT');
        expect(terminalT('en')('phone.slot', { n: 2, count: 8 })).toBe('Chart 2/8');
        expect(terminalT('en')('phone.slot', { n: 2 })).toBe('Chart 2/{count}');
    });

    it('no hard-coded text in the terminal', () => {
        const files = terminalSources(TERMINAL);
        expect(files.length).toBeGreaterThan(3);
        expect(hardcodedLines(files)).toEqual([]);
    });
});

describe('locale helpers', () => {
    it('localePath', () => {
        expect(localePath('en', '/chart/FPT')).toBe('/en/chart/FPT');
        expect(localePath('vi', '/chart/FPT')).toBe('/chart/FPT');
    });

    it('numbers', () => {
        expect(formatNumber(1643.33, 'vi', { precision: 2 })).toBe('1.643,33');
        expect(formatNumber(1643.33, 'en', { precision: 2 })).toBe('1,643.33');
    });
});
