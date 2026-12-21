# Công bố điểm · Review 05

Ngày 21/12/2026, Lân xác nhận Nghĩa và Tài đã đồng ý chính sách Auto Publish. Bản này chốt thiết kế. Chưa triển khai lịch hay thay đổi D1 từ xa.

## Một nguồn quy tắc

D1 dùng thời gian máy chủ tính bằng giây Unix. View auto_eligible gom các điều kiện ngoài thời gian. Hai view con dùng chung điều kiện này. Không lưu WAITING_DEADLINE vào bảng, không thay trạng thái delivery hoặc jobs. TV2 đọc bằng một truy vấn trong phạm vi quyền của người dùng. Không trả trực tiếp các cột của view nội bộ.

| Điều kiện theo thứ tự | API và FE |
|---|---|
| Có current_publications | PUBLISHED. Student chỉ xem kết quả của mình. |
| Đã REVOKE và chưa công bố lại | PENDING_REVIEW. Xóa điểm cũ. REVOKED chỉ là kết quả thao tác thu hồi của giảng viên. |
| Thuộc waiting_deadline, tức giờ máy chủ nhỏ hơn deadline_at | WAITING_DEADLINE. Đình hiển thị “Đã chấm, chờ đến hạn công bố”. Không tính vào số chờ duyệt tay. |
| Thuộc publication_candidates, đã tới hạn, chưa ghi quyết định | GRADING tạm thời cho tới khi Worker ghi thành công. Không hiển thị điểm cuối. |
| Không thuộc các trường hợp trên | Theo blocker, giữ điểm, tiến trình hoặc duyệt tay hiện hành. Không tự suy ra low khi thiếu dữ liệu. |

## Tài · Lịch chạy

Gọi cùng lệnh 04-auto.review.sql sau khi ghi thành công ASSESS và từ scheduled() của Cloudflare Worker mỗi phút (cron UTC `* * * * *`). Kiểm tra cả bài quá hạn bị lỡ lượt. Mỗi lần ghi tối đa 50 bài. Nếu đầy thì xử lý tiếp trong giới hạn lượt chạy, phần còn lại để lượt sau. Nếu lỗi thì giữ nguyên chưa công bố, ghi lỗi vận hành đã lọc và kiểm tra lại ở lượt kế. Không gọi lại Gemini để công bố. Không cam kết đúng giây tới hạn.

Giữ nguyên cổng kiểm tra trong trigger và khóa duy nhất. Nếu hai tác nhân chạy cùng lúc, chỉ quyết định hợp lệ được ghi. Sau REVOKE không tự đăng lại. Giới hạn này áp dụng cho AUTO. Không thay đổi quyền duyệt tay đã định nghĩa.

## Chính sách theo bằng chứng

| Tình huống | ASSESS | Quyết định |
|---|---|---|
| AVAILABLE, low | Chạy | Tự công bố khi qua hạn và đủ điều kiện |
| AVAILABLE, medium | Chạy | Giảng viên duyệt |
| AVAILABLE, high | Chạy | 2–3 câu Viva, gặp trực tiếp, giảng viên xác nhận rồi quyết định, không hết hạn |
| UNAVAILABLE, NO_PEER | Chạy với risk null | Duyệt tay, không sinh Viva |
| UNAVAILABLE, PROVIDER_ERROR | Chờ thử lại | Hết lượt chuyển BLOCKED |
| WAITING hoặc PARTIAL | Chờ đủ bằng chứng | Không tự công bố |

## Tài · TV6
Grade Now đóng nhận bài và chấm sớm theo lần giao. Giữ nguyên deadline_at, không lấy closed_at thay hạn. Chế độ AUTO/MANUAL của deliveries điều khiển lúc chốt bài. Cả hai đều áp dụng chính sách công bố Low.

Worker chỉ ghi AVAILABLE khi đã kiểm đủ kết quả Similarity. Chỉ ghi ready=1 sau khi kiểm bằng chứng đúng snapshot, phiên bản và hash, không còn lỗi. Khi chấm lại phải vô hiệu hóa ready cũ trước khi tạo thế hệ mới. Phải cập nhật AI Harness để hiểu NO_PEER trước khi cho chạy thật, chưa hỗ trợ thì báo rõ, không giả lập low.

Sau mỗi lượt ASSESS thành công và theo lịch khi tới hạn, chạy 04-auto.review.sql. Mỗi lượt tối đa 50 bài, chạy tiếp khi đầy. Kiểm tra thế hệ mới nhất của JUDGE, STATIC, ASSESS, có hash kết quả, không lỗi, không giữ điểm, quét hợp lệ. Mọi bài đã có lịch sử quyết định đều bị loại khỏi tự công bố, kể cả đã thu hồi. Bản SQL chưa tự tạo lịch chạy.

## Nghĩa · TV2
Dùng giờ máy chủ. AUTO chỉ ở Worker, không nhận từ client. Ghi quyết định mới kèm idempotency và events trong cùng giao dịch cho yêu cầu giảng viên. Chủ lớp có thể ADJUST hoặc REVOKE kèm lý do riêng. Sau thu hồi chỉ giảng viên được công bố lại. Đọc điểm từ current_publications, không đọc tùy ý dòng lịch sử. Xem 04-ERD.md và 05-API.md.

## Đình và Vũ
Hiển thị riêng trạng thái chờ hạn, giữ điểm, chờ duyệt và chưa có bài đối chiếu cho giảng viên. Kiểm thử bằng tài khoản sinh viên trước hạn, sau hạn, sau thu hồi và sau điều chỉnh. Kiểm tra lịch sử nội bộ không lọt vào phản hồi cho sinh viên.

Chỉ áp dụng schema.sql cho DB local trống. Cần migration riêng nếu triển khai trên DB đã có dữ liệu.
