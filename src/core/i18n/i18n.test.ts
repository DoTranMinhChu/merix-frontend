/**
 * Cưỡng chế ADR-035 bằng test.
 *
 * Kiểu đã bắt được phần lớn: `en.ts` khai `Catalog` nên thiếu khoá là lỗi `astro check`. Những
 * gì kiểu **không** bắt được thì nằm ở đây:
 *
 * - một bản dịch bị bỏ quên dưới dạng *copy nguyên văn tiếng Việt*;
 * - một mã lỗi backend không có khoá tương ứng;
 * - một chuỗi hiển thị bị gõ cứng trở lại trong `.astro`.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { DEFAULT_LOCALE, LOCALES, errorMessage, resolveLocale, useTranslations } from './index';
import { en } from './en';
import { vi } from './vi';

const SRC = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

function sourceFiles(dir: string, out: { path: string; src: string }[] = []) {
    for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) {
            sourceFiles(full, out);
        } else if (/\.(astro|ts)$/.test(name) && !name.endsWith('.test.ts')) {
            out.push({
                path: full.slice(SRC.length).replace(/\\/g, '/'),
                src: readFileSync(full, 'utf8'),
            });
        }
    }
    return out;
}

const DIACRITIC = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

describe('catalog i18n', () => {
    it('hai catalog có đúng cùng tập khoá', () => {
        expect(Object.keys(en).sort()).toEqual(Object.keys(vi).sort());
    });

    it('không khoá nào của bản tiếng Anh còn sót chữ tiếng Việt', () => {
        // Một khoá bị quên thường được "dịch" bằng cách chép nguyên bản gốc. Kiểu không thấy,
        // vì chuỗi vẫn là chuỗi.
        const soTay: string[] = [];
        for (const [key, value] of Object.entries(en)) {
            if (typeof value === 'string' && DIACRITIC.test(value)) soTay.push(key);
        }
        expect(soTay, 'khoá tiếng Anh còn dấu tiếng Việt ⇒ chưa dịch').toEqual([]);
    });

    it('mỗi mục là chuỗi hoặc hàm, ở cả hai locale', () => {
        for (const key of Object.keys(vi) as (keyof typeof vi)[]) {
            const a = typeof vi[key];
            const b = typeof en[key];
            expect(b, `${String(key)}: vi là ${a} còn en là ${b}`).toBe(a);
        }
    });

    it('t() trả chuỗi không rỗng cho mọi khoá, ở mọi locale', () => {
        for (const locale of LOCALES) {
            const t = useTranslations(locale);
            for (const key of Object.keys(vi) as (keyof typeof vi)[]) {
                const entry = vi[key];
                // Hàm cần tham số; truyền mẫu tối thiểu để gọi được.
                const args = typeof entry === 'function' ? Array(entry.length).fill('X') : [];
                const out = (t as (k: string, ...a: unknown[]) => string)(String(key), ...args);
                expect(out, `${locale}/${String(key)} rỗng`).toBeTruthy();
            }
        }
    });
});

describe('giải locale', () => {
    it('đường dẫn thắng Accept-Language', () => {
        expect(resolveLocale(new URL('https://x/en/asset/FPT'), 'vi,vi-VN')).toBe('en');
    });

    it('không có tiền tố thì theo Accept-Language', () => {
        expect(resolveLocale(new URL('https://x/asset/FPT'), 'en-GB,en;q=0.9')).toBe('en');
    });

    it('không nhận ra gì thì về mặc định', () => {
        expect(resolveLocale(new URL('https://x/'), 'fr-FR,de;q=0.8')).toBe(DEFAULT_LOCALE);
        expect(resolveLocale(new URL('https://x/'), null)).toBe(DEFAULT_LOCALE);
    });

    it('đoạn đầu không phải locale thì không bị nhầm là locale', () => {
        expect(resolveLocale(new URL('https://x/admin/validation'), null)).toBe(DEFAULT_LOCALE);
    });
});

describe('chữ của lỗi đến từ MÃ, không từ message của backend', () => {
    const t = useTranslations('vi');

    it('mỗi mã backend biết trước đều có khoá riêng', () => {
        // Danh sách lấy từ `AppError::code()` và `NotFoundAs` của backend. Thêm mã mới ở backend
        // mà quên thêm khoá ở đây thì test này đỏ — không phải người dùng thấy chuỗi lạ.
        for (const code of [
            'BAD_REQUEST',
            'UNAUTHORIZED',
            'FORBIDDEN',
            'NOT_FOUND',
            'CONFLICT',
            'INTERNAL_ERROR',
            'FORECAST_NOT_READY',
            'BACKEND_UNREACHABLE',
            'TIMEOUT',
            'UNKNOWN',
        ]) {
            expect(Object.keys(vi), `thiếu khoá error.${code}`).toContain(`error.${code}`);
        }
    });

    it('message của backend KHÔNG được dùng làm chữ hiển thị', () => {
        const out = errorMessage(t, {
            code: 'NOT_FOUND',
            status: 404,
            message: 'khong co ma `XYZ`',
        });
        expect(out).toBe(vi['error.NOT_FOUND']);
        expect(out).not.toContain('khong co ma');
    });

    it('mã lạ rơi về câu dựa trên mã trạng thái, không rơi về chuỗi rỗng', () => {
        const out = errorMessage(t, { code: 'SOMETHING_NEW', status: 503, message: 'x' });
        expect(out).toContain('503');
    });

    it('mã lạ không có status thì vẫn nói được điều gì đó đúng', () => {
        expect(errorMessage(t, { code: 'SOMETHING_NEW' })).toBe(vi['error.UNKNOWN']);
    });

    it('FORECAST_NOT_READY mang theo mã cổ phiếu', () => {
        expect(errorMessage(t, { code: 'FORECAST_NOT_READY' }, { symbol: 'FPT' })).toContain('FPT');
    });
});

/**
 * Đếm dòng có chữ tiếng Việt **ngoài comment** trong một tập file.
 *
 * Comment tiếng Việt có dấu được ADR-033 cho phép; thứ bị cấm là chữ **hiển thị** gõ thẳng.
 */
