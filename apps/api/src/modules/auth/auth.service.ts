import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { db } from '../../db';
import { User } from '../../db/types';
import { AppError } from '../../lib/errors';
import { env } from '../../config/env';
import {
  accessTokenSeconds,
  generateRefreshToken,
  hashToken,
  signAccessToken,
} from './tokens';

export interface AuthResult {
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export type PublicUser = Pick<User, 'id' | 'email' | 'full_name' | 'role' | 'phone'>;

export const toPublicUser = (user: User): PublicUser => ({
  id: user.id,
  email: user.email,
  full_name: user.full_name,
  role: user.role,
  phone: user.phone,
});

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function login(
  email: string,
  password: string,
  context: { userAgent?: string; ip?: string } = {},
): Promise<AuthResult> {
  const user = await db
    .selectFrom('users')
    .selectAll()
    .where('email', '=', email.toLowerCase().trim())
    .executeTakeFirst();

  // Constant-ish response for unknown users and wrong passwords.
  const valid = user ? await bcrypt.compare(password, user.password_hash) : false;
  if (!user || !valid || !user.is_active) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
  }

  const refreshToken = generateRefreshToken();
  const familyId = crypto.randomUUID();
  await db
    .insertInto('refresh_tokens')
    .values({
      user_id: user.id,
      token_hash: hashToken(refreshToken),
      family_id: familyId,
      expires_at: new Date(Date.now() + env.refreshTokenTtlDays * 86_400_000),
      user_agent: context.userAgent?.slice(0, 300) ?? null,
      ip_address: context.ip ?? null,
    })
    .execute();

  return {
    user: toPublicUser(user),
    accessToken: signAccessToken(user),
    refreshToken,
    expiresIn: accessTokenSeconds(),
  };
}

export async function refresh(rawToken: string): Promise<AuthResult> {
  return db.transaction().execute(async (trx) => {
    const row = await trx
      .selectFrom('refresh_tokens')
      .innerJoin('users', 'users.id', 'refresh_tokens.user_id')
      .select([
        'refresh_tokens.id',
        'refresh_tokens.family_id',
        'refresh_tokens.expires_at',
        'refresh_tokens.revoked_at',
        'users.id as user_id',
        'users.email',
        'users.full_name',
        'users.role',
        'users.phone',
        'users.is_active',
      ])
      .where('refresh_tokens.token_hash', '=', hashToken(rawToken))
      .forUpdate()
      .executeTakeFirst();

    if (!row) throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid');

    // Refresh-token reuse: the token was already rotated. Revoke the whole
    // family so a stolen token cannot keep minting new sessions.
    if (row.revoked_at) {
      // Use the outer connection: throwing inside this transaction would roll
      // back the family revocation. The security action must survive the 401.
      await db
        .updateTable('refresh_tokens')
        .set({ revoked_at: new Date() })
        .where('family_id', '=', row.family_id)
        .where('revoked_at', 'is', null)
        .execute();
      throw new AppError(401, 'REFRESH_TOKEN_REUSED', 'Refresh token has already been used');
    }

    if (new Date(row.expires_at).getTime() <= Date.now() || !row.is_active) {
      throw new AppError(401, 'REFRESH_TOKEN_EXPIRED', 'Refresh token has expired');
    }

    const newToken = generateRefreshToken();
    const inserted = await trx
      .insertInto('refresh_tokens')
      .values({
        user_id: row.user_id,
        token_hash: hashToken(newToken),
        family_id: row.family_id,
        expires_at: new Date(Date.now() + env.refreshTokenTtlDays * 86_400_000),
      })
      .returning('id')
      .executeTakeFirstOrThrow();

    await trx
      .updateTable('refresh_tokens')
      .set({ revoked_at: new Date(), replaced_by: inserted.id })
      .where('id', '=', row.id)
      .execute();

    return {
      user: {
        id: row.user_id,
        email: row.email,
        full_name: row.full_name,
        role: row.role,
        phone: row.phone,
      },
      accessToken: signAccessToken({
        id: row.user_id,
        role: row.role,
        email: row.email,
      }),
      refreshToken: newToken,
      expiresIn: accessTokenSeconds(),
    };
  });
}

export async function logout(rawToken: string): Promise<void> {
  const hash = hashToken(rawToken);
  const row = await db
    .selectFrom('refresh_tokens')
    .select(['family_id'])
    .where('token_hash', '=', hash)
    .executeTakeFirst();
  if (!row) return;
  await db
    .updateTable('refresh_tokens')
    .set({ revoked_at: new Date() })
    .where('family_id', '=', row.family_id)
    .where('revoked_at', 'is', null)
    .execute();
}
