// Proxa job finder. Pure JS (no DOM), shared by the web app, the extension and Node tests.
// Sources: Greenhouse / Lever / Ashby company boards and the SimplifyJobs new-grad list (public JSON, CORS open),
// and LinkedIn's public job search feed (HTML fragments, parsed with regex). Indeed and Google Jobs are read
// in browser tabs by the extension (see background.js); their cards are normalized with normalize() below.

export const DEFAULTS = {
  keywords: 'software engineer',
  location: 'United States',
  roles: 'software engineer, software developer, full stack, fullstack, backend, back end, frontend, front end, web developer, application developer, platform engineer, associate engineer, junior engineer, software development engineer, swe',
  exclude: 'senior, sr., staff, principal, lead, manager, director, head of, architect, vice president, vp, intern, internship, co-op, apprentice, machine learning, ml engineer, data engineer, data scientist, data analyst, research scientist, quality, qa, sdet, test engineer, test automation, solutions engineer, sales engineer, support engineer, field engineer, firmware, embedded, hardware, mechanical, electrical, civil, nurse, technician, recruiter',
  skipCompanies: 'Epic, Palantir',
  hours: 72,
  maxYears: 3,
  usOnly: true,
  skipDefense: true,
  sources: { boards: true, simplify: true, linkedin: true, indeed: true, google: true },
  boards: 'greenhouse:airbnb, greenhouse:stripe, greenhouse:databricks, greenhouse:datadog, greenhouse:cloudflare, greenhouse:coinbase, greenhouse:discord, greenhouse:dropbox, greenhouse:figma, greenhouse:gitlab, greenhouse:instacart, greenhouse:lyft, greenhouse:pinterest, greenhouse:reddit, greenhouse:robinhood, greenhouse:twilio, greenhouse:verkada, greenhouse:rubrik, greenhouse:asana, greenhouse:brex, greenhouse:carta, greenhouse:chime, greenhouse:duolingo, greenhouse:elastic, greenhouse:mongodb, greenhouse:okta, greenhouse:squarespace, greenhouse:samsara, greenhouse:gusto, greenhouse:affirm, greenhouse:vercel, greenhouse:anthropic, greenhouse:scaleai, greenhouse:liftoff, greenhouse:flexport, greenhouse:fivetran, lever:wealthfront, lever:zoox, greenhouse:toast, greenhouse:klaviyo, greenhouse:doordashusa, greenhouse:nuro, greenhouse:mercury, greenhouse:pagerduty, greenhouse:zscaler, ashby:ramp, ashby:notion, ashby:openai, ashby:linear, ashby:sierra, ashby:benchling, ashby:plaid, ashby:webflow, ashby:vanta, ashby:posthog, ashby:secureframe, ashby:spruceid, ashby:parallel, ashby:cohere, ashby:snowflake, ashby:supabase',
};

