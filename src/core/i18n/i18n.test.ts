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
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { DEFAULT_LOCALE, LOCALES, errorMessage, resolveLocale, useTranslations } from './index';
import { en } from './en';
import { formatDateTime } from './format';
import { vi } from './vi';

describe('formatDateTime', () => {
    it('hiện giờ Việt Nam, không phải giờ UTC của máy chủ', () => {
        // 18:14 UTC ngày 10 là 01:14 sáng ngày 11 ở Việt Nam.
        const s = formatDateTime('en', '2026-12-10T18:14:42Z') ?? '';
        expect(s).toContain('11');
        expect(s).toContain('01:14');
    });
    it('không có mốc thì trả null để trang nói "chưa có"', () => {
        expect(formatDateTime('vi', null)).toBeNull();
    });
});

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

    it('vi catalog has no English jargon outside parentheses', () => {
        // Thuật ngữ chỉ được đứng trong ngoặc, sau tên tiếng Việt. Thêm từ là thêm một dòng.
        const JARGON = [
            'Brier',
            'skill',
            'horizon',
            'model',
            'baseline',
            'calibration',
            'validation',
            'validated',
            'status',
            'label',
            'source',
            'signal',
            'abstain',
            'ensemble',
            'CI',
            'snapshot',
            'dashboard',
            'workspace',
        ];
        const re = new RegExp(`\\b(${JARGON.join('|')})\\b`, 'i');
        const offenders: string[] = [];
        for (const [key, entry] of Object.entries(vi)) {
            if (key.startsWith('admin.')) continue;
            const fn = entry as unknown as (...a: unknown[]) => string;
            const values =
                typeof entry === 'function'
                    ? [fn(...Array(fn.length).fill('X')), fn(...Array(fn.length).fill(1))]
                    : [entry as string];
            for (const v of values) {
                let s = v;
                // Bỏ từng lớp ngoặc từ trong ra ngoài.
                while (/\([^()]*\)/.test(s)) s = s.replace(/\([^()]*\)/g, '');
                const m = re.exec(s);
                if (m) {
                    offenders.push(`${key}: ${m[0]}`);
                    break;
                }
            }
        }
        expect(offenders).toEqual([]);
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
            message: 'không có mã `XYZ`',
        });
        expect(out).toBe(vi['error.NOT_FOUND']);
        expect(out).not.toContain('không có mã');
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
 * Xoá nội dung comment, **giữ nguyên số dòng**.
 *
 * Ba dạng comment tồn tại trong một file `.astro`, và phép dò cũ chỉ biết hai:
 *
 * - `// …` và `/* … *\/` trong frontmatter;
 * - `{/* … *\/}` trong **template** — comment của chính Astro, không bao giờ tới trình duyệt.
 *
 * Dạng thứ ba là dạng bị bỏ sót, và nó chiếm toàn bộ 15 dòng cuối cùng của mốc admin: mười lăm
 * lời giải thích *vì sao một cột được trình bày như vậy*, bị đếm như thể chúng là chữ hiển thị.
 * Hệ quả nếu không sửa: cách duy nhất để hạ mốc về 0 là **xoá tài liệu**, và một phép đo thưởng
 * cho việc xoá tài liệu là một phép đo sai.
 *
 * Thay bằng khoảng trắng thay vì cắt bỏ, để số dòng trong thông báo vẫn trỏ đúng chỗ.
 */
