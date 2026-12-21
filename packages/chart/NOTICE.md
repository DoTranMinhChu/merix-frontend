# Nguồn gốc

Chép từ broker_intelligence `chart-engine` ở commit `750b1eb` ngày 21/12/2026; từ đây MERIX phát triển riêng.

Thay đổi so với bản gốc:

- đổi tên package `@broker/chart` thành `@merix/chart`;
- bảng màu `dark` theo token MERIX; bỏ `LIGHT_THEME` và giá trị `"light"` của `ChartTheme`;
- bỏ `demo/` và `test/fixtures/boundaries/` (fixture của test ranh giới ở gốc repo BI, không chép sang).
