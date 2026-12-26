const fs = require('fs');
const vm = require('vm');

const html = fs.readFileSync('app/src/main/assets/index.html', 'utf8');
const engineJs = fs.readFileSync('app/src/main/assets/engine.js', 'utf8');
const js = engineJs + '\n' + html.split('<script>')[1].split('</script>')[0];

function makeEl(id) {
  return {
    id, innerHTML: '', textContent: '', value: id === 'side' ? 'w' : '',
    selectedIndex: 0, options: [], dataset: {},
    style: { setProperty() {} },
    classList: { add() {}, remove() {} },
    listeners: {},
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
    appendChild() {}, removeChild() {},
    setAttribute() {}, querySelectorAll() { return []; },
    firstChild: null, tagName: '', children: [],
    scrollTop: 0, scrollHeight: 0
  };
}
const els = {};
const document = {
  getElementById(id) { return els[id] || (els[id] = makeEl(id)); },
  createElement() { return makeEl('tmp'); },
  createElementNS() { return makeEl('svg'); }
};
const ctx = { document, html, fs, performance: { now: () => Date.now() }, console, Math, Map, Int32Array, setTimeout };
vm.createContext(ctx);
vm.runInContext(js, ctx, { filename: 'index.html' });

const check = `
function perft(b, color, st, depth){
  if(depth===0) return 1;
  const ms = legalMoves(b, color, st);
  if(depth===1) return ms.length;
  let n=0;
  for(const m of ms){ const r=makeMoveOn(b,m,st); n+=perft(r.b, color==='w'?'b':'w', r.state, depth-1); }
  return n;
}
const st0 = {castling:{wK:true,wQ:true,bK:true,bQ:true}, ep:null, halfmove:0, fullmove:1};
const b0 = initialBoard();
const p1 = perft(b0,'w',st0,1), p2 = perft(b0,'w',st0,2), p3 = perft(b0,'w',st0,3);
console.log('perft:', p1, p2, p3);
if(p1!==20 || p2!==400 || p3!==8902) throw new Error('perft mismatch');
if(evaluate(b0)!==0) throw new Error('initial eval != 0: '+evaluate(b0));

// Kiwipete position perft(2)=2039 (castling, en passant, pins)
// Kiwipete: r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1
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
const stK = {castling:{wK:true,wQ:true,bK:true,bQ:true}, ep:null, halfmove:0, fullmove:1};
const kp1 = perft(kiwi,'w',stK,1), kp2 = perft(kiwi,'w',stK,2);
console.log('kiwipete perft:', kp1, kp2);
if(kp1!==48 || kp2!==2039) throw new Error('kiwipete perft mismatch');
function perftFastCheck(b, color, st, depth){
  if(depth===0) return 1;
  const ms = legalMovesFast(b, color, st);
  if(depth===1) return ms.length;
  let n=0;
  for(const m of ms) withMoveFast(b,m,st,()=>{ n += perftFastCheck(b, color==='w'?'b':'w', st, depth-1); });
  return n;
}
const fp3 = perftFastCheck(b0,'w',{castling:{wK:true,wQ:true,bK:true,bQ:true}, ep:null, halfmove:0, fullmove:1},3);
const fkp2 = perftFastCheck(kiwi,'w',{castling:{wK:true,wQ:true,bK:true,bQ:true}, ep:null, halfmove:0, fullmove:1},2);
if(fp3!==8902 || fkp2!==2039) throw new Error('in-place make/unmake perft mismatch: '+fp3+' '+fkp2);
console.log('fast make/unmake perft:', fp3, fkp2);

// search smoke test (Max level only, short budget)
{
  const t0 = performance.now();
  const m = await pickCpuMoveIterative(24, 600);
  const ms = legalMoves(board, cpuSide, {castling:{...castling}, ep:ep?{...ep}:null, halfmove, fullmove});
  if(!m) throw new Error('no move at max level');
  if(!ms.some(x=>sameMove(x,m))) throw new Error('illegal move at max level');
  console.log('max level ->',squareName(m.from.r,m.from.c)+squareName(m.to.r,m.to.c),lastSearchInfo,'in',Math.round(performance.now()-t0),'ms');
}
const reachedDepth = parseInt(String(lastSearchInfo).slice(1), 10);
if(!(reachedDepth >= 4)) throw new Error('depth too low for optimized engine: '+lastSearchInfo+' (parsed '+reachedDepth+')');

// Mate in 1: 6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1 -> Re8#
board = [
  [null,null,null,null,null,null,'bK',null],
  [null,null,null,null,null,'bP','bP','bP'],
  [null,null,null,null,null,null,null,null],
  [null,null,null,null,null,null,null,null],
  [null,null,null,null,null,null,null,null],
  [null,null,null,null,null,null,null,null],
  [null,null,null,null,null,'wP','wP','wP'],
  [null,null,null,null,'wR',null,'wK',null]
];
turn='w'; cpuSide='w'; castling={wK:false,wQ:false,bK:false,bQ:false}; ep=null; halfmove=0; fullmove=1;
const mateMove = await pickCpuMoveIterative(3, 1000);
console.log('mate-in-1 ->', squareName(mateMove.from.r,mateMove.from.c)+squareName(mateMove.to.r,mateMove.to.c), lastSearchInfo);
if(mateMove.from.r!==7 || mateMove.from.c!==4 || mateMove.to.r!==0 || mateMove.to.c!==4) throw new Error('missed mate in 1');

// progress callback test + persistent thinking status after search completes
const events = [];
board = initialBoard(); turn='b'; cpuSide='b';
castling={wK:true,wQ:true,bK:true,bQ:true}; ep=null; halfmove=0; fullmove=1;
await pickCpuMoveIterative(4, 300, info=>{
  events.push(info);
  setThinkingArrows(info.cands, info);
});
const statusAfter = thinkingEl.textContent;
clearThinking();
if(!events.some(e=>e.cands && e.cands.length)) throw new Error('progress callback missing candidate arrows');
if(!events.some(e=>e.depth && e.best)) throw new Error('progress callback missing depth/best');
if(!/^CPU d[0-9]+ [(][0-9]+[/][0-9]+[)] - [a-h][1-8][a-h][1-8] · [0-9]+ms · [0-9]+n/.test(statusAfter)) throw new Error('thinking status text missing: '+statusAfter);
if(thinkingEl.textContent !== statusAfter) throw new Error('thinking status lost after search: '+thinkingEl.textContent);
console.log('arrow progress events:', events.length, '| status:', thinkingEl.textContent);

// SAN move list (internal state; panel removed by request)
board = initialBoard(); turn='w'; cpuSide='b';
castling={wK:true,wQ:true,bK:true,bQ:true}; ep=null; halfmove=0; fullmove=1;
moveList = [];
const before = cloneState();
const e4 = legalMoves(board,'w',{castling,ep,halfmove,fullmove}).find(m=>m.from.r===6&&m.from.c===4&&m.to.r===4&&m.to.c===4);
applyMove(e4);
const e5 = legalMoves(board,'b',{castling,ep,halfmove,fullmove}).find(m=>m.from.r===1&&m.from.c===4&&m.to.r===3&&m.to.c===4);
applyMove(e5);
if(moveList.join(' ') !== 'e4 e5') throw new Error('move list broken: '+moveList.join(' '));
console.log('move list:', moveList.join(' '));
restoreState(before);
if(moveList.length !== 0) throw new Error('undo move list broken');

// castling (O-O / O-O-O) regression
board = initialBoard();
board[7][5] = null; board[7][6] = null; board[7][2] = null; board[7][1] = null; board[7][3] = null;
turn='w'; cpuSide='b';
castling={wK:true,wQ:true,bK:true,bQ:true}; ep=null; halfmove=0; fullmove=1;
const stCastle = {castling:{...castling}, ep:null, halfmove, fullmove};
const castleMoves = legalMoves(board,'w',stCastle);
const oo = castleMoves.find(m=>m.castle==='K');
const ooo = castleMoves.find(m=>m.castle==='Q');
if(!oo || !ooo) throw new Error('castling moves missing');
moveList = [];
applyMove(oo);
if(board[7][6]!=='wK' || board[7][5]!=='wR' || board[7][7]!==null) throw new Error('O-O rook/king placement wrong');
if(castling.wK || castling.wQ) throw new Error('castling rights not cleared');
console.log('castling SAN:', moveList.join(' '));
if(moveList.join(' ') !== 'O-O') throw new Error('castling SAN wrong: '+moveList.join(' '));

// Null-move pruning must be colour-aware (scores are white-positive): black must
// not instantly cut off a winning position just because a null move hurts black.
{
  const nb = Array.from({length:8},()=>Array(8).fill(null));
  const put = (sq,p)=>{ nb[8-Number(sq[1])]['abcdefgh'.indexOf(sq[0])]=p; };
  for(const [sq,p] of Object.entries({d8:'bQ',a8:'bR',g8:'bK',f7:'bP',g7:'bP',h7:'bP',
      d4:'wQ',a1:'wR',g1:'wK',a2:'wP',b2:'wP',c2:'wP',f2:'wP',g2:'wP',h2:'wP'})) put(sq,p);
  const nst = {castling:{wK:false,wQ:false,bK:false,bQ:false},ep:null,halfmove:0,fullmove:25};
  TT.clear(); searchDeadline=performance.now()+5000; searchNodes=0;
  const nv = minimaxTimed(nb,nst,4,-200,200,'b',0,4,true);
  if(nv >= 0) throw new Error('black null-move cutoff hid a free queen: '+nv+' (nodes '+searchNodes+')');
  console.log('colour-aware null-move pruning: OK');
}

// Evaluation must treat pawn colours symmetrically (passed pawn / king shield).
// A black pawn blocked by a white pawn must not receive a phantom passed bonus,
// and a white king behind its own pawns must get the same shield as a black king.
{
  const sb = Array.from({length:8},()=>Array(8).fill(null));
  const put = (sq,p)=>{ sb[8-Number(sq[1])]['abcdefgh'.indexOf(sq[0])]=p; };
  put('a7','bP'); put('a5','wP'); put('e8','bK'); put('e1','wK');
  const sv = evaluate(sb);
  const mirrored = sb.slice().reverse().map(r=>r.map(p=>p ? (p[0]==='w'?'b':'w')+p[1] : null));
  if(sv !== -evaluate(mirrored)) throw new Error('evaluate not colour-symmetric: '+sv+' vs '+evaluate(mirrored));
  if(sv > 30) throw new Error('blocked black pawn got phantom passed bonus: '+sv);
  console.log('colour-symmetric evaluation (passed pawns / king shield): OK');
}

// Anti-shuffle: after ...Rg8, an immediate quiet ...Rh8 must lose to real
// development among near-tied moves (small 18 cp penalty, never overrides tactics).
{
  board = [["bR",null,"bB","bQ","bK","bB","bR",null],
    ["bP","bP","bP","bP","bP","bP","bP","bP"],
    [null,null,null,null,null,"bN",null,null],
    [null,null,null,"wP",null,null,null,null],
    [null,null,null,null,null,null,null,null],
    [null,null,"wN","wB",null,"wP",null,null],
    ["wP","wP","wP",null,null,"wP","wP","wP"],
    ["wR",null,"wB","wQ","wK",null,null,"wR"]];
  turn='b'; cpuSide='b';
  castling={wK:true,wQ:true,bK:false,bQ:true}; ep=null; halfmove=4; fullmove=6;
  prevCpuMove={from:{r:0,c:7},to:{r:0,c:6}};
  seenPositions=new Map();
  const am = await pickCpuMoveIterative(8, 1200);
  const alabel = squareName(am.from.r,am.from.c)+squareName(am.to.r,am.to.c);
  if(alabel === 'g8h8') throw new Error('anti-shuffle failed, chose '+alabel);
  prevCpuMove=null;
  console.log('anti-shuffle tie-break: OK ('+alabel+')');
}

// opponent modelling: predict user's likely replies and avoid traps among near-tied moves
{
  const pb = Array.from({length:8},()=>Array(8).fill(null));
  pb[7][4]='wK'; pb[4][3]='wQ'; pb[7][0]='wR';
  pb[0][4]='bK'; pb[0][3]='bR';
  board = pb; cpuSide='w'; turn='w';
  castling={wK:false,wQ:false,bK:false,bQ:false}; ep=null; halfmove=0; fullmove=20;
  const stP = {castling:{...castling}, ep:null, halfmove:0, fullmove:20};
  const safe = {m:{from:{r:4,c:3},to:{r:3,c:3}}, val:20};
  const trap = {m:{from:{r:4,c:3},to:{r:1,c:3}}, val:18};
  const picked = predictUserAndChoose(board, stP, 'w', [safe, trap], performance.now(), 1000);
  if(!sameMove(picked.m, safe.m)) throw new Error('opponent model chose the trapped queen move');
  const decisive = {m:{from:{r:4,c:3},to:{r:1,c:3}}, val:500};
  const forced = predictUserAndChoose(board, stP, 'w', [decisive, safe], performance.now(), 1000);
  if(!sameMove(forced.m, decisive.m)) throw new Error('opponent model overrode a decisive tactical advantage');
  console.log('opponent reply prediction: OK');
}

// adaptive strategic budget (Max level)
board = initialBoard(); turn='w'; cpuSide='b';
const openPlan = adaptiveSearchPlan(board, st0, 'w');
const midPlan = adaptiveSearchPlan(kiwi, stK, 'w');
console.log('adaptive Max opening:', openPlan.timeMs+'ms ('+openPlan.complexity.toFixed(2)+')', 'middlegame:', midPlan.timeMs+'ms ('+midPlan.complexity.toFixed(2)+')');
if(!(openPlan.timeMs > 0 && midPlan.timeMs > openPlan.timeMs && midPlan.timeMs <= 60000 && openPlan.maxDepth >= 24)) throw new Error('adaptive budget mismatch');

// FIDE en passant square is only set when an adjacent enemy pawn can capture
board = initialBoard(); turn='w'; cpuSide='b';
castling={wK:true,wQ:true,bK:true,bQ:true}; ep=null; halfmove=0; fullmove=1;
const e2e4 = legalMoves(board,'w',{castling,ep,halfmove,fullmove}).find(m=>m.from.r===6&&m.from.c===4&&m.to.r===4&&m.to.c===4);
const noEp = makeMoveOn(board,e2e4,{castling,ep,halfmove,fullmove});
if(noEp.state.ep !== null) throw new Error('ep square set without capturer');
board[4][3] = 'bP'; // black pawn on d4 can capture e3 en passant
const withEp = makeMoveOn(board,e2e4,{castling,ep,halfmove,fullmove});
if(!withEp.state.ep || withEp.state.ep.r!==5 || withEp.state.ep.c!==4) throw new Error('ep square missing with capturer');

// threefold repetition draw + undo rebuild of seen positions
board = initialBoard(); turn='w'; cpuSide='b';
castling={wK:true,wQ:true,bK:true,bQ:true}; ep=null; halfmove=0; fullmove=1;
seenPositions = new Map(); moveHistory = []; moveList = [];
seenPositions.set(boardHash(board,{castling,ep,halfmove,fullmove},turn), 1);
const repSeq = [
  [7,6,5,5], [0,6,2,5], [5,5,7,6], [2,5,0,6]
];
for(let rep=0; rep<2; rep++) for(const [fr,fc,tr,tc] of repSeq){
  const m = legalMoves(board,turn,{castling,ep,halfmove,fullmove}).find(m=>m.from.r===fr&&m.from.c===fc&&m.to.r===tr&&m.to.c===tc);
  if(!m) throw new Error('repetition move missing');
  moveHistory.push(cloneState()); applyMove(m);
}
if(resultText() !== 'Remis (pengulangan 3x).') throw new Error('threefold repetition not detected: '+resultText());
restoreState(moveHistory.pop());
if(resultText() === 'Remis (pengulangan 3x).') throw new Error('undo did not rebuild repetition history');
console.log('repetition + undo: OK');

// stale CPU search cancellation (token changed during async yield)
board = initialBoard(); turn='b'; cpuSide='b';
castling={wK:true,wQ:true,bK:true,bQ:true}; ep=null; halfmove=0; fullmove=1;
const tok = ++gameToken;
const stale = pickCpuMoveIterative(24, 1000, ()=>{}, tok);
gameToken++;
if(await stale !== null) throw new Error('stale CPU search was not cancelled');
console.log('stale search cancel: OK');

// offline audio helpers (safe without browser AudioContext)
board = initialBoard(); turn='w'; cpuSide='b';
castling={wK:true,wQ:true,bK:true,bQ:true}; ep=null; halfmove=0; fullmove=1;
const e4s = legalMoves(board,'w',{castling,ep,halfmove,fullmove}).find(m=>m.from.r===6&&m.from.c===4&&m.to.r===4&&m.to.c===4);
sfxForMove(e4s, 'e4'); sfxEnd('win'); sfxEnd('draw');
updateSoundBtn();
if(soundBtn.textContent !== '🔊') throw new Error('sound button label wrong: '+soundBtn.textContent);
console.log('offline audio: OK');

// UI changes: rotate board button, red last-move highlight, no level box / move list panel
if(!/\\.sq\\.last\\s*\\{[^}]*ff3b30/.test(html)) throw new Error('last-move highlight is not red');
if(/level-max|moves-panel/.test(html)) throw new Error('obsolete level box or move list panel still present');
const flipHandlers = document.getElementById('flipBtn').listeners.click || [];
if(flipHandlers.length !== 1) throw new Error('flip button missing handler');
const v0 = viewSide;
flipHandlers[0]();
if(viewSide === v0) throw new Error('flip button did not rotate board');
render();
flipHandlers[0]();
if(viewSide !== v0) throw new Error('flip button did not rotate back');
console.log('board flip + UI layout: OK');

// parallel Lazy SMP wiring (workers share engine.js; deepest + consensus wins)
const workerSrc = fs.readFileSync('app/src/main/assets/engine-worker.js', 'utf8');
const mainSrc = fs.readFileSync('app/src/main/java/com/fajar/catur/MainActivity.java', 'utf8');
if(!workerSrc.includes("importScripts('engine.js')") || !workerSrc.includes("cmd === 'cancel'")) throw new Error('worker missing engine import or cancel');
if(!mainSrc.includes('WebViewAssetLoader') || !mainSrc.includes('appassets.androidplatform.net')) throw new Error('WebView asset origin not configured for Workers');
if(!html.includes('engine-worker.js') || !html.includes('pickBestCandidate')) throw new Error('parallel coordinator missing');
const mA = {from:{r:6,c:4},to:{r:4,c:4}}, mB = {from:{r:6,c:0},to:{r:4,c:0}};
const ranked = pickBestCandidate([
  {move:mA, depth:6, val:20}, {move:mB, depth:7, val:10}, {move:mB, depth:7, val:5}
], 'w');
if(!sameMove(ranked.move, mB)) throw new Error('parallel candidate selection wrong');
console.log('parallel Lazy SMP wiring: OK');

console.log('ENGINE TEST OK');
`;
// verify offline WAV clips referenced by index.html
const soundSrc = fs.readFileSync('app/src/main/assets/sounds.js', 'utf8');
const soundCtx = vm.createContext({});
vm.runInContext(soundSrc, soundCtx);
const sounds = vm.runInContext('SOUNDS', soundCtx);
for(const [name, uri] of Object.entries(sounds)){
  const buf = Buffer.from(uri.split(',')[1], 'base64');
  if(buf.toString('ascii',0,4) !== 'RIFF' || buf.toString('ascii',8,12) !== 'WAVE') throw new Error('invalid WAV clip: '+name);
}
console.log('offline WAV clips:', Object.keys(sounds).length);

vm.runInContext('(async function(){\n' + check + '\n})()', ctx, { filename: 'engine-test.js' })
  .catch(e => { console.error(e); process.exit(1); });
