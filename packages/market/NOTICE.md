# Nguồn gốc

Chép từ broker_intelligence `market-contract` ở commit `750b1eb` ngày 21/12/2026; từ đây MERIX phát triển riêng.

Chép: `src/timeframes.ts` và `test/timeframes.test.ts`, giữ nguyên.

Không chép:

- `calendar.ts` (lịch phiên giao dịch trong ngày);
- các kiểu luồng trực tiếp (`StreamEvent`, `RealtimeStream`, `ProviderAdapter`, `CONNECTION_STATES`).

Lý do: MERIX chỉ có giá ngày, không có dữ liệu trong phiên hay luồng thời gian thực.

Phần của MERIX: `src/daily.ts` (khung ngày/tuần/tháng, giờ phiên UTC+7, đổi đơn vị, gộp tuần/tháng).
