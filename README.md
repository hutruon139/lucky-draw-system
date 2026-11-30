# Lucky draw 2026

Giao diện theo thiết kế "Trọn niềm tin – Chung bước thịnh vượng", khổ 2816×1536 đúng bằng màn LED trung tâm (tự co giãn vừa màn hình khác, không bị cắt). Chạy với Node.js 20+; kiểm tra bộ nhập dữ liệu cần Python 3.9+:

```sh
npm ci
npm run dev
npm test
npm run build
```

## Hai route vận hành

- `/`: chọn phần quay, không tự bắt đầu hoặc reset.
- `/third-prize`: chỉ 15 giải ba, dừng hẳn tại màn Trao giải. Không chuyển sang giải lớn dù tiếp tục click/phím.
- `/big-prize`: bắt đầu từ giải nhì → giải nhất → giải đặc biệt, dừng tại màn Trao giải đặc biệt.

Mở hai link trên cùng domain chính của sự kiện. Mỗi phần có tiến độ và reset riêng. Mở hoặc refresh link không chọn lại người đang quay. Giữ một tab điều khiển cho mỗi phần; tab cùng phần dùng dữ liệu cũ sẽ bị khóa và yêu cầu tải lại, tránh ghi đè kết quả mới. Hai tab thuộc hai phần khác nhau có thể mở đồng thời.

Kiểm tra trình duyệt tự động (Chromium và WebKit):

```sh
npx playwright install chromium webkit
npm run test:e2e
```

Bộ kiểm tra chạy trên production build, bao gồm đủ 18 lượt trên hai route, quota, biên kết thúc, click ngoài nút Dừng, phím remote/bấm nhanh, reload giữa animation, reset/cancel riêng, chuyển phiên cũ, nhiều tab, lỗi ghi dữ liệu, lỗi tải ảnh và khung hình LED/laptop. Báo cáo nằm ở `playwright-report/index.html`; video/trace chỉ được giữ nếu test thất bại.

## Quy tắc

- 15 giải ba → 1 giải nhì → 1 giải nhất → 1 giải đặc biệt; mỗi lượt một người.
- Giải ba: 48 người (Y25–Y72), quay đúng quota: Bắc 4, Trung 3, Đông Nam Bộ 2, Tây Nam Bộ 1, Logistics 2, XNK 2, Hóa chất 1. Vùng/khối đủ quota bị loại khỏi các lượt còn lại; mỗi người còn hợp lệ có xác suất bằng nhau.
- Giải nhì và nhất: quay chung 9 người (Y10–Y15, Y17, Y18, Y20); người đã trúng giải nhì không quay tiếp giải nhất.
- Giải đặc biệt: 4 người (Y01, Y02, Y04, Y06).
- Một người chỉ trúng một lần. Chọn đều giữa những người còn hợp lệ bằng Web Crypto.

## Dữ liệu

61 người trong `src/data/participants.json`, lấy từ file "DS CODE BỐC THĂM TRÚNG THƯỞNG": mã `Y NN` (lưu 2 chữ số), tên kèm Ông/Bà (cột E), dòng NPP hiển thị (cột D), vùng/khối (`region`) và danh sách quay (`third`, `main` = nhất & nhì, `special`). Đặt `"isEligible": false` để loại một người vắng mặt; ứng dụng kiểm tra đủ người cho từng quota.

Theo xác nhận khách hàng ngày 28/11/2026, Y34 (Hữu Thành) và Y35 (Tân Thành) thuộc Tây Nam Bộ. Bộ nhập Excel sửa cả vùng tính quota và dòng NPP hiển thị cho hai mã này, dù file nguồn ghi miền Bắc. Y52–Y61 là Logistics, Y62–Y67 là XNK, Y68–Y72 là Hóa chất, theo các danh sách khách gốc.

Nhập lại từ Excel (sẽ ghi đè danh sách JSON):

```sh
python3 scripts/import_participants.py /path/to/data.xlsx
```

