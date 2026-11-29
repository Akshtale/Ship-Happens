'use strict';
// Is a model server on this machine or a private network? Decides whether evidence may be sent without being asked.
const { isIPv4 } = require('node:net');

const NAMES = new Set(['localhost', 'host.docker.internal', '::1']);

/** Whole names and real IPv4 literals only: "localhost.evil.com" and "10.example.com" are somebody else's machines. */
function isPrivateHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (NAMES.has(h)) return true;
  if (!isIPv4(h)) return false;
  const [a, b] = h.split('.').map(Number);
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

/** The same for a URL. Anything that is not a URL is not private. */
function isPrivateUrl(url) {
  try { return isPrivateHost(new URL(url).hostname); } catch { return false; }
}

module.exports = { isPrivateHost, isPrivateUrl };
