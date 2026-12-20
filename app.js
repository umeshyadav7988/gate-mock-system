// GATE CS mock — static, no build step. Papers live in papers/<id>/paper.json (made by tools/build_papers.py).
(() => {
const NAMES = {GA:'General Aptitude',EM:'Engineering Maths',DM:'Discrete Maths',DL:'Digital Logic',COA:'Computer Organization',
  PDS:'Programming & DS',ALGO:'Algorithms',TOC:'Theory of Computation',CD:'Compiler Design',OS:'Operating Systems',
  DBMS:'Databases',CN:'Computer Networks',OTHER:'Other / unsorted'};
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = x => (Math.round(x * 100) / 100).toFixed(2).replace(/\.00$/, '');
const frac = m => m === 1 ? '⅓' : '⅔';
const has = v => v != null && (Array.isArray(v) ? v.length > 0 : String(v).trim() !== '');
const store = {
  get(k, d = null) { try { const v = localStorage.getItem('gm:' + k); return v ? JSON.parse(v) : d } catch (e) { return d } },
  set(k, v) { try { localStorage.setItem('gm:' + k, JSON.stringify(v)) } catch (e) {} },
  del(k) { try { localStorage.removeItem('gm:' + k) } catch (e) {} }
};
const cache = {};
async function getJSON(url) {
  if (!cache[url]) cache[url] = fetch(url).then(r => { if (!r.ok) throw new Error(r.status + ' ' + url); return r.json() });
  return cache[url];
}
const view = $('view');
let tick = null;
function chrome(title, exam) {
  $('htitle').textContent = title || '';
  $('clock').hidden = !exam; $('calcBtn').hidden = !exam;
  if (!exam) { $('calc').hidden = true; clearInterval(tick) }
}

/* ---------------- scoring ---------------- */
function grade(q, a) {
  if (q.k === undefined && !q.mta) return {r: has(a) ? 'na' : 'sk', m: 0};
  if (q.mta) return {r: 'ok', m: q.m};
  if (!has(a)) return {r: 'sk', m: 0};
  if (q.t === 'MCQ') return q.k.includes(a) ? {r: 'ok', m: q.m} : {r: 'no', m: -q.m / 3};
  if (q.t === 'MSQ') return [...a].sort().join() === [...q.k].sort().join() ? {r: 'ok', m: q.m} : {r: 'no', m: 0};
  const v = parseFloat(a);
  return (!isNaN(v) && v >= q.k[0] - 1e-9 && v <= q.k[1] + 1e-9) ? {r: 'ok', m: q.m} : {r: 'no', m: 0};
}
const showKey = q => q.mta ? 'Marks to all' : q.k == null ? '—' : q.t === 'NAT' ? (q.k[0] === q.k[1] ? String(q.k[0]) : `${q.k[0]} to ${q.k[1]}`) : q.k.join(', ');
const showAns = a => has(a) ? (Array.isArray(a) ? a.join(', ') : String(a)) : 'Not answered';

/* ---------------- answer widget (shared by exam and practice) ---------------- */
function answerWidget(box, q, value, onChange) {
  if (q.t === 'NAT') {
    box.innerHTML = `<input class="nat" inputmode="decimal" autocomplete="off" placeholder="Your answer" aria-label="Numerical answer"><div class="pad">${['7','8','9','⌫','4','5','6','−','1','2','3','.','0','Clr','←','→'].map(x => `<button type="button" data-k="${x}">${x}</button>`).join('')}</div><span class="hint">Numerical answer</span>`;
    const inp = box.querySelector('.nat'); inp.value = value ?? '';
    inp.oninput = () => { inp.value = inp.value.replace(/[^0-9.\-]/g, ''); onChange(inp.value) };
    box.querySelectorAll('.pad button').forEach(b => b.onclick = () => {
      let v = inp.value, x = b.dataset.k, p = inp.selectionStart ?? v.length;
      if (x === '⌫') { v = v.slice(0, Math.max(p - 1, 0)) + v.slice(p); p = Math.max(p - 1, 0) }
      else if (x === 'Clr') { v = ''; p = 0 }
      else if (x === '←') p = Math.max(p - 1, 0);
      else if (x === '→') p = Math.min(p + 1, v.length);
      else { v = v.slice(0, p) + (x === '−' ? '-' : x) + v.slice(p); p++ }
      inp.value = v; onChange(v); inp.focus(); inp.setSelectionRange(p, p);
    });
  } else {
    const multi = q.t === 'MSQ', sel = value ? (Array.isArray(value) ? value : [value]) : [];
    const name = 'o' + Math.random().toString(36).slice(2);
    box.innerHTML = ['A','B','C','D'].map(o => `<label class="opt${sel.includes(o) ? ' sel' : ''}"><input type="${multi ? 'checkbox' : 'radio'}" name="${name}" value="${o}"${sel.includes(o) ? ' checked' : ''}> (${o})</label>`).join('') + `<span class="hint">${multi ? 'One or more options' : 'One option'}</span>`;
    box.querySelectorAll('input').forEach(i => i.onchange = () => {
      const v = [...box.querySelectorAll('input:checked')].map(x => x.value);
      box.querySelectorAll('label.opt').forEach(l => l.classList.toggle('sel', l.querySelector('input').checked));
      onChange(multi ? v : (v[0] ?? null));
    });
  }
}

/* ---------------- home ---------------- */
async function home() {
  chrome('', false);
  view.innerHTML = `<div class="wrap gut"><p class="note">Loading papers…</p></div>`;
  let idx = [];
  try { idx = await getJSON('papers/index.json') } catch (e) {}
  const by = {};
  idx.forEach(p => (by[p.year] = by[p.year] || []).push(p));
  const card = p => {
    const st = store.get('exam:' + p.id), h = store.get('hist:' + p.id, []), last = h[h.length - 1];
    const live = st && !st.done && st.end > Date.now();
    return `<div class="pc"><h3>${esc(p.title)}</h3>
      <div class="meta">${p.count} questions · ${p.total} marks · ${p.minutes} min${p.scored ? '' : ' · no answer key'}</div>
      ${last ? `<div class="last">Last score <b>${fmt(last.score)}</b> / ${last.total} <span class="note">(${esc(last.date)}, ${h.length} attempt${h.length > 1 ? 's' : ''})</span></div>` : ''}
      <div class="acts"><a href="#/exam/${encodeURIComponent(p.id)}"><button class="pri">${live ? 'Resume' : last ? 'Take again' : 'Start'}</button></a>
      ${last ? `<a href="#/result/${encodeURIComponent(p.id)}"><button>Last result</button></a>` : ''}</div></div>`;
  };
  // subject counts across all papers
  let subjCounts = {};
  try {
    const all = await Promise.all(idx.map(p => getJSON(`papers/${p.id}/paper.json`)));
    all.forEach(p => p.questions.forEach(q => subjCounts[q.subj] = (subjCounts[q.subj] || 0) + 1));
  } catch (e) {}
  view.innerHTML = `<div class="wrap gut">
    <h2 class="big">GATE CS previous-year papers</h2>
    <p class="lead">Every paper runs as a 3-hour mock in an exam-style console, scored with the official answer key and negative marking. Or practise one subject at a time across all years.</p>
    ${idx.length ? '' : `<div class="empty"><b>No papers yet.</b> Run <code>python tools/build_papers.py</code>, or push to GitHub and let the workflow build them.</div>`}
    ${Object.keys(subjCounts).length ? `<h2 class="sec">Practise by subject</h2><p class="note">Questions from every paper, checked one at a time. Subjects are auto-detected, so a few may be misfiled.</p>
    <div class="chips">${Object.keys(NAMES).filter(s => subjCounts[s]).map(s => `<a href="#/practice/${s}">${NAMES[s]} <span>${subjCounts[s]}</span></a>`).join('')}</div>` : ''}
    ${idx.length ? `<h2 class="sec">Full mock tests</h2>` : ''}
    ${Object.keys(by).sort((a, b) => b - a).map(y => `<div class="yr">${y}</div><div class="papers">${by[y].map(card).join('')}</div>`).join('')}
  </div>`;
}

/* ---------------- exam ---------------- */
async function exam(id) {
  chrome('Loading…', false);
  let P;
  try { P = await getJSON(`papers/${id}/paper.json`) } catch (e) { view.innerHTML = `<div class="wrap gut"><p>Paper not found.</p><a href="#/">All papers</a></div>`; return }
  const Q = P.questions, N = Q.length, DUR = P.minutes * 60000, KEY = 'exam:' + id;
  let S = store.get(KEY);
  const fresh = () => ({end: Date.now() + DUR, cur: 0, vis: {0: 1}, saved: {}, draft: {}, rev: {}, done: false});
  const save = () => store.set(KEY, S);
  chrome(P.title, false);
  const live = S && !S.done && S.end > Date.now();
  if (S && !S.done && S.end <= Date.now()) { S.done = true; S.auto = true; S.used = DUR; save(); record(); return result(id) }

  view.innerHTML = `<div class="wrap gut"><div class="startgrid"><div>
    <h2 class="big">${esc(P.title)}</h2>
    <p class="lead">The official question paper in an exam console that works like the real one. One sitting, scored with the official key.</p>
    ${P.scored ? '' : `<div class="warn">No answer key was found for this paper, so it can't be scored. You can still attempt it.</div>`}
    <div class="facts"><div><b>${N}</b><span>questions</span></div><div><b>${P.total}</b><span>marks</span></div><div><b>${P.minutes}</b><span>minutes</span></div></div>
    <div class="row" style="justify-content:flex-start">${live ? `<button class="pri" id="cont">Resume</button><button id="restart">Start over</button>` : `<button class="pri" id="go">Start the exam</button>`}</div>
    <p class="note" style="margin-top:14px"><a href="#/">All papers</a></p></div>
    <div class="rules"><h3>How it's marked</h3><ul>
      <li>MCQ: one correct option. Wrong answers lose ⅓ (1-mark) or ⅔ (2-mark).</li>
      <li>MSQ: all correct options and nothing else. No negative marking.</li>
      <li>NAT: a number inside the official range. No negative marking.</li>
      <li>An answer counts only after Save &amp; next or Mark for review &amp; next.</li>
      <li>The timer keeps running if you close the page. Answers stay on this device.</li></ul>
    <div class="leg"><div><span class="st">1</span> Not visited</div><div><span class="st no">2</span> Not answered</div><div><span class="st ok">3</span> Answered</div><div><span class="st rv">4</span> Marked, not answered</div><div><span class="st rva">5</span> Answered &amp; marked (evaluated)</div></div></div></div></div>`;
  if ($('go')) $('go').onclick = () => { S = fresh(); save(); run() };
  if ($('cont')) $('cont').onclick = run;
  if ($('restart')) $('restart').onclick = () => confirmBox('Start over?', 'Your current answers and timer will be erased.', 'Erase and start', () => { S = fresh(); save(); run() });

  function run() {
    chrome(P.title, true);
    const secs = [...new Set(Q.map(q => q.sec))];
    view.innerHTML = `<div id="exam"><main>
      <div class="tabs gut">${secs.map(s => `<button data-sec="${s}">${s === 'GA' ? 'General Aptitude' : 'Technical'}</button>`).join('')}<span class="sp"></span><button id="palBtn">Question palette</button></div>
      <div class="qhead gut"><span><b id="qno"></b><span class="chip" id="qtype"></span></span><span id="qmarks"></span></div>
      <div id="qbody" class="gut"><div class="qimg"><img id="qimg" alt=""></div></div>
      <div class="ans gut" id="ans"></div>
      <div class="foot gut"><button id="mark">Mark for review &amp; next</button><button id="clear">Clear response</button><span class="sp"></span><button id="prev">Back</button><button class="pri" id="save">Save &amp; next</button></div>
    </main><aside id="pal"><div class="counts" id="counts"></div><h3 id="palTitle"></h3><div class="grid" id="grid"></div><button class="pri" id="submit" style="width:100%">Submit exam</button></aside></div>`;
    const status = i => { if (!S.vis[i]) return ''; const a = has(S.saved[i]); return S.rev[i] ? (a ? 'rva' : 'rv') : (a ? 'ok' : 'no') };
    function show(i) {
      S.cur = i; S.vis[i] = 1;
      if (!(i in S.draft)) S.draft[i] = S.saved[i] ?? null;
      const q = Q[i];
      $('qno').textContent = `Question ${q.n}`; $('qtype').textContent = q.t;
      $('qmarks').textContent = q.t === 'MCQ' ? `Marks: +${q.m}, −${frac(q.m)}` : `Marks: +${q.m}, no negative`;
      $('qimg').src = `papers/${id}/${q.img}`; $('qimg').alt = `Question ${q.n}`;
      $('qbody').scrollTop = 0;
      answerWidget($('ans'), q, S.draft[i], v => { S.draft[i] = v; save() });
      pal(); save();
      document.querySelectorAll('.tabs [data-sec]').forEach(b => b.classList.toggle('on', b.dataset.sec === q.sec));
    }
    function pal() {
      const sec = Q[S.cur].sec;
      $('palTitle').textContent = sec === 'GA' ? 'General Aptitude' : 'Technical';
      $('grid').innerHTML = Q.map((q, i) => q.sec === sec ? `<button class="st ${status(i)}${i === S.cur ? ' cur' : ''}" data-i="${i}" aria-label="Question ${q.n}">${q.n}</button>` : '').join('');
      $('grid').querySelectorAll('button').forEach(b => b.onclick = () => { go(+b.dataset.i); if (innerWidth <= 860) $('pal').hidden = true });
      const c = {'': 0, no: 0, ok: 0, rv: 0, rva: 0}; Q.forEach((_, i) => c[status(i)]++);
      $('counts').innerHTML = [['ok','Answered'],['no','Not answered'],['','Not visited'],['rv','Marked'],['rva','Answered & marked']].map(([k, l]) => `<div><span class="st ${k}">${c[k]}</span>${l}</div>`).join('');
      return c;
    }
    const go = i => { delete S.draft[S.cur]; show(i) };
    const commit = () => { const i = S.cur; S.saved[i] = has(S.draft[i]) ? S.draft[i] : null; delete S.draft[i] };
    const next = () => (S.cur + 1) % N;
    $('save').onclick = () => { commit(); S.rev[S.cur] = 0; show(next()) };
    $('mark').onclick = () => { commit(); S.rev[S.cur] = 1; show(next()) };
    $('clear').onclick = () => { S.draft[S.cur] = null; S.saved[S.cur] = null; show(S.cur) };
    $('prev').onclick = () => go((S.cur - 1 + N) % N);
    document.querySelectorAll('.tabs [data-sec]').forEach(b => b.onclick = () => go(Q.findIndex(q => q.sec === b.dataset.sec)));
    $('palBtn').onclick = () => { $('pal').hidden = !$('pal').hidden };
    if (innerWidth <= 860) $('pal').hidden = true;
    $('submit').onclick = () => {
      const c = pal();
      confirmBox('Submit the exam?', `<table><tr><td>Answered</td><td>${c.ok}</td></tr><tr><td>Answered &amp; marked (evaluated)</td><td>${c.rva}</td></tr><tr><td>Marked, not answered</td><td>${c.rv}</td></tr><tr><td>Not answered</td><td>${c.no}</td></tr><tr><td>Not visited</td><td>${c['']}</td></tr></table><p class="note">You can't change answers after submitting.</p>`, 'Submit', () => finish(false));
    };
    function finish(auto) { clearInterval(tick); S.done = true; S.auto = auto; S.used = Math.min(DUR, DUR - (S.end - Date.now())); save(); record(); location.hash = '#/result/' + encodeURIComponent(id) }
    function timer() {
      const ms = S.end - Date.now();
      if (ms <= 0) { $('clock').textContent = '0:00:00'; finish(true); return }
      const s = Math.floor(ms / 1000);
      $('clock').textContent = `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
      $('clock').classList.toggle('low', ms < 600000);
    }
    buildKeys(); show(S.cur || 0); clearInterval(tick); tick = setInterval(timer, 1000); timer();
  }
  function record() {
    let tot = 0; Q.forEach((q, i) => tot += grade(q, S.saved[i]).m);
    const h = store.get('hist:' + id, []), d = new Date();
    h.push({date: `${d.getDate()} ${d.toLocaleString('en', {month: 'short'})} ${d.getFullYear()}`, score: tot, total: P.total});
    store.set('hist:' + id, h.slice(-20));
  }
}

/* ---------------- result ---------------- */
let filter = 'all';
async function result(id) {
  const P = await getJSON(`papers/${id}/paper.json`).catch(() => null);
  const S = store.get('exam:' + id);
  chrome(P ? P.title : '', false);
  if (!P || !S || !S.done) { view.innerHTML = `<div class="wrap gut"><p>No finished attempt for this paper on this device.</p><a href="#/">All papers</a></div>`; return }
  const Q = P.questions, G = Q.map((q, i) => grade(q, S.saved[i]));
  let tot = 0, ok = 0, no = 0, sk = 0, neg = 0; const sub = {};
  Q.forEach((q, i) => { const g = G[i]; tot += g.m; g.r === 'ok' ? ok++ : g.r === 'no' ? no++ : sk++; if (g.m < 0) neg += g.m;
    const s = sub[q.subj] = sub[q.subj] || {got: 0, max: 0}; s.got += g.m; s.max += q.m });
  const ga = sub.GA ? sub.GA.got : 0, gaMax = sub.GA ? sub.GA.max : 0;
  const rows = Object.entries(sub).sort((a, b) => a[1].got / a[1].max - b[1].got / b[1].max);
  const weak = rows.filter(([, v]) => v.got / v.max < .5).map(([k]) => NAMES[k] || k);
  view.innerHTML = `<div class="wrap gut">
    <div class="hero"><div><div class="num">${fmt(tot)}<small> / ${P.total}</small></div><p>${esc(P.title)} · raw marks${S.auto ? ' · auto-submitted at time-out' : ''} · ${Math.round((S.used || 0) / 60000)} min used</p></div>
    <div class="hstats"><div><b>${ok}</b><span>correct</span></div><div><b>${no}</b><span>wrong</span></div><div><b>${sk}</b><span>skipped</span></div><div><b>${fmt(-neg)}</b><span>lost to negatives</span></div><div><b>${fmt(ga)}/${gaMax}</b><span>aptitude</span></div><div><b>${fmt(tot - ga)}/${P.total - gaMax}</b><span>maths + CS</span></div></div></div>
    ${P.scored ? '' : '<div class="warn">This paper has no answer key, so nothing could be scored.</div>'}
    <h2 class="sec">${weak.length ? 'Weakest first: revise from the top' : 'Subject by subject'}</h2>
    <p class="note">${weak.length ? 'Under half marks in: ' + esc(weak.join(', ')) + '.' : 'At least half marks in every subject.'} Marks earned out of marks available in this paper. <a href="#/">All papers</a></p>
    <div class="subj">${rows.map(([k, v]) => `<div class="sr${v.got / v.max < .5 ? ' weak' : ''}"><a class="n" href="#/practice/${k}">${NAMES[k] || k}</a><div class="track"><i class="${v.got < 0 ? 'neg' : ''}" style="width:${Math.min(100, Math.abs(v.got) / v.max * 100)}%"></i></div><span class="v">${fmt(v.got)} / ${v.max}</span></div>`).join('')}</div>
    <h2 class="sec">Answer review</h2>
    <div class="filters">${[['all','All'],['no','Wrong'],['sk','Skipped'],['ok','Correct']].map(([k, l]) => `<button data-f="${k}" class="${filter === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="list" id="rvList"></div>
    <div class="row" style="justify-content:flex-start;margin-top:24px"><button id="again">Take it again</button></div></div>`;
  const list = () => $('rvList').innerHTML = Q.map((q, i) => [q, i]).filter(([, i]) => filter === 'all' || G[i].r === filter).map(([q, i]) => { const g = G[i];
    return `<div class="card"><div class="h"><b>Q${q.n}</b><span class="tag t-${g.r === 'ok' ? 'ok' : g.r === 'no' ? 'no' : 'sk'}">${g.r === 'ok' ? 'Correct' : g.r === 'no' ? 'Wrong' : 'Skipped'}</span><span>${NAMES[q.subj] || q.subj} · ${q.t}</span><span>Your answer: <b>${esc(showAns(S.saved[i]))}</b></span><span>Key: <b>${showKey(q)}</b></span><span class="m">${g.m > 0 ? '+' : ''}${fmt(g.m)}</span></div>
    <details><summary>Show question</summary><div class="qimg" style="margin-top:8px"><img loading="lazy" src="papers/${id}/${q.img}" alt="Question ${q.n}"></div></details></div>` }).join('') || '<p class="note">Nothing here.</p>';
  list();
  view.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filter = b.dataset.f; view.querySelectorAll('[data-f]').forEach(x => x.classList.toggle('on', x === b)); list() });
  $('again').onclick = () => { store.del('exam:' + id); location.hash = '#/exam/' + encodeURIComponent(id) };
}

/* ---------------- practice by subject ---------------- */
async function practice(subj) {
  chrome('Practice · ' + (NAMES[subj] || subj), false);
  view.innerHTML = `<div class="wrap gut"><p class="note">Loading questions…</p></div>`;
  const idx = await getJSON('papers/index.json').catch(() => []);
  const papers = await Promise.all(idx.map(p => getJSON(`papers/${p.id}/paper.json`).catch(() => null)));
  const items = [];
  papers.filter(Boolean).forEach(p => p.questions.forEach(q => { if (q.subj === subj) items.push({p, q}) }));
  const done = store.get('prac:' + subj, {});
  const PAGE = 20; let shown = PAGE, only = 'all';
  view.innerHTML = `<div class="wrap gut"><h2 class="big">${esc(NAMES[subj] || subj)}</h2>
    <p class="lead">${items.length} questions from ${idx.length} papers, newest first. Answer, then check. <a href="#/">All papers</a></p>
    <div class="filters">${[['all','All'],['todo','Not tried'],['no','Got wrong']].map(([k, l]) => `<button data-f="${k}" class="${k === 'all' ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="list" id="plist"></div><div class="row" style="justify-content:flex-start;margin-top:16px"><button id="more">Show more</button></div></div>`;
  const keyOf = it => it.p.id + '#' + it.q.n;
  function draw() {
    const f = items.filter(it => only === 'all' || (only === 'todo' ? !done[keyOf(it)] : done[keyOf(it)] === 'no'));
    $('plist').innerHTML = f.slice(0, shown).map((it, i) => `<div class="card" data-i="${items.indexOf(it)}"><div class="h"><b>${esc(it.p.title)} · Q${it.q.n}</b><span>${it.q.t} · ${it.q.m} mark${it.q.m > 1 ? 's' : ''}</span>${done[keyOf(it)] ? `<span class="tag t-${done[keyOf(it)] === 'ok' ? 'ok' : 'no'}">${done[keyOf(it)] === 'ok' ? 'Solved' : 'Wrong before'}</span>` : ''}</div>
      <div class="qimg"><img loading="lazy" src="papers/${it.p.id}/${it.q.img}" alt="Question ${it.q.n}"></div><div class="ans"></div>
      <div class="row" style="justify-content:flex-start;margin-top:8px"><button class="pri chk">Check</button><span class="verdict"></span></div></div>`).join('') || '<p class="note">Nothing here.</p>';
    $('more').hidden = f.length <= shown;
    $('plist').querySelectorAll('.card').forEach(c => {
      const it = items[+c.dataset.i]; let val = null;
      answerWidget(c.querySelector('.ans'), it.q, null, v => val = v);
      c.querySelector('.chk').onclick = () => {
        const g = grade(it.q, val), out = c.querySelector('.verdict');
        if (it.q.k === undefined && !it.q.mta) { out.textContent = 'No answer key for this paper.'; return }
        if (g.r === 'sk') { out.textContent = 'Pick or type an answer first.'; return }
        out.textContent = (g.r === 'ok' ? 'Correct. ' : 'Not quite. ') + 'Key: ' + showKey(it.q);
        out.style.color = g.r === 'ok' ? 'var(--ok)' : 'var(--no)';
        if (done[keyOf(it)] !== 'ok') done[keyOf(it)] = g.r; store.set('prac:' + subj, done);
      };
    });
  }
  $('more').onclick = () => { shown += PAGE; draw() };
  view.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { only = b.dataset.f; shown = PAGE; view.querySelectorAll('[data-f]').forEach(x => x.classList.toggle('on', x === b)); draw() });
  draw();
}

/* ---------------- dialog ---------------- */
function confirmBox(title, html, okText, ok) {
  $('dlgBox').innerHTML = `<h3></h3><div>${html}</div><div class="row"><button id="dNo">Go back</button><button class="pri" id="dOk"></button></div>`;
  $('dlgBox').querySelector('h3').textContent = title; $('dOk').textContent = okText;
  $('dlg').hidden = false; $('dNo').onclick = () => $('dlg').hidden = true; $('dOk').onclick = () => { $('dlg').hidden = true; ok() };
}

/* ---------------- calculator ---------------- */
let cx = '', ans = 0;
const K = [['sin','sin('],['cos','cos('],['tan','tan('],['log','log('],['ln','ln('],['x²','^2'],['xʸ','^'],['√','sqrt('],['n!','!'],['π','π'],
  ['(','('],[')',')'],['e','e'],['Ans','Ans'],['⌫','back'],['7','7'],['8','8'],['9','9'],['÷','/'],['C','clear'],
  ['4','4'],['5','5'],['6','6'],['×','*'],['mod',' mod '],['1','1'],['2','2'],['3','3'],['−','-'],['1/x','inv'],
  ['0','0'],['.','.'],['±','neg'],['+','+'],['=','eq']];
function buildKeys() {
  if ($('keys').children.length) return;
  $('keys').innerHTML = K.map(([l, v], i) => `<button data-i="${i}" class="${v === 'eq' ? 'eq' : v === 'clear' ? 'clr' : ''}">${l}</button>`).join('');
  $('keys').querySelectorAll('button').forEach(b => b.onclick = () => press(K[b.dataset.i][1]));
}
function fact(n) { if (n < 0 || n !== Math.floor(n) || n > 170) return NaN; let r = 1; for (let i = 2; i <= n; i++) r *= i; return r }
function evaluate(s) {
  const deg = document.querySelector('input[name=ang]:checked').value === 'deg', t = x => deg ? x * Math.PI / 180 : x;
  const e = s.replace(/π/g, '(PI)').replace(/\bAns\b/g, `(${ans})`).replace(/(\d|\))\s*e\b/g, '$1*e').replace(/\be\b/g, '(E)')
    .replace(/ mod /g, '%').replace(/\^/g, '**').replace(/(\d+(?:\.\d+)?|\([^()]*\))!/g, 'fact($1)');
  if (/[^0-9+\-*/%.()\sa-zA-Z_]/.test(e)) throw 0;
  return new Function('sin','cos','tan','log','ln','sqrt','fact','PI','E', `return (${e})`)(
    x => Math.sin(t(x)), x => Math.cos(t(x)), x => Math.tan(t(x)), Math.log10, Math.log, Math.sqrt, fact, Math.PI, Math.E);
}
function press(v) {
  if (v === 'clear') { cx = ''; $('cval').textContent = '0' }
  else if (v === 'back') cx = cx.slice(0, -1);
  else if (v === 'neg') cx = cx ? `-(${cx})` : '-';
  else if (v === 'inv') cx = `1/(${cx || ans})`;
  else if (v === 'eq') { try { const r = evaluate(cx); if (typeof r !== 'number' || !isFinite(r)) throw 0; ans = +r.toPrecision(12); $('cexpr').textContent = cx + ' ='; $('cval').textContent = String(ans); cx = ''; return } catch (e) { $('cval').textContent = 'Error'; return } }
  else cx += v;
  $('cexpr').textContent = cx;
}
$('calcBtn').onclick = () => { $('calc').hidden = !$('calc').hidden };
$('calcX').onclick = () => $('calc').hidden = true;
const ct = document.querySelector('#calc .top');
ct.onpointerdown = e => {
  if (e.target.tagName === 'BUTTON') return;
  const c = $('calc'), r = c.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
  ct.setPointerCapture(e.pointerId);
  ct.onpointermove = m => { c.style.left = Math.max(0, Math.min(innerWidth - r.width, m.clientX - dx)) + 'px'; c.style.top = Math.max(0, Math.min(innerHeight - 60, m.clientY - dy)) + 'px'; c.style.bottom = 'auto'; c.style.right = 'auto' };
  ct.onpointerup = () => { ct.onpointermove = null };
};
addEventListener('resize', () => { const p = $('pal'); if (p && innerWidth > 860) p.hidden = false });

/* ---------------- router ---------------- */
function route() {
  const [, a, b] = (location.hash || '#/').split('/');
  const id = decodeURIComponent(b || '');
  if (a === 'exam' && id) exam(id);
  else if (a === 'result' && id) result(id);
  else if (a === 'practice' && id) practice(id);
  else home();
  scrollTo(0, 0);
}
addEventListener('hashchange', route);
route();
})();
