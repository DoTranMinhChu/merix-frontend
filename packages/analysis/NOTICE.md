# Nguồn gốc

`src/backtest` chép từ broker_intelligence `frontend/src/backtest` (`simulate.ts`, `report.ts`, `optimize.ts`) ở commit `750b1eb` ngày 29/12/2026; từ đây MERIX phát triển riêng.

Lỗi của bản gốc đã sửa:

- Đường vốn ghi sau khi khớp lệnh của nến; lệnh còn mở ở cuối trừ đủ trượt giá, phí, thuế và nằm trong điểm cuối của đường vốn.
- Sharpe quy ra năm theo khung (√250, √52, √12), không luôn √252.
- Giá trị của một tham số tính bằng `from + i × step`, không cộng dồn số thực; bước quá nhỏ bị từ chối.
- Đếm số tổ hợp trước khi dựng; mỗi lý do từ chối có mã riêng, tổ hợp chạy lỗi không thành "0 lệnh".
- Tổ hợp xếp theo lãi sau phí của phần dò, dưới 10 lệnh xếp cuối; không xếp theo tỉ lệ thắng.
- Dưới một năm thì không có lãi mỗi năm và Sharpe.
- Tỉ lệ thắng, tỉ số lãi trên lỗ và số lệnh chỉ tính lệnh đã đóng; lệnh còn mở nằm riêng ở `openProfit`.

Luật của thị trường Việt Nam thêm vào: khớp ở giá mở cửa nến sau (bản gốc dùng giá đóng cửa nến sau), thuế bán, T+2, lô 100, trần sàn cứng, phiên không có khối lượng, lệnh bán hụt thì thử lại. Nến tuần, tháng xét các luật này trên phiên đầu của nó.

Cũng khác bản gốc: chỉ mua bán trong khoảng được chọn; có số "mua và giữ" để so; lệnh ghi theo giờ của nến, không theo chỉ số. Phần chạy công thức trong `optimize.ts` không chép: nơi gọi tự chạy từng tổ hợp.

`src/signals` viết lại từ `frontend/src/alerts/evaluate.ts`, `frontend/src/analysis/run.ts` và `frontend/src/analysis/presets.ts`, cùng commit. Đã sửa:

- Đường vẽ nội suy theo số thứ tự nến, và theo logarit khi thang giá là logarit; bản gốc nội suy theo giờ lịch nên lệch sau mỗi kỳ nghỉ.
- Đường xiên chỉ có giá từ điểm neo đầu trở đi; tia vẽ về bên trái bị từ chối.
- Cảnh báo đặt đúng ở mức vẫn báo khi giá rời mức; mỗi lần chạm chỉ báo một lần; sai số làm tròn không tính là khác mức.
- Mỗi phiên so với phiên gần nhất có số, và mọi phiên chưa xét đều được xét, không chỉ phiên cuối.
- Mã lâu không giao dịch bị bỏ khỏi bảng lọc; công thức chỉ có `column()` thì liệt kê mọi mã.
- Con số của mẫu lọc phải nằm trong giới hạn.
