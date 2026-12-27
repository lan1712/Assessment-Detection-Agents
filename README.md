# Codentity AI

## Các thành phần chính

| Thành phần | Chức năng | Hướng dẫn |
|---|---|---|
| [Backend](apps/backend/) | Core API và Worker xử lý tác vụ | [README Backend](apps/backend/README.md) |
| [Frontend](apps/web/) | Giao diện dành cho giảng viên và sinh viên | [README Frontend](apps/web/README.md) |
| [AI Harness](services/ai-harness/) | Dịch vụ Python đánh giá bài nộp và sinh câu hỏi vấn đáp | [README AI Harness](services/ai-harness/README.md) |
| [Judge](services/judge/) | Chạy bài nộp trong sandbox và phân tích tĩnh | [README Judge](services/judge/README.md) |
| [Tài liệu](docs/) | Tài liệu kỹ thuật theo phiên bản | [Review 05](docs/v1.4/review05/README.md) |

**Thư mục hỗ trợ** · [Hợp đồng API](contracts/) · [Dataset và đánh giá](research/) · [Hạ tầng](infra/) · [Kiểm thử liên module](tests/)

## Bắt đầu
1. Nhận GitHub Issue W23 và Lite Pack riêng từ trưởng nhóm qua kênh được phép.
2. Đọc hai file 00_BAT_DAU_TAI_DAY.md và 01_REQUIREMENTS_TRONG_TAM.md trong pack; đọc README và AGENTS.md của module.
3. Sau khi scaffold được review/merge, clone repo một lần hoặc cập nhật main: `git switch main`, `git pull --ff-only origin main`. Tạo branch `feature-w23-tvX-<task>` (thay X và task bằng ID thực).
4. Kiểm tra Node 24, Python 3.12, Git và AI DevKit hiện có. Không re-init cấu hình. Exact pins và quyền cài đặt cần review. Root npm lock chỉ khóa workspace links, chưa có dependency ứng dụng; `npm ci` chỉ dùng trên Node24 đã duyệt.
5. Review, setup và synthetic fixtures làm song song. Chỉ code PoC sau khi có phạm vi thử nghiệm được phép. Báo blocker ngay; không chờ service thật, dùng mock rõ ràng.
6. Khi được phép push, chỉ push thay đổi công khai an toàn lên feature branch; mở PR, đính kèm test evidence và yêu cầu reviewer khác. Không tự merge main.

## Trạng thái tại thời điểm tạo scaffold (tuần 2–3)
G0 OPEN. Đây là cấu trúc thư mục và configuration mẫu, không có business implementation, active workflow, runtime, migration hay deployment. Không có lệnh build/test ứng dụng ở root vì chưa có mã ứng dụng. Tài liệu và schemas/fixtures có kiểm soát vẫn ở Lite Pack nội bộ; chỉ đưa artifact cụ thể vào Git sau khi có quyền công bố. Giữ nguyên Documents và AI DevKit hiện có. Không đăng secrets, dữ liệu sinh viên, raw provider traces hay tài liệu nội bộ. Không chạy untrusted code, gọi paid/live provider hoặc deploy.

Tuần 2–3: demo từng module ngày 11/12/2026, P1 tùy thời gian tới 13/12/2026.