function stripComments(src: string): string {
    const blank = (m: string) => m.replace(/[^\n]/g, ' ');
    return src
        .replace(/\{\/\*[\s\S]*?\*\/\}/g, blank)
        .replace(/\/\*[\s\S]*?\*\//g, blank)
        .replace(/(^|[^:])\/\/.*$/gm, (_m, lead: string) => lead);
}

/**
 * Đếm dòng có chữ tiếng Việt **ngoài comment** trong một tập file.
 *
 * Comment tiếng Việt có dấu được ADR-033 cho phép; thứ bị cấm là chữ **hiển thị** gõ thẳng.
 */
function hardcodedLines(files: { path: string; src: string }[]): string[] {
    const out: string[] = [];
    for (const f of files) {
        for (const [i, line] of stripComments(f.src).split('\n').entries()) {
            if (DIACRITIC.test(line)) out.push(`${f.path}:${i + 1}`);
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
     */
    it('trang công khai và layout: không một chữ hiển thị nào gõ thẳng', () => {
        const scope = [...pages, ...layouts].filter(
            (f) =>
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
     * Khu vực admin: **luật cứng**, không còn bánh cóc.
     *
     * Trước đây mốc là 142 dòng, và nó là một bánh cóc vì món nợ quá lớn để trả trong một lượt.
     * Nay nó bằng 0, nên không còn lý do giữ một phép đo chỉ chặn việc *tăng*: một luật cứng nói
     * đúng điều ta muốn, và nó không cần ai nhớ hạ mốc.
     */
    it('khu vực admin: không một chữ hiển thị nào gõ thẳng', () => {
        const admin = pages.filter((f) => f.path.includes('pages/admin/'));
        expect(admin.length).toBeGreaterThan(2);
        expect(
            hardcodedLines(admin),
            'chuỗi hiển thị của trang admin phải nằm trong catalog i18n (ADR-035)',
        ).toEqual([]);
    });

    /**
     * Component dựng HTML cũng là giao diện.
     *
     * Hai test trên chỉ nhìn `pages/` và `layouts/`, nên chúng từng xanh trong khi
     * `modules/forecast/evidenceView.ts` và `modules/workspace/probabilityView.ts` dựng hàng
     * chục câu tiếng Việt vào đúng những trang ấy. Một trang "không gõ cứng chữ nào" mà gọi một
     * hàm gõ cứng cả khối thì vẫn là một trang chỉ đọc được bằng tiếng Việt.
     */
    it('modules: không một chữ hiển thị nào gõ thẳng', () => {
        const modules = sourceFiles(join(SRC, 'modules')).filter(
            (f) => !f.path.endsWith('.test.ts'),
        );
        expect(modules.length).toBeGreaterThan(5);
        expect(
            hardcodedLines(modules),
            'chuỗi hiển thị trong modules phải nằm trong catalog i18n (ADR-035)',
        ).toEqual([]);
    });

    /**
     * Mỗi locale phải có một file nội dung cho trang phương pháp.
     *
     * Trang này là **văn xuôi dài**, nên nó không nằm trong catalog khoá–giá trị (xem
     * `src/content.config.ts`). Nhưng "không nằm trong catalog" dễ trượt thành "không được dịch":
     * `methodology.astro` ném lỗi khi thiếu file, mà lỗi ấy chỉ nổ khi **có người mở trang ở
     * locale đó**. Phép kiểm này bắt nó sớm hơn, ở vòng test.
     */
    it('trang phương pháp có một file nội dung cho mỗi locale', () => {
        for (const locale of LOCALES) {
            const file = join(SRC, 'content', 'methodology', `${locale}.md`);
            expect(existsSync(file), `thiếu ${locale}.md cho trang phương pháp`).toBe(true);

            // Mục của bài phải khớp nhau giữa các locale: một bản dịch thiếu hẳn một mục là một
            // bản dịch nói ít hơn bản gốc, và không có gì khác bắt được điều đó.
            const headings = readFileSync(file, 'utf8')
                .split('\n')
                .filter((l) => l.startsWith('## ')).length;
            expect(headings, `${locale}.md không có mục nào`).toBeGreaterThan(5);
        }

        const counts = LOCALES.map(
            (locale) =>
                readFileSync(join(SRC, 'content', 'methodology', `${locale}.md`), 'utf8')
                    .split('\n')
                    .filter((l) => l.startsWith('## ')).length,
        );
        expect(new Set(counts).size, 'các locale có số mục khác nhau').toBe(1);
    });
});
