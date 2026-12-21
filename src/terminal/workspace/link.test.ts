import { describe, expect, it } from 'vitest';
import { ChartLink } from './link';

describe('ChartLink', () => {
    it('chuyển khoảng thời gian tới ô đang nghe và ngừng sau khi gỡ', () => {
        const link = new ChartLink();
        const got: unknown[] = [];
        const off = link.onRange((m) => got.push(m));
        link.publishRange({ source: 0, from: 1, to: 2 });
        expect(got).toEqual([{ source: 0, from: 1, to: 2 }]);
        off();
        link.publishRange({ source: 0, from: 3, to: 4 });
        expect(got).toHaveLength(1);
    });

    it('chuyển con trỏ và gỡ được', () => {
        const link = new ChartLink();
        const got: unknown[] = [];
        const off = link.onCrosshair((m) => got.push(m));
        link.publishCrosshair({ source: 1, time: null });
        off();
        link.publishCrosshair({ source: 1, time: 5 });
        expect(got).toEqual([{ source: 1, time: null }]);
    });
});
