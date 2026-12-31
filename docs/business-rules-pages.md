# Quy tắc nghiệp vụ của các trang

Các quy tắc trước đây chỉ nằm trong chú thích của `src/`.

## Thị trường

- Sàn HNX không còn cổ phiếu nào nên HNX-Index đã đứng: không hiện nó ở dải chỉ số và ô tìm mã.
- Khối ngoại của phiên về sau giá, khoảng 15:46–22:00; trong lúc ấy phải ghi ngày của phiên cũ.

## Màu

- Màu giá (xanh, đỏ, vàng, tím, xanh lơ) chỉ dùng cho giá và dòng tiền; lỗi và nhắc nhở dùng màu cảnh báo.
- Khu quản trị không có giá nên mức CRITICAL, ERROR và việc thất bại được tô đỏ.

## Trang

- Trang có xác suất cho người dùng phải có câu miễn trừ; trang quản trị thì không cần.
- Khoá và mở khoá tài khoản báo bằng thư, không bằng thông báo.

## Quản trị

- Việc `SUCCEEDED` vẫn có thể có mã lỗi: trang phải đọc `stats` và nói ra, không để dòng xanh che mất.
- Cảnh báo được hỏi theo mức, không theo thời gian: các dòng mới nhất toàn `INFO` sẽ che cảnh báo nặng.
- Trang nguồn dữ liệu chỉ đọc, trừ công tắc chọn nguồn giá điều chỉnh. Giới hạn số lần gọi sửa bằng migration, vì đặt quá cao thì nguồn chặn IP.
- Giới hạn 1 lần/phút là giá trị đặt có chủ ý cho nguồn nội bộ.
- Đọc mã nguồn ẩn phải có lý do và một lần bấm; mỗi lần đọc một lý do mới. Sổ ghi không được giấu dòng nào.
- Quản trị viên khoá lại được tài khoản mà người kiểm duyệt đã khoá; từ đó chỉ quản trị viên mở được, và không có thư thứ hai.
