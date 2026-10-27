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
    'nav.navigation': 'Điều hướng',
    'nav.mainNavigation': 'Điều hướng chính',
    'nav.openNavigation': 'Mở điều hướng',
    'nav.overview': 'Tổng quan',
    'nav.exploreMarket': 'Khám phá thị trường',
    'nav.sectorAnalysis': 'Phân tích ngành',
    'nav.watchlist': 'Danh sách theo dõi',
    'nav.methodology': 'Phương pháp luận',
    'nav.administration': 'Quản trị hệ thống',
    'nav.analysisWorkspace': 'Không gian phân tích',
    'nav.analysisWorkspaceLabel': 'KHÔNG GIAN PHÂN TÍCH',
    'nav.researchLabel': 'NGHIÊN CỨU',
    'nav.researchWorkspace': 'Không gian nghiên cứu',
    'nav.vietnamMarket': 'Thị trường Việt Nam',
    'nav.personalWorkspace': 'Không gian cá nhân',
    'nav.trackedOnThisDevice': 'Theo dõi trên thiết bị này',
    'nav.brandHome': (app: string) => `${app} — Tổng quan`,

    // ── Tìm kiếm ───────────────────────────────────────────────────────────────────────────
    'search.placeholder': 'Tìm mã cổ phiếu, tên công ty…',
    'search.labelStock': 'Tìm cổ phiếu',
    'search.submit': 'Tìm kiếm',

    // ── Giao diện ──────────────────────────────────────────────────────────────────────────
    'theme.toggleLabel': 'Chuyển giao diện sáng hoặc tối',
    'theme.toggleTitle': 'Chuyển giao diện sáng / tối',

    // ── Thẻ giới thiệu phương pháp ─────────────────────────────────────────────────────────
    'promo.behindEveryProbability': 'Đằng sau mỗi xác suất',
    'promo.isAMethod': 'là một phương pháp.',
    'promo.learnMore': 'Tìm hiểu mô hình, dữ liệu và giới hạn của kết quả nghiên cứu.',
    'promo.learnModel': 'Tìm hiểu mô hình',

    // ── Chung ──────────────────────────────────────────────────────────────────────────────
    'common.notAdvice': 'Thông tin nghiên cứu, không phải tư vấn đầu tư.',
    'common.notAvailable': 'chưa có',
    'common.emptyValue': '—',
    'common.tagline': 'Probability, with perspective.',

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
    'load.generic': 'Không đọc được',

    // ── Bổ sung cho trang chủ và bảng cổ phiếu ─────────────────────────────────────────────
    'home.noscriptNote':
        'Bạn đang xem dữ liệu được dựng từ máy chủ. Bật JavaScript để đổi biểu đồ, kỳ hạn và lưu danh sách theo dõi. Có thể tìm tài sản bằng ô tìm kiếm và xem đầy đủ kỳ hạn trong trang chi tiết.',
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
