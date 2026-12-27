# BT01 Dataset v1.0 — bản bàn giao kỹ thuật, nhãn nguồn gốc chưa nghiệm thu

Bài Count Primes, C++17: đọc N (0..5.000.000), xuất duy nhất số lượng số nguyên tố nhỏ hơn N.

## Thành phần
- 5 bài viết tay H01–H05: giữ nguyên từng byte; SHA-256 khớp bằng chứng MiniJudge.
- 5 bài mô phỏng C01–C05. REF01 là mã tham chiếu ngoài 10 bài nộp, được đưa vào tập so sánh để kiểm tra exact copy.
- REF01 và C01 lấy từ file Nguyen ban(3).cpp đã bỏ lời nhắc nhập. Bản trước chỉnh sửa lưu trong archive, không đưa vào scan.
- C02 tạo bằng đổi đúng hai tên biến m → dem và count → demUoc; không thay đổi byte khác. C03–C05 dùng file (3) mới nhất.
- C05 có nguy cơ truy cập ngoài biên do mảng 100001 phần tử; giữ nguyên, không thực thi ngoài sandbox.

## Bàn giao nhóm 1.1
1. Chỉ chuyển scan_input/scan_request.json cho người chạy thuật toán. Request theo API đề xuất POST /api/v1/similarity/scans, có 11 mục và ID trung tính S01–S11; student_id là ID giả lập. Không gửi manifest, bảng nhãn, mapping hoặc archive trước khi quét.
2. Lưu kết quả quét nguyên văn; dùng reviewer/scan_id_mapping.csv để đối chiếu với mã H/C/REF.
3. similarity_ground_truth.csv gồm 55 cặp không thứ tự, không tự so sánh. label=1 là quan hệ đã kiểm chứng bằng cách tạo dữ liệu; label trống là chưa xác nhận. proposed_label chỉ là giả định, không dùng như Ground Truth đã duyệt. Có 3 cặp dương đã xác minh (REF01–C01, REF01–C02, C01–C02), 12 cặp dương dự kiến và 40 cặp âm dự kiến chưa xác nhận.
4. Xác nhận với người tạo C03–C05: nguồn trực tiếp hay nối tiếp; với C05 lưu bằng chứng/prompt AI nếu có. Xác nhận các nhóm nguồn độc lập trước khi chốt nhãn âm. Không suy ra đạo văn từ thuật toán giống nhau.
5. API hiện tại chỉ trả max_similarity và matched_with_submission_id; muốn tính Precision/Recall/F1 cấp cặp trên 55 cặp cần output similarity từng cặp hoặc giao thức quét từng cặp được hai nhóm thống nhất. Không tính F1 chính thức khi còn thiếu nhãn hoặc dự đoán.

## Kiểm tra kỹ thuật
- 11/11 file qua g++ -std=c++17 -fsyntax-only (không chạy code; không thay thế MiniJudge).
- 5/5 hash H khớp Sandbox đã chạy; không chạy lại H. Chưa chấm Sandbox C01–C05.
- SHA-256 REF01 = C01; C02 đổi ngược hai tên biến thu lại đúng byte của REF01.
- Không có điểm tương đồng thực tế trong bộ này; level mô tả kiểu biến đổi, không phải ngưỡng risk hay phần trăm similarity.

## Trạng thái
Hoàn thành chuẩn hóa và đóng gói kỹ thuật. Task 7 vẫn chờ xác nhận nguồn C03–C05, nhãn âm và bàn giao/chấp thuận nhóm 1.1.
