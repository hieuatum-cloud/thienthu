# Thiên Thu

Game đối kháng 2 người, mỗi người một thiết bị (điện thoại hoặc máy tính).
Một người là **Vua** xây lăng, người kia là **Kẻ Trộm Mộ** đến sau một nghìn năm. Vua đặt cây non, Kẻ Trộm thấy cổ thụ.

## Đưa lên Vercel

**Cách 1: qua GitHub.** Đẩy thư mục này lên một repository, vào Vercel chọn *Add New > Project*, chọn repository đó rồi bấm *Deploy*. Không cần chỉnh gì.

**Cách 2: từ máy tính.** Mở terminal trong thư mục này rồi chạy:

```bash
npx vercel --prod
```

Không cần cơ sở dữ liệu hay khóa API nào.

## Chạy thử ở máy

```bash
npm install
```

```bash
npm run dev
```

Mở hai cửa sổ trình duyệt đặt **cạnh nhau**. Nếu mở hai tab trong cùng một cửa sổ, tab bị che được tính là đã rời game nên trận sẽ tạm dừng.

## Hai máy nối với nhau thế nào

Ba đường chạy song song, đường nào sống thì dùng:

1. **Nối thẳng** hai máy (WebRTC), nhanh nhất.
2. **`/api/relay`**, hàm WebSocket chạy ngay trên Vercel của bạn. Hai người chỉ gặp nhau ở đây khi Vercel đưa họ vào cùng một máy chủ, điều này thường đúng nhưng không được cam kết.
3. **Trạm MQTT công cộng** miễn phí (EMQX, HiveMQ, Mosquitto). Gói tin được mã hóa bằng khóa sinh từ mã phòng.

Nếu chơi thường xuyên và muốn chắc chắn hơn, tạo một trạm MQTT riêng (có gói miễn phí) rồi điền biến môi trường theo `.env.example`.

## Tạm dừng

Một người đóng tab, chuyển ứng dụng, khóa màn hình hoặc mất mạng thì trận dừng ở cả hai máy và sân đấu bị che. Mở lại link cũ là vào đúng trận, đếm ngược 3-2-1 rồi chơi tiếp. Mất mạng đột ngột được phát hiện sau khoảng 3 giây, và trận tua về đúng lúc còn liên lạc. Sau 60 giây, người ở lại được chọn chờ tiếp hoặc nhận thắng.

## Chỉnh luật chơi

Mọi con số (thời gian hiệp, giá xây, tốc độ, đuốc…) nằm trong `src/game/rules.ts`.

```bash
npm test
```
