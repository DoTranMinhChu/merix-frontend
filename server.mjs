// Lọc `X-Forwarded-For` trước khi adapter Astro đọc nó: adapter lấy `clientAddress` từ giá trị đầu
// của header, nên để nguyên thì client tự chọn được danh tính rate limit.
import http from 'node:http';
import { clientForwardedFor, loopbackAsLocalhost, parseTrusted } from './forwarded.mjs';

const trusted = parseTrusted(process.env.TRUSTED_PROXIES);

const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (event, req, ...rest) {
    if (event === 'request') {
        // Worker chỉ theo CSP của chính file nó. Chặn hết: worker chạy công thức của người lạ. Với script
        // thường, header này không có tác dụng.
        if (/^\/_astro\/[^?]+\.js(?:\?|$)/.test(req.url))
            rest[0].setHeader('Content-Security-Policy', "default-src 'none'");
        const client = clientForwardedFor(
            req.headers['x-forwarded-for'],
            req.socket.remoteAddress,
            trusted,
        );
        if (client) req.headers['x-forwarded-for'] = client;
        else delete req.headers['x-forwarded-for'];
        loopbackAsLocalhost(req.headers);
    }
    return emit.call(this, event, req, ...rest);
};

await import('./dist/server/entry.mjs');
