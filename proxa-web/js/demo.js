// Sample data so visitors can explore Proxa before setting anything up.
import * as db from './db.js';
import { checks } from './pipeline.js';

const profile = {
  name: 'Alex Rivera', email: 'alex.rivera@example.com', phone: '(617) 555-0142', location: 'Boston, MA', links: 'linkedin.com/in/alexrivera, github.com/alexrivera',
  summary: '',
  experience: 'Acme Logistics | Software Engineer | Jan 2024 - Present | Boston, MA\n- Built REST APIs in Python (FastAPI) serving 40k daily requests\n- Moved nightly batch jobs to AWS Lambda, cutting run time from 3 hours to 40 minutes\n- Tuned PostgreSQL queries and indexes, p95 latency down 35%\n- Raised pytest coverage from 45% to 80%\n- Set up GitHub Actions CI with Docker builds\n\nBrightPath Health | Software Engineering Intern | May 2023 - Aug 2023 | Remote\n- Built a React dashboard for clinic scheduling used by 12 clinics\n- Wrote Node.js endpoints and Jest tests',
  education: 'Northeastern University | MS Computer Science | May 2024 | Boston, MA\nUniversity of Massachusetts | BS Computer Science | May 2022',
  projects: 'ShipTrack | React, Node.js, MongoDB, WebSockets | github.com/alexrivera/shiptrack\n- Real-time package tracker used by 200 beta users\n\nQueryLens | Python, PostgreSQL, Streamlit | github.com/alexrivera/querylens\n- Explains slow SQL queries from EXPLAIN plans',
  answers: 'Authorized to work in the US: Yes\nRequire sponsorship: No\nEarliest start: 2 weeks after offer',
  bannedWords: 'spearheaded, leveraged, utilized, synergized, robust, seamless',
  rules: 'No em dashes or en dashes.\nEvery bullet must be truthful and defensible in an interview.\nNever invent employers, dates, degrees or metrics.',
};

const resume = (role, extra) => `<h1>Alex Rivera</h1>
<p class="contact">Boston, MA | alex.rivera@example.com | (617) 555-0142 | linkedin.com/in/alexrivera | github.com/alexrivera</p>
<h2>Experience</h2>
<p><b>Software Engineer</b>, Acme Logistics, Boston, MA | Jan 2024 - Present</p>
<ul>
<li>Built <b>REST APIs</b> in <b>Python</b> with <b>FastAPI</b> serving <b>40k daily requests</b> for shipment tracking and billing</li>
<li>Moved nightly batch jobs to <b>AWS Lambda</b>, cutting run time from <b>3 hours to 40 minutes</b></li>
<li>Tuned <b>PostgreSQL</b> queries and indexes, lowering p95 latency by <b>35%</b></li>
<li>Raised <b>pytest</b> coverage from 45% to <b>80%</b> across core services</li>
<li>Set up <b>GitHub Actions</b> CI with <b>Docker</b> builds for every pull request</li>
</ul>
<p><b>Software Engineering Intern</b>, BrightPath Health, Remote | May 2023 - Aug 2023</p>
<ul>
<li>Built a <b>React</b> dashboard for clinic scheduling used by <b>12 clinics</b></li>
<li>Wrote <b>Node.js</b> endpoints with <b>Jest</b> tests</li>
</ul>
<h2>Projects</h2>
<h3>ShipTrack | React, Node.js, MongoDB | github.com/alexrivera/shiptrack</h3>
<ul><li>Real-time package tracker over <b>WebSockets</b> used by 200 beta users</li></ul>
<h3>QueryLens | Python, PostgreSQL, Streamlit | github.com/alexrivera/querylens</h3>
<ul><li>Explains slow SQL queries from EXPLAIN plans${extra}</li></ul>
<h2>Education</h2>
<p><b>MS Computer Science</b>, Northeastern University, Boston, MA | May 2024</p>
<p>BS Computer Science, University of Massachusetts | May 2022</p>
<h2>Skills</h2>
<p>Python, FastAPI, Node.js, React, PostgreSQL, MongoDB, AWS Lambda, Docker, GitHub Actions, pytest, Jest</p>`;

const crit = (score, summary, fixes) => {
  const max = [20, 15, 20, 15, 10, 10, 10]; const areas = ['Keyword match', 'Relevance', 'Truthfulness', 'Impact and metrics', 'Clarity', 'ATS format', 'Rule compliance'];
  let left = 100 - score; const table = areas.map((a, i) => { const off = Math.min(left, Math.ceil((100 - score) / 4)); const s = max[i] - (i % 2 === 0 ? off : 0); if (i % 2 === 0) left -= off; return { area: a, score: s, max: max[i] }; });
  const sum = table.reduce((a, t) => a + t.score, 0); table[0].score += score - sum;
  return { score, table, fixes, summary };
};

const JD = (co, role, body) => `${role} at ${co}\n\nAbout the role\n${body}\n\nWhat you will do\n- Design and build backend services and APIs\n- Write tests and take part in code review\n- Work with product and data teams to ship features\n\nWhat we are looking for\n- 1 to 3 years of professional software experience\n- Python or Node.js, SQL, and a cloud platform such as AWS\n- Clear written communication`;

export async function loadDemo() {
  await db.kvSet('profile', profile);
  const now = Date.now(), d = 86400000;
  const mk = (company, title, status, ageDays, score, body) => {
    const j = { id: 'demo-' + company.toLowerCase(), company, title, status, added: now - ageDays * d, url: '', jd: JD(company, title, body) };
    if (score) {
      const html = resume(title, '');
      j.result = { html, v1: html, critique: crit(score, `Strong match on ${title.includes('Data') ? 'SQL and pipelines' : 'Python APIs and AWS'}. Bullets are specific and every metric traces to the profile.`, ['Moved the FastAPI bullet first because the role leads with API design: `Built REST APIs in Python with FastAPI serving 40k daily requests`', 'Added the AWS Lambda migration result to match "cloud platform such as AWS"', 'Cut the summary line to make room for the PostgreSQL tuning bullet', 'Reduced bold to the keywords the job description repeats']), checks: checks(html, profile), built: now - (ageDays - 0.1) * d };
    }
    return j;
  };
  const jobs = [
    mk('Globex', 'Backend Engineer (Python)', 'Resume ready', 0.2, 92, 'Globex builds logistics software for mid-size retailers.'),
    mk('Umbrella', 'Data Engineer I', 'Resume ready', 1, 88, 'Umbrella runs analytics for healthcare providers.'),
    mk('Northwind', 'Platform Engineer', 'Queued', 0.05, 0, 'Northwind builds internal developer platforms.'),
    mk('Initech', 'Software Engineer I', 'Queued', 0.5, 0, 'Initech makes payroll software.'),
    mk('Hooli', 'API Developer', 'Applied', 4, 90, 'Hooli builds search and cloud products.'),
    mk('Stark', 'Full Stack Engineer', 'Applied', 6, 81, 'Stark builds tools for manufacturing teams.'),
    mk('Acme', 'Software Engineer', 'Interview', 9, 94, 'Acme builds e-commerce infrastructure.'),
    mk('Wayne', 'Cloud Engineer', 'Approved', 2, 86, 'Wayne runs cloud infrastructure for media companies.'),
    mk('Soylent', 'Junior Backend Developer', 'Rejected', 14, 77, 'Soylent builds food supply software.'),
  ];
  for (const j of jobs) await db.jobPut(j);
}
