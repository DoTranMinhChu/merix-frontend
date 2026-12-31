# Quy tắc nghiệp vụ của các gói

Các quy tắc trước đây chỉ nằm trong chú thích của `packages/` và `services/`.

## Kiểm thử chiến lược

- Cổ phiếu mua phiên T về trong ngày T+2, sau giờ mở cửa, nên sớm nhất bán ở giá mở cửa T+3.
- Không biết khối lượng của phiên thì coi là không khớp, để kết quả không đẹp hơn sự thật.
- Lệnh lớn hơn khối lượng của phiên vẫn khớp đủ; bảng kết quả phải nói rõ điều này.

## Công thức

- `stdev` và `bbands` dùng độ lệch chuẩn tổng thể (chia cho `n`) để khớp AmiBroker và các bản Bollinger khác.
- Chỉ báo ẩn đăng bằng bộ biên dịch 0.1.0 giữ nghĩa cũ của `not` cho tới khi đăng lại.

## Chỉ báo ẩn

- Chấp nhận để lộ việc một chỉ báo ẩn có gọi chỉ báo ẩn khác hay không, vì mỗi lần dò tốn một bộ tham số của hạn mức ngày.
- Lượt gọi chỉ báo ẩn khi xét cảnh báo ở vòng nền không tính vào hạn mức của ai.
