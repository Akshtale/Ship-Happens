'use strict';
// Does a Flagsmith segment match an identity's traits? Follows the rules of Flagsmith's engine, with three answers:
// true, false, or null for "cannot tell from here". A triage tool must never guess blast radius, so null is never
// treated as false: a segment with any null answer is not proposed. test/connect.e2e.test.js checks these answers
// against what a real Flagsmith decides.

const SEMVER = /:semver$/;

function semver(text) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(text));
  return m && { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] || '' };
}

function compareSemver(a, b) {
  for (let i = 0; i < 3; i++) if (a.core[i] !== b.core[i]) return a.core[i] - b.core[i];
  if (a.pre === b.pre) return 0;
  if (!a.pre || !b.pre) return a.pre ? -1 : 1; // a pre-release comes before its release
  return a.pre < b.pre ? -1 : 1;
}

const ORDER = {
  EQUAL: (d) => d === 0, NOT_EQUAL: (d) => d !== 0, GREATER_THAN: (d) => d > 0, GREATER_THAN_INCLUSIVE: (d) => d >= 0,
  LESS_THAN: (d) => d < 0, LESS_THAN_INCLUSIVE: (d) => d <= 0,
};

function list(value) {
  const text = String(value);
  if (text.startsWith('[')) { try { const parsed = JSON.parse(text); if (Array.isArray(parsed)) return parsed.map(String); } catch { /* a plain list */ } }
  return text.split(',');
}

/** `floats` names traits stored as decimals, which JSON cannot show when the value is whole (4.0 arrives as 4). */
function condition(c, traits, floats) {
  const { operator, property } = c;
  if (operator === 'PERCENTAGE_SPLIT') return null; // a hash only Flagsmith computes
  if (!property || property.startsWith('$.')) return null; // evaluation-context expressions
  const has = Object.hasOwn(traits, property) && traits[property] !== null;
  if (operator === 'IS_SET') return has;
  if (operator === 'IS_NOT_SET') return !has;
  if (!has) return false;
  const trait = traits[property];
  const value = c.value === null || c.value === undefined ? '' : String(c.value);

  if (operator === 'CONTAINS') return String(trait).includes(value);
  if (operator === 'NOT_CONTAINS') return !String(trait).includes(value);
  if (operator === 'IN') return typeof trait === 'boolean' || (typeof trait === 'number' && !Number.isInteger(trait)) ? false : list(value).includes(String(trait));
  if (operator === 'REGEX') { try { return new RegExp(`^(?:${value})`).test(String(trait)); } catch { return null; } }
  if (operator === 'MODULO') {
    const [divisor, remainder] = value.split('|').map(Number);
    return typeof trait === 'number' && Number.isFinite(divisor) && divisor !== 0 && Number.isFinite(remainder) ? trait % divisor === remainder : false;
  }
  const test = ORDER[operator];
  if (!test) return null; // an operator this code does not know

  if (SEMVER.test(value)) {
    const a = semver(trait), b = semver(value.replace(SEMVER, ''));
    return a && b ? test(compareSemver(a, b)) : false;
  }
  if (typeof trait === 'boolean') return operator === 'EQUAL' || operator === 'NOT_EQUAL' ? test(trait === !['False', 'false'].includes(value) ? 0 : 1) : false;
  if (typeof trait === 'number') {
    const number = Number(value);
    if (value.trim() === '' || Number.isNaN(number)) return false;
    // Flagsmith casts the rule's value to the trait's type, so a whole-number trait never matches "4.2". A decimal 4.0
    // does, and looks identical here unless we were told it is a decimal.
    if (Number.isInteger(trait) && !/^\s*[+-]?\d+\s*$/.test(value) && !floats.has(property)) return null;
    return test(Math.sign(trait - number));
  }
  const text = String(trait);
  return test(text === value ? 0 : text > value ? 1 : -1);
}

/** Three-valued AND and OR: an unknown only matters when the known answers do not already decide. */
const every = (answers) => (answers.includes(false) ? false : answers.includes(null) ? null : true);
const some = (answers) => (answers.includes(true) ? true : answers.includes(null) ? null : false);
const not = (answer) => (answer === null ? null : !answer);

function rule(r, traits, floats) {
  const own = (r.conditions || []).map((c) => condition(c, traits, floats));
  let combined = true;
  if (own.length) {
    if (r.type === 'ALL') combined = every(own);
    else if (r.type === 'ANY') combined = some(own);
    else if (r.type === 'NONE') combined = not(some(own));
    else combined = null;
  }
  return every([combined, ...(r.rules || []).map((child) => rule(child, traits, floats))]);
}

const evaluateSegment = (segment, traits, floats = new Set()) => (segment.rules && segment.rules.length ? every(segment.rules.map((r) => rule(r, traits, floats))) : false);

/** A one-line description of a segment's rules, for people and for the model. */
function describeRules(segment) {
  const one = (r) => {
    const parts = [...(r.conditions || []).map((c) => `${c.property || ''} ${c.operator} ${c.value ?? ''}`.trim()), ...(r.rules || []).map(one).filter(Boolean)];
    return parts.length ? `${r.type}(${parts.join(', ')})` : '';
  };
  return (segment.rules || []).map(one).filter(Boolean).join(' AND ');
}

module.exports = { evaluateSegment, describeRules };
