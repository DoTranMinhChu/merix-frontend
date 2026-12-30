/**
 * Catalog chữ của trang cảnh báo. Cả hai thứ tiếng ở chunk nạp chậm của trang, nên không tính vào ngân
 * sách của `/chart`. `en` không có dấu tiếng Việt.
 */
import type { Locale } from '../../core/i18n';
import { editorT, type EditorKey } from './editor';

export const alertsVi = {
    'alerts.title': 'Cảnh báo',
    'alerts.tab.list': 'Đã đặt',
    'alerts.tab.fires': 'Đã báo',
    'alerts.note':
        'Xét theo giá đóng cửa, sau khi có dữ liệu của phiên. Không báo trong giờ giao dịch. Khi xảy ra, bạn thấy ở mục Thông báo (biểu tượng chuông ở đầu trang). Chưa gửi thư hay tin nhắn điện thoại.',
    'alerts.newPrice': 'Đặt cảnh báo giá cho {symbol}',
    'alerts.loading': 'Đang tải…',
    'alerts.loadFailed': 'Chưa tải được danh sách. Kiểm tra mạng rồi thử lại.',
    'alerts.retry': 'Thử lại',
    'alerts.empty':
        'Bạn chưa có cảnh báo nào. Bấm nút ở trên để đặt theo giá của mã đang xem. Muốn đặt theo hình vẽ hay chỉ báo: bấm chuột phải (hoặc chạm giữ) lên biểu đồ hay lên một hình vẽ, hoặc mở menu của một chỉ báo, rồi chọn đặt cảnh báo.',
    'alerts.quota': '{count}/50 cảnh báo, {formulas}/20 có chỉ báo hoặc công thức.',
    'alerts.noFires': 'Chưa có lần báo nào. Trang này giữ 100 lần gần nhất, tối đa 180 ngày.',
    'alerts.guest':
        'Cảnh báo được máy chủ xét sau mỗi phiên và gửi vào mục thông báo của bạn, nên cần có tài khoản.',
    'alerts.guestKept':
        'Cảnh báo bạn đang điền được giữ lại. Đăng nhập xong, mở lại trang Cảnh báo để lưu (trên điện thoại: bấm "Thêm", rồi "Cảnh báo").',
    'alerts.signIn': 'Đăng nhập',
    'alerts.signInToSave': 'Đăng nhập để lưu cảnh báo',
    'alerts.accountChanged':
        'Trình duyệt đã sang tài khoản khác hoặc đã đăng xuất ở thẻ khác. Tải lại trang để xem đúng cảnh báo.',
    'alerts.reload': 'Tải lại trang',

    'alerts.what.close': 'Giá đóng cửa',
    'alerts.what.unnamed': 'Không tên',
    'alerts.what.line': '“{name}”',
    'alerts.is.CROSS': '{what} cắt {level}',
    'alerts.is.CROSS_UP': '{what} cắt lên {level}',
    'alerts.is.CROSS_DOWN': '{what} cắt xuống {level}',
    'alerts.is.ABOVE': '{what} cao hơn {level}',
    'alerts.is.BELOW': '{what} thấp hơn {level}',
    'alerts.is.FORMULA': '“{name}” thoả điều kiện',
    'alerts.was': '{what} thoả điều kiện đặt lúc đó',

    'alerts.state.ACTIVE': 'Đang theo dõi',
    'alerts.state.PAUSED': 'Đang tạm dừng',
    'alerts.state.FIRED': 'Đã báo xong',
    'alerts.state.STOPPED': 'Đã dừng',
    'alerts.state.waiting': 'Đang chờ giá điều chỉnh',
    'alerts.checked': 'Đã xét tới phiên {session}.',
    'alerts.waiting':
        'Lịch sử giá của {symbol} đang được tính lại, có khi mất vài ngày. Có đủ giá thì cảnh báo tự được xét tiếp, bạn không cần làm gì.',
    'alerts.lastFire': 'Lần báo gần nhất: phiên {session}, giá đóng cửa {close}.',
    'alerts.lastFireWas':
        'Lần báo gần nhất: phiên {session}, giá đóng cửa {close}, theo điều kiện lúc đó: {what}.',
    'alerts.paused': 'Các phiên trong lúc tạm dừng không được xét.',
    'alerts.fired': 'Không theo dõi tiếp.',
    'alerts.stop.REMOVED':
        'Chỉ báo này, hoặc một chỉ báo nó gọi, đã bị gỡ khỏi MERIX. Hãy xoá cảnh báo này rồi đặt lại bằng chỉ báo khác.',
    'alerts.stop.FAILED':
        'Công thức báo lỗi hoặc chạy quá lâu nhiều lần liền. Bấm "Thử lại" để xét tiếp. Nếu bạn đã sửa công thức, hãy xoá cảnh báo này rồi đặt lại, vì nó giữ bản công thức cũ.',
    'alerts.stop.total':
        'Riêng chỉ báo cộng dồn như OBV thì không so với một mức cố định được, và thử lại cũng vậy. Hãy xoá cảnh báo này, rồi đặt bằng một công thức so nó với trung bình 20 phiên của chính nó.',
    'alerts.stop.DELISTED':
        '{symbol} đã huỷ niêm yết nên không còn phiên mới để xét. Bạn có thể xoá cảnh báo này.',
    'alerts.stop.EXPIRED': 'Đã hết hạn sau phiên {date}. Bấm "Đặt hạn mới" nếu muốn theo dõi tiếp.',
    'alerts.stop.unknown': 'Cảnh báo này không còn được xét. Hãy xoá rồi đặt lại.',
    'alerts.each': 'Báo mỗi lần xảy ra',
    'alerts.until': 'Hết hạn sau {date}',
    'alerts.pinned': 'Chỉ báo {name}, bản {version}',

    'alerts.open': 'Mở {symbol} trên biểu đồ',
    'alerts.pause': 'Tạm dừng',
    'alerts.resume.PAUSED': 'Bật lại',
    'alerts.resume.FIRED': 'Theo dõi lại',
    'alerts.resume.STOPPED': 'Thử lại',
    'alerts.newExpiry': 'Đặt hạn mới',
    'alerts.edit': 'Sửa',
    'alerts.delete': 'Xoá',
    'alerts.deleted': 'Đã xoá cảnh báo trên {symbol}.',
    'alerts.undo': 'Hoàn tác',
    'alerts.about': '{action}: {symbol}, {what}',
    'alerts.fireLine': 'Giá đóng cửa {close}',
    'alerts.fireLevel': 'Giá đóng cửa {close}, mức {level}',

    'alerts.form.new': 'Cảnh báo mới trên {symbol}',
    'alerts.form.edit': 'Sửa cảnh báo trên {symbol}',
    'alerts.form.close': 'Bỏ, không lưu',
    'alerts.ask': 'Cảnh báo đang điền dở chưa được lưu. Bỏ nó để mở biểu mẫu khác cho {symbol}?',
    'alerts.ask.keep': 'Giữ bản đang điền',
    'alerts.ask.discard': 'Bỏ và mở biểu mẫu mới',
    'alerts.form.against': 'So với',
    'alerts.form.against.close': 'Giá đóng cửa',
    'alerts.form.against.level': 'Một mức cố định',
    'alerts.form.against.total':
        'Công thức của chỉ báo này có phần cộng dồn từ nến đầu được tải, nên số trên biểu đồ có thể khác số MERIX dùng để xét. Vì vậy không so với một mức cố định được. So với giá đóng cửa thì MERIX cũng xét theo số của mình, không theo đường trên biểu đồ.',
    'alerts.form.totalOnly':
        'Chưa đặt được cảnh báo cho chỉ báo này. Công thức của chỉ báo này có phần cộng dồn từ nến đầu được tải, nên số trên biểu đồ có thể khác số MERIX dùng để xét. Nó cũng không cùng đơn vị với giá. Hãy viết một công thức so nó với trung bình 20 phiên của chính nó, rồi bấm "Đặt cảnh báo" trong trình soạn. Ví dụ với OBV:',
    'alerts.form.condition': 'Điều kiện',
    'alerts.when.CROSS': 'Cắt, từ hướng nào cũng báo',
    'alerts.when.CROSS_UP': 'Cắt lên',
    'alerts.when.CROSS_DOWN': 'Cắt xuống',
    'alerts.when.ABOVE': 'Cao hơn',
    'alerts.when.BELOW': 'Thấp hơn',
    'alerts.form.crossHelp': 'Đúng bằng mức cũng tính là cắt.',
    'alerts.form.sideHelp':
        'Báo khi điều kiện bắt đầu đúng, kể cả ngay ở phiên tới nếu nó đang đúng sẵn.',
    'alerts.form.level': 'Mức',
    'alerts.form.levelVND': 'Mức giá (nghìn đồng)',
    'alerts.form.levelPOINT': 'Mức (điểm)',
    'alerts.form.last': 'Giá đóng cửa gần nhất: {close}.',
    'alerts.form.adjusts': 'Mức tự đổi theo giá điều chỉnh khi có cổ tức hay chia tách.',
    'alerts.form.far':
        'Mức này cách giá gần nhất ({close}) hơn 50%. Hãy kiểm tra lại số vừa nhập; vẫn lưu được.',
    'alerts.form.lineLevel':
        'Mức của đường ở phiên tới: khoảng {level}. Đường nghiêng thì mức đổi theo từng phiên.',
    'alerts.form.lineLater':
        'Đường này chưa có mức ở phiên tới, nên chưa báo được cho tới khi có phiên nằm dưới nó.',
    'alerts.form.copied':
        'Cảnh báo giữ đường như lúc này. Kéo hay xoá hình vẽ sau đó không làm đổi cảnh báo.',
    'alerts.form.formula':
        'Báo khi điều kiện filter() của công thức bắt đầu đúng, kể cả ngay ở phiên tới nếu nó đang đúng sẵn.',
    'alerts.form.formulaKept':
        'Cảnh báo giữ công thức và tham số như lúc bạn bấm nút cảnh báo. Sửa sau đó thì phải đặt lại cảnh báo.',
    'alerts.form.repeat': 'Số lần báo',
    'alerts.form.once': 'Báo một lần rồi dừng',
    'alerts.form.each': 'Báo mỗi lần xảy ra',
    'alerts.form.expiresOn': 'Phiên cuối được xét (bỏ trống nếu không có hạn)',
    'alerts.form.message': 'Lời nhắn cho mình (không bắt buộc)',
    'alerts.form.save': 'Lưu cảnh báo',
    'alerts.form.saveEdit': 'Lưu thay đổi',
    'alerts.form.saveResume': 'Lưu và theo dõi lại',
    'alerts.form.saving': 'Đang lưu…',
    'alerts.form.savingFormula': 'Đang chạy thử công thức rồi lưu…',

    'alerts.problem.weekly':
        'Chưa lưu được cảnh báo này: đường đang thấy được vẽ trên khung khác nến ngày, hoặc trên kiểu nến biến đổi. Cảnh báo xét trên nến ngày thường, và ở đó đường này có mức khác. Hãy chuyển biểu đồ sang khung ngày với kiểu nến thường rồi đặt lại.',
    'alerts.problem.level': 'Nhập một con số, ví dụ 47.05.',
    'alerts.problem.positive': 'Mức giá phải lớn hơn 0.',
    'alerts.problem.expiresOn': 'Chọn một ngày sau phiên gần nhất, hoặc bỏ trống.',
    'alerts.problem.message': 'Lời nhắn dài tối đa 200 ký tự và không chứa ký tự ẩn.',
    'alerts.problem.prices': 'Chưa tải được giá của mã này. Kiểm tra mạng rồi lưu lại.',

    'alerts.error.ALERT_LIMIT':
        'Mỗi tài khoản có tối đa 50 cảnh báo, trong đó tối đa 20 cảnh báo có chỉ báo hoặc công thức, tính cả cảnh báo đã báo xong và đang tạm dừng. Hãy xoá bớt ở danh sách ngay bên dưới rồi lưu lại.',
    'alerts.error.limitNow': 'Bạn đang có {count} cảnh báo, {formulas} có chỉ báo hoặc công thức.',
    'alerts.error.ALERT_DUPLICATE':
        'Bạn đã có cảnh báo giống hệt trên mã này. Xem trong danh sách bên dưới.',
    'alerts.error.ALERT_INVALID':
        'Máy chủ không nhận cảnh báo này. Hãy xem lại mức, ngày hết hạn, và mã còn giao dịch hay không.',
    'alerts.error.ALERT_LEVEL_CUMULATIVE':
        'Công thức của chỉ báo này có phần cộng dồn từ nến đầu được tải, nên không so với một mức cố định được. Hãy viết một công thức so nó với trung bình 20 phiên của chính nó, rồi bấm "Đặt cảnh báo" trong trình soạn.',
    'alerts.error.BASIS_CHANGED':
        'Giá của mã này vừa được điều chỉnh lại. Hãy xem lại mức so với giá gần nhất rồi lưu lại.',
    'alerts.error.basisLine':
        'Giá của mã này vừa được điều chỉnh lại, nên đường này không còn đúng chỗ. Hãy tải lại trang rồi đặt cảnh báo từ biểu đồ.',
    'alerts.error.BARS_CHANGED': 'Dữ liệu giá vừa đổi trong lúc lưu. Hãy lưu lại.',
    'alerts.error.NOT_CAUSAL':
        'Công thức đọc nến cuối (lastValue hoặc isLastBarOfSession), tức là biết trước giá sau này, nên không đặt cảnh báo được.',
    'alerts.error.PARAMS_INVALID':
        'Một tham số có giá trị không hợp lệ. Hãy xem lại tham số của chỉ báo hay công thức rồi đặt lại.',
    'alerts.error.PARAMS_LIMIT':
        'Hôm nay bạn đã thử hết số bộ tham số cho phép của chỉ báo ẩn. Bộ đã dùng trước đó vẫn đặt được; bộ mới thì ngày mai thử tiếp.',
    'alerts.error.RUN_TOO_HEAVY':
        'Công thức quá nặng để xét sau mỗi phiên. Hãy rút gọn công thức rồi lưu lại.',
    'alerts.error.RUN_FAILED':
        'Công thức báo lỗi khi chạy thử trên giá của mã này. Mở trình soạn để sửa rồi lưu lại.',
    'alerts.error.RUNNER_UNAVAILABLE':
        'Máy chủ đang bận nên chưa chạy thử được công thức. Cảnh báo chưa được lưu; hãy lưu lại sau giây lát.',
    'alerts.error.RATE_LIMITED':
        'Bạn đã chạy công thức quá nhiều lần trong thời gian ngắn. Đợi ít phút rồi lưu lại.',
    'alerts.error.RATE_LIMITED.minutes':
        'Bạn đã chạy công thức quá nhiều lần trong thời gian ngắn. Đợi {minutes} phút rồi lưu lại.',
    'alerts.error.SOURCE_TOO_COMPLEX': 'Công thức quá phức tạp. Hãy rút gọn rồi lưu lại.',
    'alerts.error.SOURCE_INVALID': 'Công thức đang có lỗi. Mở trình soạn để sửa rồi lưu lại.',
    'alerts.error.TEXT_INVALID': 'Công thức chứa ký tự ẩn. Mở trình soạn để sửa rồi lưu lại.',
    'alerts.error.FOREIGN_UNSUPPORTED':
        'Chưa đặt cảnh báo được bằng công thức có dùng hàm foreign.',
    'alerts.error.INDICATOR_NOT_FOUND': 'Không tìm thấy chỉ báo này trong thư viện.',
    'alerts.error.INDICATOR_REMOVED': 'Chỉ báo này, hoặc một chỉ báo nó gọi, đã bị gỡ khỏi MERIX.',
    'alerts.error.NOT_FOUND': 'Không tìm thấy mã này.',
    'alerts.error.gone': 'Cảnh báo này không còn nữa, có thể đã bị xoá ở thẻ khác.',
    'alerts.error.SIGN_IN_REQUIRED': 'Phiên đăng nhập đã hết. Hãy đăng nhập lại rồi thử lại.',
    'alerts.error.unsure':
        'Mất kết nối giữa chừng nên chưa rõ máy chủ đã nhận hay chưa. Hãy xem danh sách bên dưới rồi thử lại.',
    'alerts.error.unsureEdit':
        'Mất kết nối giữa chừng nên chưa rõ máy chủ đã nhận hay chưa. Hãy lưu lại; lưu hai lần cũng không sao.',
    'alerts.error.formula': 'Chưa dùng được công thức này: {reason}.',
    'alerts.error.changed':
        'Công thức đã được sửa hoặc nạp lại từ lúc bạn bấm nút cảnh báo, nên biểu mẫu này không lưu được nữa. Hãy bấm lại nút ấy trong menu của chỉ báo trên biểu đồ.',
    'alerts.error.edited':
        'Công thức trong trình soạn đã khác lúc bạn đưa sang đây. Mở trình soạn rồi bấm "Đặt cảnh báo" ở đó để dùng bản mới.',
    'alerts.error.broken':
        'Công thức trong trình soạn đang có lỗi. Mở trình soạn để sửa, rồi bấm "Đặt cảnh báo" ở đó.',
    'alerts.error.DATABASE_BUSY': 'Máy chủ đang bận. Chờ một lát rồi thử lại.',
    'alerts.error.UNKNOWN': 'Chưa làm được việc này (mã {code}). Hãy thử lại sau.',
};

