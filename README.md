# Codentity AI — Project Scaffold v2 (Week 2–3)

Khung monorepo REVIEW; chưa phải ứng dụng chạy được và không phải phê duyệt triển khai.

## Bắt đầu
1. Nhận GitHub Issue W23 và Lite Pack riêng từ trưởng nhóm qua kênh được phép.
2. Đọc hai file 00_BAT_DAU_TAI_DAY.md và 01_REQUIREMENTS_TRONG_TAM.md trong pack; đọc README và AGENTS.md của module.
3. Sau khi scaffold được review/merge, clone repo một lần hoặc cập nhật main: `git switch main`, `git pull --ff-only origin main`. Tạo branch `feature-w23-tvX-<task>` (thay X và task bằng ID thực).
4. Kiểm tra Node 24, Python 3.12, Git và AI DevKit hiện có. Không re-init cấu hình. Exact pins và quyền cài đặt cần review. Root npm lock chỉ khóa workspace links, chưa có dependency ứng dụng; `npm ci` chỉ dùng trên Node24 đã duyệt.
5. Review, setup và synthetic fixtures làm song song. Chỉ code PoC sau khi có phạm vi thử nghiệm được phép. Báo blocker ngay; không chờ service thật, dùng mock rõ ràng.
6. Khi được phép push, chỉ push thay đổi công khai an toàn lên feature branch; mở PR, đính kèm test evidence và yêu cầu reviewer khác. Không tự merge main.

## Workspace
| Path | Module |
|---|---|
| apps/web | Frontend |
| apps/backend | Core API và worker (một package, hai entrypoints) |
| services/judge | Judge và Static Analysis |
| services/ai-harness | AI Harness |
| research | Synthetic dataset và evaluation |
| contracts | Nơi đặt contract đã có quyền công bố |
| infra | Local infrastructure review |
| tests | Cross-module tests |

## Review status
G0 OPEN. Đây là cấu trúc thư mục và configuration mẫu, không có business implementation, active workflow, runtime, migration hay deployment. Không có lệnh build/test ứng dụng ở root vì chưa có mã ứng dụng. Tài liệu và schemas/fixtures có kiểm soát vẫn ở Lite Pack nội bộ; chỉ đưa artifact cụ thể vào Git sau khi có quyền công bố. Giữ nguyên Documents và AI DevKit hiện có. Không đăng secrets, dữ liệu sinh viên, raw provider traces hay tài liệu nội bộ. Không chạy untrusted code, gọi paid/live provider hoặc deploy.

Tuần 2–3: demo từng module ngày 11/12/2026, P1 tùy thời gian tới 13/12/2026.
