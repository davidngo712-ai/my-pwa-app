# Hướng dẫn sử dụng và cài đặt Luyện Ngữ Điệu (PWA Android)

## 1. Chạy thử trên máy tính
Yêu cầu đã cài **Node.js** (phiên bản 18 trở lên). Mở Terminal trong thư mục dự án và chạy:

```bash
npm install
npm run dev
```

Mở trình duyệt vào địa chỉ hiển thị (mặc định `http://localhost:3000`).

## 2. Đóng gói bản chính thức và đưa lên điện thoại Android
Để chạy trên điện thoại và cài được thành ứng dụng (PWA), trình duyệt Android Chrome yêu cầu trang web phải chạy qua **HTTPS** (hoặc `localhost`).

1. Tạo bản build tĩnh:
   ```bash
   npm run build
   ```
   Toàn bộ mã nguồn tĩnh sẵn sàng chạy nằm trong thư mục `dist/` (bao gồm cả bộ xử lý video offline `ffmpeg.wasm`).

2. Đưa thư mục `dist/` lên một dịch vụ hosting tĩnh miễn phí có HTTPS (ví dụ: **Cloudflare Pages**, **Vercel**, **Netlify**, hoặc **GitHub Pages**).
   - Hoặc nếu chỉ test trong cùng mạng Wi-Fi bằng máy tính, bạn có thể dùng `npx vite preview --host` kết hợp công cụ tạo HTTPS nội bộ hoặc `cloudflared tunnel` để mở trên điện thoại.

## 3. Cài thành ứng dụng lên màn hình chính Android
1. Mở đường dẫn HTTPS của web bằng trình duyệt **Google Chrome** trên điện thoại Android.
2. Nhấn nút **Cài app** hiển thị ngay góc trên bên phải màn hình Thư viện (hoặc nút **Cài ứng dụng lên màn hình chính** trong mục **Cài đặt**).
   - Hoặc nhấn biểu tượng ba chấm (`⋮`) góc trên phải Chrome → chọn **Cài đặt ứng dụng** / **Thêm vào màn hình chính**.
3. Sau khi mở lần đầu, ứng dụng đã tự lưu sẵn toàn bộ giao diện và bộ xử lý video vào bộ nhớ đệm, có thể dùng **hoàn toàn ngoại tuyến (offline)** (trừ tính năng Trích xuất AI cần mạng).
4. **Chia sẻ video nhanh từ app khác**: Khi đang xem tệp video/âm thanh trên điện thoại, bạn có thể nhấn **Chia sẻ (Share)** và chọn **Luyện Ngữ Điệu** để mở thẳng vào màn hình thêm video.
