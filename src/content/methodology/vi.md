---
title: Cách MERIX dự báo
description: Khả năng tăng nói điều gì, tính cho bao lâu, bằng mô hình nào, và tin được tới đâu.
heading: Khả năng tăng nói điều gì, và tin được tới đâu
lede: Trước khi dùng một con số, hãy biết nó đang trả lời câu hỏi nào.
---

## Hai kết quả, năm kỳ hạn

Với câu hỏi "giá có tăng không", MERIX tính khả năng **tăng** và **không tăng** sau 1, 5, 21, 63 hoặc
252 phiên giao dịch. "Không tăng" gồm cả giá đứng yên. Phiên giao dịch khác ngày lịch: 21 phiên thường
là khoảng một tháng.

## Ba con số, ba câu hỏi khác nhau

Mỗi mã có thể có tới ba con số. Đừng đọc chúng như nhau.

- **Giá:** "Giá có tăng không?". Đây là con số chính, và là con số duy nhất được gọi là khả năng
  tăng. Cổ phiếu giảm 2% là "không tăng", dù ngành giảm tới 5%.
- **So với thị trường:** "Có mạnh hơn thị trường không?". Cổ phiếu giảm 2% trong lúc thị trường giảm
  5% vẫn là mạnh hơn. Con số này **không cho biết giá lên hay xuống**.
- **So với ngành:** "Có mạnh hơn ngành không?". Cũng vậy, nhưng chỉ so với ngành của mã đó.

Hai con số so sánh chỉ để tham khảo thêm: chúng nằm ở cột riêng, có tên riêng, và không bao giờ được
gọi là khả năng tăng. Với chỉ số thị trường và chỉ số ngành, dữ liệu để so có thể chưa có hoặc lệch ngày;
khi đó MERIX không đưa ra con số và ghi lý do.

## Giá và dữ liệu đầu vào

Biểu đồ vẽ giá đóng cửa đã điều chỉnh, từ dữ liệu đã thu thập, không phải giá đang khớp. Mỗi mã ghi rõ
phiên mới nhất của nó; giá và dự báo có thể được cập nhật vào lúc khác nhau.

Dữ liệu được dùng đúng theo lúc nó có mặt: thông tin chưa công bố ở thời điểm dự báo không được dùng
như thể đã biết. Khi nhiều nguồn cùng có giá của một phiên, MERIX chọn nguồn được ưu tiên cao hơn; hai
nguồn ưu tiên ngang nhau thì chọn theo mã nguồn. Nguồn nào tải về trước **không** được tính tới, vì
điều đó chỉ phản ánh lịch chạy máy, không nói nguồn nào đáng tin hơn. Biểu đồ và mô hình theo cùng một
quy tắc, nên con số bạn thấy đúng là con số mô hình đã dùng.

## Mô hình đang dùng

Con số bạn thấy đến từ mô hình **equal_ensemble**: nó gộp nhiều mô hình thành phần, mỗi cái một phần
bằng nhau. MERIX còn có các mô hình history, ewma_history, conditional_momentum, conditional_regime,
logistic và shrink50.

**Mô hình đang dùng chưa chứng minh được điều gì.** Trong giai đoạn kiểm tra 2018–2020, với 100 mã
giao dịch nhiều và 523,985 dự báo đã chấm điểm, **không mô hình nào** trong bảy mô hình cho thấy nó
đoán đúng hơn cách đoán theo tần suất tăng trong quá khứ. Phép đo là điểm Brier, đã tính tới số cấu
hình từng thử; không mô hình nào có khoảng tin cậy loại trừ được số 0. equal_ensemble vẫn được chọn vì **không có
mô hình nào tốt hơn**, không phải vì nó đã được chứng minh là tốt. Hãy nhớ điều này khi đọc mọi con số.

## Các mức kiểm chứng

MERIX tự xếp mô hình của mình vào một trong năm mức. Chỉ ở hai mức "Kiểm chứng sơ bộ" và "Đã kiểm
chứng" thì con số mới có thể không còn là số thử nghiệm.

- **Chưa kiểm chứng:** chưa đủ đánh giá để nói mô hình đoán được.
- **Không hơn tần suất tăng trong quá khứ:** chưa cho thấy đoán đúng hơn cách dùng tần suất đó.
- **Kiểm chứng sơ bộ:** mới đánh giá trên dữ liệu quá khứ, vốn đã dùng khi xây mô hình.
- **Đã kiểm chứng:** dự báo được đưa ra trước khi biết kết quả rồi mới chấm điểm; vẫn có sai số.
- **Đang lệch so với thực tế:** khả năng đưa ra và kết quả thật không còn khớp như trước.

## Ba trường hợp khi đọc một con số

- **Chưa có dự báo:** MERIX từ chối và nói lý do. Không có con số nào, ô chỉ ghi dấu "–".
- **Chưa đủ cơ sở:** có con số, nhưng chưa đủ cơ sở để tin nó hơn đoán 50/50. Trên trang, những số này
  được gọi là **"Thử nghiệm"**. Từng con số trông như mọi số khác, không bị làm mờ; trang chỉ nói một
  lần, ngay gần bảng số, rằng đó là số thử nghiệm.
- **Không khác đoán 50/50:** mô hình đã kiểm chứng, nhưng con số nằm sát 50%, không khác gì tung đồng
  xu. Vùng "sát 50%" rộng bao nhiêu không phải do người đặt: nó tính từ khoảng tin cậy của phép đo cho
  chính mô hình đang dùng, đo càng kém chắc chắn thì vùng càng rộng. Khi chưa đo được thì **không có
  vùng nào**, và con số là số thử nghiệm, không được coi là khác 50/50.

## Khi nào không có dự báo

Một kỳ hạn có thể không có dự báo vì thiếu lịch sử giá, thiếu quan sát độc lập, dữ liệu phủ quá ít,
thiếu dữ liệu để so, hoặc sự kiện doanh nghiệp chưa được cập nhật. Nguyên nhân được ghi
ngay dưới bảng dự báo ở trang của mã; riêng kỳ hạn 252 phiên mà chưa có số thì không hiện. Ô trống
không bao giờ được thay bằng 0% hay 50%.

## Danh sách theo dõi của bạn

Dấu sao lưu tối đa 100 mã. Khi chưa đăng nhập, danh sách chỉ nằm trong trình duyệt của thiết bị này:
nó không sang thiết bị khác, và có thể mất khi bạn xoá dữ liệu trình duyệt. Danh sách để bạn tự theo
dõi, không phải danh mục đầu tư hay khuyến nghị.

## Đọc cho đúng

Khả năng tăng 60% không có nghĩa giá chắc chắn tăng, cũng không có nghĩa giá sẽ tăng 60%. Hãy đọc nó
cùng kỳ hạn, ngày của dữ liệu, và việc nó có còn là số thử nghiệm hay không.
