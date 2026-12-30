import { describe, expect, it } from 'vitest';
import { boardRowsHtml, currentIndices, indexOrder, sparkSvg, watchRowsHtml } from './boardView';
import type { MarketAsset } from '../../core/api/market';
import { useTranslations } from '@core/i18n';

const t = useTranslations('vi');

describe('dải chỉ số', () => {
    it('VN-Index đứng đầu, rồi HNX, UPCoM; chỉ số khác giữ thứ tự sau cùng', () => {
        const items = ['HNXINDEX', 'UPCOMINDEX', 'VN30', 'VNINDEX'].map(
            (symbol) => ({ symbol }) as MarketAsset,
        );
        expect(indexOrder(items).map((a) => a.symbol)).toEqual([
            'VNINDEX',
            'HNXINDEX',
            'UPCOMINDEX',
            'VN30',
        ]);
    });
    it('an ended index is left out, one that is late or has no price stays', () => {
        const days = [21, 22, 23, 24, 25, 28, 29, 30].map((d) => `2026-12-${d}`);
        /** Chỉ số thiếu `late` phiên cuối. */
        const index = (symbol: string, late: number) =>
            ({
                symbol,
                prices: days.slice(0, days.length - late).map((date) => ({ date })),
            }) as MarketAsset;
        const kept = (...items: MarketAsset[]) => currentIndices(items).map((a) => a.symbol);
        expect(kept(index('HNXINDEX', 5), index('UPCOMINDEX', 0))).toEqual(['UPCOMINDEX']);
        for (const late of [1, 2, 3, 4])
            expect(kept(index('VNINDEX', late), index('UPCOMINDEX', 0))).toHaveLength(2);
        expect(kept(index('VNINDEX', 8), index('UPCOMINDEX', 0))).toHaveLength(2);
        expect(kept(index('VNINDEX', 8))).toEqual(['VNINDEX']);
    });
});

describe('bảng theo dõi', () => {
    it('danh sách rỗng là một dòng hướng dẫn', () => {
        const html = watchRowsHtml(t, [], 0);
        expect(html.match(/<tr>/g)).toHaveLength(1);
        expect(html).toContain('Chưa theo dõi mã nào');
    });
    it('đang theo dõi mà không có dòng nào trả về thì không nói "chưa theo dõi"', () => {
        const html = watchRowsHtml(t, [], 2);
        expect(html.match(/<tr>/g)).toHaveLength(1);
        expect(html).not.toContain('Chưa theo dõi mã nào');
        expect(html).toContain('Không có số liệu giá cho các mã đang theo dõi');
    });
    it('một mã: giá theo nghìn đồng, tô theo tham chiếu, liên kết tới trang mã', () => {
        const a = {
            symbol: 'FPT',
            level: 'STOCK',
            exchange: 'HSX',
            prices: [
                { date: '2026-12-17', open: null, high: null, low: null, close: 47750, volume: 1 },
                {
                    date: '2026-12-18',
                    open: null,
                    high: null,
                    low: null,
                    close: 47050,
                    volume: null,
                },
            ],
            forecast: null,
        } as unknown as MarketAsset;
        const html = watchRowsHtml(t, [a], 1);
        expect(html).toContain('href="/asset/FPT"');
        expect(html).toContain('47.75');
        expect(html).toContain('class="num down"><b>47.05</b>');
        expect(html).toContain('−1.47%');
        expect(html).not.toContain('NaN');
        expect(html).toContain('Chưa có dự báo');
    });
    it('bảng giá trang chủ: thêm cột sao và tên; rỗng thì dòng chữ đã truyền vào', () => {
        const a = {
            symbol: 'FPT',
            name: 'FPT Corporation',
            level: 'STOCK',
            exchange: 'HSX',
            prices: [
                { date: '2026-12-17', open: null, high: null, low: null, close: 47750, volume: 1 },
                { date: '2026-12-18', open: null, high: null, low: null, close: 47050, volume: 9 },
            ],
            forecast: null,
        } as unknown as MarketAsset;
        const html = boardRowsHtml(t, [a], 'rỗng');
        expect(html).toContain('data-star="FPT"');
        expect(html).toContain('FPT Corporation');
        expect(html).toMatch(/<th scope="row" class="tick down"><a href="\/asset\/FPT">/);
        expect(html.match(/<td/g)).toHaveLength(9);
        const empty = boardRowsHtml(t, [], 'Chưa theo dõi mã nào');
        expect(empty).toBe('<tr><td colspan="10" class="l mute">Chưa theo dõi mã nào</td></tr>');
    });
    it('biểu đồ nhỏ dưới hai phiên thì không vẽ', () => {
        expect(sparkSvg([47050])).not.toContain('<svg');
        expect(sparkSvg([1, 2])).toContain('class="spark up"');
    });
});
