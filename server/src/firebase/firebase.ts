import { getEnvValue } from '../context';
import type { DecodedIdToken } from '../types';

type JoseModule = typeof import('jose', { with: { 'resolution-mode': 'import' } });
let josePromise: Promise<JoseModule> | null = null;
function getJose(): Promise<JoseModule> {
  if (!josePromise) {
    josePromise = import('jose');
  }
  return josePromise;
}

let firebaseJwks: ReturnType<JoseModule['createRemoteJWKSet']> | null = null;
async function getFirebaseJwks() {
  if (!firebaseJwks) {
    const { createRemoteJWKSet } = await getJose();
    firebaseJwks = createRemoteJWKSet(
      new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
    );
  }
  return firebaseJwks;
}
const GOOGLE_TOKEN_URI = 'https://oauth2.googleapis.com/token';
const IDENTITY_TOOLKIT_AUDIENCE =
  'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit';
const IDENTITY_TOOLKIT_SCOPE = 'https://www.googleapis.com/auth/identitytoolkit';

export interface FirebaseUserRecord {
  uid: string;
  email?: string;
  emailVerified: boolean;
  customClaims?: Record<string, unknown>;
}

export interface CreateUserInput {
  email: string;
  password: string;
  emailVerified?: boolean;
}

class FirebaseAuthError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'FirebaseAuthError';
    this.code = code;
  }
}

let cachedAccessToken: { token: string; expiresAt: number } | null = null;

function getCredentials(): { projectId: string; clientEmail: string; privateKey: string } {
  const projectId = getEnvValue('PROJECT_ID');
  const clientEmail = getEnvValue('CLIENT_EMAIL');
  const privateKey = getEnvValue('PRIVATE_KEY')?.replace(/\\n/g, '\n');

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error('Missing Firebase service account credentials (PROJECT_ID, CLIENT_EMAIL, PRIVATE_KEY)');
  }

  return { projectId, clientEmail, privateKey };
}

async function getAccessToken(): Promise<string> {
  const now = Date.now();
  if (cachedAccessToken && cachedAccessToken.expiresAt > now + 60_000) {
    return cachedAccessToken.token;
  }

  const { clientEmail, privateKey } = getCredentials();
  const { importPKCS8, SignJWT } = await getJose();
  const key = await importPKCS8(privateKey, 'RS256');
  const assertion = await new SignJWT({ scope: IDENTITY_TOOLKIT_SCOPE })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(clientEmail)
    .setSubject(clientEmail)
    .setAudience(GOOGLE_TOKEN_URI)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key);

  const response = await fetch(GOOGLE_TOKEN_URI, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Failed to obtain Google OAuth2 access token (${response.status}): ${text}`);
  }

  const data = (await response.json()) as { access_token: string; expires_in: number };
  cachedAccessToken = {
    token: data.access_token,
    expiresAt: now + data.expires_in * 1000,
  };
  return data.access_token;
}

async function identityToolkitRequest<T>(endpoint: string, body: Record<string, unknown>): Promise<T> {
  const { projectId } = getCredentials();
  const accessToken = await getAccessToken();
  const url = `https://identitytoolkit.googleapis.com/v1/projects/${projectId}/${endpoint}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  const payload = (await response.json()) as { error?: { message?: string } } & T;
  if (!response.ok) {
    const rawMsg = payload.error?.message || `Identity Toolkit error (${response.status})`;
    if (rawMsg.includes('EMAIL_EXISTS')) {
      throw new FirebaseAuthError('auth/email-already-exists', rawMsg);
    }
    if (rawMsg.includes('USER_NOT_FOUND')) {
      throw new FirebaseAuthError('auth/user-not-found', rawMsg);
    }
    throw new FirebaseAuthError('auth/internal-error', rawMsg);
  }

  return payload;
}

interface RawUser {
  localId: string;
  email?: string;
  emailVerified?: boolean;
  customAttributes?: string;
}

function toUserRecord(raw: RawUser): FirebaseUserRecord {
  let customClaims: Record<string, unknown> | undefined;
  if (raw.customAttributes) {
    try {
      customClaims = JSON.parse(raw.customAttributes) as Record<string, unknown>;
    } catch {
      customClaims = undefined;
    }
  }
  return {
    uid: raw.localId,
    email: raw.email,
    emailVerified: Boolean(raw.emailVerified),
    customClaims,
  };
}

export const auth = {
  async verifyIdToken(idToken: string): Promise<DecodedIdToken> {
    const projectId = getEnvValue('PROJECT_ID');
    if (!projectId) {
      throw new Error('Missing Firebase PROJECT_ID');
    }

    const { jwtVerify } = await getJose();
    const jwks = await getFirebaseJwks();
    const { payload } = await jwtVerify(idToken, jwks, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
    });

    if (!payload.sub) {
      throw new FirebaseAuthError('auth/invalid-id-token', 'Token missing sub claim');
    }

    const firebaseClaim = payload.firebase as { sign_in_provider?: string; identities?: Record<string, unknown> } | undefined;

    return {
      ...payload,
      uid: payload.sub,
      user_id: (payload.user_id as string | undefined) ?? payload.sub,
      sub: payload.sub,
      provider_id: (payload.provider_id as string | undefined) ?? firebaseClaim?.sign_in_provider,
      firebase: firebaseClaim,
    } as DecodedIdToken;
  },

  async getUser(uid: string): Promise<FirebaseUserRecord> {
    const data = await identityToolkitRequest<{ users?: RawUser[] }>('accounts:lookup', {
      localId: [uid],
    });
    const raw = data.users?.[0];
    if (!raw) {
      throw new FirebaseAuthError('auth/user-not-found', `User ${uid} not found`);
    }
    return toUserRecord(raw);
  },

  async getUserByEmail(email: string): Promise<FirebaseUserRecord> {
    const data = await identityToolkitRequest<{ users?: RawUser[] }>('accounts:lookup', {
      email: [email],
    });
    const raw = data.users?.[0];
    if (!raw) {
      throw new FirebaseAuthError('auth/user-not-found', `User with email ${email} not found`);
    }
    return toUserRecord(raw);
  },

  async createUser(input: CreateUserInput): Promise<FirebaseUserRecord> {
    const data = await identityToolkitRequest<{ localId: string }>('accounts', {
      email: input.email,
      password: input.password,
      emailVerified: Boolean(input.emailVerified),
    });
    return {
      uid: data.localId,
      email: input.email,
      emailVerified: Boolean(input.emailVerified),
      customClaims: {},
    };
  },

  async setCustomUserClaims(uid: string, customUserClaims: Record<string, unknown> | null): Promise<void> {
    await identityToolkitRequest('accounts:update', {
      localId: uid,
      customAttributes: JSON.stringify(customUserClaims ?? {}),
    });
  },

  async deleteUser(uid: string): Promise<void> {
    await identityToolkitRequest('accounts:delete', {
      localId: uid,
    });
  },

  async createCustomToken(uid: string, developerClaims?: Record<string, unknown>): Promise<string> {
    const { clientEmail, privateKey } = getCredentials();
    const { importPKCS8, SignJWT } = await getJose();
    const key = await importPKCS8(privateKey, 'RS256');
    const claims: Record<string, unknown> = { uid };
    if (developerClaims && Object.keys(developerClaims).length > 0) {
      claims.claims = developerClaims;
    }

    return new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(clientEmail)
      .setSubject(clientEmail)
      .setAudience(IDENTITY_TOOLKIT_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(key);
  },
};