export type AlertsKey = keyof typeof alertsVi;

export const alertsEn: Record<AlertsKey, string> = {
    'alerts.title': 'Alerts',
    'alerts.tab.list': 'Set',
    'alerts.tab.fires': 'Happened',
    'alerts.note':
        'Checked on closing prices, once the data of a session is in. Nothing is sent during trading hours. When it happens you see it under Notifications (the bell at the top of the page). No e-mail or phone message is sent.',
    'alerts.newPrice': 'Set a price alert for {symbol}',
    'alerts.loading': 'Loading…',
    'alerts.loadFailed': 'Could not load the list. Check your network and try again.',
    'alerts.retry': 'Try again',
    'alerts.empty':
        'You have no alerts yet. Press the button above to set one on the price of the symbol you are viewing. For a drawing or an indicator: right-click (or long-press) the chart or a drawing, or open the menu of an indicator, and choose to set an alert.',
    'alerts.quota': '{count}/50 alerts, {formulas}/20 with an indicator or a formula.',
    'alerts.noFires':
        'Nothing has happened yet. This page keeps the latest 100, for up to 180 days.',
    'alerts.guest':
        'The server checks alerts after every session and puts them in your notifications, so they need an account.',
    'alerts.guestKept':
        'The alert you are filling in is kept. After signing in, open the Alerts page again to save it (on a phone: tap "More", then "Alerts").',
    'alerts.signIn': 'Sign in',
    'alerts.signInToSave': 'Sign in to save the alert',
    'alerts.accountChanged':
        'Another tab signed out or switched to another account. Reload the page to see the right alerts.',
    'alerts.reload': 'Reload the page',

    'alerts.what.close': 'Closing price',
    'alerts.what.unnamed': 'Untitled',
    'alerts.what.line': '“{name}”',
    'alerts.is.CROSS': '{what} crosses {level}',
    'alerts.is.CROSS_UP': '{what} crosses above {level}',
    'alerts.is.CROSS_DOWN': '{what} crosses below {level}',
    'alerts.is.ABOVE': '{what} is above {level}',
    'alerts.is.BELOW': '{what} is below {level}',
    'alerts.is.FORMULA': '“{name}” meets its condition',
    'alerts.was': '{what} met the condition set at that time',

    'alerts.state.ACTIVE': 'Watching',
    'alerts.state.PAUSED': 'Paused',
    'alerts.state.FIRED': 'Done',
    'alerts.state.STOPPED': 'Stopped',
    'alerts.state.waiting': 'Waiting for adjusted prices',
    'alerts.checked': 'Checked up to the session of {session}.',
    'alerts.waiting':
        'The price history of {symbol} is being recalculated, which can take a few days. Checking goes on by itself once the prices are complete; there is nothing you need to do.',
    'alerts.lastFire': 'Last time: session of {session}, close {close}.',
    'alerts.lastFireWas':
        'Last time: session of {session}, close {close}, on the condition of that time: {what}.',
    'alerts.paused': 'Sessions during the pause are not checked.',
    'alerts.fired': 'No longer watching.',
    'alerts.stop.REMOVED':
        'This indicator, or one it calls, was removed from MERIX. Delete this alert and set a new one with another indicator.',
    'alerts.stop.FAILED':
        'The formula failed or ran too long several times in a row. Press "Try again" to keep checking. If you have fixed the formula, delete this alert and set it again, because it keeps the old formula.',
    'alerts.stop.total':
        'A running total such as OBV cannot be compared with a fixed level, and trying again does not change that. Delete this alert and set one with a formula that compares it with its own 20-session average.',
    'alerts.stop.DELISTED':
        '{symbol} was delisted, so there are no new sessions to check. You can delete this alert.',
    'alerts.stop.EXPIRED':
        'It expired after the session of {date}. Press "New end date" to keep watching.',
    'alerts.stop.unknown': 'This alert is no longer checked. Delete it and set it again.',
    'alerts.each': 'Tells you every time',
    'alerts.until': 'Ends after {date}',
    'alerts.pinned': 'Indicator {name}, version {version}',

    'alerts.open': 'Open {symbol} on the chart',
    'alerts.pause': 'Pause',
    'alerts.resume.PAUSED': 'Resume',
    'alerts.resume.FIRED': 'Watch again',
    'alerts.resume.STOPPED': 'Try again',
    'alerts.newExpiry': 'New end date',
    'alerts.edit': 'Edit',
    'alerts.delete': 'Delete',
    'alerts.deleted': 'Alert on {symbol} deleted.',
    'alerts.undo': 'Undo',
    'alerts.about': '{action}: {symbol}, {what}',
    'alerts.fireLine': 'Close {close}',
    'alerts.fireLevel': 'Close {close}, level {level}',

    'alerts.form.new': 'New alert on {symbol}',
    'alerts.form.edit': 'Edit alert on {symbol}',
    'alerts.form.close': 'Close without saving',
    'alerts.ask':
        'The alert you are filling in is not saved. Discard it and open another form for {symbol}?',
    'alerts.ask.keep': 'Keep what I have',
    'alerts.ask.discard': 'Discard and open the new form',
    'alerts.form.against': 'Compare with',
    'alerts.form.against.close': 'Closing price',
    'alerts.form.against.level': 'A fixed level',
    'alerts.form.against.total':
        'Part of the formula of this indicator adds up from the first bar loaded, so the number on the chart can differ from the one MERIX checks. That is why a fixed level is not offered. Against the closing price, MERIX also checks its own number, not the line on the chart.',
    'alerts.form.totalOnly':
        'An alert cannot be set on this indicator yet. Part of its formula adds up from the first bar loaded, so the number on the chart can differ from the one MERIX checks. Its unit is not that of a price either. Write a formula that compares it with its own 20-session average, then press "Set alert" in the editor. For OBV:',
    'alerts.form.condition': 'Condition',
    'alerts.when.CROSS': 'Crosses, from either side',
    'alerts.when.CROSS_UP': 'Crosses above',
    'alerts.when.CROSS_DOWN': 'Crosses below',
    'alerts.when.ABOVE': 'Is above',
    'alerts.when.BELOW': 'Is below',
    'alerts.form.crossHelp': 'Landing exactly on the level also counts as crossing.',
    'alerts.form.sideHelp':
        'Tells you when this becomes true, also at the next session if it is already true now.',
    'alerts.form.level': 'Level',
    'alerts.form.levelVND': 'Price level (thousand VND)',
    'alerts.form.levelPOINT': 'Level (points)',
    'alerts.form.last': 'Latest close: {close}.',
    'alerts.form.adjusts': 'The level moves with the adjusted prices after a dividend or a split.',
    'alerts.form.far':
        'This level is more than 50% away from the latest close ({close}). Check the number; you can still save it.',
    'alerts.form.lineLevel':
        'Level of the line at the next session: about {level}. A sloped line has another level at every session.',
    'alerts.form.lineLater':
        'This line has no level at the next session yet, so nothing can happen until a session is under it.',
    'alerts.form.copied':
        'The alert keeps the line as it is now. Moving or deleting the drawing later does not change the alert.',
    'alerts.form.formula':
        'Tells you when the filter() condition of the formula becomes true, also at the next session if it is already true now.',
    'alerts.form.formulaKept':
        'The alert keeps the formula and its inputs as they were when you pressed the alert button. If you edit them later, set the alert again.',
    'alerts.form.repeat': 'How often',
    'alerts.form.once': 'Tell me once, then stop',
    'alerts.form.each': 'Tell me every time it happens',
    'alerts.form.expiresOn': 'Last session to check (leave empty for no end)',
    'alerts.form.message': 'Note to yourself (optional)',
    'alerts.form.save': 'Save alert',
    'alerts.form.saveEdit': 'Save changes',
    'alerts.form.saveResume': 'Save and watch again',
    'alerts.form.saving': 'Saving…',
    'alerts.form.savingFormula': 'Trying the formula, then saving…',

    'alerts.problem.weekly':
        'This alert cannot be saved: the line you see is drawn on bars other than daily ones, or on a transformed bar type. Alerts are checked on normal daily bars, where this line has another level. Switch the chart to normal daily bars and set it again.',
    'alerts.problem.level': 'Enter a number, for example 47.05.',
    'alerts.problem.positive': 'The price level must be above 0.',
    'alerts.problem.expiresOn': 'Choose a day after the latest session, or leave it empty.',
    'alerts.problem.message': 'A note has at most 200 characters and no hidden ones.',
    'alerts.problem.prices':
        'Could not load the prices of this symbol. Check your network and save again.',

    'alerts.error.ALERT_LIMIT':
        'An account has at most 50 alerts, 20 of them with an indicator or a formula, including the ones that are done or paused. Delete one in the list right below, then save again.',
    'alerts.error.limitNow': 'You have {count} alerts, {formulas} with an indicator or a formula.',
    'alerts.error.ALERT_DUPLICATE':
        'You already have exactly this alert on this symbol. See the list below.',
    'alerts.error.ALERT_INVALID':
        'The server did not accept this alert. Check the level, the end date, and whether the symbol still trades.',
    'alerts.error.ALERT_LEVEL_CUMULATIVE':
        'Part of the formula of this indicator adds up from the first bar loaded, so it cannot be compared with a fixed level. Write a formula that compares it with its own 20-session average, then press "Set alert" in the editor.',
    'alerts.error.BASIS_CHANGED':
        'The prices of this symbol were just adjusted. Check the level against the latest close, then save again.',
    'alerts.error.basisLine':
        'The prices of this symbol were just adjusted, so this line is no longer in the right place. Reload the page and set the alert from the chart.',
    'alerts.error.BARS_CHANGED': 'The price data changed while saving. Save again.',
    'alerts.error.NOT_CAUSAL':
        'The formula reads the last bar (lastValue or isLastBarOfSession), so it knows later prices and cannot be used for an alert.',
    'alerts.error.PARAMS_INVALID':
        'One of the inputs has a value that is not allowed. Check the inputs of the indicator or formula, then set the alert again.',
    'alerts.error.PARAMS_LIMIT':
        'You have used all the input sets allowed today for a hidden indicator. Sets used before still work; try new ones tomorrow.',
    'alerts.error.RUN_TOO_HEAVY':
        'The formula is too heavy to check after every session. Shorten it, then save again.',
    'alerts.error.RUN_FAILED':
        'The formula failed when tried on the prices of this symbol. Open the editor to fix it, then save again.',
    'alerts.error.RUNNER_UNAVAILABLE':
        'The server is busy and could not try the formula. The alert is not saved yet; save again in a moment.',
    'alerts.error.RATE_LIMITED':
        'You have run formulas too many times in a short while. Wait a few minutes, then save again.',
    'alerts.error.RATE_LIMITED.minutes':
        'You have run formulas too many times in a short while. Wait {minutes} min, then save again.',
    'alerts.error.SOURCE_TOO_COMPLEX': 'The formula is too complex. Shorten it, then save again.',
    'alerts.error.SOURCE_INVALID':
        'The formula has an error. Open the editor to fix it, then save again.',
    'alerts.error.TEXT_INVALID':
        'The formula contains hidden characters. Open the editor to fix it, then save again.',
    'alerts.error.FOREIGN_UNSUPPORTED':
        'A formula that uses foreign cannot be used for an alert yet.',
    'alerts.error.INDICATOR_NOT_FOUND': 'This indicator is not in the library.',
    'alerts.error.INDICATOR_REMOVED': 'This indicator, or one it calls, was removed from MERIX.',
    'alerts.error.NOT_FOUND': 'This symbol was not found.',
    'alerts.error.gone': 'This alert no longer exists. It may have been deleted in another tab.',
    'alerts.error.SIGN_IN_REQUIRED': 'Your session has ended. Sign in again, then try again.',
    'alerts.error.unsure':
        'The connection was lost, so it is not certain whether the server got this. Look at the list below, then try again.',
    'alerts.error.unsureEdit':
        'The connection was lost, so it is not certain whether the server got this. Save again; saving twice does no harm.',
    'alerts.error.formula': 'This formula cannot be used yet: {reason}.',
    'alerts.error.changed':
        'The formula has been edited or reloaded since you pressed the alert button, so this form can no longer be saved. Press the button again in the indicator menu on the chart.',
    'alerts.error.edited':
        'The formula in the editor is no longer the one you sent here. Open the editor and press "Set alert" there to use the new one.',
    'alerts.error.broken':
        'The formula in the editor has an error. Open the editor to fix it, then press "Set alert" there.',
    'alerts.error.DATABASE_BUSY': 'The server is busy. Wait a moment, then try again.',
    'alerts.error.UNKNOWN': 'This could not be done (code {code}). Try again later.',
};

