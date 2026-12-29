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
    'shell.watchlist': 'Watchlist',
    'shell.method': (app: string) => `How ${app} forecasts`,
    'shell.dataThrough': 'Data through',
    'shell.chart': 'Chart',

    'theme.toggleLabel': 'Switch between light and dark theme',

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
    'error.HANDLE_RESERVED': 'This username is reserved.',
    'error.DISPLAY_NAME_INVALID': 'A display name needs 1–50 characters.',
    'error.EMAIL_INVALID': 'That email address is not valid.',
    'error.PASSWORD_TOO_SHORT': 'A password needs at least 10 characters.',
    'error.PASSWORD_TOO_LONG': 'A password can be at most 128 characters.',
    'error.PASSWORD_SAME_AS_IDENTITY': 'The password cannot be your email or username.',
    'error.PASSWORD_WRONG': 'The current password is wrong.',
    'error.TOKEN_INVALID': 'This link has expired or was already used. Ask for a new one.',
    'error.LAST_ACTIVE_ADMIN':
        'This is the last active administrator, so it cannot be locked or demoted.',
    'error.CANNOT_CHANGE_SELF': 'You cannot change your own role or lock yourself.',

    'account.signOutKept':
        'Some changes are not saved to your account yet. If you sign out, they stay on this device and are sent when you sign in here again.',
    'account.signOutAnyway': 'Sign out anyway',
    'account.signOutStay': 'Stay signed in',
    'account.changed':
        'You signed in, signed out or switched accounts in another tab. Reload the page before you continue.',
    'account.reload': 'Reload',
    'account.data.watchlists': 'Watchlists',
    'account.data.workspace': 'Chart layout',
    'account.data.chartTemplates': 'Chart templates',
    'account.data.drawingTemplates': 'Drawing templates',
    'account.data.drawingFavourites': 'Favourite drawing tools',
    'account.data.indicatorFavourites': 'Favourite indicators',
    'account.data.indicatorSets': 'Indicator sets',
    'account.data.shortcuts': 'Keyboard shortcuts',
    'account.data.assetChart': 'Chart settings on symbol pages',
    'account.data.drawings': (symbol: string) => `Drawings on ${symbol}`,
    'account.data.kept': 'Unsent changes from last time',
    'account.data.other': 'Other data',
    'account.data.more': (names: string, n: number) => `${names} and ${n} more`,

    'horizon.1': 'Next session',
    'horizon.5': '1 week',
    'horizon.21': '1 month',
    'horizon.63': '1 quarter',
    'horizon.252': '1 year',
    'horizon.sessions': (n: number) => `${n} ${n === 1 ? 'session' : 'sessions'}`,
    'horizon.labelled': (label: string, n: number) =>
        `${label} (${n} ${n === 1 ? 'session' : 'sessions'})`,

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

    'forecast.heading': (app: string) => `${app} forecast`,
    'forecast.caption':
        'Chances by holding period. The “Price up” column is about this asset’s own price; the “Beat …” columns compare it with the market or its sector and say nothing about whether the price rises or falls.',
    'forecast.holdingColumn': 'Holding',
    'forecast.column.absolute': 'Price up',
    'forecast.column.market': 'Beat the market',
    'forecast.column.sector': 'Beat the sector',
    'forecast.holding': (label: string) => `Holding ${label}`,
    'forecast.leanUp.absolute': 'Leans towards up',
    'forecast.leanUp.market': 'Leans towards beating the market',
    'forecast.leanUp.sector': 'Leans towards beating the sector',
    'forecast.leanUp.unknown': 'Leans above 50/50 (compared with what is unclear)',
    'forecast.leanNotUp.absolute': 'Leans towards not up',
    'forecast.leanNotUp.market': 'Leans towards trailing the market',
    'forecast.leanNotUp.sector': 'Leans towards trailing the sector',
    'forecast.leanNotUp.unknown': 'Leans below 50/50 (compared with what is unclear)',
    'forecast.often.absolute': (k: number) =>
        `In similar situations, the price goes up about ${k} times in 10.`,
    'forecast.often.market': (k: number) =>
        `In similar situations, this asset beats the market about ${k} times in 10.`,
    'forecast.often.sector': (k: number) =>
        `In similar situations, this asset beats its sector about ${k} times in 10.`,
    'forecast.often.unknown': (k: number) =>
        `About ${k} times in 10 in similar situations (it is unclear what this number measures).`,
    'forecast.because': (reason: string) => `Because ${reason}.`,
    'forecast.absoluteRefused': (reason: string) =>
        `No forecast for the price itself yet, because ${reason}.`,
    'forecast.absoluteMissing': 'No forecast for the price itself yet.',
    'forecast.trial': 'Experimental',
    'forecast.empty': 'There is no forecast for this asset yet.',

    'reliability.heading': 'Reliability',
    'reliability.level.signal': 'Verified',
    'reliability.level.no-signal': 'No different from 50/50',
    'reliability.level.no-basis': 'Experimental',
    'reliability.level.refused': 'None yet',
    'reliability.intro': 'Past times the system gave a similar level:',
    'reliability.said': 'System said',
    'reliability.happened': 'Actually happened',
    'reliability.cases': (n: string, assets: string) =>
        `(${n} times, across a group of ${assets} assets)`,
    'reliability.noCases': 'It has never given this level before.',
    'reliability.notMeasured':
        'Not measured. Nothing has been checked against reality for this row yet.',
    'reliability.conclusion.signal':
        'This number is clearly different from a 50/50 guess. It can still be wrong; it is not a certainty.',
    'reliability.conclusion.no-signal': 'This number is still too close to 50/50 to mean anything.',
    'reliability.preliminary':
        'So far only checked against past data, not yet confirmed by forecasts made before the outcome was known.',
    'reliability.conclusion.no-basis':
        'Not yet shown to beat a 50/50 guess. Treat it as reference only.',
    'reliability.conclusion.refused':
        'There is no forecast for this holding period, so there is nothing to check.',
    'reliability.tech.summary': 'Technical details',
    'reliability.tech.caption': 'Measurements for the selected row',
    'reliability.tech.skill': 'Score against a 50/50 guess (Brier skill)',
    'reliability.tech.ci': '95% range (CI)',
    'reliability.tech.scored': 'Forecasts scored',
    'reliability.tech.independent': 'Non-overlapping periods',
    'reliability.tech.period': 'Measurement period',
    'reliability.tech.dataThrough': 'Data through',
    'reliability.tech.targetDate': 'Target session',

    'evidence.binNoRate': (n: number) => `${n} scored, but no measurable rate`,
    'evidence.shortWarning': 'This evidence is not about this asset',

    'probability.noResultForHorizon': 'No result for this holding period yet.',
    'probability.noForecast': 'No forecast yet',
    'probability.noForecastTitle': 'This asset has no absolute-target forecast row yet',
    'probability.unknownTarget': 'Unknown target',

    'table.watchAsset': (symbol: string) => `Watch ${symbol}`,
    'table.unwatchAsset': (symbol: string) => `Stop watching ${symbol}`,

    'load.stocks': 'Loading data…',
    'load.priceShort': 'Loading prices…',
    'load.failedData': 'Could not load the data.',
    'load.failedPrices': 'Could not load prices.',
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
    'workspace.watching': '★ Watching',
    'workspace.watch': '☆ Watch',
    'workspace.watchAdded': 'Added to the watchlist.',
    'workspace.watchRemoved': 'Removed from the watchlist.',
    'workspace.watchNotSaved':
        'Could not store it in the browser; this choice lasts only for this session.',

    'chart.noPriceData': 'No price data yet',
    'chart.captionLoaded': (first: string, last: string) => `Price chart from ${first} to ${last}`,
    'chart.openFull': 'Open full chart',
    'chart.pageTitle': (s: string) => `${s} chart`,
    'chart.unknownSymbol': (s: string) => `No symbol ${s}`,
    'chart.openDefault': 'Open the VNINDEX chart',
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
    'chart.indicators': 'Indicators',
    'chart.volume': 'Volume',
    'chart.event.DIV': 'D',
    'chart.event.ISS': 'I',
    'priceBar.label': (symbol: string) => `${symbol} price information`,
    'priceBar.ref': 'Reference',
    'priceBar.ceil': 'Ceiling',
    'priceBar.floor': 'Floor',
    'priceBar.open': 'Open',
    'priceBar.high': 'High',
    'priceBar.low': 'Low',
    'priceBar.volume': 'Volume',
    'board.code': 'Code',
    'board.ref': 'Reference',
    'board.price': 'Price',
    'board.change': '+/−',
    'board.pct': '%',
    'board.volume': 'Volume',
    'board.spark': '8 sessions',
    'board.forecast': 'Price up · 1 week',
    'board.unit': 'Price: thousand VND',
    'watchBoard.heading': 'Watchlist board',
    'watchBoard.caption': 'The assets you watch, latest session prices',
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

    'theme.switchToDark': 'Switch to the dark theme',
    'theme.switchToLight': 'Switch to the light theme',

    // ── Indicator library (`/library`, `/indicator/[slug]`) ────────────────────────────────
    'shell.library': 'Library',
};
