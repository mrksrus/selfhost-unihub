import type { RowDataPacket } from 'mysql2/promise';
import type { RouteRequest, SqlExecutor, StoredFlag } from '../types';
import type { ServerResponse } from 'node:http';
import crypto from 'crypto';
import { db } from '../state';
import {
  getClientIP,
  consumeAuthAttempt,
  hashPassword,
  verifyPassword,
  generateCsrfToken,
  setAuthCookie,
  setCsrfCookie,
  getCsrfCookie,
  getAuthTokenFromRequest,
  clearAuthCookie,
  clearCsrfCookie,
  SESSION_DAYS,
} from '../auth';
import { acknowledgeAtSignup, getDefaultLanguage, getSignupMode, settingValues, signupRules } from '../services/settings';
import { passwordMinimum } from '../services/sign-in-policies';
import { passwordResetOffered } from '../services/password-reset';
import { endLiveLink } from '../services/invites';
import {
  generateTwoFactorSecret,
  totpStep,
  getOtpAuthUri,
  getTwoFactorStatus,
  createRecoveryCodes,
  enableTwoFactor,
  replaceRecoveryCodes,
  disableTwoFactor,
  verifyUserSecondFactor,
  readTwoFactorSecret,
  createTwoFactorLoginChallenge,
  consumeTwoFactorLoginChallenge,
  deleteTwoFactorLoginChallenge,
} from '../services/two-factor';
import { realtime } from '../services/realtime';
import { endOtherSessions, endSession, endSessionById, endUserSessions, listSessions, lockOwnSession } from '../services/sessions';
import { revokeConnections } from '../services/ai-access';
import { managesAnyGroup } from '../services/groups';
import { permissionsOf } from '../security/permissions';
import type { MeOrganisation } from '../contracts/organisation';
import { deviceClaim } from '../services/devices';
import type { DeviceClaim } from '../services/devices';
import { withTransaction } from '../services/transactions';
import { recordAudit, recordAuditAfter } from '../services/audit';
import { defineRoutes } from '../http/route';
import { currentUser, openSession, signInEntry } from '../services/sign-in';
import { recordUnknownSignIn } from '../services/security-events';
import { removeChatDeviceOfSession } from '../services/chat-devices';
import { msg } from '../i18n';
import { requestLanguage } from '../i18n/language';

type Request = RouteRequest & { url: string; params: Record<string, string> };
interface Input {
  email: string;
  password: string;
  full_name?: string | null;
  rules_revision?: unknown;
  challenge_token?: unknown;
  code?: string;
  secret?: unknown;
  current_password?: string;
  new_password?: string;
  timezone?: unknown;
  device?: unknown;
}
interface UserRow extends RowDataPacket {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  role: string;
  timezone?: string | null;
  two_factor_enabled: StoredFlag;
  password_hash: string;
  is_active: StoredFlag;
  encrypted_two_factor_secret?: string | null;
  two_factor_recovery_codes?: unknown;
}

// One sentence for a new account that waits and a deactivated one: the account does not record which.
const notActive = () => ({ error: 'Your account is not active. Ask an administrator.', status: 403 });

async function createSessionResponse(user: Pick<UserRow, 'id' | 'email' | 'full_name' | 'avatar_url' | 'role' | 'timezone' | 'two_factor_enabled'>, device: DeviceClaim, req: Request, res: ServerResponse, connection: SqlExecutor = db, afterCommit: (() => void)[] | null = null) {
  const opened = await openSession(user.id, device, req, connection);
  const { token } = opened;
  const csrfToken = generateCsrfToken();
  const signin = signInEntry(user.id, opened, req);
  if (connection === db) await recordAuditAfter(signin); else await recordAudit(signin, connection);

  const sendCookies = () => { setAuthCookie(res, token); setCsrfCookie(res, csrfToken); };
  if (afterCommit) afterCommit.push(sendCookies);
  else sendCookies();
  return {
    csrfToken,
    user: {
      id: user.id,
      email: user.email,
      full_name: user.full_name,
      avatar_url: user.avatar_url,
      role: user.role,
      timezone: user.timezone ?? null,
      two_factor_enabled: !!user.two_factor_enabled,
      ...await organisationOf(user.id, user.role, connection),
    },
    // The person's own language, so a page still in the previous person's changes to it.
    language: (await settingValues('user', user.id, user.id, connection)).language,
  };
}

