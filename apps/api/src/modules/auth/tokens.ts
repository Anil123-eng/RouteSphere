import crypto from 'node:crypto';
import jwt, { SignOptions } from 'jsonwebtoken';
import { env } from '../../config/env';
import { User } from '../../db/types';

export interface AccessClaims {
  sub: string;
  role: User['role'];
  email: string;
  jti: string;
  iss: string;
  aud: string;
}

const ISSUER = 'routesphere';
const AUDIENCE = 'routesphere-api';

export function signAccessToken(user: Pick<User, 'id' | 'role' | 'email'>): string {
  const options: SignOptions = {
    expiresIn: env.accessTokenTtl as SignOptions['expiresIn'],
    issuer: ISSUER,
    audience: AUDIENCE,
    jwtid: crypto.randomUUID(),
  };
  return jwt.sign({ role: user.role, email: user.email }, env.jwtAccessSecret, {
    ...options,
    subject: user.id,
  });
}

export function verifyAccessToken(token: string): AccessClaims {
  return jwt.verify(token, env.jwtAccessSecret, {
    issuer: ISSUER,
    audience: AUDIENCE,
  }) as AccessClaims;
}

export function generateRefreshToken(): string {
  return crypto.randomBytes(48).toString('base64url');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function accessTokenSeconds(): number {
  const ttl = env.accessTokenTtl;
  const match = /^(\d+)([smhd])$/.exec(ttl);
  if (!match) return 900;
  const value = Number(match[1]);
  const unit = match[2];
  return value * ({ s: 1, m: 60, h: 3600, d: 86400 }[unit] ?? 1);
}
