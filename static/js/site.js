const $ = selector => document.querySelector(selector);
const menu = $('.top button');
menu.onclick = () => menu.setAttribute('aria-expanded', menu.getAttribute('aria-expanded') !== 'true');
const page = document.body.dataset.page;
const credits = m => '<div class="credit">' + m.photos.map(p =>
  `Photo by <a href="${p.source}">${p.author}</a> · <a href="https://creativecommons.org/licenses/by-sa/${p.license}/">CC BY-SA ${p.license}</a>`
).join('<br>') + '</div>';
const shots = m => '<div class="shots">' + m.photos.map(p => `<img src="${p.src}" alt="${m.name} reference">`).join('') + '</div>' + credits(m);

function library(all) {
  const dialog = $('dialog');
  function show(m) {
    const action = m.modelIndex == null ? '<p>Study only · The photos illustrate Padmakosha and Mukula as opening and closing cues. Repeat the movement.</p>' :
      `<a class="cta" href="practice.html?id=${m.id}">Practice ${m.name} →</a>`;
    dialog.innerHTML = `<button aria-label="Close">✕</button><small>${m.meaning}</small><h2>${m.name}</h2>
      ${shots(m)}<p>${m.formation} ${m.significance}</p><p><b>Uses</b> · ${m.usage}</p>${action}`;
    $('dialog button').onclick = () => dialog.close();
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
      b.onclick = () => show(m);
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
      <p>${m.formation}</p><output id="feedback">Try this pose with the camera or upload a photo below.</output>
      <button>Next gesture →</button></div>`;
    $('#lesson select').value = m.id;
    $('#lesson select').onchange = e => load(list.find(x => x.id === +e.target.value));
    $('#lesson button').onclick = () => load(list[(list.indexOf(m)+1)%list.length]);
  }
  load(list.find(m=>m.id===+new URLSearchParams(location.search).get('id')) || list[0]);
  document.addEventListener('prediction', ({detail:{label,p,live}}) => {
    if (matched) return;
    hits = label === target.name && p >= .75 ? hits+1 : 0;
    matched = hits >= (live ? 4 : 1);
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
      panel.innerHTML = `<small>Session complete</small><h2>${score} of 5 correct</h2><button>Play again</button>`;
      $('#round button').onclick = () => quiz(list);
      return;
    }
    panel.innerHTML = `<small>Question ${index+1} / 5 · Score ${score}</small><h2>Which mudra is this?</h2>
      <img src="${m.photos[0].src}" alt="Gesture to identify">${credits(m)}<div class="choices"></div><div aria-live="polite" id="result"></div>`;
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
  try {
    const all = await (await fetch('data/mudras.json')).json();
    const supported = all.filter(m=>m.modelIndex!==null);
    if (page==='library') library(all);
    if (page==='practice') practice(supported);
    if (page==='quiz') quiz(supported);
  } catch (e) {
    $('#cards,#lesson,#round').textContent='Gesture data unavailable. Reload the page from the FastAPI server.';
    console.error(e);
  }
}
