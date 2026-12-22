# Bàn giao bộ synthetic MVP · #57

**Phạm vi kiểm tra offline** · PR #117 kế thừa PR #99 tại `a2e36f4`. TV1 đã chạy Native Judge trên 20 bài synthetic. Phần đánh giá A/B/C dùng [phản hồi Mock cố định](replay26.md).

## Bộ mẫu và đầu ra kỳ vọng

[Manifest](../../datasets/manifests/synthetic_w23_manifest.json) có 20 mã nguồn riêng biệt theo SHA-256, gồm 10 C++ và 10 Python. Mỗi ngôn ngữ có 5 mẫu LOW, 4 MEDIUM, 1 HIGH theo nhãn Similarity MOCK. Bộ tuần 1 nằm ngoài tập này.

[Kế hoạch chạy thử](../../datasets/review/smoke_cases.json) dùng cùng quy tắc đánh số cho cả hai ngôn ngữ. Cột kết quả mô tả stdout dự kiến. Mỗi kết quả có ký tự xuống dòng cuối.

| Mã cuối | Tác vụ | Đầu vào | Kết quả dự kiến |
| --- | --- | --- | --- |
| 01–05 | Đếm số nguyên tố nhỏ hơn N | Lần lượt 0, 2, 3, 10, 11, 12, 100 qua stdin | 0, 0, 1, 4, 4, 5, 25 |
| 06 | Tìm vị trí đầu tiên của phần tử trùng | Ví dụ cố định | 1 |
| 07 | Tổng lớn nhất của đoạn con | Ví dụ cố định | 6 |
| 08 | Kiểm tra chuỗi đối xứng | Ví dụ cố định | 1 |
| 09 | Đếm giá trị đạt ngưỡng | Ví dụ cố định | 3 |
| 10 | Đường đi có tổng nhỏ nhất trên lưới | Ví dụ cố định | 7 |

Đối chiếu bằng `native_handoff` với gói đầu vào gốc và JSONL do TV1 gửi cho thấy 20/20 bài AC, 80/80 ca đạt. Trường `NOT_RUN` trong kế hoạch mô tả thời điểm trước khi chạy. Kết quả gốc được lưu riêng. Các bài 06–10 tự khởi tạo dữ liệu, nên chỉ kiểm được ví dụ trong mã. Trước khi dùng để đánh giá tổng quát, cần thống nhất đầu vào, bổ sung ca biên và cập nhật hash nếu sửa nguồn.

## Kết quả kiểm tra và giới hạn

- [Bộ demo](e2e_demo_bundle.json) chọn 01, 02, 10 cho mỗi ngôn ngữ. Hai ca HIGH dùng đoạn cập nhật bảng quy hoạch động tại C++ dòng 18–20 và Python dòng 11–12. Đây là hai tín hiệu độc lập do Mock cung cấp. Không có kết quả đo tương đồng chéo ngôn ngữ.
- Test gọi CLI `score_mock` cục bộ cho hai ca HIGH với sandbox, rubric và phản hồi mô phỏng. Mỗi ca kiểm hai câu Viva, vị trí dẫn chứng, tổng điểm theo kịch bản và việc giữ đáp án ngoài nhận xét. Test không thực thi mã bài nộp. Điểm trong test không dùng làm điểm chuẩn.
- Kiểm tra A/B/C và OFFICIAL trên fixture `tv3_sum_01` đối chiếu tổng điểm, dấu hiệu lộ mã và đáp án. Cần người đọc rà lại nguy cơ diễn đạt lời giải bằng văn xuôi.
- Đã sửa lỗi ghép cặp C++ với Python, chỉ số dòng lệch, chữ tiếng Việt bị hỏng và trạng thái test set không đồng nhất. Đã bỏ khai báo chấm mù điền sẵn.

## Điều kiện để nghiệm thu

1. TV1 và TV4 rà `Documents/rubric.json` và `Documents/test_cases.json` cho 10 bài Count Primes. Hash tệp ứng viên nằm ở `bt01_candidates`. Bộ chạy thử nhỏ tách riêng với 5 test BT01, trong đó có ca hiệu năng. Chưa dùng rubric BT01 cho bài 06–10.
2. Sau khi chốt rubric, test và quyền chạy, TV1 chạy trong sandbox đã duyệt. TV4 [đối chiếu verdict](../../README.md), lưu bằng chứng riêng và thay ba hash chờ trong manifest bằng hash của bản được duyệt. Khi thay manifest cần cập nhật hash trong bộ demo.
3. TV4 chia bốn lô theo [hướng dẫn chấm](../../ground_truth/RATING.md). Đã chuẩn bị 40 vị trí cho 20 bài. Hiện có 0/20 bài có consensus thật. Không dùng dữ liệu mock thay cho phiếu chấm.
4. TV3 và TV6 chạy lại luồng Worker với fixture được duyệt và ghi lỗi thực tế. Reviewer độc lập kiểm tra trước khi đóng #57.
