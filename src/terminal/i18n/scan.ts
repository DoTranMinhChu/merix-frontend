/**
 * Catalog chữ của bảng lọc mã. Cả hai thứ tiếng ở chunk nạp chậm của bảng, nên không tính vào ngân
 * sách của `/scan`. `en` không có dấu tiếng Việt.
 */
import type { Locale } from '../../core/i18n';
import type { EditorKey } from './editor';

export const scanVi = {
    'scan.title': 'Lọc mã theo điều kiện',
    'scan.source': 'Lấy điều kiện từ',
    'scan.source.given': 'Vừa chọn: {name}',
    'scan.source.preset': 'Mẫu sẵn',
    'scan.source.mine': 'Nháp của tôi',
    'scan.source.chart': 'Chỉ báo trên biểu đồ',
    'scan.source.library': 'Thư viện',
    'scan.preset': 'Mẫu',
    'scan.preset.rsiBelow': 'RSI 14 dưới một mức',
    'scan.preset.rsiAbove': 'RSI 14 trên một mức',
    'scan.preset.aboveSma': 'Giá trên đường trung bình',
    'scan.preset.belowSma': 'Giá dưới đường trung bình',
    'scan.preset.volumeSpike': 'Khối lượng cao hơn trung bình',
    'scan.value.rsi': 'Mức RSI',
    'scan.value.sma': 'Đường trung bình của mấy nến',
    'scan.value.volume': 'Gấp mấy lần trung bình 20 nến',
    'scan.tooLong':
        'Khung tháng, xét trong {within} nến: đường trung bình dài nhất là {max} nến, vì mỗi mã tính trên 1,500 phiên gần nhất.',
    'scan.help.rsiBelow':
        'RSI đo giá gần đây tăng hay giảm mạnh, từ 0 đến 100. Dưới 30 là vừa giảm mạnh, và giá vẫn có thể giảm tiếp.',
    'scan.help.rsiAbove':
        'RSI đo giá gần đây tăng hay giảm mạnh, từ 0 đến 100. Trên 70 là vừa tăng mạnh, và giá vẫn có thể tăng tiếp hay quay xuống.',
    'scan.help.aboveSma':
        'Giá đóng cửa đang cao hơn giá bình quân của số nến bạn chọn. Điều đó không cho biết giá sẽ đi đâu.',
    'scan.help.belowSma':
        'Giá đóng cửa đang thấp hơn giá bình quân của số nến bạn chọn. Điều đó không cho biết giá sẽ đi đâu.',
    'scan.help.volumeSpike':
        'Nhiều cổ phiếu đổi chủ hơn bình thường, có thể khi giá tăng và cũng có thể khi giá giảm.',
    'scan.name.rsiBelow': 'RSI 14 dưới {value}',
    'scan.name.rsiAbove': 'RSI 14 trên {value}',
    'scan.name.aboveSma': 'Giá đóng cửa trên trung bình {value} nến',
    'scan.name.belowSma': 'Giá đóng cửa dưới trung bình {value} nến',
    'scan.name.volumeSpike': 'Khối lượng trên {value} lần trung bình 20 nến',
    'scan.draft': 'Bản nháp',
    'scan.draftHint': 'Công thức phải có filter() hoặc column().',
    'scan.indicator': 'Chỉ báo',
    'scan.chartEmpty':
        'Chỉ báo có sẵn của MERIX chưa lọc mã được. Hãy chọn "Mẫu sẵn", hoặc tìm trong "Thư viện".',
    'scan.chooseFirst': 'Chọn một chỉ báo trước.',
    'scan.libraryEmpty': 'Không tìm thấy chỉ báo nào lọc mã được.',
    'scan.other': 'Chọn chỉ báo khác',
    'scan.timeframe': 'Khung',
    'scan.timeframe.1D': 'Ngày',
    'scan.timeframe.1W': 'Tuần',
    'scan.timeframe.1M': 'Tháng',
    'scan.within': 'Xét trong',
    'scan.withinBars': '{count} nến gần nhất',
    'scan.run': 'Lọc mọi mã',
    'scan.stop': 'Dừng',
    'scan.again': 'Lọc lại',
    'scan.guest': 'Công thức này có phần ẩn. Đăng nhập để lọc mã bằng nó.',
    'scan.signIn': 'Đăng nhập',

    'scan.signInGives': 'để lọc 20 lượt mỗi 10 phút thay vì 5, và dùng được công thức ẩn.',
    'scan.settings': 'Đặt điều kiện',
    'scan.loading': 'Đang mở…',

    'scan.start': 'Chọn điều kiện rồi bấm "Lọc mọi mã". Các mã thoả điều kiện sẽ hiện ở đây.',
    'scan.opening': 'Đang gửi công thức…',
    'scan.preparing': 'Đang chuẩn bị giá của mọi mã. Lượt đầu sau khi có giá mới thì lâu hơn.',
    'scan.ahead': 'Đang chờ: còn {count} lượt lọc chạy trước.',
    'scan.progress': 'Đã tính {done}/{total} mã',

    'scan.result': '{name}, khung {timeframe}, trong {within} nến gần nhất',
    'scan.matched': 'Phiên {session}: {count} trong {total} mã thoả.',
    'scan.matchedWithin':
        'Tính đến phiên {session}: {count} trong {total} mã thoả ít nhất một lần. Ngày và giá là của lần gần nhất.',
    'scan.matchedAll':
        'Phiên {session}: bảng có mọi mã tính được ({count}), vì mã nào cũng thoả hoặc công thức không có filter().',
    'scan.quiet': 'Bỏ qua {count} mã lâu không giao dịch.',
    'scan.adjusting': 'Bỏ qua {count} mã đang được tính lại giá.',
    'scan.broken': '{count} mã không tính được.',
    'scan.behind':
        '{count} mã không có giá ở phiên này, nên được tính theo phiên gần nhất của mã đó.',
    'scan.openBar': 'Nến cuối chưa kết thúc nên kết quả còn đổi được.',
    'scan.units': 'Tính trên giá đã điều chỉnh (nghìn đồng) của 1,500 phiên gần nhất.',

    'scan.date': 'Ngày',
    'scan.barStart': 'Nến từ ngày',
    'scan.close': 'Đóng cửa',
    'scan.today': 'Hôm nay',
    'scan.traded': 'Giá trị (tỷ)',
    'scan.tools': 'Tìm, lọc theo sàn, lưu',
    'scan.search': 'Tìm mã',
    'scan.everyExchange': 'Mọi sàn',
    'scan.boardFailed': 'Chưa tải được giá hôm nay và sàn của các mã.',
    'scan.listOnly': 'Chỉ mã trong "{list}"',
    'scan.count': '{count} mã',
    'scan.none': 'Không có mã nào thoả điều kiện này.',
    'scan.noneLeft': 'Không có mã nào khớp với bộ lọc của bảng.',
    'scan.more': 'Hiện thêm {count} mã (còn {left})',
    'scan.addAll': 'Thêm tất cả vào "{list}"',
    'scan.added': 'Đã thêm {count} mã vào danh mục "{list}".',
    'scan.present': 'Các mã này đã có trong danh mục "{list}".',
    'scan.full': '{count} mã không thêm được: mỗi danh mục có tối đa {max} mã.',
    'scan.notAdded': '{count} mã không thêm được.',
    'scan.undo': 'Hoàn tác',
    'scan.undone': 'Đã bỏ {count} mã vừa thêm.',
    'scan.csv': 'Tải CSV',

    'scan.wait.seconds': 'Thử lại sau {count} giây.',
    'scan.wait.minutes': 'Thử lại sau {count} phút.',
    'scan.wait.hours': 'Thử lại sau {count} giờ.',

    'fail.columns':
        'Bảng lọc nhận tối đa 16 cột. Công thức này có nhiều hơn, hãy bớt vài lệnh column().',
    'fail.nothing':
        'Công thức chưa có filter() hoặc column() nên không có gì để lọc. Thêm một dòng như filter(close > sma(close, 20)) rồi lọc lại.',
    'fail.lastBar':
        'Công thức đọc nến cuối (lastValue hoặc isLastBarOfSession) nên chỉ lọc được trong 1 nến gần nhất. Đổi ô "Xét trong" rồi lọc lại.',
    'fail.busy':
        'Bạn đang có một lượt lọc khác, có thể ở thẻ khác. Đợi lượt đó xong, hoặc đóng nó rồi chờ khoảng 15 giây.',
    'fail.queue': 'Quá nhiều người đang lọc mã. Thử lại sau một phút.',
    'fail.session': 'Phiên đăng nhập đã hết. Đăng nhập lại rồi lọc lại.',
    'fail.paramsLimit':
        'Hôm nay bạn đã thử hết số bộ tham số cho phép của chỉ báo ẩn này. Ngày mai thử tiếp.',
    'fail.params': 'Một tham số có giá trị không hợp lệ. Mở công thức để xem lại tham số.',
    'fail.heavy': 'Công thức quá nặng để chạy trên mọi mã. Hãy rút gọn rồi lọc lại.',
    'fail.crashed':
        'Công thức làm máy tính của MERIX dừng hai lần, nên bị chặn trong 10 phút. Hãy rút gọn công thức.',
    'fail.failed': 'Công thức không chạy được trên các mã. Mở trình soạn để xem lỗi.',
    'fail.server': 'Máy tính công thức đang bận hoặc chưa có đủ giá. Thử lại sau ít phút.',
    'fail.bars': 'Giá vừa được cập nhật trong lúc lọc. Hãy lọc lại.',
    'fail.limited': 'Bạn đã lọc quá nhiều lần.',
    'fail.lost':
        'Không còn lượt lọc này: máy chủ vừa khởi động lại, hoặc trang đã ngừng hỏi quá lâu.',
    'fail.missing': 'Không tìm thấy chỉ báo này trong thư viện.',
    'fail.noFormula':
        'Không thấy công thức đang soạn: nó chỉ nằm trong thẻ trình duyệt đã viết nó. Mở lại trình soạn ở thẻ đó rồi bấm "Lọc mọi mã".',
    'fail.removed': 'Chỉ báo này đã bị gỡ khỏi MERIX.',
    'fail.source': 'Công thức đang có lỗi. Mở trình soạn để sửa rồi lọc lại.',
    'fail.complex': 'Công thức quá phức tạp. Hãy rút gọn rồi lọc lại.',
    'fail.foreign': 'Chưa lọc mã được bằng công thức có dùng hàm foreign.',
    'fail.host': 'Chưa mở được công thức này. Kiểm tra mạng rồi thử lại.',
    'fail.edited':
        'Công thức trong trình soạn đã khác lúc bạn đưa sang đây. Mở trình soạn rồi bấm "Lọc mọi mã" ở đó để dùng bản mới.',
    'fail.broken':
        'Công thức trong trình soạn đang có lỗi. Mở trình soạn để sửa, rồi bấm "Lọc mọi mã" ở đó.',
    'fail.unknown': 'Chưa lọc được (mã {code}). Hãy thử lại sau.',
};

