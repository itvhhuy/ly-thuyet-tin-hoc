# Hướng dẫn Sử dụng & Triển khai Phần mềm Thi Trắc nghiệm CNTT

## 1. Cấu trúc đường link của phần mềm

Thư mục `phan-mem-thi` là ứng dụng web tĩnh hoàn chỉnh, có thể mở trực tiếp trên máy hoặc đưa lên **GitHub Pages / Vercel / Netlify** miễn phí để lấy đường link gửi cho học viên:

| Đối tượng nhận link | Đường dẫn tương đối | Chức năng |
|---|---|---|
| Giảng viên (Trang tổng hợp) | `/` (`index.html`) | Xem cả 2 chương trình, sao chép nhanh mọi đường link, mở công cụ quản lý đề |
| Học viên **Tin học Cơ bản** | `/co-ban/` | Trang riêng chỉ hiển thị chương trình **Tin học Cơ bản** (Bộ đề 1 & Bộ đề 2) |
| Trực tiếp **Cơ bản - Bộ đề 1** | `/co-ban/de-1/` | Vào thẳng phòng thi **Tin học Cơ bản - Bộ đề số 1** |
| Trực tiếp **Cơ bản - Bộ đề 2** | `/co-ban/de-2/` | Vào thẳng **Tin học Cơ bản - Bộ đề số 2** (tự mở khi cập nhật đề 2) |
| Học viên **Tin học Nâng cao** | `/nang-cao/` | Trang riêng chỉ hiển thị chương trình **Tin học Nâng cao** (Bộ đề 1 & Bộ đề 2) |
| Trực tiếp **Nâng cao - Bộ đề 1** | `/nang-cao/de-1/` | Vào thẳng phòng thi **Tin học Nâng cao - Bộ đề số 1** |
| Trực tiếp **Nâng cao - Bộ đề 2** | `/nang-cao/de-2/` | Vào thẳng **Tin học Nâng cao - Bộ đề số 2** (tự mở khi cập nhật đề 2) |

> Ngoài đường dẫn thư mục ở trên, trang gốc `index.html` cũng hỗ trợ tham số URL như:
> `?ct=co-ban`, `?ct=nang-cao`, `?ct=co-ban&de=1`, `?ct=co-ban&de=2`, `?ct=nang-cao&de=1`, `?ct=nang-cao&de=2`.

---

## 2. Quy tắc bốc 30 câu hỏi & Chấm điểm

- **Tin học Cơ bản** (120 câu / 6 Module `IU01` – `IU06`): Mỗi lượt thi lấy ngẫu nhiên **5 câu / Module × 6 Module = 30 câu**.
- **Tin học Nâng cao** (120 câu / 3 Module `IU07` – `IU09`): Mỗi lượt thi lấy ngẫu nhiên **10 câu / Module × 3 Module = 30 câu**.
- **Chống trùng lặp thông minh**: Các lượt thi liên tiếp trên cùng trình duyệt tự động ưu tiên bốc những câu chưa xuất hiện ở lượt trước trong từng Module, đảm bảo mỗi lần thi là một bộ 30 câu mới và bao phủ hết 120 câu chỉ sau 4 lần làm bài.
- **Thời gian làm bài**: Đếm ngược **30 phút** (có thể nộp bài sớm, hết giờ hệ thống tự động nộp bài).
- **Sau khi nộp bài**: Hiển thị điểm thang 10, đánh giá Đạt/Chưa đạt, thống kê tỷ lệ đúng theo từng Module và hiển thị chi tiết đáp án đúng/sai cho cả 30 câu để người thi ôn học.

---

## 3. Cách bổ sung Bộ đề số 2 sau này

Khi có file Word Bộ đề 2 (có định dạng giống Bộ đề 1: tiêu đề `MODULE ...:...` và **đáp án đúng tô chữ màu đỏ**):

- **Cách 1 (Khuyên dùng trên Windows)**:
  1. Chép file Word mới (đặt tên có `Version 2` hoặc `De 2`, ví dụ `CNTT CB - Version 2 - 2027.docx`) vào `ly-thuyet\co-ban\` hoặc `ly-thuyet\nang-cao\`.
  2. Nhấp đúp file `phan-mem-thi\cap-nhat-ngan-hang-cau-hoi.bat`.
  3. Bộ đề số 2 sẽ tự động mở khóa ngay lập tức!

- **Cách 2 (Trực tiếp trên trình duyệt)**:
  1. Mở `phan-mem-thi/quan-ly-de.html`.
  2. Chọn Chương trình, chọn `Bộ đề số 2`, chọn file `.docx` -> nhấn **Đọc & Kiểm tra file .docx**.
  3. Nhấn **Tải file question-bank.js mới** và chép đè vào `phan-mem-thi/assets/data/question-bank.js`.

---

## 4. Đưa lên mạng miễn phí để gửi link cho học viên

Chỉ cần tải nguyên thư mục `phan-mem-thi` lên một trong các nền tảng web tĩnh miễn phí:
- **Netlify Drop** (`https://app.netlify.com/drop`): Kéo thả thư mục `phan-mem-thi` vào trình duyệt là có ngay đường link `https://ten-trang.netlify.app/co-ban/` và `https://ten-trang.netlify.app/nang-cao/` trong 10 giây.
- **GitHub Pages** hoặc **Vercel**: Đưa nội dung thư mục `phan-mem-thi` lên repository GitHub và bật GitHub Pages / Vercel.
