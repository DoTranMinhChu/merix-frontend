/**
 * Lưới chặn ngân sách tải của trang mã (`/asset/[symbol]`): duyệt import tĩnh từ điểm vào của nó và
 * khẳng định các phần nạp chậm không lọt vào gói đầu.
 * Import kiểu (`import type`, `export type`) bị xoá khi build nên không tính; `import()` động cũng không.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { viPanels } from '../../terminal/i18n/vi-panels';

// Đọc cả cây import: máy bận thì quá 5 s mặc định.
vi.setConfig({ testTimeout: 30_000 });

const ROOT = resolve(__dirname, '../../..');
const ALIASES: [string, string][] = [
    ['@/', 'src/'],
    ['@core/', 'src/core/'],
    ['@layouts/', 'src/layouts/'],
    ['@modules/', 'src/modules/'],
];
const FROM = /^\s*(?:import|export)\s+(?!type\b)[^;'"]*?\bfrom\s*['"]([^'"]+)['"]/gm;
const BARE = /^\s*import\s*['"]([^'"]+)['"]/gm;

/** Đường file của một import, hoặc null với gói npm và file CSS. */
function resolveImport(spec: string, from: string): string | null {
    if (spec.endsWith('.css')) return null;
    let base: string;
    if (spec.startsWith('.')) base = resolve(dirname(from), spec);
    else if (spec.startsWith('@merix/'))
        return resolve(ROOT, 'packages', spec.slice(7), 'src/index.ts');
    else {
        const alias = ALIASES.find(([prefix]) => spec.startsWith(prefix));
        if (!alias) return null;
        base = resolve(ROOT, alias[1], spec.slice(alias[0].length));
    }
    // Gói `@merix/*` viết `./x.js` cho file `./x.ts` (kiểu ESM của TypeScript).
    const stem = base.replace(/\.js$/, '');
    const hit = [base, `${stem}.ts`, `${stem}.tsx`, `${stem}/index.ts`].find(
        (p) => existsSync(p) && /\.[cm]?[jt]sx?$/.test(p),
    );
    if (!hit) throw new Error(`không phân giải được '${spec}' từ ${relative(ROOT, from)}`);
    return hit;
}

/** Nhiều đồ thị đi qua cùng các file: mỗi file chỉ đọc một lần. */
const known = new Map<string, [string, string | null][]>();
function importsOf(file: string): [string, string | null][] {
    let found = known.get(file);
    if (!found) {
        const text = readFileSync(file, 'utf8');
        found = [FROM, BARE].flatMap((re) =>
            [...text.matchAll(re)].map(([, spec]): [string, string | null] => [
                spec!,
                resolveImport(spec!, file),
            ]),
        );
        known.set(file, found);
    }
    return found;
}

function staticGraph(entry: string): { files: string[]; packages: string[] } {
    const seen = new Set<string>();
    const packages = new Set<string>();
    const queue = [entry];
    while (queue.length) {
        const file = queue.pop()!;
        if (seen.has(file)) continue;
        seen.add(file);
        for (const [spec, next] of importsOf(file))
            if (next) queue.push(next);
            else packages.add(spec);
    }
    return {
        files: [...seen].map((f) => relative(ROOT, f).replaceAll('\\', '/')),
        packages: [...packages],
    };
}

