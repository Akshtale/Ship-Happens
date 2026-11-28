'use strict';
// Input validation for everything that crosses the HTTP boundary.

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const isId = (s) => typeof s === 'string' && ID.test(s);

function str(v, name, max) {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw new HttpError(400, `${name} must be a string`);
  // strip control characters; keep it log-safe
  return v.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, max);
}

function int(v, name, min, max) {
  if (!Number.isInteger(v) || v < min || v > max) throw new HttpError(400, `${name} must be an integer between ${min} and ${max}`);
  return v;
}

// Whitelist-parse an action so nothing unexpected reaches the Flagsmith Admin API.
function parseAction(body, mission) {
  const type = body.type;
  if (!['set_flag', 'segment_override', 'remove_override'].includes(type)) throw new HttpError(400, 'Unknown action type');
  if (!mission.features.some((f) => f.name === body.feature)) throw new HttpError(400, 'Unknown feature');
  const a = { type, feature: body.feature };
  if (type !== 'remove_override') {
    if (typeof body.enabled !== 'boolean') throw new HttpError(400, 'enabled must be a boolean');
    a.enabled = body.enabled;
  }
  if (type !== 'set_flag') {
    if (!mission.segments.some((s) => s.name === body.segment)) throw new HttpError(400, 'Unknown segment');
    a.segment = body.segment;
  }
  return a;
}

// Host header / configured host -> bare lowercase name (no port, no brackets, no trailing dot)
const hostName = (raw) => {
  const h = String(raw || '').trim().toLowerCase();
  return (h.startsWith('[') ? h.slice(1, h.indexOf(']')) : h.split(':')[0]).replace(/\.$/, '');
};

module.exports = { HttpError, isId, str, int, parseAction, hostName };
