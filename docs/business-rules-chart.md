# Quy tắc nghiệp vụ của biểu đồ và tài khoản

Các quy tắc trước đây chỉ nằm trong chú thích của `packages/chart`, `src/terminal` và `src/account`.

## Biểu đồ

- Vùng khối lượng theo giá dùng màu khác màu nến; mức giá khớp nhiều nhất không dùng màu đỏ, vì đỏ là nến giảm và đường giá cuối.
- Màu của mã so sánh không trùng màu mặc định của chỉ báo nào.
- Chỉ báo dựng sẵn viết bằng chính ngôn ngữ công thức, để người dùng mở ra xem, sửa và lưu thành của mình được.
- Gỡ, xoá hay thay thì làm ngay và cho hoàn tác, thay cho hộp hỏi lại.

## Tài khoản

- Các mã vừa xem không đồng bộ giữa các máy, nhưng bị xoá khi đăng xuất hay đổi người.
- Cài đặt biểu đồ của trang mã cũ (`merix.assetChart`) vẫn là dữ liệu của tài khoản dù không còn trang nào ghi nó.
- Mặc định máy chủ cho 300 yêu cầu mỗi phút cho mỗi địa chỉ, tính cả yêu cầu của biểu đồ; đồng bộ phải chừa phần cho biểu đồ.
