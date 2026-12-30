import type { Page } from '@playwright/test';

// Tìm dấu vết của một công thức ẩn ở mọi thứ một trình duyệt nhận được và giữ lại. Kết quả chỉ nêu
// chỗ thấy, không nêu chuỗi: log của test không được thành chỗ rò tiếp.

export interface Secret {
    readonly source: string;
    /** Những chuỗi chỉ có trong mã nguồn; không cái nào là tên mà người dùng bản ẩn vẫn thấy. */
    readonly words: readonly string[];
}

let made = 0;

/** Giá đóng cửa cộng `shift` (mặc định 2), viết bằng những tên, số và chú thích không ai khác có. */
export function secretFormula(title: string): Secret {
    const id = Date.now() + made++;
    // Tận cùng là 1: số thực in lại vẫn đúng từng chữ số này.
    const [name, number] = [`bimat${id}`, `7.${id}1`];
    const note = `bí quyết ${id} "của tôi" \\ <không> cho ai & cả`;
    return {
        source:
            `indicator("Offset", overlay = true)\n// ${note}\n` +
            `input shift = float(2, title = "Shift")\n` +
            `fn ham_${name}(x) = x + 0 * ${number}\n` +
            `${name} = ham_${name}(close)\n` +
            `plot(${name} + shift, title = "${title}")\n`,
        words: [name, number, note],
    };
}

/** Các cách một chuỗi có thể được viết khi nằm trong một thứ khác, bỏ phân biệt hoa thường. */
function spellings(word: string): string[] {
    const json = JSON.stringify(word).slice(1, -1);
    const ascii = json.replace(
        /[^\x20-\x7e]/g,
        (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
    );
    const html = word.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const bytes = Buffer.from(word);
    // Base64 của chuỗi tuỳ nó nằm ở byte thứ mấy; chữ số ở hai đầu còn lẫn byte bên cạnh thì bỏ.
    const base64 = [0, 1, 2].map((pad) =>
        Buffer.concat([Buffer.alloc(pad), bytes])
            .toString('base64')
            .slice(Math.ceil((pad * 8) / 6), Math.floor(((pad + bytes.length) * 8) / 6)),
    );
    return [
        word,
        json,
        ascii,
        // JSON nằm trong một chuỗi JSON khác.
        JSON.stringify(json).slice(1, -1),
        html,
        html.replace(/"/g, '&quot;'),
        html.replace(/"/g, '&#34;'),
        encodeURI(word),
        encodeURIComponent(word),
        encodeURIComponent(word).replace(/%20/g, '+'),
        bytes.toString('hex'),
        ...base64,
        ...base64.map((text) => text.replace(/\+/g, '-').replace(/\//g, '_')),
    ].map((text) => text.toLowerCase());
}

export function contains(text: string, { words }: Secret): boolean {
    const lower = text.toLowerCase();
    return words.some((word) => spellings(word).some((each) => lower.includes(each)));
}

/**
 * Ghi mọi phản hồi (header và thân), khung websocket, dòng console và lỗi của trang, kể cả của các
 * worker. Gọi trước lượt tải đầu. `check` gom thêm kho của trình duyệt và HTML đang hiện.
 */
export function listen(page: Page) {
    const seen: { where: string; text: string }[] = [];
    const unread: string[] = [];
    const reading = new Set<Promise<void>>();
    page.context().on('response', (response) => {
        const { pathname, host } = new URL(response.url());
        const where = `${response.request().method()} ${host}${pathname}`;
        const status = response.status();
        const read = (async () => {
            seen.push({ where, text: JSON.stringify(await response.allHeaders()) });
            // Chuyển hướng và 204 không có thân; phông chữ của Google thì trình duyệt không cho đọc.
            if (status === 204 || (status >= 300 && status < 400)) return;
            if (host === 'fonts.gstatic.com') return;
            seen.push({ where, text: (await response.body()).toString('utf8') });
        })().catch(() => void unread.push(where));
        reading.add(read);
        void read.then(() => reading.delete(read));
    });
    page.on('websocket', (socket) => {
        socket.on('framereceived', ({ payload }) =>
            seen.push({ where: 'websocket', text: payload.toString() }),
        );
    });
    page.on('console', (message) => seen.push({ where: 'console', text: message.text() }));
    page.on('pageerror', (error) => seen.push({ where: 'page error', text: String(error.stack) }));

    return {
        /** Chờ đọc xong mọi thân. Gọi trước khi rời trang: rời rồi thì trình duyệt bỏ các thân ấy. */
        async settle(): Promise<void> {
            await page.waitForLoadState('networkidle');
            while (reading.size > 0) await Promise.all(reading);
            for (const [where, text] of await kept(page)) seen.push({ where, text });
        },
        /** Những phản hồi không đọc được thân: phải rỗng thì phép dò mới đủ. */
        unread,
        count: () => seen.length,
        found: (secret: Secret) => [
            ...new Set(seen.filter(({ text }) => contains(text, secret)).map(({ where }) => where)),
        ],
    };
}

/** Mọi kho của trang, và cây DOM cùng giá trị các ô nhập. */
const kept = (page: Page) =>
    page.evaluate(async () => {
        const databases: unknown[] = [];
        for (const { name } of await indexedDB.databases()) {
            const db = await new Promise<IDBDatabase>((done, fail) => {
                const open = indexedDB.open(name!);
                open.onsuccess = () => done(open.result);
                open.onerror = () => fail(open.error);
            });
            for (const store of db.objectStoreNames)
                databases.push(
                    await new Promise((done, fail) => {
                        const all = db.transaction(store).objectStore(store).getAll();
                        all.onsuccess = () => done(all.result);
                        all.onerror = () => fail(all.error);
                    }),
                );
            db.close();
        }
        const cached: string[] = [];
        for (const name of await caches.keys()) {
            const cache = await caches.open(name);
            for (const response of await cache.matchAll()) cached.push(await response.text());
        }
        const typed = [...document.querySelectorAll('input, textarea')].map(
            (each) => (each as HTMLInputElement).value,
        );
        return [
            ['localStorage', JSON.stringify(localStorage)],
            ['sessionStorage', JSON.stringify(sessionStorage)],
            ['IndexedDB', JSON.stringify(databases)],
            ['CacheStorage', JSON.stringify(cached)],
            ['cookie', document.cookie],
            ['HTML', document.documentElement.outerHTML],
            ['inputs', typed.join('\n')],
            ['history state', JSON.stringify(history.state)],
        ] as const;
    });
