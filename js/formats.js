// The notations the converter can read and write, all going through the same score model
const Formats = (() => {
  const LIST = [
    { id: 'solfa', name: 'Tonic solfa', title: 'Your tonic solfa', ext: 'txt',
      placeholder: '| d : r : m : f | s : - : - : - ||' },
    { id: 'letters', name: 'Letter names (C D E)', title: 'Your letter names', ext: 'txt',
      placeholder: '| C4 : D4 : E4 : F4 | G4 : - : - : - ||' },
    { id: 'numbers', name: 'Numbered notation (1 2 3)', title: 'Your numbered notation', ext: 'txt',
      placeholder: '| 1 : 2 : 3 : 4 | 5 : - : - : - ||' },
    { id: 'abc', name: 'ABC notation', title: 'Your ABC notation', ext: 'abc',
      placeholder: 'X:1\nT:My tune\nM:4/4\nL:1/4\nK:C\nC D E F | G4 |]' }
  ];
  const TARGETS = [{ id: 'staff', name: 'Staff notation only' }, ...LIST];
  const byId = id => TARGETS.find(f => f.id === id);

  function read(kind, text, defaults) {
    return kind === 'abc' ? ABC.parse(text, defaults) : Solfa.parse(text, defaults, kind);
  }

  function write(kind, score, opts = {}) {
    return kind === 'abc' ? ABC.write(score, opts) : Solfa.write(score, null, kind);
  }

  return { LIST, TARGETS, byId, read, write };
})();
