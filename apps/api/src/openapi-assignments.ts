import { assignmentInputSchema, assignmentPatchSchema, assignmentTestCaseSchema } from "@assessment/shared";
import { z } from "zod";

const json = (schema: object) => ({ "application/json": { schema } });
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const security = [{ sessionCookie: [] }];
const errors = {
  "400": { description: "invalid_input (kèm issues) hoặc invalid_json.", content: json(ref("AssignmentError")) },
  "401": { description: "unauthenticated: cần session hợp lệ.", content: json(ref("AssignmentError")) },
  "403": { description: "forbidden: không đủ quyền/không sở hữu bài; invalid_origin: sai origin hoặc cross-site.", content: json(ref("AssignmentError")) },
  "404": { description: "assignment_not_found.", content: json(ref("AssignmentError")) },
  "409": { description: "assignment_code_exists: mã bài đã có trong các bài của giáo viên này.", content: json(ref("AssignmentError")) },
  "413": { description: "payload_too_large: body vượt 8 MiB.", content: json(ref("AssignmentError")) },
  "500": { $ref: "#/components/responses/InternalServerError" },
};
const idParameter = { name: "id", in: "path", required: true, description: "UUID bài tập do backend tạo.", schema: { type: "string", format: "uuid" } };
const date = { type: "string", format: "date-time" };
const uuid = { type: "string", format: "uuid" };
const summary = {
  type: "object", required: ["id", "teacherId", "code", "title", "languages", "deadlineAt", "createdAt", "updatedAt"],
  properties: { id: uuid, teacherId: uuid, code: { type: "string" }, title: { type: "string" },
    languages: { type: "array", items: { type: "string", enum: ["cpp", "python"] } },
    deadlineAt: { anyOf: [date, { type: "null" }] }, createdAt: date, updatedAt: date },
};
const detailInput = z.toJSONSchema(assignmentInputSchema);

export const assignmentOpenApiSchemas = {
  AssignmentCreate: { ...z.toJSONSchema(assignmentInputSchema, { io: "input" }),
    description: "Một file C++/Python; rubric tổng 10 điểm, key không trùng, mỗi mức không vượt maxPoints. starterCode chỉ dùng ngôn ngữ đã cho phép. teacherId/id do backend xác định. Mã bài phân biệt hoa thường, duy nhất trong mỗi giáo viên." },
  AssignmentPatch: { ...z.toJSONSchema(assignmentPatchSchema), minProperties: 1,
    description: "Chỉ sửa trường được gửi. testCases/rubric/starterCode được thay toàn bộ khi có mặt. Kiểm tra tính hợp lệ của toàn bộ dữ liệu sau khi ghép với bản đã lưu." },
  AssignmentSummary: summary,
  AssignmentDetail: { ...detailInput, additionalProperties: false,
    required: [...(detailInput.required ?? []), "id", "teacherId", "createdAt", "updatedAt"],
    properties: { ...detailInput.properties, ...summary.properties,
      testCases: { type: "array", items: z.toJSONSchema(assignmentTestCaseSchema), minItems: 0, maxItems: 32,
        description: "Giáo viên sở hữu nhận toàn bộ; sinh viên chỉ nhận isSample=true (có thể rỗng)." },
      hiddenTestCount: { type: "integer", minimum: 0, description: "Chỉ trả cho sinh viên: số test ẩn, không kèm nội dung." } },
  },
  AssignmentError: { type: "object", required: ["error"], properties: { error: { type: "string" }, issues: {
    type: "array", items: { type: "object", properties: { path: { type: "array", items: { anyOf: [{ type: "string" }, { type: "number" }] } }, message: { type: "string" } } },
  } } },
};

export const assignmentOpenApiPaths = {
  "/api/assignments": {
    post: {
      operationId: "createAssignment", tags: ["Assignments"], summary: "Giáo viên tạo bài tập, test case và rubric", security,
      description: "Lấy teacherId từ session. Lưu cả ba bảng bằng một transaction. Cookie assessment_session, không dùng Bearer token.",
      requestBody: { required: true, content: json(ref("AssignmentCreate")) },
      responses: { "201": { description: "Đã tạo bài tập.", headers: { Location: { schema: { type: "string" } } }, content: json(ref("AssignmentDetail")) }, ...errors },
    },
    get: {
      operationId: "listAssignments", tags: ["Assignments"], summary: "Danh sách bài tập", security,
      description: "Giáo viên xem bài mình tạo; sinh viên đã đăng nhập xem mọi bài (bản đầu chưa có lớp học/publish). Chỉ trả tóm tắt, sắp xếp mới nhất trước.",
      parameters: [
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 20 } },
        { name: "offset", in: "query", schema: { type: "integer", minimum: 0, maximum: 1000000, default: 0 } },
      ],
      responses: { "200": { description: "Danh sách có phân trang.", content: json({ type: "object", required: ["items", "limit", "offset"],
        properties: { items: { type: "array", items: ref("AssignmentSummary") }, limit: { type: "integer" }, offset: { type: "integer" } } }) },
        "400": errors["400"], "401": errors["401"], "500": errors["500"] },
    },
  },
  "/api/assignments/{id}": {
    get: {
      operationId: "getAssignment", tags: ["Assignments"], summary: "Chi tiết bài tập theo quyền người xem", security, parameters: [idParameter],
      description: "Chủ bài xem toàn bộ. Sinh viên chỉ xem test mẫu và số lượng test ẩn. Giáo viên khác bị từ chối. Cache-Control: no-store.",
      responses: { "200": { description: "Chi tiết bài tập.", content: json(ref("AssignmentDetail")) },
        "400": errors["400"], "401": errors["401"], "403": errors["403"], "404": errors["404"], "500": errors["500"] },
    },
    patch: {
      operationId: "updateAssignment", tags: ["Assignments"], summary: "Giáo viên sửa bài mình tạo", security, parameters: [idParameter],
      description: "PATCH ít nhất một trường; không gửi lại trường giữ nguyên. Mảng testCases/rubric và object starterCode được thay toàn bộ nếu gửi. Cập nhật trong transaction, khóa dòng để tránh ghi đè PATCH đồng thời.",
      requestBody: { required: true, content: json(ref("AssignmentPatch")) },
      responses: { "200": { description: "Bài tập đã cập nhật.", content: json(ref("AssignmentDetail")) }, ...errors },
    },
    delete: {
      operationId: "deleteAssignment", tags: ["Assignments"], summary: "Giáo viên xóa bài mình tạo", security, parameters: [idParameter],
      description: "Xóa bài và cascade test case/rubric. Bản hiện tại chưa có submissions; cần bổ sung kiểm tra chặn sửa test/rubric và chặn xóa khi triển khai submissions.",
      responses: { "204": { description: "Đã xóa, không có response body." }, "400": errors["400"], "401": errors["401"], "403": errors["403"], "404": errors["404"], "500": errors["500"] },
    },
  },
};
