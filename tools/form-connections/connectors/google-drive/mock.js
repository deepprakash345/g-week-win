import { ApiError } from '../../api.js';

function tenantKey(tenant) {
  if (!tenant || [tenant.org, tenant.site]
    .some((value) => typeof value !== 'string' || !value.trim())) {
    throw new ApiError(400, 'Required parameters: org and site');
  }
  return JSON.stringify([tenant.org, tenant.site]);
}

// eslint-disable-next-line import/prefer-default-export
export function createMockApi({ delay = 0, autoApproveAfter = 1 } = {}) {
  if (!Number.isFinite(delay) || delay < 0
    || !Number.isInteger(autoApproveAfter) || autoApproveAfter < 0) {
    throw new TypeError('Mock delay and approval count must be nonnegative.');
  }
  const connections = new Map();
  const attempts = new Map();
  const wait = () => new Promise((resolve) => { setTimeout(resolve, delay); });
  let sequence = 0;

  return {
    async listConnections(tenant) {
      const key = tenantKey(tenant);
      await wait();
      const connection = connections.get(key);
      return connection ? [{ ...connection }] : [];
    },
    async startConnection(tenant) {
      const key = tenantKey(tenant);
      await wait();
      if (attempts.get(key)?.expiresAt > Date.now()) {
        throw new ApiError(409, 'An auth request is already in process for this site');
      }
      sequence += 1;
      attempts.set(key, {
        polls: 0, expiresAt: Date.now() + 10 * 60 * 1000, connectionId: `mock-drive-${sequence}`,
      });
      return { url: `about:blank#mock-google-drive-consent-${sequence}` };
    },
    async getAttempt(tenant) {
      const key = tenantKey(tenant);
      await wait();
      const attempt = attempts.get(key);
      if (!attempt || attempt.expiresAt <= Date.now()) {
        throw new ApiError(404, 'No current Google authorization attempt');
      }
      attempt.polls += 1;
      if (attempt.polls <= autoApproveAfter) return { status: 'pending' };
      connections.set(key, {
        type: 'google-drive', status: 'connected', connectedAt: new Date().toISOString(),
      });
      attempts.delete(key);
      return { status: 'success', connectionId: attempt.connectionId };
    },
  };
}
