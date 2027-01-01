/**
 * Chữ của dự báo phát trước giờ mở cửa: ngăn dự báo của trang mã và câu dưới bảng giá. Để riêng khỏi
 * catalog chung vì chỉ ngăn nạp chậm và máy chủ dùng. `m0View.test.ts` kiểm hai thứ tiếng đủ khoá.
 */
import { translator, type Locale } from './index';

const vi = {
    // ── Bảng ───────────────────────────────────────────────────────────────────────────────
    'head.within': 'Trong',
    'head.upHtml': 'Khả năng<br>tăng',
    'head.flat': 'Đi ngang',
    'head.down': 'Giảm',
    'horizon.1': '1 phiên',
    'horizon.5': '1 tuần',
    'horizon.21': '1 tháng',
    'horizon.until': (sessions: number, date: string) => `${sessions} phiên, tới ${date}`,
    'horizon.expected': (sessions: number, date: string) =>
        `${sessions} phiên, dự kiến tới ${date}`,
    'from.open': (date: string) => `Từ giá mở cửa phiên ${date} tới giá đóng cửa`,
    'from.close': (date: string) => `So với giá đóng cửa phiên ${date}`,
    'from.gap': 'Gồm cả khoảng trống qua đêm, không mua kịp sau khi phiên mở.',
    'from.gapOnly':
        'Chỗ đoán tốt hơn mức nền chủ yếu đến từ khoảng trống qua đêm, không mua kịp sau khi phiên mở.',
    'from.high':
        'Số từ 70% trở lên hay quá lạc quan: trong 2016–2024, VN-Index chỉ tăng khoảng 61% số lần như vậy, gần bằng một phiên bình thường (56%).',

    // ── Lúc phát ───────────────────────────────────────────────────────────────────────────
    issued: (time: string, session: string) => `Phát lúc ${time}, trước phiên ${session}.`,
    missed: 'Hôm nay không phát dự báo.',
    old: 'Chưa có dự báo mới hơn.',
    'issued.old': (time: string, session: string) =>
        `Số dưới đây phát lúc ${time}, trước phiên ${session}.`,

    // ── Con số đáng tin tới đâu ────────────────────────────────────────────────────────────
    trial: 'Thử nghiệm.',
    base: 'Mức nền, chưa kiểm chứng: tỉ lệ tăng trung bình trong quá khứ, không phải tín hiệu riêng của mã này.',
    low: 'Số thấp thường chỉ vì giá mã này hay đứng yên.',
    mixed: 'Số có dấu * là số thử nghiệm: mức nền, tức tỉ lệ tăng trung bình trong quá khứ.',
    notPassed: (period: string) =>
        `Khi chấm trên số liệu ${period}, mô hình chưa đạt đủ các tiêu chuẩn đã định.`,
    expired: 'Dự báo đã cũ nên không còn được coi là tín hiệu.',
    signal: 'Số xanh dương cao hoặc thấp hơn mức nền rõ rệt, nhưng vẫn có thể sai.',
    hot: 'Số tô nền là từ 70%.',
    noSignal: 'Số không tô màu thì không khác mức nền rõ rệt.',
    range: 'Số nhỏ là khoảng chứa khả năng tăng, với độ tin 90%.',

    // ── Chưa có dự báo ─────────────────────────────────────────────────────────────────────
    none: (reason: string) => `Không có dự báo cho mã này: ${reason}.`,
    'none.old': (date: string, reason: string) =>
        `Chưa có dự báo mới hơn. Phiên ${date}: không có dự báo cho mã này vì ${reason}.`,
    notReady:
        'Chưa có dự báo cho mã này. Dự báo được phát trước giờ mở cửa mỗi phiên, cho mã có giá trong 30 ngày gần nhất.',
    stopped: 'Không có dự báo cho mã này: mã không có giá ở các phiên gần đây.',
    notCovered: 'MERIX chỉ dự báo cho từng cổ phiếu và cho VN-Index.',
    unavailable: 'Không lấy được dự báo.',
    // Viết thường, để đứng được sau dấu hai chấm.
    'abstain.PENDING_CORPORATE_ACTION':
        'giá chưa được điều chỉnh theo sự kiện quyền (chia cổ tức, tách cổ phiếu)',
    'abstain.NO_PRICE_AT_ORIGIN': 'mã không có giá ở phiên liền trước',
    'abstain.NOT_TRADED_AT_ORIGIN': 'mã không có giao dịch ở phiên liền trước',
    'abstain.INSUFFICIENT_HISTORY': 'mã chưa đủ 250 phiên giá',
    'abstain.RESUMED_AFTER_SUSPENSION': 'mã mới lên sàn hoặc vừa giao dịch lại sau thời gian dài',
    'abstain.MISSING_INPUT': 'thiếu số liệu đầu vào',

    // ── Bảng giá ───────────────────────────────────────────────────────────────────────────
    'board.headOld': (date: string) => `Khả năng tăng\n1 tuần từ ${date}`,
    'board.issued': (date: string) => `Dự báo phát trước phiên ${date}.`,
    'board.old': (date: string) => `Khả năng tăng đang hiện tính từ giá mở cửa phiên ${date}.`,
    'board.phone': 'Số nhỏ bên phải là khả năng tăng 1 tuần tới.',
    'board.phoneOld': (date: string) =>
        `Số nhỏ bên phải là khả năng tăng 1 tuần từ giá mở cửa phiên ${date}.`,
    'board.none': 'Chưa có dự báo cho các mã này.',
    'board.trial':
        'Đây là số thử nghiệm: mức nền, chưa kiểm chứng, tức tỉ lệ tăng trung bình trong quá khứ, không phải tín hiệu riêng của từng mã. Số thấp thường chỉ vì giá mã ấy hay đứng yên.',
    'board.expired': 'Đây là số thử nghiệm: dự báo đã cũ nên không còn được coi là tín hiệu.',
};

