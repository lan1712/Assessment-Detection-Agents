import { readFileSync, appendFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { parseEnv } from 'node:util';

try {
  const file = new URL('../.env', import.meta.url);
  const env = parseEnv(readFileSync(file, 'utf8'));
  if (env.APP_PROFILE !== 'synthetic') throw new Error('Profile');
  if (!env.JOIN_CODE_SECRET) appendFileSync(file, '\nJOIN_CODE_SECRET=' + randomBytes(48).toString('hex') + '\n');
  else if (Buffer.byteLength(env.JOIN_CODE_SECRET) < 32 || env.JOIN_CODE_SECRET === env.JWT_SECRET) throw new Error('Invalid existing secret');
  console.log('JOIN_CODE_SECRET local sẵn sàng; giữ nguyên khóa đã có, không in giá trị.');
} catch { console.error('Không thể chuẩn bị JOIN_CODE_SECRET. Kiểm tra .env synthetic; không tự ghi đè khóa hiện hữu.'); process.exitCode = 1; }
