import net from 'net';

export function isNonEmptyString(val: unknown, maxLen = 4000): val is string {
  return typeof val === 'string' && val.trim().length > 0 && val.length <= maxLen;
}

export function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(Math.max(num, min), max);
}

export function isValidCommandFilename(filename: string): boolean {
  return /^[a-z0-9_-]{1,32}\.js$/.test(filename);
}

export function validateDiscordTokenShape(token: string): boolean {
  const trimmed = token.trim();
  // Standard Discord bot tokens have 3 dot-separated base64-like segments
  const parts = trimmed.split('.');
  return parts.length === 3 && parts.every((p) => p.length >= 6) && trimmed.length >= 50;
}

function isPrivateOrLoopbackIPv4(ip: string): boolean {
  const octets = ip.split('.').map(Number);
  if (octets.length !== 4 || octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = octets;
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 10) return true; // 10.0.0.0/8 private
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
  if (a === 0) return true;
  return false;
}

export function validateOutboundEndpoint(rawUrl: string): { valid: boolean; url?: URL; error?: string } {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { valid: false, error: 'Endpoint must use http or https protocol.' };
    }
    const hostname = parsed.hostname.toLowerCase();
    if (
      hostname === 'localhost' ||
      hostname === '0.0.0.0' ||
      hostname === '::1' ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal')
    ) {
      return { valid: false, error: 'Localhost and internal hostnames are not permitted.' };
    }
    if (net.isIPv4(hostname) && isPrivateOrLoopbackIPv4(hostname)) {
      return { valid: false, error: 'Private or link-local IP addresses are not permitted.' };
    }
    if (net.isIPv6(hostname)) {
      const normalized = hostname.replace(/^\[|\]$/g, '');
      if (normalized === '::1' || normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) {
        return { valid: false, error: 'Private or loopback IPv6 addresses are not permitted.' };
      }
    }
    return { valid: true, url: parsed };
  } catch {
    return { valid: false, error: 'Invalid endpoint URL.' };
  }
}
