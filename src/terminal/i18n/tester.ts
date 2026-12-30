/**
 * Catalog chữ của bảng kiểm thử và dò tham số. Cả hai thứ tiếng ở chunk nạp chậm của bảng, nên không
 * tính vào ngân sách của `/chart`. `en` không có dấu tiếng Việt.
 */
import type { Locale } from '../../core/i18n';

export const testerVi = {
    'tester.title': 'Kiểm thử công thức trên giá cũ',
    'tester.past': 'Đây là kết quả thử trên giá cũ, không phải mức lãi sẽ có.',
    'tester.notModelled':
        'Chưa tính: lệnh lớn làm giá chạy, khớp một phần, lãi vay, thuế cổ tức, thời gian chờ tiền bán về. Giá đã điều chỉnh nên số cổ phiếu và số tiền chỉ gần đúng.',
    'tester.mode': 'Việc cần làm',
    'tester.mode.test': 'Kiểm thử',
    'tester.mode.sweep': 'Dò tham số',
    'tester.formula': 'Công thức',
    'tester.empty':
        'Chưa có chiến lược nào để thử. Chạy ngay ví dụ dưới đây, hoặc chọn một chỉ báo có nhãn "Chiến lược" trong thư viện rồi thêm vào biểu đồ. Nếu tự viết công thức, bấm "Kiểm thử" trong trình soạn.',
    'tester.example':
        'Ví dụ: mua khi đường trung bình 10 nến cắt lên đường 30 nến, bán khi cắt xuống. Chỉ để làm quen với bảng này. Ví dụ được lưu vào thẻ "Của tôi" để bạn xem và sửa.',
    'tester.example.name': 'Ví dụ: hai đường trung bình cắt nhau',
    'tester.example.fast': 'Đường ngắn',
    'tester.example.slow': 'Đường dài',
    'tester.tryExample': 'Chạy thử ví dụ',
    'tester.exampleFailed':
        'Chưa lưu được ví dụ: trình duyệt không cho lưu, hoặc thẻ "Của tôi" đã đủ {max} công thức.',
    'tester.library': 'Xem các chiến lược trong thư viện',
    'tester.market': '{symbol}, khung {timeframe}',
    'tester.timeframe.1D': 'ngày',
    'tester.timeframe.1W': 'tuần',
    'tester.timeframe.1M': 'tháng',
    'tester.fullHistory':
        'Luôn dùng nến thường và cả lịch sử của mã, kể cả khi biểu đồ đang phát lại hay đang vẽ kiểu nến khác.',
    'tester.fills':
        'Nến đóng cửa thoả điều kiện thì mua bán ở giá mở cửa của nến sau. Mua xong, sớm nhất ba phiên sau mới bán được. Mỗi lệnh là bội số của 100 cổ phiếu, và chỉ giữ một lệnh một lúc.',
    'tester.oldRules':
        'Các năm cũ cũng tính theo luật hiện nay. Trước 2016, cổ phiếu mua về chậm hơn một phiên; trước 2021, lô ở HOSE là 10 cổ phiếu.',
    'tester.noChart': 'Chọn một ô biểu đồ có mã trước.',
    'tester.years': 'Khoảng mua bán',
    'tester.years.1': '1 năm cuối',
    'tester.years.3': '3 năm cuối',
    'tester.years.5': '5 năm cuối',
    'tester.years.10': '10 năm cuối',
    'tester.years.all': 'Cả lịch sử',
    'tester.params': 'Tham số của lần thử',
    'tester.paramsNote': 'Chỉ dùng ở đây, không sửa chỉ báo trên biểu đồ.',
    'tester.rules': 'Phí {fee}%, thuế bán {tax}%, trượt giá {slippage}%',
    'tester.capitalUsed': 'Vốn {capital} triệu đồng, mỗi lệnh {size}%',
    'tester.rulesEdit': 'Sửa vốn và chi phí',
    'tester.capital': 'Vốn (triệu đồng)',
    'tester.size': 'Phần vốn mỗi lệnh (%)',
    'tester.fee': 'Phí mỗi chiều (%)',
    'tester.tax': 'Thuế khi bán (%)',
    'tester.slippage': 'Trượt giá mỗi chiều (%)',
    'tester.run': 'Chạy kiểm thử',
    'tester.running': 'Đang chạy…',
    'tester.finished': 'Đã chạy xong.',
    'tester.endedEarly': 'Dừng trước khi hết; lý do ghi ở kết quả.',
    'tester.noResult': 'Lần chạy này không ra kết quả.',
    'tester.again': 'Chạy lại',
    'tester.stale': 'Cài đặt đã đổi. Kết quả dưới đây là của lần chạy trước.',
    'tester.fixFirst': 'Sửa ô có số sai trước khi chạy.',
    'tester.none': 'Chưa chạy lần nào.',
    'tester.result': '{name} trên {symbol}, khung {timeframe}',
    'tester.range': 'Từ {from} đến {to}',
    'tester.profit': 'Lãi sau phí',
    'tester.hold': 'Mua và giữ',
    'tester.drawdown': 'Giảm sâu nhất',
    'tester.trades': 'Số lệnh',
    'tester.winRate': 'Tỉ lệ thắng',
    'tester.profitFactor': 'Tổng lãi / tổng lỗ',
    'tester.cagr': 'Bình quân mỗi năm',
    'tester.sharpe': 'Độ đều của lãi (Sharpe)',
    'tester.about.drawdown':
        'Giảm sâu nhất tính theo giá đóng cửa của từng nến; giữa nến có thể giảm sâu hơn.',
    'tester.about.sharpe':
        'Sharpe so lãi với mức lên xuống của vốn: càng cao thì lãi càng đều. Số này chưa trừ lãi gửi tiết kiệm, nên dương vẫn có thể kém gửi tiết kiệm.',
    'tester.openTrade':
        'Còn một lệnh đang giữ, tính như bán được ở giá đóng cửa ngày {date}: {profit} đồng. Mã ít giao dịch hay bị đình chỉ thì có thể không có người mua.',
    'tester.openTradeOnly': 'Còn một lệnh đang giữ, tính theo giá đóng cửa ngày {date}.',
    'tester.fewTrades': 'ít lệnh',
    'tester.fewTradesNote': 'Dưới {count} lệnh: quá ít để kết luận.',
    'tester.noTrades': 'Không có lệnh nào trong khoảng này.',
    'tester.missed': 'Lệnh không khớp: {list}.',
    'tester.missed.locked':
        '{count} lần vì cả phiên chỉ có một mức giá, tăng khi muốn mua hoặc giảm khi muốn bán',
    'tester.missed.noTrading': '{count} lần vì cả phiên khớp chưa tới 100 cổ phiếu',
    'tester.missed.tooSmall': '{count} lần vì không đủ tiền mua 100 cổ phiếu',
    'tester.filledOpens': '{count} lần khớp ở giá đóng cửa vì phiên thiếu giá mở cửa.',
    'tester.notTradable': 'Không mua bán được mã này; chỉ để tham khảo công thức',
    'tester.tradeList': 'Danh sách lệnh, mới nhất trước',
    'tester.priceNote': 'Giá mua và giá bán tính bằng nghìn đồng, đã gồm trượt giá (nếu có đặt).',
    'tester.pointNote': 'Giá mua và giá bán đã gồm trượt giá (nếu có đặt).',
    'tester.bought': 'Ngày mua',
    'tester.buyPrice': 'Giá mua',
    'tester.sold': 'Ngày bán',
    'tester.sellPrice': 'Giá bán',
    'tester.quantity': 'Số cổ phiếu',
    'tester.tradeReturn': 'Lãi lỗ',
    'tester.tradeMoney': 'Lãi lỗ (đồng)',
    'tester.holding': 'đang giữ',
    'tester.signIn': 'Đăng nhập',
    'tester.guest': 'Công thức có phần ẩn chạy trên máy chủ, nên cần đăng nhập để kiểm thử.',
    'tester.server': 'Công thức có phần ẩn chạy trên máy chủ, mỗi lượt dò tối đa {max} tổ hợp.',
    'tester.loading': 'Đang mở công thức…',
    'tester.loadFailed': 'Chưa mở được phần kiểm thử. Kiểm tra mạng rồi thử lại.',
    'tester.retry': 'Thử lại',
    'tester.retryAfter': 'Chờ {seconds} giây.',

    'sweep.best':
        'Bộ đứng đầu bảng là bộ hợp nhất với quá khứ, thường có phần may. Hãy so với cột "Kiểm lại": đó là đoạn chưa dùng để chọn.',
    'sweep.repeat': 'Dò lại nhiều lần rồi chọn theo cột "Kiểm lại" thì cột đó cũng mất ý nghĩa.',
    'sweep.axis': 'Tham số {index}',
    'sweep.from': 'Từ',
    'sweep.to': 'Đến',
    'sweep.step': 'Bước',
    'sweep.add': 'Thêm tham số',
    'sweep.remove': 'Bỏ {name}',
    'sweep.noInputs':
        'Công thức này không có tham số số nào để dò. Thêm một dòng input rồi thử lại.',
    'sweep.count': '{total} tổ hợp',
    'sweep.tooMany':
        '{total} tổ hợp, quá mức {max}. Tăng bước, thu hẹp khoảng hoặc bỏ bớt tham số.',
    'sweep.skipped': 'Bỏ {count} giá trị nằm ngoài giới hạn mà công thức khai báo.',
    'sweep.run': 'Chạy dò tham số',
    'sweep.stop': 'Dừng',
    'sweep.progress': 'Đã chạy {done}/{total} tổ hợp',
    'sweep.done': 'Đã chạy hết {total} tổ hợp.',
    'sweep.stopped': 'Đã dừng: có kết quả của {done}/{total} tổ hợp.',
    'sweep.broken':
        'Dừng sau {done}/{total} tổ hợp vì ba tổ hợp liền nhau không chạy được. Các tổ hợp sau gần như chắc chắn cũng vậy.',
    'sweep.changed':
        'Công thức vừa được sửa nên lượt dò đã dừng. {done}/{total} tổ hợp dưới đây là của bản cũ.',
    'sweep.split': 'Dò từ {from} đến trước {split}, kiểm lại từ {split} đến {to}',
    'sweep.train': 'Dò (70% đầu)',
    'sweep.check': 'Kiểm lại (30% cuối)',
    'sweep.use': 'Dùng bộ này cho lần kiểm thử',
    'sweep.used': 'Đã đặt {params} cho lần kiểm thử. Chỉ báo trên biểu đồ không đổi.',
    'sweep.chosenHere': 'Bộ {params} được chọn trên chính giá này, nên kết quả dễ đẹp hơn thật.',
    'sweep.chosenElsewhere': 'Bộ {params} được chọn trên giá của {symbol}.',
    'sweep.chosenCheck':
        'Ở phần kiểm lại của lượt dò trên {symbol}, từ {split}, lãi sau phí của bộ này là {profit} (số lệnh: {count}).',
    'sweep.hold': 'Mua và giữ: {train} ở phần dò, {check} ở phần kiểm lại.',
    'sweep.set': 'Bộ tham số',
    'sweep.view': 'Cách xem',
    'sweep.viewTable': 'Bảng',
    'sweep.viewMap': 'Bản đồ',
    'sweep.table': 'Các bộ tham số, xếp theo lãi sau phí của phần dò; bộ ít lệnh xếp sau',
    'sweep.map': 'Lãi sau phí của phần dò theo {row} (hàng) và {column} (cột)',
    'sweep.mapNote': 'Dấu * là bộ dưới {count} lệnh; dấu × là bộ không chạy được.',

    'tester.fail.missing': 'Không tìm thấy công thức này nữa.',
    'tester.fail.removed': 'Chỉ báo này, hoặc một chỉ báo nó gọi, đã bị gỡ khỏi MERIX.',
    'tester.fail.compile': 'Công thức đang có lỗi. Mở trình soạn để sửa rồi thử lại.',
    'tester.fail.timeout': 'Chạy quá lâu nên đã bị dừng.',
    'tester.fail.budget': 'Công thức quá nặng trên cả lịch sử của mã này.',
    'tester.fail.offline': 'Không tải được dữ liệu. Kiểm tra mạng rồi thử lại.',
    'tester.fail.unsupported': 'Công thức dùng tính năng chưa kiểm thử được.',
    'tester.fail.crashed': 'Có lỗi khi chạy công thức. Hãy thử lại.',
    'tester.fail.busy': 'Máy chủ đang bận. Thử lại sau giây lát.',
    'tester.fail.limited': 'Bạn đã chạy quá nhiều lần trong thời gian ngắn.',
    'tester.fail.paramsLimit':
        'Hôm nay bạn đã thử hết số bộ tham số cho phép của chỉ báo ẩn. Ngày mai thử tiếp.',
    'tester.fail.signIn': 'Phiên đăng nhập đã hết. Đăng nhập lại để kiểm thử công thức có phần ẩn.',
    'tester.fail.accountChanged': 'Tài khoản đã đổi ở thẻ khác. Tải lại trang rồi thử lại.',
    'tester.fail.barsChanged': 'Giá của mã này vừa được tính lại. Bấm chạy lại để dùng giá mới.',
    'tester.fail.argument': 'Công thức gọi chỉ báo ẩn sai cách. Mở trình soạn để xem dòng cần sửa.',
    'tester.fail.superseded': 'Lần chạy này đã dừng.',
    'tester.fail.noBuy':
        'Công thức chưa có buy() nên không có lệnh nào để thử. Thêm một dòng mua, và một dòng bán nếu cần:',
    'tester.fail.notCausal':
        'Công thức đọc nến cuối (lastValue hoặc isLastBarOfSession), tức là biết trước giá sau này. Kết quả sẽ đẹp giả, nên không kiểm thử được.',
    'tester.fail.timeframe':
        'Chỉ kiểm thử được khung ngày, tuần và tháng. Đổi khung của biểu đồ rồi thử lại.',
    'tester.fail.rules': 'Vốn hoặc chi phí nằm ngoài giới hạn. Mở phần chi phí để sửa.',
    'tester.fail.noBars': 'Mã này chưa có phiên giao dịch nào.',
    'tester.fail.params': 'Một tham số có giá trị không hợp lệ. Xem lại các ô tham số.',
    'tester.fail.changed': 'Công thức vừa được sửa trong lúc chạy. Bấm chạy lại để thử bản mới.',
    'tester.fail.edited':
        'Công thức trong trình soạn đã khác lúc bạn đưa sang đây. Mở trình soạn rồi bấm "Kiểm thử" ở đó để dùng bản mới.',
    'tester.fail.broken':
        'Công thức trong trình soạn đang có lỗi. Mở trình soạn để sửa, rồi bấm "Kiểm thử" ở đó.',
    'tester.fail.nowOpen':
        'Chỉ báo này không còn phần ẩn và chạy được ngay trong trình duyệt. Tải lại trang rồi thử lại.',
    'tester.fail.noAxes': 'Chọn ít nhất một tham số để dò.',
    'tester.fail.tooManyAxes': 'Mỗi lượt dò tối đa ba tham số.',
    'tester.fail.axisRepeated': 'Có tham số được chọn hai lần.',
    'tester.fail.axisUnknown': 'Công thức không còn tham số {name}. Chọn tham số khác.',
    'tester.fail.stepInvalid': 'Nhập đủ ba ô Từ, Đến, Bước; bước phải lớn hơn 0.',
    'tester.fail.wholeSteps': '{name} là số nguyên: ô Từ và ô Bước cũng phải là số nguyên.',
    'tester.fail.outOfRange':
        'Không giá trị nào của {name} nằm trong giới hạn mà công thức khai báo.',
    'tester.fail.tooManyCombinations': 'Quá nhiều tổ hợp cho một lượt dò.',
};

