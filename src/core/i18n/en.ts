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
    'nav.mainNavigation': 'Main navigation',
    'nav.brandHome': (app: string) => `${app} — Overview`,

    'shell.market': 'Market',
    'shell.watchlist': 'Watchlist',
    'shell.method': (app: string) => `How ${app} forecasts`,
    'shell.dataThrough': 'Data through',

    'search.placeholder': 'Search ticker or company name…',
    'search.labelStock': 'Search stocks',

    'theme.toggleLabel': 'Switch between light and dark theme',

    'common.notAdvice': 'Research information, not investment advice.',
    'common.notAvailable': 'not available',
    'common.emptyValue': '—',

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
    'home.statRefreshedAt': 'Counts as of',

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
    'load.sourceHealth': 'Could not read the source route health',
    'load.generic': 'Could not read',

    // ── Bổ sung cho trang chủ và bảng cổ phiếu ─────────────────────────────────────────────
    'home.noscriptNote':
        'Enable JavaScript to switch the exchange of the gainers and losers, load more stocks and save a watchlist. Search still works without it.',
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
    'admin.sources.title': 'Data sources',
    'admin.sources.intro':
        'Priority decides which source is asked first for the same capability. The rate limit is <strong>per host</strong>, not per job — ADR-029: one source blocked the whole IP after about 180 symbols because the limit was set too high. Change these values with a migration, not from this page.',
    'admin.sources.empty': 'No data source has been declared yet.',
    'admin.sources.caption':
        'Data sources: priority, code, name, status, rate limit and licence note',
    'admin.sources.priority': 'Priority',
    'admin.sources.code': 'Code',
    'admin.sources.name': 'Name',
    'admin.sources.status': 'Status',
    'admin.sources.rateLimit': 'Rate limit',
    'admin.sources.licence': 'Licence',
    'admin.sources.enabled': 'In use',
    'admin.sources.disabled': 'Disabled',
    'admin.sources.perMinute': (n: number) => `${n}/min`,
    'admin.sources.derivedSource': 'derived / internal source',
    'admin.sources.adjustedReads': 'Serves adjusted prices',
    'admin.sources.adjustedReadsOn': (code: string) => `Stop ${code} serving adjusted prices`,
    'admin.sources.adjustedReadsOff': (code: string) => `Let ${code} serve adjusted prices`,
    'admin.sources.adjustedReadsSaved': (code: string, on: boolean) =>
        `${code}: serving adjusted prices is now ${on ? 'on' : 'off'}.`,
    'admin.sources.adjustedConfirm': (code: string, on: boolean) =>
        `Turn ${on ? 'on' : 'off'} adjusted-price serving for ${code}? This changes which sources every adjusted price read and the canonical rebuild use.`,
    'admin.sources.adjustedConfirmYes': 'Confirm',
    'admin.sources.adjustedConfirmNo': 'Cancel',
    'admin.sources.adjustedReadsInvalid': 'The adjusted-prices change request is not valid.',
    'admin.users': 'Accounts',
    'admin.users.title': 'Admin accounts',
    'admin.users.intro':
        'The <strong>admin</strong> role reads and writes every admin route; <strong>viewer</strong> can sign in but is blocked on every admin route. A new role takes effect at the account’s next token refresh.',
    'admin.users.empty': 'No account yet.',
    'admin.users.caption': 'Admin accounts: email, name, status and role',
    'admin.users.email': 'Email',
    'admin.users.name': 'Display name',
    'admin.users.status': 'Status',
    'admin.users.active': 'Active',
    'admin.users.inactive': 'Locked',
    'admin.users.role': 'Role',
    'admin.users.roleFor': (email: string) => `Role of ${email}`,
    'admin.users.role.admin': 'Admin',
    'admin.users.role.viewer': 'Viewer',
    'admin.users.save': 'Save',
    'admin.users.selfLocked': 'You cannot change your own role.',
    'admin.users.saved': (email: string, role: string) => `${email}: role changed to ${role}.`,
    'admin.users.invalid': 'The role or the account is not valid.',
    'admin.sources.routesHeading': 'Source routes per capability, and their health',
    'admin.sources.routesIntro':
        'Each row is one (source, capability) pair. For the same capability, the lower order is asked first; while its circuit is open, the system moves to the next row.',
    'admin.sources.routesEmpty': 'No source route has been declared yet.',
    'admin.sources.routesCaption':
        'Source routes: capability, order, source, state, consecutive failures, when the circuit closes again, last success and last error',
    'admin.sources.capability': 'Capability',
    'admin.sources.order': 'Order',
    'admin.sources.failures': 'Consecutive failures',
    'admin.sources.openUntil': 'Circuit open until',
    'admin.sources.lastSuccess': 'Last success',
    'admin.sources.lastError': 'Last error',
    'admin.sources.never': 'never',
    'admin.sources.singleSource': 'Single source',
    'admin.sources.routeState.sourceDisabled': 'Source disabled',
    'admin.sources.routeState.disabled': 'Disabled',
    'admin.sources.routeState.open': 'Circuit open',
    'admin.sources.routeState.failing': 'Failing',
    'admin.sources.routeState.ok': 'Healthy',
    'admin.sources.routeState.untried': 'Not tried yet',

    // ── Admin · monitor ────────────────────────────────────────────────────────────────────
    'admin.monitor': 'Monitor',
    'admin.monitor.title': 'Data monitor',
    'admin.monitor.intro':
        'Read-only views of the data pipeline: whether each source delivered on a date, whether two sources agree, and which articles were archived. Nothing here changes data.',
    'admin.monitor.date': 'Date',
    'admin.monitor.apply': 'Apply',
    'admin.monitor.allChecks': 'All checks',
    'admin.monitor.check': 'Check',
    'admin.monitor.ticker': 'Ticker',
    'admin.monitor.limit': 'Rows',
    'admin.monitor.noDate': 'No data yet',
    'admin.monitor.coverage.heading': 'Coverage',
    'admin.monitor.coverage.intro':
        'One row per source and capability on the date. Missing means a route that usually delivers wrote nothing; low means fewer rows than usual.',
    'admin.monitor.coverage.empty': 'No coverage row for this date.',
    'admin.monitor.coverage.caption':
        'Coverage: source, capability, rows written, targets attempted, targets failed, expected minimum and status',
    'admin.monitor.coverage.source': 'Source',
    'admin.monitor.coverage.capability': 'Capability',
    'admin.monitor.coverage.rows': 'Rows written',
    'admin.monitor.coverage.attempted': 'Targets tried',
    'admin.monitor.coverage.failed': 'Targets failed',
    'admin.monitor.coverage.expected': 'Expected at least',
    'admin.monitor.coverage.status': 'Status',
    'admin.monitor.coverage.status.OK': 'OK',
    'admin.monitor.coverage.status.LOW': 'Low',
    'admin.monitor.coverage.status.MISSING': 'Missing',
    'admin.monitor.recon.heading': 'Cross-source reconciliation',
    'admin.monitor.recon.intro':
        'The same quantity from two sources, session by session. Disagreements come first; a missing side is recorded but never alerted. The list shows at most 200 rows.',
    'admin.monitor.recon.empty': 'No reconciliation row for this date.',
    'admin.monitor.recon.caption':
        'Reconciliation: symbol, check, left and right source and value, difference and status',
    'admin.monitor.recon.symbol': 'Symbol',
    'admin.monitor.recon.left': 'Left',
    'admin.monitor.recon.right': 'Right',
    'admin.monitor.recon.diff': 'Difference',
    'admin.monitor.recon.status': 'Status',
    'admin.monitor.recon.counts': 'Status counts on this date',
    'admin.monitor.recon.status.AGREE': 'Agree',
    'admin.monitor.recon.status.DISAGREE': 'Disagree',
    'admin.monitor.recon.status.MISSING_LEFT': 'Left missing',
    'admin.monitor.recon.status.MISSING_RIGHT': 'Right missing',
    'admin.monitor.recon.check.RAW_CLOSE': 'Raw close',
    'admin.monitor.recon.check.ADJ_RETURN': 'Adjusted return',
    'admin.monitor.recon.check.MATCHED_VOLUME': 'Matched volume',
    'admin.monitor.recon.check.FOREIGN_NET_VALUE': 'Foreign net value',
    'admin.monitor.news.heading': 'News archive',
    'admin.monitor.news.intro':
        'Newest archived articles with every source that served them. Tickers are what the sources hinted, for display only.',
    'admin.monitor.news.empty': 'No archived article matches.',
    'admin.monitor.news.caption':
        'News: first seen, title, published time, first source, sightings and tickers',
    'admin.monitor.news.firstSeen': 'First seen (UTC)',
    'admin.monitor.news.title': 'Title',
    'admin.monitor.news.published': 'Published',
    'admin.monitor.news.dateOnly': 'date only',
    'admin.monitor.news.firstSource': 'First source',
    'admin.monitor.news.sightings': 'Sightings',
    'admin.monitor.news.tickers': 'Tickers',
    'load.coverage': 'Could not read coverage',
    'load.reconciliation': 'Could not read reconciliation',
    'load.news': 'Could not read the news archive',

    'admin.jobs.enqueueHeading': 'Enqueue a job by hand',
    'admin.jobs.jobType': 'Job type',
    'admin.jobs.enqueue': 'Add to the queue',
    'admin.jobs.enqueueNote':
        'Clicking twice within the same minute creates one job — the deduplication key includes the current minute. Jobs run asynchronously; reload the page to see the status.',
    'admin.jobs.recentHeading': 'Recent job runs',
    'admin.jobs.runCount': (n: number) => `${n} runs`,
    'admin.jobs.invalidType': (jobType: string) => `Not a valid job type: ${jobType}`,
    'admin.jobs.enqueued': (id: number, jobType: string) => `Enqueued job #${id} · ${jobType}`,
    'admin.jobs.alreadyEnqueued': (jobType: string) =>
        `${jobType} was already enqueued this minute; nothing further was created.`,
    'admin.alerts.heading': 'Unhandled alerts',
    'admin.alerts.totalSevere': (n: number) => `${n} at WARNING or above`,
    'admin.alerts.rowCount': (n: number) => `${n} rows`,
    'admin.alerts.infoHidden': (n: number) => ` · ${n} at INFO, not shown here`,
    'admin.alerts.noneWaiting': 'Nothing at WARNING or above is waiting.',
    'admin.alerts.infoRemaining': (n: number) => ` ${n} rows remain at INFO.`,
    'admin.alerts.noneSelected': 'No alert was selected.',
    'admin.alerts.acknowledged': (n: number) => `Acknowledged ${n} alerts.`,
    'admin.alerts.nothingChanged': 'No row changed — these alerts were already acknowledged.',
    'admin.alerts.acknowledge': 'Seen',
    'admin.alerts.acknowledgeGroup': (code: string) => `Seen all ${code}`,
    'admin.alerts.ofJob': (id: number) => ` from job #${id}`,
    'admin.jobRun': (id: number) => `job #${id}`,

    'jobType.INGEST_UNIVERSE': 'Sync the list of listed symbols',
    'jobType.INGEST_PRICE': 'Load OHLCV prices (batched by day)',
    'jobType.INGEST_CORPORATE_ACTIONS': 'Load corporate actions',
    'jobType.INGEST_INDUSTRY': 'Sync sector classification',
    'jobType.INGEST_FOREIGN_TRADING': 'Load foreign investor trading',
    'jobType.INGEST_PROP_TRADING': 'Load proprietary trading',
    'jobType.BUILD_CANONICAL_PRICES': 'Build canonical daily prices',
    'jobType.RECONCILE_SOURCES': 'Reconcile data sources',
    'jobType.CHECK_COVERAGE': 'Check ingestion coverage',
    'jobType.INGEST_NEWS_FEEDS': 'Load news from RSS feeds',
    'jobType.INGEST_COMPANY_NEWS': 'Load company news and filings',
    'jobType.INGEST_DRIVERS':
        'Load foreign driver closes (S&P 500, VIX, VNM ETF, US 10-year yield)',
    'jobType.SNAPSHOT_DRIVERS':
        'Snapshot Asian indices and US futures at 08:40 (KOSPI, Nikkei, HSI, ES, NQ)',
    'jobType.REBUILD_CALENDAR': 'Rebuild the session calendar from price data',
    'jobType.BUILD_SECTOR_INDEX': 'Build sector indices (equal weighted)',
    'jobType.COMPUTE_FEATURE': 'Compute features and write the gold tables',
    'jobType.COMPUTE_FORECAST': 'Run forecasts across every engine × horizon',
    'jobType.EVALUATE_FORECAST': 'Score matured forecasts against what happened',
    'jobType.RUN_VALIDATION': 'Aggregate Brier / skill per model version',
    'jobType.ARCHIVE_RAW_PAYLOADS':
        'Archive raw payload months older than 90 days to files and drop them',

    'jobStatus.PENDING': 'Pending',
    'jobStatus.RUNNING': 'Running',
    'jobStatus.SUCCEEDED': 'Succeeded',
    'jobStatus.FAILED': 'Failed',
    'jobStatus.CANCELLED': 'Cancelled',

    'jobWarning.failed': (n: number) => `${n} symbols failed`,
    'jobWarning.empty': (n: number) => `${n} symbols came back empty`,
    'jobWarning.skipped': (n: number) => `${n} symbols skipped`,
    'jobWarning.allAbstained': (n: number) => `${n} forecasts abstained, 0 issued`,

    'jobTable.empty': 'No job has run yet.',
    'jobTable.caption':
        'Recent job runs: job type, status, when it was requested, how long it ran and the result',
    'jobTable.jobType': 'Job type',
    'jobTable.status': 'Status',
    'jobTable.requestedAt': 'Requested',
    'jobTable.duration': 'Duration',
    'jobTable.result': 'Result',
    'jobTable.attempts': (n: number) => `·${n} attempts`,

    'admin.validation.intro1':
        'Positive skill means the model beats the climatological forecast (the historical rate of going up); negative skill means it is <strong class="text-[var(--color-notup)]">worse</strong> than climatology. This number decides which model reaches the user-facing page, so it is shown even when it is bad.',
    'admin.validation.intro2':
        '<strong class="text-[var(--color-ink)]">Read the confidence interval first, the skill second.</strong> A model is only marked <code class="text-xs">VALIDATED_EXPLORATORY</code> when the <strong>lower bound</strong> of the interval is positive — not when the point estimate is. An interval containing 0 means it is indistinguishable from climatology, however positive the skill looks.',
    'admin.validation.intro3':
        'The interval is computed on the <strong>paired</strong> Brier difference against the baseline, and the denominator is the <strong>number of independent decision points</strong> <code class="text-xs">S/h</code> — not the number of forecasts. Two reasons compound: horizon-<code class="text-xs">h</code> labels overlap in time, and hundreds of symbols forecast at the <em>same decision point</em> share one market shock, so they are not hundreds of independent observations. Adding symbols to one decision point therefore <strong>does not raise the denominator</strong>; only adding decision points does.',
    'admin.validation.intro4':
        '<code class="text-xs">S</code> takes the <strong>smaller</strong> of the number of decision points and the number of data sessions. Neither is an upper bound: one decision point can produce several sessions when illiquid symbols end on different days, and one session can serve several decision points around a holiday — on the current data, 70 groups lean each way.',
    'admin.validation.intro5':
        'The interval uses the <code class="text-xs">t</code> distribution with <code class="text-xs">S/h − 1</code> degrees of freedom. At <code class="text-xs">S/h = 1</code> the system issues <strong>no interval at all</strong>: a single independent block cannot carry a claim.',
    'admin.validation.intro6':
        'The interval <strong>may</strong> be widened for the number of configurations tried (Holm) — the more you try, the stronger the evidence has to be. But widening does <em>not</em> apply to every row: a configuration that is <strong>no better than the baseline</strong> claims nothing, so it spends no shot and its interval stays as measured. The <strong>Widened</strong> column below says, row by row, whether it actually was.',
    'admin.validation.byFamily': 'By model family',
    'admin.validation.noFamilyRuns': 'No validation run could be matched to a model version yet.',
    'admin.validation.familyCaption':
        'Skill by model family: mean skill, worst skill, number of validation runs and horizons',
    'admin.validation.family': 'Model family',
    'admin.validation.meanSkill': 'Mean skill',
    'admin.validation.worstSkill': 'Worst skill',
    'admin.validation.runCount': 'Validation runs',
    'admin.validation.rawN': 'raw n',
    'admin.validation.rawNHelpFamily':
        'Total raw forecasts, before pairing with the baseline. NOT a measure of evidence: summing only makes it larger than the truth. The real denominator is the next column.',
    'admin.validation.independentMax': 'Independent points (max)',
    'admin.validation.independentMaxHelp':
        'Independent decision points of the LARGEST run in the family, not the sum. The denominator belongs to each run; summing counts the same session several times, and no confidence interval has that denominator.',
    'admin.validation.horizon': 'Horizon',
    'admin.validation.notMeasured': 'not measured',
    'admin.validation.someNotMeasured': (n: number) => ` (${n} not measured)`,
    'admin.validation.someRunsNotMeasured': ' (some runs not measured)',
    'admin.validation.eachRun': 'Individual validation runs',
    'admin.validation.rowCount': (n: number) => `${n} rows`,
    'admin.validation.noRuns': 'No validation run yet.',
    'admin.validation.runCaption':
        'Individual validation runs: model, horizon, period, raw forecast count and independent decision points, configurations tried, Brier, and skill with a 95% confidence interval corrected for multiple testing',
    'admin.validation.model': 'Model',
    'admin.validation.period': 'Period',
    'admin.validation.rawNHelpRun':
        'RAW scored forecasts, before pairing. NOT evidence: a whole basket of symbols at one decision point shares a single market shock. Used only for the NOT_VALIDATED threshold.',
    'admin.validation.independent': 'Independent points',
    'admin.validation.independentHelp':
        "Independent decision points (S/h) — the TRUE denominator of the confidence interval. S is the smaller of the number of decision points and the number of data sessions, because neither is an upper bound. This is the number that answers 'how much evidence is there'.",
    'admin.validation.trials': 'Tried',
    'admin.validation.trialsHelp':
        'Configurations tried within the same hypothesis family. The confidence interval is widened by this number (Holm correction).',
    'admin.validation.brier': 'Brier',
    'admin.validation.skill': 'Skill',
    'admin.validation.confidenceInterval': '95% confidence interval',
    'admin.validation.logLoss': 'Log loss',
    'admin.validation.accuracy': 'Accuracy',
    'admin.validation.inferredSector': 'Inferred sector',
    'admin.validation.status': 'Status',
    'admin.validation.widened': 'widened',
    'admin.validation.widenedHelp':
        'The confidence interval on this row HAS been widened for the number of configurations tried.',
    'admin.validation.containsZero': ' · contains 0',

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
    'auth.signIn': 'Sign in',
    'auth.email': 'Email',
    'auth.password': 'Password',
    'auth.bothRequired': 'Enter both an email and a password.',
    'auth.adminAreaNote': 'Operations area: job status, alerts, validation results.',

    'horizon.1': 'Next session',
    'horizon.5': '1 week',
    'horizon.21': '1 month',
    'horizon.63': '1 quarter',
    'horizon.252': '1 year',
    'horizon.sessions': (n: number) => `${n} sessions`,
    'horizon.labelled': (label: string, n: number) => `${label} (${n} sessions)`,

    'validation.NOT_VALIDATED': 'Not validated',
    'validation.BASELINE_ONLY': 'No better than baseline',
    'validation.VALIDATED_EXPLORATORY': 'Exploratory validation',
    'validation.VALIDATED_PROSPECTIVE': 'Validated',
    'validation.DEGRADED': 'Calibration has drifted',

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

    'level.MARKET': 'Market',
    'level.SECTOR': 'Sector',
    'level.STOCK': 'Stock',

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
        'Verified: this number is clearly different from a 50/50 guess. It can still be wrong; it is not a certainty.',
    'reliability.conclusion.no-signal':
        'Verified, but this number is still too close to 50/50 to mean anything.',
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

    'evidence.label': 'Measured evidence',
    'evidence.heading': 'Evidence',
    'evidence.headingThisHorizon': 'Evidence for this horizon',
    'evidence.none':
        'No evidence has been measured for this horizon yet. Nothing measured, nothing claimed - no number here is carried over from another horizon.',
    'evidence.inPopulation': 'This asset <strong>is</strong> in the measured population.',
    'evidence.outOfPopulation':
        '<strong>This evidence is not about this asset.</strong> The measured population <strong>does not include</strong> it, so every number below belongs to a different group.',
    'evidence.scope': (count: number, level: string, from: string, to: string, period: string) =>
        `Measured over <strong>${count}</strong> assets (${level} level), from <strong>${from}</strong> to <strong>${to}</strong>, period <strong>${period}</strong>.`,
    'evidence.brierSkill': 'Brier skill',
    'evidence.ciNote': (low: string, high: string, trials: number) =>
        `(confidence interval ${low}% … ${high}%, widened for ${trials} configurations tried)`,
    'evidence.independentSessions': 'Independent observations',
    'evidence.isTheEvidence': '— this is the amount of evidence',
    'evidence.scoredCount': 'Scored forecasts',
    'evidence.scoredNotEvidence':
        '— scored forecasts overlap along the horizon, so this is <strong>not</strong> the amount of evidence',
    'evidence.summary': (sessions: string, assets: number, from: string, to: string) =>
        `${sessions} independent observations · ${assets} assets, ${from} → ${to}`,
    'evidence.binNoScores': 'no scored forecasts',
    'evidence.binNoRate': (n: number) => `${n} scored, but no measurable rate`,
    'evidence.binRate': (n: number, rate: string) => `${n} scored, actually went up ${rate}%`,
    'evidence.notMeasured': 'Not measured',
    'evidence.shortWarning': 'This evidence is not about this asset',
    'evidence.curveAria': (filled: number, total: number) =>
        `Calibration curve: what the model said, against how often the price actually went up. ${filled} of ${total} bins have data.`,
    'evidence.curveCaptionTail': 'bins have data; empty bins are left empty, not joined up.',
    'evidence.curveCaptionHead': 'The diagonal is perfect calibration.',

    'probability.up': 'Up',
    'probability.modelSays': 'The model returned:',
    'probability.dataThrough': (session: string) => `Data through ${session}`,
    'probability.stale': 'The data is stale',
    'probability.model': (version: string) => `Model: ${version}`,
    'probability.targetSession': (session: string) => `Target session: ${session}`,
    'probability.notDetermined': 'Not yet determined',
    'probability.seeAllHorizons': 'See all 5 horizons ↗',
    'probability.noAbsoluteForHorizon': 'No absolute-target forecast for this horizon yet.',
    'probability.noResultForHorizon': 'No result for this horizon yet.',
    'probability.noForecast': 'No forecast yet',
    'probability.noForecastTitle': 'This asset has no absolute-target forecast row yet',
    'probability.unknownTarget': 'Unknown target',

    'relative.sectionLabel': 'Against the market or the sector',
    'relative.heading': 'Against the benchmark',
    'relative.note':
        'Supplementary. It does not say whether the price rises or falls, only whether it beats the benchmark.',

    'model.noteValidated': 'Prospectively validated; error remains.',
    'model.noteBaselineOnly': 'The model is no better than the historical rate of going up.',
    'model.noteUnvalidated':
        'There is no trustworthy prospective validation yet. A probability is not a degree of certainty.',

    'table.noPrice': 'No price yet',
    'table.noForecast': 'No forecast yet',
    'table.notEnoughResults': 'Not enough results yet',
    'table.staleForecast': (session: string) => `Stale forecast · ${session}`,
    'table.stalePrice': 'The price is stale',
    'table.watchAsset': (symbol: string) => `Watch ${symbol}`,
    'table.unwatchAsset': (symbol: string) => `Stop watching ${symbol}`,

    'load.stocks': 'Loading data…',
    'load.chart': 'Loading the chart…',
    'load.prices': 'Loading price data…',
    'load.priceShort': 'Loading prices…',
    'load.forecast': 'Loading the forecast…',
    'load.failedData': 'Could not load the data.',
    'load.failedPrices': 'Could not load prices.',
    'load.failedForecast': 'Could not load the forecast.',
    'load.failedListHtml':
        'Could not load the list. <button type="button" class="retry-button" id="retry-stocks">Try again</button>',
    'load.pickRangeAgain': 'Pick the session range again to retry.',
    'workspace.savedOnDevice': 'This list is stored on this device.',
    'workspace.watchlistEmpty':
        'Nothing on the watchlist yet. Tap the star beside a stock to save it.',
    'workspace.noMatch': 'No asset matches the filter.',
    'workspace.indexPoints': 'Index points',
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

    'chart.needTwoSessions': 'Fewer than two sessions',
    'chart.needTwoSessionsLong': 'At least two price sessions are needed to draw a chart.',
    'chart.noPriceData': 'No price data yet',
    'chart.sessionNote': (date: string) => `Session ${date} · Adjusted price`,
    'chart.staleSuffix': ' · The data is stale',
    'chart.ariaLabel': (symbol: string) => `Adjusted closing price of ${symbol}`,
    'chart.title': (symbol: string) => `Price history of ${symbol}`,
    'chart.hoverHint': 'Hover or tap to read a single session.',
    'chart.pointLabel': (date: string, price: string, volume: string) =>
        `${date} · ${price} · Volume ${volume}`,

    'candles.heading': 'Price chart · daily',
    'candles.periods': 'Chart period',
    'candles.period.21': '1 month',
    'candles.period.63': '3 months',
    'candles.period.126': '6 months',
    'candles.period.252': '1 year',
    'candles.ariaLabel': (n: number, from: string, to: string, first: string, last: string) =>
        `Candlestick chart of ${n} sessions, from ${from} to ${to}; close from ${first} to ${last}.`,
    'candles.partialNote': (n: number) =>
        `Grey ticks: ${n} sessions lack the open, high and low in the source data.`,
    'priceBar.label': (symbol: string) => `${symbol} price information`,
    'priceBar.ref': 'Reference',
    'priceBar.ceil': 'Ceiling',
    'priceBar.floor': 'Floor',
    'priceBar.open': 'Open',
    'priceBar.high': 'High',
    'priceBar.low': 'Low',
    'priceBar.volume': 'Volume',
    'history.heading': 'Price history',
    'history.caption': 'Last 12 sessions, newest first',
    'history.date': 'Date',
    'history.close': 'Close',
    'stats.heading': '3-month statistics',
    'stats.change': 'Change',
    'stats.avgVolume': '20-session average volume',
    'stats.up': 'Sessions up',
    'stats.down': 'Sessions down',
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
    'watchBoard.empty': 'You are not watching anything yet. Press “Watch” above to add this asset.',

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

    'forecastTable.caption':
        'Probability per horizon and per forecast target (absolute price, against the market, against the sector), with the target session',
    'forecastTable.horizon': 'Horizon',
    'forecastTable.target': 'Target',
    'forecastTable.probability': 'Probability',
    'forecastTable.complement': 'Complement',
    'forecastTable.targetDate': 'Target session',
    'forecastTable.validationAndData': 'Validation / data',
    'forecastTable.evidence': 'Evidence (skill interval)',
    'forecastTable.noInfo': 'No information yet',
    'forecastTable.modelNumber': (value: string, headline: string) =>
        `Model returned: ${value} (${headline})`,
    'priceChart.heading': 'Market movement',
    'priceChart.subheading': 'Adjusted closing price & volume',
    'priceChart.sessionCountLabel': 'Sessions on the chart',
    'priceChart.adjustedClose': 'Adjusted closing price',
    'priceChart.sessionLine': (date: string, note: string) => `Session ${date} · ${note}`,
    'priceChart.ariaLabel': (symbol: string) => `Adjusted price history of ${symbol}`,
    'priceChart.title': (symbol: string) => `Adjusted closing price of ${symbol}`,
    'priceChart.footLeft': 'Adjusted price · comparing the two most recent sessions',
    'priceChart.footRight': '21S = 21 trading sessions',

    'probabilityPanel.heading': 'The probability lens',
    'probabilityPanel.methodLink': 'Learn how the probability is computed',
    'probabilityPanel.subheadingPrefix': 'Chance that the price goes up over',
    'probabilityPanel.horizonControl': 'Forecast horizon',
    'probabilityPanel.sessionsShort': 'sessions',
    'probabilityPanel.methodAndLimits': 'Understand the method & its limits',

    'meta.defaultDescription':
        'Research into the probability that the Vietnamese market, its sectors and its stocks go up - or do not.',
    'meta.ogImageAlt': 'MERIX — One perspective. Many probabilities.',

    'validationBanner.NOT_VALIDATED':
        'There are not yet enough scored forecasts to say whether this model is any good. The number below is a computed result, not a validated one.',
    'validationBanner.BASELINE_ONLY':
        'This model is NOT better than the baseline (the historical rate of going up). There is no basis for using it instead of the baseline.',
    'validationBanner.VALIDATED_EXPLORATORY':
        'Validated against historical data, but that same data was looked at many times during development. There is no prospective validation yet.',
    'validationBanner.VALIDATED_PROSPECTIVE':
        'Prospectively validated: the forecasts were issued before the outcome was known.',
    'validationBanner.DEGRADED':
        'The model’s calibration has drifted outside the acceptable range. The probability below may be systematically off.',

    'forecastTable.footnote':
        '<strong>"Not up" is the complement of "up"</strong>, so it includes a flat price. It is <strong>not</strong> the probability of a fall. The <strong>"Against the market"</strong> and <strong>"Against the sector"</strong> rows answer a different question (does it beat the benchmark) and <strong>say nothing about whether the price rises or falls</strong>; do not read them as a probability of going up. The target session is an estimate in business days; the exact date depends on holidays that are not yet known, and is recorded correctly once the forecast is scored.',
};
