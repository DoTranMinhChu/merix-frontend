import { createHash, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import type { CompileReply } from './compile';
import { LostError } from './pool';
import type { RunReply } from './run';

/** Mã nguồn tối đa 64 kB; viết thành JSON có thể dài gấp đôi. */
const MAX_COMPILE_BYTES = 200_000;
/** Chương trình của cả bao đóng cùng toàn bộ nến ngày của một mã. */
export const MAX_RUN_BYTES = 12_000_000;

const BAD_REQUEST = { code: 'BAD_REQUEST' };
/** Tiến trình bị giết giữa chừng: các lượt gọi chỉ báo ẩn của nó mất theo, không đếm được. */
const KILLED: RunReply = { ok: false, reason: 'HEAVY', sealedCalls: [] };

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
    compile(source: string, signal: AbortSignal): Promise<CompileReply>;
    /** Thân thô vào, JSON của `RunReply` ra; `null` khi thân sai dạng. */
    run(body: Buffer, signal: AbortSignal): Promise<unknown>;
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
            res.end(body instanceof Uint8Array ? body : JSON.stringify(body));
        };
        const busy = (cause: unknown) => send(503, { code: 'BUSY' }, cause);
        const compile = (body: Buffer) => {
            let source: string;
            try {
                source = readSource(body);
            } catch (cause) {
                return send(400, BAD_REQUEST, cause);
            }
            opts.compile(source, gone.signal).then((reply) => send(200, reply), busy);
        };
        // Tiến trình con tự đọc JSON: thân 12 MB đọc ở đây thì mọi yêu cầu khác phải đứng chờ.
        const run = (body: Buffer) =>
            void opts.run(body, gone.signal).then(
                (reply) =>
                    reply instanceof Uint8Array ? send(200, reply) : send(400, BAD_REQUEST),
                (cause: unknown) =>
                    cause instanceof LostError ? send(200, KILLED, cause) : busy(cause),
            );
        res.on('close', () => {
            gone.abort();
            // 0: người gọi bỏ đi trước khi có trả lời.
            const status = res.writableEnded ? res.statusCode : 0;
            const ms = Math.round(performance.now() - started);
            console.log(JSON.stringify({ status, ms, bytes, error }));
        });

        const given = digest(String(req.headers['x-merix-runner-key'] ?? ''));
        if (!timingSafeEqual(given, expected)) return send(401, { code: 'UNAUTHORIZED' });
        const isRun = req.url === '/run';
        if (req.method !== 'POST' || (!isRun && req.url !== '/compile'))
            return send(404, { code: 'NOT_FOUND' });
        const max = isRun ? MAX_RUN_BYTES : MAX_COMPILE_BYTES;

        req.on('data', (chunk: Buffer) => {
            bytes += chunk.length;
            if (bytes <= max) return void chunks.push(chunk);
            // Phần còn lại vẫn đọc và bỏ, để người gọi nhận được câu trả lời thay vì đứt kết nối.
            chunks.length = 0;
            if (!res.headersSent) send(413, { code: 'TOO_LARGE' });
        });
        req.on('end', () => {
            if (res.headersSent) return;
            const body = Buffer.concat(chunks);
            chunks.length = 0;
            (isRun ? run : compile)(body);
        });
    });
}
