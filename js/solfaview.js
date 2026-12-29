// Lights up solfa letters inside a textarea while they play.
// A transparent "backdrop" with the same text sits behind the textarea;
// each note token in it is wrapped in <mark> and linked to its note event.
const SolfaView = (() => {
  const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

  function attach(ta) {
    if (ta._backdrop) return ta._backdrop;
    const wrap = document.createElement('div');
    wrap.className = 'solfa-wrap';
    ta.parentNode.insertBefore(wrap, ta);
    const bd = document.createElement('div');
    bd.className = 'solfa-backdrop';
    bd.setAttribute('aria-hidden', 'true');
    wrap.appendChild(bd);
    wrap.appendChild(ta);
    ta.addEventListener('scroll', () => { bd.scrollTop = ta.scrollTop; });
    ta._backdrop = bd;
    return bd;
  }

  // score: the parsed score; each note knows where its letters are in the text (src)
  function update(ta, score) {
    const bd = attach(ta);
    const heads = [];
    score.parts.forEach(p => p.measures.forEach(m => m.events.forEach(ev => {
      if (ev.src && !ev.tiedFrom) heads.push(ev);
    })));
    heads.sort((x, y) => x.src[0] - y.src[0]);
    const text = ta.value;
    let html = '';
    let last = 0;
    heads.forEach((ev, k) => {
      const [s0, s1] = ev.src;
      if (s0 < last || s1 > text.length) return;
      html += esc(text.slice(last, s0)) + `<mark data-k="${k}">${esc(text.slice(s0, s1))}</mark>`;
      last = s1;
    });
    html += esc(text.slice(last)) + '\n';
    bd.innerHTML = html;
    bd.querySelectorAll('mark').forEach(el => { heads[+el.dataset.k]._sv = el; });
    bd.scrollTop = ta.scrollTop;
  }

  return { attach, update };
})();