export type ScanKey = keyof typeof scanVi;

export const scanEn: Record<ScanKey, string> = {
    'scan.title': 'Screen stocks by a condition',
    'scan.source': 'Take the condition from',
    'scan.source.given': 'Just chosen: {name}',
    'scan.source.preset': 'Ready-made',
    'scan.source.mine': 'My drafts',
    'scan.source.chart': 'Indicator on the chart',
    'scan.source.library': 'Library',
    'scan.preset': 'Condition',
    'scan.preset.rsiBelow': 'RSI 14 below a level',
    'scan.preset.rsiAbove': 'RSI 14 above a level',
    'scan.preset.aboveSma': 'Price above its average',
    'scan.preset.belowSma': 'Price below its average',
    'scan.preset.volumeSpike': 'Volume above its average',
    'scan.value.rsi': 'RSI level',
    'scan.value.sma': 'Bars in the average',
    'scan.value.volume': 'Times the 20-bar average',
    'scan.tooLong':
        'Monthly bars, latest bars checked: {within}. The longest average is {max} bars, because each stock is computed on its latest 1,500 sessions.',
    'scan.help.rsiBelow':
        'RSI measures how strongly the price has risen or fallen lately, from 0 to 100. Below 30 means it has just fallen hard, and it can still fall further.',
    'scan.help.rsiAbove':
        'RSI measures how strongly the price has risen or fallen lately, from 0 to 100. Above 70 means it has just risen hard, and it can still rise further or turn down.',
    'scan.help.aboveSma':
        'The close is above the average close of the bars you choose. That does not tell where the price goes next.',
    'scan.help.belowSma':
        'The close is below the average close of the bars you choose. That does not tell where the price goes next.',
    'scan.help.volumeSpike':
        'More shares than usual changed hands. That happens when a price rises and also when it falls.',
    'scan.name.rsiBelow': 'RSI 14 below {value}',
    'scan.name.rsiAbove': 'RSI 14 above {value}',
    'scan.name.aboveSma': 'Close above the {value}-bar average',
    'scan.name.belowSma': 'Close below the {value}-bar average',
    'scan.name.volumeSpike': 'Volume above {value} times the 20-bar average',
    'scan.draft': 'Draft',
    'scan.draftHint': 'The formula must have filter() or column().',
    'scan.indicator': 'Indicator',
    'scan.chartEmpty':
        'The built-in indicators of MERIX cannot screen stocks yet. Choose "Ready-made", or search the "Library".',
    'scan.chooseFirst': 'Choose an indicator first.',
    'scan.libraryEmpty': 'No indicator that can screen was found.',
    'scan.other': 'Choose another indicator',
    'scan.timeframe': 'Bars',
    'scan.timeframe.1D': 'Daily',
    'scan.timeframe.1W': 'Weekly',
    'scan.timeframe.1M': 'Monthly',
    'scan.within': 'Look at',
    'scan.withinBars': 'Latest bars: {count}',
    'scan.run': 'Screen all stocks',
    'scan.stop': 'Stop',
    'scan.again': 'Screen again',
    'scan.guest': 'This formula has a hidden part. Sign in to screen with it.',
    'scan.signIn': 'Sign in',

    'scan.signInGives':
        'to run 20 scans every 10 minutes instead of 5, and to use hidden formulas.',
    'scan.settings': 'Set the condition',
    'scan.loading': 'Opening…',

    'scan.start':
        'Choose a condition, then press "Screen all stocks". The stocks that match appear here.',
    'scan.opening': 'Sending the formula…',
    'scan.preparing':
        'Getting the prices of all stocks ready. The first scan after new prices takes longer.',
    'scan.ahead': 'Waiting. Scans ahead of yours: {count}.',
    'scan.progress': '{done}/{total} stocks done',

    'scan.result': '{name}, {timeframe} bars, latest bars checked: {within}',
    'scan.matched': 'Session {session}: {count} of {total} stocks match.',
    'scan.matchedWithin':
        'Up to the session of {session}: {count} of {total} stocks matched at least once. The date and the prices are those of the latest time.',
    'scan.matchedAll':
        'Session {session}: the table has every stock that could be computed ({count}), because all of them match or the formula has no filter().',
    'scan.quiet': 'Left out, no recent trading: {count}.',
    'scan.adjusting': 'Left out, prices being recomputed: {count}.',
    'scan.broken': 'Could not be computed: {count}.',
    'scan.behind':
        'Stocks with no price in this session, computed at their own latest session: {count}.',
    'scan.openBar': 'The last bar has not ended, so the result can still change.',
    'scan.units': 'Computed on adjusted prices (thousands of VND) of the latest 1,500 sessions.',

    'scan.date': 'Date',
    'scan.barStart': 'Bar starts',
    'scan.close': 'Close',
    'scan.today': 'Today',
    'scan.traded': 'Value (bn)',
    'scan.tools': 'Find, filter, save',
    'scan.search': 'Find a symbol',
    'scan.everyExchange': 'All exchanges',
    'scan.boardFailed': "Today's prices and the exchanges of these stocks did not load.",
    'scan.listOnly': 'Only "{list}"',
    'scan.count': 'Stocks: {count}',
    'scan.none': 'No stock matches this condition.',
    'scan.noneLeft': 'No stock matches the filters of the table.',
    'scan.more': 'Show {count} more ({left} left)',
    'scan.addAll': 'Add all to "{list}"',
    'scan.added': 'Added to "{list}": {count}.',
    'scan.present': 'These symbols are already in "{list}".',
    'scan.full': 'Not added: {count}. A watchlist holds at most {max} symbols.',
    'scan.notAdded': 'Not added: {count}.',
    'scan.undo': 'Undo',
    'scan.undone': 'Taken out again: {count}.',
    'scan.csv': 'Download CSV',

    'scan.wait.seconds': 'Try again in {count} s.',
    'scan.wait.minutes': 'Try again in {count} min.',
    'scan.wait.hours': 'Try again in {count} h.',

    'fail.columns':
        'A scan takes at most 16 columns. This formula has more: remove a few column() calls.',
    'fail.nothing':
        'The formula has no filter() or column(), so there is nothing to screen. Add a line such as filter(close > sma(close, 20)) and screen again.',
    'fail.lastBar':
        'The formula reads the last bar (lastValue or isLastBarOfSession), so it can only screen the latest bar. Set "Look at" to 1 and screen again.',
    'fail.busy':
        'You already have a scan running, perhaps in another tab. Wait for it, or close it and wait about 15 seconds.',
    'fail.queue': 'Too many people are screening now. Try again in a minute.',
    'fail.session': 'Your session has ended. Sign in again, then screen again.',
    'fail.paramsLimit':
        'You have tried as many sets of inputs of this hidden indicator as one day allows. Continue tomorrow.',
    'fail.params':
        'An input has a value that is not allowed. Open the formula to check its inputs.',
    'fail.heavy': 'The formula is too heavy to run on all stocks. Simplify it and screen again.',
    'fail.crashed':
        'The formula stopped the MERIX calculator twice, so it is blocked for 10 minutes. Simplify it.',
    'fail.failed': 'The formula does not run on these stocks. Open the editor to see the error.',
    'fail.server':
        'The formula calculator is busy or does not have all prices yet. Try again in a few minutes.',
    'fail.bars': 'Prices were updated during the scan. Screen again.',
    'fail.limited': 'You have screened too many times.',
    'fail.lost':
        'This scan is gone: the server restarted, or the page stopped asking for too long.',
    'fail.missing': 'This indicator is not in the library.',
    'fail.noFormula':
        'The formula being written is not here: it stays in the browser tab where it was written. Open the editor in that tab, then press "Screen all stocks".',
    'fail.removed': 'This indicator was removed from MERIX.',
    'fail.source': 'The formula has an error. Open the editor to fix it, then screen again.',
    'fail.complex': 'The formula is too complex. Simplify it and screen again.',
    'fail.foreign': 'A formula that uses foreign cannot screen stocks yet.',
    'fail.host': 'This formula could not be opened. Check your network and try again.',
    'fail.edited':
        'The formula in the editor is no longer the one you sent here. Open the editor and press "Screen all stocks" there to use the new one.',
    'fail.broken':
        'The formula in the editor has an error. Open the editor to fix it, then press "Screen all stocks" there.',
    'fail.unknown': 'The scan did not run (code {code}). Try again later.',
};

