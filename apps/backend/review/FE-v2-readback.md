# Bàn giao FE · Đọc lại đề và biên nhận

Hai endpoint dùng Bearer access token của phiên API v2 hiện tại. Các ID bên dưới là ví dụ. Thay bằng ID từ API danh sách hoặc từ lượt Submit.

## Lecturer mở lại đề

Gọi `GET /api/v2/revisions/{revision_id}` sau khi chọn revision từ thư viện đề. Dùng dữ liệu server để hiển thị phiên bản đã lưu khi đổi tab hoặc thiết bị. HTTP 200 trả trực tiếp object sau.

```json
{
  "revision_id": "31a261c6-f64c-4f20-9582-5df6479252ed",
  "assessment_id": "47ca8466-b653-4109-b092-25666577dda7",
  "version": 1,
  "approved": false,
  "title": "Tổng hai số",
  "statement": "Đọc hai số nguyên và in tổng.",
  "format": "TEXT",
  "languages": [
    {"language":"cpp","template":"// Header\n// Viết lời giải","editable_lines":[{"from_line":2,"to_line":2}]},
    {"language":"python","template":"","editable_lines":[]}
  ],
  "rubric": [
    {"key":"logic","description":"Kết quả đúng","max_score":7.25},
    {"key":"clarity","description":"Trình bày rõ","max_score":2.75}
  ]
}
```

Rubric giữ thứ tự đã lưu. Số dòng bắt đầu từ 1, bao gồm cả hai đầu. Đọc template và editable_lines cùng nhau theo quy tắc Monaco hiện tại. API tạo đề hiện lưu TEXT. HTTP 401 yêu cầu đăng nhập, 403 cho vai trò Student, 404 khi revision không tồn tại hoặc thuộc Lecturer khác.

## Student mở lại biên nhận

Gọi `GET /api/v2/deliveries/{delivery_id}/submissions/me` khi tải trang bài nộp và sau F5. HTTP 200 cùng dạng với biên nhận trả về lúc Submit.

```json
{
  "submission_id":"f010fb73-64b9-4197-afca-6bd49f69e55c",
  "accepted_at":"2026-12-24T09:15:00.000Z",
  "language":"cpp"
}
```

HTTP 404 với `code: NO_SUBMISSION` nghĩa là Student đã được giao bài nhưng chưa nộp. HTTP 404 với `code: NOT_FOUND` nghĩa là không tìm thấy lần giao trong phạm vi của Student. Lần giao chưa mở trả 409 NOT_OPEN. HTTP 401 yêu cầu đăng nhập, 403 cho vai trò Lecturer. Hiển thị trạng thái lỗi riêng khi mất kết nối. Chỉ dùng GET để khôi phục biên nhận.

## Kiểm tra khi có bản staging

1. Lecturer tạo đề có hai ngôn ngữ và rubric. Mở phiên trình duyệt mới, đăng nhập cùng tài khoản rồi chọn lại đề. So sánh statement, điểm rubric và vùng được sửa với bản đã lưu.
2. Student nộp bài một lần, ghi lại biên nhận rồi F5. So sánh cả ba trường. Kiểm tra Student khác cùng lần giao nhưng chưa nộp nhận NO_SUBMISSION.
