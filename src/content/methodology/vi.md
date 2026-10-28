---
title: Phương pháp luận
description: Hiểu xác suất, kỳ hạn, mô hình và giới hạn kiểm chứng trong MERIX.
eyebrow: MERIX / RESEARCH NOTES
heading: Hiểu xác suất. Hiểu giới hạn.
lede: Một kết quả hữu ích bắt đầu từ việc biết nó đang nói điều gì.
backLink: ← Trở lại không gian phân tích
---

## Hai kết quả, năm kỳ hạn

Với mục tiêu giá tuyệt đối, MERIX tính xác suất tăng và không tăng sau 1, 5, 21, 63 hoặc 252
phiên giao dịch. "Không tăng" bao gồm cả giá đi ngang. Phiên giao dịch khác ngày lịch: 21 phiên
thường tương đương một tháng giao dịch.

## Ba mục tiêu: con số đang trả lời câu hỏi nào

Mỗi tài sản có thể có tới ba con số, và chúng trả lời **ba câu hỏi khác nhau**. Đừng đọc chúng
như nhau.

- **Giá tuyệt đối** — "Giá có tăng không?". Đây là mục tiêu mặc định và là thứ được gọi là "xác
  suất tăng". Cổ phiếu giảm 2% là "không tăng", dù ngành giảm tới 5%.
- **So với thị trường** — "Có vượt thị trường không?". Cổ phiếu giảm 2% trong lúc thị trường giảm
  5% vẫn là "vượt". Con số này **không cho biết giá lên hay xuống**.
- **So với ngành** — "Có vượt ngành không?". Tương tự: chỉ so với ngành của mã đó, không nói gì
  về chiều của giá.

Hai mục tiêu so sánh chỉ là thông tin bổ sung, nằm trong khối riêng có huy hiệu riêng và không
bao giờ mang chữ "xác suất tăng". Với chỉ số thị trường và ngành, chuỗi đối chiếu có thể chưa có
hoặc lệch trục thời gian; khi đó hệ thống từ chối và ghi lý do.

## Giá và dữ liệu đầu vào

Biểu đồ hiển thị giá đóng cửa đã điều chỉnh từ dữ liệu đã thu thập. Đây không phải bảng giá thời
gian thực. Mỗi tài sản ghi rõ phiên dữ liệu mới nhất; giá và dự báo có thể có mốc cập nhật khác
nhau.

Dữ liệu được xét theo thời điểm khả dụng: thông tin chưa công bố ở thời điểm ra quyết định không
được dùng như thể đã biết. Khi nhiều nguồn cùng có một phiên giá, hệ thống chọn nguồn có độ ưu
tiên cao hơn, với mã nguồn làm tiêu chí phân định khi hai nguồn cùng độ ưu tiên. Thời điểm nạp
**không** được dùng để phân định: nó phản ánh lịch chạy job chứ không nói nguồn nào đáng tin hơn.
Biểu đồ và mô hình dùng chung một quy tắc này, nên con số bạn nhìn thấy đúng là con số mô hình đã
dùng.

## Mô hình hiển thị mặc định

Dashboard dùng họ mô hình **equal_ensemble**, kết hợp các mô hình thành phần theo trọng số bằng
nhau. Hệ thống còn có các họ history, ewma_history, conditional_momentum, conditional_regime,
logistic và shrink50. Kết quả trên màn hình luôn kèm phiên bản mô hình và trạng thái kiểm chứng.

**Họ mô hình đang hiển thị chưa chứng minh được điều gì.** Trên kỳ validation 2018–2020, với 100
mã thanh khoản cao và 523.985 dự báo đã chấm điểm, **không một họ nào** trong bảy họ có khoảng
tin cậy kỹ năng Brier — sau khi đã hiệu chỉnh cho số cấu hình đã thử — loại trừ được số 0.
equal_ensemble vẫn là mặc định vì **không có họ nào tốt hơn**, chứ không phải vì nó đã được chứng
minh là tốt. Mọi con số trên màn hình phải được đọc với điều đó trong đầu.

## Các trạng thái kiểm chứng

- **Chưa kiểm chứng:** chưa đủ đánh giá để kết luận mô hình có kỹ năng.
- **Không hơn baseline:** chưa tốt hơn cách dùng tần suất tăng trong quá khứ.
- **Kiểm chứng sơ bộ:** đánh giá trên dữ liệu quá khứ đã được sử dụng trong phát triển.
- **Đã kiểm chứng:** có đánh giá tiến cứu, dự báo được phát trước khi biết kết quả; vẫn có sai số.
- **Calibration bị trôi:** độ phù hợp giữa xác suất và kết quả thực tế đã suy giảm.

## Ba trạng thái khi đọc một con số

- **Không phát dự báo:** hệ thống từ chối, và nói rõ lý do. Không có con số.
- **Chưa có cơ sở:** có một con số, nhưng mô hình chưa được kiểm chứng đủ để tin nó. Con số được
  làm mờ và không vẽ đồng hồ.
- **Không có tín hiệu:** mô hình đã kiểm chứng nhưng con số nằm sát 50%, vùng không phân biệt
  được với tung đồng xu. Độ rộng của vùng này **không còn là một hằng số gõ tay**: nó được suy ra
  từ chính độ rộng khoảng tin cậy của phép đo kỹ năng cho mô hình đang hiển thị — đo càng kém
  chắc chắn thì vùng càng rộng. Khi chưa đo được kỹ năng thì **không có vùng nào cả**, và con số
  chuyển sang trạng thái "chưa có cơ sở" thay vì được tuyên bố là có tín hiệu.

## Khi hệ thống không phát dự báo

Thiếu lịch sử giá, thiếu quan sát độc lập, độ bao phủ thấp, thiếu chuỗi đối chiếu hoặc sự kiện
doanh nghiệp chưa được đồng bộ đều có thể khiến một kỳ hạn không có dự báo. Trường hợp này được
ghi rõ nguyên nhân. Ô trống không được thay bằng 0% hay 50%.

## Danh sách theo dõi của bạn

Dấu sao lưu tối đa 100 mã trong bộ nhớ trình duyệt trên thiết bị này. Danh sách không tự đồng bộ
sang thiết bị khác và có thể mất khi xóa dữ liệu trình duyệt. Đây là cách tổ chức nghiên cứu cá
nhân, không phải danh mục hay khuyến nghị đầu tư.

## Đọc kết quả có trách nhiệm

Xác suất 60% không đồng nghĩa thị trường chắc chắn tăng, và cũng không có nghĩa giá sẽ tăng 60%.
Hãy đọc cùng kỳ hạn, mốc dữ liệu, phiên bản mô hình và trạng thái kiểm chứng.
