/**
 * Kiểm accessibility bằng cách đọc chính source `.astro`.
 *
 * # Vì sao test tĩnh chứ không dùng axe-core trên trình duyệt
 *
 * axe-core kiểm được nhiều hơn, nhưng nó cần một trang đã render, tức cần server + trình duyệt
 * trong CI. Nhưng lỗi a11y hay quay lại nhất ở dự án này lại là loại **đọc được từ source**:
 * một `<th>` mới không có `scope`, một bảng mới không có `<caption>`, một layout mới không có
 * liên kết bỏ qua. Test này chạy trong 10ms và chặn đúng loại đó.
 *
 * Phần còn lại — thứ tự focus, thông báo của screen reader — vẫn cần kiểm bằng tay, và mục
 * 12.7 của ARCHITECTURE.md nói rõ điều đó thay vì để người đọc tưởng là đã phủ hết.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(import.meta.dirname, '..');

/** Mọi file `.astro` (hay đuôi khác) dưới `src/`. */
function sourceFiles(ext = '.astro', dir = SRC): string[] {
    const out: string[] = [];
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) out.push(...sourceFiles(ext, p));
        else if (name.endsWith(ext)) out.push(p);
    }
    return out;
}

const load = (p: string) => ({
    path: p
        .slice(SRC.length + 1)
        .split('\\')
        .join('/'),
    src: readFileSync(p, 'utf8'),
});
const files = sourceFiles().map(load);
const cssFiles = sourceFiles('.css').map(load);

/** Bỏ các khối chú thích để không bắt ví dụ trong comment. */
function khongCoChuThich(s: string): string {
    return s
        .replace(/\{\/\*[\s\S]*?\*\/\}/g, ' ')
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/\/\*[\s\S]*?\*\//g, ' ');
}

