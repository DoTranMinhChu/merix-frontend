import { expect, it } from 'vitest';
import { driftLines } from './drift';

const cell = (
    name: string,
    variant: string,
    status: string,
    notScoredReason: string | null,
    decides = false,
) => ({
    cell: name,
    variant,
    decides,
    status,
    notScoredReason,
});

it('groups the cells of a month by model and result', () => {
    const stats = {
        reason: null,
        checked: [
            {
                month: '2027-08-01',
                cells: [
                    cell('stock-h1-T1', 'BASE', 'NOT_SCORED', 'TOO_FEW_SESSIONS'),
                    cell('stock-h1-T2', 'BASE', 'BAD', null, true),
                    cell('market-h1-T1', 'BASE', 'BAD', null),
                    cell('market-h1-T2', 'BASE', 'NOT_SCORED', 'TOO_FEW_SESSIONS'),
                    cell('stock-h1-T2', 'ADAPTIVE', 'NOT_BAD', null),
                ],
            },
        ],
    };
    expect(driftLines('vi', stats)).toEqual([
        '08/2027 · Bản chính (chưa hiện cho người dùng): Không chấm được (Chưa đủ 120 phiên): cổ phiếu từ giá đóng cửa trước, VN-Index từ giá mở cửa',
        '08/2027 · Bản chính: Xấu: cổ phiếu từ giá mở cửa',
        '08/2027 · Bản chính (chưa hiện cho người dùng): Xấu: VN-Index từ giá đóng cửa trước',
        '08/2027 · Bản thích ứng (chỉ báo cáo): Không xấu: cổ phiếu từ giá mở cửa',
    ]);
});

it('says nothing for a day without a check or another job', () => {
    expect(driftLines('en', { checked: [], reason: 'ALREADY_CHECKED' })).toEqual([]);
    expect(driftLines('en', { checked: 12 })).toEqual([]);
    expect(driftLines('en', null)).toEqual([]);
});