// What the person's role grants and whether they manage a group, with the
// person in /me and the sign-in answers (contracts/organisation.ts MeOrganisation).
async function organisationOf(userId: string, role: string, executor: SqlExecutor = db): Promise<MeOrganisation> {
  return { permissions: permissionsOf(role), manages_groups: await managesAnyGroup(userId, executor) };
}

async function checkLoginBudget(res: ServerResponse, scope: Parameters<typeof consumeAuthAttempt>[0], identity: string) {
  const retryAfter = await consumeAuthAttempt(scope, identity);
  if (!retryAfter) return null;
  res?.setHeader('Retry-After', String(retryAfter));
  return { error: msg`Too many attempts. Try again in ${retryAfter} seconds.`, status: 429 };
}

const UNREADABLE_SECRET_MESSAGE = 'The authenticator key can no longer be read because the server encryption key changed. '
  + 'Turn two-factor authentication off with a recovery code and set it up again.';

function validCredentials(email: unknown, password: unknown) {
  return typeof email === 'string' && email.trim().length > 0 && email.length <= 254
    && typeof password === 'string' && password.length > 0 && password.length <= 1024;
}

export = defineRoutes({
  // Sign-up and sign-in are public and issue the CSRF token, so they need
  // none; everything else needs the session the boundary verified. Credential
  // bodies allow a 1024-character passphrase.
  // With the data rules that would limit a new person (contracts/policies.ts
  // SignupDataRules), so the form can list them before anyone signs up.
  // `language`: the installation's default, for a device that never used UniHub.
  'GET /api/auth/signup-mode': { auth: 'public', module: null, handler: async (req: Request) => {
    try {
      const { data_rules, rules_revision } = await signupRules(await requestLanguage(req));
      return { signup_mode: await getSignupMode(), data_rules, rules_revision,
        password_reset: await passwordResetOffered(), language: await getDefaultLanguage() };
    } catch {
      // No language: a page keeps the one it has rather than switch to English.
      return { signup_mode: 'disabled', data_rules: [], password_reset: false };
    }
  } },

  'POST /api/auth/signup': { auth: 'public', module: null, body: { limit: 4096 }, csrf: 'none', handler: async (req: Request, userId: string | null, body: Input, res: import('node:http').ServerResponse) => {
    const ip = getClientIP(req);
    const limited = await checkLoginBudget(res, 'ip', ip);
    if (limited) return limited;

    // Check signup mode
    const signupMode = await getSignupMode();
    if (signupMode === 'disabled') {
      return { error: 'Signups are currently disabled. Contact an administrator if you need an account.', code: 'SIGNUPS_DISABLED', status: 403 };
    }

    const { email, password, full_name } = body || {};
    const signupLimited = await checkLoginBudget(res, 'signup', ip);
    if (signupLimited) return signupLimited;
    if (!validCredentials(email, password)) {
      return { error: 'Email and password are required', status: 400 };
    }
    const minimum = await passwordMinimum(null);
    if (String(password).length < minimum) {
      return { error: msg`Password must be at least ${minimum} characters`, status: 400 };
    }
    const device = deviceClaim(body?.device);

    try {
      // Check if user exists
      const [existing] = await db.execute<UserRow[]>(
        'SELECT id FROM users WHERE email = ?',
        [email]
      );

      if (existing.length > 0) {
        return { error: 'User already exists', code: 'USER_EXISTS', status: 400 };
      }

      // Create user (active if mode is 'open', inactive if 'approval')
      const isActive = signupMode === 'open';
      const passwordHash = await hashPassword(password);
      const newUserId = crypto.randomUUID();
      await db.execute(
        'INSERT INTO users (id, email, password_hash, full_name, email_verified, is_active) VALUES (?, ?, ?, ?, TRUE, ?)',
        [newUserId, email, passwordHash, full_name || null, isActive]
      );
      // The form listed the data rules of the revision it sends back.
      await acknowledgeAtSignup(newUserId, body?.rules_revision);

      // If approval required, don't create session or return token
      if (!isActive) {
        return {
          message: 'Account created. Waiting for admin approval.',
          requiresApproval: true
        };
      }

      const opened = await openSession(newUserId, device, req);
      await recordAuditAfter(signInEntry(newUserId, opened, req));
      const { token } = opened;
      const csrfToken = generateCsrfToken();

      const result = { csrfToken, user: { id: newUserId, email, full_name, role: 'user', timezone: null, two_factor_enabled: false, permissions: [], manages_groups: false } };
      setAuthCookie(res, token);
      setCsrfCookie(res, csrfToken);
      return result;
    } catch (error) {
      console.error('Signup error:', error);
      return { error: 'Failed to create user', status: 500 };
    }
  } },

  'POST /api/auth/signin': { auth: 'public', module: null, body: { limit: 4096 }, csrf: 'none', handler: async (req: Request, userId: string | null, body: Input, res: import('node:http').ServerResponse) => {
    const ip = getClientIP(req);
    const limited = await checkLoginBudget(res, 'ip', ip);
    if (limited) return limited;

    const { email, password } = body || {};
    if (!validCredentials(email, password)) {
      return { error: 'Email and password are required', status: 400 };
    }
    const device = deviceClaim(body?.device);

    try {
      // Add retry logic for database queries
      let users!: UserRow[];
      let retries = 3;
      while (retries > 0) {
        try {
          const result = await db.execute<UserRow[]>(
            'SELECT id, email, password_hash, full_name, avatar_url, role, is_active, timezone, two_factor_enabled, encrypted_two_factor_secret, two_factor_recovery_codes FROM users WHERE email = ?',
            [email]
          );
          users = result[0];
          break;
        } catch (dbError) {
          retries--;
          if (retries === 0) {
            console.error('[AUTH] Database error in signin:', (dbError as Error).message);
            return { error: 'Database connection error. Please try again.', status: 503 };
          }
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      }

      const accountIdentity = users[0]?.id || `unknown:${email.trim().toLowerCase()}`;
      const accountLimited = await checkLoginBudget(res, 'password', accountIdentity);
      if (accountLimited) return accountLimited;
      const isValid = await verifyPassword(password, users[0]?.password_hash ?? '');
      if (users.length === 0) {
        await recordUnknownSignIn(email);
        return { error: 'Invalid credentials', code: 'INVALID_CREDENTIALS', status: 401 };
      }

      const user = users[0];

      if (!isValid) {
        await recordAuditAfter({ action: 'auth.signin_failed', actorId: null, targetUserId: user.id, req });
        return { error: 'Invalid credentials', code: 'INVALID_CREDENTIALS', status: 401 };
      }

      if (!user.is_active) {
        return notActive();
      }

      if (user.two_factor_enabled) {
        const challengeToken = await createTwoFactorLoginChallenge(user.id, req);
        return {
          requires2fa: true,
          challengeToken,
          message: 'Two-factor authentication code required',
        };
      }

      // Create session with retry logic
      retries = 3;
      while (retries > 0) {
        try {
          const result = await createSessionResponse(user, device, req, res);
          return result;
        } catch (dbError) {
          retries--;
          if (retries === 0) {
            console.error('[AUTH] Database error creating session:', (dbError as Error).message);
            return { error: 'Failed to create session. Please try again.', status: 503 };
          }
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      }
    } catch (error) {
      console.error('Signin error:', error);
      return { error: 'Failed to sign in', status: 500 };
    }
  } },

  'POST /api/auth/2fa/login': { auth: 'public', module: null, handler: async (req: Request, userId: string | null, body: Input, res: import('node:http').ServerResponse) => {
    const ip = getClientIP(req);
    const limited = await checkLoginBudget(res, 'ip', ip);
    if (limited) return limited;

    const challengeToken = String(body?.challenge_token || '').trim();
    const code = String(body?.code || '').trim();
    if (!/^[a-f0-9]{64}$/.test(challengeToken) || !code || code.length > 32) {
      return { error: 'Challenge token and authentication code are required', status: 400 };
    }
    const device = deviceClaim(body?.device);

    let connection;
    try {
      // The account's budget is spent before the transaction, so a wrong code's
      // rollback cannot give it back; the challenge is read again under its lock.
      const pending = await consumeTwoFactorLoginChallenge(challengeToken);
      if (!pending) return { error: 'Two-factor challenge expired. Sign in again.', status: 401 };
      const accountLimited = await checkLoginBudget(res, 'secondFactor', pending.id);
      if (accountLimited) return accountLimited;
      connection = await db.getConnection();
      await connection.beginTransaction();
      const challengeUser = await consumeTwoFactorLoginChallenge(challengeToken, connection, { lock: true });
      if (!challengeUser || !challengeUser.is_active || !challengeUser.two_factor_enabled) {
        await connection.rollback();
        if (challengeUser && !challengeUser.is_active) return notActive();
        return { error: 'Two-factor challenge expired. Sign in again.', status: 401 };
      }
      const verification = await verifyUserSecondFactor(challengeUser, code, connection);
      if (!verification.ok) {
        await connection.rollback();
        await recordAuditAfter({ action: 'auth.two_factor_failed', actorId: null, targetUserId: challengeUser.id, req }, connection);
        return { error: 'Invalid authentication code', status: 401 };
      }

      await deleteTwoFactorLoginChallenge(challengeToken, connection);
      const afterCommit: (() => void)[] = [];
      const result = await createSessionResponse(challengeUser, device, req, res, connection, afterCommit);
      await connection.commit();
      afterCommit.forEach(apply => apply());
      return {
        ...result,
        usedRecoveryCode: !!verification.usedRecoveryCode,
        recoveryCodesRemaining: verification.recoveryCodesRemaining,
      };
    } catch (error) {
      if (connection) await connection.rollback().catch(() => {});
      console.error('2FA login error:', error);
      return { error: 'Failed to verify authentication code', status: 500 };
    } finally {
      connection?.release();
    }
  } },

  'GET /api/auth/2fa/status': { auth: 'user', module: null, gates: 'exempt', handler: async (req: Request, userId: string) => {
    try {
      const status = await getTwoFactorStatus(userId);
      if (!status) return { error: 'User not found', status: 404 };
      return status;
    } catch (error) {
      console.error('2FA status error:', error);
      return { error: 'Failed to get two-factor status', status: 500 };
    }
  } },

  'POST /api/auth/2fa/setup/start': { auth: 'user', module: null, gates: 'exempt', handler: async (req: Request, userId: string) => {
    try {
      const [users] = await db.execute<UserRow[]>('SELECT email, two_factor_enabled FROM users WHERE id = ?', [userId]);
      if (users.length === 0) return { error: 'User not found', status: 404 };
      if (users[0].two_factor_enabled) {
        return { error: 'Two-factor authentication is already enabled', status: 400 };
      }

      const secret = generateTwoFactorSecret();
      return {
        secret,
        otpauth_uri: getOtpAuthUri({ email: users[0].email, secret }),
      };
    } catch (error) {
      console.error('2FA setup start error:', error);
      return { error: 'Failed to start two-factor setup', status: 500 };
    }
  } },

  'POST /api/auth/2fa/setup/confirm': { auth: 'user', module: null, gates: 'exempt', handler: async (req: Request, userId: string, body: Input, res: import('node:http').ServerResponse) => {
    // Each accepted request hashes ten recovery codes, which takes seconds of CPU.
    const limited = await checkLoginBudget(res, 'secondFactor', userId);
    if (limited) return limited;
    const secret = String(body?.secret || '').trim().toUpperCase();
    const code = String(body?.code || '').trim();
    const currentPassword = typeof body?.current_password === 'string' ? body.current_password : '';
    if (!secret || !code) return { error: 'Secret and authentication code are required', status: 400 };
    // Enabling signs out every other device, so a stolen session alone must not be enough.
    if (!currentPassword) return { error: 'Current password is required', status: 400 };
    const step = totpStep(secret, code);
    if (step === null) return { error: 'Invalid authentication code', status: 400 };

    const currentToken = getAuthTokenFromRequest(req) || '';
    let connection;
    try {
      // Cheap checks before hashing; the 2FA state is checked again below under the lock.
      const [status] = await db.execute<UserRow[]>('SELECT two_factor_enabled, password_hash FROM users WHERE id = ?', [userId]);
      if (status.length === 0) return { error: 'User not found', status: 404 };
      if (status[0].two_factor_enabled) return { error: 'Two-factor authentication is already enabled', status: 400 };
      if (!await verifyPassword(currentPassword, status[0].password_hash)) return { error: 'Current password is incorrect', status: 401 };
      const recovery = await createRecoveryCodes();
      connection = await db.getConnection();
      await connection.beginTransaction();
      // Locked like the admin 2FA reset, so a request whose session that reset deleted
      // cannot turn 2FA back on once the reset has committed.
      const [users] = await connection.execute<UserRow[]>('SELECT id, two_factor_enabled, password_hash, is_active FROM users WHERE id = ? FOR UPDATE', [userId]);
      if (users.length === 0) { await connection.rollback(); return { error: 'User not found', status: 404 }; }
      // A password change or deactivation commits before deleting the sessions, so the
      // session row alone does not show that the password checked above still holds.
      if (!users[0].is_active || users[0].password_hash !== status[0].password_hash) {
        await connection.rollback();
        return { error: 'Unauthorized', status: 401 };
      }
      if (users[0].two_factor_enabled) {
        await connection.rollback();
        return { error: 'Two-factor authentication is already enabled', status: 400 };
      }
      // Locking the session row also holds back a sign-out of it until this commits.
      if (!await lockOwnSession(userId, currentToken, connection)) { await connection.rollback(); return { error: 'Unauthorized', status: 401 }; }
      await enableTwoFactor(userId, secret, recovery.hashes, step, connection);
      // Sessions on other devices were opened with the password alone.
      await endOtherSessions(userId, currentToken, connection);
      await recordAudit({ action: 'auth.two_factor_enabled', actorId: userId, targetUserId: userId, req }, connection);
      await connection.commit();
      realtime.closeUser(userId, { exceptToken: currentToken });
      return {
        enabled: true,
        recoveryCodes: recovery.codes,
        recoveryCodesRemaining: recovery.codes.length,
      };
    } catch (error) {
      if (connection) await connection.rollback().catch(() => {});
      console.error('2FA setup confirm error:', error);
      return { error: 'Failed to enable two-factor authentication', status: 500 };
    } finally {
      connection?.release();
    }
  } },

  // Refused while the person's policies require two-factor authentication (F13 requires).
  'POST /api/auth/2fa/disable': { auth: 'user', module: null, gates: 'exempt', requires: ['auth.two_factor'], handler: async (req: Request, userId: string, body: Input, res: import('node:http').ServerResponse) => {
    const limited = await checkLoginBudget(res, 'secondFactor', userId);
    if (limited) return limited;
    const { current_password, code } = body || {};
    if (!current_password || !code) {
      return { error: 'Current password and authentication code are required', status: 400 };
    }

    try {
      const [users] = await db.execute<UserRow[]>(
        'SELECT id, password_hash, two_factor_enabled, encrypted_two_factor_secret, two_factor_recovery_codes FROM users WHERE id = ?',
        [userId]
      );
      if (users.length === 0) return { error: 'User not found', status: 404 };
      const isValidPassword = await verifyPassword(current_password, users[0].password_hash);
      if (!isValidPassword) return { error: 'Current password is incorrect', status: 401 };
      const verification = await verifyUserSecondFactor(users[0], code);
      if (!verification.ok) return { error: 'Invalid authentication code', status: 401 };
      await disableTwoFactor(userId);
      await endOtherSessions(userId, getAuthTokenFromRequest(req));
      await revokeConnections(db, { userId }, 'two_factor_off', userId);
      await recordAuditAfter({ action: 'auth.two_factor_disabled', actorId: userId, targetUserId: userId, req });
      realtime.closeUser(userId, { exceptToken: getAuthTokenFromRequest(req) });
      return { enabled: false };
    } catch (error) {
      console.error('2FA disable error:', error);
      return { error: 'Failed to disable two-factor authentication', status: 500 };
    }
  } },

  'POST /api/auth/2fa/recovery-codes/regenerate': { auth: 'user', module: null, gates: 'exempt', handler: async (req: Request, userId: string, body: Input, res: import('node:http').ServerResponse) => {
    const limited = await checkLoginBudget(res, 'secondFactor', userId);
    if (limited) return limited;
    const code = String(body?.code || '').trim();
    if (!code) return { error: 'Authentication code is required', status: 400 };

    try {
      const [users] = await db.execute<UserRow[]>(
        'SELECT id, email, two_factor_enabled, encrypted_two_factor_secret, two_factor_recovery_codes FROM users WHERE id = ?',
        [userId]
      );
      if (users.length === 0) return { error: 'User not found', status: 404 };
      if (!users[0].two_factor_enabled) return { error: 'Two-factor authentication is not enabled', status: 400 };
      // Checked first, so a recovery code is not used up by a request that cannot succeed.
      if (!readTwoFactorSecret(users[0])) return { error: UNREADABLE_SECRET_MESSAGE, status: 409 };
      const verification = await verifyUserSecondFactor(users[0], code);
      if (!verification.ok) return { error: 'Invalid authentication code', status: 401 };
      const recovery = await createRecoveryCodes();
      if (!(await replaceRecoveryCodes(userId, recovery.hashes))) {
        return { error: 'Two-factor authentication was turned off', status: 409 };
      }
      await recordAuditAfter({ action: 'auth.recovery_codes_replaced', actorId: userId, targetUserId: userId, req });
      return {
        recoveryCodes: recovery.codes,
        recoveryCodesRemaining: recovery.codes.length,
      };
    } catch (error) {
      console.error('2FA recovery regenerate error:', error);
      return { error: 'Failed to regenerate recovery codes', status: 500 };
    }
  } },

  // The signed-in devices of this account (Settings > Security), and signing
  // one of them out. The current device signs out with POST /api/auth/signout.
  'GET /api/auth/sessions': { auth: 'user', module: null, gates: 'exempt', handler: async (req: Request, userId: string) => {
    return { sessions: await listSessions(userId, getAuthTokenFromRequest(req), SESSION_DAYS) };
  } },

  'DELETE /api/auth/sessions/:id': { auth: 'user', module: null, gates: 'exempt', handler: async (req: Request, userId: string) => {
    const sessionId = req.params.id;
    if (!/^[0-9a-f-]{36}$/i.test(sessionId || '')) return { error: 'Session not found', code: 'SESSION_NOT_FOUND', status: 404 };
    const current = getAuthTokenFromRequest(req);
    if (current && (await listSessions(userId, current, SESSION_DAYS)).some(session => session.current && session.id === sessionId)) {
      return { error: 'Use Sign out to end the session on this device', code: 'SESSION_CURRENT', status: 400 };
    }
    const key = await endSessionById(userId, sessionId);
    if (!key) return { error: 'Session not found', code: 'SESSION_NOT_FOUND', status: 404 };
    realtime.closeSessionKey(key, { reason: 'signed_out' });
    await recordAuditAfter({ action: 'auth.session_revoked', actorId: userId, targetUserId: userId, req, details: { session: sessionId } });
    return { signedOut: true };
  } },

  'POST /api/auth/signout': { auth: 'user', module: null, gates: 'exempt', handler: async (req: Request, userId: string, body: Input, res: import('node:http').ServerResponse) => {

    try {
      const token = getAuthTokenFromRequest(req);
      if (token) {
        await removeChatDeviceOfSession(userId, token);
        await endSession(token);
        realtime.closeSession(token, { reason: 'signed_out' });
      }
      clearAuthCookie(res);
      clearCsrfCookie(res);
      return { message: 'Signed out successfully' };
    } catch (error) {
      return { error: 'Failed to sign out', status: 500 };
    }
  } },

  'GET /api/auth/me': { auth: 'user', module: null, gates: 'exempt', handler: async (req: Request, userId: string, body: Input, res: import('node:http').ServerResponse) => {

    try {
      const user = await currentUser(userId);
      if (!user) return { error: 'User not found', status: 404 };
      const url = new URL(req.url, `http://${req.headers.host}`);
      const isBackgroundCheck = url.searchParams.get('background') === '1' || req.headers['x-background-sync'] === '1';
      if (isBackgroundCheck) {
        return { user };
      }

      // Hand the page the browser's existing CSRF token rather than a new one:
      // every open tab of this session holds the token in memory, and rotating
      // the shared cookie here would make the other tabs' writes fail. Sign-in
      // issues a new token; sign-out, a password change and account deletion
      // clear it.
      const csrfToken = getCsrfCookie(req) || generateCsrfToken();
      setCsrfCookie(res, csrfToken);

      return { user, csrfToken };
    } catch (error) {
      return { error: 'Failed to get user', status: 500 };
    }
  } },

  'PUT /api/auth/password': { auth: 'user', module: null, gates: 'exempt', body: { limit: 4096 }, handler: async (req: Request, userId: string, body: Input, res: import('node:http').ServerResponse) => {

    const { current_password, new_password } = body;
    if (!current_password || !new_password) {
      return { error: 'Current password and new password are required', status: 400 };
    }
    const minimum = await passwordMinimum(userId);
    if (typeof new_password !== 'string' || new_password.length < minimum) {
      return { error: msg`New password must be at least ${minimum} characters`, status: 400 };
    }

    try {
      const [users] = await db.execute<UserRow[]>(
        'SELECT password_hash FROM users WHERE id = ?',
        [userId]
      );
      if (users.length === 0) {
        return { error: 'User not found', status: 404 };
      }

      const isValid = await verifyPassword(current_password, users[0].password_hash);
      if (!isValid) {
        return { error: 'Current password is incorrect', status: 401 };
      }

      const newHash = await hashPassword(new_password);
      await db.execute('UPDATE users SET password_hash = ? WHERE id = ?', [newHash, userId]);
      // A reset link asked before this change stops working.
      await endLiveLink(userId);
      await endUserSessions(userId);
      realtime.closeUser(userId);
      await recordAuditAfter({ action: 'auth.password_changed', actorId: userId, targetUserId: userId, req });
      clearAuthCookie(res);
      clearCsrfCookie(res);

      return { message: 'Password updated successfully. Sign in again on all devices.' };
    } catch (error) {
      console.error('Password change error:', error);
      return { error: 'Failed to change password', status: 500 };
    }
  } },

  'PUT /api/auth/profile': { auth: 'user', module: null, gates: 'exempt', handler: async (req: Request, userId: string, body: Input) => {

    const { full_name, timezone } = body;
    if (full_name === undefined || full_name === null) {
      return { error: 'Full name is required', status: 400 };
    }
    const tzValue = timezone === undefined || timezone === null || (typeof timezone === 'string' && timezone.trim() === '')
      ? null
      : (typeof timezone === 'string' && timezone.length <= 64 ? timezone.trim() : null);
    if (timezone !== undefined && timezone !== null && typeof timezone === 'string' && timezone.trim() !== '' && tzValue === null) {
      return { error: 'Timezone must be at most 64 characters', status: 400 };
    }

    try {
      await db.execute('UPDATE users SET full_name = ?, timezone = ? WHERE id = ?', [full_name.trim() || null, tzValue, userId]);
      const [users] = await db.execute<UserRow[]>(
        'SELECT id, email, full_name, avatar_url, role, timezone, two_factor_enabled FROM users WHERE id = ?',
        [userId]
      );
      return { user: users[0] };
    } catch (error) {
      console.error('Profile update error:', error);
      return { error: 'Failed to update profile', status: 500 };
    }
  } },
});
