// C6c (docs/CONTRACT.md): fills one application form in the current tab, only when the user clicks Fill in the
// Proxa side panel. It sets empty contact fields and attaches the approved resume file, then stops: it never clicks,
// submits or presses keys. The user reads the form and presses the site's own button. Injected by sidepanel.js.
(() => {
  const TEXT = new Set(['', 'text', 'email', 'tel', 'url', 'search']);
  // Fields about someone else, or answers only the user can give. ponytail: a word list over labels; a site that
  // labels a field in another language or only with an image is left alone (filled by the user).
  const NEVER = /refer|recruit|hear about|how did you|emergency|reference|manager|supervisor|cover|preferred|pronoun|company|employer|org\b|school|university|college/;
  const AUTO = { 'given-name': 'firstName', 'family-name': 'lastName', name: 'fullName', email: 'email', tel: 'phone' };

  function classify(d) {
    const type = String(d.type || '').toLowerCase();
    const words = [d.label, d.name, d.id, d.placeholder].filter(Boolean).join(' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-[\]()/:.]+/g, ' ').toLowerCase();
    if (NEVER.test(words)) return null;
    if (type === 'file') return /resume|\bcv\b|curriculum/.test(words) ? 'resume' : null;
    if (d.tag === 'textarea' || d.tag === 'select' || !TEXT.has(type)) return null;
    const auto = AUTO[String(d.autocomplete || '').toLowerCase()];
    if (auto) return auto;
    if (/linked ?in/.test(words)) return 'linkedin';
    if (/git ?hub/.test(words)) return 'github';
    if (/\b(first|given) ?name\b/.test(words)) return 'firstName';
    if (/\b(last|family) ?name\b|\bsurname\b/.test(words)) return 'lastName';
    if (/\be ?mail\b/.test(words) || type === 'email') return 'email';
    if (/\b(phone|mobile|tel)\b/.test(words) || type === 'tel') return 'phone';
    if (/\b(website|portfolio|blog)\b|personal (site|url)/.test(words)) return 'website';
    if (/\b(location|city)\b/.test(words)) return 'location';
    if (/\bname\b/.test(words)) return 'fullName';
    return null;
  }

  // Which fields to set: empty ones only, and one resume file at most (none if a resume is already attached).
  function plan(descs, rec) {
    const steps = []; let resumeDone = false;
    descs.forEach((d, i) => {
      const key = classify(d);
      if (!key) return;
      if (key === 'resume') {
        if (d.hasFile) resumeDone = true;
        else if (!resumeDone && rec.pdf?.base64) { resumeDone = true; steps.push({ i, key }); }
        return;
      }
      const value = rec.fields?.[key];
      if (value && !String(d.value ?? '').trim()) steps.push({ i, key, value });
    });
    return steps;
  }

  const labelOf = el => {
    const byFor = [...(el.labels || [])].map(l => l.innerText).join(' ');
    const byAria = el.getAttribute('aria-label') || (el.getAttribute('aria-labelledby') || '').split(/\s+/).map(id => document.getElementById(id)?.innerText || '').join(' ');
    const around = el.closest('label, fieldset, [class*="field"], [class*="question"]')?.querySelector('label, legend')?.innerText || '';
    return (byFor || byAria || around).trim().slice(0, 200);
  };
  const describe = el => ({ tag: el.tagName.toLowerCase(), type: el.type, name: el.name, id: el.id, autocomplete: el.getAttribute('autocomplete'),
    placeholder: el.placeholder, label: labelOf(el), value: el.type === 'file' ? '' : el.value, hasFile: el.type === 'file' && el.files?.length > 0 });

  // Sets a value the way typing would, so React and other frameworks see it (the native setter, then input and change).
  function setValue(el, value) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function attach(el, pdf) {
    const bytes = Uint8Array.from(atob(pdf.base64), c => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], pdf.name || 'resume.pdf', { type: 'application/pdf' }));
    el.files = dt.files;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function fill(rec) {
    const els = [...document.querySelectorAll('input, textarea, select')].filter(el => el.type !== 'hidden' && !el.disabled && !el.readOnly);
    const steps = plan(els.map(describe), rec);
    const filled = [];
    for (const s of steps) {
      const el = els[s.i];
      if (s.key === 'resume') attach(el, rec.pdf); else setValue(el, s.value);
      const mark = el.type === 'file' ? el.closest('label, fieldset, [class*="field"]') || el : el;
      mark.style.outline = '2px solid #ee5a3b'; mark.style.outlineOffset = '2px';
      filled.push(s.key);
    }
    // Required fields still empty, counting a radio group once (it is answered when any of its options is checked).
    const answered = el => el.type === 'file' ? el.files?.length > 0 : el.type === 'checkbox' ? el.checked
      : el.type === 'radio' ? !!el.form?.querySelector(`input[type="radio"][name="${CSS.escape(el.name)}"]:checked`) || el.checked : !!String(el.value).trim();
    const left = new Set(els.filter(el => (el.required || el.getAttribute('aria-required') === 'true') && !answered(el)).map((el, i) => el.type === 'radio' ? `r:${el.name}` : i)).size;
    return { filled, left, url: location.href };
  }

  // The tab must show the form of the job the resume was approved for (side panel check before filling).
  const HOSTS = new Set(['job-boards.greenhouse.io', 'jobs.lever.co', 'jobs.ashbyhq.com']);
  const formKey = u => {
    const x = new URL(u), host = x.hostname === 'boards.greenhouse.io' ? 'job-boards.greenhouse.io' : x.hostname;
    if (x.protocol !== 'https:' || !HOSTS.has(host)) throw new Error('not a supported form');
    return host + x.pathname.replace(/\/(apply|application)\/?$/, '').replace(/\/+$/, '');
  };
  const sameForm = (tabUrl, formUrl) => { try { return formKey(tabUrl) === formKey(formUrl); } catch { return false; } };

  Object.assign(globalThis, { proxaClassify: classify, proxaPlan: plan, proxaFill: fill, proxaSameForm: sameForm });
})();
