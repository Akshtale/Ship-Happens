// Live check that a mission reset removes identity overrides and repairs a hand-edited segment rule (needs the stack up).
// node scripts/verify-reset.js   (uses the ADMIN_EMAIL / ADMIN_PASSWORD / FLAGSMITH_URL defaults of the compose file)
const { Flagsmith } = require('../server/flagsmith.js');
const BR = 'http://localhost:3000/api/missions/oxygen-crisis';
(async () => {
  const fs = new Flagsmith(); await fs.login();
  const A = (...a) => fs.admin(...a);
  await fetch(BR + '/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' } });
  const proj = (await A('GET', '/projects/')).find ? (await A('GET', '/projects/')) : (await A('GET', '/projects/')).results;
  const p = proj.find((x) => x.name === 'Ship Happens Training');
  const env = (await A('GET', `/environments/?project=${p.id}`)).results.find((e) => e.name === 'oxygen-crisis');
  const feats = (await A('GET', `/projects/${p.id}/features/?page_size=200`)).results; const f = feats.find((x) => x.name === 'oxygen_filter_v2');
  const segs = (await A('GET', `/projects/${p.id}/segments/?page_size=200`)).results; const sg = segs.find((x) => x.name === 'legacy-suits');
  // 1. identity override
  const ident = (await A('GET', `/environments/${env.api_key}/identities/?q=crew_01&page_size=50`)).results.find((i) => i.identifier === 'crew_01'); // a member of the mission's own population
  const ov = await A('POST', `/environments/${env.api_key}/identities/${ident.id}/featurestates/`, { feature: f.id, enabled: false, feature_state_value: { type: 'unicode', string_value: '' }, environment: env.id, identity: ident.id });
  console.log('identity override created', ov.id, 'for', ident.identifier);
  // 2. segment rule tampering
  await A('PUT', `/projects/${p.id}/segments/${sg.id}/`, { name: sg.name, description: sg.description, project: p.id, rules: [{ type: 'ALL', conditions: [], rules: [{ type: 'ANY', rules: [], conditions: [{ property: 'suit_firmware', operator: 'LESS_THAN', value: '1' }] }] }] });
  console.log('segment tampered');
  const r = await fetch(BR + '/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' } }); console.log('reset', r.status);
  // provision repairs segments on boot/provision; call restart-free path: director? use docker restart separately
  const left = (await A('GET', `/environments/${env.api_key}/identities/${ident.id}/featurestates/`)).results;
  console.log('identity overrides left on that identity after reset (must be 0):', left.length);
  const seg2 = (await A('GET', `/projects/${p.id}/segments/${sg.id}/`)); console.log('segment rule after reset:', JSON.stringify(seg2.rules[0].rules[0].conditions.map((c) => [c.property, c.operator, c.value])));
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