const DEFENSE = ["aerojet", "aerospace corporation", "aeroviroment", "aerovironment", "amentum", "anduril", "apex space", "applied intuition federal", "applied physics laboratory", "bae systems", "bespoke technologies", "blue origin", "boeing", "booz allen", "bwx technologies", "caci", "charles stark draper", "cna", "cobham", "collins aerospace", "cubic", "curtiss-wright", "dcs corp", "department of defense", "dlh", "draper", "eagle eye", "epirus", "federal reserve", "firefly aerospace", "frequentis", "gdit", "general atomics", "general dynamics", "grvty", "hadrian", "honeywell aerospace", "honeywell federal", "huntington ingalls", "ida", "impulse space", "institute for defense analyses", "intuitive research", "jacobs", "jet propulsion laboratory", "johns hopkins applied physics", "kbr", "kratos", "l3", "l3harris", "lawrence livermore", "leidos", "lincoln laboratory", "lockheed", "lockheed martin", "los alamos", "m9 solutions", "mantech", "maxar", "mercury systems", "mit lincoln", "mit lincoln laboratory", "mitre", "mitretek", "nasa jpl", "naval nuclear laboratory", "nga", "noblis", "northrop", "northrop grumman", "oak ridge", "palantir", "palladyne", "parsons", "peraton", "planet federal", "pratt & whitney", "pratt and whitney", "raytheon", "relativity space", "riverside research", "rocket lab", "rtx", "saic", "sandia", "saronic", "shield ai", "sierra nevada", "sierra space", "sigma defense", "smx", "space dynamics laboratory", "spacex", "sparksoft", "sri international federal", "stoke space", "str", "textron", "the aerospace corporation", "true anomaly", "two six", "ultra electronics", "ursa major", "us air force", "us army", "us navy", "vannevar", "vantor", "varda", "vectrus", "viasat", "viasat government"];
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const DEFENSE_RE = new RegExp('(?<![a-z0-9])(' + [...DEFENSE].sort((a, b) => b.length - a.length).map(esc).join('|') + ')(?![a-z0-9])', 'i');
const NON_US = /\b(canada|toronto|vancouver|montreal|ontario|british columbia|india|bangalore|bengaluru|hyderabad|pune|mumbai|gurgaon|chennai|noida|united kingdom|\buk\b|london|ireland|dublin|germany|berlin|munich|france|paris|spain|madrid|barcelona|netherlands|amsterdam|poland|warsaw|krakow|israel|tel aviv|singapore|australia|sydney|melbourne|japan|tokyo|china|beijing|shanghai|brazil|sao paulo|mexico|argentina|colombia|emea|apac|latam|europe|asia|philippines|vietnam|ukraine|romania|portugal|sweden|stockholm|switzerland|zurich|czech|prague|hungary|budapest|turkey|egypt|nigeria|kenya|south africa|dubai|uae|korea|seoul|taiwan|denmark|norway|finland|belgium|austria|italy|milan)\b/i;
const US_HINT = /\b(united states|usa|u\.s\.|us-remote|remote[ -]?(?:\(|-|,)?\s*us\b|AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|new york|san francisco|seattle|boston|austin|chicago|los angeles|denver|atlanta)\b/;
const CLEARANCE_RE = /(security clearance|clearance (?:is |will be )?(?:required|needed)|active (?:secret|top secret|ts)\b|\bts\/sci\b|top secret|\bsecret clearance\b|public trust|polygraph|\bdod\b.{0,30}clearance|ability to obtain (?:a |an )?(?:u\.?s\.? )?(?:government |security )?clearance|eligib\w+ (?:to obtain|for) (?:a |an )?(?:security )?clearance|\bsci eligib)/i;
const CITIZEN_RE = /(u\.?s\.? citizen(?:ship|s)?(?: (?:is |are )?(?:required|only|needed))?|citizenship (?:is |will be )?(?:required|needed)|must be (?:a )?(?:u\.?s\.? )?citizen|\bu\.?s\.? persons?\b|\bitar\b|export[- ]control|(?:green card|permanent resident)s? (?:holder )?(?:or|and) (?:u\.?s\.? )?citizens?|citizens? or (?:lawful )?permanent residents?)/i;
const EEO = /(discriminat|regardless of|protected (?:class|status)|equal opportunity|national origin|without regard)/i;
const STAFFING_RE = /(\bour client\b|on behalf of (?:our|a) client|\bstaffing\b|recruiting (?:firm|agency)|recruitment (?:firm|agency)|third[- ]party recruit|\bc2c\b|corp[- ]to[- ]corp|\bw2 contract|contract[- ]to[- ]hire|\bour direct client\b)/i;
const NO_SPONSOR = /(unable to sponsor|not (?:able to )?(?:provide |offer )?sponsor|no (?:visa )?sponsorship|without (?:the )?need (?:for|of) (?:visa )?sponsorship|sponsorship (?:is )?not (?:available|offered|provided))/i;
const YEARS_RE = /(\d{1,2})\s*\+?\s*(?:-|to|–)?\s*(\d{1,2})?\s*\+?\s*years?(?:['’]s)?(?:\s+of)?(?:\s+(?:relevant|related|professional|hands[- ]on|industry|work|full[- ]time|software|engineering|development|programming|backend|experience))*\s*(?:of\s+)?(?:experience|exp\b)/gi;

const list = s => String(s || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
const wordRe = w => new RegExp('(?<![a-z0-9])' + esc(w) + '(?![a-z0-9])', 'i');
export const stripHtml = h => String(h || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&amp;/g, '&')
  .replace(/<\s*(br|\/p|\/li|\/div|\/h\d)\s*\/?>/gi, '\n').replace(/<li[^>]*>/gi, '\n- ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*\n+/g, '\n\n').trim();
const pretty = t => t.replace(/[-_]/g, ' ').replace(/\d+$/, '').replace(/\b\w/g, c => c.toUpperCase()).trim();

export const dedupeKey = j => [j.company, j.title, (j.location || '').split(/[;,]/)[0]].map(s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()).join('|');
function dedupe(jobs) { const seen = new Set(); return jobs.filter(j => { const k = dedupeKey(j); if (seen.has(k)) return false; seen.add(k); return true; }); }

export function makeOpts(o = {}) {
  const x = { ...DEFAULTS, ...o, sources: { ...DEFAULTS.sources, ...(o.sources || {}) } };
  return { ...x, _roles: list(x.roles), _exclude: list(x.exclude).map(wordRe), _skip: list(x.skipCompanies) };
}

// Title, company, location and age checks. Returns '' when the job passes, otherwise the reason.
export function quickReject(j, o) {
  const t = (j.title || '').toLowerCase();
  if (o._roles.length && !o._roles.some(r => t.includes(r))) return 'role';
  if (o._exclude.some(re => re.test(t))) return 'excluded word';
  const co = (j.company || '').toLowerCase();
  if (o._skip.some(s => co === s || co.startsWith(s + ' '))) return 'skipped company';
  if (o.skipDefense && DEFENSE_RE.test(co)) return 'defense employer';
  if (o.usOnly && j.location && NON_US.test(j.location) && !US_HINT.test(j.location)) return 'outside US';
  if (o.hours && j.posted && Date.now() - j.posted > o.hours * 3600e3) return 'too old';
  if (o.hours && !j.posted && j.source !== 'google') return 'no date';
  return '';
}

// Reads the description. Hard problems drop the job; soft ones become flags.
export function screen(j, o) {
  const d = j.description || '';
  const flags = [];
  if (d) {
    if (CLEARANCE_RE.test(d)) return { drop: 'needs security clearance' };
    const cm = d.match(CITIZEN_RE);
    if (cm) { const at = d.indexOf(cm[0]); if (!EEO.test(d.slice(Math.max(0, at - 120), at + 120))) return { drop: 'US citizenship required' }; }
    let minYears = 0;
    for (const m of d.matchAll(YEARS_RE)) { const n = Number(m[1]); if (n > 0 && n < 20) minYears = minYears ? Math.min(minYears, n) : n; }
    if (minYears && o.maxYears && minYears > o.maxYears) return { drop: `asks ${minYears}+ years` };
    if (minYears) flags.push(`${minYears}+ yrs`);
    if (STAFFING_RE.test(d)) flags.push('Agency');
    if (NO_SPONSOR.test(d)) flags.push('No sponsorship');
  }
  if (j.sponsorship && /citizen/i.test(j.sponsorship)) return { drop: 'US citizenship required' };
  if (j.sponsorship && /does not offer/i.test(j.sponsorship)) flags.push('No sponsorship');
  if (/remote/i.test(j.location || '')) flags.push('Remote');
  return { flags };
}

async function getJSON(url, fetchImpl) { const r = await fetchImpl(url); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json(); }
async function pool(items, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch (e) { out[k] = { error: e.message }; } } })); return out; }

const FETCHERS = {
  async greenhouse(token, f) {
    const d = await getJSON(`https://boards-api.greenhouse.io/v1/boards/${token}/jobs`, f);
    return (d.jobs || []).map(x => ({ source: 'boards', board: 'greenhouse', token, nid: x.id, id: `gh:${token}:${x.id}`, title: x.title, company: x.company_name || pretty(token), location: x.location?.name || '', url: x.absolute_url, posted: Date.parse(x.first_published || x.updated_at) || 0 }));
  },
  async lever(token, f) {
    const d = await getJSON(`https://api.lever.co/v0/postings/${token}?mode=json`, f);
    return (Array.isArray(d) ? d : []).map(x => ({ source: 'boards', board: 'lever', token, id: `lv:${token}:${x.id}`, title: x.text, company: pretty(token), location: x.categories?.location || '', url: x.hostedUrl, posted: x.createdAt || 0, description: [x.descriptionPlain, ...(x.lists || []).map(l => `${l.text}\n${stripHtml(l.content)}`), x.additionalPlain].filter(Boolean).join('\n\n') }));
  },
  async ashby(token, f) {
    const d = await getJSON(`https://api.ashbyhq.com/posting-api/job-board/${token}`, f);
    return (d.jobs || []).filter(x => x.isListed !== false).map(x => ({ source: 'boards', board: 'ashby', token, id: `ab:${token}:${x.id}`, title: x.title, company: pretty(token), location: [x.location, ...(x.secondaryLocations || []).map(s => s.location)].filter(Boolean).join('; '), url: x.jobUrl, posted: Date.parse(x.publishedAt) || 0, description: x.descriptionPlain || stripHtml(x.descriptionHtml) }));
  },
};

export async function greenhouseDetail(j, f = fetch) {
  const d = await getJSON(`https://boards-api.greenhouse.io/v1/boards/${j.token}/jobs/${j.nid}`, f);
  return stripHtml(d.content || '');
}

// Company boards + Simplify. progress(msg) is optional.
export async function searchBoards(opts, progress = () => {}, f = (...a) => fetch(...a)) {
  const o = makeOpts(opts); const stats = { boards: 0, failed: 0, seen: 0, kept: 0, dropped: {} };
  const drop = r => { stats.dropped[r] = (stats.dropped[r] || 0) + 1; };
  let all = [];
  if (o.sources.boards !== false) {
    const boards = list(o.boards).map(b => b.split(':')).filter(([k, t]) => FETCHERS[k] && t);
    progress(`Reading ${boards.length} company boards`);
    const res = await pool(boards, 8, ([k, t]) => FETCHERS[k](t, f));
    for (const r of res) { if (Array.isArray(r)) { stats.boards++; all.push(...r); } else stats.failed++; }
  }
  if (o.sources.simplify) {
    progress('Reading the SimplifyJobs new-grad list');
    try {
      const a = await getJSON('https://raw.githubusercontent.com/SimplifyJobs/New-Grad-Positions/dev/.github/scripts/listings.json', f);
      all.push(...a.filter(x => x.active && x.is_visible).map(x => ({ source: 'simplify', id: `sj:${x.id}`, title: x.title, company: x.company_name, location: (x.locations || []).join('; '), url: x.url, posted: (x.date_posted || 0) * 1000, sponsorship: x.sponsorship })));
    } catch { stats.failed++; }
  }
  stats.seen = all.length;
  const keep = [];
  for (const j of all) { const r = quickReject(j, o); if (r) drop(r); else keep.push(j); }
  keep.sort((a, b) => b.posted - a.posted);
  const top = dedupe(keep).slice(0, 80);
  const gh = top.filter(j => j.board === 'greenhouse');
  if (gh.length) { progress(`Screening ${gh.length} job descriptions`); await pool(gh, 8, async j => { j.description = await greenhouseDetail(j, f); }); }
  const out = [];
  for (const j of top) { const s = screen(j, o); if (s.drop) { drop(s.drop); continue; } j.flags = s.flags; out.push(j); }
  stats.kept = out.length;
  return { jobs: out, stats };
}

// ---------- LinkedIn public job feed ----------
const decode = s => stripHtml(s).replace(/\s+/g, ' ').trim();
export function parseLinkedInCards(html) {
  const out = [];
  for (const li of html.split(/<li[\s>]/).slice(1)) {
    const id = (li.match(/urn:li:jobPosting:(\d+)/) || [])[1]; if (!id) continue;
    const title = decode((li.match(/base-search-card__title[^>]*>([\s\S]*?)<\/h3>/) || [])[1] || '');
    const company = decode((li.match(/base-search-card__subtitle[^>]*>([\s\S]*?)<\/h4>/) || [])[1] || '');
    const location = decode((li.match(/job-search-card__location[^>]*>([\s\S]*?)<\/span>/) || [])[1] || '');
    const dt = (li.match(/<time[^>]*datetime="([^"]+)"/) || [])[1];
    const ago = decode((li.match(/<time[^>]*>([\s\S]*?)<\/time>/) || [])[1] || '');
    out.push({ source: 'linkedin', id: `li:${id}`, nid: id, title, company, location, url: `https://www.linkedin.com/jobs/view/${id}/`, posted: agoToMs(ago) || (dt ? Date.parse(dt + 'T12:00:00') : 0) });
  }
  return out;
}
export function agoToMs(s) {
  s = String(s || '').toLowerCase(); if (!s) return 0;
  if (/just|today|now|new\b/.test(s)) return Date.now();
  const m = s.match(/(\d+)\+?\s*(minute|min|hour|hr|day|week|month)/); if (!m) return 0;
  const n = Number(m[1]); const u = { minute: 6e4, min: 6e4, hour: 36e5, hr: 36e5, day: 864e5, week: 6048e5, month: 2592e6 }[m[2]];
  return Date.now() - n * u;
}
export async function searchLinkedIn(opts, pages = 3, progress = () => {}, f = (...a) => fetch(...a)) {
  const o = makeOpts(opts); const all = []; const secs = Math.round((o.hours || 72) * 3600);
  for (let p = 0; p < pages; p++) {
    progress(`LinkedIn page ${p + 1} of ${pages}`);
    const url = `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?keywords=${encodeURIComponent(o.keywords)}&location=${encodeURIComponent(o.location)}&f_TPR=r${secs}&sortBy=DD&start=${p * 10}`;
    let r = await f(url);
    if (r.status === 429) { progress('LinkedIn asked to slow down, waiting'); await new Promise(res => setTimeout(res, 6000)); r = await f(url); }
    if (r.status === 429) { if (all.length) break; throw new Error('LinkedIn is rate limiting right now. Try again in a few minutes.'); }
    if (!r.ok) break;
    const cards = parseLinkedInCards(await r.text()); if (!cards.length) break; all.push(...cards);
    await new Promise(res => setTimeout(res, 1200 + Math.random() * 800));
  }
  return all;
}
export async function linkedInDetail(id, f = (...a) => fetch(...a)) {
  const r = await f(`https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${id}`); if (!r.ok) throw new Error(`LinkedIn ${r.status}`);
  const h = await r.text();
  const m = h.match(/show-more-less-html__markup[^>]*>([\s\S]*?)<\/div>/);
  return m ? stripHtml(m[1]) : '';
}

// Filter + screen jobs from any platform (cards already normalized). Descriptions are read later, when added.
export function filterPlatform(jobs, opts) {
  const o = makeOpts(opts); const stats = { seen: jobs.length, kept: 0, dropped: {} }; const out = [];
  for (const j of dedupe(jobs)) { const r = quickReject(j, o); if (r) { stats.dropped[r] = (stats.dropped[r] || 0) + 1; continue; } const s = screen(j, o); if (s.drop) { stats.dropped[s.drop] = (stats.dropped[s.drop] || 0) + 1; continue; } j.flags = s.flags; out.push(j); }
  stats.kept = out.length; return { jobs: out, stats };
}
