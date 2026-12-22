# Báo cáo tổng hợp thực nghiệm Mock A/B/C (Smoke tv3_sum_01 / #26)

> **Source mode: MOCK** — Dữ liệu smoke/fixture offline, không gọi API LLM thật, không tự bịa điểm/GT và không quy đổi `INVALID` / `missing` thành `0`.

| Chỉ số | Phương án A | Phương án B | Phương án C | Ghi chú |
| :--- | :---: | :---: | :---: | :--- |
| **Source mode** | MOCK | MOCK | MOCK | Bắt buộc MOCK |
| **Planned runs** | 1 | 1 | 1 | Số lượt dự kiến |
| **Valid runs** | 1 | 1 | 1 | status == VALID & score != None |
| **Invalid runs** | 0 | 0 | 0 | Không quy về 0 |
| **Technical errors** | 0 | 0 | 0 | Lỗi kỹ thuật / timeout |
| **Missing runs** | 0 | 0 | 0 | Số lượt dự kiến còn thiếu theo ID và replicate |
| **Duplicate runs** | 0 | 0 | 0 | Bản ghi thừa cùng ID và replicate |
| **Over planned** | 0 | 0 | 0 | Số bản ghi vượt kế hoạch |
| **MAE (pairs)** | PENDING (0) | PENDING (0) | PENDING (0) | Cần GT consensus độc lập |
| **Stability PASS** | 0 | 0 | 0 | 5 replicate phân biệt 1..5, spread <= 0.50 |
| **Stability FAIL** | 0 | 0 | 0 | 5 replicate phân biệt 1..5, spread > 0.50 |
| **Stability INCOMPLETE** | 1 | 1 | 1 | Thiếu/trùng replicate hoặc None |

![Biểu đồ Mock A/B/C](abc_smoke_mock_chart.svg)