export type AlertsT = (key: AlertsKey, params?: Record<string, string | number>) => string;

/** Hàm dịch của trang cảnh báo. Tham số thiếu thì giữ nguyên `{name}` để lỗi lộ ra. */
export function alertsT(locale: Locale): AlertsT {
    const catalog = locale === 'en' ? alertsEn : alertsVi;
    return (key, params) =>
        catalog[key].replace(/\{(\w+)\}/g, (m, name: string) =>
            params && name in params ? String(params[name]) : m,
        );
}

/** Không biết máy chủ đã làm hay chưa. */
export const isUnsure = (code: string): boolean =>
    ['NETWORK', 'TIMEOUT', 'BACKEND_UNREACHABLE', 'BAD_GATEWAY'].includes(code);
const SIGNED_OUT = ['signIn', 'UNAUTHORIZED'];

/** Lỗi về công thức mà hộp đăng đã có câu đúng cho cả chỗ này. */
const SHARED: Partial<Record<string, EditorKey>> = {
    BAD_REQUEST: 'publish.error.BAD_REQUEST',
    SOURCE_TOO_LARGE: 'publish.error.SOURCE_TOO_LARGE',
    IMPORT_NOT_FOUND: 'publish.error.IMPORT_NOT_FOUND',
    IMPORT_REMOVED: 'publish.error.IMPORT_REMOVED',
    IMPORT_TOO_LARGE: 'publish.error.IMPORT_TOO_LARGE',
    EXTEND_PROTECTED: 'publish.error.EXTEND_PROTECTED',
    PROTECTED_ARGUMENT: 'publish.error.PROTECTED_ARGUMENT',
    PROTECTED_CALLS: 'publish.error.PROTECTED_CALLS',
};

/** Câu cho một mã lỗi của máy chủ. Mã lạ thì nói chung kèm mã. */
export function alertErrorText(
    refusal: { readonly code: string; readonly retryAfter?: number },
    locale: Locale,
): string {
    const t = alertsT(locale);
    const { code, retryAfter } = refusal;
    if (isUnsure(code)) return t('alerts.error.unsure');
    if (SIGNED_OUT.includes(code)) return t('alerts.error.SIGN_IN_REQUIRED');
    if (code === 'ACCOUNT_MISMATCH') return t('alerts.accountChanged');
    if (code === 'RATE_LIMITED' && retryAfter)
        return t('alerts.error.RATE_LIMITED.minutes', { minutes: Math.ceil(retryAfter / 60) });
    const shared = SHARED[code];
    if (shared) return editorT(locale)(shared);
    const key = `alerts.error.${code}`;
    return key in alertsVi ? t(key as AlertsKey) : t('alerts.error.UNKNOWN', { code });
}
