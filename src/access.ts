import type { AuthDenied, AuthResult, Env } from './types';

interface AccessJwtHeader {
  alg?: string;
  kid?: string;
}

interface AccessJwtPayload {
  aud?: string | string[];
  email?: string;
  exp?: number;
  iat?: number;
  iss?: string;
  nbf?: number;
  name?: string;
  sub?: string;
}

interface AccessJwk {
  kid?: string;
  kty: string;
  alg?: string;
  e?: string;
  n?: string;
  use?: string;
}

interface AccessJwks {
  keys: AccessJwk[];
}

let jwksCache:
  | {
      domain: string;
      expiresAt: number;
      jwks: AccessJwks;
    }
  | undefined;

export async function authenticateAdmin(request: Request, env: Env): Promise<AuthResult> {
  const url = new URL(request.url);

  if (allowsLocalDevAccess(url, env)) {
    return {
      ok: true,
      user: {
        email: 'local-dev@example.test',
        name: 'Local Developer',
        subject: 'local-dev',
      },
    };
  }

  const expectedHost = normalizeHost(env.ADMIN_HOST);

  if (!expectedHost) {
    return denied(
      'admin_host_missing',
      '管理域名未配置',
      '请设置 ADMIN_HOST，并让它等于 Cloudflare Access 保护的管理域名。',
    );
  }

  if (url.host.toLowerCase() !== expectedHost) {
    return denied(
      'admin_host_mismatch',
      '管理域名不匹配',
      `当前请求来自 ${url.host}，但 ADMIN_HOST 配置为 ${expectedHost}。`,
    );
  }

  const teamDomain = normalizeTeamDomain(env.ACCESS_TEAM_DOMAIN);
  const audience = env.ACCESS_AUD?.trim();

  if (!teamDomain || !audience) {
    return denied(
      'access_config_missing',
      'Cloudflare Access 未完成配置',
      '请设置 ACCESS_TEAM_DOMAIN 和 ACCESS_AUD。配置完成前管理后台不会开放。',
    );
  }

  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) {
    return denied(
      'access_jwt_missing',
      '没有 Cloudflare Access 身份凭证',
      '当前请求没有 Cf-Access-Jwt-Assertion。请确认该管理域名已接入 Cloudflare Access，且不是通过未保护入口访问。',
    );
  }

  const verified = await verifyAccessJwt(token, teamDomain, audience);
  if (!verified.ok) {
    return denied('access_jwt_invalid', 'Cloudflare Access 凭证无效', verified.message);
  }

  const email = verified.payload.email?.toLowerCase() || verified.payload.sub || 'access-user@example.test';

  return {
    ok: true,
    user: {
      email,
      name: verified.payload.name,
      subject: verified.payload.sub,
    },
  };
}

function denied(code: string, title: string, message: string): AuthDenied {
  return {
    ok: false,
    code,
    title,
    message,
    status: 403,
  };
}

function normalizeHost(value: string | undefined): string {
  return (value ?? '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/g, '').toLowerCase();
}

function allowsLocalDevAccess(url: URL, env: Env): boolean {
  if (env.DEV_ALLOW_LOCAL_ACCESS !== 'true') {
    return false;
  }

  return url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
}

function normalizeTeamDomain(value: string | undefined): string {
  return (value ?? '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/g, '').toLowerCase();
}

async function verifyAccessJwt(
  token: string,
  teamDomain: string,
  expectedAudience: string,
): Promise<{ ok: true; payload: AccessJwtPayload } | { ok: false; message: string }> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return { ok: false, message: 'JWT 格式不正确。' };
  }

  let header: AccessJwtHeader;
  let payload: AccessJwtPayload;
  try {
    header = JSON.parse(decodeBase64UrlToString(parts[0])) as AccessJwtHeader;
    payload = JSON.parse(decodeBase64UrlToString(parts[1])) as AccessJwtPayload;
  } catch {
    return { ok: false, message: 'JWT 内容无法解析。' };
  }

  if (header.alg !== 'RS256' || !header.kid) {
    return { ok: false, message: 'JWT 算法或 kid 不符合预期。' };
  }

  const expectedIssuer = `https://${teamDomain}`;
  if ((payload.iss ?? '').replace(/\/+$/g, '') !== expectedIssuer) {
    return { ok: false, message: 'JWT issuer 与 ACCESS_TEAM_DOMAIN 不匹配。' };
  }

  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud].filter(Boolean);
  if (!audiences.includes(expectedAudience)) {
    return { ok: false, message: 'JWT audience 与 ACCESS_AUD 不匹配。' };
  }

  const now = Math.floor(Date.now() / 1000);
  if (payload.exp && payload.exp < now - 60) {
    return { ok: false, message: 'JWT 已过期。' };
  }
  if (payload.nbf && payload.nbf > now + 60) {
    return { ok: false, message: 'JWT 尚未生效。' };
  }

  const jwk = await getJwk(teamDomain, header.kid);
  if (!jwk) {
    return { ok: false, message: '没有找到匹配的 Access 公钥。' };
  }

  const key = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );

  const signature = toArrayBuffer(decodeBase64UrlToBytes(parts[2]));
  const signedData = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature, signedData);

  if (!valid) {
    return { ok: false, message: 'JWT 签名校验失败。' };
  }

  return { ok: true, payload };
}

async function getJwk(teamDomain: string, kid: string): Promise<AccessJwk | undefined> {
  const now = Date.now();
  if (!jwksCache || jwksCache.domain !== teamDomain || jwksCache.expiresAt <= now) {
    const response = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`);
    if (!response.ok) {
      return undefined;
    }

    jwksCache = {
      domain: teamDomain,
      expiresAt: now + 60 * 60 * 1000,
      jwks: (await response.json()) as AccessJwks,
    };
  }

  return jwksCache.jwks.keys.find((key) => key.kid === kid);
}

function decodeBase64UrlToString(value: string): string {
  return atob(padBase64(value.replace(/-/g, '+').replace(/_/g, '/')));
}

function decodeBase64UrlToBytes(value: string): Uint8Array {
  const binary = decodeBase64UrlToString(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function padBase64(value: string): string {
  const padding = (4 - (value.length % 4)) % 4;
  return `${value}${'='.repeat(padding)}`;
}
