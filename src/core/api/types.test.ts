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

const openapi = JSON.parse(
    readFileSync(
        fileURLToPath(new URL('../../../contracts/openapi.json', import.meta.url)),
        'utf8',
    ),
);

/** Thiếu schema hay enum rỗng thì ném lỗi: đối chiếu với tập rỗng thì luôn xanh. */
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
    it('AssetLevel khớp hợp đồng', () => {
        expect(enumValues('AssetLevel').sort()).toEqual(['MARKET', 'SECTOR', 'STOCK']);
    });
});

describe('kiểu dữ liệu biểu đồ khớp hai chiều với hợp đồng', () => {
    function properties(name: string): string[] {
        const schema = openapi?.components?.schemas?.[name];
        if (!schema?.properties)
            throw new Error(`openapi.json không có schema ${name} (chạy: npm run gen:contract)`);
        return Object.keys(schema.properties).sort();
    }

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
        // Đợt nghỉ dài nhất khoảng 9 ngày lịch.
        expect(STALE_LAG_DAYS).toBeLessThanOrEqual(10);
    });
});
