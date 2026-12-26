// Regresi aturan catur + jembatan UCI Stockfish 19 (mock biner native — jalankan: node tools/engine-test.js)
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
    appendChild(c) { this.children.push(c); },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); },
    setAttribute(k, v) { (this.attrs || (this.attrs = {}))[k] = v; },
    getAttribute(k) { return this.attrs ? this.attrs[k] : undefined; },
    querySelectorAll() { return []; },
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
const store = {};
ctx.localStorage = {
  getItem: k => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};

// Mock UCI: balas uciok/readyok, lalu beri bestmove legal pertama untuk posisi yang dikirim.
// 'go ponder' tidak mengirim bestmove sampai ponderhit / stop (sesuai perilaku Stockfish 19).
let lastFen = null, mockActive = false;
function mockBest(){
  return vm.runInContext(`(()=>{
    const all = legalMoves(board, turn, {castling,ep,halfmove,fullmove});
    const promo = all.find(m => m.promo === 'q') || all[0];
    return moveLabel(promo).toLowerCase().replace('=', ''); // format UCI: f7f8q
  })()`, ctx);
}
function mockBestForFen(fen){
  if (!fen) return mockBest();
  const p = fen.split(' '), cr = p[2];
  const b = p[0].split('/').map(row => {
    const out = [];
    for (const ch of row) {
      if (/\d/.test(ch)) for (let i = 0; i < +ch; i++) out.push(null);
      else out.push((ch === ch.toUpperCase() ? 'w' : 'b') + ch.toUpperCase());
    }
    return out;
  });
  const st = {
    castling: { wK: cr.includes('K'), wQ: cr.includes('Q'), bK: cr.includes('k'), bQ: cr.includes('q') },
    ep: p[3] === '-' ? null : { r: 8 - parseInt(p[3][1], 10), c: p[3].charCodeAt(0) - 97 },
    halfmove: parseInt(p[4] || '0', 10), fullmove: parseInt(p[5] || '1', 10)
  };
  return vm.runInContext(`(()=>{
    const all = legalMoves(${JSON.stringify(b)}, '${p[1]}', ${JSON.stringify(st)});
    const promo = all.find(m => m.promo === 'q') || all[0];
    return moveLabel(promo).toLowerCase().replace('=', '');
  })()`, ctx);
}
function mockInfo(maxD, best){
  for (let d = 1; d <= maxD; d++) {
    ctx.window.stockfishLine('info depth ' + d + ' score cp 25 nodes ' + (d * 100) + ' nps 100000 time 1 pv ' + best);
  }
}
ctx.stockfishBridge = {
  isAvailable: () => true,
  uci: cmd => {
    if (cmd === 'uci') return ctx.window.stockfishLine('uciok');
    if (cmd === 'isready') return ctx.window.stockfishLine('readyok');
    if (cmd.indexOf('position fen ') === 0) lastFen = cmd.slice('position fen '.length);
    if (cmd === 'go ponder') {
      mockActive = true;
      mockInfo(3, mockBestForFen(lastFen)); // ponder berjalan tanpa bestmove sampai ponderhit/stop
      return;
    }
    if (cmd === 'ponderhit' || cmd === 'stop') {
      if (!mockActive) return;
      mockActive = false;
      const best = mockBestForFen(lastFen);
      mockInfo(30, best);
      ctx.window.stockfishLine('bestmove ' + best);
      return;
    }
    if (cmd.indexOf('go depth ') === 0) {
      mockActive = true;
      const maxD = parseInt(cmd.split(' ')[2], 10);
      const best = mockBestForFen(lastFen);
      mockInfo(maxD, best);
      mockActive = false;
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

  // Set bidak klasik (Cburnett SVG): putih isi #fff + tepi hitam, hitam abu gelap #4a4a4a,
  // keduanya sedikit timbul lewat drop-shadow
  const fs = require('fs');
  const path = require('path');
  const dir = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'pieces');
  for (const c of ['w', 'b']) for (const p of ['K', 'Q', 'R', 'B', 'N', 'P']) {
    const svg = fs.readFileSync(path.join(dir, c + p + '.svg'), 'utf8');
    const stroke = c === 'w' ? '#000' : '#4a4a4a';
    if (!svg.includes('<svg') || !svg.includes('stroke="' + stroke + '"')) {
      throw new Error('SVG bidak invalid: ' + c + p);
    }
    if (c === 'w' && !svg.includes('fill="#fff"')) throw new Error('Bidak putih tanpa isi putih: ' + p);
    if (c === 'b' && (svg.includes('fill="#fff"') || svg.includes('#000') ||
        !svg.includes('<svg fill="#4a4a4a"'))) {
      throw new Error('Bidak hitam belum seluruhnya abu (termasuk pion/benteng): ' + p);
    }
  }
  if (!html.includes('pieces/\' + p + \'.svg') || !html.includes('drop-shadow(') ||
      !html.includes('background: #e9d7b7;')) {
    throw new Error('index.html belum memakai SVG bidak / efek timbul / latar baris dimakan terang');
  }
  const statusCss = html.split('.status-bar {')[1].split('}')[0];
  if (!statusCss.includes('height: 60px') || statusCss.includes('flex-wrap: wrap') ||
      !html.includes('text-overflow: ellipsis;')) {
    throw new Error('Status bar belum tinggi tetap / satu baris — papan bisa naik turun');
  }
  console.log('Bidak klasik SVG + status bar tinggi tetap OK');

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

  // Regresi race condition stop -> bestmove basi (kasus "Langkah Stockfish tak valid: e5d4"):
  // bestmove dari pencarian dibatalkan tidak boleh dianggap jawaban pencarian berikutnya.
  const origUci = ctx.stockfishBridge.uci;
  const cmds = [];
  let legalBest = null, respond = false;
  ctx.stockfishBridge.uci = cmd => {
    cmds.push(cmd);
    if (respond && cmd.indexOf('go depth ') === 0) {
      ctx.window.stockfishLine('info depth 1 score cp 10 nodes 100 nps 120000 time 1 pv ' + legalBest);
      ctx.window.stockfishLine('bestmove ' + legalBest);
    }
  };
  ev(`board = initialBoard(); turn='w'; castling={wK:true,wQ:true,bK:true,bQ:true};
      ep=null; halfmove=0; fullmove=1;`);
  const fenA = ev('boardToFen()');
  const pCancel = ev(`sfSearch('${fenA}',{maxDepth:20,minDepth:18,minThinkMs:100,softMs:200},null)`);
  ev('sfCancel()'); // kirim stop; bestmove lama belum tiba
  // Posisi B: setelah 1.e4 e5 2.d4 exd4 3.Qxd4 (e5d4 tidak legal lagi)
  ev(`board = ${JSON.stringify([
    ['bR','bN','bB','bQ','bK','bB','bN','bR'],
    ['bP','bP','bP','bP',null,'bP','bP','bP'],
    [null,null,null,null,null,null,null,null],
    [null,null,null,null,null,null,null,null],
    [null,null,null,'wQ',null,null,null,null],
    [null,null,null,null,null,null,null,null],
    ['wP','wP','wP',null,null,'wP','wP','wP'],
    ['wR','wN','wB',null,'wK','wB','wN','wR']
  ])}; turn='b'; castling={wK:true,wQ:true,bK:true,bQ:true}; ep=null; halfmove=0; fullmove=3;`);
  const fenB = ev('boardToFen()');
  legalBest = vm.runInContext(`(()=>{
    const all = legalMoves(board, turn, {castling,ep,halfmove,fullmove});
    return moveLabel(all[0]).toLowerCase().replace('=', '');
  })()`, ctx);
  const pNew = ev(`sfSearch('${fenB}',{maxDepth:20,minDepth:18,minThinkMs:100,softMs:200},null)`);
  if (cmds.some(c => c.indexOf('position fen ' + fenB) === 0)) {
    throw new Error('Pencarian baru dikirim sebelum bestmove pembatalan tiba');
  }
  // Bestmove basi dari posisi A tiba setelah pencarian B dibuat
  respond = true;
  ctx.window.stockfishLine('info depth 24 score cp 40 nodes 2311268 pv e5d4');
  ctx.window.stockfishLine('bestmove e5d4');
  await new Promise(r => setImmediate(r)); // prev.then(begin) berjalan sebagai microtask
  // startSearch dikirim setelah bestmove pencarian lama menutup promise
  if (!cmds.some(c => c.indexOf('position fen ' + fenB) === 0)) {
    throw new Error('Pencarian baru tidak dimulai setelah bestmove basi dibuang');
  }
  const r2 = await pNew;
  await pCancel;
  if (!r2 || r2.uci === 'e5d4' || r2.fen !== fenB || !ev(`uciToMove('${r2.uci}')`)) {
    throw new Error('bestmove basi bocor ke pencarian baru: ' + JSON.stringify(r2));
  }
  // sfCancel saat idle tidak boleh mengunci pencarian berikutnya (akar masalah stuck)
  ev('sfCancel()');
  const cmdsBefore = cmds.length;
  const pAfter = ev(`sfSearch('${fenB}',{maxDepth:20,minDepth:18,minThinkMs:100,softMs:200},null)`);
  if (!cmds.slice(cmdsBefore).some(c => c.indexOf('position fen ' + fenB) === 0)) {
    throw new Error('sfCancel saat idle menghalangi pencarian berikutnya');
  }
  const rAfter = await pAfter;
  if (!rAfter || !ev(`uciToMove('${rAfter.uci}')`)) throw new Error('Pencarian setelah idle cancel gagal');
  ctx.stockfishBridge.uci = origUci;
  console.log('Serialisasi stop/bestmove + idle cancel OK:', r2.uci, '|', rAfter.uci, 'untuk', fenB);

  // Status progres langsung (sfLive) melaporkan kedalaman/node/nps saat mencari
  ev(`resetGame(); playerSide='b'; cpuSide='w';`);
  const live = ev(`(()=>{ let snap=null; const pr=sfSearch(boardToFen(),{maxDepth:20,minDepth:18,minThinkMs:100,softMs:200},()=>{snap=sfLive();},null);
    return pr.then(()=>snap); })()`);
  const liveSnap = await live;
  if (!liveSnap || !liveSnap.depth || !liveSnap.nodes || !liveSnap.nps) {
    throw new Error('sfLive tidak melaporkan progres: ' + JSON.stringify(liveSnap));
  }
  console.log('sfLive OK:', JSON.stringify(liveSnap));
  if (html.includes('Stockfish 19 menyiapkan analisa...') || ev('typeof sfStatus') !== 'function') {
    throw new Error('Status transisi UCI belum diperbaiki');
  }
  const stIdle = ev('sfStatus()');
  if (!stIdle || typeof stIdle.phase !== 'string' || typeof stIdle.ms !== 'number') {
    throw new Error('sfStatus tidak valid: ' + JSON.stringify(stIdle));
  }
  const statusUci = ctx.stockfishBridge.uci;
  ctx.stockfishBridge.uci = () => {}; // tahan bestmove supaya status 'cancelling' teramati
  const pendingStatus = ev(`sfSearch('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',{maxDepth:20,minDepth:18,minThinkMs:100,softMs:200},null)`);
  ev('sfCancel()');
  if (ev('sfStatus().phase') !== 'cancelling') throw new Error('sfStatus tidak mendeteksi pembatalan');
  ctx.stockfishBridge.uci = statusUci;
  ctx.window.stockfishLine('bestmove a2a3');
  await pendingStatus;
  console.log('sfStatus transisi OK:', JSON.stringify(stIdle));

  // Pembukaan: 6 langkah pertama pencarian ringan & cepat, plafon keras 10 dtk / ponder 60 dtk
  ev(`resetGame(); playerSide='w'; cpuSide='b';`);
  const openPlan = ev('sfPlan()');
  if (!openPlan.opening || openPlan.maxDepth > 20 || openPlan.maxThinkMs > 5000 ||
      openPlan.maxThinkMs < 1000 || openPlan.ponderThinkMs !== 5000) {
    throw new Error('sfPlan pembukaan tidak ringan: ' + JSON.stringify(openPlan));
  }
  ev(`moveHistory = new Array(5).fill(null);`);
  if (!ev('sfPlan().opening')) throw new Error('Pembukaan harus berlaku sampai 6 langkah');
  console.log('sfPlan pembukaan OK:', JSON.stringify(openPlan));

  // Setelah 6 langkah: kedalaman tinggi + mikir 10 dtk, pondering 60 dtk (tanpa mode lama)
  ev(`moveHistory = new Array(6).fill(null);`);
  const plan = ev('sfPlan()');
  if (plan.opening || plan.minDepth < 20 || plan.maxDepth < 24 ||
      plan.maxThinkMs !== 10000 || plan.ponderThinkMs !== 60000 ||
      plan.softMs > 10000 || plan.minThinkMs > plan.softMs) {
    throw new Error('sfPlan tidak memenuhi target akurasi / plafon: ' + JSON.stringify(plan));
  }
  if (html.includes('maxAccBtn') || ev('typeof maxAccuracyMode') !== 'undefined') {
    throw new Error('Mode akurasi lama masih ada');
  }
  console.log('sfPlan OK:', JSON.stringify(plan));

  // Rumus akurasi (chess.com): 0cp=100%, ~0.22cp=99%, ~0.9cp=96%
  if (ev('accPct(0)') < 99.99 || ev('accPct(0.22)') < 98.9 || ev('accPct(0.9)') < 95.5 || ev('accPct(0.9)') > 96.5) {
    throw new Error('Rumus akurasi tidak sesuai');
  }
  console.log('accPct OK:', ev('[accPct(0),accPct(0.22),accPct(0.9),accPct(10)].map(x=>x.toFixed(1)).join(", ")'));
  ev('resetGame()'); // arsipkan partai uji sebelumnya, mulai catatan baru
  ev("recordMove('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1','e2e4','w',25,28,5000000)");
  if (ev('loadGames()[0].moves.length') !== 1) throw new Error('Riwayat partai tidak tersimpan');
  console.log('Riwayat tersimpan OK:', ev('JSON.stringify(loadGames()[0].moves[0])'));

  // sfAnalyze: MultiPV sementara, kumpulkan semua PV, lalu pulihkan MultiPV 1
  const anCmds = [];
  ctx.stockfishBridge.uci = c => {
    anCmds.push(c);
    if (c.indexOf('go depth ') === 0) {
      for (let k = 1; k <= 8; k++) {
        const pv = 'e' + (1 + k) + 'e4 a7a6';
        ctx.window.stockfishLine('info depth 16 seldepth 20 multipv ' + k + ' score cp ' + (60 - k * 5) +
          ' nodes 1000000 nps 1000000 time 1000 pv ' + pv);
      }
      ctx.window.stockfishLine('bestmove e2e4');
    }
  };
  const aRes = await ev(`sfAnalyze('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',16,8)`);
  if (!aRes || !aRes.info || !aRes.info[1] || !aRes.info[8]) throw new Error('sfAnalyze gagal mengumpulkan MultiPV');
  if (!anCmds.includes('setoption name MultiPV value 8') || anCmds[anCmds.length - 1] !== 'setoption name MultiPV value 1') {
    throw new Error('sfAnalyze tidak memulihkan MultiPV 1');
  }
  ctx.stockfishBridge.uci = origUci;
  console.log('sfAnalyze OK: depth', aRes.depth, '| multipv', Object.keys(aRes.info).length, '| MultiPV 1 dipulihkan');

  // Plafon keras 10 dtk untuk mikir & analisa; pondering boleh sampai 60 dtk
  const timeouts = [];
  const realSetTimeout = ctx.setTimeout;
  ctx.setTimeout = (fn, ms) => { timeouts.push(ms); return realSetTimeout(fn, ms); };
  await ev(`sfAnalyze('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',16,8)`);
  if (!timeouts.includes(10000) || timeouts.some(ms => ms > 10000)) {
    ctx.setTimeout = realSetTimeout;
    throw new Error('Plafon mikir/analisa melanggar 10 dtk: ' + JSON.stringify(timeouts));
  }
  timeouts.length = 0;
  const pCap = ev(`sfPonder('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', {maxThinkMs:60000, maxDepth:34}, 'c7c5')`);
  if (!timeouts.includes(60000)) {
    ctx.setTimeout = realSetTimeout;
    throw new Error('Plafon pondering bukan 60 dtk: ' + JSON.stringify(timeouts));
  }
  ev('sfCancel()');
  await new Promise(r => realSetTimeout(r, 30));
  ctx.window.stockfishLine('bestmove c7c5');
  await pCap;
  ctx.setTimeout = realSetTimeout;
  console.log('Plafon mikir 10 dtk / ponder 60 dtk OK');

  // Posisi partai berjalan tersimpan & dipulihkan setelah app dihentikan/dibuka ulang
  ev(`resetGame(); saveLive(); board[6][4]=null;`);
  if (!ev('restoreLive()') || ev('boardToFen()') !== 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1') {
    throw new Error('restoreLive gagal memulihkan papan');
  }
  console.log('restoreLive OK: papan dipulihkan dari localStorage');

  // Pondering: 'go ponder' menunggu (tanpa bestmove), sfLive null, sfPonderLive aktif,
  // dan ponderhit melanjutkan kedalaman yang sudah terkumpul tanpa mengulang dari nol
  ev(`resetGame(); playerSide='w'; cpuSide='b';`);
  const ponderFen = ev("fenAfterUci('e2e4')");
  if (ponderFen !== 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1') {
    throw new Error('fenAfterUci salah: ' + ponderFen);
  }
  const ponderProm = ev(`sfPonder('${ponderFen}', {maxThinkMs:60000, maxDepth:34}, 'c7c5')`);
  if (!ev('sfPonderMatch("c7c5")') || ev('sfPonderMatch("e7e5")')) {
    throw new Error('sfPonderMatch gagal membedakan prediksi');
  }
  if (ev('sfLive()') !== null || !ev('sfPonderLive()')) {
    throw new Error('sfLive/sfPonderLive salah saat pondering');
  }
  if (!ev('sfCandidates(ponderStateAfter("e2e4")).length')) {
    throw new Error('Hasil ponder tidak mengisi kandidat/panah');
  }
  let hitResolved = false;
  ponderProm.then(() => { hitResolved = true; });
  const hitPlan = Object.assign(ev('sfPlan()'), { maxThinkMs: 10000 });
  const hitRes = await ev(`sfPonderHit(${JSON.stringify(hitPlan)}, null, null, '${ponderFen}')`);
  await new Promise(r => setImmediate(r));
  if (!hitResolved || !hitRes || hitRes.fen !== ponderFen || hitRes.depth < 30) {
    throw new Error('ponderhit gagal melanjutkan pencarian: ' + JSON.stringify(hitRes));
  }
  console.log('sfPonder / ponderhit OK: depth', hitRes.depth,
    '| kandidat ponder', ev('sfCandidates(ponderStateAfter("e2e4")).length'), '| fen', hitRes.fen);

  // Integrasi: startPonder → panah biru prediksi → langkah pemain cocok → doPlayerMove memakai ponderhit
  ev(`resetGame(); playerSide='w'; cpuSide='b';`);
  ev(`(()=>{ const b0=boardToFen(); startPonder('e2e4', fenAfterUci('e2e4'), b0); })()`);
  if (!ev('thinkingArrowsPonder') || !ev('ponderPosition') || !ev('sfHistoryUcis().length') || !ev('thinkingArrows.length')) {
    throw new Error('Panah pondering tidak terisi dari kandidat posisi prediksi');
  }
  const pLines = ev("document.getElementById('arrowLayer').children.filter(c=>c.getAttribute('stroke-dasharray')).length");
  if (pLines !== 1) throw new Error('Panah pondering harus putus-putus biru, dapat ' + pLines);
  const pPred = ev("moveLabel(ponderPosition.predictedMove)");
  if (pPred !== 'e2e4') throw new Error('Langkah prediksi ponder salah: ' + pPred);
  ev(`doPlayerMove(uciToMove('e2e4'))`);
  if (ev('thinkingArrowsPonder') || ev('ponderPosition')) {
    throw new Error('Panah pondering belum dibersihkan setelah langkah pemain');
  }
  const hit2 = await ev('ponderHit.promise');
  if (!hit2 || hit2.fen !== ponderFen) throw new Error('doPlayerMove tidak memakai hasil ponderhit');
  console.log('doPlayerMove ponderhit + panah pondering OK');

  // Bidak yang dimakan tiap sisi tampil di baris pemain/CPU & ikut undo
  ev(`resetGame(); playerSide='w'; cpuSide='b';
      board=initialBoard(); turn='w'; castling={wK:true,wQ:true,bK:true,bQ:true}; ep=null; halfmove=0; fullmove=1;
      board[6][4]=null; board[4][4]='wP'; board[1][3]=null; board[3][3]='bP';
      moveHistory=[]; moveList=[];
      const m=legalMoves(board,turn,{castling,ep,halfmove,fullmove}).find(x=>moveLabel(x)==='e4d5');
      moveHistory.push(cloneState()); applyMove(m); render();`);
  const caps = ev('capturedBySide()');
  if (!caps.b || caps.b.length !== 1 || caps.b[0] !== 'bP' || caps.w.length !== 0) {
    throw new Error('Bidak dimakan salah: ' + JSON.stringify(caps));
  }
  if (!ev("document.getElementById('capBottom').innerHTML.includes('pieces/bP.svg')") ||
      !ev("document.getElementById('capBottom').innerHTML.includes('Kamu')")) {
    throw new Error('UI bidak dimakan tidak menampilkan tangkapan pemain');
  }
  ev('restoreState(moveHistory.pop()); render();');
  if (ev('capturedBySide().b.length') !== 0) throw new Error('Undo tidak menghapus bidak dimakan');
  console.log('Bidak dimakan (pemain/CPU + undo) OK');

  console.log('SEMUA TEST LULUS');
})().catch(e => { console.error(e); process.exit(1); });
