// Cliente otimizado da IGDB (Twitch Client Credentials) com cache LRU em memória,
// deduplicação de chamadas em voo, rate limiter sem atraso ocioso e capas em WebP.
import dns from "node:dns";
import fs from "node:fs";
import path from "node:path";

try {
  dns.setDefaultResultOrder("ipv4first");
} catch {
  // ignore in edge runtimes where node:dns is stubbed
}

type Token = { valor: string; expiraEm: number };
let tokenCache: Token | null = null;
let dotEnvCache: Record<string, string> | null = null;
let dotEnvLastMtime = 0;
let dotEnvLastStatAt = 0;

type CacheEntry = {
  data: unknown;
  expiresAt: number;
};

const MAX_CACHE_ENTRIES = 500;
const igdbResponseCache = new Map<string, CacheEntry>();
const inflightRequests = new Map<string, Promise<unknown>>();

function reloadDotEnvIfChanged(): void {
  const now = Date.now();
  if (dotEnvCache && now - dotEnvLastStatAt < 2000) return;
  dotEnvLastStatAt = now;

  try {
    const envPath = path.resolve(process.cwd(), ".env");
    if (!fs.existsSync(envPath)) {
      if (!dotEnvCache) dotEnvCache = {};
      return;
    }
    const stat = fs.statSync(envPath);
    if (dotEnvCache && stat.mtimeMs === dotEnvLastMtime) return;

    dotEnvLastMtime = stat.mtimeMs;
    const parsed: Record<string, string> = {};
    const content = fs.readFileSync(envPath, "utf-8");
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;
      const k = trimmed.slice(0, eqIdx).trim();
      const v = trimmed
        .slice(eqIdx + 1)
        .trim()
        .replace(/^["']|["']$/g, "");
      if (k) {
        parsed[k] = v;
        process.env[k] = v;
      }
    }
    dotEnvCache = parsed;
  } catch {
    if (!dotEnvCache) dotEnvCache = {};
  }
}

export function getServerEnv(key: string): string | undefined {
  reloadDotEnvIfChanged();
  return dotEnvCache?.[key] ?? process.env[key];
}

async function obterToken(): Promise<string | null> {
  const id = getServerEnv("TWITCH_CLIENT_ID");
  const secret = getServerEnv("TWITCH_CLIENT_SECRET");
  if (!id || !secret) return null;

  if (tokenCache && tokenCache.expiraEm > Date.now() + 60_000) {
    return tokenCache.valor;
  }

  const res = await fetch(
    `https://id.twitch.tv/oauth2/token?client_id=${encodeURIComponent(id)}&client_secret=${encodeURIComponent(secret)}&grant_type=client_credentials`,
    { method: "POST" },
  );
  if (!res.ok) return null;
  const json = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
  };
  if (!json.access_token) return null;
  tokenCache = {
    valor: json.access_token,
    expiraEm: Date.now() + (json.expires_in ?? 3600) * 1000,
  };
  return tokenCache.valor;
}

// Rate limiter inteligente (4 req/s): dispara em 0ms quando ocioso
let nextAllowedSlot = 0;

async function acquireRateLimitSlot(): Promise<void> {
  const now = Date.now();
  if (now >= nextAllowedSlot) {
    nextAllowedSlot = now + 255;
    return;
  }
  const waitMs = nextAllowedSlot - now;
  nextAllowedSlot += 255;
  await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
}

function getCached<T>(key: string): T | null {
  const hit = igdbResponseCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    igdbResponseCache.delete(key);
    return null;
  }
  // Refresh LRU order
  igdbResponseCache.delete(key);
  igdbResponseCache.set(key, hit);
  return hit.data as T;
}

function setCached(key: string, data: unknown, ttlMs: number): void {
  if (igdbResponseCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = igdbResponseCache.keys().next().value;
    if (oldestKey) igdbResponseCache.delete(oldestKey);
  }
  igdbResponseCache.set(key, {
    data,
    expiresAt: Date.now() + ttlMs,
  });
}

export async function igdbQuery<T>(
  endpoint: string,
  body: string,
  ttlMs = 30 * 60 * 1000,
): Promise<T[] | null> {
  const cacheKey = `${endpoint}::${body}`;
  if (ttlMs > 0) {
    const cached = getCached<T[]>(cacheKey);
    if (cached) return cached;
  }

  const existingInflight = inflightRequests.get(cacheKey);
  if (existingInflight) {
    return (await existingInflight) as T[] | null;
  }

  const requestPromise = (async (): Promise<T[] | null> => {
    const token = await obterToken();
    const id = getServerEnv("TWITCH_CLIENT_ID");
    if (!token || !id) return null;

    await acquireRateLimitSlot();

    try {
      const res = await fetch(`https://api.igdb.com/v4/${endpoint}`, {
        method: "POST",
        headers: {
          "Client-ID": id,
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
        body,
      });
      if (!res.ok) return null;
      const json = (await res.json()) as T[];
      if (ttlMs > 0 && Array.isArray(json)) {
        setCached(cacheKey, json, ttlMs);
      }
      return json;
    } catch {
      return null;
    } finally {
      inflightRequests.delete(cacheKey);
    }
  })();

  inflightRequests.set(cacheKey, requestPromise);
  return await requestPromise;
}

export const imagemIgdb = (imageId: string, tamanho: string) =>
  `https://images.igdb.com/igdb/image/upload/t_${tamanho}/${imageId}.webp`;
