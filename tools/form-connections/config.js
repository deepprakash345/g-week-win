export const COLLECTOR_BASE_URL = 'https://9b7b-103-43-112-97.ngrok-free.app';

// Hosts allowed to override the collector base URL via ?api=; prevents sending
// the IMS bearer to an arbitrary URL supplied in a link.
const DEV_HOSTS = ['localhost', '127.0.0.1'];

export function resolveBaseUrl(search, hostname) {
  const override = new URLSearchParams(search).get('api');
  if (override && DEV_HOSTS.includes(hostname)) return override;
  return COLLECTOR_BASE_URL;
}

export function parseTenant(hash) {
  const [org, site] = (hash || '').replace(/^#\/?/, '').split('/').filter(Boolean);
  return org && site ? { org, site } : null;
}

export function parseMode(search) {
  return new URLSearchParams(search).get('mode') === 'destination' ? 'destination' : 'manage';
}

export function useMock(search, baseUrl) {
  return new URLSearchParams(search).get('mock') === '1' || !baseUrl;
}
