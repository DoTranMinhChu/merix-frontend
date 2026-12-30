/**
 * Catalog của trang không được vào gói JS của trình duyệt. Đi theo `import` (không tính `import
 * type`) từ mọi `<script src>` của các file `.astro`.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ALIASES: Record<string, string> = {
    '@core/': 'core/',
    '@modules/': 'modules/',
    '@layouts/': 'layouts/',
    '@/': '',
};
/** Script chỉ chạy ở `/account`: được dùng catalog của trang. */
const ACCOUNT_ONLY = [
    join(SRC, 'account', 'page.ts'),
    join(SRC, 'core', 'i18n', 'load-page-en.ts'),
];

const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
        const full = join(dir, name);
        return statSync(full).isDirectory() ? walk(full) : [full];
    });

function target(from: string, spec: string): string | null {
    const alias = Object.keys(ALIASES).find((a) => spec.startsWith(a));
    if (!spec.startsWith('.') && !alias) return null;
    const base = alias
        ? join(SRC, ALIASES[alias]!, spec.slice(alias.length))
        : resolve(dirname(from), spec);
    return (
        ['', '.ts', '.tsx', '/index.ts']
            .map((end) => resolve(base + end))
            .find((path) => /\.tsx?$/.test(path) && existsSync(path)) ?? null
    );
}

// `import … from`, `export … from`, `import '…'`, `import('…')` và `new URL('…', import.meta.url)`.
const IMPORT =
    /\b(?:import|export)\s+(type\s+)?(?:[\w*{}\s,]+?\s+from\s+)?['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]|new URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta/g;

function reachable(entries: string[]): Set<string> {
    const seen = new Set<string>();
    const queue = [...entries];
    for (let file = queue.pop(); file; file = queue.pop()) {
        if (seen.has(file)) continue;
        seen.add(file);
        for (const [, typeOnly, a, b, c] of readFileSync(file, 'utf8').matchAll(IMPORT)) {
            const next = typeOnly ? null : target(file, a ?? b ?? c!);
            if (next) queue.push(next);
        }
    }
    return seen;
}

const scripts = walk(SRC)
    .filter((file) => file.endsWith('.astro'))
    .flatMap((file) =>
        [...readFileSync(file, 'utf8').matchAll(/^\s*<script\b([^>]*)>/gm)].map(([, attrs]) => {
            const src = /\bsrc="([^"]+)"/.exec(attrs!)?.[1];
            expect(src, `${file}: <script> không có src, test này không theo được`).toBeTruthy();
            return target(file, src!)!;
        }),
    );

describe('catalog của trang', () => {
    it('không module nào của trình duyệt import nó', () => {
        const files = reachable(scripts.filter((s) => !ACCOUNT_ONLY.includes(s)));
        // Phép dò phải tới được catalog chung, nếu không nó chẳng kiểm gì.
        expect(files).toContain(join(SRC, 'core', 'i18n', 'vi.ts'));
        expect(files).toContain(join(SRC, 'terminal', 'components', 'Terminal.tsx'));
        expect([...files].filter((f) => /i18n[\\/]page(-vi|-en)?\.ts$/.test(f))).toEqual([]);
        // Catalog cộng đồng cũng vậy: trình duyệt chỉ có phần lỗi, và chuông thì không cần cả phần đó.
        expect(files).toContain(join(SRC, 'core', 'i18n', 'community-errors.ts'));
        expect(files).not.toContain(join(SRC, 'core', 'i18n', 'community.ts'));
        const bell = [...reachable([join(SRC, 'community', 'bell.ts')])];
        expect(bell.filter((f) => /[\\/]i18n[\\/]/.test(f))).toEqual([]);
    }, 20_000);
});
