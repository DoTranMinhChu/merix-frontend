/**
 * Test các ràng buộc nghiệp vụ ở phía frontend, và đối chiếu kiểu với hợp đồng OpenAPI sinh từ backend.
 *
 * # Vì sao frontend cần test riêng cho những điều này
 *
 * Kiểu viết tay lệch hợp đồng thì trang hiện `undefined` mà không gì báo.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
    STALE_LAG_DAYS,
    type ChartAdjustmentDto,
    type ChartAdjustments,
    type ChartBarDto,
    type ChartBars,
    type ChartEventDto,
    type ChartEvents,
} from './types';
import { LOCALES } from '@core/i18n';
import { vi } from '@core/i18n/vi';
import { en } from '@core/i18n/en';

/** Catalog của từng locale, để kiểm "mọi giá trị enum đều có nhãn **ở mọi ngôn ngữ**". */
const CATALOGS: Record<(typeof LOCALES)[number], Record<string, unknown>> = { vi, en };

const openapi = JSON.parse(
    readFileSync(
        fileURLToPath(new URL('../../../contracts/openapi.json', import.meta.url)),
        'utf8',
    ),
);

/**
 * Các giá trị của một schema enum trong hợp đồng sinh từ backend (`contracts/openapi.json`).
 *
 * Thiếu schema hoặc enum rỗng thì ném lỗi chứ không trả mảng rỗng: một phép đối chiếu với tập
 * rỗng không còn là đối chiếu — nó chỉ báo đỏ vì chính nó sai.
 */
function enumValues(name: string): string[] {
    const schema = openapi?.components?.schemas?.[name];
    if (!schema)
        throw new Error(`openapi.json không có schema ${name} (chạy: npm run gen:contract)`);
    if (!Array.isArray(schema.enum) || schema.enum.length === 0) {
        throw new Error(`schema ${name} có enum rỗng`);
    }
    return schema.enum.map(String);
}

describe('đối chiếu với contracts/openapi.json', () => {
    /**
     * Mọi giá trị enum của hợp đồng phải có nhãn **ở mọi ngôn ngữ**.
     *
     * Trước ADR-035 phép kiểm này đọc một bảng `Record<Status, string>` trong TypeScript, nên nó
     * chỉ chứng minh được *một* ngôn ngữ có nhãn. Giờ nhãn nằm trong catalog, và phép kiểm duyệt
     * **từng locale** — thêm một trạng thái ở backend mà chỉ dịch tiếng Việt sẽ đỏ ở đây, thay vì
     * hiện ra dưới dạng một ô trống trên bản tiếng Anh.
     */
    function expectLabelled(prefix: string, values: string[]) {
        for (const [code, catalog] of Object.entries(CATALOGS)) {
            for (const value of values) {
                const key = `${prefix}.${value}`;
                const entry = catalog[key];
                expect(typeof entry, `${code} thiếu khoá \`${key}\``).toBe('string');
                expect(
                    (entry as string).trim().length,
                    `${code}: \`${key}\` để trống`,
                ).toBeGreaterThan(0);
            }
        }
    }

    it('ValidationStatus khớp hợp đồng và có nhãn ở mọi ngôn ngữ', () => {
        expectLabelled('validation', enumValues('ValidationStatus'));
    });

    it('AssetLevel khớp hợp đồng', () => {
        expect(enumValues('AssetLevel').sort()).toEqual(['MARKET', 'SECTOR', 'STOCK']);
    });
});

describe('kiểu dữ liệu biểu đồ khớp hai chiều với hợp đồng', () => {
    /** Tên thuộc tính của một schema; thiếu schema thì ném lỗi, không trả mảng rỗng. */
    function properties(name: string): string[] {
        const schema = openapi?.components?.schemas?.[name];
        if (!schema?.properties)
            throw new Error(`openapi.json không có schema ${name} (chạy: npm run gen:contract)`);
        return Object.keys(schema.properties).sort();
    }

    // Một đối tượng đầy đủ theo kiểu: thiếu hay thừa khoá đều là lỗi biên dịch (`astro check`).
    const samples: Record<string, Record<string, true>> = {
        ChartBarDto: {
            date: true,
            open: true,
            high: true,
            low: true,
            close: true,
            volume: true,
            value: true,
            openRaw: true,
            highRaw: true,
            lowRaw: true,
            closeRaw: true,
            ohlcFilled: true,
            ohlcSuspect: true,
        } satisfies Record<keyof ChartBarDto, true>,
        ChartBars: {
            symbol: true,
            level: true,
            exchange: true,
            unit: true,
            priceBasis: true,
            bars: true,
            nextBefore: true,
        } satisfies Record<keyof ChartBars, true>,
        ChartEventDto: {
            exDate: true,
            code: true,
            valuePerShare: true,
            ratio: true,
        } satisfies Record<keyof ChartEventDto, true>,
        ChartEvents: { items: true } satisfies Record<keyof ChartEvents, true>,
        ChartAdjustmentDto: { from: true, to: true, factor: true } satisfies Record<
            keyof ChartAdjustmentDto,
            true
        >,
        ChartAdjustments: { basis: true, items: true } satisfies Record<
            keyof ChartAdjustments,
            true
        >,
    };

    for (const [name, sample] of Object.entries(samples)) {
        it(name, () => {
            expect(Object.keys(sample).sort()).toEqual(properties(name));
        });
    }
});

describe('ngưỡng dữ liệu cũ', () => {
    it('đường và đủ nhỏ để phát hiện được trễ thực tế', () => {
        expect(STALE_LAG_DAYS).toBeGreaterThan(0);
        // Nghỉ Tết dài nhất ở VN khoảng 9 ngày lịch. Ngưỡng trên mức đó sẽ không bao giờ báo.
        expect(STALE_LAG_DAYS).toBeLessThanOrEqual(10);
    });
});
