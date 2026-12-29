// Điểm vào production: lọc `X-Forwarded-For` TRƯỚC khi adapter Astro đọc nó. Adapter lấy
// `clientAddress` từ giá trị đầu của header này, nên để nguyên thì client tự chọn được danh tính
// rate limit. Chỉ proxy có trong `TRUSTED_PROXIES` (mặc định không có ai) mới được chuyển địa chỉ
// trình duyệt qua header; còn lại `clientAddress` là địa chỉ TCP thật của kết nối.
import http from 'node:http';
import { clientForwardedFor, loopbackAsLocalhost, parseTrusted } from './forwarded.mjs';

const trusted = parseTrusted(process.env.TRUSTED_PROXIES);

const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (event, req, ...rest) {
    if (event === 'request') {
        // Worker dùng CSP của chính file nó, không dùng CSP của trang. Chặn hết: worker chạy công
        // thức của người lạ và không cần tải gì. Với script thường, header này không có tác dụng.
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
