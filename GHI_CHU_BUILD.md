# Ghi chú quá trình build (Luyện Ngữ Điệu PWA)

Tài liệu này ghi lại các quyết định và giả định kỹ thuật được áp dụng theo đặc tả:

1. **Lưu trữ cục bộ (Offline-first)**:
   - Toàn bộ metadata (video, thư mục, người nói, transcript, bản ghi âm, cài đặt) lưu trong IndexedDB (`ngu-dieu-db`).
   - Toàn bộ tệp media (video, âm thanh, ảnh thumbnail, file ghi âm) ưu tiên lưu trong **Origin Private File System (OPFS)**. Nếu trình duyệt hoặc ngữ cảnh không hỗ trợ `FileSystemFileHandle.createWritable()`, ứng dụng tự động chuyển sang lưu Blob trong IndexedDB.
   - Gọi `navigator.storage.persist()` khi khởi động để hạn chế trình duyệt tự xóa dữ liệu.

2. **Xử lý video offline với `ffmpeg.wasm`**:
   - Dùng `@ffmpeg/core` đơn luồng và đóng gói sẵn `ffmpeg-core.js` + `ffmpeg-core.wasm` trong thư mục `public/ffmpeg/` (được Service Worker cache sẵn để chạy hoàn toàn offline, không tải từ CDN, không đòi hỏi header COOP/COEP).
   - Mỗi lần tải lên chỉ cắt một đoạn. Khi chọn `Chất lượng gốc` và không cắt thì sao chép trực tiếp không cần giải mã lại; khi chọn `Chất lượng gốc` và có cắt thì ưu tiên cắt nhanh (`-c copy`), tự động mã hóa lại nếu định dạng gốc không hỗ trợ cắt stream.
   - Chức năng "Chỉ lưu âm thanh" khi tải lên và "Chuyển sang âm thanh" trong Thông tin video dùng chung một hàm `convertVideoToAudio` (xuất AAC `.m4a`).

3. **Ghi âm và luyện giọng (Chế độ shadowing)**:
   - Khi nhấn giữ nút ghi âm, hình ảnh video tiếp tục chạy nhưng âm thanh gốc được tắt tiếng để micro không thu lẫn tiếng gốc.
   - Đoạn ghi âm ngắn hơn 0,3 giây bị bỏ qua. Không ghi đè lên đoạn ghi âm cũ; khi chạm tới đầu đoạn ghi âm tiếp theo sẽ tự dừng và lưu.
   - Phát lại nhiều đoạn dùng `AudioContext` + `AudioBufferSourceNode` đồng bộ theo thời gian của thẻ `<video>`, giữ nguyên cao độ giọng khi đổi tốc độ phát (`preservesPitch`).

4. **Nhập nhanh văn bản & Trích xuất AI**:
   - Giao diện nhập nhanh "Văn bản" bổ sung nút "Đánh dấu" để gắn mốc thời gian ngay khi nghe; các dòng chưa đánh dấu được chia đều thời gian theo số ký tự.
   - Chuẩn AI chép lời sử dụng API tương thích OpenAI (`POST {endpoint}/audio/transcriptions`, `response_format=verbose_json`). Tệp dài tự động trích âm thanh mono 16kHz và chia nhỏ dưới ngưỡng 25 MB rồi ghép mốc thời gian lại.

5. **Xóa tệp gốc trên điện thoại**:
   - Hỗ trợ thử dùng `showOpenFilePicker` để xin quyền ghi nếu trình duyệt hỗ trợ; trên Android Chrome nếu trình duyệt không cấp quyền xóa tệp hệ thống, ứng dụng sẽ nhắc người dùng tự xóa thủ công sau khi lưu thành công.

6. **Hệ thống giao diện & Font ngoại tuyến (Thiết kế lại)**:
   - **Font chữ đóng gói offline (`woff2`)**: Dùng `@fontsource/lexend` (weight 300/400/700) làm font tiêu đề sans hình học rộng nét mảnh, `@fontsource/inter` cho nội dung và `@fontsource/jetbrains-mono` cho số liệu thời gian/dung lượng, đóng gói trực tiếp vào bundle và được Service Worker cache sẵn (không tải từ CDN). Chọn `Lexend` thay vì `Outfit`/`Urbanist` vì `Outfit` và `Urbanist` chỉ hỗ trợ tập `latin`/`latin-ext` (thiếu dải ký tự tiếng Việt `U+1EA0–1EF9` khiến chữ có dấu bị fallback sang font hệ thống), còn `Lexend` hỗ trợ đầy đủ tập `vietnamese` với tỷ lệ hình học rộng tương đương.
   - **Bộ chọn chất lượng, tốc độ phát và ngôn ngữ AI**: Thay thế thẻ `<select>` gốc của trình duyệt bằng `OptionPickerSheet` (bottom sheet trượt từ dưới lên với các dòng viên thuốc) để đồng bộ hoàn toàn với ngôn ngữ bo tròn/viên thuốc trên Android và desktop.
   - **Biến CSS dùng chung (`src/index.css`)**: Toàn bộ màu nền (`--bg`, `--surface`, `--surface-2`), màu nhấn (`--accent`, `--on-accent`), màu cảnh báo (`--danger`), bán kính bo, khoảng cách và tốc độ chuyển động được gom tại `:root`; bảng màu sóng âm trên canvas cũng đọc trực tiếp từ biến CSS.

