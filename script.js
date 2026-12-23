const $ = id => document.getElementById(id);
const chapters = [...document.querySelectorAll('.chapter')];
const segs = chapters.map(c => [...c.querySelectorAll('.seg')]);
const total = segs.flat().length;
const synth = window.speechSynthesis;
const store = {
  get() { try { return JSON.parse(localStorage.getItem('vb-lp')) || {}; } catch { return {}; } },
  set() { try { localStorage.setItem('vb-lp', JSON.stringify(state)); } catch {} }
};
const state = Object.assign({ c: 0, p: 0, read: [], rate: '1', voice: '', gender: '', dark: false, fs: 20 }, store.get());
let playing = false, paused = false, part = 0, token = 0, voices = [], current = null;

/* ---------- tampilan ---------- */
function view(name) {
  ['home', 'toc', 'reader'].forEach(v => $(v).hidden = v !== name);
  if (name === 'toc') drawToc();
}
function route() {
  const h = location.hash.slice(1);
  if (/^s\d+$/.test(h) && chapters[h.slice(1)]) {
    const c = +h.slice(1);
    if (c !== state.c) { halt(); state.c = c; state.p = 0; }
    view('reader'); select(false); scrollTo(0, 0);
  } else view(h === 'toc' ? 'toc' : 'home');
}
function select(scroll) {
  chapters.forEach((c, i) => c.hidden = i !== state.c);
  current?.classList.remove('active');
  current = segs[state.c][state.p] || segs[state.c][0];
  current.classList.add('active');
  if (scroll) current.scrollIntoView({ block: 'center', behavior: 'smooth' });
  $('nowTitle').textContent = chapters[state.c].dataset.title;
  $('seek').max = segs[state.c].length - 1;
  $('seek').value = state.p;
  $('prevC').disabled = state.c === 0;
  $('nextC').disabled = state.c === chapters.length - 1;
  status();
  store.set();
}
function status() {
  $('play').textContent = playing ? 'Jeda' : paused ? 'Lanjutkan' : 'Putar';
  $('status').textContent = `${playing ? 'Membacakan' : paused ? 'Dijeda' : 'Siap'}: ${state.p + 1} dari ${segs[state.c].length}`;
}
// Bagian dihitung "terbaca" setelah narasinya selesai atau pembaca menggulir sampai ke sana.
const seen = new IntersectionObserver(es => es.forEach(e => {
  if (e.isIntersecting) markRead(e.target);
}), { rootMargin: '0px 0px -200px 0px' });
function markRead(el) {
  const id = segs.flat().indexOf(el);
  if (id >= 0 && !state.read.includes(id)) { state.read.push(id); store.set(); }
}
segs.flat().forEach(s => seen.observe(s));

function drawToc() {
  $('overall').textContent = `Progres membaca: ${Math.round(state.read.length / total * 100)}%. Terakhir dibuka: ${chapters[state.c].dataset.title}.`;
  let start = 0;
  $('list').replaceChildren(...chapters.map((c, i) => {
    const n = segs[i].length, done = state.read.filter(x => x >= start && x < start + n).length;
    start += n;
    const li = document.createElement('li'), b = document.createElement('button');
    b.innerHTML = `<span></span><small>${Math.round(done / n * 100)}%</small>`;
    b.firstChild.textContent = c.dataset.title;
    b.onclick = () => open(i, i === state.c ? state.p : 0);
    li.append(b);
    return li;
  }));
}
function open(c, p) {
  halt();
  state.c = c; state.p = p;
  if (location.hash !== '#s' + c) location.hash = 's' + c;
  view('reader'); select(true);
}

/* ---------- narasi ---------- */
// Teks dipecah per kalimat karena sebagian browser memotong ucapan yang panjang.
const sentences = t => t.replace('km²', 'square kilometers').replace(/No\. /g, 'Number ')
  .match(/.+?(?:[.!?:](?=\s|$)|$)/g).filter(s => s.trim());

function speak() {
  if (!synth) { $('status').textContent = 'Browser ini tidak mendukung Text-to-Speech.'; return; }
  const mine = ++token;
  synth.cancel();
  playing = true; paused = false;
  // Jangan menarik pengguna kembali bila ia sedang membuka daftar isi atau beranda.
  const reading = !$('reader').hidden;
  if (reading) history.replaceState(null, '', '#s' + state.c);
  select(reading);
  const list = sentences(segs[state.c][state.p].textContent);
  const u = new SpeechSynthesisUtterance(list[part]);
  const v = voices.find(v => v.name === $('voice').value);
  if (v) u.voice = v;
  u.lang = v ? v.lang : 'en-US';
  u.rate = +state.rate;
  u.onend = () => {
    if (mine !== token) return;
    if (++part < list.length) return speak();
    markRead(segs[state.c][state.p]);
    part = 0;
    if (state.p < segs[state.c].length - 1) state.p++;
    else if (state.c < chapters.length - 1) { state.c++; state.p = 0; }
    else { halt(); $('status').textContent = 'Buku selesai dibacakan'; return; }
    speak();
  };
  u.onerror = e => {
    if (mine !== token || e.error === 'interrupted' || e.error === 'canceled') return;
    halt();
    $('status').textContent = 'Suara gagal diputar. Coba pilih suara lain.';
  };
  window.utterance = u; // cegah Chrome menghapus objek sebelum onend
  synth.speak(u);
}
function halt() {
  token++; synth?.cancel();
  playing = paused = false; part = 0;
  status();
}
// Jeda membatalkan ucapan lalu mengulang kalimat aktif; pause() bawaan tidak andal di Android.
function pause() { token++; synth.cancel(); playing = false; paused = true; status(); }
function jump(p) {
  if (p < 0) { if (!state.c) return; state.c--; p = segs[state.c].length - 1; }
  else if (p >= segs[state.c].length) { if (state.c === chapters.length - 1) return; state.c++; p = 0; }
  state.p = p; part = 0;
  if (playing) speak();
  else { paused = false; history.replaceState(null, '', '#s' + state.c); view('reader'); select(true); }
}

