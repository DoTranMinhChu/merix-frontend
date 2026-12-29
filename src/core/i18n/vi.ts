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
    // ── Thanh trên của trang công khai ─────────────────────────────────────────────────────
    'shell.market': 'Thị trường',
    'shell.watchlist': 'Danh mục theo dõi',
    'shell.method': (app: string) => `Cách ${app} dự báo`,
    'shell.dataThrough': 'Dữ liệu đến',
    'shell.chart': 'Biểu đồ',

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
    'load.coverage': 'Không đọc được độ phủ',
    'load.reconciliation': 'Không đọc được kết quả đối chiếu',
    'load.news': 'Không đọc được kho tin',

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
    'error.LAST_ACTIVE_ADMIN':
        'Đây là quản trị viên đang hoạt động cuối cùng nên không khoá hay hạ vai trò được.',
    'error.CANNOT_CHANGE_SELF': 'Bạn không đổi vai trò hay khoá chính mình được.',

    // ── Tài khoản, phần mã trình duyệt nạp chậm ở mọi trang (`src/account/{prompts,names}`) ────
    'account.signOutKept':
        'Một số thay đổi chưa được lưu lên tài khoản. Nếu đăng xuất, chúng ở lại máy này và được gửi khi bạn đăng nhập lại ở đây.',
    'account.signOutAnyway': 'Vẫn đăng xuất',
    'account.signOutStay': 'Ở lại',
    'account.changed':
        'Bạn đã đăng nhập, đăng xuất hoặc đổi tài khoản ở một thẻ khác. Tải lại trang trước khi làm tiếp.',
    'account.reload': 'Tải lại',
    'account.data.watchlists': 'Danh mục theo dõi',
    'account.data.workspace': 'Bố cục biểu đồ',
    'account.data.chartTemplates': 'Mẫu biểu đồ',
    'account.data.drawingTemplates': 'Mẫu hình vẽ',
    'account.data.drawingFavourites': 'Công cụ vẽ ưa thích',
    'account.data.indicatorFavourites': 'Chỉ báo ưa thích',
    'account.data.indicatorSets': 'Bộ chỉ báo',
    'account.data.shortcuts': 'Phím tắt',
    'account.data.assetChart': 'Cài đặt biểu đồ ở trang mã',
    'account.data.drawings': (symbol: string) => `Hình vẽ của ${symbol}`,
    'account.data.kept': 'Thay đổi chưa gửi từ lần trước',
    'account.data.other': 'Dữ liệu khác',
    'account.data.more': (names: string, n: number) => `${names} và ${n} mục khác`,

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
    'priceBar.label': (symbol: string) => `Thông tin giá ${symbol}`,
    'priceBar.ref': 'Tham chiếu',
    'priceBar.ceil': 'Trần',
    'priceBar.floor': 'Sàn',
    'priceBar.open': 'Mở cửa',
    'priceBar.high': 'Cao nhất',
    'priceBar.low': 'Thấp nhất',
    'priceBar.volume': 'Khối lượng',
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

    // ── Thư viện chỉ báo (`/library`, `/indicator/[slug]`) ─────────────────────────────────
    'shell.library': 'Thư viện',
} as const;

/**
 * Hình dạng mà mọi locale phải khớp.
 *
 * **Không** phải `typeof vi`. `as const` biến mỗi chuỗi thành một literal type, nên `typeof vi`
 * sẽ đòi `en` chứa đúng từng chữ tiếng Việt — vô nghĩa. Phép ánh xạ dưới đây **nới** chuỗi về
 * `string` nhưng **giữ nguyên chữ ký hàm**, nên hai thứ cần kiểm vẫn được kiểm: đủ khoá, và
 * đúng tham số.
 */
export type Widen<C> = {
    [K in keyof C]: C[K] extends (...args: infer P) => string ? (...args: P) => string : string;
};
export type Catalog = Widen<typeof vi>;

/** Mọi khoá dịch hợp lệ. */
export type MessageKey = keyof Catalog;
