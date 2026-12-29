import { createHash, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import type { CompileReply } from './compile';

/** Mã nguồn tối đa 64 kB; viết thành JSON có thể dài gấp đôi. */
const MAX_BODY_BYTES = 200_000;

const digest = (key: string) => createHash('sha256').update(key).digest();

/** Ném lỗi khi thân không phải JSON UTF-8 dạng `{ source: string }`. */
function readSource(body: Buffer): string {
    const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
    const source = (parsed as { source?: unknown } | null)?.source;
    if (typeof source !== 'string') throw new TypeError('source');
    return source;
}

export function createServer(opts: {
    key: string;
    run(source: string, signal: AbortSignal): Promise<CompileReply>;
}): http.Server {
    const expected = digest(opts.key);
    // Node mặc định 30 giây mới soi các kết nối một lần, nên hạn 10 giây thành 10 tới 40.
    const timing = { requestTimeout: 10_000, connectionsCheckingInterval: 1_000 };

    return http.createServer(timing, (req, res) => {
        const started = performance.now();
        const gone = new AbortController();
        const chunks: Buffer[] = [];
        let bytes = 0;
        let error: string | undefined;

        const send = (status: number, body: object, cause?: unknown) => {
            // Chỉ ghi loại lỗi: thông báo của `JSON.parse` chép lại một đoạn thân, tức mã nguồn.
            if (cause !== undefined) error = cause instanceof Error ? cause.name : 'unknown';
            res.writeHead(status, { 'content-type': 'application/json' });
            res.end(JSON.stringify(body));
        };
        res.on('close', () => {
            gone.abort();
            // 0: người gọi bỏ đi trước khi có trả lời.
            const status = res.writableEnded ? res.statusCode : 0;
            const ms = Math.round(performance.now() - started);
            console.log(JSON.stringify({ status, ms, bytes, error }));
        });

        const given = digest(String(req.headers['x-merix-runner-key'] ?? ''));
        if (!timingSafeEqual(given, expected)) return send(401, { code: 'UNAUTHORIZED' });
        if (req.method !== 'POST' || req.url !== '/compile')
            return send(404, { code: 'NOT_FOUND' });

        req.on('data', (chunk: Buffer) => {
            bytes += chunk.length;
            if (bytes <= MAX_BODY_BYTES) return void chunks.push(chunk);
            // Phần còn lại vẫn đọc và bỏ, để người gọi nhận được câu trả lời thay vì đứt kết nối.
            chunks.length = 0;
            if (!res.headersSent) send(413, { code: 'TOO_LARGE' });
        });
        req.on('end', () => {
            if (res.headersSent) return;
            let source: string;
            try {
                source = readSource(Buffer.concat(chunks));
            } catch (cause) {
                return send(400, { code: 'BAD_REQUEST' }, cause);
            }
            opts.run(source, gone.signal).then(
                (reply) => send(200, reply),
                (cause: unknown) => send(503, { code: 'BUSY' }, cause),
            );
        });
    });
}
