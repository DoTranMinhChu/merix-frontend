import { describe, it, expect } from 'vitest';
import { stale, readWatchlist, escapeHtml } from './market';
import type { SnapshotForecast } from './market';
import { TARGET_ABSOLUTE, classify } from './target';
describe('research data presentation', () => {
    it('labels stale and absent dates explicitly', () => {
        const now = Date.parse('2026-10-22T00:00:00Z');
        expect(stale('2026-10-21', now)).toBe(false);
        expect(stale('2026-10-01', now)).toBe(true);
        expect(stale(null, now)).toBe(true);
    });
    it('bounds and sanitizes persisted watchlists', () => {
        expect(readWatchlist('invalid')).toEqual([]);
        expect(readWatchlist('{"x":1}')).toEqual([]);
        expect(readWatchlist('["FPT","FPT","<script>",null,"VCB"]')).toEqual(['FPT', 'VCB']);
        expect(
            readWatchlist(JSON.stringify(Array.from({ length: 150 }, (_, i) => `X${i}`))),
        ).toHaveLength(100);
    });
    it('escapes hostile names before inserting dynamic HTML', () => {
        expect(escapeHtml('<img src=x onerror="x">')).toBe(
            '&lt;img src=x onerror=&quot;x&quot;&gt;',
        );
        expect(escapeHtml("'&")).toBe('&#39;&amp;');
    });
});

/**
 * Ô xác suất của trang danh sách sống hay chết theo `SnapshotForecast.evidence`.
 *
 * Trước vòng này, trường ấy không có một test nào ở phía giao diện: `classify` trả "chưa có cơ
 * sở" khi không suy được dải, nên một `evidence` im lặng thành `null` biến **mọi dòng** của
 * trang danh sách thành "Chưa có cơ sở" mà không gì đỏ. Đo được ở backend: thay `ciLow` bằng
 * `NULL` trong truy vấn snapshot, 39/39 test `--test api` vẫn xanh.
 */
describe('snapshot: hai biên khoảng là thứ quyết định ô này nói gì', () => {
    const snap = (evidence: unknown): SnapshotForecast =>
        ({
            targetDefinition: TARGET_ABSOLUTE,
            predictionStatus: 'LIVE',
            validationStatus: 'VALIDATED_PROSPECTIVE',
            probabilityUp: 0.62,
            probabilityNotUp: 0.38,
            abstainReason: null,
            dataThrough: '2026-10-23',
            asOf: '2026-10-23',
            modelVersion: 'equal_ensemble.v1',
            evidence,
        }) as never;

    it('có khoảng thì ô gọn nói được có tín hiệu hay không', () => {
        // w = 5,4 ⇒ dải ≈ 0,0822. 0,62 lệch 0,12 — ngoài dải.
        expect(classify(snap({ ciLow: 1.5, ciHigh: 6.9 })).kind).toBe('signal');
        // Cùng khoảng ấy, 0,55 lệch 0,05 — TRONG dải.
        expect(classify({ ...snap({ ciLow: 1.5, ciHigh: 6.9 }), probabilityUp: 0.55 }).kind).toBe(
            'no-signal',
        );
    });

    it('thiếu khoảng thì ô gọn nói CHƯA CÓ CƠ SỞ, không rơi về một dải mặc định', () => {
        for (const e of [
            null,
            undefined,
            { ciLow: null, ciHigh: 6.9 },
            { ciLow: 1.5, ciHigh: null },
        ]) {
            const s = classify(snap(e));
            expect(s.kind, `evidence=${JSON.stringify(e)}`).toBe('no-basis');
            expect(s.kind === 'no-basis' && s.why).toBe('khong-suy-duoc-dai');
        }
    });

    it('dải của ô gọn suy từ CHÍNH khoảng của nó, không phải một hằng số', () => {
        const hep = classify({
            ...snap({ ciLow: 0.4, ciHigh: 2.2 }),
            probabilityUp: 0.56,
        });
        const rong = classify({
            ...snap({ ciLow: -8, ciHigh: 12 }),
            probabilityUp: 0.56,
        });
        // Cùng một xác suất, hai khoảng khác nhau ⇒ hai kết luận khác nhau.
        expect(hep.kind).toBe('signal');
        expect(rong.kind).toBe('no-signal');
    });

    it('`includesThisAsset` đi theo từng dòng và KHÔNG đổi trạng thái của ô', () => {
        const inPopulation = snap({ ciLow: 1.5, ciHigh: 6.9, includesThisAsset: true });
        const outOfPopulation = snap({ ciLow: 1.5, ciHigh: 6.9, includesThisAsset: false });
        // Cùng mô hình, cùng khoảng ⇒ cùng trạng thái. Cờ này KHÔNG được làm mô hình "yếu đi";
        // nó nói một chuyện khác hẳn: bằng chứng đo trên nhóm nào. Trộn hai chuyện lại là nói sai.
        expect(classify(inPopulation).kind).toBe('signal');
        expect(classify(outOfPopulation).kind).toBe('signal');
        // Câu cảnh báo được kiểm ở chỗ nó được vẽ ra: `probabilityView.test.ts`.
        expect(outOfPopulation.evidence?.includesThisAsset).toBe(false);
    });
});
