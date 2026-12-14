# Karaoke YouTube

Ứng dụng karaoke dùng nguồn bài hát từ YouTube: tìm bài, xếp hàng đợi và phát lần lượt như ở phòng karaoke. Máy tính làm màn hình phát, còn mọi người dùng điện thoại cùng WiFi để chọn bài và điều khiển.

## Tính năng

- **Tìm bài trên YouTube**: tự thêm chữ "karaoke" vào từ khoá (có thể tắt)
- **Hàng đợi**: thêm bài, ưu tiên lên đầu, phát ngay, đưa lên hoặc xuống, xoá từng bài hay xoá hết, tự bỏ bài trùng
- **Điều khiển phát**: tạm dừng, phát tiếp, hát lại, tua, chỉnh âm lượng, tắt tiếng, qua bài
- **Tự chuyển bài** khi hết bài. Video bị chặn nhúng thì tự bỏ qua
- **Tên người hát** ghi kèm mỗi bài
- **Yêu thích**: bấm hình trái tim để lưu bài (tối đa 500 bài), xem lại ở tab Yêu thích
- **Lịch sử**: 50 bài gần nhất, thêm lại vào hàng đợi chỉ với một lần bấm
- **Điều khiển từ xa bằng điện thoại**: quét mã QR, cài được như app (PWA). Nhiều người chọn bài cùng lúc, hàng đợi đồng bộ theo thời gian thực
- **Lưu trạng thái**: hàng đợi, bài đang phát, vị trí đang phát và âm lượng vẫn còn sau khi tắt app
- **App desktop (Electron)** có chặn quảng cáo YouTube và chế độ toàn màn hình

## Công nghệ

| Thành phần | Công nghệ |
| --- | --- |
| Server | Node.js, Express 5, Socket.IO |
| Giao diện | HTML, CSS và JavaScript thuần, YouTube IFrame Player API |
| App desktop | Electron, `@ghostery/adblocker-electron` |
| Đóng gói | electron-builder |
| Mã QR | `qrcode` |

## Yêu cầu

