'use strict';
// Does a segment match an identity's traits? Used to check blast radius before proposing. The built-in scenarios use
// an AND of simple conditions; segments read from a real project bring their own full matcher (connect/segments.js).
const MATCH = {
  EQUAL: (a, b) => String(a) === String(b), NOT_EQUAL: (a, b) => String(a) !== String(b),
  LESS_THAN: (a, b) => Number(a) < Number(b), LESS_THAN_INCLUSIVE: (a, b) => Number(a) <= Number(b),
  GREATER_THAN: (a, b) => Number(a) > Number(b), GREATER_THAN_INCLUSIVE: (a, b) => Number(a) >= Number(b),
};
const matches = (segment, traits) => (segment.match ? segment.match(traits) : segment.conditions.length > 0
  && segment.conditions.every((c) => MATCH[c.operator] && traits[c.property] !== undefined && MATCH[c.operator](traits[c.property], c.value)));

module.exports = { matches };
