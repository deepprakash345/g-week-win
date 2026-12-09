/* Popup-based Google connection flow: open popup synchronously, start, poll. */

export class FlowError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'FlowError';
    this.code = code;
  }
}

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

export async function connectGoogle({
  api, tenant, openWindow = (...a) => window.open(...a),
  intervalMs = 2000, timeoutMs = 5 * 60 * 1000, signal, onStatus = () => {},
}) {
  // Must run synchronously inside the click handler, before any await.
  const popup = openWindow('', '_blank');
  if (!popup) throw new FlowError('popup-blocked', 'The sign-in window was blocked. Allow pop-ups and try again.');

  let attempt;
  try {
    attempt = await api.startGoogle(tenant);
    popup.location.href = attempt.url;
  } catch (e) {
    popup.close();
    if (e.status === 409) {
      throw new FlowError('conflict', `${e.message} An authorization attempt may remain active for up to 10 minutes, even after failure. Finish it or wait for it to expire.`);
    }
    throw e;
  }

  onStatus('waiting');
  const deadline = Date.now() + timeoutMs;
  let closedSeen = false;
  try {
    while (!signal?.aborted) {
      if (Date.now() > deadline) throw new FlowError('timeout', 'Timed out waiting for Google sign-in. The collector attempt is not cancelled and may remain active for up to 10 minutes.');
      // eslint-disable-next-line no-await-in-loop
      const res = await api.getAttempt(tenant).catch((e) => {
        if (e.status === 404) {
          throw new FlowError('missing-attempt', `${e.message} The attempt may have expired or another tab may have consumed its result. The sign-in window was closed.`);
        }
        throw new FlowError('polling', `Could not check Google sign-in: ${e.message} The sign-in window was closed because the status request failed.`);
      });
      if (res?.status === 'success' && typeof res.connectionId === 'string' && res.connectionId) return res.connectionId;
      if (res?.status === 'failed') {
        throw new FlowError('rejected', `${res.error || 'Google sign-in was not completed.'} The collector may block another attempt until its 10-minute expiry.`);
      }
      if (res?.status !== 'pending') throw new FlowError('invalid-status', 'Invalid Google sign-in status from the collector. The sign-in window was closed.');
      // one extra status check after closure covers a callback that landed just before close
      if (closedSeen) throw new FlowError('closed', 'The sign-in window was closed before finishing.');
      closedSeen = !!popup.closed;
      // eslint-disable-next-line no-await-in-loop
      await sleep(intervalMs);
    }
    throw new FlowError('aborted', 'Cancelled. The collector attempt is not cancelled and may remain active for up to 10 minutes.');
  } finally {
    if (!popup.closed) popup.close();
  }
}
