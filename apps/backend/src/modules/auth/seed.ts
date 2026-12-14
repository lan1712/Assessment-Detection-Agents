import bcrypt from 'bcryptjs';
import type { AuthUser, UserRepository } from './auth.js';

export interface SeedStore extends UserRepository { save(user: AuthUser): Promise<void> }

const identities = [
  { id: '00000000-0000-4000-8000-000000000181', username: 'w23_student', display_name: 'Sinh viên giả W23', role: 'STUDENT' as const, student_code: 'W23-POC-018' },
  { id: '00000000-0000-4000-8000-000000000182', username: 'w23_lecturer', display_name: 'Giảng viên giả W23', role: 'LECTURER' as const, student_code: null }
];

export async function seedSyntheticUsers(store: SeedStore, password: string) {
  if (password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) throw new Error('Mật khẩu seed cần ít nhất 12 ký tự và không quá 72 byte.');
  const existing: (AuthUser | null)[] = [];
  // Kiểm tra toàn bộ identity trước khi ghi để không đè dữ liệu ngoài PoC.
  for (const identity of identities) {
    const byId = await store.findById(identity.id);
    const byName = await store.findByUsername(identity.username);
    if ((byId && byId.username !== identity.username) || (byName && byName.id !== identity.id)) {
      throw new Error('Xung đột tài khoản seed; không ghi đè tài khoản khác.');
    }
    existing.push(byId);
  }
  for (const [index, identity] of identities.entries()) {
    const current = existing[index];
    const passwordHash = current && await bcrypt.compare(password, current.password_hash)
      ? current.password_hash : await bcrypt.hash(password, 12);
    await store.save({ ...identity, is_active: true, password_hash: passwordHash });
  }
}
