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

    'theme.light': 'Light theme',
    'theme.dark': 'Dark theme',

    'search.short': 'Ticker, name',
    'search.recent': 'Recently viewed',
    'search.none': 'No ticker or company matches.',
    'search.atCeiling': 'ceiling price',
    'search.atFloor': 'floor price',

    'common.notAdvice': 'Research information, not investment advice.',
    'common.notAvailable': 'not available',
    'common.emptyValue': '—',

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
        'Enable JavaScript to switch the exchange of the gainers and losers, load more stocks and save a watchlist. Search still works without it.',
    'home.allStocks': 'All stocks',
    'home.watching': 'Watching',
    'home.filterBySector': 'Filter by sector',
    'home.allSectors': 'All sectors',
    'home.showMore': 'Show more',
    'home.watchlistNote': 'The watchlist is stored in this browser, up to 100 symbols.',
    'table.watch': 'Watch',
    'home.searchResultsFor': (q: string) => `Results for “${q}”`,
    'home.showingAssets': (n: number) => `Showing ${n} assets`,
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

    'horizon.1': '1 session',
    'horizon.5': '1 week',
    'horizon.21': '1 month',
    'horizon.63': '3 months',
    'horizon.252': '1 year',
    'horizon.sessions': (n: number) => `${n} ${n === 1 ? 'session' : 'sessions'}`,

    'validation.NOT_VALIDATED': 'Not validated',
    'validation.BASELINE_ONLY': 'No better than the past rate of rises',
    'validation.VALIDATED_EXPLORATORY': 'Exploratory validation',
    'validation.VALIDATED_PROSPECTIVE': 'Validated',
    'validation.DEGRADED': 'Drifting away from what happens',

    'abstain.INSUFFICIENT_HISTORY': 'there is not enough price history yet',
    'abstain.LOW_COVERAGE': 'too many sessions are missing from the price data',
    'abstain.INSUFFICIENT_TRAINING_DATA': 'there are not yet enough years of data',
    'abstain.PENDING_CORPORATE_ACTION':
        'a corporate action (dividend, stock split) is still being processed',
    'abstain.CALIBRATION_DEGRADED':
        'recent forecasts drifted away from what happened and are being corrected',
    'abstain.TARGET_SESSION_UNKNOWN': 'the upcoming trading calendar is not confirmed yet',
    'abstain.NO_PARENT_SERIES': 'there are no market or sector figures to compare against',
    'abstain.TARGET_AXIS_MISMATCH': 'the market or sector figures are on different dates',
    'abstain.NO_PRICE_AT_ORIGIN': 'no price in the latest session',
    'abstain.noPriceRelative': 'no price for the stock or its benchmark in the latest session',
    'abstain.unknown': 'the reason is not known',

    'target.absolute.name': 'Absolute price',
    'target.absolute.question': 'Does the price go up?',
    'target.absolute.headline': 'Probability of going up',
    'target.absolute.complement': 'Not up',
    'target.market.name': 'Against the market',
    'target.market.question': 'Does it beat the market?',
    'target.market.headline': 'Probability of beating the market',
    'target.market.complement': 'Does not beat the market',
    'target.sector.name': 'Against the sector',
    'target.sector.question': 'Does it beat the sector?',
    'target.sector.headline': 'Probability of beating the sector',
    'target.sector.complement': 'Does not beat the sector',
    'target.unknown.name': 'Unknown target',
    'target.unknown.question': 'It is not clear which question this number answers',
    'target.unknown.headline': 'Probability (unknown target)',
    'target.unknown.complement': 'Complement',

    'state.refused': 'No forecast yet',
    'state.noBasis': 'Not enough basis',
    'state.noSignal': 'No different from a 50/50 guess',
    'state.noBandNote':
        'How much the results vary has not been measured for this holding period, so there is no way to say how far from 50% the number must be to matter.',
    'state.weakValidationNote': (status: string) =>
        `The system is at “${status}”, so there is not enough basis to trust this number.`,
    'state.noSignalNote': (band: string) =>
        `The number is within ±${band} points of 50%, so it is no different from a 50/50 guess.`,

    'forecast.column.absoluteHtml': 'Chance the<br>price rises',
    'forecast.column.marketHtml': 'Chance to beat<br>the market',
    'forecast.column.sectorHtml': 'Chance to beat<br>its sector',
    'forecast.within': 'Within',
    'forecast.unproven': 'Not yet shown to beat a 50/50 guess',
    'forecast.unmeasured': 'and not measured yet',
    'forecast.past': 'Measured',
    'forecast.measured.absolute': (said: string, within: string, real: string, n: string) =>
        `past times it said ${said} for ${within}, the price really rose ${real} of the time (${n} times)`,
    'forecast.measured.market': (said: string, within: string, real: string, n: string) =>
        `past times it said ${said} for ${within}, the asset really beat the market ${real} of the time (${n} times)`,
    'forecast.measured.sector': (said: string, within: string, real: string, n: string) =>
        `past times it said ${said} for ${within}, the asset really beat its sector ${real} of the time (${n} times)`,
    'forecast.refused': (reasons: string) => `“–” means no forecast: ${reasons}.`,
    'forecast.because': (reason: string) => `Because ${reason}.`,
    'forecast.leanUp.absolute': 'Leans towards up',
    'forecast.leanUp.market': 'Leans towards beating the market',
    'forecast.leanUp.sector': 'Leans towards beating the sector',
    'forecast.leanUp.unknown': 'Leans above 50/50 (compared with what is unclear)',
    'forecast.leanNotUp.absolute': 'Leans towards not up',
    'forecast.leanNotUp.market': 'Leans towards trailing the market',
    'forecast.leanNotUp.sector': 'Leans towards trailing the sector',
    'forecast.leanNotUp.unknown': 'Leans below 50/50 (compared with what is unclear)',
    'forecast.trial': 'Experimental',
    'forecast.empty': 'There is no forecast for this asset yet.',

    'reliability.conclusion.signal':
        'This number is clearly different from a 50/50 guess. It can still be wrong; it is not a certainty.',
    'reliability.conclusion.no-signal': 'This number is still too close to 50/50 to mean anything.',
    'reliability.preliminary':
        'So far only checked against past data, not yet confirmed by forecasts made before the outcome was known.',

    'evidence.shortWarning': 'This evidence is not about this asset',

    'probability.noForecast': 'No forecast yet',
    'probability.noForecastTitle': 'This asset has no absolute-target forecast row yet',
    'probability.unknownTarget': 'Unknown target',

    'table.watchAsset': (symbol: string) => `Watch ${symbol}`,
    'table.unwatchAsset': (symbol: string) => `Stop watching ${symbol}`,

    'load.stocks': 'Loading data…',
    'load.failedData': 'Could not load the data.',
    'load.failedListHtml':
        'Could not load the list. <button type="button" class="chip" id="retry-stocks">Try again</button>',
    'workspace.savedOnDevice': 'This list is stored on this device.',
    'workspace.watchlistEmpty':
        'Nothing on the watchlist yet. Tap the star beside a stock to save it.',
    'workspace.noMatch': 'No asset matches the filter.',
    'workspace.watchlistFull': 'The watchlist holds at most 100 assets.',
    'workspace.watchlistAdded': (symbol: string) => `Added ${symbol} to the watchlist.`,
    'workspace.watchlistRemoved': (symbol: string) => `Removed ${symbol} from the watchlist.`,
    'workspace.watchlistNotSaved':
        'The browser would not store it; this choice lasts only for this session.',

    'symbol.facts': (symbol: string) => `${symbol} figures`,
    'symbol.change': 'Change',
    'symbol.value': 'Value',
    'symbol.volume': 'Volume',
    'symbol.foreign': 'Net foreign',
    'symbol.foreignShort': 'Net foreign',
    'symbol.foreignOn': (label: string, date: string) => `${label} (${date})`,
    'symbol.foreignNote': 'Foreign buying minus selling, matched orders only',
    'symbol.year': '52 weeks',
    'symbol.upWeek': 'Up within 1 week',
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
    'asset.forecastNotReady': 'No forecast for this symbol yet.',
    'asset.forecastUnavailable': 'Could not load the forecast.',
    'asset.notReadyExplanation':
        'Forecasts are computed after each session, for symbols with enough data. Missing data is left blank, never replaced with an assumed number.',
    'asset.noForecast': 'No forecast for this symbol.',
    'asset.needsRecentPrice': 'A forecast needs a price from the latest session.',
    'asset.noPrice': 'This symbol has no price data.',
    'asset.stoppedTrading': (date: string) =>
        `Latest price: ${date}. This symbol has not traded recently.`,
    'asset.staleForecast': (session: string) =>
        `This forecast is stale: data runs through ${session}. It is not based on today's price.`,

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
    'board.code': 'Code',
    'board.ref': 'Reference',
    'board.price': 'Price',
    'board.change': '+/−',
    'board.pct': '%',
    'board.volume': 'Volume',
    'board.spark': '8 sessions',
    'board.forecast': 'Price up · 1 week',
    'board.unit': 'Price: thousand VND',
    'watchBoard.empty':
        'You are not watching anything yet. Press “Watch” on a stock’s page to add it here.',
    'watchBoard.noData': 'No price data for the assets you are watching.',

    'home.nextWeek': 'Next week',
    'home.chanceUp': 'chance of a rise',
    'home.staleWarning': (date: string, days: number) =>
        `Prices only run to ${date}, more than ${days} days old. The board below is not today's prices.`,
    'home.boardHeading': 'Price board',
    'home.boardCaption':
        'Stocks: latest session price in thousand VND, change against the reference, volume and the chance of a rise within 1 week',
    'board.name': 'Company',
    'board.burst': 'Volume at least twice the average of the previous 20 sessions',
    'breadth.heading': 'Market breadth',
    'breadth.scope': (exchanges: number, date: string) =>
        `${exchanges} ${exchanges === 1 ? 'exchange' : 'exchanges'} · ${date}`,
    'breadth.up': 'Up',
    'breadth.unchanged': 'Unchanged',
    'breadth.down': 'Down',
    'breadth.bar': (up: number, same: number, down: number) =>
        `${up} up, ${same} unchanged, ${down} down`,
    'breadth.empty': 'No session data yet',
    'movers.heading': 'Biggest moves',
    'movers.exchange': 'Choose an exchange',
    'movers.gainers': (exchange: string) => `Top gainers · ${exchange}`,
    'movers.losers': (exchange: string) => `Top losers · ${exchange}`,

    // ── Indicator library (`/library`, `/indicator/[slug]`) ────────────────────────────────
    'shell.library': 'Library',
};