describe('asset page imports', () => {
    /**
     * Dãy số và phần ngoài terminal nằm trong lượt tải đầu; bảng, tin và cách đọc dự báo thì không.
     */
    it('the symbol panels are only loaded with import()', () => {
        const { files } = staticGraph(resolve(ROOT, 'src/terminal/main.ts'));
        expect(files).toContain('src/terminal/components/symbol/facts.ts');
        expect(files.filter((f) => /SymbolPanels|symbol\/panels|probabilityView/.test(f))).toEqual(
            [],
        );
    });

    it.each(['modules/workspace/shell.ts', 'terminal/main.ts'])(
        '%s loads account sync only with import()',
        (entry) => {
            const { files } = staticGraph(resolve(ROOT, 'src', entry));
            // Trang mã có cả hai: phần nạp ngay của tài khoản nằm ở `boot.ts`.
            expect(files).toContain('src/account/boot.ts');
            expect(
                files.filter(
                    (f) =>
                        f.startsWith('src/account/') &&
                        !/^src\/account\/(boot|announce|editorBuffer|keptAge)\.ts$/.test(f),
                ),
            ).toEqual([]);
            // Câu báo cũng vậy: `state/accountSync.ts` và catalog của nó.
            expect(files.filter((f) => f.endsWith('/accountSync.ts'))).toEqual([]);
            // Chuông và phần cộng đồng cũng nạp chậm.
            expect(files.filter((f) => /^src\/community\/|i18n\/community/.test(f))).toEqual([]);
        },
    );
});

describe('page texts', () => {
    it.each([
        'modules/workspace/asset.ts',
        'modules/workspace/dashboard.ts',
        'modules/workspace/shell.ts',
        'terminal/main.ts',
        'account/page.ts',
    ])('%s does not download the English catalog', (entry) => {
        const { files } = staticGraph(resolve(ROOT, 'src', entry));
        expect(files).toContain('src/core/i18n/vi.ts');
        expect(files.filter((f) => /i18n\/(en|page-en)\.ts$/.test(f))).toEqual([]);
    });
});

describe('chart page imports', () => {
    const CATALOG = 'src/terminal/i18n/vi-panels.ts';
    const graphOf = (file: string) => staticGraph(resolve(ROOT, file)).files;
    /** Khoá của phần nạp chậm mà file dùng: viết thẳng `'a.b'`, hay ghép `` `a.${x}` ``. */
    const panelKeysIn = (file: string) => {
        const code = readFileSync(resolve(ROOT, file), 'utf8').replace(/^\s*(\/\/|\/?\*).*$/gm, '');
        const heads = [...code.matchAll(/`([a-zA-Z]+\.[a-zA-Z.]*)\$\{/g)].map((m) => m[1]!);
        // `indicators/registry.ts` ghép `indicator.${id}`, mà `id` không có dấu chấm: nó không đọc
        // `indicator.input.*`. File khác thì khoá ghép có thể còn dấu chấm phía sau.
        const flat = file.endsWith('indicators/registry.ts');
        return Object.keys(viPanels).filter(
            (key) =>
                code.includes(`'${key}'`) ||
                heads.some(
                    (h) => key.startsWith(h) && !(flat && key.slice(h.length).includes('.')),
                ),
        );
    };

    it('the first screen neither loads nor uses the texts of the lazy parts', () => {
        const files = graphOf('src/terminal/main.ts');
        expect(files).toContain('src/terminal/i18n/vi.ts');
        expect(files).not.toContain(CATALOG);
        // `registry.ts` chỉ giữ khoá làm dữ liệu; bảng phím tắt và bảng lệnh mới đọc ra chữ.
        const users = files.filter((f) => !/shortcuts\/registry|terminal\/i18n\/vi\.ts/.test(f));
        expect(users.flatMap((f) => panelKeysIn(f).map((key) => `${f} ${key}`))).toEqual([]);
    });

    it('every lazy part that uses those texts loads them', () => {
        const users = readdirSync(resolve(ROOT, 'src/terminal'), { recursive: true })
            .map((f) => `src/terminal/${String(f).replaceAll('\\', '/')}`)
            .filter((f) => /\.tsx?$/.test(f) && !/\.test\.|\/i18n\/|shortcuts\/registry/.test(f))
            .filter((f) => panelKeysIn(f).length);
        expect(users.length).toBeGreaterThan(20);
        expect(users.filter((f) => !graphOf(f).includes(CATALOG))).toEqual([]);
    });
});
