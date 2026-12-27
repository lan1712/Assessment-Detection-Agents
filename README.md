# Codentity AI

Codentity AI hỗ trợ giảng viên giao bài lập trình Python và C++, theo dõi quá trình chấm, xem kết quả phân tích tương đồng và quyết định công bố điểm. Sinh viên nộp bài và xem điểm, nhận xét sau khi kết quả được công bố.

## Các thành phần chính

| Thành phần | Chức năng | Hướng dẫn |
|---|---|---|
| [Backend](apps/backend/) | Core API và Worker xử lý tác vụ | [README Backend](apps/backend/README.md) |
| [Frontend](apps/web/) | Giao diện dành cho giảng viên và sinh viên | [README Frontend](apps/web/README.md) |
| [AI Harness](services/ai-harness/) | Dịch vụ Python đánh giá bài nộp và sinh câu hỏi vấn đáp | [README AI Harness](services/ai-harness/README.md) |
| [Judge](services/judge/) | Chạy bài nộp trong sandbox và phân tích tĩnh | [README Judge](services/judge/README.md) |
| [Tài liệu](docs/) | Tài liệu kỹ thuật theo phiên bản | [Review 05](docs/v1.4/review05/README.md) |

**Thư mục hỗ trợ** · [Hợp đồng API](contracts/) · [Dataset và đánh giá](research/) · [Hạ tầng](infra/) · [Kiểm thử liên module](tests/)

## Tuần 7 · Tích hợp và nghiệm thu v1.4

- **Worker và D1 trên Cloudflare staging.** Đã kiểm tra công bố và thu hồi điểm, quyền xem kết quả sau F5 và điều kiện AUTO. Trên môi trường cô lập, nhóm đã kiểm tra khôi phục D1 và xác nhận bài đủ điều kiện chỉ được công bố một lần khi Cron chạy bù. [Biên bản kiểm thử #114](https://github.com/lan1712/Assessment-Detection-Agents/issues/114)
- **Native Judge.** Luồng chạy bài trong sandbox đã được nghiệm thu trên staging với dữ liệu synthetic, gồm các ca timeout, giới hạn bộ nhớ và phục hồi sau lỗi. [Nghiệm thu #108](https://github.com/lan1712/Assessment-Detection-Agents/issues/108#issuecomment-8056681823)
- **AI Harness.** Trong lượt demo local, Gemini thật đã sinh hai câu vấn đáp cho bài có mức rủi ro cao. Judge, Static và Similarity dùng mock trong lượt này. [Kết quả demo local](https://github.com/lan1712/Assessment-Detection-Agents/issues/114#issuecomment-8099025166)
- **Còn chờ nghiệm thu.** Cần kiểm chứng luồng chấm lại qua UI/API sau khi thu hồi điểm và tổng duyệt độc lập từ môi trường sạch với hai lớp, cả Python và C++. [Checklist AC13](https://github.com/lan1712/Assessment-Detection-Agents/issues/114)

## Bắt đầu làm việc

Mở README của module phụ trách trong bảng trên để xem cách thiết lập và chạy thử. Nếu làm việc với Worker và D1, bắt đầu từ [hướng dẫn staging](apps/backend/staging/README.md). Quy tắc công bố điểm và thu hồi nằm trong [đặc tả Review 05](docs/v1.4/review05/09-Publication.md).

Các lượt kiểm thử dùng dữ liệu synthetic. Khi ghi kết quả lên issue, ghi rõ commit, môi trường, dịch vụ thật hoặc mock và kết quả quan sát được.
