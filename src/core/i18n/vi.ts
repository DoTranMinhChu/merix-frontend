/**
 * Catalog tiếng Việt — **nguồn sự thật của khoá dịch** (ADR-035).
 *
 * Mọi locale khác được gõ kiểu theo file này (`Catalog = typeof vi`), nên thiếu một khoá ở `en`
 * là lỗi lúc `astro check`, không phải chuỗi rỗng lúc chạy.
 *
 * # Quy ước khoá
 *
 * `<vùng>.<thành phần>.<việc>`. Vùng là một trong: `nav`, `common`, `home`, `asset`, `forecast`,
 * `evidence`, `admin`, `error`. Không đặt khoá theo *chữ* ("khong_tim_thay") mà theo *chỗ dùng*
 * ("error.NOT_FOUND"), vì chữ đổi còn chỗ thì không.
 *
 * # Hàm thay cho chuỗi khi có tham số
 *
 * Một mục có thể là chuỗi, hoặc hàm nhận tham số có kiểu. Hàm tránh được `{0}`/`%s` — thứ mà
 * TypeScript không kiểm được — và cho phép mỗi ngôn ngữ tự chọn **thứ tự** của tham số trong câu.
 */
export const vi = {
    // ── Điều hướng và khung trang ──────────────────────────────────────────────────────────
    'nav.skipToContent': 'Bỏ qua, tới nội dung chính',
    'nav.mainNavigation': 'Điều hướng chính',
    'nav.brandHome': (app: string) => `${app} — Tổng quan`,

    // ── Thanh trên của trang công khai ─────────────────────────────────────────────────────
    'shell.market': 'Thị trường',
    'shell.watchlist': 'Danh mục theo dõi',
    'shell.method': (app: string) => `Cách ${app} dự báo`,
    'shell.dataThrough': 'Dữ liệu đến',

    // ── Tìm kiếm ───────────────────────────────────────────────────────────────────────────
    'search.placeholder': 'Tìm mã cổ phiếu, tên công ty…',
    'search.labelStock': 'Tìm cổ phiếu',

    // ── Giao diện ──────────────────────────────────────────────────────────────────────────
    'theme.toggleLabel': 'Chuyển giao diện sáng hoặc tối',

    // ── Chung ──────────────────────────────────────────────────────────────────────────────
    'common.notAdvice': 'Thông tin nghiên cứu, không phải tư vấn đầu tư.',
    'common.notAvailable': 'chưa có',
    'common.emptyValue': '—',

    // ── Trang chủ: tình trạng dữ liệu ──────────────────────────────────────────────────────
    'home.dataStale': 'Dữ liệu đã cũ.',
    'home.dataStatus': 'Tình trạng dữ liệu',
    'home.pricesThrough': (date: string) => `Giá tới ${date}`,
    'home.assetsWithPrices': (count: string) => `${count} tài sản có giá`,
    'home.notRealtime': 'Không phải bảng giá thời gian thực.',
    'home.calendarLag': (days: number) => `Trễ ${days} ngày lịch.`,
    'home.statPriceRows': 'Dòng giá đã lưu',
    'home.statWithProbability': 'Bản ghi có xác suất',
    'home.statAbstained': 'Bản ghi không phát dự báo',
    'home.statCorporateActions': 'Bao phủ sự kiện doanh nghiệp',
    'home.statRefreshedAt': 'Số liệu tính lúc',

    // ── Trang chủ: phần đầu ────────────────────────────────────────────────────────────────
    'home.title': 'Tổng quan',
    'home.metaDescription':
        'Không gian nghiên cứu định lượng thị trường Việt Nam: diễn biến giá, xác suất theo kỳ ' +
        'hạn và tình trạng kiểm chứng.',
    'home.eyebrow': 'THỊ TRƯỜNG VIỆT NAM · QUANTITATIVE RESEARCH',
    'home.headline': 'Một góc nhìn. Nhiều xác suất.',
    'home.subhead': 'Đọc chuyển động thị trường qua lăng kính dữ liệu.',
    'home.latestSession': 'Phiên dữ liệu gần nhất',
    'home.noneYet': 'Chưa có',
    'home.notConnected': 'Không kết nối',

    // ── Trang chi tiết mã ──────────────────────────────────────────────────────────────────
    'asset.forecastNotReady': 'Chưa có dự báo cho mã này',
    'asset.symbolNotFound': 'Không tìm thấy mã này',
    'asset.forecastUnavailable': 'Không lấy được dự báo',
    'asset.notReadyExplanation':
        'Mã này có trong hệ thống. Dự báo được tính theo lô; dữ liệu chưa đủ sẽ không được thay ' +
        'bằng một xác suất giả định.',

    // ── Lỗi tải dữ liệu ────────────────────────────────────────────────────────────────────
    'load.dataStatus': 'Không đọc được trạng thái dữ liệu',
    'load.marketIndices': 'Không tải được chỉ số thị trường',
    'load.alerts': 'Không đọc được cảnh báo',
    'load.jobs': 'Không đọc được danh sách job',
    'load.sources': 'Không đọc được danh sách nguồn',
    'load.sourceHealth': 'Không đọc được sức khoẻ tuyến nguồn',
    'load.generic': 'Không đọc được',

    // ── Bổ sung cho trang chủ và bảng cổ phiếu ─────────────────────────────────────────────
    'home.noscriptNote':
        'Bật JavaScript để đổi sàn của bảng tăng/giảm, xem thêm mã và lưu danh sách theo dõi. Không có JavaScript vẫn tìm được mã bằng ô tìm kiếm.',
    'home.marketIndices': 'Chỉ số thị trường',
    'home.indexLabel': 'Chỉ số',
    'home.noForecast': 'Chưa có dự báo',
    'home.noPrice': 'Chưa có giá',
    'home.stalePrice': 'Giá cũ',
    'home.staleData': 'Dữ liệu cũ',
    'home.allStocks': 'Tất cả cổ phiếu',
    'home.watching': 'Đang theo dõi',
    'home.filterBySector': 'Lọc theo ngành',
    'home.allSectors': 'Tất cả ngành',
    'home.noMatchingAssets': 'Không có tài sản khớp bộ lọc.',
    'home.showMore': 'Xem thêm',
    'home.watchlistNote': 'Danh sách theo dõi được lưu trên trình duyệt này, tối đa 100 mã.',
    'home.sectorPulse': 'Nhịp đập ngành',
    'home.sectorNote': 'Chọn ngành để lọc cổ phiếu. Xác suất không phải khuyến nghị đầu tư.',
    'home.sectorLoadFailed': 'Không tải được dữ liệu ngành',
    'home.exploreStocks': 'Khám phá cổ phiếu',
    'home.exploreStocksNote': 'Giá điều chỉnh · xác suất từ mô hình equal_ensemble',
    'table.watch': 'Theo dõi',
    'table.asset': 'Tài sản',
    'table.priceVnd': 'Giá / VND',
    'table.probUpShort': 'XS tăng',
    'table.exchange': 'Sàn',
    'table.status': 'Trạng thái',
    'home.sessions': (n: number) => `${n} phiên`,
    'home.probUpOverHorizon': (n: number) => `Xác suất tăng · ${n} phiên`,
    'home.searchResultsFor': (q: string) => `Kết quả cho “${q}”`,
    'home.showingAssets': (n: number) => `Hiển thị ${n} tài sản`,
    'home.tableCaption': (n: number) =>
        `Cổ phiếu, giá điều chỉnh, xác suất tăng sau ${n} phiên và trạng thái kiểm chứng`,
    // ── Khu vực quản trị ───────────────────────────────────────────────────────────────────
    'admin.jobsAndAlerts': 'Job & cảnh báo',
    'admin.modelValidation': 'Thẩm định mô hình',
    'admin.dataSources': 'Nguồn dữ liệu',
    'admin.internal': 'Nội bộ',
    'admin.signOut': 'Đăng xuất',
    'admin.areaNav': 'Khu vực quản trị',
    'admin.footerNote': 'Trang quản trị. Số liệu ở đây là trạng thái vận hành, không phải dự báo.',

    // ── Admin · nguồn dữ liệu ──────────────────────────────────────────────────────────────
    'admin.sources.title': 'Nguồn dữ liệu',
    'admin.sources.intro':
        'Thứ tự ưu tiên quyết định nguồn nào được hỏi trước cho cùng một năng lực. Giới hạn tốc độ là <strong>trên mỗi host</strong>, không phải trên mỗi job — ADR-029: một nguồn đã chặn toàn bộ IP sau khoảng 180 mã vì giới hạn đặt quá cao. Đổi các giá trị này bằng migration, không sửa trực tiếp từ trang này.',
    'admin.sources.empty': 'Chưa khai nguồn dữ liệu nào.',
    'admin.sources.caption':
        'Nguồn dữ liệu: thứ tự ưu tiên, mã, tên, trạng thái, giới hạn tốc độ và ghi chú giấy phép',
    'admin.sources.priority': 'Ưu tiên',
    'admin.sources.code': 'Mã',
    'admin.sources.name': 'Tên',
    'admin.sources.status': 'Trạng thái',
    'admin.sources.rateLimit': 'Giới hạn',
    'admin.sources.licence': 'Giấy phép',
    'admin.sources.enabled': 'Đang dùng',
    'admin.sources.disabled': 'Đã tắt',
    'admin.sources.perMinute': (n: number) => `${n}/phút`,
    'admin.sources.derivedSource': 'nguồn dẫn xuất / nội bộ',
    'admin.sources.adjustedReads': 'Phục vụ giá điều chỉnh',
    'admin.sources.adjustedReadsOn': (code: string) => `Tắt phục vụ giá điều chỉnh của ${code}`,
    'admin.sources.adjustedReadsOff': (code: string) => `Bật phục vụ giá điều chỉnh của ${code}`,
    'admin.sources.adjustedReadsSaved': (code: string, on: boolean) =>
        `${code}: ${on ? 'đã bật' : 'đã tắt'} phục vụ giá điều chỉnh.`,
    'admin.sources.adjustedConfirm': (code: string, on: boolean) =>
        `${on ? 'Bật' : 'Tắt'} phục vụ giá điều chỉnh của ${code}? Việc này đổi nguồn mà mọi lần đọc giá điều chỉnh và lần dựng lại giá chuẩn hoá sử dụng.`,
    'admin.sources.adjustedConfirmYes': 'Xác nhận',
    'admin.sources.adjustedConfirmNo': 'Huỷ',
    'admin.sources.adjustedReadsInvalid': 'Yêu cầu đổi cờ giá điều chỉnh không hợp lệ.',
    'admin.users': 'Tài khoản',
    'admin.users.title': 'Tài khoản quản trị',
    'admin.users.intro':
        'Vai trò <strong>admin</strong> được ghi và đọc mọi route quản trị; <strong>viewer</strong> đăng nhập được nhưng bị chặn ở mọi route quản trị. Vai trò mới có hiệu lực ở lần làm mới token kế tiếp của tài khoản đó.',
    'admin.users.empty': 'Chưa có tài khoản nào.',
    'admin.users.caption': 'Tài khoản quản trị: email, tên, trạng thái và vai trò',
    'admin.users.email': 'Email',
    'admin.users.name': 'Tên hiển thị',
    'admin.users.status': 'Trạng thái',
    'admin.users.active': 'Đang hoạt động',
    'admin.users.inactive': 'Đã khoá',
    'admin.users.role': 'Vai trò',
    'admin.users.roleFor': (email: string) => `Vai trò của ${email}`,
    'admin.users.role.admin': 'Quản trị',
    'admin.users.role.viewer': 'Chỉ xem',
    'admin.users.save': 'Lưu',
    'admin.users.selfLocked': 'Không tự đổi vai trò của chính mình.',
    'admin.users.saved': (email: string, role: string) => `${email}: vai trò đã đổi thành ${role}.`,
    'admin.users.invalid': 'Vai trò hoặc tài khoản không hợp lệ.',
    'admin.sources.routesHeading': 'Tuyến nguồn theo năng lực và sức khoẻ',
    'admin.sources.routesIntro':
        'Mỗi dòng là một cặp (nguồn, năng lực). Với cùng một năng lực, nguồn có thứ tự nhỏ hơn được hỏi trước; khi cầu dao của nó đang mở, hệ thống chuyển sang dòng kế tiếp.',
    'admin.sources.routesEmpty': 'Chưa có tuyến nguồn nào.',
    'admin.sources.routesCaption':
        'Tuyến nguồn: năng lực, thứ tự, nguồn, trạng thái, số lần thất bại liên tiếp, thời điểm cầu dao đóng lại, lần thành công gần nhất và lỗi gần nhất',
    'admin.sources.capability': 'Năng lực',
    'admin.sources.order': 'Thứ tự',
    'admin.sources.failures': 'Thất bại liên tiếp',
    'admin.sources.openUntil': 'Cầu dao mở đến',
    'admin.sources.lastSuccess': 'Thành công gần nhất',
    'admin.sources.lastError': 'Lỗi gần nhất',
    'admin.sources.never': 'chưa có',
    'admin.sources.singleSource': 'Chỉ một nguồn',
    'admin.sources.routeState.sourceDisabled': 'Nguồn đã tắt',
    'admin.sources.routeState.disabled': 'Đã tắt',
    'admin.sources.routeState.open': 'Cầu dao mở',
    'admin.sources.routeState.failing': 'Đang lỗi',
    'admin.sources.routeState.ok': 'Ổn',
    'admin.sources.routeState.untried': 'Chưa thử',

    // ── Admin · giám sát ───────────────────────────────────────────────────────────────────
    'admin.monitor': 'Giám sát',
    'admin.monitor.title': 'Giám sát dữ liệu',
    'admin.monitor.intro':
        'Các màn chỉ đọc của đường ống dữ liệu: mỗi nguồn có giao đủ trong ngày không, hai nguồn có khớp nhau không, và bài báo nào đã được lưu. Không thao tác nào ở đây làm đổi dữ liệu.',
    'admin.monitor.date': 'Ngày',
    'admin.monitor.apply': 'Áp dụng',
    'admin.monitor.allChecks': 'Mọi phép kiểm',
    'admin.monitor.check': 'Phép kiểm',
    'admin.monitor.ticker': 'Mã',
    'admin.monitor.limit': 'Số dòng',
    'admin.monitor.noDate': 'Chưa có dữ liệu',
    'admin.monitor.coverage.heading': 'Độ phủ',
    'admin.monitor.coverage.intro':
        'Mỗi dòng là một nguồn và một năng lực trong ngày. Thiếu nghĩa là tuyến thường có dữ liệu mà không ghi gì; thấp nghĩa là ít dòng hơn thường lệ.',
    'admin.monitor.coverage.empty': 'Ngày này chưa có dòng độ phủ nào.',
    'admin.monitor.coverage.caption':
        'Độ phủ: nguồn, năng lực, số dòng đã ghi, số mục tiêu đã thử, số mục tiêu lỗi, mức tối thiểu kỳ vọng và trạng thái',
    'admin.monitor.coverage.source': 'Nguồn',
    'admin.monitor.coverage.capability': 'Năng lực',
    'admin.monitor.coverage.rows': 'Dòng đã ghi',
    'admin.monitor.coverage.attempted': 'Mục tiêu đã thử',
    'admin.monitor.coverage.failed': 'Mục tiêu lỗi',
    'admin.monitor.coverage.expected': 'Kỳ vọng tối thiểu',
    'admin.monitor.coverage.status': 'Trạng thái',
    'admin.monitor.coverage.status.OK': 'Đủ',
    'admin.monitor.coverage.status.LOW': 'Thấp',
    'admin.monitor.coverage.status.MISSING': 'Thiếu',
    'admin.monitor.recon.heading': 'Đối chiếu chéo giữa các nguồn',
    'admin.monitor.recon.intro':
        'Cùng một đại lượng từ hai nguồn, từng phiên. Dòng lệch được xếp trước; thiếu một phía chỉ được ghi nhận, không báo động. Danh sách hiện tối đa 200 dòng.',
    'admin.monitor.recon.empty': 'Ngày này chưa có dòng đối chiếu nào.',
    'admin.monitor.recon.caption':
        'Đối chiếu: mã, phép kiểm, nguồn và giá trị bên trái và bên phải, độ lệch và trạng thái',
    'admin.monitor.recon.symbol': 'Mã',
    'admin.monitor.recon.left': 'Bên trái',
    'admin.monitor.recon.right': 'Bên phải',
    'admin.monitor.recon.diff': 'Độ lệch',
    'admin.monitor.recon.status': 'Trạng thái',
    'admin.monitor.recon.counts': 'Số dòng theo trạng thái trong ngày',
    'admin.monitor.recon.status.AGREE': 'Khớp',
    'admin.monitor.recon.status.DISAGREE': 'Lệch',
    'admin.monitor.recon.status.MISSING_LEFT': 'Thiếu bên trái',
    'admin.monitor.recon.status.MISSING_RIGHT': 'Thiếu bên phải',
    'admin.monitor.recon.check.RAW_CLOSE': 'Giá đóng cửa thô',
    'admin.monitor.recon.check.ADJ_RETURN': 'Lợi suất điều chỉnh',
    'admin.monitor.recon.check.MATCHED_VOLUME': 'Khối lượng khớp lệnh',
    'admin.monitor.recon.check.FOREIGN_NET_VALUE': 'Giá trị mua bán ròng khối ngoại',
    'admin.monitor.news.heading': 'Kho tin',
    'admin.monitor.news.intro':
        'Các bài mới nhất đã lưu, kèm mọi nguồn đã đưa bài ra. Mã cổ phiếu là gợi ý của nguồn, chỉ để hiển thị.',
    'admin.monitor.news.empty': 'Không có bài nào khớp.',
    'admin.monitor.news.caption':
        'Tin: lúc thấy đầu tiên, tiêu đề, giờ đăng, nguồn đầu tiên, các lần thấy và mã cổ phiếu',
    'admin.monitor.news.firstSeen': 'Thấy đầu tiên (UTC)',
    'admin.monitor.news.title': 'Tiêu đề',
    'admin.monitor.news.published': 'Đăng lúc',
    'admin.monitor.news.dateOnly': 'chỉ có ngày',
    'admin.monitor.news.firstSource': 'Nguồn đầu tiên',
    'admin.monitor.news.sightings': 'Các lần thấy',
    'admin.monitor.news.tickers': 'Mã cổ phiếu',
    'load.coverage': 'Không đọc được độ phủ',
    'load.reconciliation': 'Không đọc được kết quả đối chiếu',
    'load.news': 'Không đọc được kho tin',

    // ── Admin · job và cảnh báo ────────────────────────────────────────────────────────────
    'admin.jobs.enqueueHeading': 'Xếp job thủ công',
    'admin.jobs.jobType': 'Loại job',
    'admin.jobs.enqueue': 'Xếp vào hàng đợi',
    'admin.jobs.enqueueNote':
        'Bấm hai lần trong cùng một phút chỉ tạo một job — khoá chặn trùng gói cả phút hiện tại. Job chạy bất đồng bộ; làm mới trang để xem trạng thái.',
    'admin.jobs.recentHeading': 'Lần chạy job gần nhất',
    'admin.jobs.runCount': (n: number) => `${n} lần chạy`,
    'admin.jobs.invalidType': (jobType: string) => `Loại job không hợp lệ: ${jobType}`,
    'admin.jobs.enqueued': (id: number, jobType: string) => `Đã xếp job #${id} · ${jobType}`,
    'admin.jobs.alreadyEnqueued': (jobType: string) =>
        `${jobType} đã được xếp trong phút này rồi, không tạo thêm.`,
    'admin.alerts.heading': 'Cảnh báo chưa xử lý',
    'admin.alerts.totalSevere': (n: number) => `${n} mức cảnh báo trở lên`,
    'admin.alerts.rowCount': (n: number) => `${n} dòng`,
    'admin.alerts.infoHidden': (n: number) => ` · ${n} mức INFO không hiện ở đây`,
    'admin.alerts.noneWaiting': 'Không có cảnh báo mức WARNING trở lên nào đang chờ.',
    'admin.alerts.infoRemaining': (n: number) => ` Còn ${n} dòng mức INFO.`,
    'admin.alerts.noneSelected': 'Không có cảnh báo nào được chọn.',
    'admin.alerts.acknowledged': (n: number) => `Đã xác nhận ${n} cảnh báo.`,
    'admin.alerts.nothingChanged': 'Không có dòng nào đổi — các cảnh báo này đã được xác nhận.',
    'admin.alerts.acknowledge': 'Đã xem',
    'admin.alerts.acknowledgeGroup': (code: string) => `Đã xem cả ${code}`,
    'admin.alerts.ofJob': (id: number) => ` của job #${id}`,
    'admin.jobRun': (id: number) => `job #${id}`,

    // ── Admin · mô tả loại job ─────────────────────────────────────────────────────────────
    'jobType.INGEST_UNIVERSE': 'Đồng bộ danh sách mã niêm yết',
    'jobType.INGEST_PRICE': 'Nạp giá OHLCV (chia lô theo ngày)',
    'jobType.INGEST_CORPORATE_ACTIONS': 'Nạp sự kiện quyền',
    'jobType.INGEST_INDUSTRY': 'Đồng bộ phân ngành',
    'jobType.INGEST_FOREIGN_TRADING': 'Nạp giao dịch khối ngoại',
    'jobType.INGEST_PROP_TRADING': 'Nạp giao dịch tự doanh',
    'jobType.BUILD_CANONICAL_PRICES': 'Dựng giá chuẩn hoá theo ngày',
    'jobType.RECONCILE_SOURCES': 'Đối chiếu các nguồn dữ liệu',
    'jobType.CHECK_COVERAGE': 'Kiểm tra độ phủ nạp dữ liệu',
    'jobType.INGEST_NEWS_FEEDS': 'Nạp tin tức từ các feed RSS',
    'jobType.INGEST_COMPANY_NEWS': 'Nạp tin và công bố theo mã',
    'jobType.INGEST_DRIVERS':
        'Nạp giá đóng cửa các biến dẫn dắt nước ngoài (S&P 500, VIX, ETF VNM, lợi suất trái phiếu Mỹ 10 năm)',
    'jobType.SNAPSHOT_DRIVERS':
        'Chụp giá chỉ số châu Á và hợp đồng tương lai Mỹ lúc 08:40 (KOSPI, Nikkei, HSI, ES, NQ)',
    'jobType.REBUILD_CALENDAR': 'Dựng lại lịch phiên từ dữ liệu giá',
    'jobType.BUILD_SECTOR_INDEX': 'Dựng chỉ số ngành (bình quân đều)',
    'jobType.COMPUTE_FEATURE': 'Tính đặc trưng và ghi bảng gold',
    'jobType.COMPUTE_FORECAST': 'Chạy dự báo cho toàn bộ engine × kỳ hạn',
    'jobType.EVALUATE_FORECAST': 'Đối chiếu dự báo đã đáo hạn với kết quả thật',
    'jobType.RUN_VALIDATION': 'Tổng hợp Brier / skill theo phiên bản mô hình',
    'jobType.ARCHIVE_RAW_PAYLOADS':
        'Lưu trữ ra file các tháng phản hồi thô cũ hơn 90 ngày rồi gỡ khỏi cơ sở dữ liệu',

    // ── Admin · trạng thái job ─────────────────────────────────────────────────────────────
    'jobStatus.PENDING': 'Đang chờ',
    'jobStatus.RUNNING': 'Đang chạy',
    'jobStatus.SUCCEEDED': 'Thành công',
    'jobStatus.FAILED': 'Thất bại',
    'jobStatus.CANCELLED': 'Đã huỷ',

    // ── Admin · job thành công nhưng có vấn đề (ADR-026) ───────────────────────────────────
    'jobWarning.failed': (n: number) => `${n} mã lỗi`,
    'jobWarning.empty': (n: number) => `${n} mã nguồn trả rỗng`,
    'jobWarning.skipped': (n: number) => `${n} mã bị bỏ qua`,
    'jobWarning.allAbstained': (n: number) => `${n} dự báo abstain, 0 phát được`,

    // ── Admin · bảng lần chạy job ──────────────────────────────────────────────────────────
    'jobTable.empty': 'Chưa có lần chạy job nào.',
    'jobTable.caption':
        'Các lần chạy job gần nhất: loại job, trạng thái, thời điểm yêu cầu, thời gian chạy và kết quả',
    'jobTable.jobType': 'Loại job',
    'jobTable.status': 'Trạng thái',
    'jobTable.requestedAt': 'Yêu cầu',
    'jobTable.duration': 'Thời gian',
    'jobTable.result': 'Kết quả',
    'jobTable.attempts': (n: number) => `·${n} lần`,

    // ── Admin · thẩm định mô hình ──────────────────────────────────────────────────────────
    'admin.validation.intro1':
        'Skill dương nghĩa là mô hình tốt hơn dự báo khí hậu (tỷ lệ tăng trong quá khứ); skill âm nghĩa là <strong class="text-[var(--color-notup)]">tệ hơn</strong> dự báo khí hậu. Con số ở đây quyết định mô hình nào được phát ra trang người dùng, nên nó được hiển thị cả khi nó xấu.',
    'admin.validation.intro2':
        '<strong class="text-[var(--color-ink)]">Đọc khoảng tin cậy trước, đọc skill sau.</strong> Một mô hình chỉ được gán <code class="text-xs">VALIDATED_EXPLORATORY</code> khi <strong>biên dưới</strong> của khoảng dương — không phải khi điểm ước lượng dương. Khoảng chứa 0 nghĩa là không phân biệt được với dự báo khí hậu, dù skill có vẻ dương.',
    'admin.validation.intro3':
        'Khoảng được tính trên hiệu Brier <strong>ghép cặp</strong> với baseline, và mẫu số là <strong>số mốc độc lập</strong> <code class="text-xs">S/h</code> — không phải số dự báo. Hai lý do cộng lại: nhãn kỳ hạn <code class="text-xs">h</code> gối nhau theo thời gian, và hàng trăm mã dự báo ở <em>cùng một mốc</em> cùng chịu một cú sốc thị trường nên không phải hàng trăm bằng chứng độc lập. Vì vậy thêm mã vào một mốc <strong>không làm tăng mẫu số</strong>; chỉ thêm mốc mới làm được.',
    'admin.validation.intro4':
        '<code class="text-xs">S</code> lấy giá trị <strong>nhỏ hơn</strong> giữa số mốc ra quyết định và số phiên dữ liệu. Không cái nào là chặn trên: một mốc có thể sinh nhiều phiên khi mã kém thanh khoản có phiên cuối lệch nhau, và một phiên có thể phục vụ nhiều mốc khi nghỉ lễ — trên dữ liệu hiện tại, 70 nhóm nghiêng mỗi bên.',
    'admin.validation.intro5':
        'Khoảng dùng phân phối <code class="text-xs">t</code> với <code class="text-xs">S/h − 1</code> bậc tự do. Khi <code class="text-xs">S/h = 1</code> hệ thống <strong>không phát khoảng nào</strong>: một khối độc lập không đỡ nổi một phát biểu.',
    'admin.validation.intro6':
        'Khoảng <strong>có thể</strong> được nới thêm theo số cấu hình đã thử (Holm) — thử càng nhiều thì bằng chứng cần càng mạnh. Nhưng việc nới <em>không</em> áp dụng cho mọi dòng: một cấu hình <strong>không hơn baseline</strong> thì không tuyên bố gì, nên nó không tiêu một phát súng nào và khoảng của nó giữ nguyên. Cột <strong>Đã nới</strong> ở bảng dưới nói rõ từng dòng có thật sự bị nới hay không.',
    'admin.validation.byFamily': 'Theo họ mô hình',
    'admin.validation.noFamilyRuns': 'Chưa có lần thẩm định nào ghép được với phiên bản mô hình.',
    'admin.validation.familyCaption':
        'Kỹ năng theo họ mô hình: skill trung bình, skill xấu nhất, số lần thẩm định và kỳ hạn',
    'admin.validation.family': 'Họ mô hình',
    'admin.validation.meanSkill': 'Skill trung bình',
    'admin.validation.worstSkill': 'Skill xấu nhất',
    'admin.validation.runCount': 'Số lần thẩm định',
    'admin.validation.rawN': 'n thô',
    'admin.validation.rawNHelpFamily':
        'Tổng số dự báo thô, chưa ghép cặp với baseline. KHÔNG phải lượng bằng chứng: cộng dồn chỉ làm nó to hơn sự thật. Mẫu số thật là cột bên cạnh.',
    'admin.validation.independentMax': 'Mốc độc lập (lớn nhất)',
    'admin.validation.independentMaxHelp':
        'Mốc độc lập của lần chạy LỚN NHẤT trong họ, không phải tổng. Mẫu số là của từng lần chạy; cộng dồn lại thì cùng một phiên bị đếm nhiều lần và không khoảng tin cậy nào có mẫu số ấy.',
    'admin.validation.horizon': 'Kỳ hạn',
    'admin.validation.notMeasured': 'chưa đo được',
    'admin.validation.someNotMeasured': (n: number) => ` (${n} chưa đo được)`,
    'admin.validation.someRunsNotMeasured': ' (có lần chưa đo được)',
    'admin.validation.eachRun': 'Từng lần thẩm định',
    'admin.validation.rowCount': (n: number) => `${n} dòng`,
    'admin.validation.noRuns': 'Chưa có lần thẩm định nào.',
    'admin.validation.runCaption':
        'Từng lần thẩm định: mô hình, kỳ hạn, giai đoạn, số dự báo thô và số mốc độc lập, số cấu hình đã thử, Brier, skill kèm khoảng tin cậy 95% đã hiệu chỉnh đa phép thử',
    'admin.validation.model': 'Mô hình',
    'admin.validation.period': 'Giai đoạn',
    'admin.validation.rawNHelpRun':
        'Số dự báo THÔ đã chấm, chưa ghép cặp. KHÔNG phải bằng chứng: cả rổ mã ở một mốc chia nhau một cú sốc thị trường. Chỉ dùng cho ngưỡng NOT_VALIDATED.',
    'admin.validation.independent': 'Mốc độc lập',
    'admin.validation.independentHelp':
        "Số mốc độc lập (S/h) — mẫu số THẬT của khoảng tin cậy. S là giá trị nhỏ hơn giữa số mốc ra quyết định và số phiên dữ liệu, vì không cái nào là chặn trên. Đây là con số trả lời 'có bao nhiêu bằng chứng'.",
    'admin.validation.trials': 'Đã thử',
    'admin.validation.trialsHelp':
        'Số cấu hình đã thử trong cùng họ giả thuyết. Khoảng tin cậy được nới ra theo con số này (hiệu chỉnh Holm).',
    'admin.validation.brier': 'Brier',
    'admin.validation.skill': 'Skill',
    'admin.validation.confidenceInterval': 'Khoảng tin cậy 95%',
    'admin.validation.logLoss': 'Log loss',
    'admin.validation.accuracy': 'Chính xác',
    'admin.validation.inferredSector': 'Suy đoán ngành',
    'admin.validation.status': 'Trạng thái',
    'admin.validation.widened': 'đã nới',
    'admin.validation.widenedHelp':
        'Khoảng tin cậy ở hàng này ĐÃ được nới ra theo số cấu hình đã thử.',
    'admin.validation.containsZero': ' · chứa 0',

    'asset.lookup': 'Tra cứu',
    'asset.breadcrumbNav': 'Đường dẫn',
    'asset.backToOverview': '← Tổng quan thị trường',
    'asset.noForecastYet': 'Tài sản chưa có dự báo',
    'asset.details': 'Chi tiết tài sản',
    'asset.watch': '☆ Theo dõi',
    'asset.basisHeading': 'Dự báo này dựa trên gì?',
    'asset.decisionTime': 'Thời điểm ra quyết định',
    'asset.dataThrough': 'Dữ liệu tới phiên',
    'asset.model': 'Mô hình',
    'asset.basisNote':
        'Thời điểm ra quyết định là mốc dữ liệu đã khả dụng trước khi tính toán. Dữ liệu tới phiên là ngày giao dịch mới nhất được dùng. “Không tăng” bao gồm cả giá đi ngang.',
    'asset.learnMethod': 'Tìm hiểu phương pháp và giới hạn ↗',
    'asset.metaDescription': (symbol: string) =>
        `Giá điều chỉnh và xác suất tăng / không tăng của ${symbol} ở 5 kỳ hạn giao dịch.`,
    'asset.subtitle': (level: string, exchange: string) => ` · ${level} · ${exchange}`,
    'asset.staleForecast': (session: string) =>
        `Dữ liệu dự báo đã cũ, tới phiên ${session}. Đây không phải dự báo dựa trên giá hôm nay.`,

    // ── Lỗi, theo MÃ của backend (ADR-035) ─────────────────────────────────────────────────
    //
    // Khoá là `error.<code>` với `<code>` lấy nguyên từ trường `code` của phản hồi. Backend
    // không gửi chữ hiển thị; nó gửi mã. Thêm một mã mới ở backend mà quên thêm khoá ở đây thì
    // `error.UNKNOWN` được dùng — trang vẫn nói được điều gì đó đúng, không bao giờ trống.
    'error.BAD_REQUEST': 'Yêu cầu không hợp lệ.',
    'error.UNAUTHORIZED': 'Chưa xác thực.',
    'error.FORBIDDEN': 'Không đủ quyền.',
    'error.NOT_FOUND': 'Không tìm thấy.',
    'error.CONFLICT': 'Trạng thái không cho phép thao tác này.',
    'error.INTERNAL_ERROR': 'Lỗi hệ thống. Vui lòng thử lại sau.',
    'error.FORECAST_NOT_READY': (symbol: string) =>
        `\`${symbol}\` có trong hệ thống nhưng chưa có dự báo.`,
    'error.BACKEND_UNREACHABLE': 'Không kết nối được máy chủ.',
    'error.TIMEOUT': 'Máy chủ phản hồi quá chậm. Vui lòng thử lại.',
    'error.UNKNOWN': 'Đã có lỗi xảy ra.',
    'error.httpStatus': (status: number) => `Máy chủ trả về lỗi ${status}.`,

    // ── Đăng nhập ──────────────────────────────────────────────────────────────────────────
    'auth.badCredentials': 'Email hoặc mật khẩu không đúng.',
    'auth.signIn': 'Đăng nhập',
    'auth.email': 'Email',
    'auth.password': 'Mật khẩu',
    'auth.bothRequired': 'Nhập cả email và mật khẩu.',
    'auth.adminAreaNote': 'Khu vực vận hành: trạng thái job, cảnh báo, kết quả thẩm định.',

    // ── Kỳ hạn ─────────────────────────────────────────────────────────────────────────────
    //
    // Kỳ hạn tính bằng **phiên**, không phải ngày lịch. Nhãn `1 tháng` luôn đi kèm số phiên ở
    // chỗ hiển thị, vì "1 tháng" một mình sẽ bị đọc thành tháng dương lịch.
    'horizon.1': 'Phiên tới',
    'horizon.5': '1 tuần',
    'horizon.21': '1 tháng',
    'horizon.63': '1 quý',
    'horizon.252': '1 năm',
    'horizon.sessions': (n: number) => `${n} phiên`,
    'horizon.labelled': (label: string, n: number) => `${label} (${n} phiên)`,

    // ── Trạng thái kiểm chứng ──────────────────────────────────────────────────────────────
    'validation.NOT_VALIDATED': 'Chưa kiểm chứng',
    'validation.BASELINE_ONLY': 'Không hơn baseline',
    'validation.VALIDATED_EXPLORATORY': 'Kiểm chứng sơ bộ',
    'validation.VALIDATED_PROSPECTIVE': 'Đã kiểm chứng',
    'validation.DEGRADED': 'Calibration bị trôi',

    // ── Lý do chưa có dự báo ───────────────────────────────────────────────────────────────
    //
    // Viết thường, để đứng được sau "Chưa có dự báo, vì …".
    'abstain.INSUFFICIENT_HISTORY': 'chưa đủ lịch sử giá',
    'abstain.LOW_COVERAGE': 'dữ liệu giá còn thiếu nhiều phiên',
    'abstain.INSUFFICIENT_TRAINING_DATA': 'chưa đủ dữ liệu nhiều năm',
    'abstain.PENDING_CORPORATE_ACTION':
        'đang chờ xử lý sự kiện doanh nghiệp (chia cổ tức, tách cổ phiếu)',
    'abstain.CALIBRATION_DEGRADED': 'các dự báo gần đây lệch so với thực tế, đang chờ chỉnh lại',
    'abstain.TARGET_SESSION_UNKNOWN': 'lịch phiên tới chưa được xác nhận',
    'abstain.NO_PARENT_SERIES': 'chưa có số liệu thị trường hoặc ngành để so sánh',
    'abstain.TARGET_AXIS_MISMATCH': 'số liệu thị trường hoặc ngành lệch ngày với mã này',
    'abstain.unknown': 'chưa rõ lý do',

    // ── Cấp tài sản ────────────────────────────────────────────────────────────────────────
    'level.MARKET': 'Thị trường',
    'level.SECTOR': 'Ngành',
    'level.STOCK': 'Cổ phiếu',

    // ── Mục tiêu: con số đang trả lời câu hỏi nào ──────────────────────────────────────────
    //
    // Bốn khoá cho mỗi mục tiêu vì bốn chỗ hiển thị khác nhau: huy hiệu (`name`), câu hỏi dưới
    // tiêu đề (`question`), nhãn của chính con số (`headline`) và nhãn phần bù (`complement`).
    // Gộp lại thành một sẽ buộc một trong bốn chỗ nói sai.
    'target.absolute.name': 'Giá tuyệt đối',
    'target.absolute.question': 'Giá có tăng không?',
    'target.absolute.headline': 'Xác suất tăng',
    'target.absolute.complement': 'Không tăng',
    'target.market.name': 'So với thị trường',
    'target.market.question': 'Có vượt thị trường không?',
    'target.market.headline': 'Xác suất vượt thị trường',
    'target.market.complement': 'Không vượt thị trường',
    'target.sector.name': 'So với ngành',
    'target.sector.question': 'Có vượt ngành không?',
    'target.sector.headline': 'Xác suất vượt ngành',
    'target.sector.complement': 'Không vượt ngành',
    'target.unknown.name': 'Mục tiêu chưa rõ',
    'target.unknown.question': 'Chưa rõ con số này trả lời câu hỏi nào',
    'target.unknown.headline': 'Xác suất (mục tiêu chưa rõ)',
    'target.unknown.complement': 'Phần bù',

    // ── Trạng thái hiển thị của một con số ─────────────────────────────────────────────────
    'state.refused': 'Chưa có dự báo',
    'state.noBasis': 'Chưa đủ cơ sở',
    'state.noSignal': 'Không khác đoán 50/50',
    'state.noBandNote':
        'Chưa đo được độ dao động của kết quả ở mức nắm giữ này, nên chưa biết con số phải cách 50% bao xa mới đáng kể.',
    'state.weakValidationNote': (status: string) =>
        `Hệ thống đang ở mức “${status}”, nên chưa đủ cơ sở để tin con số này.`,
    'state.noSignalNote': (band: string) =>
        `Con số nằm trong khoảng ±${band} điểm quanh 50%, nên chưa khác đoán 50/50.`,

    // ── Khung "Dự báo" của trang mã ────────────────────────────────────────────────────────
    //
    // Ba mục tiêu nói ba câu khác nhau. Cột và câu của mục tiêu so với thị trường hoặc ngành
    // không bao giờ dùng chữ "tăng", và phần bù của "tăng" là "không tăng", không phải "giảm".
    'forecast.heading': (app: string) => `Dự báo ${app}`,
    'forecast.caption':
        'Khả năng theo thời gian nắm giữ. Cột “Giá tăng” nói về giá của chính mã này; cột “Vượt …” so với thị trường hoặc ngành, không cho biết giá lên hay xuống.',
    'forecast.holdingColumn': 'Nắm giữ',
    'forecast.column.absolute': 'Giá tăng',
    'forecast.column.market': 'Vượt thị trường',
    'forecast.column.sector': 'Vượt ngành',
    'forecast.holding': (label: string) => `Nắm giữ ${label}`,
    'forecast.leanUp.absolute': 'Nghiêng về tăng',
    'forecast.leanUp.market': 'Nghiêng về vượt thị trường',
    'forecast.leanUp.sector': 'Nghiêng về vượt ngành',
    'forecast.leanUp.unknown': 'Nghiêng lên trên 50/50 (chưa rõ so với gì)',
    'forecast.leanNotUp.absolute': 'Nghiêng về không tăng',
    'forecast.leanNotUp.market': 'Nghiêng về kém thị trường',
    'forecast.leanNotUp.sector': 'Nghiêng về kém ngành',
    'forecast.leanNotUp.unknown': 'Nghiêng xuống dưới 50/50 (chưa rõ so với gì)',
    'forecast.often.absolute': (k: number) =>
        `Khoảng ${k}/10 lần giá tăng trong tình huống tương tự.`,
    'forecast.often.market': (k: number) =>
        `Khoảng ${k}/10 lần mã này vượt thị trường trong tình huống tương tự.`,
    'forecast.often.sector': (k: number) =>
        `Khoảng ${k}/10 lần mã này vượt ngành trong tình huống tương tự.`,
    'forecast.often.unknown': (k: number) =>
        `Khoảng ${k}/10 lần trong tình huống tương tự (chưa rõ con số này đo điều gì).`,
    'forecast.because': (reason: string) => `Vì ${reason}.`,
    'forecast.absoluteRefused': (reason: string) => `Giá tự thân chưa có dự báo, vì ${reason}.`,
    'forecast.absoluteMissing': 'Giá tự thân chưa có dự báo.',
    'forecast.trial': 'Thử nghiệm',
    'forecast.empty': 'Chưa có dự báo nào cho mã này.',

    // ── Khung "Độ tin cậy" của trang mã ────────────────────────────────────────────────────
    'reliability.heading': 'Độ tin cậy',
    'reliability.level.signal': 'Đã kiểm chứng',
    'reliability.level.no-signal': 'Không khác 50/50',
    'reliability.level.no-basis': 'Thử nghiệm',
    'reliability.level.refused': 'Chưa có',
    'reliability.intro': 'Những lần trước hệ thống đưa ra mức tương tự:',
    'reliability.said': 'Hệ thống nói',
    'reliability.happened': 'Thực tế xảy ra',
    'reliability.cases': (n: string, assets: string) => `(${n} lần, trên nhóm ${assets} mã)`,
    'reliability.noCases': 'Chưa có lần nào ở mức này.',
    'reliability.notMeasured': 'Chưa đo. Chưa có số liệu đối chiếu với thực tế cho dòng này.',
    'reliability.conclusion.signal':
        'Đã kiểm chứng: con số này khác đoán 50/50 một cách rõ ràng. Vẫn có sai số, không phải điều chắc chắn.',
    'reliability.conclusion.no-signal':
        'Đã kiểm chứng, nhưng con số này còn quá gần 50/50 để mang ý nghĩa.',
    'reliability.conclusion.no-basis':
        'Chưa chứng minh được là tốt hơn đoán 50/50. Chỉ nên xem như tham khảo.',
    'reliability.conclusion.refused':
        'Chưa có dự báo cho thời gian nắm giữ này, nên chưa có gì để đối chiếu.',
    'reliability.tech.summary': 'Chi tiết kỹ thuật',
    'reliability.tech.caption': 'Số đo của dòng đang chọn',
    'reliability.tech.skill': 'Điểm so với đoán 50/50 (Brier skill)',
    'reliability.tech.ci': 'Khoảng dao động 95% (CI)',
    'reliability.tech.scored': 'Số lần đã chấm điểm',
    'reliability.tech.independent': 'Số giai đoạn không chồng lấn',
    'reliability.tech.period': 'Giai đoạn đo',
    'reliability.tech.dataThrough': 'Dữ liệu tính đến',
    'reliability.tech.targetDate': 'Phiên mục tiêu',

    // ── Bằng chứng đo được ─────────────────────────────────────────────────────────────────
    'evidence.label': 'Bằng chứng đo được',
    'evidence.heading': 'Bằng chứng',
    'evidence.headingThisHorizon': 'Bằng chứng của chính kỳ hạn này',
    'evidence.none':
        'Chưa có bằng chứng đo được cho kỳ hạn này. Chưa đo thì chưa nói — không có con số nào ở đây được suy từ kỳ hạn khác.',
    'evidence.inPopulation': 'Mã này <strong>có</strong> trong nhóm đã đo.',
    'evidence.outOfPopulation':
        '<strong>Bằng chứng không nói về mã này.</strong> Nhóm đã đo <strong>không bao gồm</strong> nó, nên mọi con số dưới đây là của nhóm khác.',
    'evidence.scope': (count: number, level: string, from: string, to: string, period: string) =>
        `Đo trên <strong>${count}</strong> mã (cấp ${level}), từ <strong>${from}</strong> đến <strong>${to}</strong>, kỳ <strong>${period}</strong>.`,
    'evidence.brierSkill': 'Brier skill',
    'evidence.ciNote': (low: string, high: string, trials: number) =>
        `(khoảng tin cậy ${low}% … ${high}%, đã nới theo ${trials} cấu hình đã thử)`,
    'evidence.independentSessions': 'Quan sát độc lập',
    'evidence.isTheEvidence': '— đây là lượng bằng chứng',
    'evidence.scoredCount': 'Số lần chấm',
    'evidence.scoredNotEvidence':
        '— các lần chấm chồng lấn nhau theo kỳ hạn, nên con số này <strong>không</strong> phải lượng bằng chứng',
    'evidence.summary': (sessions: string, assets: number, from: string, to: string) =>
        `${sessions} quan sát độc lập · ${assets} mã, ${from} → ${to}`,
    'evidence.binNoScores': 'không có lần chấm nào',
    'evidence.binNoRate': (n: number) => `${n} lần chấm, nhưng không có tỷ lệ đo được`,
    'evidence.binRate': (n: number, rate: string) => `${n} lần chấm, thực tế tăng ${rate}%`,
    'evidence.notMeasured': 'Chưa đo',
    'evidence.shortWarning': 'Bằng chứng không nói về mã này',
    'evidence.curveAria': (filled: number, total: number) =>
        `Đường hiệu chỉnh: mô hình nói bao nhiêu phần trăm thì thực tế tăng bao nhiêu phần trăm. ${filled} trên ${total} khoảng có dữ liệu.`,
    'evidence.curveCaptionTail': 'khoảng có dữ liệu; khoảng rỗng để trống, không nối.',
    'evidence.curveCaptionHead': 'Đường chéo là hiệu chỉnh hoàn hảo.',

    // ── Khối xác suất ──────────────────────────────────────────────────────────────────────
    'probability.up': 'Tăng',
    'probability.modelSays': 'Con số mô hình trả ra:',
    'probability.dataThrough': (session: string) => `Dữ liệu tới ${session}`,
    'probability.stale': 'Dữ liệu đã cũ',
    'probability.model': (version: string) => `Mô hình: ${version}`,
    'probability.targetSession': (session: string) => `Phiên đích: ${session}`,
    'probability.notDetermined': 'Chưa xác định',
    'probability.seeAllHorizons': 'Xem đủ 5 kỳ hạn ↗',
    'probability.noAbsoluteForHorizon': 'Chưa có dự báo tuyệt đối cho kỳ hạn này.',
    'probability.noResultForHorizon': 'Chưa có kết quả cho kỳ hạn này.',
    'probability.noForecast': 'Chưa có dự báo',
    'probability.noForecastTitle': 'Chưa có dòng dự báo tuyệt đối cho tài sản này',
    'probability.unknownTarget': 'Không rõ mục tiêu',

    // ── Khối so với đối chiếu ──────────────────────────────────────────────────────────────
    'relative.sectionLabel': 'So với thị trường hoặc ngành',
    'relative.heading': 'So với đối chiếu',
    'relative.note':
        'Thông tin bổ sung. Không cho biết giá lên hay xuống, chỉ cho biết có vượt đối chiếu hay không.',

    // ── Ghi chú về mô hình ─────────────────────────────────────────────────────────────────
    'model.noteValidated': 'Đã kiểm chứng tiến cứu; vẫn có sai số.',
    'model.noteBaselineOnly': 'Mô hình không tốt hơn tần suất tăng trong quá khứ.',
    'model.noteUnvalidated':
        'Chưa có bằng chứng kiểm chứng tiến cứu đáng tin cậy. Xác suất không phải mức độ chắc chắn.',

    // ── Bảng danh sách ─────────────────────────────────────────────────────────────────────
    'table.noPrice': 'Chưa có giá',
    'table.noForecast': 'Chưa có dự báo',
    'table.notEnoughResults': 'Chưa đủ kết quả',
    'table.staleForecast': (session: string) => `Dự báo cũ · ${session}`,
    'table.stalePrice': 'Giá đã cũ',
    'table.watchAsset': (symbol: string) => `Theo dõi ${symbol}`,
    'table.unwatchAsset': (symbol: string) => `Bỏ theo dõi ${symbol}`,

    // ── Không gian làm việc (chạy trong trình duyệt) ───────────────────────────────────────
    'load.stocks': 'Đang tải dữ liệu…',
    'load.chart': 'Đang tải biểu đồ…',
    'load.prices': 'Đang tải dữ liệu giá…',
    'load.priceShort': 'Đang tải giá…',
    'load.forecast': 'Đang tải dự báo…',
    'load.failedData': 'Không tải được dữ liệu.',
    'load.failedPrices': 'Không tải được giá.',
    'load.failedForecast': 'Không tải được dự báo.',
    'load.failedListHtml':
        'Không thể tải danh sách. <button type="button" class="retry-button" id="retry-stocks">Thử lại</button>',
    'load.pickRangeAgain': 'Chọn lại khoảng phiên để thử tải lại.',
    'workspace.savedOnDevice': 'Danh sách được lưu trên thiết bị này.',
    'workspace.watchlistEmpty': 'Chưa theo dõi mã nào. Nhấn ngôi sao cạnh cổ phiếu để lưu.',
    'workspace.noMatch': 'Không có tài sản khớp bộ lọc.',
    'workspace.indexPoints': 'Điểm chỉ số',
    'workspace.watchlistFull': 'Danh sách theo dõi tối đa 100 mã.',
    'workspace.watchlistAdded': (symbol: string) => `Đã thêm ${symbol} vào danh sách theo dõi.`,
    'workspace.watchlistRemoved': (symbol: string) => `Đã bỏ ${symbol} khỏi danh sách theo dõi.`,
    'workspace.watchlistNotSaved':
        'Trình duyệt không cho lưu; lựa chọn chỉ tồn tại trong phiên này.',
    'workspace.watching': '★ Đang theo dõi',
    'workspace.watch': '☆ Theo dõi',
    'workspace.watchAdded': 'Đã thêm vào danh sách theo dõi.',
    'workspace.watchRemoved': 'Đã bỏ theo dõi.',
    'workspace.watchNotSaved': 'Không lưu được trên trình duyệt; lựa chọn chỉ có trong phiên này.',

    // ── Biểu đồ giá ────────────────────────────────────────────────────────────────────────
    'chart.needTwoSessions': 'Chưa đủ hai phiên',
    'chart.needTwoSessionsLong': 'Cần ít nhất hai phiên giá để vẽ biểu đồ.',
    'chart.noPriceData': 'Chưa có dữ liệu giá',
    'chart.sessionNote': (date: string) => `Phiên ${date} · Giá đã điều chỉnh`,
    'chart.staleSuffix': ' · Dữ liệu đã cũ',
    'chart.ariaLabel': (symbol: string) => `Giá đóng cửa đã điều chỉnh ${symbol}`,
    'chart.title': (symbol: string) => `Diễn biến giá ${symbol}`,
    'chart.hoverHint': 'Rê chuột hoặc chạm để xem từng phiên.',
    'chart.pointLabel': (date: string, price: string, volume: string) =>
        `${date} · ${price} · Khối lượng ${volume}`,

    // ── Trang mã: biểu đồ nến, thanh giá, lịch sử, thống kê, bảng theo dõi ─────────────────
    'candles.heading': 'Biểu đồ giá · ngày',
    'candles.periods': 'Khoảng thời gian của biểu đồ',
    'candles.period.21': '1 tháng',
    'candles.period.63': '3 tháng',
    'candles.period.126': '6 tháng',
    'candles.period.252': '1 năm',
    'candles.ariaLabel': (n: number, from: string, to: string, first: string, last: string) =>
        `Biểu đồ nến ${n} phiên, từ ${from} đến ${to}; giá đóng cửa từ ${first} đến ${last}.`,
    'candles.partialNote': (n: number) =>
        `Vạch xám: ${n} phiên thiếu giá mở cửa, cao nhất, thấp nhất trong dữ liệu nguồn.`,
    'priceBar.label': (symbol: string) => `Thông tin giá ${symbol}`,
    'priceBar.ref': 'Tham chiếu',
    'priceBar.ceil': 'Trần',
    'priceBar.floor': 'Sàn',
    'priceBar.open': 'Mở cửa',
    'priceBar.high': 'Cao nhất',
    'priceBar.low': 'Thấp nhất',
    'priceBar.volume': 'Khối lượng',
    'history.heading': 'Lịch sử giá',
    'history.caption': '12 phiên gần nhất, mới nhất ở trên',
    'history.date': 'Ngày',
    'history.close': 'Đóng cửa',
    'stats.heading': 'Thống kê 3 tháng',
    'stats.change': 'Thay đổi',
    'stats.avgVolume': 'Khối lượng trung bình 20 phiên',
    'stats.up': 'Số phiên tăng',
    'stats.down': 'Số phiên giảm',
    'board.code': 'Mã',
    'board.ref': 'Tham chiếu',
    'board.price': 'Giá',
    'board.change': '+/−',
    'board.pct': '%',
    'board.volume': 'Khối lượng',
    'board.spark': '8 phiên',
    'board.forecast': 'Giá tăng · 1 tuần',
    'board.unit': 'Giá: nghìn đồng',
    'watchBoard.heading': 'Bảng giá theo dõi',
    'watchBoard.caption': 'Các mã bạn đang theo dõi, giá phiên gần nhất',
    'watchBoard.empty': 'Chưa theo dõi mã nào. Bấm “Theo dõi” ở trên để thêm mã này vào bảng.',

    // ── Trang Thị trường: dải chỉ số, bảng giá, độ rộng, top tăng/giảm ─────────────────────
    'home.nextWeek': '1 tuần tới',
    'home.chanceUp': 'khả năng tăng',
    'home.staleWarning': (date: string, days: number) =>
        `Dữ liệu giá mới đến ${date}, cũ hơn ${days} ngày. Bảng dưới không phải giá hôm nay.`,
    'home.boardHeading': 'Bảng giá',
    'home.boardCaption':
        'Cổ phiếu: giá phiên gần nhất theo nghìn đồng, thay đổi so với tham chiếu, khối lượng và khả năng giá tăng trong 1 tuần',
    'board.name': 'Công ty',
    'breadth.heading': 'Độ rộng thị trường',
    'breadth.scope': (exchanges: number, date: string) => `${exchanges} sàn · ${date}`,
    'breadth.up': 'Tăng',
    'breadth.unchanged': 'Đứng giá',
    'breadth.down': 'Giảm',
    'breadth.bar': (up: number, same: number, down: number) =>
        `${up} mã tăng, ${same} mã đứng giá, ${down} mã giảm`,
    'breadth.empty': 'Chưa có số liệu phiên',
    'movers.heading': 'Biến động mạnh nhất',
    'movers.exchange': 'Chọn sàn',
    'movers.gainers': (exchange: string) => `Tăng mạnh nhất · ${exchange}`,
    'movers.losers': (exchange: string) => `Giảm mạnh nhất · ${exchange}`,

    // ── Giao diện sáng / tối ───────────────────────────────────────────────────────────────
    'theme.switchToDark': 'Chuyển sang giao diện tối',
    'theme.switchToLight': 'Chuyển sang giao diện sáng',

    // ── Bảng năm kỳ hạn ────────────────────────────────────────────────────────────────────
    'forecastTable.caption':
        'Xác suất theo từng kỳ hạn và từng mục tiêu dự báo (giá tuyệt đối, so với thị trường, so với ngành), kèm phiên đích',
    'forecastTable.horizon': 'Kỳ hạn',
    'forecastTable.target': 'Mục tiêu',
    'forecastTable.probability': 'Xác suất',
    'forecastTable.complement': 'Phần bù',
    'forecastTable.targetDate': 'Phiên đích',
    'forecastTable.validationAndData': 'Kiểm chứng / dữ liệu',
    'forecastTable.evidence': 'Bằng chứng (khoảng skill)',
    'forecastTable.noInfo': 'Chưa có thông tin',
    'forecastTable.modelNumber': (value: string, headline: string) =>
        `Con số mô hình: ${value} (${headline})`,
    // ── Bảng biểu đồ giá ───────────────────────────────────────────────────────────────────
    'priceChart.heading': 'Chuyển động thị trường',
    'priceChart.subheading': 'Giá đóng cửa đã điều chỉnh & khối lượng',
    'priceChart.sessionCountLabel': 'Số phiên trên biểu đồ',
    'priceChart.adjustedClose': 'Giá đóng cửa đã điều chỉnh',
    'priceChart.sessionLine': (date: string, note: string) => `Phiên ${date} · ${note}`,
    'priceChart.ariaLabel': (symbol: string) => `Diễn biến giá điều chỉnh ${symbol}`,
    'priceChart.title': (symbol: string) => `Giá đóng cửa đã điều chỉnh của ${symbol}`,
    'priceChart.footLeft': 'Giá điều chỉnh · so sánh hai phiên gần nhất',
    'priceChart.footRight': '21P = 21 phiên giao dịch',

    // ── Bảng xác suất ──────────────────────────────────────────────────────────────────────
    'probabilityPanel.heading': 'Lăng kính xác suất',
    'probabilityPanel.methodLink': 'Tìm hiểu cách tính xác suất',
    'probabilityPanel.subheadingPrefix': 'Khả năng giá tăng sau',
    'probabilityPanel.horizonControl': 'Kỳ hạn dự báo',
    'probabilityPanel.sessionsShort': 'phiên',
    'probabilityPanel.methodAndLimits': 'Hiểu phương pháp & giới hạn',

    // ── Thẻ meta ───────────────────────────────────────────────────────────────────────────
    'meta.defaultDescription':
        'Nghiên cứu xác suất tăng và không tăng của thị trường, ngành và cổ phiếu Việt Nam.',
    'meta.ogImageAlt': 'MERIX — Một góc nhìn. Nhiều xác suất.',

    // ── Cảnh báo mức kiểm chứng ────────────────────────────────────────────────────────────
    'validationBanner.NOT_VALIDATED':
        'Chưa có đủ dự báo đã chấm điểm để nói mô hình này tốt hay không. Con số bên dưới là kết quả tính toán, không phải kết quả đã được kiểm chứng.',
    'validationBanner.BASELINE_ONLY':
        'Mô hình này KHÔNG tốt hơn baseline (tần suất tăng trong quá khứ). Dùng nó thay cho baseline không có cơ sở.',
    'validationBanner.VALIDATED_EXPLORATORY':
        'Đã kiểm chứng trên dữ liệu quá khứ, nhưng cùng dữ liệu đó đã được xem nhiều lần trong quá trình phát triển. Chưa có kiểm chứng tiến cứu.',
    'validationBanner.VALIDATED_PROSPECTIVE':
        'Đã kiểm chứng tiến cứu: dự báo được phát ra trước khi biết kết quả.',
    'validationBanner.DEGRADED':
        'Calibration của mô hình đã trôi khỏi mức chấp nhận được. Xác suất bên dưới có thể lệch hệ thống.',

    'forecastTable.footnote':
        '<strong>"Không tăng" là phần bù của "tăng"</strong>, nên nó bao gồm cả trường hợp giá đi ngang. Đây <strong>không phải</strong> xác suất giảm. Dòng <strong>"So với thị trường"</strong> và <strong>"So với ngành"</strong> trả lời một câu hỏi khác (có vượt đối chiếu không) và <strong>không cho biết giá lên hay xuống</strong>; đừng đọc chúng như xác suất tăng. Phiên đích là ước lượng theo ngày làm việc; ngày chính xác phụ thuộc lịch nghỉ lễ chưa biết, và sẽ được ghi lại đúng khi dự báo được chấm điểm.',
} as const;

/**
 * Hình dạng mà mọi locale phải khớp.
 *
 * **Không** phải `typeof vi`. `as const` biến mỗi chuỗi thành một literal type, nên `typeof vi`
 * sẽ đòi `en` chứa đúng từng chữ tiếng Việt — vô nghĩa. Phép ánh xạ dưới đây **nới** chuỗi về
 * `string` nhưng **giữ nguyên chữ ký hàm**, nên hai thứ cần kiểm vẫn được kiểm: đủ khoá, và
 * đúng tham số.
 */
export type Catalog = {
    [K in keyof typeof vi]: (typeof vi)[K] extends (...args: infer P) => string
        ? (...args: P) => string
        : string;
};

/** Mọi khoá dịch hợp lệ. */
export type MessageKey = keyof Catalog;
