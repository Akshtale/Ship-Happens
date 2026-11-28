'use strict';
// Server-side approval state. A change to Flagsmith can only be applied by redeeming a proposal that
//   - was created by the server (unguessable 128-bit id),
//   - is bound to ONE exact action and ONE mission run (reset/restart invalidates it),
//   - is single-use and short-lived.
// The caller can no longer assert "approved: true": it must hold a proposal the server issued, and the action
// that is applied is the one stored in the proposal, never one re-sent in the approval request.
const crypto = require('crypto');
const { HttpError } = require('./validate');

const TTL_MS = 120 * 1000;
const MAX_OPEN = 200;

class Proposals {
  constructor() { this.open = new Map(); }

  prune(now = Date.now()) {
    for (const [id, p] of this.open) if (p.expires <= now) this.open.delete(id);
    while (this.open.size > MAX_OPEN) this.open.delete(this.open.keys().next().value); // oldest first
  }

  create(missionId, runToken, action) {
    this.prune();
    const id = crypto.randomBytes(16).toString('hex');
    this.open.set(id, { missionId, runToken, action: Object.freeze({ ...action }), expires: Date.now() + TTL_MS });
    return { proposalId: id, expiresInSec: TTL_MS / 1000 };
  }

  /** Redeem exactly once. Throws 403 for unknown, expired, replayed, cross-mission or stale-run proposals. */
  redeem(id, missionId, runToken) {
    this.prune();
    const p = typeof id === 'string' && /^[0-9a-f]{32}$/.test(id) ? this.open.get(id) : null;
    if (!p) throw new HttpError(403, 'No valid approval: propose the change first, then approve that proposal.');
    this.open.delete(id); // single use, even if the checks below fail
    if (p.missionId !== missionId || p.runToken !== runToken) throw new HttpError(403, 'This approval belongs to a different mission run.');
    return p.action;
  }
}

module.exports = { Proposals };