/** Kiểu của `vi` là nguồn: `en` thiếu khoá hay lệch tham số là lỗi biên dịch. */
const en: typeof vi = {
    'head.within': 'Within',
    'head.upHtml': 'Chance<br>of a rise',
    'head.flat': 'Flat',
    'head.down': 'Fall',
    'horizon.1': '1 session',
    'horizon.5': '1 week',
    'horizon.21': '1 month',
    'horizon.until': (sessions, date) =>
        `${sessions} ${sessions === 1 ? 'session' : 'sessions'}, until ${date}`,
    'horizon.expected': (sessions, date) =>
        `${sessions} ${sessions === 1 ? 'session' : 'sessions'}, expected to end on ${date}`,
    'from.open': (date) => `From the open of ${date} to the close`,
    'from.close': (date) => `Against the close of ${date}`,
    'from.gap':
        'Includes the overnight gap, which nobody can still buy once the session has opened.',
    'from.gapOnly':
        'Its advantage over the base rate comes mostly from the overnight gap, which nobody can still buy once the session has opened.',
    'from.high':
        'Figures of 70% or more tend to be too optimistic: in 2016–2024 the VN-Index rose only about 61% of those times, hardly more than in an ordinary session (56%).',

    issued: (time, session) => `Issued at ${time}, before the session of ${session}.`,
    missed: 'No forecast was issued today.',
    old: 'There is no newer forecast.',
    'issued.old': (time, session) =>
        `The figures below were issued at ${time}, before the session of ${session}.`,

    trial: 'Experimental.',
    base: 'Base rate, not validated: the average rate of rises in the past, not a signal about this symbol.',
    low: 'A low figure usually only means that the price often stays flat.',
    mixed: 'Figures with * are experimental: the base rate, which is the average rate of rises in the past.',
    notPassed: (period) =>
        `Scored on the data of ${period}, the model did not meet all the criteria set beforehand.`,
    expired: 'This forecast is old, so it no longer counts as a signal.',
    signal: 'Figures in blue are clearly above or below the base rate, but can still be wrong.',
    hot: 'Shaded figures are 70% or more.',
    noSignal: 'Figures without colour do not differ clearly from the base rate.',
    range: 'The small figures are the range that holds the chance of a rise, with 90% confidence.',

    none: (reason) => `No forecast for this symbol: ${reason}.`,
    'none.old': (date, reason) =>
        `There is no newer forecast. Session of ${date}, no forecast for this symbol: ${reason}.`,
    notReady:
        'No forecast for this symbol yet. Forecasts are issued before the open of each session, for symbols with a price in the last 30 days.',
    stopped: 'No forecast for this symbol: it has had no price in recent sessions.',
    notCovered: 'MERIX only forecasts single stocks and the VN-Index.',
    unavailable: 'Could not load the forecast.',
    'abstain.PENDING_CORPORATE_ACTION':
        'the price is not yet adjusted for a corporate action (dividend, stock split)',
    'abstain.NO_PRICE_AT_ORIGIN': 'no price in the session just before',
    'abstain.NOT_TRADED_AT_ORIGIN': 'no trade in the session just before',
    'abstain.INSUFFICIENT_HISTORY': 'fewer than 250 sessions of prices',
    'abstain.RESUMED_AFTER_SUSPENSION': 'newly listed, or just back after a long break',
    'abstain.MISSING_INPUT': 'some input data is missing',

    'board.headOld': (date) => `Chance of a rise\nweek from ${date}`,
    'board.issued': (date) => `Forecast issued before the session of ${date}.`,
    'board.old': (date) => `The chance of a rise shown here starts from the open of ${date}.`,
    'board.phone': 'The small figure on the right is the chance of a rise over the next week.',
    'board.phoneOld': (date) =>
        `The small figure on the right is the chance of a rise 1 week from the open of ${date}.`,
    'board.none': 'There is no forecast for these stocks yet.',
    'board.trial':
        'These figures are experimental: the base rate, not validated, which is the average rate of rises in the past and not a signal about any one stock. A low figure usually only means that the price often stays flat.',
    'board.expired':
        'These figures are experimental: the forecast is old, so it no longer counts as a signal.',
};

export const m0Catalog = { vi, en };
export const m0T = (locale: Locale) => translator(locale, m0Catalog[locale]);
