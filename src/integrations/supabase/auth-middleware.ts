import { createMiddleware } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { createClient, type User } from '@supabase/supabase-js'
import type { Database } from './types'
import { getServerEnv } from '../../lib/igdb.server'

const VERIFIED_TOKEN_TTL_MS = 5 * 60_000;
const MAX_VERIFIED_TOKENS = 200;
const verifiedTokenCache = new Map<string, { user: User; expiresAt: number }>();

function getJwtExpMs(token: string): number | null {
  try {
    const payloadPart = token.split('.')[1];
    if (!payloadPart) return null;
    const normalized = payloadPart.replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(atob(normalized)) as { exp?: number };
    return typeof json.exp === 'number' ? json.exp * 1000 : null;
  } catch {
    return null;
  }
}

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith('sb_publishable_') || value.startsWith('sb_secret_');
}

function createSupabaseFetch(supabaseKey: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined,
    );

    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    }

    // New Supabase API keys are opaque strings, not bearer JWTs.
    if (isNewSupabaseApiKey(supabaseKey) && headers.get('Authorization') === `Bearer ${supabaseKey}`) {
      headers.delete('Authorization');
    }

    headers.set('apikey', supabaseKey);
    return fetch(input, { ...init, headers });
  };
}

export const requireSupabaseAuth = createMiddleware({ type: 'function' }).server(
  async ({ next }) => {
    
    const SUPABASE_URL =
      getServerEnv('SUPABASE_URL') ||
      getServerEnv('VITE_SUPABASE_URL') ||
      import.meta.env?.VITE_SUPABASE_URL;
    const SUPABASE_ANON_KEY =
      getServerEnv('SUPABASE_ANON_KEY') ||
      getServerEnv('SUPABASE_PUBLISHABLE_KEY') ||
      getServerEnv('VITE_SUPABASE_ANON_KEY') ||
      getServerEnv('VITE_SUPABASE_PUBLISHABLE_KEY') ||
      import.meta.env?.VITE_SUPABASE_ANON_KEY ||
      import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY;

    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
      const missing = [
        ...(!SUPABASE_URL ? ['SUPABASE_URL'] : []),
        ...(!SUPABASE_ANON_KEY ? ['SUPABASE_ANON_KEY'] : []),
      ];
      console.error(`[Supabase] Missing environment variable(s): ${missing.join(', ')}`);
      throw new Error(`Missing Supabase environment variable(s): ${missing.join(', ')}`);
    }
    
    const request = getRequest();

    if (!request?.headers) {
      throw new Error('Unauthorized: No request headers available');
    }

    const authHeader = request.headers.get('authorization');

    if (!authHeader) {
      throw new Error('Unauthorized: No authorization header provided');
    }

    if (!authHeader.startsWith('Bearer ')) {
      throw new Error('Unauthorized: Only Bearer tokens are supported');
    }

    const token = authHeader.replace('Bearer ', '');
    if (!token) {
      throw new Error('Unauthorized: No token provided');
    }

    if (token.split('.').length !== 3) {
      throw new Error('Unauthorized: Invalid token');
    }

    const supabase = createClient<Database>(
      SUPABASE_URL,
      SUPABASE_ANON_KEY,
      {
        global: {
          fetch: createSupabaseFetch(SUPABASE_ANON_KEY),
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
        auth: {
          storage: undefined,
          persistSession: false,
          autoRefreshToken: false,
        },
      }
    );

    const now = Date.now();
    const cachedAuth = verifiedTokenCache.get(token);
    if (cachedAuth && cachedAuth.expiresAt > now) {
      return next({
        context: {
          supabase,
          userId: cachedAuth.user.id,
          user: cachedAuth.user,
        },
      });
    }

    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user) {
      verifiedTokenCache.delete(token);
      throw new Error('Unauthorized: Invalid token');
    }

    const jwtExpMs = getJwtExpMs(token);
    const expiresAt = jwtExpMs
      ? Math.min(now + VERIFIED_TOKEN_TTL_MS, jwtExpMs - 10_000)
      : now + VERIFIED_TOKEN_TTL_MS;

    if (expiresAt > now) {
      if (verifiedTokenCache.size >= MAX_VERIFIED_TOKENS) {
        const oldest = verifiedTokenCache.keys().next().value;
        if (oldest) verifiedTokenCache.delete(oldest);
      }
      verifiedTokenCache.set(token, { user: data.user, expiresAt });
    }

    return next({
      context: {
        supabase,
        userId: data.user.id,
        user: data.user,
      },
    });
  },
);
