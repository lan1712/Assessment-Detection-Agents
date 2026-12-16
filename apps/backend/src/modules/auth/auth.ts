import type { RefreshSessions } from './auth.sessions.js';
export type Role = 'STUDENT' | 'LECTURER';
export interface AuthUser {
  id: string;
  username: string;
  display_name: string;
  role: Role;
  student_code: string | null;
  password_hash: string;
  is_active: boolean;
}

export interface UserRepository {
  findByUsername(username: string): Promise<AuthUser | null>;
  findById(id: string): Promise<AuthUser | null>;
  createStudent?(user: AuthUser): Promise<AuthUser | null>;
}

export interface TokenRevocations {
  isRevoked(token: string): Promise<boolean>;
  revoke(token: string, expiresAt: number): Promise<void>;
}

export interface AuthConfig {
  jwtSecret: string;
  jwtIssuer: string;
  jwtAudience: string;
  loginLimit?: number;
  joinCodeSecret?: string;
  revocations?: TokenRevocations;
  sessions?: RefreshSessions;
  refreshTtlSeconds?: number;
  trustedOrigins?: string[];
}

export function publicUser(user: AuthUser) {
  return {
    id: user.id, username: user.username, display_name: user.display_name,
    role: user.role, student_code: user.student_code
  };
}
