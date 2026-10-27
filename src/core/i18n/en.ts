/**
 * Catalog tiếng Anh.
 *
 * Gõ kiểu là `Catalog` — hình dạng lấy từ `vi.ts`. Thiếu một khoá, thừa một khoá, hay một hàm
 * nhận sai tham số đều là lỗi lúc `astro check`. Đó là toàn bộ lý do `vi` là nguồn sự thật thay
 * vì hai file song song tự do.
 */
import type { Catalog } from './vi';

export const en: Catalog = {
    'nav.skipToContent': 'Skip to main content',
    'nav.navigation': 'Navigation',
    'nav.mainNavigation': 'Main navigation',
    'nav.openNavigation': 'Open navigation',
    'nav.overview': 'Overview',
    'nav.exploreMarket': 'Explore the market',
    'nav.sectorAnalysis': 'Sector analysis',
    'nav.watchlist': 'Watchlist',
    'nav.methodology': 'Methodology',
    'nav.administration': 'Administration',
    'nav.analysisWorkspace': 'Analysis workspace',
    'nav.analysisWorkspaceLabel': 'ANALYSIS WORKSPACE',
    'nav.researchLabel': 'RESEARCH',
    'nav.researchWorkspace': 'Research workspace',
    'nav.vietnamMarket': 'Vietnam market',
    'nav.personalWorkspace': 'Personal workspace',
    'nav.trackedOnThisDevice': 'Tracked on this device',
    'nav.brandHome': (app: string) => `${app} — Overview`,

    'search.placeholder': 'Search ticker or company name…',
    'search.labelStock': 'Search stocks',
    'search.submit': 'Search',

    'theme.toggleLabel': 'Switch between light and dark theme',
    'theme.toggleTitle': 'Switch light / dark theme',

    'promo.behindEveryProbability': 'Behind every probability',
    'promo.isAMethod': 'there is a method.',
    'promo.learnMore': 'Learn about the model, the data, and the limits of these results.',
    'promo.learnModel': 'Learn about the model',

    'common.notAdvice': 'Research information, not investment advice.',
    'common.notAvailable': 'not available',
    'common.emptyValue': '—',
    'common.tagline': 'Probability, with perspective.',

    'home.dataStale': 'Data is stale.',
    'home.dataStatus': 'Data status',
    'home.pricesThrough': (date: string) => `Prices through ${date}`,
    'home.assetsWithPrices': (count: string) => `${count} assets with prices`,
    'home.notRealtime': 'This is not a real-time quote board.',
    'home.calendarLag': (days: number) => `${days} calendar days behind.`,
    'home.statPriceRows': 'Price rows stored',
    'home.statWithProbability': 'Records with a probability',
    'home.statAbstained': 'Records with no forecast issued',
    'home.statCorporateActions': 'Corporate action coverage',

    'home.title': 'Overview',
    'home.metaDescription':
        'A quantitative research workspace for the Vietnam market: price action, probabilities ' +
        'by horizon, and validation status.',
    'home.eyebrow': 'VIETNAM MARKET · QUANTITATIVE RESEARCH',
    'home.headline': 'One perspective. Many probabilities.',
    'home.subhead': 'Read market movement through the lens of data.',
    'home.latestSession': 'Latest data session',
    'home.noneYet': 'Not yet',
    'home.notConnected': 'Not connected',

    'asset.forecastNotReady': 'No forecast for this symbol yet',
    'asset.symbolNotFound': 'Symbol not found',
    'asset.forecastUnavailable': 'Could not load the forecast',
    'asset.notReadyExplanation':
        'This symbol exists in the system. Forecasts are computed in batches; insufficient data ' +
        'is never replaced with an assumed probability.',

    'load.dataStatus': 'Could not read the data status',
    'load.marketIndices': 'Could not load market indices',
    'load.alerts': 'Could not read alerts',
    'load.jobs': 'Could not read the job list',
    'load.sources': 'Could not read the source list',
    'load.generic': 'Could not read',

    // ── Bổ sung cho trang chủ và bảng cổ phiếu ─────────────────────────────────────────────
    'home.noscriptNote':
        'You are viewing server-rendered data. Enable JavaScript to change the chart, the horizon, and to save a watchlist. You can still search assets and see every horizon on the detail page.',
    'home.marketIndices': 'Market indices',
    'home.indexLabel': 'Index',
    'home.noForecast': 'No forecast yet',
    'home.noPrice': 'No price yet',
    'home.stalePrice': 'Stale price',
    'home.staleData': 'Stale data',
    'home.allStocks': 'All stocks',
    'home.watching': 'Watching',
    'home.filterBySector': 'Filter by sector',
    'home.allSectors': 'All sectors',
    'home.noMatchingAssets': 'No assets match the filter.',
    'home.showMore': 'Show more',
    'home.watchlistNote': 'The watchlist is stored in this browser, up to 100 symbols.',
    'home.sectorPulse': 'Sector pulse',
    'home.sectorNote': 'Pick a sector to filter stocks. A probability is not investment advice.',
    'home.sectorLoadFailed': 'Could not load sector data',
    'home.exploreStocks': 'Explore stocks',
    'home.exploreStocksNote': 'Adjusted prices · probabilities from the equal_ensemble model',
    'table.watch': 'Watch',
    'table.asset': 'Asset',
    'table.priceVnd': 'Price / VND',
    'table.probUpShort': 'P(up)',
    'table.exchange': 'Exchange',
    'table.status': 'Status',
    'home.sessions': (n: number) => `${n} sessions`,
    'home.probUpOverHorizon': (n: number) => `P(up) · ${n} sessions`,
    'home.searchResultsFor': (q: string) => `Results for “${q}”`,
    'home.showingAssets': (n: number) => `Showing ${n} assets`,
    'home.tableCaption': (n: number) =>
        `Stocks, adjusted prices, probability of a rise over ${n} sessions, and validation status`,

    'admin.jobsAndAlerts': 'Jobs & alerts',
    'admin.modelValidation': 'Model validation',
    'admin.dataSources': 'Data sources',
    'admin.internal': 'Internal',
    'admin.signOut': 'Sign out',
    'admin.areaNav': 'Administration area',
    'admin.footerNote': 'Administration page. These numbers are operational state, not forecasts.',

    'asset.lookup': 'Lookup',
    'asset.breadcrumbNav': 'Breadcrumb',
    'asset.backToOverview': '← Market overview',
    'asset.noForecastYet': 'No forecast for this asset yet',
    'asset.details': 'Asset details',
    'asset.watch': '☆ Watch',
    'asset.basisHeading': 'What is this forecast based on?',
    'asset.decisionTime': 'Decision time',
    'asset.dataThrough': 'Data through session',
    'asset.model': 'Model',
    'asset.basisNote':
        'Decision time is the point at which the data was already available before computation. Data through session is the latest trading day used. “Not up” includes flat prices.',
    'asset.learnMethod': 'Learn the method and its limits ↗',
    'asset.metaDescription': (symbol: string) =>
        `Adjusted prices and probability of up / not up for ${symbol} across 5 trading horizons.`,
    'asset.subtitle': (level: string, exchange: string) => ` · ${level} · ${exchange}`,
    'asset.staleForecast': (session: string) =>
        `This forecast is stale: data runs through ${session}. It is not based on today's price.`,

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

    'auth.badCredentials': 'Incorrect email or password.',
};
