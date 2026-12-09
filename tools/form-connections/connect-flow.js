/* Shared popup authorization flow: open synchronously, start, poll. */

export class FlowError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'FlowError';
    this.code = code;
  }
}

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

export async function connectConnector({
  api, tenant, openWindow = (...a) => window.open(...a),
  intervalMs = 5000, timeoutMs = 5 * 60 * 1000, signal, onStatus = () => {},
  providerName = 'Account', attemptLifetimeMinutes,
}) {
  const expiryNotice = attemptLifetimeMinutes
    ? ` The collector attempt may remain active for up to ${attemptLifetimeMinutes} minutes, even after failure.`
    : '';
  // Must run synchronously inside the click handler, before any await.
  const popup = openWindow('', '_blank');
  if (!popup) throw new FlowError('popup-blocked', 'The sign-in window was blocked. Allow pop-ups and try again.');

  let attempt;
  try {
    attempt = await api.startConnection(tenant);
    popup.location.href = attempt.url;
  } catch (e) {
    popup.close();
    if (e.status === 409) {
      throw new FlowError('conflict', `${e.message}${expiryNotice} Finish the existing attempt or wait for it to expire.`);
    }
    throw e;
  }

  onStatus('waiting');
  const deadline = Date.now() + timeoutMs;
  let closedSeen = false;
  try {
    while (!signal?.aborted) {
      if (Date.now() > deadline) throw new FlowError('timeout', `Timed out waiting for ${providerName} sign-in. The collector attempt is not cancelled.${expiryNotice}`);
      // eslint-disable-next-line no-await-in-loop
      const res = await api.getAttempt(tenant).catch((e) => {
        if (e.status === 404) {
          throw new FlowError('missing-attempt', `${e.message} The attempt may have expired or another tab may have consumed its result. The sign-in window was closed.`);
        }
        throw new FlowError('polling', `Could not check ${providerName} sign-in: ${e.message} The sign-in window was closed because the status request failed.`);
      });
      if (res?.status === 'success' && typeof res.connectionId === 'string' && res.connectionId) return res.connectionId;
      if (res?.status === 'failed') {
        throw new FlowError('rejected', `${res.error || `${providerName} sign-in was not completed.`}${expiryNotice}`);
      }
      if (res?.status !== 'pending') throw new FlowError('invalid-status', `Invalid ${providerName} sign-in status from the collector. The sign-in window was closed.`);
      // one extra status check after closure covers a callback that landed just before close
      if (closedSeen) throw new FlowError('closed', 'The sign-in window was closed before finishing.');
      closedSeen = !!popup.closed;
      // eslint-disable-next-line no-await-in-loop
      await sleep(intervalMs);
    }
    throw new FlowError('aborted', `Cancelled. The collector attempt is not cancelled.${expiryNotice}`);
  } finally {
    if (!popup.closed) popup.close();
  }
}
