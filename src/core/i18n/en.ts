/**
 * Catalog tiếng Anh.
 *
 * Gõ kiểu là `Catalog` — hình dạng lấy từ `vi.ts`. Thiếu một khoá, thừa một khoá, hay một hàm
 * nhận sai tham số đều là lỗi lúc `astro check`. Đó là toàn bộ lý do `vi` là nguồn sự thật thay
 * vì hai file song song tự do.
 */
import type { Catalog } from './vi';

export const en: Catalog = {
    'shell.market': 'Market',
    'shell.scan': 'Screener',
    'shell.method': (app: string) => `How ${app} forecasts`,
    'shell.session': (date: string) => `Session ${date}`,
    'shell.back': 'Back',
    'shell.otherLanguage': 'Vietnamese',

    'theme.light': 'Light theme',
    'theme.dark': 'Dark theme',
    'missing.title': 'There is no such page',
    'missing.text': 'The address is wrong, or the page was removed.',
    'broken.title': 'This page failed',
    'broken.text': 'The error is on our side. Reload the page in a few minutes.',
    'missing.home': 'Go to the market page',

    'search.short': 'Ticker, name',
    'search.recent': 'Recently viewed',
    'search.mostTraded': 'Most traded',
    'search.none': 'No ticker or company matches.',
    'search.atCeiling': 'ceiling price',
    'search.atFloor': 'floor price',

    'common.retry': 'Try again',
    'common.notAdvice': 'Research information, not investment advice.',

    'home.title': 'Overview',
    'home.metaDescription':
        'A quantitative research workspace for the Vietnam market: price action, probabilities ' +
        'by horizon, and validation status.',

    'load.marketIndices': 'Could not load market indices',
    'load.alerts': 'Could not read alerts',
    'load.jobs': 'Could not read the job list',
    'load.sources': 'Could not read the source list',
    'load.sourceHealth': 'Could not read the source route health',
    'load.generic': 'Could not read',

    // ── Bổ sung cho trang chủ và bảng cổ phiếu ─────────────────────────────────────────────
    'home.noscriptNote':
        'Enable JavaScript to switch tabs, sort the board and watch stocks. Search still works without it.',
    'home.filterBySector': 'Filter by sector',
    'home.allSectors': 'All sectors',
    'table.watch': 'Watch',
    'home.searchResultsFor': (q: string) => `Results for “${q}”`,
    'load.coverage': 'Could not read coverage',
    'load.reconciliation': 'Could not read reconciliation',
    'load.news': 'Could not read the news archive',

    'error.BAD_REQUEST': 'Invalid request.',
    'error.UNAUTHORIZED': 'Not authenticated.',
    'error.FORBIDDEN': 'Insufficient permissions.',
    'error.NOT_FOUND': 'Not found.',
    'error.CONFLICT': 'The current state does not allow this operation.',
    'error.INTERNAL_ERROR': 'Something went wrong. Please try again later.',
    'error.DATABASE_BUSY': 'The server is busy. Wait a moment, then try again.',
    'error.FORECAST_NOT_READY': (symbol: string) =>
        `\`${symbol}\` exists in the system but has no forecast yet.`,
    'error.BACKEND_UNREACHABLE': 'Could not reach the server.',
    'error.TIMEOUT': 'The server took too long to respond. Please try again.',
    'error.UNKNOWN': 'Something went wrong.',
    'error.httpStatus': (status: number) => `The server returned error ${status}.`,
    'error.LOGIN_FAILED': 'Wrong email or password.',
    'error.EMAIL_NOT_VERIFIED':
        'Your email is not verified yet. Open the verification email, or resend it.',
    'error.RATE_LIMITED': 'Too many attempts. Wait a few minutes and try again.',
    'error.HANDLE_TAKEN': 'This username is taken.',
    'error.HANDLE_INVALID':
        'A username needs 3–24 characters: lowercase letters, digits or underscores, starting with a letter.',
    'error.HANDLE_RESERVED':
        'This username is reserved. Choose another one that does not contain “merix” or start with admin, moderator or quantri.',
    'error.DISPLAY_NAME_INVALID':
        'A display name needs 1–50 characters, with no @, hidden characters or blocked sites.',
    'error.DISPLAY_NAME_RESERVED':
        'This display name could be mistaken for the MERIX team. Choose another one that does not contain “MERIX” or start with “Quan tri” (with or without accents), “Admin” or “Moderator”.',
    'error.EMAIL_INVALID': 'That email address is not valid.',
    'error.PASSWORD_TOO_SHORT': 'A password needs at least 10 characters.',
    'error.PASSWORD_TOO_LONG': 'A password can be at most 128 characters.',
    'error.PASSWORD_SAME_AS_IDENTITY': 'The password cannot be your email or username.',
    'error.PASSWORD_WRONG': 'The current password is wrong.',
    'error.TOKEN_INVALID': 'This link has expired or was already used. Ask for a new one.',
    'error.LAST_ACTIVE_ADMIN':
        'This is the last active administrator, so it cannot be locked or demoted.',
    'error.CANNOT_CHANGE_SELF': 'You cannot change your own role or lock yourself.',

    'validation.NOT_VALIDATED': 'Not validated',
    'validation.BASELINE_ONLY': 'No better than the past rate of rises',
    'validation.VALIDATED_EXPLORATORY': 'Exploratory validation',
    'validation.VALIDATED_PROSPECTIVE': 'Validated',
    'validation.DEGRADED': 'Drifting away from what happens',

    'table.watchAsset': (symbol: string) => `Watch ${symbol}`,

    'load.stocks': 'Loading data…',
    'load.failedData': 'Could not load the data.',
    'workspace.watchlistFull': 'The watchlist holds at most 100 assets.',
    'workspace.watchlistNotSaved':
        'The browser would not store it; this choice lasts only for this session.',

    'symbol.facts': (symbol: string) => `${symbol} figures`,
    'symbol.change': 'Change',
    'symbol.value': 'Value',
    'symbol.volume': 'Volume',
    'symbol.foreign': 'Net foreign',
    'symbol.foreignShort': 'Net foreign',
    'symbol.foreignShortOn': (date: string) => `Foreign ${date}`,
    'symbol.foreignOn': (label: string, date: string) => `${label} (${date})`,
    'symbol.foreignNote': 'Foreign buying minus selling, matched orders only',
    'symbol.year': '52 weeks',
    'symbol.upWeek': 'Up within 1 week',
    'symbol.upWeekTrial': 'Up within 1 week (experimental)',
    'symbol.upWeekOld': (date: string) => `Up 1 week from ${date} (experimental)`,
    'symbol.session': 'Session',
    'symbol.billion': 'bn',
    'symbol.tabs': 'About this symbol',
    'symbol.chart': 'Chart',
    'symbol.forecast': 'Forecast',
    'symbol.sessions': 'Recent sessions',
    'symbol.sessionsShort': 'Sessions',
    'symbol.news': 'News',
    'symbol.peers': 'Same sector',
    'symbol.date': 'Date',
    'symbol.close': 'Close',
    'symbol.watchIn': (symbol: string, list: string) => `Watch ${symbol} in “${list}”`,
    'symbol.today': 'Today',
    'symbol.month': '1 month',
    'symbol.valueHtml': 'Value<br>(VND bn)',
    'symbol.foreignHtml': 'Net foreign<br>(VND bn)',
    'symbol.propHtml': 'Net prop<br>(VND bn)',
    'symbol.noSessions': 'There is no session before this one yet.',
    'symbol.noNews': (symbol: string) => `No news about ${symbol} in the last 12 months.`,
    'symbol.noPeers': 'No other stock of this sector has a price in this session.',
    'symbol.method': (app: string) => `How ${app} forecasts`,
    'load.priceShort': 'Loading prices…',
    'load.retry': 'Try again',
    'asset.noPrice': 'This symbol has no price data.',
    'asset.stoppedTrading': (date: string) =>
        `Latest price: ${date}. This symbol has not traded recently.`,

    'chart.noPriceData': 'No price data yet',
    'chart.openDefault': 'Open VN-Index',
    'chart.unknownSymbol': (s: string) => `No symbol ${s}`,
    'chart.terminal': 'Chart area',
    'chart.timeframes': 'Timeframe',
    'chart.tf.1D': 'D',
    'chart.tf.1W': 'W',
    'chart.tf.1M': 'M',
    'chart.tfName.1D': 'Daily bars',
    'chart.tfName.1W': 'Weekly bars',
    'chart.tfName.1M': 'Monthly bars',
    'chart.types': 'Chart type',
    'chart.type.candlestick': 'Candles',
    'chart.type.bar': 'Bars',
    'chart.type.line': 'Line',
    'chart.type.area': 'Area',
    'chart.ranges': 'Range',
    'chart.range.1M': '1M',
    'chart.range.3M': '3M',
    'chart.range.6M': '6M',
    'chart.range.1Y': '1Y',
    'chart.range.5Y': '5Y',
    'chart.range.ALL': 'All',
    'chart.rangeName.1M': '1 month',
    'chart.rangeName.3M': '3 months',
    'chart.rangeName.6M': '6 months',
    'chart.rangeName.1Y': '1 year',
    'chart.rangeName.5Y': '5 years',
    'chart.rangeName.ALL': 'Whole history',
    'chart.event.DIV': 'D',
    'chart.event.ISS': 'I',
    'priceBar.ref': 'Reference',
    'priceBar.ceil': 'Ceiling',
    'priceBar.floor': 'Floor',
    'board.unit': 'Price: thousand VND',

    'home.staleWarning': (date: string, days: number) =>
        `Prices only run to ${date}, more than ${days} days old. The board below is not today's prices.`,
    'board.name': 'Company',
    'board.burst': 'Volume at least twice the average of the previous 20 sessions',
    'board.count': (total: number) => `${total} most traded stocks`,
    'board.countPart': (shown: number, total: number) =>
        `${shown} of the ${total} most traded stocks`,
    'board.countWatched': (shown: number) => `Watching: ${shown}`,
    'board.countList': (shown: number, list: string) => `In the list “${list}”: ${shown}`,
    'board.missing': (symbols: string) => `No stock price in this session: ${symbols}.`,
    'board.noWatched':
        'You are not watching any stock yet. Press the star next to a stock, or Watch on its page, to add it here.',
    'board.defaultList': 'My watchlist',
    'board.noWatchedList': (list: string) =>
        `The list “${list}” is empty. Press the star next to a stock, or Watch on its page, to add it here.`,
    'board.noSector': 'No stock of this sector in the list you are viewing.',
    'board.none': 'No stock in this list.',

    // ── Indicator library (`/library`, `/indicator/[slug]`) ────────────────────────────────
    'shell.library': 'Library',
};