/* ---------- suara ---------- */
const female = /female|woman|zira|samantha|susan|hazel|aria|jenny|libby|sonia|natasha|karen|moira|tessa|victoria|serena|catherine|linda|heera|michelle|emma|ava/i;
const male = /\bmale\b|david|mark|george|daniel|alex\b|guy|ryan|william|fred|rishi|james|richard|ravi|christopher|eric|brian|andrew/i;
function loadVoices() {
  if (!synth) return;
  const all = synth.getVoices();
  const en = all.filter(v => v.lang.startsWith('en'));
  voices = en.length ? en : all;
  const g = state.gender;
  const list = voices.filter(v => !g || (g === 'f' ? female : male).test(v.name));
  $('voice').replaceChildren(...(list.length ? list : voices).map(v => new Option(`${v.name} (${v.lang})`, v.name)));
  if (list.some(v => v.name === state.voice)) $('voice').value = state.voice;
  if (g && voices.length && !list.length) $('status').textContent = 'Jenis suara itu tidak dikenali di perangkat ini.';
}

/* ---------- pencarian ---------- */
function clearMarks() {
  document.querySelectorAll('mark').forEach(m => { const p = m.parentNode; m.replaceWith(m.textContent); p.normalize(); });
}
function highlight(el, q) {
  const node = el.firstChild, i = node.textContent.toLowerCase().indexOf(q);
  if (i < 0) return;
  const r = document.createRange();
  r.setStart(node, i); r.setEnd(node, i + q.length);
  r.surroundContents(document.createElement('mark'));
}
$('q').oninput = () => {
  clearMarks();
  const q = $('q').value.trim().toLowerCase(), box = $('results');
  box.hidden = q.length < 2;
  if (box.hidden) return;
  const hits = [];
  segs.forEach((list, c) => list.forEach((el, p) => {
    if (el.textContent.toLowerCase().includes(q)) hits.push({ c, p, el });
  }));
  const info = document.createElement('p');
  info.textContent = hits.length ? `${hits.length} hasil` : 'Tidak ada hasil. Isi buku berbahasa Inggris, coba kata Inggris.';
  box.replaceChildren(info, ...hits.map(h => {
    const b = document.createElement('button');
    b.textContent = `${chapters[h.c].dataset.title}: ${h.el.textContent}`;
    b.onclick = () => { box.hidden = true; open(h.c, h.p); clearMarks(); highlight(h.el, q); };
    return b;
  }));
};

/* ---------- kontrol ---------- */
$('play').onclick = () => { if (playing) return pause(); view('reader'); speak(); };
$('stop').onclick = () => { halt(); state.p = 0; select(false); };
$('prevP').onclick = () => jump(state.p - 1);
$('nextP').onclick = () => jump(state.p + 1);
$('seek').oninput = e => jump(+e.target.value);
$('prevC').onclick = () => open(state.c - 1, 0);
$('nextC').onclick = () => open(state.c + 1, 0);
$('start').onclick = () => open(state.c, state.p);
$('listen').onclick = () => { halt(); state.c = state.p = 0; view('reader'); speak(); };
segs.forEach((list, c) => list.forEach((el, p) => el.onclick = () => { state.c = c; jump(p); }));
$('rate').value = state.rate;
$('gender').value = state.gender;
$('rate').onchange = e => { state.rate = e.target.value; store.set(); if (playing) speak(); };
$('voice').onchange = e => { state.voice = e.target.value; store.set(); if (playing) speak(); };
$('gender').onchange = e => { state.gender = e.target.value; store.set(); loadVoices(); if (playing) speak(); };
function prefs() {
  document.body.classList.toggle('dark', state.dark);
  document.body.style.setProperty('--fs', state.fs + 'px');
  $('theme').textContent = state.dark ? 'Mode terang' : 'Mode gelap';
  store.set();
}
$('theme').onclick = () => { state.dark = !state.dark; prefs(); };
$('small').onclick = () => { state.fs = Math.max(16, state.fs - 2); prefs(); };
$('big').onclick = () => { state.fs = Math.min(28, state.fs + 2); prefs(); };

if (synth) { loadVoices(); synth.onvoiceschanged = loadVoices; }
addEventListener('hashchange', route);
addEventListener('pagehide', () => synth?.cancel());
if (state.c >= chapters.length) state.c = state.p = 0;
if (state.read.length) $('start').textContent = 'Lanjutkan membaca';
prefs(); select(false); route();
