/**
 * Lưới chặn ngân sách tải của trang mã (`/asset/[symbol]`): duyệt import tĩnh từ `asset.ts` và
 * khẳng định không kéo Solid hay giao diện terminal (`state`, `components`, `drawings`, `shortcuts`, `replay`) vào gói.
 * Import kiểu (`import type`, `export type`) bị xoá khi build nên không tính; `import()` động cũng không.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const ALIASES: [string, string][] = [
    ['@/', 'src/'],
    ['@core/', 'src/core/'],
    ['@layouts/', 'src/layouts/'],
    ['@modules/', 'src/modules/'],
];
const FROM = /^\s*(?:import|export)\s+(?!type\b)[^;'"]*?\bfrom\s*['"]([^'"]+)['"]/gm;
const BARE = /^\s*import\s*['"]([^'"]+)['"]/gm;

/** Đường file của một import, hoặc null với gói npm. */
function resolveImport(spec: string, from: string): string | null {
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

function staticGraph(entry: string): { files: string[]; packages: string[] } {
    const seen = new Set<string>();
    const packages = new Set<string>();
    const queue = [entry];
    while (queue.length) {
        const file = queue.pop()!;
        if (seen.has(file)) continue;
        seen.add(file);
        const text = readFileSync(file, 'utf8');
        for (const re of [FROM, BARE])
            for (const [, spec] of text.matchAll(re)) {
                const next = resolveImport(spec!, file);
                if (next) queue.push(next);
                else packages.add(spec!);
            }
    }
    return {
        files: [...seen].map((f) => relative(ROOT, f).replaceAll('\\', '/')),
        packages: [...packages],
    };
}

describe('asset page imports', () => {
    it('asset page stays free of Solid and the terminal UI', () => {
        const { files, packages } = staticGraph(resolve(ROOT, 'src/modules/workspace/asset.ts'));
        // Lưới còn chạy: trang mã có kéo ô biểu đồ của terminal.
        expect(files).toContain('src/terminal/chartCell.ts');
        expect(packages.filter((p) => p === 'solid-js' || p.startsWith('solid-js/'))).toEqual([]);
        expect(
            files.filter((f) =>
                /src\/terminal\/(state|components|drawings|shortcuts|replay)\//.test(f),
            ),
        ).toEqual([]);
    });

    it.each(['modules/workspace/asset.ts', 'modules/workspace/shell.ts', 'terminal/main.ts'])(
        '%s loads account sync only with import()',
        (entry) => {
            const { files } = staticGraph(resolve(ROOT, 'src', entry));
            // `/asset` và `/chart` cùng có `shell.ts`: phần nạp ngay của tài khoản nằm ở `boot.ts`.
            if (!entry.endsWith('asset.ts')) expect(files).toContain('src/account/boot.ts');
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
