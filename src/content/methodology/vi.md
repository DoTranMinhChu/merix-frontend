---
title: Cách MERIX dự báo
description: Khả năng tăng nói điều gì, tính từ giá nào, cho bao lâu, và tin được tới đâu.
heading: Khả năng tăng nói điều gì, và tin được tới đâu
lede: Trước khi dùng một con số, hãy biết nó đang trả lời câu hỏi nào.
---

## Ba kết quả, ba kỳ hạn

MERIX tính khả năng giá **tăng**, **đi ngang** và **giảm** trong 1, 5 và 21 phiên giao dịch. Ba con số
cộng lại là 100%, nên phần không tăng chưa chắc là giảm. Phiên giao dịch khác ngày lịch: 5 phiên thường là
một tuần, 21 phiên thường là khoảng một tháng.

Đi ngang nghĩa là giá đóng cửa gần như không đổi, lệch chưa tới nửa bước giá. VN-Index không có kết quả đi
ngang.

MERIX chỉ dự báo cho từng cổ phiếu và cho VN-Index.

## Tính từ giá nào

- **Từ giá mở cửa phiên tới giá đóng cửa.** Đây là con số chính, dùng ở mọi trang. Nó bắt đầu từ giá mở
  cửa của phiên ngay sau lúc phát, tức mức giá sớm nhất còn có thể mua được khi đã đọc dự báo.
- **So với giá đóng cửa phiên trước.** Dòng phụ ở trang của mã, chỉ cho 1 phiên. Nó gồm cả khoảng trống qua
  đêm: phần giá đã nhảy ngay lúc mở cửa thì không mua kịp nữa.

Dự báo được phát từ 08:40 tới trước 09:00 của mỗi phiên, từ những gì đã biết lúc ấy, và không sửa
sau khi phiên mở. Thiếu dữ liệu vào giờ đó thì hôm ấy không có dự báo. Khi thị trường đã mở cửa mà chưa có
dự báo của hôm nay, trang nói rõ như vậy và ghi ngày của các con số cũ.

## Giá và dữ liệu đầu vào

Biểu đồ vẽ giá đóng cửa đã điều chỉnh, từ dữ liệu đã thu thập, không phải giá đang khớp. Mỗi mã ghi rõ
phiên mới nhất của nó; giá và dự báo có thể được cập nhật vào lúc khác nhau.

Dữ liệu được dùng đúng theo lúc nó có mặt: thông tin chưa công bố ở thời điểm dự báo không được dùng
như thể đã biết. Khi nhiều nguồn cùng có giá của một phiên, MERIX chọn nguồn được ưu tiên cao hơn; hai
nguồn ưu tiên ngang nhau thì chọn theo mã nguồn. Nguồn nào tải về trước **không** được tính tới, vì
điều đó chỉ phản ánh lịch chạy máy, không nói nguồn nào đáng tin hơn.

Mô hình tự tính mức tăng giảm từ giá gốc và các sự kiện quyền, còn biểu đồ vẽ giá đã điều chỉnh sẵn của nguồn,
nên hai bên có thể lệch nhau chút ít.

## Con số đến từ đâu

**Mặc định, con số bạn thấy là mức nền.** Mức nền là tỉ lệ tăng trung bình trong quá khứ của các cổ phiếu, có
chỉnh theo việc giá của mã ấy hay đứng yên tới đâu. VN-Index thì dùng tỉ lệ của chính nó.
Mã nào giá hay đứng yên thì khả năng tăng và khả năng giảm đều thấp hơn. Ngoài điều đó, mức nền giống nhau ở
mọi mã, nên không phải là tín hiệu riêng của mã nào.

MERIX có một mô hình riêng, nhưng chỉ cho hiện con số của nó ở những kỳ hạn đã chứng minh được là đoán tốt
hơn mức nền. Việc đó được quyết định bằng một lần chấm duy nhất trên số liệu 2015–2024, theo các tiêu chuẩn
viết ra từ trước. Kỳ hạn nào không đạt, hay chỉ được chấm để tham khảo, thì vẫn hiện mức nền.

## Kết quả chấm

Mô hình được chấm một lần, ngày 01/01/2027, trên 2.498 phiên của 2015–2024. Phần lớn không đạt:

- **Từng cổ phiếu, 1 phiên từ giá mở cửa: không đạt.** Mô hình chỉ tốt hơn mức nền rất ít, và các con số phần
  trăm của nó lệch khỏi thực tế nhiều hơn mức cho phép.
