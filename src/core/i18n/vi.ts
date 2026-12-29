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
    'shell.chart': 'Biểu đồ',

    // ── Tìm kiếm ───────────────────────────────────────────────────────────────────────────
    'search.placeholder': 'Tìm mã cổ phiếu, tên công ty…',
    'search.labelStock': 'Tìm cổ phiếu',

    // ── Giao diện ──────────────────────────────────────────────────────────────────────────
    'theme.toggleLabel': 'Chuyển giao diện sáng hoặc tối',

    // ── Chung ──────────────────────────────────────────────────────────────────────────────
    'common.notAdvice': 'Thông tin nghiên cứu, không phải tư vấn đầu tư.',
    'common.notAvailable': 'chưa có',
    'common.emptyValue': '—',

    // ── Trang chủ: phần đầu ────────────────────────────────────────────────────────────────
    'home.title': 'Tổng quan',
    'home.metaDescription':
        'Không gian nghiên cứu định lượng thị trường Việt Nam: diễn biến giá, xác suất theo kỳ ' +
        'hạn và tình trạng kiểm chứng.',

    // ── Trang chi tiết mã ──────────────────────────────────────────────────────────────────
    'asset.forecastNotReady': 'Chưa có dự báo cho mã này',
    'asset.symbolNotFound': 'Không tìm thấy mã này',
    'asset.forecastUnavailable': 'Không lấy được dự báo',
    'asset.notReadyExplanation':
        'Mã này có trong hệ thống. Dự báo được tính theo lô; dữ liệu chưa đủ sẽ không được thay ' +
        'bằng một xác suất giả định.',

    // ── Lỗi tải dữ liệu ────────────────────────────────────────────────────────────────────
    'load.marketIndices': 'Không tải được chỉ số thị trường',
    'load.alerts': 'Không đọc được cảnh báo',
    'load.jobs': 'Không đọc được danh sách job',
    'load.sources': 'Không đọc được danh sách nguồn',
    'load.sourceHealth': 'Không đọc được sức khoẻ tuyến nguồn',
    'load.generic': 'Không đọc được',

    // ── Bổ sung cho trang chủ và bảng cổ phiếu ─────────────────────────────────────────────
    'home.noscriptNote':
        'Bật JavaScript để đổi sàn của bảng tăng/giảm, xem thêm mã và lưu danh sách theo dõi. Không có JavaScript vẫn tìm được mã bằng ô tìm kiếm.',
    'home.allStocks': 'Tất cả cổ phiếu',
    'home.watching': 'Đang theo dõi',
    'home.filterBySector': 'Lọc theo ngành',
    'home.allSectors': 'Tất cả ngành',
    'home.showMore': 'Xem thêm',
    'home.watchlistNote': 'Danh sách theo dõi được lưu trên trình duyệt này, tối đa 100 mã.',
    'table.watch': 'Theo dõi',
    'home.searchResultsFor': (q: string) => `Kết quả cho “${q}”`,
    'home.showingAssets': (n: number) => `Hiển thị ${n} tài sản`,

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
    'admin.users.title': 'Tài khoản',
    'admin.users.intro':
        'Mọi tài khoản. Chỉ vai trò <strong>Quản trị</strong> vào được khu quản trị. Vai trò mới có hiệu lực ở lần làm mới phiên kế tiếp của tài khoản đó. Khoá một tài khoản thì tài khoản đó bị đăng xuất và không đăng nhập lại được.',
    'admin.users.empty': 'Chưa có tài khoản nào.',
    'admin.users.caption':
        'Tài khoản: email, tên người dùng, tên, vai trò, trạng thái, ngày xác minh và ngày tạo',
    'admin.users.email': 'Email',
    'admin.users.name': 'Tên hiển thị',
    'admin.users.status': 'Trạng thái',
    'admin.users.active': 'Đang hoạt động',
    'admin.users.inactive': 'Đã khoá',
    'admin.users.role': 'Vai trò',
    'admin.users.roleFor': (email: string) => `Vai trò của ${email}`,
    'admin.users.role.user': 'Người dùng',
    'admin.users.role.moderator': 'Kiểm duyệt',
    'admin.users.role.admin': 'Quản trị',
    'admin.users.save': 'Lưu',
    'admin.users.selfLocked': 'Không tự đổi vai trò hay khoá chính mình.',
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
    'jobType.RUN_VALIDATION': 'Tổng hợp điểm kiểm chứng (Brier, skill) theo phiên bản mô hình',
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
    'jobWarning.allAbstained': (n: number) => `${n} dòng chưa có dự báo, 0 dòng phát được`,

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
    'asset.metaDescription': (symbol: string) =>
        `Giá điều chỉnh và xác suất tăng / không tăng của ${symbol} theo 5 mức thời gian nắm giữ.`,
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
    'auth.signIn': 'Đăng nhập',
    'auth.email': 'Email',
    'auth.password': 'Mật khẩu',
    'auth.bothRequired': 'Nhập cả email và mật khẩu.',

    // ── Tài khoản ──────────────────────────────────────────────────────────────────────────
    'account.signInTitle': 'Đăng nhập MERIX',
    'account.signInIntro':
        'Đăng nhập để danh mục theo dõi, bố cục biểu đồ và hình vẽ đi theo bạn sang mọi máy. Không đăng nhập vẫn dùng được mọi biểu đồ.',
    'account.signUp': 'Tạo tài khoản',
    'account.noAccount': 'Chưa có tài khoản?',
    'account.haveAccount': 'Đã có tài khoản?',
    'account.forgotLink': 'Quên mật khẩu?',
    'account.handle': 'Tên người dùng',
    'account.handleHint':
        '3–24 ký tự: chữ thường không dấu, số hoặc dấu gạch dưới, bắt đầu bằng chữ. Dùng làm đường dẫn trang tác giả.',
    'account.displayName': 'Tên hiển thị',
    'account.passwordHint': 'Ít nhất 10 ký tự.',
    'account.newPassword': 'Mật khẩu mới',
    'account.confirmPassword': 'Nhập lại mật khẩu mới',
    'account.passwordMismatch': 'Hai mật khẩu không khớp.',
    'account.checkInbox': (email: string) =>
        `Đã gửi thư tới ${email}. Mở thư, bấm liên kết rồi nhập mật khẩu: email được xác minh và bạn được đăng nhập.`,
    'account.openLinkAgain': 'Trang này không còn giữ liên kết. Hãy mở lại liên kết trong thư.',
    'account.resend': 'Gửi lại thư xác minh',
    'account.resent': 'Nếu email này đang chờ xác minh, thư mới đã được gửi.',
    'account.verifyTitle': 'Xác minh email',
    'account.verifyIntro': 'Nhập mật khẩu bạn đã đặt khi đăng ký để hoàn tất xác minh.',
    'account.verifyPasswordWrong': 'Mật khẩu không khớp với lần đăng ký gần nhất bằng email này.',
    'account.forgotTitle': 'Quên mật khẩu',
    'account.forgotIntro':
        'Nhập email của tài khoản. Chúng tôi sẽ gửi liên kết đặt lại mật khẩu, dùng được trong 1 giờ.',
    'account.sendLink': 'Gửi liên kết',
    'account.forgotSent': 'Nếu email này có tài khoản, thư đặt lại mật khẩu đã được gửi.',
    'account.resetTitle': 'Đặt mật khẩu mới',
    'account.resetButton': 'Đặt mật khẩu',
    'error.LOGIN_FAILED': 'Email hoặc mật khẩu không đúng.',
    'error.EMAIL_NOT_VERIFIED': 'Email chưa được xác minh. Mở thư xác minh, hoặc gửi lại thư.',
    'error.RATE_LIMITED': 'Bạn thử quá nhiều lần. Đợi vài phút rồi thử lại.',
    'error.HANDLE_TAKEN': 'Tên người dùng này đã có người dùng.',
    'error.HANDLE_INVALID':
        'Tên người dùng cần 3–24 ký tự: chữ thường không dấu, số hoặc dấu gạch dưới, bắt đầu bằng chữ.',
    'error.HANDLE_RESERVED': 'Tên người dùng này được giữ cho hệ thống.',
    'error.DISPLAY_NAME_INVALID': 'Tên hiển thị cần 1–50 ký tự.',
    'error.EMAIL_INVALID': 'Email không hợp lệ.',
    'error.PASSWORD_TOO_SHORT': 'Mật khẩu cần ít nhất 10 ký tự.',
    'error.PASSWORD_TOO_LONG': 'Mật khẩu dài tối đa 128 ký tự.',
    'error.PASSWORD_SAME_AS_IDENTITY': 'Mật khẩu không được trùng email hay tên người dùng.',
    'error.PASSWORD_WRONG': 'Mật khẩu hiện tại không đúng.',
    'error.TOKEN_INVALID': 'Liên kết đã hết hạn hoặc đã được dùng. Hãy yêu cầu liên kết mới.',
    // ── Trang tài khoản, thanh trên và `/admin/users` ──────────────────────────────────────
    'account.title': 'Tài khoản',
    'account.menu': (handle: string) => `Tài khoản: @${handle}`,
    'account.profile': 'Hồ sơ',
    'account.save': 'Lưu',
    'account.saved': 'Đã lưu.',
    'account.emailReadOnly': 'Email (chưa đổi được)',
    'account.changePassword': 'Đổi mật khẩu',
    'account.currentPassword': 'Mật khẩu hiện tại',
    'account.passwordChanged': 'Đã đổi mật khẩu. Mọi thiết bị khác đã bị đăng xuất.',
    'account.passwordConflict': 'Mật khẩu vừa được đổi ở nơi khác. Hãy thử lại.',
    'account.verified': 'Email đã được xác minh. Chào mừng bạn tới MERIX.',
    'account.resetDone': 'Đã đặt mật khẩu mới. Mọi thiết bị khác đã bị đăng xuất.',
    'account.adminRequired': 'Khu vực này chỉ dành cho quản trị.',
    'account.adminLink': 'Khu quản trị',
    'account.signOut': 'Đăng xuất',
    'account.signOutNote': 'Đăng xuất sẽ xoá dữ liệu tài khoản khỏi trình duyệt này.',
    'admin.users.handle': 'Tên người dùng',
    'admin.users.lock': 'Khoá',
    'admin.users.unlock': 'Mở khoá',
    'admin.users.verifiedAt': 'Xác minh',
    'admin.users.createdAt': 'Ngày tạo',
    'admin.users.search': 'Tìm theo email, tên hay tên người dùng',
    'admin.users.searchButton': 'Tìm',
    'admin.users.noMatch': 'Không có tài khoản nào khớp.',
    'admin.users.nextPage': 'Trang sau',
    'admin.users.lockedNotice': (email: string) =>
        `Đã khoá ${email}. Mọi phiên của tài khoản đã bị thu hồi.`,
    'admin.users.unlockedNotice': (email: string) => `Đã mở khoá ${email}.`,
    'error.LAST_ACTIVE_ADMIN':
        'Đây là quản trị viên đang hoạt động cuối cùng nên không khoá hay hạ vai trò được.',
    'error.CANNOT_CHANGE_SELF': 'Bạn không đổi vai trò hay khoá chính mình được.',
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
    'validation.BASELINE_ONLY': 'Không hơn tần suất tăng trong quá khứ',
    'validation.VALIDATED_EXPLORATORY': 'Kiểm chứng sơ bộ',
    'validation.VALIDATED_PROSPECTIVE': 'Đã kiểm chứng',
    'validation.DEGRADED': 'Đang lệch so với thực tế',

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
        'Con số này khác đoán 50/50 một cách rõ ràng. Vẫn có sai số, không phải điều chắc chắn.',
    'reliability.conclusion.no-signal': 'Con số này còn quá gần 50/50 để mang ý nghĩa.',
    // Chỉ cho dòng kiểm chứng sơ bộ: `classify` coi nó là đã kiểm chứng, câu này nói rõ mức độ.
    'reliability.preliminary':
        'Mới kiểm tra trên số liệu quá khứ, chưa được xác nhận bằng các dự báo đưa ra trước khi biết kết quả.',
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
    'evidence.binNoRate': (n: number) => `${n} lần chấm, nhưng không có tỷ lệ đo được`,
    'evidence.shortWarning': 'Bằng chứng không nói về mã này',

    // ── Khối xác suất ──────────────────────────────────────────────────────────────────────
    'probability.noResultForHorizon': 'Chưa có kết quả cho thời gian nắm giữ này.',
    'probability.noForecast': 'Chưa có dự báo',
    'probability.noForecastTitle': 'Chưa có dòng dự báo tuyệt đối cho tài sản này',
    'probability.unknownTarget': 'Không rõ mục tiêu',

    // ── Bảng danh sách ─────────────────────────────────────────────────────────────────────
    'table.watchAsset': (symbol: string) => `Theo dõi ${symbol}`,
    'table.unwatchAsset': (symbol: string) => `Bỏ theo dõi ${symbol}`,

    // ── Không gian làm việc (chạy trong trình duyệt) ───────────────────────────────────────
    'load.stocks': 'Đang tải dữ liệu…',
    'load.priceShort': 'Đang tải giá…',
    'load.failedData': 'Không tải được dữ liệu.',
    'load.failedPrices': 'Không tải được giá.',
    'load.failedListHtml':
        'Không thể tải danh sách. <button type="button" class="chip" id="retry-stocks">Thử lại</button>',
    'workspace.savedOnDevice': 'Danh sách được lưu trên thiết bị này.',
    'workspace.watchlistEmpty': 'Chưa theo dõi mã nào. Nhấn ngôi sao cạnh cổ phiếu để lưu.',
    'workspace.noMatch': 'Không có tài sản khớp bộ lọc.',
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
    'chart.noPriceData': 'Chưa có dữ liệu giá',
    'chart.captionLoaded': (first: string, last: string) => `Biểu đồ giá từ ${first} đến ${last}`,
    'chart.openFull': 'Mở biểu đồ đầy đủ',
    'chart.pageTitle': (s: string) => `Biểu đồ ${s}`,
    'chart.unknownSymbol': (s: string) => `Không có mã ${s}`,
    'chart.openDefault': 'Mở biểu đồ VNINDEX',
    'chart.terminal': 'Vùng biểu đồ',
    'chart.timeframes': 'Khung nến',
    'chart.tf.1D': 'D',
    'chart.tf.1W': 'T',
    'chart.tf.1M': 'Th',
    'chart.tfName.1D': 'Nến ngày',
    'chart.tfName.1W': 'Nến tuần',
    'chart.tfName.1M': 'Nến tháng',
    'chart.types': 'Kiểu biểu đồ',
    'chart.type.candlestick': 'Nến',
    'chart.type.bar': 'Thanh',
    'chart.type.line': 'Đường',
    'chart.type.area': 'Vùng',
    'chart.ranges': 'Mốc thời gian',
    'chart.range.1M': '1T',
    'chart.range.3M': '3T',
    'chart.range.6M': '6T',
    'chart.range.1Y': '1N',
    'chart.range.5Y': '5N',
    'chart.range.ALL': 'Tất cả',
    'chart.rangeName.1M': '1 tháng',
    'chart.rangeName.3M': '3 tháng',
    'chart.rangeName.6M': '6 tháng',
    'chart.rangeName.1Y': '1 năm',
    'chart.rangeName.5Y': '5 năm',
    'chart.rangeName.ALL': 'Toàn bộ lịch sử',
    'chart.indicators': 'Chỉ báo',
    'chart.volume': 'Khối lượng',
    // Một ký tự trên trục thời gian: C là cổ tức, P là phát hành thêm.
    'chart.event.DIV': 'C',
    'chart.event.ISS': 'P',

    // ── Trang mã: biểu đồ nến, thanh giá, lịch sử, thống kê, bảng theo dõi ─────────────────
    'candles.heading': 'Biểu đồ giá',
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
    'watchBoard.empty':
        'Chưa theo dõi mã nào. Bấm “Theo dõi” trên trang của một cổ phiếu để thêm vào bảng.',
    'watchBoard.noData': 'Không có số liệu giá cho các mã đang theo dõi.',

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

    // ── Thẻ meta ───────────────────────────────────────────────────────────────────────────
    'meta.defaultDescription':
        'Nghiên cứu xác suất tăng và không tăng của thị trường, ngành và cổ phiếu Việt Nam.',
    'meta.ogImageAlt': 'MERIX — Một góc nhìn. Nhiều xác suất.',

    // ── Thư viện chỉ báo (`/library`, `/indicator/[slug]`) ─────────────────────────────────
    'shell.library': 'Thư viện',
    'library.title': 'Thư viện chỉ báo',
    'library.description': 'Chỉ báo biểu đồ do người dùng MERIX viết và chia sẻ.',
    'library.searchLabel': 'Tìm theo tên hoặc tác giả',
    'library.categoryLabel': 'Loại chỉ báo',
    'library.allCategories': 'Mọi loại',
    'library.category.TREND': 'Xu hướng',
    'library.category.MOMENTUM': 'Dao động',
    'library.category.VOLATILITY': 'Biến động',
    'library.category.VOLUME': 'Khối lượng',
    'library.category.OTHER': 'Khác',
    'library.sortLabel': 'Sắp xếp',
    'library.sort.popular': 'Dùng nhiều',
    'library.sort.new': 'Mới nhất',
    'library.apply': 'Tìm',
    'library.tooShort': 'Nhập ít nhất 2 ký tự để tìm.',
    'library.empty': 'Không tìm thấy chỉ báo nào.',
    'library.next': 'Trang sau',
    'library.open': 'Mã nguồn mở',
    'library.users': (_n: number, shown: string) => `${shown} người dùng`,
    'library.basedOn': (name: string, author: string) => `Dựa trên ${name} của ${author}`,
    'library.basedOnRemoved': 'Dựa trên một chỉ báo đã bị gỡ',
    'indicatorPage.title': 'Chỉ báo',
    'indicatorPage.back': 'Về thư viện',
    'indicatorPage.notFound': 'Không tìm thấy chỉ báo này.',
    'indicatorPage.removed': 'Chỉ báo này đã bị gỡ khỏi MERIX.',
    'indicatorPage.unlisted': 'Tác giả đã gỡ khỏi thư viện',
    'indicatorPage.add': 'Thêm vào biểu đồ',
    'indicatorPage.fork': 'Tạo bản sửa',
    'indicatorPage.about': 'Mô tả',
    'indicatorPage.noDescription': 'Chưa có mô tả.',
    'indicatorPage.params': 'Tham số',
    'indicatorPage.noParams': 'Không có tham số.',
    'indicatorPage.paramName': 'Tên',
    'indicatorPage.paramType': 'Kiểu',
    'indicatorPage.paramDefault': 'Mặc định',
    'indicatorPage.paramMin': 'Nhỏ nhất',
    'indicatorPage.paramMax': 'Lớn nhất',
    'indicatorPage.source': 'Mã nguồn',
    'indicatorPage.versions': 'Phiên bản',
    'indicatorPage.lineage': 'Nguồn gốc',
    'indicatorPage.basedOn': 'Dựa trên',
    'indicatorPage.imports': 'Đang gọi',
    'indicatorPage.importedBy': (shown: string) => `Đang được gọi bởi (${shown})`,
    'indicatorPage.forks': (shown: string) => `Các bản sửa (${shown})`,
    'indicatorPage.none': 'Không có',
    'indicatorPage.removedRef': 'Chỉ báo đã bị gỡ',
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