## Màn hình

Mỗi giải có 4 màn hình: Stand by → Quay số → Công bố → Trao giải. Ảnh nằm trong `assets/screens/`, đồng bộ từ bộ thiết kế Drive ngày 28/11/2026; mã, tên và dòng NPP do app vẽ lên. Khi quay, số nhòe theo tốc độ rồi rõ dần khi dừng, giữ tốc độ `0.01`. Khi designer cập nhật ảnh, tải thư mục Drive "LUCKY DRAW" rồi chạy (cần `pip install pillow numpy`):

```sh
python3 scripts/prepare_screens.py "/path/to/LUCKY DRAW"
```

Script xóa chữ mẫu trên màn Quay số và Công bố theo vị trí trong thiết kế. Nếu bố cục thay đổi, cập nhật tọa độ trong script và trong `src/index.css`.

## Vận hành

| Màn hình | Thao tác |
|---|---|
| Stand by | Bấm **Bắt đầu**, hoặc phím Space / Enter / → / PageDown |
| Quay số | Bấm đúng nút **Dừng** hoặc các phím trên; bấm ngoài nút không dừng. Nút bị khóa khi đang giảm tốc/chờ công bố |
| Công bố | Giải ba: bấm **Tiếp tục** để quay luôn lượt kế tiếp (sau người thứ 15 sang Trao giải). Giải khác: bấm chuột hoặc phím để sang Trao giải |
| Trao giải | Phần giải lớn: bấm chuột hoặc phím sang giải tiếp theo. Giải ba sau 15 lượt và giải đặc biệt: giữ nguyên màn Trao giải |

Remote trình chiếu thường gửi PageDown / → nên dùng được. Khi mở trang, màn hình đen tới khi tải xong toàn bộ ảnh nền và font; mọi ảnh nền được giữ sẵn nên khi đổi màn, ảnh nền và số/chữ hiện cùng lúc. Sau mỗi lần đổi màn hình, app bỏ qua thao tác trong 0,8 giây để tránh bấm đúp. Sau khi hai ô số dừng, giữ mã 1,5 giây rồi công bố. Animation dùng requestAnimationFrame, vị trí theo thời gian và transform; thay đổi kích thước không thay đổi mã đích.

Vận hành trên laptop rồi mirror màn hình; dùng chế độ toàn màn hình của trình duyệt (macOS thường là Control + Command + F), zoom 100%. Phiên được lưu tại localStorage `lucky_draw_2026_v4_third` và `lucky_draw_2026_v4_big`. Reload khi đang quay về Stand by với đúng người đã chọn; reload sau khi dừng khôi phục người trúng. Nếu còn phiên kết hợp `lucky_draw_2026_v3`, mỗi route tự chuyển đúng kết quả và người đang chờ của phần đó; bản v3 vẫn được giữ nguyên. Phiên quay tự do `v2` không được sử dụng.

Để chạy thử lại, đóng tab khác đang điều khiển cùng phần, nhấn **R** (không kèm Ctrl/Alt/Cmd) và xác nhận. Chỉ phần đang mở được reset: giải ba về Stand by giải ba, giải lớn về Stand by giải nhì; phần còn lại và bản lưu v3 không đổi. Reset ghi một phiên rỗng để reload không nhập lại kết quả v3. Bấm Cancel giữ nguyên kết quả. Nếu không ghi được dữ liệu, ứng dụng dừng và báo lỗi thay vì tiếp tục. Tab bị lỗi do kết quả thay đổi ở tab khác chỉ được tải lại, không được reset từ dữ liệu cũ.

Tiến độ nằm trong trình duyệt/profile hiện tại, không tự đồng bộ giữa máy, trình duyệt hoặc domain khác nhau. Dùng đúng hai link của một domain chính xuyên suốt sự kiện.

Chưa có âm thanh, nhập danh sách qua giao diện hay backend đồng bộ.