- **Từng cổ phiếu, 1 phiên so với giá đóng cửa: không đạt.** Kỳ hạn này đã bị loại trước khi chấm, vì cách chấm
  khó nhận ra một mô hình chỉ tốt hơn chút ít. Dù được chấm nó cũng không đạt: số ít dự báo từ 70% trở lên chỉ
  đúng 53%.
- **VN-Index, 1 phiên từ giá mở cửa: không đạt.** Mô hình không tốt hơn mức nền một cách đáng tin.
- **Kỳ 5 và 21 phiên:** chỉ để tham khảo, không thể đạt.
- **VN-Index, 1 phiên so với giá đóng cửa: đạt.** Sai số (bình phương) nhỏ hơn mức nền khoảng 3%, và nhỏ hơn ở cả ba giai đoạn
  2015–2017, 2018–2020, 2021–2024.

Kỳ hạn duy nhất đạt cũng có ba điều cần biết:

- Chỗ nó đoán tốt hơn chủ yếu đến từ khoảng trống qua đêm. Từ lúc mở cửa tới lúc đóng cửa, chưa thấy nó tốt hơn
  mức nền, nên đừng trông vào nó để mua sau khi phiên mở.
- Các số từ 70% trở lên quá lạc quan: trung bình là 74%, nhưng VN-Index chỉ tăng 61% trong 140 lần như vậy
  (2016–2024), gần bằng một phiên bình thường (56%).
- Đây là kiểm chứng thăm dò trên số liệu quá khứ. Chỉ các dự báo phát từ nay về sau mới xác nhận được.

Khoảng 43% số phiên của các cổ phiếu không có dự báo, phần lớn vì mã không có giao dịch, nên không được chấm. Các cổ
phiếu đã huỷ niêm yết nhiều khả năng bị thiếu trong dữ liệu. MERIX không chỉnh mô hình rồi chấm lại trên cùng
những năm ấy, vì điểm số khi đó không còn nói lên điều gì.

## Đã kiểm chứng hay chưa

- **Chưa kiểm chứng:** con số là mức nền. Trên trang, những số này được gọi là **"Thử nghiệm"**.
- **Đã kiểm chứng:** con số là của mô hình, ở một kỳ hạn đã đạt. Đạt nghĩa là tính trung bình nó đoán tốt hơn
  mức nền, không có nghĩa là từng dự báo đều đúng.

Từng con số trông như mọi số khác, không bị làm mờ; trang chỉ nói một lần, ngay gần bảng số, rằng đó là số
thử nghiệm. Khi bảng dự báo của một mã có cả hai loại thì số thử nghiệm mang dấu \*. Dự báo đã cũ cũng là số thử nghiệm.

## Ba trường hợp khi đọc một con số

- **Chưa có dự báo:** MERIX từ chối và nói lý do. Không có con số nào, ô chỉ ghi dấu “–”.
- **Khác mức nền:** số màu xanh dương, cao hoặc thấp hơn mức nền một cách rõ rệt. Mô hình đưa ra cả một khoảng
  cho khả năng tăng, với độ tin 90%, và mức nền nằm ngoài khoảng ấy. Số từ 70% trở lên còn được tô nền.
- **Không khác mức nền:** số đã kiểm chứng nhưng không tô màu. Mức nền vẫn nằm trong khoảng ấy, nên mã này
  chưa có gì khác những mã còn lại. Khi khoảng ấy chưa đủ tin cậy, MERIX không hiện nó và cũng không coi con
  số là khác mức nền.

## Khi nào không có dự báo

Một mã có thể không có dự báo vì chưa đủ 250 phiên giá, không có giá hay không có giao dịch ở phiên liền
trước, mới lên sàn hoặc vừa giao dịch lại sau thời gian dài, thiếu số liệu đầu vào, hoặc giá chưa được điều
chỉnh theo sự kiện quyền. Nguyên nhân được ghi ở phần dự báo của trang mã. Ô trống không bao giờ được thay bằng 0% hay
50%.

## Danh sách theo dõi của bạn

Dấu sao lưu tối đa 100 mã. Khi chưa đăng nhập, danh sách chỉ nằm trong trình duyệt của thiết bị này:
nó không sang thiết bị khác, và có thể mất khi bạn xoá dữ liệu trình duyệt. Danh sách để bạn tự theo
dõi, không phải danh mục đầu tư hay khuyến nghị.

## Đọc cho đúng

Khả năng tăng 60% không có nghĩa giá chắc chắn tăng, cũng không có nghĩa giá sẽ tăng 60%. Hãy đọc nó
cùng kỳ hạn, phiên mà nó bắt đầu, và việc nó có còn là số thử nghiệm hay không.
