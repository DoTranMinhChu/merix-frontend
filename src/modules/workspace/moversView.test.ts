import { describe, expect, it } from 'vitest';
import { moverExchanges, moversHtml } from './moversView';
import type { ExchangeBreadth, MarketBreadth } from '../../core/api/market';
import { useTranslations } from '@core/i18n';

const vi = useTranslations('vi');
const en = useTranslations('en');

function item(exchange: string, over: Partial<ExchangeBreadth> = {}): ExchangeBreadth {
    return {
        exchange,
        tradingDate: '2026-12-18',
        prevTradingDate: '2026-12-17',
        advancers: 127,
        decliners: 199,
        unchanged: 46,
        gainers: [],
        losers: [],
        ...over,
    };
}

/** Số liệu thật của `merix_dev` ngày 18/12: DAH chạm trần HOSE, BAB chạm trần HNX (10%). */
const BREADTH: MarketBreadth = {
    refreshedAt: '2026-12-18T09:00:00Z',
    items: [
        item('HSX', {
            gainers: [{ symbol: 'DAH', close: 3850, changePct: 6.94444444444444, volume: 1579000 }],
            losers: [
                { symbol: 'DXG', close: 9610, changePct: -4.378109452736319, volume: 11882600 },
            ],
        }),
        item('HNX', {
            gainers: [
                { symbol: 'BAB', close: 12500, changePct: 9.649122807017545, volume: 247800 },
            ],
            losers: [],
        }),
    ],
};

describe('top tăng/giảm theo sàn', () => {
    it('an exchange without stocks has no tab', () => {
        const items = [item('HSX'), item('UPCOM')];
        expect(moverExchanges({ items, refreshedAt: null })).toEqual(['HSX', 'UPCOM']);
        // Chưa có số liệu hay tải lỗi: vẫn một thẻ để khung nói lý do.
        expect(moverExchanges({ items: [], refreshedAt: null })).toEqual(['HSX']);
    });
    it('chọn sàn nào thì hiện mã của sàn đó, không lẫn sàn khác', () => {
        const hsx = moversHtml(vi, BREADTH, 'HSX');
        const hnx = moversHtml(vi, BREADTH, 'HNX');
        expect(hsx).toContain('href="/asset/DAH"');
        expect(hsx).not.toContain('BAB');
        expect(hnx).toContain('href="/asset/BAB"');
        expect(hnx).not.toContain('DAH');
    });
    it('hai bảng có caption và tiêu đề cột có scope', () => {
        const html = moversHtml(vi, BREADTH, 'HSX');
        expect(html.match(/<table/g)).toHaveLength(2);
        expect(html.match(/<caption/g)).toHaveLength(2);
        expect(html).not.toMatch(/<th[\s>](?![^>]*scope=)/);
    });
    it('giá theo nghìn đồng, % hai số lẻ, khối lượng có hậu tố; mã chạm trần tô tím', () => {
        const html = moversHtml(vi, BREADTH, 'HSX');
        expect(html).toContain('3.85');
        expect(html).toContain('+6.94%');
        expect(html).toContain('1.58tr');
        expect(html).toMatch(/class="tick ceil"[^>]*><a href="\/asset\/DAH"/);
        expect(html).toContain('−4.38%');
        expect(html).toMatch(/class="tick down"[^>]*><a href="\/asset\/DXG"/);
        expect(moversHtml(vi, BREADTH, 'HNX')).toMatch(
            /class="tick ceil"[^>]*><a href="\/asset\/BAB"/,
        );
    });
    it('tải lỗi thì một dòng báo lỗi, không nói "chưa có số liệu phiên"', () => {
        const html = moversHtml(
            vi,
            { items: [], refreshedAt: null },
            'HSX',
            'Không tải được dữ liệu.',
        );
        expect(html).toContain('Không tải được dữ liệu.');
        expect(html).not.toContain('Chưa có số liệu phiên');
        expect(html).not.toContain('<table');
    });
    it('sàn vắng mặt hoặc danh sách rỗng thì là một dòng trống có chữ, không vỡ', () => {
        const upcom = moversHtml(vi, BREADTH, 'UPCOM');
        expect(upcom.match(/<tr><td colspan="4"/g)).toHaveLength(2);
        expect(upcom).toContain('Chưa có số liệu phiên');
        expect(moversHtml(vi, BREADTH, 'HNX').match(/<tr><td colspan="4"/g)).toHaveLength(1);
        const empty = moversHtml(en, { items: [], refreshedAt: null }, 'HSX');
        expect(empty).toContain('No session data yet');
        expect(empty).not.toContain('NaN');
    });
});