- Node.js 18 trở lên ([nodejs.org](https://nodejs.org))
- Máy tính và điện thoại dùng chung một mạng WiFi (nếu muốn chọn bài bằng điện thoại)

## Cài Karaoke trên Mac (từ file .dmg)

Bản Mac chỉ chạy trên máy chip Apple (M1 trở lên). App chưa được Apple xác thực nên lần mở đầu tiên cần cho phép thủ công.

1. Mở file `.dmg`, kéo **Karaoke** vào **Applications**.
2. Mở Karaoke. Khi hiện cảnh báo, bấm **Done** (đừng bấm Move to Trash).
3. Vào **menu Apple → System Settings → Privacy & Security**, kéo xuống dưới, bấm **Open Anyway** cạnh tên Karaoke.
4. Nhập mật khẩu máy. Từ lần sau mở bình thường.

Nếu báo "Karaoke is damaged" hoặc không có nút Open Anyway, mở **Terminal**, dán lệnh này rồi mở lại app:

```bash
xattr -dr com.apple.quarantine /Applications/Karaoke.app
```

## Cài đặt

```bash
git clone https://github.com/NgAnhQuoc/app-karaoke.git
cd app-karaoke
npm install
```

## Chạy ứng dụng

### App desktop (nên dùng)

```bash
npm run desktop
```

Hoặc bấm đúp:

- macOS: `start-mac.command`
- Windows: `start-windows.bat`

Hai file này tự chạy `npm install` nếu chưa cài, rồi mở app desktop. App có chặn quảng cáo và tự phát bài.

### Chạy trên trình duyệt

```bash
npm start
```

Sau đó mở `http://localhost:5329`. Cách này **không chặn quảng cáo**.

## Chọn bài bằng điện thoại (iOS / Android)

1. Kết nối điện thoại vào cùng mạng WiFi với máy tính.
2. Quét mã QR trên màn hình phát, hoặc mở `http://<IP-máy-tính>:5329/remote`.
3. Để dùng như một app:
   - iOS: Safari → Chia sẻ → **Thêm vào MH chính**
   - Android: Chrome → menu → **Cài đặt ứng dụng**

Nếu Windows hỏi cấp quyền mạng cho Node.js, hãy chọn **Cho phép** (Private network) để điện thoại kết nối được.

## Phím tắt trên màn hình phát

| Phím | Chức năng |
| --- | --- |
| `Space` / `K` | Tạm dừng / Phát tiếp |
| `J` / `L` | Tua lùi / tới 10 giây |
| `←` / `→` | Tua lùi / tới 5 giây |
| `↑` / `↓` | Tăng / giảm âm lượng 5% |
| `0`–`9` | Nhảy tới 0%–90% thời lượng bài |
| `M` | Tắt / bật tiếng |
| `F` | Toàn màn hình |
| `N` | Qua bài tiếp theo |
| `Esc` | Thoát toàn màn hình (app desktop) |

## Phát trên Smart TV (LG, Samsung, Sony...)
1. Tivi kết nối cùng WiFi với máy tính đang mở app Karaoke.
2. Mở trình duyệt trên tivi, gõ `http://<IP-máy-tính>:5329` (tivi tự chuyển sang trang `/tv`).
3. Bấm OK để bắt đầu, chọn bài bằng điện thoại.

Phím điều khiển: OK / Play / Pause để dừng hoặc phát, trái / phải tua 10 giây, Channel Up hoặc nút xanh lá để qua bài, nút đỏ để hát lại.
Trang `/tv` viết cho trình duyệt đời cũ, nhưng xem trên tivi vẫn có quảng cáo YouTube.

## Chặn quảng cáo

Chỉ có trong app desktop (`npm run desktop`). App chặn quảng cáo theo 3 lớp:

1. Xoá dữ liệu quảng cáo (`adPlacements`, `adSlots`, `playerAds`) khỏi phản hồi của YouTube trước khi trình phát đọc tới (`electron/youtube-preload.js`). Đây là cách uBlock Origin đang làm.
2. Chặn request quảng cáo bằng bộ lọc của Ghostery (`@ghostery/adblocker-electron`).
3. Nếu quảng cáo vẫn lọt qua, app tự bấm "Bỏ qua". Quảng cáo không bỏ qua được thì app tắt tiếng và tua tới cuối (`electron/ad-skipper.js`).

YouTube hay thay đổi cách chèn quảng cáo nên đôi khi quảng cáo vẫn lọt qua. Video phát trên điện thoại không được chặn quảng cáo.

## Tuỳ chọn

| Biến môi trường | Mặc định | Mô tả |
| --- | --- | --- |
| `PORT` | `5329` | Cổng chạy server |
| `YOUTUBE_API_KEY` | (không có) | Tìm bài bằng YouTube Data API v3 thay vì đọc trang tìm kiếm của YouTube |
| `KARAOKE_DATA_DIR` | `./data` | Thư mục lưu `state.json` (app đã đóng gói dùng thư mục `userData` của Electron) |

Ví dụ:

```bash
PORT=8080 npm start
YOUTUBE_API_KEY=xxx npm start
```

## Đóng gói app macOS

```bash
npm run build:mac
```

File app nằm ở `dist/mac-arm64/Karaoke.app` (bản cho Apple Silicon, ký ad-hoc).

## Cấu trúc thư mục

```
.
├── server.js              # Server Express + Socket.IO, quản lý hàng đợi và lưu trạng thái
├── youtube.js             # Tìm bài trên YouTube (đọc trang tìm kiếm hoặc dùng Data API)
├── electron/
│   ├── main.js            # Mở app desktop, khởi động server, bật chặn quảng cáo
│   ├── youtube-preload.js # Xoá dữ liệu quảng cáo trong trình phát YouTube
│   ├── ad-skipper.js      # Tự bỏ qua quảng cáo còn lọt
│   └── window-preload.js  # Cầu nối toàn màn hình giữa app và giao diện
├── public/
│   ├── index.html         # Màn hình phát
│   ├── remote.html        # Màn hình điều khiển trên điện thoại
│   ├── player*.js         # Trình phát và các nút điều khiển
│   ├── shared.js          # Tìm bài, hàng đợi, yêu thích (dùng chung cho cả hai màn hình)
│   ├── manifest.webmanifest, sw.js  # PWA
│   └── styles.css
├── assets/                # File SVG gốc của icon và logo
├── start-mac.command
└── start-windows.bat
```

`data/` (trạng thái khi chạy) và `dist/` (bản build) không được đưa lên git.
