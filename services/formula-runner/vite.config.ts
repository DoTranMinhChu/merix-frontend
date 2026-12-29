import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
    publicDir: false,
    resolve: {
        alias: {
            '@merix/analysis': at('../../packages/analysis/src/index.ts'),
            '@merix/formula': at('../../packages/formula/src/index.ts'),
            '@merix/market': at('../../packages/market/src/index.ts'),
        },
    },
    // Gói đủ mọi thứ: `dist-runner` chạy được mà không cần `node_modules`.
    ssr: { noExternal: true },
    build: {
        ssr: true,
        outDir: 'dist-runner',
        rollupOptions: {
            input: {
                main: at('src/main.ts'),
                worker: at('src/worker.ts'),
                child: at('src/child.ts'),
            },
        },
    },
});
