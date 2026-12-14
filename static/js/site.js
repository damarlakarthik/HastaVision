const $ = selector => document.querySelector(selector);
const menu = $('.top button');
menu.onclick = () => menu.setAttribute('aria-expanded', menu.getAttribute('aria-expanded') !== 'true');
function closeMenu() {
  menu.setAttribute('aria-expanded', 'false');
}
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
    closeMenu();
    menu.focus();
  }
});
document.addEventListener('click', event => {
  if (!menu.contains(event.target)) closeMenu();
});
document.addEventListener('focusin', event => {
  if (!menu.closest('nav').contains(event.target)) closeMenu();
});
const page = document.body.dataset.page;
const credits = m => '<div class="credit">' + m.photos.map(p =>
  `Photo by <a href="${p.source}">${p.author}</a> · <a href="https://creativecommons.org/licenses/by-sa/${p.license}/">CC BY-SA ${p.license}</a>`
).join('<br>') + '</div>';
const shots = m => '<div class="shots">' + m.photos.map(p => `<img src="${p.src}" alt="${m.name} reference">`).join('') + '</div>' + credits(m);

function library(all) {
  const dialog = $('dialog');
  function show(m, card) {
    const action = m.modelIndex == null ? '<p>Study only · The photos illustrate Padmakosha and Mukula as opening and closing cues. Repeat the movement.</p>' :
      `<a class="cta" href="practice.html?id=${m.id}">Practice ${m.name} →</a>`;
    dialog.innerHTML = `<button aria-label="Close">✕</button><small>${m.meaning}</small><h2>${m.name}</h2>
      ${shots(m)}<p>${m.formation} ${m.significance}</p><p><b>Uses</b> · ${m.usage}</p>${action}`;
    $('dialog button').onclick = () => dialog.close();
    const rect = card.getBoundingClientRect();
    const x = rect.left + rect.width / 2 - innerWidth / 2;
    const y = rect.top + rect.height / 2 - innerHeight / 2;
    dialog.style.setProperty('--card-position', `translate(${x}px,${y}px) scale(.48)`);
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  function draw() {
    const term = $('input').value.trim().toLowerCase();
    const cards = $('#cards');
    cards.replaceChildren();
    for (const m of all) {
      if (![m.name,m.meaning,m.usage,m.alias].join(' ').toLowerCase().includes(term)) continue;
      const b = document.createElement('button');
      b.innerHTML = `<img loading="lazy" src="${m.photos[0].src}" alt=""><small>${String(m.id).padStart(2,'0')} · ${m.modelIndex == null ? 'Study only' : m.meaning}</small><span>${m.name}</span>`;
      b.onclick = () => show(m, b);
      cards.append(b);
    }
    if (!cards.childElementCount) cards.textContent = 'No matching gestures. Try another name or use.';
  }
  $('input').oninput = draw;
  draw();
}

function practice(list) {
  let target, hits, matched;
  const panel = $('#lesson');
  function load(m) {
    target = m;
    hits = 0;
    matched = false;
    panel.innerHTML = `<div>${shots(m)}</div><div><small>Choose your target</small>
      <select aria-label="Target gesture">${list.map(x=>`<option value="${x.id}">${x.name}</option>`).join('')}</select>
      <p>${m.formation}</p><div class="progress-line"><span class="meter" aria-hidden="true">0%</span><output id="feedback">Try this pose with the camera or upload a photo below.</output></div>
      <button>Next gesture →</button></div>`;
    $('#lesson select').value = m.id;
    $('#lesson select').onchange = e => load(list.find(x => x.id === +e.target.value));
    $('#lesson button').onclick = () => load(list[(list.indexOf(m)+1)%list.length]);
  }
  load(list.find(m=>m.id===+new URLSearchParams(location.search).get('id')) || list[0]);
  document.addEventListener('prediction', ({detail:{label,p,live}}) => {
    if (matched) return;
    hits = label === target.name && p >= .75 ? hits+1 : 0;
    const required = live ? 4 : 1;
    matched = hits >= required;
    const percent = Math.min(100, hits * 100 / required);
    const meter = $('#lesson .meter');
    meter.style.setProperty('--p', percent);
    meter.textContent = matched ? '✓' : percent + '%';
    meter.parentElement.classList.toggle('matched', matched);
    $('#feedback').textContent = matched ? 'Matched! Try the next gesture.' : hits ? 'Hold that pose…' :
      p < .75 ? 'Uncertain. Centre your hand and check the lighting.' : 'Closest match is '+label+'. Compare your fingers with the reference.';
  });
}

function shuffle(items) {
  const a = [...items];
  for (let i=a.length-1; i>0; i--) {
    const j = Math.floor(Math.random()*(i+1));
    [a[i],a[j]]=[a[j],a[i]];
  }
  return a;
}

function quiz(list) {
  const questions = shuffle(list).slice(0,5);
  const panel = $('#round');
  let score = 0, index = 0;
  function round() {
    const m = questions[index];
    if (!m) {
      panel.innerHTML = `<div class="summary"><small>Session complete</small>
        <div class="meter" style="--p:${score*20}">${score*20}%</div>
        <h2>${score} of 5 correct</h2>
        <p>${score===5?'Perfect round!': 'Review the gestures in the <a href="library.html">Mudra Library</a> or try another round.'}</p></div><button>Play again</button>`;
      $('#round button').onclick = () => quiz(list);
      $('#round button').focus();
      return;
    }
    panel.innerHTML = `<small>Question ${index+1} / 5 · Score ${score}</small><h2>Which mudra is this?</h2>
      <img src="${m.photos[0].src}" alt="Gesture to identify">${credits(m)}<div class="choices"></div><div aria-live="polite" id="result"></div>`;
    panel.querySelector("small").tabIndex = -1;
    if (index) panel.querySelector("small").focus();
    for (const x of shuffle([m,...shuffle(list.filter(v=>v!==m)).slice(0,3)])) {
      const b = document.createElement('button');
      b.textContent = x.name;
      $('.choices').append(b);
      b.onclick = () => {
        for (const other of $('.choices').children) {
          other.disabled = true;
          if (other.textContent === m.name) other.className='correct';
        }
        if (x===m) score++; else b.className='wrong';
        index++;
        $('#result').innerHTML = `<p>${x===m?'Correct!':'The answer is '+m.name+'.'} ${m.significance}</p><button>${index===5?'See score':'Next question'} →</button>`;
        $('#result button').onclick = round;
        $('#result button').focus();
      };
    }
  }
  round();
}

if (['practice','library','quiz'].includes(page)) {
  const container = $('#cards,#lesson,#round');
  container.setAttribute('aria-busy', 'true');
  try {
    const all = await (await fetch('data/mudras.json')).json();
    const supported = all.filter(m=>m.modelIndex!==null);
    if (page==='library') library(all);
    if (page==='practice') practice(supported);
    if (page==='quiz') quiz(supported);
  } catch (e) {
    $('#cards,#lesson,#round').textContent='Gesture data unavailable. Reload the page from the FastAPI server.';
    console.error(e);
  } finally {
    container.removeAttribute('aria-busy');
  }
}
