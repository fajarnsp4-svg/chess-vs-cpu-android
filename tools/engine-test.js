// Regresi aturan catur + jembatan UCI Stockfish 19 (tanpa biner native)
const fs = require('fs');
const vm = require('vm');

const html = fs.readFileSync('app/src/main/assets/index.html', 'utf8');
const engineJs = fs.readFileSync('app/src/main/assets/engine.js', 'utf8');
const sfJs = fs.readFileSync('app/src/main/assets/stockfish.js', 'utf8');
const inlineJs = html.split('<script>')[1].split('</script>')[0];

function makeEl(id) {
  return {
    id, innerHTML: '', textContent: '', value: id === 'side' ? 'w' : '',
    selectedIndex: 0, options: [], dataset: {},
    style: { setProperty() {} }, classList: { add() {}, remove() {} },
    listeners: {}, addEventListener(ev, fn) { (this.listeners[ev] = fn); },
    appendChild() {}, removeChild() {}, setAttribute() {}, querySelectorAll() { return []; },
    firstChild: null, tagName: '', children: [], scrollTop: 0, scrollHeight: 0
  };
}
const els = {};
const document = {
  getElementById(id) { return els[id] || (els[id] = makeEl(id)); },
  createElement() { return makeEl('tmp'); },
  createElementNS() { return makeEl('svg'); }
};

const ctx = {
  document, console, Math, Map, Int32Array, setTimeout, clearTimeout, setInterval, clearInterval,
  performance: { now: () => Date.now() }
};
ctx.window = ctx;
ctx.navigator = { hardwareConcurrency: 8 };

// Mock UCI: balas uciok/readyok, lalu beri bestmove legal pertama untuk posisi yang dikirim
let lastFen = null;
ctx.stockfishBridge = {
  isAvailable: () => true,
  uci: cmd => {
    if (cmd === 'uci') return ctx.window.stockfishLine('uciok');
    if (cmd === 'isready') return ctx.window.stockfishLine('readyok');
    if (cmd.indexOf('position fen ') === 0) lastFen = cmd.slice('position fen '.length);
    if (cmd.indexOf('go depth ') === 0) {
      const maxD = parseInt(cmd.split(' ')[2], 10);
      const best = vm.runInContext(`(()=>{
        const all = legalMoves(board, turn, {castling,ep,halfmove,fullmove});
        const promo = all.find(m => m.promo === 'q') || all[0];
        return moveLabel(promo).toLowerCase().replace('=', ''); // format UCI: f7f8q
      })()`, ctx);
      for (let d = 1; d <= maxD; d++) {
        ctx.window.stockfishLine('info depth ' + d + ' score cp 25 nodes ' + (d * 100) + ' pv ' + best);
      }
      ctx.window.stockfishLine('bestmove ' + best);
    }
  }
};

vm.createContext(ctx);
vm.runInContext(engineJs, ctx, { filename: 'engine.js' });
vm.runInContext(sfJs, ctx, { filename: 'stockfish.js' });
vm.runInContext(inlineJs, ctx, { filename: 'index.html' });
const ev = expr => vm.runInContext(expr, ctx);

const perft = vm.runInContext(`(function perft(b,color,st,depth){
    if(depth===0) return 1;
    const ms = legalMoves(b,color,st);
    if(depth===1) return ms.length;
    let n=0;
    for(const m of ms){ const r=makeMoveOn(b,m,st); n+=perft(r.b,color==='w'?'b':'w',r.state,depth-1); }
    return n;
  })`, ctx);

(async () => {
  const st0 = { castling: { wK: true, wQ: true, bK: true, bQ: true }, ep: null, halfmove: 0, fullmove: 1 };
  const b0 = ev('initialBoard()');
  const p1 = perft(b0, 'w', st0, 1), p2 = perft(b0, 'w', st0, 2), p3 = perft(b0, 'w', st0, 3);
  console.log('perft:', p1, p2, p3);
  if (p1 !== 20 || p2 !== 400 || p3 !== 8902) throw new Error('perft mismatch');

  // Kiwipete: rokade, en passant, pin
  const kiwi = [
    ['bR',null,null,null,'bK',null,null,'bR'],
    ['bP',null,'bP','bP','bQ','bP','bB',null],
    ['bB','bN',null,null,'bP','bN','bP',null],
    [null,null,null,'wP','wN',null,null,null],
    [null,'bP',null,null,'wP',null,null,null],
    [null,null,'wN',null,null,'wQ',null,'bP'],
    ['wP','wP','wP','wB','wB','wP','wP','wP'],
    ['wR',null,null,null,'wK',null,null,'wR']
  ];
  const kp1 = perft(kiwi, 'w', st0, 1), kp2 = perft(kiwi, 'w', st0, 2);
  console.log('kiwipete perft:', kp1, kp2);
  if (kp1 !== 48 || kp2 !== 2039) throw new Error('kiwipete perft mismatch');

  // FEN & pemetaan UCI
  ev(`board = initialBoard(); turn='w'; castling={wK:true,wQ:true,bK:true,bQ:true}; ep=null; halfmove=0; fullmove=1;`);
  const fen0 = ev('boardToFen()');
  if (fen0 !== 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1') throw new Error('FEN awal salah: ' + fen0);
  const mapped = ev(`(()=>{
    for(const m of legalMoves(board,turn,{castling,ep,halfmove,fullmove})){
      const uci = moveLabel(m).toLowerCase().replace('=', '');
      if(!uciToMove(uci)) return uci;
    }
    return null;
  })()`);
  if (mapped) throw new Error('uciToMove gagal: ' + mapped);

  ev('board = ' + JSON.stringify(kiwi) + ';');
  const kiwiFen = ev('boardToFen()');
  if (kiwiFen !== 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1') throw new Error('FEN kiwipete salah: ' + kiwiFen);
  console.log('FEN + uciToMove OK');

  // cpuMove lewat UCI Stockfish (mock)
  ev(`resetGame(); playerSide='b'; cpuSide='w';`);
  await ev('cpuMove(gameToken)');
  if (ev('moveList.length') !== 1) throw new Error('cpuMove gagal');
  console.log('Stockfish UCI cpuMove:', ev('moveList'), '|', els.thinking.textContent, '|', lastFen);

  // Regresi promosi: UCI "f7f8q" vs moveLabel "f7f8=Q"
  const promoBoard = Array.from({length:8}, () => Array(8).fill(null));
  promoBoard[0][7] = 'bK'; // h8
  promoBoard[4][4] = 'wK'; // e5
  promoBoard[1][5] = 'wP'; // f7
  ev(`board = ${JSON.stringify(promoBoard)}; turn='w';
      castling={wK:false,wQ:false,bK:false,bQ:false}; ep=null; halfmove=0; fullmove=60;
      moveHistory=[]; moveList=[]; gameOver=false; playerSide='b'; cpuSide='w';`);
  if (ev("uciToMove('f7f8q').promo") !== 'q') throw new Error('uciToMove promosi gagal');
  await ev('cpuMove(gameToken)');
  const afterPromo = ev("board[0][5]"); // f8 = queen putih
  if (afterPromo !== 'wQ') throw new Error('cpuMove promosi gagal: ' + afterPromo);
  console.log('Promosi UCI OK:', ev('moveList'), '|', els.thinking.textContent);

  console.log('SEMUA TEST LULUS');
})().catch(e => { console.error(e); process.exit(1); });
