import { execFileSync } from 'node:child_process';

// Ghi phiên giao dịch giả cho các ca cảnh báo. Chỉ vào DB riêng của test (tên phải có chữ "test"), khai
// bằng `E2E_TEST_DB=postgresql://…`; `BACKEND_URL` khi đó là backend chạy trên chính DB ấy. Cần `psql`
// (đặt `PSQL` khi nó không nằm trong PATH). `scripts/measure-scan.mjs` cũng dùng file này.

/** Vì sao không ghi được phiên thử; `null` là ghi được. */
export const testDbMissing = process.env.E2E_TEST_DB
    ? null
    : 'set E2E_TEST_DB to the database of a throwaway backend: these cases write prices';

function sql(text: string): string {
    const url = new URL(process.env.E2E_TEST_DB!);
    const database = url.pathname.slice(1);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || !/test/.test(database))
        throw new Error('prices are only written to a local database with "test" in its name');
    // Qua biến môi trường: tham số dòng lệnh hiện trong câu báo lỗi.
    return execFileSync(process.env.PSQL ?? 'psql', ['-v', 'ON_ERROR_STOP=1', '-qAt', '-c', text], {
        encoding: 'utf8',
        env: {
            ...process.env,
            PGHOST: url.hostname,
            PGPORT: url.port,
            PGUSER: url.username,
            PGPASSWORD: decodeURIComponent(url.password),
            PGDATABASE: database,
            PGCLIENTENCODING: 'UTF8',
        },
    })
        .replaceAll('\r', '')
        .trim();
}
const quoted = (text: string) => `'${text.replaceAll("'", "''")}'`;

/** Backend của các ca có đúng là chạy trên DB này không: tài khoản vừa tạo qua nó phải nằm ở đây. */
export function checkTestDb(email: string): void {
    if (sql(`SELECT count(*) FROM app_user WHERE email = ${quoted(email)}`) !== '1')
        throw new Error('BACKEND_URL does not run on E2E_TEST_DB');
}

/**
 * Thêm cho mỗi mã một phiên sau phiên cuối của nó, giá đóng cửa bằng giá cuối nhân `factor`. Trả ngày của
 * phiên đó (`yyyy-MM-dd`). `cleanTestDb` bỏ đi.
 */
export function addSession(symbols: readonly string[], factor: number): string {
    return sql(`
        INSERT INTO silver_price_daily (asset_id, trading_date, open_adj, high_adj, low_adj, close_adj,
                                        volume, adjustment_vintage, source_id, available_at, quality_flags)
        SELECT p.asset_id, p.day, p.close_adj, greatest(p.close_adj, p.close), least(p.close_adj, p.close),
               p.close, p.volume, p.adjustment_vintage, p.source_id, now() - interval '1 minute', '{e2e}'
          FROM (SELECT DISTINCT ON (a.asset_id) s.*, round(s.close_adj * ${factor}, 2) AS close,
                       s.trading_date + CASE extract(isodow FROM s.trading_date)
                                        WHEN 5 THEN 3 WHEN 6 THEN 2 ELSE 1 END::int AS day
                  FROM silver_price_daily s
                  JOIN data_source d ON d.source_id = s.source_id AND d.serves_adjusted_reads
                  JOIN asset a ON a.asset_id = s.asset_id
                 WHERE a.symbol IN (${symbols.map(quoted).join(', ')})
                 ORDER BY a.asset_id, s.trading_date DESC) p
        RETURNING trading_date`)
        .split('\n')
        .at(-1)!;
}

/** Bỏ mọi phiên mà `addSession` đã thêm và mọi cảnh báo của tài khoản test, kể cả của lần chạy bị ngắt. */
export function cleanTestDb(): void {
    sql(`
        DELETE FROM chart_alert c USING app_user u
         WHERE u.app_user_id = c.app_user_id AND u.email LIKE 'e2e-%@merix.local';
        DELETE FROM silver_price_daily WHERE quality_flags = '{e2e}';
        UPDATE price_source_span x SET last_date = s.last
          FROM (SELECT asset_id, source_id, max(trading_date) AS last FROM silver_price_daily
                 GROUP BY 1, 2) s
         WHERE s.asset_id = x.asset_id AND s.source_id = x.source_id AND x.last_date > s.last`);
}

/** Những lần báo của tài khoản: phiên, và lúc ghi (mili giây). */
export const firesOf = (email: string): { session: string; at: number }[] =>
    sql(`SELECT f.session || ' ' || round(extract(epoch FROM f.created_at) * 1000)
           FROM chart_alert_fire f JOIN chart_alert c USING (chart_alert_id)
           JOIN app_user u USING (app_user_id) WHERE u.email = ${quoted(email)} ORDER BY f.created_at`)
        .split('\n')
        .filter(Boolean)
        .map((line) => {
            const [session, at] = line.split(' ');
            return { session: session!, at: Number(at) };
        });

/**
 * Số cảnh báo của các tài khoản này còn phải xét, và lúc cảnh báo cuối của họ được ghi (mili giây). Cảnh
 * báo đã nổ một lần rồi thôi thì không còn được xét, nhưng lúc ghi của nó vẫn tính.
 */
export function pendingAlerts(
    session: string,
    emails: readonly string[],
): { left: number; last: number } {
    const [left, last] = sql(`
        SELECT count(*) FILTER (WHERE c.state = 'ACTIVE' AND c.checked_session < ${quoted(session)}),
               round(extract(epoch FROM max(c.updated_at)) * 1000)
          FROM chart_alert c JOIN app_user u USING (app_user_id)
         WHERE c.state IN ('ACTIVE', 'FIRED') AND u.email IN (${emails.map(quoted).join(', ')})`).split(
        '|',
    );
    return { left: Number(left), last: Number(last) };
}

/** Để vòng xét sau xét lại phiên vừa xét của mọi cảnh báo còn theo dõi; trả số cảnh báo đó. */
export const recheckAlerts = (emails: readonly string[]): number =>
    sql(`
        UPDATE chart_alert c SET checked_session = c.checked_session - 1
          FROM app_user u
         WHERE u.app_user_id = c.app_user_id AND c.state = 'ACTIVE'
           AND u.email IN (${emails.map(quoted).join(', ')})
        RETURNING c.chart_alert_id`)
        .split('\n')
        .filter(Boolean).length;

/** Mã cổ phiếu có đủ lịch sử và cùng phiên cuối, khối lượng lớn trước. */
export const liquidSymbols = (count: number): string[] =>
    sql(`
        SELECT a.symbol FROM asset a JOIN silver_price_daily s USING (asset_id)
         WHERE a.asset_level = 'STOCK' AND a.status = 'ACTIVE'
           AND s.trading_date = (SELECT max(trading_date) FROM silver_price_daily)
           AND (SELECT count(*) FROM silver_price_daily h WHERE h.asset_id = a.asset_id) >= 1500
         ORDER BY s.volume DESC LIMIT ${count}`).split('\n');
