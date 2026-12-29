// Draws a score (one or more parts) as staff notation with VexFlow.
// Parts are stacked into systems and every bar is lined up across parts.
const StaffRenderer = (() => {
  const DUR = [
    [6, 'w', 1], [4, 'w', 0], [3, 'h', 1], [2, 'h', 0], [1.5, 'q', 1], [1, 'q', 0],
    [0.75, '8', 1], [0.5, '8', 0], [0.375, '16', 1], [0.25, '16', 0], [0.125, '32', 0]
  ];

  function split(q) {
    const parts = [];
    let r = q;
    for (const [b, code, dots] of DUR) {
      while (r >= b - 1e-6) { parts.push({ code, dots }); r -= b; }
    }
    return r > 1e-3 ? null : parts;
  }

  function vfKeyOf(ev, clef) {
    const oct = ev.octave + (clef === 'treble8' ? 1 : 0);
    return ev.letter.toLowerCase() + Solfa.accStr(ev.acc) + '/' + oct;
  }

  // Solfa letters and words on one straight line under each stave
  function drawLabels(ctx, c, opts) {
    if (!c.labels.length) return;
    let lowest = c.stave.getYForLine(4);
    c.notes.forEach(n => {
      try { const bb = n.getBoundingBox(); if (bb) lowest = Math.max(lowest, bb.getY() + bb.getH()); } catch (e) { /* ignore */ }
    });
    const y1 = Math.max(c.stave.getYForLine(4) + 28, lowest + 16);
    c.labels.forEach(({ sn, ev }) => {
      const x = (sn.getNoteHeadBeginX() + sn.getNoteHeadEndX()) / 2;
      const g = ctx.openGroup('label');
      if (opts.showSolfa !== false && ev.label) {
        ctx.setFont('Arial', 12, 'normal');
        ctx.fillText(ev.label, x - ctx.measureText(ev.label).width / 2, y1);
      }
      if (ev.lyric) {
        ctx.setFont('Arial', 12, 'italic');
        ctx.fillText(ev.lyric, x - ctx.measureText(ev.lyric).width / 2, y1 + 17);
      }
      ctx.closeGroup();
      ev._lbl = g;
    });
  }

  function renderScore(el, score, opts = {}) {
    const VF = Vex.Flow;
    el.innerHTML = '';
    const errors = [];
    const staves = [];
    const parts = score.parts;
    const nM = Math.max(0, ...parts.map(p => p.measures.length));
    if (!parts.length || !nM) return { errors, staves };

    const multi = parts.length > 1;
    const hasLyrics = parts.some(p => p.measures.some(m => m.events.some(e => e.lyric)));
    const width = Math.max(320, el.clientWidth);
    const left = multi ? (width < 560 ? 42 : 52) : 10;
    const narrow = width < 560;
    const head = narrow ? 96 : 112;
    const minBar = narrow ? (multi ? 130 : 108) : multi ? 200 : 180;
    const perLine = Math.max(1, Math.floor((width - left - 10 - head) / minBar));
    const lines = Math.ceil(nM / perLine);
    const partH = 104 + (hasLyrics ? 22 : 0);
    const sysH = parts.length * partH + (multi ? 34 : 24);
    const barW = (width - left - 10 - head) / perLine;

    const renderer = new VF.Renderer(el, VF.Renderer.Backends.SVG);
    renderer.resize(width, lines * sysH + 20);
    const ctx = renderer.getContext();

    const prevNote = parts.map(() => null);
    const ties = [];

    for (let i = 0; i < nM; i++) {
      const line = Math.floor(i / perLine);
      const col = i % perLine;
      const x = left + (col === 0 ? 0 : head + col * barW);
      const w = barW + (col === 0 ? head : 0);
      const column = [];

      parts.forEach((part, pi) => {
        const m = part.measures[i] || { events: [], key: score.key, time: score.time };
        const y = 10 + line * sysH + pi * partH;
        const stave = new VF.Stave(x, y, w);
        const clefName = part.clef === 'bass' ? 'bass' : 'treble';
        if (col === 0) {
          stave.addClef(clefName, 'default', part.clef === 'treble8' ? '8vb' : undefined);
          stave.addKeySignature(m.key);
          if (i === 0 || m.timeChange) stave.addTimeSignature(Solfa.timeStr(m.time));
          if (multi) stave.setText(part.name, VF.Modifier.Position.LEFT);
        } else {
          if (m.keyChange) {
            const prev = part.measures[i - 1];
            stave.addKeySignature(m.key, prev ? prev.key : undefined);
          }
          if (m.timeChange) stave.addTimeSignature(Solfa.timeStr(m.time));
        }
        if (i === nM - 1) stave.setEndBarType(VF.Barline.type.END);
        stave.setContext(ctx);
        staves.push(stave);

        const notes = [];
        const labels = [];
        m.events.forEach(ev => {
          ev._vf = [];
          const pieces = split(ev.dur);
          if (!pieces) {
            errors.push(`Bar ${i + 1}: a note of ${+ev.dur.toFixed(3)} beats can't be drawn yet`);
            return;
          }
          pieces.forEach((p, k) => {
            const isRest = ev.type === 'rest';
            const sn = new VF.StaveNote({
              clef: clefName,
              keys: [isRest ? (clefName === 'bass' ? 'd/3' : 'b/4') : vfKeyOf(ev, part.clef)],
              duration: p.code + (p.dots ? 'd' : '') + (isRest ? 'r' : ''),
              auto_stem: true
            });
            if (p.dots) VF.Dot.buildAndAttach([sn], { all: true });
            if (!isRest && k === 0 && !ev.tiedFrom && (ev.label || ev.lyric)) labels.push({ sn, ev });
            sn._line = line;
            if (!isRest && prevNote[pi] && (k > 0 || ev.tiedFrom)) ties.push([prevNote[pi], sn]);
            prevNote[pi] = isRest ? null : sn;
            ev._vf.push(sn);
            notes.push(sn);
          });
        });
        column.push({ stave, notes, m, labels });
      });

      // Line up every part's notes in this bar
      const start = Math.max(...column.map(c => c.stave.getNoteStartX()));
      column.forEach(c => c.stave.setNoteStartX(start));
      column.forEach(c => c.stave.draw());
      const voices = [];
      column.forEach(c => {
        if (!c.notes.length) return;
        const v = new VF.Voice({ num_beats: c.m.time.num, beat_value: c.m.time.den }).setMode(VF.Voice.Mode.SOFT);
        v.addTickables(c.notes);
        c.notes.forEach(n => n.setStave(c.stave));
        VF.Accidental.applyAccidentals([v], c.m.key);
        c.voice = v;
        c.beams = VF.Beam.generateBeams(c.notes, { groups: VF.Beam.getDefaultBeamGroups(Solfa.timeStr(c.m.time)) });
        voices.push(v);
      });
      if (voices.length) {
        const fmt = new VF.Formatter();
        voices.forEach(v => fmt.joinVoices([v]));
        const avail = column[0].stave.getNoteEndX() - start - 12;
        fmt.format(voices, Math.max(40, avail));
        column.forEach(c => {
          if (!c.voice) return;
          c.voice.draw(ctx, c.stave);
          c.beams.forEach(b => b.setContext(ctx).draw());
          drawLabels(ctx, c, opts);
        });
      }

      if (multi) {
        const top = column[0].stave;
        const bottom = column[column.length - 1].stave;
        if (col === 0) {
          new VF.StaveConnector(top, bottom).setType(VF.StaveConnector.type.BRACKET).setContext(ctx).draw();
          new VF.StaveConnector(top, bottom).setType(VF.StaveConnector.type.SINGLE_LEFT).setContext(ctx).draw();
        }
        new VF.StaveConnector(top, bottom)
          .setType(i === nM - 1 ? VF.StaveConnector.type.BOLD_DOUBLE_RIGHT : VF.StaveConnector.type.SINGLE_RIGHT)
          .setContext(ctx).draw();
      }
    }

    ties.forEach(([a, b]) => {
      const tie = (f, l) => new VF.StaveTie({ first_note: f, last_note: l, first_indices: [0], last_indices: [0] }).setContext(ctx).draw();
      if (a._line === b._line) tie(a, b);
      else { tie(a, null); tie(null, b); }
    });

    return { errors, staves };
  }

  return { renderScore };
})();
