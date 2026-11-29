'use strict';
// The incident report: who is failing, who is fine, and what the errors say. It comes from the user's own logs,
// database or monitoring, as JSON or CSV.

const LIMIT = 500;
const ERROR_MAX = 300;

/** Minimal RFC 4180 CSV: quoted fields, doubled quotes, CRLF. */
function parseCsv(text) {
  const rows = [[]];
  let field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === ',') { rows.at(-1).push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      rows.at(-1).push(field); field = ''; rows.push([]);
    } else field += ch;
  }
  if (quoted) throw new Error('CSV: a quoted field is never closed');
  rows.at(-1).push(field);
  return rows.filter((r) => r.some((f) => f !== ''));
}

const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?$/; // "007" and "1e5" stay text: they are usually ids

/** Text becomes a number only when nothing is lost: "4.10" is a version, not 4.1. "4.0" is a declared decimal. */
function typed(text, name, floats) {
  if (text === 'true' || text === 'false') return text === 'true';
  const exact = String(Number(text)) === text.replace(/^(-?\d+)\.0$/, '$1');
  if (exact && NUMBER.test(text) && Math.abs(Number(text)) <= Number.MAX_SAFE_INTEGER) {
    if (text.includes('.')) floats.add(name);
    return Number(text);
  }
  return text;
}

function fromCsv(text, floats) {
  const [header, ...rows] = parseCsv(text.replace(/^﻿/, ''));
  if (!header) throw new Error('CSV: the file is empty');
  const columns = header.map((h) => h.trim());
  for (const need of ['id', 'status']) if (!columns.includes(need)) throw new Error(`CSV: missing the "${need}" column (needed: id, status; optional: error, then one column per trait)`);
  const affected = [], healthy = [];
  rows.forEach((row, n) => {
    const cell = (name) => (row[columns.indexOf(name)] ?? '').trim();
    const status = cell('status').toLowerCase();
    if (!['failing', 'healthy'].includes(status)) throw new Error(`CSV row ${n + 2}: status must be "failing" or "healthy"`);
    const traits = {};
    for (const name of columns) if (!['id', 'status', 'error'].includes(name) && cell(name) !== '') traits[name] = typed(cell(name), name, floats);
    (status === 'failing' ? affected : healthy).push({ id: cell('id'), traits, error: cell('error') });
  });
  return { affected, healthy };
}

/** Returns { affected, healthy, floats }. Throws with a message that says what to fix. */
function parseReport(text, format) {
  const floats = new Set();
  let data;
  if (format === 'csv') data = fromCsv(text, floats);
  else {
    try { data = JSON.parse(text.replace(/^﻿/, '')); } catch (e) { throw new Error(`the report is not valid JSON: ${e.message}`); }
    if (Array.isArray(data.floatTraits)) for (const name of data.floatTraits) floats.add(String(name));
  }
  const seen = new Set();
  const people = (rows, kind) => {
    if (!Array.isArray(rows)) throw new Error(`the report needs an "${kind}" list`);
    return rows.map((row, i) => {
      const id = row && row.id !== undefined ? String(row.id) : '';
      if (!id || id.length > 1000) throw new Error(`${kind}[${i}] needs an "id" (the identifier your app gives Flagsmith)`);
      if (seen.has(id)) throw new Error(`"${id}" appears twice in the report`);
      seen.add(id);
      const traits = row.traits || {};
      if (typeof traits !== 'object' || Array.isArray(traits)) throw new Error(`${kind}[${i}].traits must be an object`);
      for (const [name, v] of Object.entries(traits)) {
        if (!['string', 'number', 'boolean'].includes(typeof v)) throw new Error(`${kind}[${i}].traits.${name} must be text, a number or true/false`);
        if (typeof v === 'number' && !Number.isInteger(v)) floats.add(name);
      }
      return { id, traits, error: String(row.error || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, ERROR_MAX) };
    });
  };
  const affected = people(data.affected, 'affected');
  const healthy = people(data.healthy, 'healthy');
  if (!affected.length) throw new Error('the report has no failing users');
  if (!healthy.length) throw new Error('the report has no healthy users. Without them there is no way to tell who a change would also hit');
  if (affected.length + healthy.length > LIMIT) throw new Error(`the report has more than ${LIMIT} users; send a representative sample`);
  if (!affected.some((a) => a.error)) throw new Error('no failing user has an "error" text; it is how the cause is matched to a release');
  return { affected, healthy, floats };
}

/**
 * When no existing segment isolates the failing users, look for a single trait rule that would. It is only a
 * suggestion: on a small sample a rule can fit by coincidence, so a person creates the segment, not this tool.
 */
function suggestRules(affected, healthy) {
  const found = [];
  const names = [...new Set(affected.flatMap((a) => Object.keys(a.traits)))];
  for (const name of names) {
    if (!affected.every((a) => Object.hasOwn(a.traits, name))) continue;
    const bad = affected.map((a) => a.traits[name]);
    const good = healthy.filter((h) => Object.hasOwn(h.traits, name)).map((h) => h.traits[name]);
    const goodText = new Set(good.map(String));
    const values = [...new Set(bad.map(String))];
    if (values.length === 1 && !goodText.has(values[0])) found.push(`${name} EQUAL ${values[0]}`);
    const numeric = [...bad, ...good].every((v) => typeof v === 'number') && good.length === healthy.length;
    if (numeric && Math.max(...bad) < Math.min(...good)) found.push(`${name} LESS_THAN ${Math.min(...good)}`);
    else if (numeric && Math.min(...bad) > Math.max(...good)) found.push(`${name} GREATER_THAN ${Math.max(...good)}`);
    else if (values.length > 1 && values.length <= 5 && values.every((v) => !goodText.has(v) && !v.includes(',')) && values.length < bad.length) found.push(`${name} IN ${values.join(',')}`);
  }
  return found;
}

module.exports = { parseCsv, parseReport, suggestRules };