function hardcodedLines(files: { path: string; src: string }[]): string[] {
    const out: string[] = [];
    for (const f of files) {
        for (const [i, line] of f.src.split('\n').entries()) {
            const code = line.replace(/^\s*(\/\/|\*|\/\*).*/, '');
            if (DIACRITIC.test(code)) out.push(`${f.path}:${i + 1}`);
        }
    }
    return out;
}

describe('không gõ cứng chuỗi hiển thị trong trang', () => {
    const pages = sourceFiles(join(SRC, 'pages'));
    const layouts = sourceFiles(join(SRC, 'layouts'));

    /**
     * Trang công khai và layout: **luật cứng**.
     *
     * Đây là chỗ người ngoài tổ chức đọc, và là chỗ bản tiếng Anh phải đúng ngay ngày đầu. Không
     * có ngoại lệ nào ở đây.
     *
     * `wireframe` nằm ngoài: nó là bản phác dùng lúc thiết kế, không phục vụ ai.
     */
    it('trang công khai và layout: không một chữ hiển thị nào gõ thẳng', () => {
        const scope = [...pages, ...layouts].filter(
            (f) =>
                !f.path.includes('wireframe') &&
                !f.path.includes('pages/admin/') &&
                // Văn xuôi dài — xem ghi chú ở test cuối describe này.
                !f.path.endsWith('pages/methodology.astro'),
        );
        expect(scope.length).toBeGreaterThan(3);
        expect(
            hardcodedLines(scope),
            'chuỗi hiển thị của trang công khai phải nằm trong catalog i18n (ADR-035)',
        ).toEqual([]);
    });

    /**
     * Khu vực admin: **bánh cóc**, không phải luật cứng.
     *
     * Người đọc trang admin là đội vận hành, và bản tiếng Anh của nó không chặn việc gì. Nên nợ
     * này được ghi sổ và siết dần, thay vì chiếm chỗ của trang công khai. Mốc chỉ đi xuống.
     */
    const ADMIN_BASELINE = 142;

    it('khu vực admin: chữ gõ cứng không được tăng', () => {
        const admin = pages.filter((f) => f.path.includes('pages/admin/'));
        const found = hardcodedLines(admin).length;
        expect(
            found,
            `chữ gõ cứng ở admin TĂNG: ${found} dòng, mốc ${ADMIN_BASELINE}. ` +
                'Chuỗi mới phải vào catalog (ADR-035).',
        ).toBeLessThanOrEqual(ADMIN_BASELINE);
        expect(
            found,
            `chữ gõ cứng ở admin giảm còn ${found}; hạ ADMIN_BASELINE xuống ${found}.`,
        ).toBeGreaterThan(ADMIN_BASELINE - 20);
    });

    /**
     * `methodology.astro` nằm ngoài cả hai luật, và đó là một quyết định chứ không phải bỏ sót.
     *
     * Nó là **văn xuôi dài** — vài trăm từ giải thích phương pháp, có cấu trúc đoạn và nhấn mạnh
     * riêng. Nhét một trang như vậy vào catalog khoá–giá trị cho ra hàng chục khoá
     * `methodology.para17` mà không ai đọc nổi, và bản dịch sẽ mất mạch vì dịch theo từng mảnh.
     * Dạng đúng cho nó là **một file nội dung cho mỗi locale** (`methodology.vi.md` /
     * `methodology.en.md` qua content collection), và đó là một việc riêng.
     */
    it('trang phương pháp vẫn là một trang, chưa tách nội dung theo locale', () => {
        const methodology = pages.find((f) => f.path.endsWith('pages/methodology.astro'));
        expect(
            methodology,
            'methodology.astro đã bị đổi tên hoặc xoá — xem lại ghi chú trên',
        ).toBeDefined();
    });
});