describe('a11y tĩnh trong source .astro', () => {
    it('tìm thấy các file .astro để kiểm', () => {
        // Nếu `sourceFiles` hỏng thì mọi test dưới đây xanh vì không có gì để kiểm.
        expect(files.length).toBeGreaterThanOrEqual(8);
    });

    it('mọi <th> đều có scope', () => {
        const sai: string[] = [];
        for (const f of files) {
            const s = khongCoChuThich(f.src);
            // `<th` không đi kèm `scope=` trong cùng thẻ.
            const the = s.match(/<th\b[^>]*>/g) ?? [];
            for (const t of the) {
                if (!t.includes('scope=')) sai.push(`${f.path}: ${t.slice(0, 60)}`);
            }
        }
        expect(sai, 'th thiếu scope ⇒ screen reader phải đoán quan hệ ô↔tiêu đề').toEqual([]);
    });

    it('mọi <table> đều có <caption>', () => {
        const sai: string[] = [];
        for (const f of files) {
            const s = khongCoChuThich(f.src);
            const soTable = (s.match(/<table\b/g) ?? []).length;
            const soCaption = (s.match(/<caption\b/g) ?? []).length;
            if (soTable > soCaption) {
                sai.push(`${f.path}: ${soTable} table nhưng ${soCaption} caption`);
            }
        }
        expect(sai, 'table thiếu caption ⇒ vào bảng mà không biết là bảng gì').toEqual([]);
    });

    it('mọi layout đều có liên kết bỏ qua và landmark main có id', () => {
        const layouts = files.filter((f) => f.path.startsWith('layouts/'));
        expect(layouts.length).toBeGreaterThanOrEqual(2);

        for (const f of layouts) {
            expect(f.src, `${f.path} thiếu .skip-link`).toContain('skip-link');

            // Kiểm quan hệ, không kiểm một id cụ thể: ràng buộc a11y là "liên kết bỏ qua trỏ
            // đúng vào landmark main", còn tên id là chuyện của người viết layout. Bản trước gõ
            // cứng `noi-dung` nên đổi id sang tiếng Anh (ADR-033) làm test đỏ trong khi trang
            // vẫn đúng y nguyên.
            const main = /<main[^>]*\sid="([^"]+)"/.exec(f.src);
            expect(main, `${f.path} thiếu <main id="…">`).not.toBeNull();
            const id = main?.[1] ?? '';
            expect(f.src, `${f.path}: liên kết bỏ qua không trỏ vào #${id}`).toContain(
                `href="#${id}"`,
            );
        }
    });

    it('mọi layout khai lang theo locale của request, không gõ cứng', () => {
        for (const f of files.filter((x) => x.src.includes('<html'))) {
            // ADR-035: `lang` phải đến từ `Astro.locals.locale`. Một layout gõ cứng `lang="vi"`
            // sẽ nói dối trình đọc màn hình và công cụ dịch khi trang phục vụ bản tiếng Anh.
            expect(f.src, `${f.path} gõ cứng lang="vi" thay vì dùng locale`).not.toContain(
                'lang="vi"',
            );
            expect(f.src, `${f.path} không khai lang từ locale`).toMatch(/<html[^>]*\slang=\{/);
        }
    });

    it('không trang nào có nhiều hơn một h1', () => {
        const sai: string[] = [];
        for (const f of files) {
            const n = (khongCoChuThich(f.src).match(/<h1\b/g) ?? []).length;
            if (n > 1) sai.push(`${f.path}: ${n} h1`);
        }
        // Nhiều h1 là một cây tiêu đề sai, và screen reader đọc hết.
        expect(sai).toEqual([]);
    });

    it('mỗi trang admin lấy h1 từ layout, không tự đặt thêm', () => {
        const admin = files.filter((f) => f.path.startsWith('pages/admin/'));
        expect(admin.length).toBeGreaterThanOrEqual(3);
        for (const f of admin) {
            const n = (khongCoChuThich(f.src).match(/<h1\b/g) ?? []).length;
            expect(n, `${f.path} tự đặt h1 trong khi AdminLayout đã dựng một cái`).toBe(0);
        }
    });

    it('ô nhập của form đăng nhập gắn với thông báo lỗi', () => {
        const source = (path: string) => files.find((f) => f.path === path)?.src ?? '';
        const field = source('modules/account/Field.astro');
        expect(field).toMatch(/aria-describedby=\{/);
        expect(field).toMatch(/aria-invalid=\{/);
        // Hai ô nhập, ô nào cũng nhận cờ lỗi và trỏ vào id của thông báo.
        const page = source('pages/account/sign-in.astro');
        expect((page.match(/<Field\b[^>]*?invalid=/gs) ?? []).length).toBe(2);
        expect(page).toMatch(/<Notice\b[^>]*id="form-error"/);
        expect(field).toContain("'form-error'");
    });

    it('viền của ô nhập dùng màu đạt 3:1, không dùng màu viền trang trí', () => {
        const sai: string[] = [];
        for (const f of files) {
            const s = khongCoChuThich(f.src);
            // Một `<input>`/`<select>` mang `--color-line` là ranh giới dưới 3:1 (đo được 1,33:1).
            for (const the of s.match(/<(input|select|textarea)\b[^>]*>/g) ?? []) {
                if (the.includes('--color-line')) sai.push(`${f.path}: ${the.slice(0, 70)}`);
            }
        }
        expect(sai, 'WCAG 1.4.11: ranh giới thành phần giao diện cần 3:1').toEqual([]);
    });
});

describe('biến CSS', () => {
    /**
     * Mọi `var(--color-*)` dùng trong `.astro` và `.css` phải được khai trong `global.css`.
     *
     * Biến CSS không tồn tại **không gây lỗi** — trình duyệt bỏ qua cả khai báo chứa nó, nên
     * viền biến mất mà không có cảnh báo nào. Đo được: `--color-accent` được dùng ở hai chỗ
     * trong `pages/index.astro` mà chưa bao giờ được khai, nên viền nút "Xem" và viền hover của
     * thẻ tài sản đều không hiện. `astro check` không bắt được loại này.
     */
    it('không dùng biến màu nào chưa được khai', () => {
        const css = readFileSync(join(SRC, 'core/styles/global.css'), 'utf8');
        const khai = new Set([...css.matchAll(/--color-([a-z0-9-]+):/g)].map((m) => m[1]));
        expect(khai.size, 'global.css phải khai ít nhất 8 màu').toBeGreaterThanOrEqual(8);

        const thieu = new Set<string>();
        for (const f of [...files, ...cssFiles]) {
            // `\(` phải là dấu ngoặc THẬT. Lần đầu viết test này nó thành một nhóm bắt, nên
            // regex đi tìm `var--color-up` — không khớp gì, và test xanh mà không kiểm gì.
            for (const m of f.src.matchAll(/var\(--color-([a-z0-9-]+)\)/g)) {
                if (!khai.has(m[1])) thieu.add(`${f.path}: --color-${m[1]}`);
            }
        }
        expect([...thieu]).toEqual([]);
    });

    /** Test trên phải thực sự tìm thấy biến, nếu không nó xanh vì rỗng. */
    it('quét được biến màu trong source', () => {
        let n = 0;
        for (const f of [...files, ...cssFiles])
            n += [...f.src.matchAll(/var\(--color-([a-z0-9-]+)\)/g)].length;
        expect(n, 'không tìm thấy var(--color-*) nào ⇒ regex đã hỏng').toBeGreaterThan(30);
    });
});

describe('tương phản màu WCAG, hai nền', () => {
    const read = (path: string) =>
        readFileSync(join(SRC, path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    /** Đọc bảng màu từ chính `global.css` — không chép lại giá trị. */
    const css = read('core/styles/global.css');
    const tokens = (block: string) =>
        Object.fromEntries(
            [...block.matchAll(/--color-([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!]),
        );
    const blockOf = (head: string) => {
        const at = css.indexOf(head);
        if (at < 0) throw new Error(`global.css không có ${head}`);
        return css.slice(at, css.indexOf('}', at));
    };
    const dark = tokens(blockOf('@theme static {'));
    const THEMES = { tối: dark, sáng: tokens(blockOf("html[data-theme='light'] {")) };

    /** Độ chói tương đối theo WCAG 2.1. */
    function lum(hex: string): number {
        if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`không phải mã màu: ${hex}`);
        const [r, g, b] = [1, 3, 5].map((i) => {
            const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
            return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    }
    function ratio(a: string, b: string): number {
        const [la, lb] = [lum(a), lum(b)];
        return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    }

    const blend = (a: string, share: number, b: string) =>
        `#${[1, 3, 5]
            .map((i) => {
                const [x, y] = [a, b].map((c) => Number.parseInt(c.slice(i, i + 2), 16));
                return Math.round(x! * share + y! * (1 - share))
                    .toString(16)
                    .padStart(2, '0');
            })
            .join('')}`;

    const TEXT = 'ink ink2 muted up notup ref ceil floor accent warn'.split(' ');
    const GROUND = ['surface', 'panel', 'panel2'];

    it('hai nền khai đúng cùng bộ màu', () => {
        expect(Object.keys(THEMES.sáng).sort()).toEqual(Object.keys(dark).sort());
    });

    for (const [theme, color] of Object.entries(THEMES)) {
        it(`nền ${theme}: mọi màu chữ đạt 4.5:1, viền ô nhập đạt 3:1, trên cả ba màu nền`, () => {
            const poor: string[] = [];
            const measure = (name: string, ground: string, least: number) => {
                const r = ratio(color[name]!, color[ground]!);
                if (r < least) poor.push(`${name} trên ${ground}: ${r.toFixed(2)}:1`);
            };
            for (const ground of GROUND) {
                for (const name of TEXT) measure(name, ground, 4.5);
                measure('control', ground, 3);
            }
            for (const ground of ['button', 'button-hover']) {
                const r = ratio('#ffffff', color[ground]!);
                if (r < 4.5) poor.push(`trắng trên ${ground}: ${r.toFixed(2)}:1`);
            }
            expect(poor).toEqual([]);
        });

        it(`nền ${theme}: luật nào đặt cả chữ lẫn nền thì cặp đó đạt 4.5:1`, () => {
            const poor: string[] = [];
            let pairs = 0;
            const value = (raw: string | undefined) => {
                const mix =
                    /^color-mix\(in srgb, var\(--color-(\w+)\) (\d+)%, var\(--color-(\w+)\)\)$/.exec(
                        raw?.trim() ?? '',
                    );
                if (mix) return blend(color[mix[1]!]!, Number(mix[2]) / 100, color[mix[3]!]!);
                const name = /^var\(--color-([a-z0-9-]+)\)$/.exec(raw?.trim() ?? '')?.[1];
                const hex = name ? color[name] : raw?.trim();
                return hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex : null;
            };
            for (const f of cssFiles)
                for (const [, selector, body] of khongCoChuThich(f.src).matchAll(
                    /([^{}]+)\{([^{}]*)\}/g,
                )) {
                    const own = /(?:^|[\s;])color:\s*([^;]+);/.exec(body!)?.[1];
                    // Nền pha màu mà không đặt chữ thì chữ là `ink` của trang.
                    const text = value(
                        own ?? (body!.includes('color-mix') ? color.ink : undefined),
                    );
                    const ground = value(
                        /(?:^|[\s;])background(?:-color)?:\s*([^;]+);/.exec(body!)?.[1],
                    );
                    if (!text || !ground) continue;
                    pairs++;
                    const r = ratio(text, ground);
                    if (r < 4.5) poor.push(`${selector!.trim()}: ${r.toFixed(2)}:1`);
                }
            expect(pairs, 'không đọc được cặp màu nào ⇒ regex đã hỏng').toBeGreaterThan(8);
            expect(poor).toEqual([]);
        });

        // Dòng của terminal đổi nền khi rê hay khi chọn bằng lớp màu trong suốt trên `panel`, còn chữ
        // là của phần tử con: luật trên không ghép được cặp này.
        it(`nền ${theme}: chữ trên dòng đang rê hay đang chọn của terminal đạt 4.5:1`, () => {
            const poor: string[] = [];
            const PRICE = ['up', 'notup', 'ref', 'ceil', 'floor'];
            const ROWS: Record<string, string[]> = {
                '.watchlist-row': ['ink', 'muted', ...PRICE],
                '.object-row': ['ink', 'muted'],
                '.flyout-item': ['ink', 'muted'],
                '.search-option': ['ink', 'muted', 'accent', 'warn'],
                '.editor-problems button': ['muted', 'warn'],
                '.code-completion li': ['ink', 'muted'],
                '.tester-sweep .pickable': ['ink', 'accent', 'warn', 'up', 'notup'],
            };
            const line = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/.exec(color.line!)!;
            const lineHex = `#${line
                .slice(1, 4)
                .map((c) => Number(c).toString(16).padStart(2, '0'))
                .join('')}`;
            const tint = (raw: string) => {
                if (raw === 'var(--color-line)')
                    return blend(lineHex, Number(line[4]), color.panel!);
                const mix =
                    /^color-mix\(in srgb, var\(--color-(\w+)\) (\d+)%, (?:transparent|var\(--color-panel\))\)$/.exec(
                        raw,
                    );
                return mix && blend(color[mix[1]!]!, Number(mix[2]) / 100, color.panel!);
            };
            const seen = new Set<string>();
            for (const f of cssFiles.filter((c) => /terminal\/styles/.test(c.path)))
                for (const [, selector, body] of khongCoChuThich(f.src).matchAll(
                    /([^{}]+)\{([^{}]*)\}/g,
                )) {
                    const row = Object.keys(ROWS).find((name) => selector!.includes(name));
                    const ground = /(?:^|[\s;])background:\s*([^;]+);/.exec(body!)?.[1];
                    const under = row && ground && tint(ground);
                    if (!under) continue;
                    seen.add(row);
                    const swap = /--color-muted: var\(--color-(\w+)\)/.exec(body!)?.[1];
                    for (const name of ROWS[row]!) {
                        const r = ratio(color[name === 'muted' && swap ? swap : name]!, under);
                        if (r < 4.5) poor.push(`${selector!.trim()}, ${name}: ${r.toFixed(2)}:1`);
                    }
                }
            expect([...seen].sort(), 'có dòng không còn luật nền nào').toEqual(
                Object.keys(ROWS).sort(),
            );
            expect(poor).toEqual([]);
        });
    }

    it('bình luận đang được trỏ tới nằm trên một màu nền mà mọi màu chữ đã được đo', () => {
        const rule = /\.comment:target \{([^}]*)\}/.exec(read('modules/community/comments.css'));
        expect(rule?.[1]!.trim()).toMatch(/^background: var\(--color-(surface|panel|panel2)\);$/);
    });

    it('vành focus dùng màu nhấn, không dùng màu giá', () => {
        const rule = /:focus-visible \{([^}]*)\}/.exec(css)?.[1];
        expect(rule).toContain('outline: 2px solid var(--color-accent)');
    });
});
