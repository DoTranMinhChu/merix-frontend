import { describe, expect, it } from 'vitest';
import { boardQuote, exchangeLabel, priceLimits, priceTone, tickSize } from './board';
import {
    formatBoardChange,
    formatBoardPct,
    formatBoardPrice,
    formatBoardVolume,
    formatProbabilityInt,
} from '../i18n/format';

const pt = (close: number, volume: number | null = 100) => ({
    date: '2026-12-18',
    open: null,
    high: null,
    low: null,
    close,
    volume,
});

describe('tickSize', () => {
    it('theo bậc giá HSX, HNX và UPCOM', () => {
        expect(tickSize(9990, 'HSX')).toBe(10);
        expect(tickSize(10000, 'HSX')).toBe(50);
        expect(tickSize(50000, 'HSX')).toBe(100);
        expect(tickSize(5000, 'HNX')).toBe(100);
        expect(tickSize(5000, 'UPCOM')).toBe(100);
    });
});

describe('priceLimits', () => {
    it('tính trần/sàn theo biên độ và bước giá', () => {
        expect(priceLimits(47750, 'HSX')).toEqual({ ceil: 51000, floor: 44450 });
        expect(priceLimits(9500, 'HSX')).toEqual({ ceil: 10150, floor: 8840 });
        expect(priceLimits(20000, 'HNX')).toEqual({ ceil: 22000, floor: 18000 });
        expect(priceLimits(10500, 'UPCOM')).toEqual({ ceil: 12000, floor: 9000 });
    });
    it('null khi sàn lạ hoặc tham chiếu không hợp lệ', () => {
        expect(priceLimits(1643, null)).toBeNull();
        expect(priceLimits(1643, 'XYZ')).toBeNull();
        expect(priceLimits(0, 'HSX')).toBeNull();
    });
});

describe('priceTone', () => {
    const limits = { ceil: 51000, floor: 44450 };
    it('trần, sàn rồi mới tới dấu', () => {
        expect(priceTone(51000, 47750, limits)).toBe('ceil');
        expect(priceTone(44450, 47750, limits)).toBe('floor');
        expect(priceTone(47750, 47750, limits)).toBe('ref');
        expect(priceTone(47800, 47750, limits)).toBe('up');
        expect(priceTone(47700, 47750, limits)).toBe('down');
        expect(priceTone(47800, 47750, null)).toBe('up');
    });
});

describe('boardQuote', () => {
    it('chỉ số thị trường không có trần/sàn', () => {
        const q = boardQuote({ level: 'MARKET', exchange: null, prices: [pt(1600), pt(1643.33)] });
        expect(q.limits).toBeNull();
        expect(q.price).toBe(1643.33);
        expect(q.ref).toBe(1600);
    });
    it('cổ phiếu có trần/sàn và thay đổi', () => {
        const q = boardQuote({
            level: 'STOCK',
            exchange: 'HSX',
            prices: [pt(47750), pt(48450, 8)],
        });
        expect(q.limits).toEqual({ ceil: 51000, floor: 44450 });
        expect(q.change).toBe(700);
        expect(q.changePct).toBeCloseTo(700 / 47750);
        expect(q.tone).toBe('up');
        expect(q.volume).toBe(8);
    });
    it('một điểm thì không có tham chiếu', () => {
        const q = boardQuote({ level: 'STOCK', exchange: 'HSX', prices: [pt(47750)] });
        expect(q.price).toBe(47750);
        expect(q.ref).toBeNull();
        expect(q.change).toBeNull();
        expect(q.tone).toBeNull();
    });
    it('không có điểm nào', () => {
        expect(boardQuote({ level: 'STOCK', exchange: 'HSX', prices: [] }).price).toBeNull();
    });
});

describe('exchangeLabel', () => {
    it('nhãn sàn', () => {
        expect(exchangeLabel('HSX')).toBe('HOSE');
        expect(exchangeLabel('UPCOM')).toBe('UPCoM');
        expect(exchangeLabel('HNX')).toBe('HNX');
        expect(exchangeLabel(null)).toBe('');
    });
});

describe('định dạng bảng giá', () => {
    it('giá', () => {
        expect(formatBoardPrice(47050, 'STOCK')).toBe('47.05');
        expect(formatBoardPrice(1643.33, 'MARKET')).toBe('1,643.33');
        expect(formatBoardPrice(null, 'STOCK')).toBe('—');
        expect(formatBoardPrice(NaN, 'STOCK')).toBe('—');
    });
    it('thay đổi có dấu', () => {
        expect(formatBoardChange(700, 'STOCK')).toBe('+0.70');
        expect(formatBoardChange(-700, 'STOCK')).toBe('\u22120.70');
        expect(formatBoardChange(0, 'STOCK')).toBe('0.00');
        expect(formatBoardChange(null, 'STOCK')).toBe('—');
    });
    it('phần trăm', () => {
        expect(formatBoardPct(0.0147)).toBe('+1.47%');
        expect(formatBoardPct(-0.0147)).toBe('\u22121.47%');
        expect(formatBoardPct(0)).toBe('0.00%');
        expect(formatBoardPct(null)).toBe('—');
    });
    it('khối lượng', () => {
        expect(formatBoardVolume('vi', 8097600)).toBe('8.10tr');
        expect(formatBoardVolume('en', 8097600)).toBe('8.10M');
        expect(formatBoardVolume('vi', 12345)).toBe('12.3k');
        expect(formatBoardVolume('en', 12345)).toBe('12.3K');
        expect(formatBoardVolume('vi', 999)).toBe('999');
        expect(formatBoardVolume('vi', null)).toBe('—');
    });
    it('xác suất nguyên', () => {
        expect(formatProbabilityInt(0.542)).toBe('54%');
        expect(formatProbabilityInt(null)).toBe('—');
    });
    it('xác suất chưa chắc chắn không bao giờ đọc thành 0% hay 100%', () => {
        expect(formatProbabilityInt(0.995)).toBe('99%');
        expect(formatProbabilityInt(0.004)).toBe('1%');
        expect(formatProbabilityInt(0)).toBe('0%');
        expect(formatProbabilityInt(1)).toBe('100%');
    });
});
