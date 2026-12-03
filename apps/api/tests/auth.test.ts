import request from 'supertest';
import { createApp } from '../src/app';
import { db } from '../src/db';
import { bearer, PASSWORD, resetDatabase, seedFixture } from './helpers';

const app = createApp();

beforeEach(async () => {
  await resetDatabase();
});

describe('authentication and sessions', () => {
  it('logs in with valid credentials and never returns the password hash', async () => {
    const fixture = await seedFixture();
    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: fixture.users.dispatcher.email, password: PASSWORD });

    expect(response.status).toBe(200);
    expect(response.body.data.accessToken).toBeTruthy();
    expect(response.body.data.refreshToken).toBeTruthy();
    expect(response.body.data.user.role).toBe('dispatcher');
    expect(JSON.stringify(response.body)).not.toContain('password_hash');
  });

  it('rejects wrong passwords without leaking whether the account exists', async () => {
    const fixture = await seedFixture();
    const wrong = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: fixture.users.dispatcher.email, password: 'WrongPassword1!' });
    const unknown = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'nobody@test.local', password: 'WrongPassword1!' });

    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });

  it('rotates refresh tokens and detects reuse', async () => {
    const fixture = await seedFixture();
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: fixture.users.dispatcher.email, password: PASSWORD });
    const original = login.body.data.refreshToken;

    const rotated = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: original });
    expect(rotated.status).toBe(200);
    expect(rotated.body.data.refreshToken).not.toBe(original);

    const reuse = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: original });
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    // The whole token family is revoked after reuse detection.
    const family = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: rotated.body.data.refreshToken });
    expect(family.status).toBe(401);
  });

  it('revokes the session on logout', async () => {
    const fixture = await seedFixture();
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: fixture.users.customer1.email, password: PASSWORD });
    const refreshToken = login.body.data.refreshToken;

    const logout = await request(app).post('/api/v1/auth/logout').send({ refreshToken });
    expect(logout.status).toBe(204);

    const refresh = await request(app).post('/api/v1/auth/refresh').send({ refreshToken });
    expect(refresh.status).toBe(401);
  });

  it('protects /me and rejects malformed tokens', async () => {
    const fixture = await seedFixture();
    const missing = await request(app).get('/api/v1/auth/me');
    expect(missing.status).toBe(401);

    const malformed = await request(app)
      .get('/api/v1/auth/me')
      .set('authorization', 'Bearer not-a-jwt');
    expect(malformed.status).toBe(401);

    const me = await request(app).get('/api/v1/auth/me').set(bearer(fixture.users.customer1));
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe('customer1@test.local');
  });

  it('lets anyone self-register as a driver or customer without a token', async () => {
    const response = await request(app).post('/api/v1/auth/signup').send({
      email: 'self.signup@test.local',
      password: 'AnotherPassword1!',
      fullName: 'Self Signup',
      role: 'driver',
    });

    expect(response.status).toBe(201);
    expect(response.body.data.email).toBe('self.signup@test.local');
    expect(response.body.data.role).toBe('driver');
    expect(JSON.stringify(response.body)).not.toContain('password_hash');
  });

  it('rejects public signup for privileged roles', async () => {
    const response = await request(app).post('/api/v1/auth/signup').send({
      email: 'sneaky@test.local',
      password: 'AnotherPassword1!',
      fullName: 'Sneaky',
      role: 'fleet_admin',
    });

    expect(response.status).toBe(422);
  });

  it('rejects duplicate signup emails', async () => {
    const payload = {
      email: 'dupe@test.local',
      password: 'AnotherPassword1!',
      fullName: 'Dupe',
      role: 'customer',
    };
    const first = await request(app).post('/api/v1/auth/signup').send(payload);
    expect(first.status).toBe(201);

    const second = await request(app).post('/api/v1/auth/signup').send(payload);
    expect(second.status).toBe(409);
  });

  it('allows only fleet admins to create users', async () => {
    const fixture = await seedFixture();
    const payload = {
      email: 'new.dispatcher@test.local',
      password: 'AnotherPassword1!',
      fullName: 'New Dispatcher',
      role: 'dispatcher',
    };

    const forbidden = await request(app)
      .post('/api/v1/auth/register')
      .set(bearer(fixture.users.dispatcher))
      .send(payload);
    expect(forbidden.status).toBe(403);

    const created = await request(app)
      .post('/api/v1/auth/register')
      .set(bearer(fixture.users.admin))
      .send(payload);
    expect(created.status).toBe(201);
    expect(created.body.data.email).toBe('new.dispatcher@test.local');
  });

  it('does not allow a disabled account to authenticate', async () => {
    const fixture = await seedFixture();
    await db
      .updateTable('users')
      .set({ is_active: false })
      .where('id', '=', fixture.users.driver3.id)
      .execute();
    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: fixture.users.driver3.email, password: PASSWORD });
    expect(response.status).toBe(401);
  });
});
