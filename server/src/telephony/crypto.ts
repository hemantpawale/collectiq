import crypto from 'crypto';

const KEY_SOURCE = process.env.ENDPOINT_ENCRYPTION_KEY || process.env.JWT_SECRET || 'collectiq-dev-secret-change-in-prod';
const ENC_KEY = crypto.createHash('sha256').update(KEY_SOURCE).digest();

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENC_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(token: string): string {
  if (!token.includes(':')) return token;
  const [ivHex, tagHex, dataHex] = token.split(':');
  if (!ivHex || !tagHex || !dataHex) return token;
  const decipher = crypto.createDecipheriv('aes-256-gcm', ENC_KEY, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
}
