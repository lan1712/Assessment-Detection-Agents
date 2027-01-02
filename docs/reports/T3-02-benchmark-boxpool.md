# T3-02 — Benchmark Native Judge với 1 và 2 box Isolate

**Trạng thái:** Chờ kết quả benchmark. **Ngày chạy:** … **Người chạy:** …

## Môi trường và cách đo

- VM Judge-MVP riêng, 2 vCPU, 2 GiB RAM. RAM khả dụng trước khi chạy: … MiB.
- Commit Judge/BoxPool: … · Phiên bản Isolate: … · Phiên bản compiler C++: …
- Dùng cùng hai fixture C++ synthetic A và B, cùng input, output kỳ vọng và resource profile. CPU: … · Wall time: … · RAM: … · Giới hạn output: …
- Chạy xen kẽ 5 lần mỗi cấu hình. Với 1 box, hai bài chạy tuần tự. Với 2 box, hai bài chạy đồng thời. Mỗi lần đo từ lúc gửi cặp bài đến lúc nhận đủ hai kết quả.
- Phạm vi là benchmark trên VM riêng. QA114 giữ nguyên ngân sách và hạn đã duyệt. Kết quả này dùng để đề xuất cấu hình staging sau review độc lập.

## So sánh kết quả

| Chỉ số | 1 box tuần tự | 2 box song song |
| --- | --- | --- |
| Số lần thử thực tế / dự kiến | … / 5 | … / 5 |
| Trung vị thời gian đến khi đủ hai kết quả (ms) | … | … |
| Khoảng thời gian thấp nhất–cao nhất (ms) | … | … |
| RAM đỉnh toàn VM (MiB) | … | … |
| Mức tăng swap cao nhất so với trước lượt đo (MiB) | … | … |
| Số lần hai khoảng biên dịch chồng nhau | … / 5 | … / 5 |
| Output đúng theo từng `run_id` | … / 10 bài | … / 10 bài |
| Số bài TLE / OOM | … / … | … / … |
| Cleanup và quota sau từng lượt, theo box (byte/inode) | … | … |

Mức giảm thời gian trung vị khi dùng 2 box: …% = `(median_1_box - median_2_box) / median_1_box × 100`.

Ca lỗi, lượt thiếu hoặc dữ liệu bị loại khỏi phép tính và lý do: …

## Bằng chứng gốc

| Bằng chứng | Link |
| --- | --- |
| Issue hoặc mục phê duyệt T3-02 và PR/commit BoxPool | … |
| Hai fixture, output kỳ vọng, resource profile và lệnh benchmark | … |
| Kết quả thô cả 10 lần thử, gồm thứ tự chạy, thời gian gửi/nhận, thời điểm biên dịch, `run_id`, verdict và đối chiếu output | … |
| Số liệu RAM/swap toàn VM và log cleanup/quota từng box | … |
| Review độc lập | … |

## Quyết định cho staging

- Đề xuất **1 box / 2 box / đo thêm**: …
- Lý do: … Ưu tiên 2 box khi thời gian trung vị giảm, hai lượt biên dịch thật sự chồng nhau, output khớp từng `run_id`, không phát sinh TLE/OOM và cleanup/quota đạt ở từng box.
- Người review và ngày chốt: …