export type TesterKey = keyof typeof testerVi;

export const testerEn: Record<TesterKey, string> = {
    'tester.title': 'Test a formula on past prices',
    'tester.past': 'This is a test on past prices, not a return you will get.',
    'tester.notModelled':
        'Not included: price moves caused by large orders, partial fills, margin interest, dividend tax and waiting for sale proceeds. Prices are adjusted, so share counts and amounts are approximate.',
    'tester.mode': 'What to do',
    'tester.mode.test': 'Test',
    'tester.mode.sweep': 'Sweep',
    'tester.formula': 'Formula',
    'tester.empty':
        'There is no strategy to test yet. Run the example below, or choose an indicator marked "Strategy" in the library and add it to the chart. If you write formulas, press "Test strategy" in the editor.',
    'tester.example':
        'Example: buy when the 10-bar average crosses above the 30-bar average, sell when it crosses below. It is only for getting to know this panel. It is saved under "Mine", where you can read and change it.',
    'tester.example.name': 'Example: two averages crossing',
    'tester.example.fast': 'Short average',
    'tester.example.slow': 'Long average',
    'tester.tryExample': 'Try the example',
    'tester.exampleFailed':
        'The example could not be saved: the browser does not allow it, or "Mine" already holds {max} formulas.',
    'tester.library': 'See the strategies in the library',
    'tester.market': '{symbol}, {timeframe} bars',
    'tester.timeframe.1D': 'daily',
    'tester.timeframe.1W': 'weekly',
    'tester.timeframe.1M': 'monthly',
    'tester.fullHistory':
        'Always uses normal bars and the whole history of the symbol, even while the chart is replaying or draws another bar type.',
    'tester.fills':
        'When a bar closes and meets the condition, the order fills at the opening price of the next bar. Shares can be sold three sessions after buying at the earliest. Orders are multiples of 100 shares, one position at a time.',
    'tester.oldRules':
        'Today’s rules are used for the old years too. Before 2016 bought shares arrived one session later; before 2021 the lot on HOSE was 10 shares.',
    'tester.noChart': 'Choose a chart with a symbol first.',
    'tester.years': 'Trading range',
    'tester.years.1': 'Last year',
    'tester.years.3': 'Last 3 years',
    'tester.years.5': 'Last 5 years',
    'tester.years.10': 'Last 10 years',
    'tester.years.all': 'Whole history',
    'tester.params': 'Inputs of this test',
    'tester.paramsNote': 'Used here only; the indicator on the chart does not change.',
    'tester.rules': 'Fee {fee}%, sale tax {tax}%, slippage {slippage}%',
    'tester.capitalUsed': 'Capital {capital} million VND, {size}% per order',
    'tester.rulesEdit': 'Edit capital and costs',
    'tester.capital': 'Capital (million VND)',
    'tester.size': 'Share of capital per order (%)',
    'tester.fee': 'Fee per side (%)',
    'tester.tax': 'Tax on sales (%)',
    'tester.slippage': 'Slippage per side (%)',
    'tester.run': 'Run test',
    'tester.running': 'Running…',
    'tester.finished': 'Finished.',
    'tester.endedEarly': 'Ended early; the result says why.',
    'tester.noResult': 'This run gave no result.',
    'tester.again': 'Run again',
    'tester.stale': 'The settings have changed. The result below is from the previous run.',
    'tester.fixFirst': 'Fix the field with the wrong number before running.',
    'tester.none': 'Nothing has been run yet.',
    'tester.result': '{name} on {symbol}, {timeframe} bars',
    'tester.range': 'From {from} to {to}',
    'tester.profit': 'Return after costs',
    'tester.hold': 'Buy and hold',
    'tester.drawdown': 'Deepest fall',
    'tester.trades': 'Trades',
    'tester.winRate': 'Win rate',
    'tester.profitFactor': 'Gains / losses',
    'tester.cagr': 'Average per year',
    'tester.sharpe': 'Steadiness of return (Sharpe)',
    'tester.about.drawdown':
        'The deepest fall uses the closing price of each bar; within a bar it can be deeper.',
    'tester.about.sharpe':
        'Sharpe compares the return with its ups and downs: higher is steadier. Savings interest is not taken off, so a positive number can still earn less than a savings account.',
    'tester.openTrade':
        'One trade is still open, valued as if sold at the close of {date}: {profit} VND. A stock that is suspended or rarely traded may have no buyer.',
    'tester.openTradeOnly': 'One trade is still open, valued at the close of {date}.',
    'tester.fewTrades': 'few trades',
    'tester.fewTradesNote': 'Under {count} trades: too few to conclude anything.',
    'tester.noTrades': 'No trades in this range.',
    'tester.missed': 'Orders not filled: {list}.',
    'tester.missed.locked':
        '{count} because the session had a single price, up when buying or down when selling',
    'tester.missed.noTrading': '{count} because fewer than 100 shares traded in the session',
    'tester.missed.tooSmall': '{count} because the money could not buy 100 shares',
    'tester.filledOpens': '{count} fills at the close because the session has no opening price.',
    'tester.notTradable':
        'This symbol cannot be traded; the result only shows how the formula works',
    'tester.tradeList': 'Trades, newest first',
    'tester.priceNote':
        'Buy and sell prices are in thousand VND and include slippage, if you set any.',
    'tester.pointNote': 'Buy and sell prices include slippage, if you set any.',
    'tester.bought': 'Bought on',
    'tester.buyPrice': 'Buy price',
    'tester.sold': 'Sold on',
    'tester.sellPrice': 'Sell price',
    'tester.quantity': 'Shares',
    'tester.tradeReturn': 'Profit or loss',
    'tester.tradeMoney': 'Profit or loss (VND)',
    'tester.holding': 'still open',
    'tester.signIn': 'Sign in',
    'tester.guest':
        'A formula with hidden parts runs on the server, so testing it needs an account.',
    'tester.server':
        'A formula with hidden parts runs on the server, at most {max} combinations per sweep.',
    'tester.loading': 'Opening the formula…',
    'tester.loadFailed': 'Could not open the tester. Check your network and try again.',
    'tester.retry': 'Try again',
    'tester.retryAfter': 'Wait {seconds} seconds.',

    'sweep.best':
        'The top row fits the past best, often partly by luck. Compare it with "Check": that part was not used to choose.',
    'sweep.repeat': 'If you keep sweeping and pick by "Check", that column stops meaning anything.',
    'sweep.axis': 'Input {index}',
    'sweep.from': 'From',
    'sweep.to': 'To',
    'sweep.step': 'Step',
    'sweep.add': 'Add an input',
    'sweep.remove': 'Remove {name}',
    'sweep.noInputs':
        'This formula has no numeric input to sweep. Add an input line and try again.',
    'sweep.count': '{total} combinations',
    'sweep.tooMany':
        '{total} combinations, over the limit of {max}. Use a larger step, a smaller range or fewer inputs.',
    'sweep.skipped': '{count} values outside the limits declared by the formula are left out.',
    'sweep.run': 'Run sweep',
    'sweep.stop': 'Stop',
    'sweep.progress': '{done}/{total} combinations done',
    'sweep.done': 'All {total} combinations done.',
    'sweep.stopped': 'Stopped, with results for {done}/{total} combinations.',
    'sweep.broken':
        'Stopped after {done}/{total} combinations because three in a row could not run. The rest would almost certainly fail too.',
    'sweep.changed':
        'The formula was edited, so the sweep stopped. The {done}/{total} combinations below belong to the old version.',
    'sweep.split': 'Sweep from {from} until {split}, check from {split} to {to}',
    'sweep.train': 'Sweep (first 70%)',
    'sweep.check': 'Check (last 30%)',
    'sweep.use': 'Use this set for the test',
    'sweep.used': '{params} set for the test. The indicator on the chart did not change.',
    'sweep.chosenHere':
        'The set {params} was chosen on these same prices, so the result tends to look better than it is.',
    'sweep.chosenElsewhere': 'The set {params} was chosen on the prices of {symbol}.',
    'sweep.chosenCheck':
        'In the check part of the sweep on {symbol}, from {split}, it returned {profit} after costs (trades: {count}).',
    'sweep.hold': 'Buy and hold: {train} in the sweep part, {check} in the check part.',
    'sweep.set': 'Input set',
    'sweep.view': 'View',
    'sweep.viewTable': 'Table',
    'sweep.viewMap': 'Map',
    'sweep.table': 'Input sets, ordered by return after costs in the sweep part; few trades last',
    'sweep.map': 'Return after costs in the sweep part by {row} (rows) and {column} (columns)',
    'sweep.mapNote': '* marks a set with under {count} trades; × marks a set that could not run.',

    'tester.fail.missing': 'This formula can no longer be found.',
    'tester.fail.removed': 'This indicator, or one it calls, was removed from MERIX.',
    'tester.fail.compile': 'The formula has an error. Open the editor to fix it, then try again.',
    'tester.fail.timeout': 'It ran too long and was stopped.',
    'tester.fail.budget': 'The formula is too heavy for the whole history of this symbol.',
    'tester.fail.offline': 'Could not load the data. Check your network and try again.',
    'tester.fail.unsupported': 'The formula uses something that cannot be tested yet.',
    'tester.fail.crashed': 'Something went wrong while running the formula. Try again.',
    'tester.fail.busy': 'The server is busy. Try again in a moment.',
    'tester.fail.limited': 'You have run too many tests in a short time.',
    'tester.fail.paramsLimit':
        'You have used all the input sets allowed today for a hidden indicator. Try again tomorrow.',
    'tester.fail.signIn':
        'Your session has ended. Sign in again to test a formula with hidden parts.',
    'tester.fail.accountChanged':
        'The account was changed in another tab. Reload the page, then try again.',
    'tester.fail.barsChanged':
        'The prices of this symbol were just recalculated. Run again to use the new ones.',
    'tester.fail.argument':
        'The formula calls a hidden indicator in a way that is not allowed. Open the editor to see the line.',
    'tester.fail.superseded': 'This run was stopped.',
    'tester.fail.noBuy':
        'The formula has no buy(), so there are no trades to test. Add a line that buys, and one that sells if needed:',
    'tester.fail.notCausal':
        'The formula reads the last bar (lastValue or isLastBarOfSession), so it knows later prices. The result would look falsely good, so it cannot be tested.',
    'tester.fail.timeframe':
        'Only daily, weekly and monthly bars can be tested. Change the bars of the chart, then try again.',
    'tester.fail.rules': 'The capital or a cost is outside its limits. Open the costs to fix it.',
    'tester.fail.noBars': 'This symbol has no trading sessions yet.',
    'tester.fail.params': 'One of the inputs has a value that is not allowed. Check the inputs.',
    'tester.fail.changed':
        'The formula was edited during the run. Run again to test the new version.',
    'tester.fail.edited':
        'The formula in the editor is no longer the one you sent here. Open the editor and press "Test strategy" there to use the new one.',
    'tester.fail.broken':
        'The formula in the editor has an error. Open the editor to fix it, then press "Test strategy" there.',
    'tester.fail.nowOpen':
        'This indicator has no hidden part any more and can run in the browser. Reload the page, then try again.',
    'tester.fail.noAxes': 'Choose at least one input to sweep.',
    'tester.fail.tooManyAxes': 'A sweep takes at most three inputs.',
    'tester.fail.axisRepeated': 'One input is chosen twice.',
    'tester.fail.axisUnknown': 'The formula no longer has the input {name}. Choose another one.',
    'tester.fail.stepInvalid': 'Fill in From, To and Step; the step must be above 0.',
    'tester.fail.wholeSteps': '{name} is a whole number: From and Step must be whole numbers too.',
    'tester.fail.outOfRange': 'No value of {name} is inside the limits declared by the formula.',
    'tester.fail.tooManyCombinations': 'Too many combinations for one sweep.',
};

/** Câu cho một lý do hỏng. Máy chủ có thể trả lý do chưa biết: coi như lỗi chung. */
export function failureKey(reason: string): TesterKey {
    const key = `tester.fail.${reason}`;
    return key in testerVi ? (key as TesterKey) : 'tester.fail.crashed';
}

export type TesterT = (key: TesterKey, params?: Record<string, string | number>) => string;

/** Hàm dịch của bảng kiểm thử. Tham số thiếu thì giữ nguyên `{name}` để lỗi lộ ra. */
export function testerT(locale: Locale): TesterT {
    const catalog = locale === 'en' ? testerEn : testerVi;
    return (key, params) =>
        catalog[key].replace(/\{(\w+)\}/g, (m, name: string) =>
            params && name in params ? String(params[name]) : m,
        );
}
