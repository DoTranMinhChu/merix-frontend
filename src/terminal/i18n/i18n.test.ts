import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { localePath } from '../../core/i18n';
import { DIACRITIC, hardcodedLines } from '../../core/i18n/hardcoded';
import { colourName, PALETTE } from '../drawings/palette';
import type { FailureReason } from '../formula/protocol';
import { en } from './en';
import { terminalT, vi, type TerminalKey } from './index';
import { formatNumber } from './numbers';

const TERMINAL = new URL('../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

function terminalSources(dir: string, out: { path: string; src: string }[] = []) {
    for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) {
            if (name !== 'i18n') terminalSources(full, out);
        } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.|^fixture\./.test(name)) {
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

    it('every way a user indicator can fail has a text', () => {
        // `superseded` không phải lỗi để hiện. `satisfies`: thêm lý do mới thì ca này không biên dịch.
        const reasons = {
            missing: 1,
            removed: 1,
            compile: 1,
            timeout: 1,
            budget: 1,
            offline: 1,
            unsupported: 1,
            crashed: 1,
            busy: 1,
            limited: 1,
            paramsLimit: 1,
            signIn: 1,
            accountChanged: 1,
            chartType: 1,
            replay: 1,
            barsChanged: 1,
            argument: 1,
        } satisfies Record<Exclude<FailureReason, 'superseded'>, 1>;
        for (const reason of Object.keys(reasons))
            expect(vi).toHaveProperty([`legend.user.${reason}`]);
    });

    it('no forecast words', () => {
        // "Horizontal line" là tên công cụ vẽ, không phải "kỳ hạn" của dự báo.
        const banned = /probabilit|forecast|validat|\bhorizons?\b/i;
        expect('Horizontal line').not.toMatch(banned);
        expect('the 5-session horizon').toMatch(banned);
        // Nút của ngăn dự báo là chỗ duy nhất trong terminal được nói tới nó.
        for (const k of keys.filter((each) => each !== 'widget.forecast')) {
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
        expect(terminalT('vi')('drawing.tooLarge')).toBe(
            'Chưa lưu được hình vẽ: hình vẽ của mã này vượt quá 1 MB',
        );
        expect(terminalT('en')('drawing.tooLarge')).toBe(
            "Drawings could not be saved: this symbol's drawings exceed 1 MB",
        );
        expect(terminalT('vi')('drawing.replaced', { symbol: 'FPT' })).toBe(
            'Tab khác đã lưu hình vẽ của FPT: hình chưa lưu được ở tab này đã bị thay thế',
        );
        expect(terminalT('en')('drawing.replaced', { symbol: 'FPT' })).toBe(
            'Another tab saved the drawings for FPT: the ones this tab could not save were replaced',
        );
        expect(terminalT('vi')('drawing.storedWins', { symbol: 'FPT' })).toBe(
            'Bản đã lưu của FPT theo giá điều chỉnh khác: hình chưa lưu được ở tab này đã bị thay thế',
        );
        expect(terminalT('en')('drawing.storedWins', { symbol: 'FPT' })).toBe(
            'The saved drawings for FPT are on other adjusted prices: the ones this tab could not save were replaced',
        );
    });

    it('swatches are named, not read out as hex codes', () => {
        for (const locale of ['vi', 'en'] as const) {
            const names = PALETTE.map((c) => terminalT(locale)(colourName(c)));
            expect(new Set(names).size).toBe(PALETTE.length);
            for (const name of names) expect(name).not.toMatch(/^#|^colour\./);
        }
        expect(terminalT('vi')(colourName('#60A5FA'))).toBe('Xanh dương');
        expect(terminalT('en')(colourName('#EF4444'))).toBe('Red');
    });

    it('drawing keys: BI names, BI texts, and the ones MERIX adds', () => {
        const pairs = (key: TerminalKey) => [vi[key], en[key]];
        expect(pairs('drawing.thisTimeframe')).toEqual([
            'Chỉ khung thời gian này',
            'This timeframe only',
        ]);
        expect(pairs('drawing.allTimeframes')).toEqual(['Mọi khung', 'All timeframes']);
        expect(pairs('objects.group')).toEqual(['Nhóm ({count})', 'Group ({count})']);
        expect(pairs('objects.otherTimeframe')).toEqual(['Ở khung khác', 'On another timeframe']);
        expect(pairs('menu.group')).toEqual(['Nhóm lại', 'Group']);
        expect(pairs('menu.ungroup')).toEqual(['Bỏ nhóm', 'Ungroup']);
        // Mục "xoá mọi hình vẽ" của menu dùng khoá BI `tool.clear`, không có khoá trùng.
        expect(pairs('tool.clear')).toEqual(['Xoá mọi hình vẽ', 'Clear all drawings']);
        expect('menu.clearDrawings' in vi).toBe(false);
        expect(pairs('menu.label')).toEqual(['Menu biểu đồ', 'Chart menu']);
        expect(pairs('menu.chartSettings')).toEqual(['Cài đặt biểu đồ…', 'Chart settings…']);
        expect(pairs('menu.paste')).toEqual(['Dán', 'Paste']);
        expect(pairs('menu.resetView')).toEqual(['Đặt lại khung nhìn', 'Reset view']);
        expect(pairs('tool.undo')).toEqual(['Hoàn tác', 'Undo']);
        expect(pairs('tool.redo')).toEqual(['Làm lại', 'Redo']);
        expect(pairs('toast.undo')).toEqual(['Hoàn tác', 'Undo']);
        expect(pairs('toolbar.drawing')).toEqual(['Công cụ vẽ', 'Drawing tools']);
        expect(terminalT('en')('phone.drawingWith', { tool: 'Ray' })).toBe('Drawing: Ray');
    });

    it('terminalT fills params', () => {
        expect(terminalT('vi')('legend.removed', { name: 'RSI' })).toBe('Đã gỡ RSI');
        expect(terminalT('en')('phone.slot', { n: 2, count: 8 })).toBe('Chart 2/8');
        expect(terminalT('en')('phone.slot', { n: 2 })).toBe('Chart 2/{count}');
    });

    it('a missing text shows its key instead of throwing', () => {
        expect(terminalT('vi')('no.such' as TerminalKey)).toBe('no.such');
    });

    it('no hard-coded text in the terminal', () => {
        const files = terminalSources(TERMINAL);
        expect(files.length).toBeGreaterThan(3);
        expect(hardcodedLines(files)).toEqual([]);
    });
});

describe('locale helpers', () => {
    it('localePath', () => {
        expect(localePath('en', '/asset/FPT')).toBe('/en/asset/FPT');
        expect(localePath('vi', '/asset/FPT')).toBe('/asset/FPT');
    });

    it('numbers', () => {
        expect(formatNumber(1643.33, 'vi', { precision: 2 })).toBe('1.643,33');
        expect(formatNumber(1643.33, 'en', { precision: 2 })).toBe('1,643.33');
    });
});
