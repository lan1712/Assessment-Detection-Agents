# #57 · Đề xuất chấm độc lập cho 20 bài synthetic

**Trạng thái chờ duyệt.** Bảng này giúp hai người cùng đánh giá một yêu cầu. Chỉ chấm sau khi chốt phiên bản rubric, bộ test, nguồn và bằng chứng. Giữ nguyên các hash chờ trong manifest tới lúc đó. [Quy trình chấm](RATING.md) áp dụng cho mỗi ngôn ngữ riêng.

## Bài 01–05 · Count Primes

Đối chiếu bảy mã tiêu chí của `Documents/rubric.json` với `Documents/test_cases.json` trên từng nguồn. C01 dùng đúng năm ca của BT01, gồm cả ca hiệu năng. Bảy ca trong gói chạy thử #57 chỉ kiểm tra các đầu vào nhỏ. Không quy đổi số ca chạy thử sang điểm C01. Với O01, O02 và Q01–Q04, cần dẫn dòng nguồn và giải thích theo từng tiêu chí.

## Bài 06–10 · C++ và Python

Từng tệp chạy một ví dụ cố định. Đề xuất tách hai tiêu chí dưới đây cho mỗi bài. Chờ người phụ trách chốt thang điểm và cách chạy các ca biên. Giữ riêng mọi phiên bản sửa để nhận đầu vào vì chúng có hash nguồn khác.

| Mẫu | correctness · Quy tắc và ví dụ cần đối chiếu | style · Nội dung đọc từ mã |
| --- | --- | --- |
| 06 | Tìm vị trí đầu tiên, tính từ 0 trong mảng tăng không giảm. [2,2,2] tìm 2 cho 0, tìm 3 cho -1. Mảng rỗng cho -1. | Tên và cách cập nhật hai biên, biến giữ đáp án, điều kiện dừng. |
| 07 | Tổng lớn nhất của dãy con liên tiếp không rỗng. [-5,-2,-8] cho -2, [2,-1,3] cho 4. Cần chốt riêng quy ước mảng rỗng. | Phân biệt tổng kết thúc tại vị trí hiện tại và tổng tốt nhất. Cách khởi tạo và xử lý dữ liệu rỗng. |
| 08 | So sánh đối xứng trên chữ và số ASCII, bỏ qua hoa thường. "A,1,a" cho 1, "a1b" cho 0. Cần chốt chuỗi chỉ có dấu câu. | Vị trí lọc ký tự, chuẩn hóa chữ và kiểm tra giới hạn chỉ số. |
| 09 | Đếm toàn bộ giá trị lớn hơn hoặc bằng ngưỡng. [3,1,3] với ngưỡng 3 cho 2, mảng rỗng cho 0. | Tên hàm, tham số và cấu trúc lặp có diễn đạt rõ phép đếm toàn mảng hay không. |
| 10 | Tìm tổng nhỏ nhất từ góc trên trái đến góc dưới phải, chỉ đi phải hoặc xuống. [[7]] cho 7, [[1,9],[2,3]] cho 6. | Thứ tự cập nhật chi phí từ trên và trái, cách xử lý hàng và cột đầu. |

Đây là ca đề xuất để review. Gói gửi Huy vẫn giữ nguyên 80 lượt chạy thử. Không dùng một ví dụ cố định để xác nhận hàm đúng với mọi đầu vào.

## Khi nhận kết quả

1. Người điều phối giữ tệp JSONL gốc, đối chiếu với gói đã gửi bằng [lệnh kiểm tra](../README.md). Xin Huy xác nhận phiên VM, Isolate, quota và phạm vi chạy. Tách các mẫu thiếu, lỗi hoặc khác kỳ vọng để xem xét.
2. Ghi biên bản duyệt bộ test và rubric riêng cho từng nhóm. Lưu digest nguồn, rubric, test và bằng chứng đã duyệt. Hash một dòng JSONL trong báo cáo chỉ định vị kết quả smoke của bài đó.
3. Mỗi người chấm chỉ nhận các bài được phân công, dữ liệu kiểm thử đã duyệt và phiếu trống của mình. Ghi lý do kèm dẫn chứng. Người điều phối kiểm tra hai người thực sự khác nhau và chưa xem điểm AI.
4. Giải quyết chênh lệch theo từng tiêu chí. Chỉ đưa mẫu có consensus đã duyệt vào đánh giá MAE. Mẫu thiếu dữ liệu giữ trạng thái chờ.
