import { userSchema } from "@assessment/shared";
import { z } from "zod";
import { SESSION_COOKIE } from "./auth/session.js";
import { assignmentOpenApiPaths, assignmentOpenApiSchemas } from "./openapi-assignments.js";

const json = (schema: object) => ({ "application/json": { schema } });
const ok = { description: "Thành công.", content: json({ $ref: "#/components/schemas/Ok" }) };
const error = (description: string, ...codes: string[]) => ({
  description,
  content: json({
    type: "object", required: ["error"],
    properties: { error: { type: "string", enum: codes } },
  }),
});
const internalError = { $ref: "#/components/responses/InternalServerError" };
const oauthUnavailable = error("Chưa cấu hình Google OAuth.", "oauth_not_configured");
const cookieHeader = (description: string) => ({ description, schema: { type: "string" } });

// Keep paths/status codes in sync with app.ts and routes/auth.ts.
export const openApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "Assessment Detection Agents API",
    version: "0.0.0",
    description: "API kiểm tra hệ thống và xác thực Google bằng session cookie. Đăng nhập tại /api/auth/google trong trình duyệt cùng origin, sau đó dùng Try it out để gọi /api/auth/me hoặc logout. Swagger UI dùng cookie trình duyệt hiện có; không nhập cookie HttpOnly bằng nút Authorize. Các endpoint OAuth trả redirect nên cần dùng luồng điều hướng trình duyệt thay vì Try it out.",
  },
  servers: [{ url: "/" }],
  tags: [
    { name: "System", description: "Trạng thái ứng dụng và kết nối database." },
    { name: "Auth", description: "Google OAuth, thông tin người dùng và đăng xuất." },
    { name: "Assignments", description: "Tạo, xem, sửa, xóa bài tập cùng test case và rubric." },
  ],
  paths: {
    ...assignmentOpenApiPaths,
    "/api/health": {
      get: {
        operationId: "getHealth", tags: ["System"], summary: "Kiểm tra ứng dụng đang chạy",
        description: "Liveness check, không truy vấn database.",
        responses: { "200": ok },
      },
    },
    "/api/ready": {
      get: {
        operationId: "getReadiness", tags: ["System"], summary: "Kiểm tra kết nối database",
        responses: { "200": ok, "503": error("Không kết nối được database.", "database_unavailable") },
      },
    },
    "/api/auth/google": {
      get: {
        operationId: "startGoogleLogin", tags: ["Auth"], summary: "Bắt đầu đăng nhập Google",
        description: "Mở URL này trong trình duyệt. Tạo state và PKCE verifier trong cookie HttpOnly, SameSite=Lax, thời hạn 600 giây; Secure khi dùng HTTPS. Chuyển hướng tới Google.",
        responses: {
          "302": {
            description: "Chuyển hướng tới Google để đăng nhập.",
            headers: {
              Location: { description: "URL đăng nhập Google với state và PKCE S256.", schema: { type: "string", format: "uri" } },
              "Set-Cookie": cookieHeader("Hai header Set-Cookie: assessment_oauth_state và assessment_oauth_verifier."),
            },
          },
          "503": oauthUnavailable,
          "500": internalError,
        },
      },
    },
    "/api/auth/google/callback": {
      get: {
        operationId: "completeGoogleLogin", tags: ["Auth"], summary: "Callback Google OAuth",
        description: "Google điều hướng về endpoint này. Yêu cầu cookie assessment_oauth_state trùng state và cookie assessment_oauth_verifier từ bước đăng nhập. Xóa hai cookie OAuth sau callback. Khi thành công, tạo session mới và thu hồi session cũ. Không gọi thủ công bằng Try it out.",
        parameters: [
          { name: "state", in: "query", required: true, description: "State phải khớp cookie OAuth.", schema: { type: "string" } },
          { name: "code", in: "query", description: "Authorization code từ Google; bắt buộc khi không có error.", schema: { type: "string" } },
          { name: "error", in: "query", description: "Lỗi khi người dùng từ chối hoặc Google từ chối đăng nhập.", schema: { type: "string" } },
        ],
        responses: {
          "302": {
            description: "Đăng nhập thành công, chuyển hướng về trang chủ.",
            headers: {
              Location: { schema: { type: "string", const: "/" } },
              "Set-Cookie": cookieHeader("Tạo assessment_session (HttpOnly, SameSite=Lax, Secure trên HTTPS), hết hạn sau 7 ngày; xóa các cookie OAuth."),
            },
          },
          "400": error("State/cookie không hợp lệ, đăng nhập bị từ chối hoặc thiếu code.", "invalid_oauth_state", "oauth_denied", "missing_oauth_code"),
          "401": error("Không đổi được code hoặc không xác minh được profile Google.", "oauth_failed"),
          "503": oauthUnavailable,
          "500": internalError,
        },
      },
    },
    "/api/auth/me": {
      get: {
        operationId: "getCurrentUser", tags: ["Auth"], summary: "Lấy thông tin người dùng hiện tại",
        security: [{ sessionCookie: [] }],
        responses: {
          "200": { description: "Người dùng đang đăng nhập.", content: json({ $ref: "#/components/schemas/User" }) },
          "401": error("Chưa đăng nhập hoặc session đã hết hạn/bị thu hồi.", "unauthenticated"),
          "500": internalError,
        },
      },
    },
    "/api/auth/logout": {
      post: {
        operationId: "logout", tags: ["Auth"], summary: "Đăng xuất và thu hồi session",
        description: "Không cần request body. Thu hồi session nếu có và xóa cookie; gọi nhiều lần hoặc chưa đăng nhập vẫn thành công. Nếu có Origin, phải khớp origin của APP_URL. Sec-Fetch-Site=cross-site luôn bị từ chối.",
        security: [{}, { sessionCookie: [] }],
        responses: {
          "200": { ...ok, headers: { "Set-Cookie": cookieHeader("Xóa cookie assessment_session với Max-Age=0.") } },
          "403": error("Origin không khớp APP_URL hoặc request đến từ cross-site.", "invalid_origin"),
          "500": internalError,
        },
      },
    },
  },
  components: {
    securitySchemes: {
      sessionCookie: {
        type: "apiKey", in: "cookie", name: SESSION_COOKIE,
        description: "Cookie HttpOnly do callback Google tạo, thời hạn cố định 7 ngày. Đăng nhập bằng trình duyệt cùng origin để Swagger UI tự gửi cookie.",
      },
    },
    schemas: {
      ...assignmentOpenApiSchemas,
      User: z.toJSONSchema(userSchema),
      Ok: { type: "object", required: ["ok"], properties: { ok: { type: "boolean", const: true } } },
    },
    responses: {
      InternalServerError: error("Lỗi nội bộ khi xử lý request.", "internal_server_error"),
    },
  },
};
