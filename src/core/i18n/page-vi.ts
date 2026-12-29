/** Chữ chỉ trang dựng ở máy chủ dùng (xem `page.ts`). Nguồn sự thật như `vi.ts`. */
import type { Widen } from './vi';

export const pageVi = {
    // ── Điều hướng và khung trang ──────────────────────────────────────────────────────────
    'nav.skipToContent': 'Bỏ qua, tới nội dung chính',
    'nav.mainNavigation': 'Điều hướng chính',
    'nav.brandHome': (app: string) => `${app} — Tổng quan`,

    // ── Tìm kiếm ───────────────────────────────────────────────────────────────────────────
    'search.placeholder': 'Tìm mã cổ phiếu, tên công ty…',
    'search.labelStock': 'Tìm cổ phiếu',

    // ── Trang chi tiết mã ──────────────────────────────────────────────────────────────────
    'asset.forecastNotReady': 'Chưa có dự báo cho mã này',
    'asset.symbolNotFound': 'Không tìm thấy mã này',
    'asset.forecastUnavailable': 'Không lấy được dự báo',
    'asset.notReadyExplanation':
        'Mã này có trong hệ thống. Dự báo được tính theo lô; dữ liệu chưa đủ sẽ không được thay ' +
        'bằng một xác suất giả định.',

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
    'jobType.CLEAN_ACCOUNT_DATA': 'Dọn mã xác nhận hết hạn và thư cũ của tài khoản',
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
    'account.signingOut': 'Đang đăng xuất…',
    // Chỉ `/account`; chữ của đồng bộ mà biểu đồ cũng nạp thì ở `src/account/i18n.ts`.
    'account.sync': 'Đồng bộ',
    'account.syncIntro':
        'Danh mục theo dõi, bố cục biểu đồ, hình vẽ, mẫu, bộ chỉ báo, phím tắt và cài đặt được lưu vào tài khoản. Mã và lệnh dùng gần đây chỉ ở máy này.',
    'account.syncIdle': (time: string) => `Đã đồng bộ lúc ${time}.`,
    'account.syncPending': (n: number) => `Còn ${n} thay đổi chờ lưu lên tài khoản.`,
    'account.syncRefused': (n: number) =>
        `${n} thay đổi không lưu được lên tài khoản, có thể vì quá lớn hoặc tài khoản đã hết chỗ. Dữ liệu vẫn ở trên máy này.`,
    'account.syncBehind':
        'Một số dữ liệu của tài khoản chưa về máy này. Hãy tải lại trang; nếu vẫn vậy, bộ nhớ trình duyệt có thể đã đầy.',
    'account.syncOffline': 'Chưa lưu được lên tài khoản. Sẽ thử lại.',
    'account.syncSignedOut': 'Phiên đăng nhập đã hết. Đăng nhập lại để lưu các thay đổi.',
    'account.backupTitle': 'Bản cũ giữ trên máy này',
    'account.backupIntro':
        'Khi bản của tài khoản thay dữ liệu trên máy này, bản cũ được giữ ở đây, kể cả sau khi đăng xuất.',
    'account.backupUnreadable':
        'Các bản cũ ở đây đã hỏng và không mở được. Hãy xoá chúng để MERIX giữ được các bản cũ sau này.',
    'account.backupNewer':
        'Các bản cũ ở đây được lưu bằng phiên bản MERIX mới hơn. Tải lại trang để xem.',
    'account.backupDownload': 'Tải về (JSON)',
    'account.backupDelete': 'Xoá tất cả bản cũ',
    'account.backupDeleteConfirm': 'Bấm lần nữa để xoá hẳn',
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

    // ── Trang mã: biểu đồ nến, thanh giá, lịch sử, thống kê, bảng theo dõi ─────────────────
    'candles.heading': 'Biểu đồ giá',
    'history.heading': 'Lịch sử giá',
    'history.caption': '12 phiên gần nhất, mới nhất ở trên',
    'history.date': 'Ngày',
    'history.close': 'Đóng cửa',
    'stats.heading': 'Thống kê 3 tháng',
    'stats.change': 'Thay đổi',
    'stats.avgVolume': 'Khối lượng trung bình 20 phiên',
    'stats.up': 'Số phiên tăng',
    'stats.down': 'Số phiên giảm',

    // ── Thẻ meta ───────────────────────────────────────────────────────────────────────────
    'meta.defaultDescription':
        'Nghiên cứu xác suất tăng và không tăng của thị trường, ngành và cổ phiếu Việt Nam.',
    'meta.ogImageAlt': 'MERIX — Một góc nhìn. Nhiều xác suất.',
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
    'library.protected': 'Ẩn công thức',
    'library.users': (_n: number, shown: string) => `${shown} người dùng`,
    // Hai nửa của "Dựa trên <tên> của <tác giả>": tên nằm trong `<bdi>` riêng.
    'library.basedOn': 'Dựa trên',
    'library.by': 'của',
    'indicatorPage.kind.series': 'Chuỗi giá',
    'indicatorPage.kind.number': 'Số thực',
    'indicatorPage.kind.int': 'Số nguyên',
    'indicatorPage.kind.bool': 'Đúng/sai',
    'indicatorPage.kind.string': 'Chữ',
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
    'indicatorPage.runsOnServer': 'Công thức này gọi một chỉ báo ẩn nên được tính trên máy chủ.',
    'indicatorPage.protectedTitle': 'Tác giả giữ kín công thức này',
    'indicatorPage.protectedBody':
        'Bạn vẫn thêm được vào biểu đồ và gọi nó trong công thức của mình. MERIX tính trên máy ' +
        'chủ và chỉ gửi về kết quả.',
    'indicatorPage.protectedCall': 'Gọi trong công thức của bạn',
    'indicatorPage.versions': 'Phiên bản',
    'indicatorPage.lineage': 'Nguồn gốc',
    'indicatorPage.basedOn': 'Dựa trên',
    'indicatorPage.imports': 'Đang gọi',
    'indicatorPage.importedBy': (shown: string) => `Đang được gọi bởi (${shown})`,
    'indicatorPage.forks': (shown: string) => `Các bản sửa (${shown})`,
    'indicatorPage.none': 'Không có',
    'indicatorPage.removedRef': 'Chỉ báo đã bị gỡ',
} as const;

export type PageCatalog = Widen<typeof pageVi>;
