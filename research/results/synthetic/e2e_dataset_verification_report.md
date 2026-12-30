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

## Bàn giao điểm consensus #57

[Ground truth](../../ground_truth/consensus_57.csv) gồm 130 quyết định cuối, mỗi dòng định danh bởi bài và tiêu chí. Hai người chấm độc lập chưa xem điểm AI hoặc phiếu của nhau. Codex đối chiếu giúp người điều phối. Hai phiếu khớp 127 mục, ba mục lệch được phân xử theo rubric và mã gốc. Tổng nhóm 01–05 là 81,75/100, nhóm 06–10 là 98/100. Phiếu cá nhân lưu riêng. [Biên bản và SHA-256 bảng consensus](https://github.com/lan1712/Assessment-Detection-Agents/issues/57#issuecomment-8220174301).

Manifest dùng SHA-256 của mã nguồn gốc và byte tệp rubric. Test set dùng JSON của mảng test_cases sắp khóa, dấu phân cách phẩy và hai chấm, UTF-8, theo runner. Evidence là SHA-256 của dòng JSONL tương ứng, bỏ ký tự kết dòng. Tra sample_id trong phiên tương ứng để tái kiểm.

| Nhóm | Rubric và nguồn correctness | SHA-256 tệp JSONL riêng |
|---|---|---|
| 01–05 | docs/bt01/rubric.json · 5 test BT01/bài, Round 2 (44 AC, 6 TLE) | `10388720fc998bbc8865c847fbc51c1ad8e09070da9f6f22db0468fe126a5cb3` |
| 06–10 | rubric-v2-DRAFT.json trong gói v2 đã duyệt · 5 ca biên/bài qua adapter, 50 AC. Style chấm trên mã gốc | `30aacbed4fc2dd2363bade5d8c910c683307e240ce836bed7393c5c7947a967a` |

Observed verdict trong demo thuộc phiên smoke 80 ca. Hai phiên trong bảng cung cấp evidence cho điểm correctness. Còn chờ TV3/TV6 đối chiếu luồng Worker, rà feedback bằng tay và review độc lập gói bàn giao.
