import { describe, expect, it } from 'vitest';
import { DIACRITIC } from '../../core/i18n/hardcoded';
import type { TesterReason } from '../formula/tester';
import { testerEn, testerT, testerVi, type TesterKey } from './tester';

const keys = Object.keys(testerVi) as TesterKey[];
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('catalog tester', () => {
    it('same keys and placeholders, and no Vietnamese marks in English', () => {
        expect(Object.keys(testerEn).sort()).toEqual([...keys].sort());
        for (const k of keys) {
            expect(new Set(placeholders(testerEn[k])), k).toEqual(
                new Set(placeholders(testerVi[k])),
            );
        }
        expect(keys.filter((k) => DIACRITIC.test(testerEn[k]))).toEqual([]);
    });

    it('the warnings are worded exactly as agreed', () => {
        expect(testerVi).toMatchObject({
            'tester.past': 'Đây là kết quả thử trên giá cũ, không phải mức lãi sẽ có.',
            'tester.notModelled':
                'Chưa tính: lệnh lớn làm giá chạy, khớp một phần, lãi vay, thuế cổ tức, thời gian chờ tiền bán về. Giá đã điều chỉnh nên số cổ phiếu và số tiền chỉ gần đúng.',
            'sweep.best':
                'Bộ đứng đầu bảng là bộ hợp nhất với quá khứ, thường có phần may. Hãy so với cột "Kiểm lại": đó là đoạn chưa dùng để chọn.',
            'sweep.repeat':
                'Dò lại nhiều lần rồi chọn theo cột "Kiểm lại" thì cột đó cũng mất ý nghĩa.',
        });
        expect(testerEn).toMatchObject({
            'tester.past': 'This is a test on past prices, not a return you will get.',
            'tester.notModelled':
                'Not included: price moves caused by large orders, partial fills, margin interest, dividend tax and waiting for sale proceeds. Prices are adjusted, so share counts and amounts are approximate.',
            'sweep.best':
                'The top row fits the past best, often partly by luck. Compare it with "Check": that part was not used to choose.',
            'sweep.repeat':
                'If you keep sweeping and pick by "Check", that column stops meaning anything.',
        });
    });

    it('never sounds like advice or a promise', () => {
        for (const k of keys) {
            expect(testerVi[k], k).not.toMatch(
                /dự báo|xác suất|khuyến nghị|nên mua|nên bán|tín hiệu/i,
            );
            expect(testerEn[k], k).not.toMatch(/forecast|probabilit|recommend|signal|should buy/i);
        }
    });

    it('each failure has its own words', () => {
        // `satisfies`: thêm lý do mới thì ca này không biên dịch.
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
            barsChanged: 1,
            argument: 1,
            superseded: 1,
            noBuy: 1,
            notCausal: 1,
            timeframe: 1,
            rules: 1,
            noBars: 1,
            params: 1,
            changed: 1,
            nowOpen: 1,
            noAxes: 1,
            tooManyAxes: 1,
            axisRepeated: 1,
            axisUnknown: 1,
            stepInvalid: 1,
            wholeSteps: 1,
            outOfRange: 1,
            tooManyCombinations: 1,
        } satisfies Record<TesterReason, 1>;
        const names = Object.keys(reasons) as TesterReason[];
        for (const catalog of [testerVi, testerEn]) {
            const texts = names.map((name) => catalog[`tester.fail.${name}`]);
            expect(texts.every(Boolean)).toBe(true);
            expect(new Set(texts).size).toBe(names.length);
        }
    });

    it('fills params and keeps the missing ones visible', () => {
        expect(testerT('vi')('sweep.progress', { done: 3, total: 10 })).toBe('Đã chạy 3/10 tổ hợp');
        expect(testerT('en')('sweep.count')).toBe('{total} combinations');
    });
});