/** Câu cho mỗi mã lỗi; trường hợp đã có chữ ở trình soạn thì dùng chữ đó. */
export const FAILURES: Readonly<Record<string, ScanKey | EditorKey>> = {
    TOO_MANY_COLUMNS: 'fail.columns',
    NOTHING_TO_SCAN: 'fail.nothing',
    NOT_CAUSAL: 'fail.lastBar',
    SCAN_BUSY: 'fail.busy',
    SCAN_QUEUE_FULL: 'fail.queue',
    SIGN_IN_REQUIRED: 'scan.guest',
    signIn: 'fail.session',
    PARAMS_LIMIT: 'fail.paramsLimit',
    PARAMS_INVALID: 'fail.params',
    RUN_TOO_HEAVY: 'fail.heavy',
    HEAVY: 'fail.heavy',
    CRASHED: 'fail.crashed',
    RUN_FAILED: 'fail.failed',
    FAILED: 'fail.failed',
    RUNNER_UNAVAILABLE: 'fail.server',
    DATABASE_BUSY: 'publish.error.DATABASE_BUSY',
    UNAVAILABLE: 'fail.server',
    BARS_CHANGED: 'fail.bars',
    RATE_LIMITED: 'fail.limited',
    LOST: 'fail.lost',
    INDICATOR_NOT_FOUND: 'fail.missing',
    INDICATOR_REMOVED: 'fail.removed',
    SOURCE_INVALID: 'fail.source',
    SOURCE_TOO_COMPLEX: 'fail.complex',
    FOREIGN_UNSUPPORTED: 'fail.foreign',
    NETWORK: 'publish.error.NETWORK',
    ACCOUNT_MISMATCH: 'publish.error.ACCOUNT_MISMATCH',
    BAD_REQUEST: 'publish.error.BAD_REQUEST',
    COMPILER_UNAVAILABLE: 'publish.error.COMPILER_UNAVAILABLE',
    EXTEND_PROTECTED: 'publish.error.EXTEND_PROTECTED',
    IMPORT_NOT_FOUND: 'publish.error.IMPORT_NOT_FOUND',
    IMPORT_REMOVED: 'publish.error.IMPORT_REMOVED',
    IMPORT_TOO_LARGE: 'publish.error.IMPORT_TOO_LARGE',
    PROTECTED_ARGUMENT: 'publish.error.PROTECTED_ARGUMENT',
    PROTECTED_CALLS: 'publish.error.PROTECTED_CALLS',
    SOURCE_TOO_LARGE: 'publish.error.SOURCE_TOO_LARGE',
    UNKNOWN: 'fail.unknown',
};

export type ScanT = (key: ScanKey, params?: Record<string, string | number>) => string;

/** Hàm dịch của bảng lọc mã. Tham số thiếu thì giữ nguyên `{name}` để lỗi lộ ra. */
export function scanT(locale: Locale): ScanT {
    const catalog = locale === 'en' ? scanEn : scanVi;
    return (key, params) =>
        catalog[key].replace(/\{(\w+)\}/g, (m, name: string) =>
            params && name in params ? String(params[name]) : m,
        );
}

/** Thời gian phải chờ, làm tròn lên. */
export function waitText(seconds: number, t: ScanT): string {
    if (seconds <= 60) return t('scan.wait.seconds', { count: Math.ceil(seconds) });
    if (seconds <= 3600) return t('scan.wait.minutes', { count: Math.ceil(seconds / 60) });
    return t('scan.wait.hours', { count: Math.ceil(seconds / 3600) });
}
