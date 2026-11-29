import { $, api, esc, applyDynamic, toast } from './util.js';
import { startStars } from './stars.js';
import { startFx } from './fx.js';

const pct = (x) => `${(x * 100).toFixed(1)}%`;
const signed = (x) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(0)}%`;

function metricCard(m, names) {
  const name = names[m.metric_id] || `metric ${m.metric_id}`;
  const v = m.variants || {};
  const rate = (k) => (v[k] && v[k].n ? v[k].sum / v[k].n : 0);
  const inf = m.inference && m.inference.coach;
  const row = (k) => `<div class="bar-row"><span class="mono-caps">${esc(k)}</span>
    <div class="bar-track"><i class="bar-fill v-${esc(k)}" data-w="${(rate(k) * 100).toFixed(1)}"></i></div>
    <span>${pct(rate(k))} <span class="dim">(${v[k] ? v[k].sum : 0}/${v[k] ? v[k].n : 0})</span></span></div>`;
  return `<article class="panel glass xp-metric"><h3>${esc(name)}</h3>
    <div class="dim">share of exposed players with the event at least once</div>
    <div class="bars">${row('control')}${row('coach')}</div>
    ${inf
      ? `<div class="xp-nums"><div><span class="mono-caps dim">Lift</span><output>${signed(inf.lift)}</output></div>
         <div><span class="mono-caps dim">95% interval</span><output>${signed(inf.ci_low)} … ${signed(inf.ci_high)}</output></div>
         <div class="win"><span class="mono-caps dim">Chance to win</span><output>${pct(inf.chance_to_win)}</output></div></div>`
      : '<div class="collect">Collecting data — Flagsmith needs at least 50 identities per variant before it shows inference.</div>'}</article>`;
}

async function load(refresh = false) {
  if (refresh) { try { await api('POST', '/experiment/refresh', {}); } catch (e) { toast(e.message, 'error'); } }
  const d = await api('GET', '/experiment');
  if (!d.ready) { $('#hypothesis').textContent = 'The experiment is not available' + (d.error ? `: ${d.error}` : '.'); $('#cards').innerHTML = ''; return; }
  $('#hypothesis').textContent = d.experiment.hypothesis;
  const names = Object.fromEntries((d.experiment.metrics || []).map((m) => [m.metric, m.metric_name]));
  const res = d.results && d.results.results;
  const payload = res && res.payload;
  const ex = d.exposures && d.exposures.exposures && d.exposures.exposures.payload;
  $('#asof').textContent = res && res.as_of ? `Flagsmith computed this at ${new Date(res.as_of).toLocaleTimeString()}` : '';
  if (!payload) { $('#cards').innerHTML = '<div class="collect">No results computed yet. Run <code>node scripts/simulate-players.js</code>, then refresh.</div>'; return; }
  const exposed = ex ? ex.timeseries.points.reduce((a, p) => ({ control: a.control + (p.new_identities.control || 0), coach: a.coach + (p.new_identities.coach || 0) }), { control: 0, coach: 0 }) : null;
  const head = exposed ? `<article class="panel glass xp-metric"><h3>Exposure</h3><div class="dim">identities Flagsmith assigned a variant</div>
    <div class="xp-nums"><div><span class="mono-caps dim">Control</span><output>${exposed.control}</output></div><div><span class="mono-caps dim">Coach</span><output>${exposed.coach}</output></div>
    <div><span class="mono-caps dim">SRM p-value</span><output>${payload.srm_p_value == null ? '—' : payload.srm_p_value.toFixed(3)}</output></div></div></article>` : '';
  $('#cards').innerHTML = head + payload.metrics.map((m) => metricCard(m, names)).join('');
  applyDynamic($('#cards'));
}

$('#refresh').onclick = () => load(true);
startFx();
startStars($('#stars'));
load().catch((e) => toast(e.message, 'error'));

// the dashboard's address comes from the server's settings
fetch('/api/config').then((r) => (r.ok ? r.json() : null)).then((c) => { if (c) for (const a of document.querySelectorAll('[data-dashboard]')) a.href = c.dashboardUrl; }).catch(() => {});
