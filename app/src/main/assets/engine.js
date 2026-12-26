/* ===== Chess engine (shared by main thread + Web Workers) ===== */
// Bidak putih & hitam sama-sama memakai glyph solid (tengah tidak bolong);
// warna/tepi membedakan kedua sisi lewat CSS .piece.w / .piece.b.
const PIECES = {
  wK:'\u265A', wQ:'\u265B', wR:'\u265C', wB:'\u265D', wN:'\u265E', wP:'\u265F',
  bK:'\u265A', bQ:'\u265B', bR:'\u265C', bB:'\u265D', bN:'\u265E', bP:'\u265F'
};
let board, turn, castling, ep, halfmove, fullmove;
let selected = null, legalForSelected = [], lastMove = null, prevCpuMove = null;
let gameOver = false, playerSide = 'w', cpuSide = 'b', viewSide = 'w';
let moveHistory = []; // for undo (stores state)
let moveList = [];
let pendingPromo = null;
let gameToken = 0;   // membatalkan CPU thinking lama setelah Undo / Game Baru
let seenPositions = new Map(); // untuk menghindari pengulangan posisi

function cloneState() {
  return {
    board: board.map(r => r.slice()),
    turn, castling: {...castling}, ep: ep ? {...ep} : null,
    halfmove, fullmove, lastMove: lastMove ? {...lastMove} : null,
    prevCpuMove: prevCpuMove ? {...prevCpuMove} : null,
    gameOver, moveList: moveList.slice()
  };
}
function restoreState(s) {
  board = s.board.map(r=>r.slice()); turn=s.turn; castling={...s.castling};
  ep = s.ep?{...s.ep}:null; halfmove=s.halfmove; fullmove=s.fullmove;
  lastMove = s.lastMove?{...s.lastMove}:null; prevCpuMove=s.prevCpuMove?{...s.prevCpuMove}:null; gameOver=s.gameOver; moveList=s.moveList.slice();
  rebuildSeenPositions();
}

function initialBoard() {
  return [
    ['bR','bN','bB','bQ','bK','bB','bN','bR'],
    ['bP','bP','bP','bP','bP','bP','bP','bP'],
    [null,null,null,null,null,null,null,null],
    [null,null,null,null,null,null,null,null],
    [null,null,null,null,null,null,null,null],
    [null,null,null,null,null,null,null,null],
    ['wP','wP','wP','wP','wP','wP','wP','wP'],
    ['wR','wN','wB','wQ','wK','wB','wN','wR']
  ];
}
function resetGame() {
  board = initialBoard();
  turn = 'w';
  castling = {wK:true,wQ:true,bK:true,bQ:true};
  ep = null; halfmove=0; fullmove=1;
  selected=null; legalForSelected=[]; lastMove=null; prevCpuMove=null; gameOver=false;
  moveHistory=[]; moveList=[]; pendingPromo=null;
  gameToken++;
  seenPositions = new Map();
  seenPositions.set(boardHash(board, {castling,ep,halfmove,fullmove}, turn), 1);
  if(typeof clearThinking==='function') clearThinking();
  if(typeof document!=='undefined'){
    const promo = document.getElementById('promoModal');
    if(promo) promo.classList.remove('show');
    const sideSel = document.getElementById('side');
    if(sideSel){
      playerSide = sideSel.value;
      cpuSide = playerSide === 'w' ? 'b' : 'w';
      viewSide = playerSide;
    }
  }
  if(typeof thinkingEl!=='undefined') thinkingEl.textContent = '';
  if(typeof render==='function') render();
  if(typeof updateStatus==='function') updateStatus();
  const tok = gameToken;
  if (turn === cpuSide) setTimeout(()=>cpuMove(tok), 250);
}

function inBounds(r,c){ return r>=0 && r<8 && c>=0 && c<8; }
function colorOf(p){ return p ? p[0] : null; }
function typeOf(p){ return p ? p[1].toLowerCase() : null; }
const KNIGHT_DIRS = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
const BISHOP_DIRS = [[-1,-1],[-1,1],[1,-1],[1,1]];
const ROOK_DIRS   = [[-1,0],[1,0],[0,-1],[0,1]];
const QUEEN_DIRS  = [[-1,-1],[-1,1],[1,-1],[1,1],[-1,0],[1,0],[0,-1],[0,1]];
function kingPos(b, color){
  for(let r=0;r<8;r++) for(let c=0;c<8;c++) if(b[r][c]===color+'K') return {r,c};
  return null;
}
function isAttacked(b, r, c, byColor){
  const dir = byColor==='w' ? 1 : -1; // white pawns sit on r+1 and attack toward lower r
  const pp = byColor+'P', pn = byColor+'N', pk = byColor+'K';
  const pb = byColor+'B', pr = byColor+'R', pq = byColor+'Q';
  let rr, cc, p;
  rr=r+dir;
  if(rr>=0 && rr<8){
    cc=c-1; if(cc>=0 && b[rr][cc]===pp) return true;
    cc=c+1; if(cc<8 && b[rr][cc]===pp) return true;
  }
  for(let i=0;i<8;i++){
    rr=r+KNIGHT_DIRS[i][0]; cc=c+KNIGHT_DIRS[i][1];
    if(rr>=0 && rr<8 && cc>=0 && cc<8 && b[rr][cc]===pn) return true;
  }
  for(let dr=-1;dr<=1;dr++){
    rr=r+dr; if(rr<0||rr>7) continue;
    for(let dc=-1;dc<=1;dc++){
      if(!dr && !dc) continue;
      cc=c+dc; if(cc>=0 && cc<8 && b[rr][cc]===pk) return true;
    }
  }
  for(let i=0;i<4;i++){
    const dr=BISHOP_DIRS[i][0], dc=BISHOP_DIRS[i][1];
    rr=r+dr; cc=c+dc;
    while(rr>=0 && rr<8 && cc>=0 && cc<8){
      p=b[rr][cc];
      if(p){ if(p===pb || p===pq) return true; break; }
      rr+=dr; cc+=dc;
    }
  }
  for(let i=0;i<4;i++){
    const dr=ROOK_DIRS[i][0], dc=ROOK_DIRS[i][1];
    rr=r+dr; cc=c+dc;
    while(rr>=0 && rr<8 && cc>=0 && cc<8){
      p=b[rr][cc];
      if(p){ if(p===pr || p===pq) return true; break; }
      rr+=dr; cc+=dc;
    }
  }
  return false;
}
function inCheck(b, color){
  const k=kingPos(b,color); if(!k) return false;
  return isAttacked(b,k.r,k.c,color==='w'?'b':'w');
}
function genMoves(b, color, state){
  const moves=[];
  const enemy = color==='w'?'b':'w';
  for(let r=0;r<8;r++) for(let c=0;c<8;c++){
    const p=b[r][c]; if(!p || colorOf(p)!==color) continue;
    const t=typeOf(p);
    if(t==='p'){
      const dir = color==='w' ? -1 : 1;
      const start = color==='w' ? 6 : 1;
      const promoRow = color==='w' ? 0 : 7;
      // forward 1
      const r1=r+dir;
      if(inBounds(r1,c) && !b[r1][c]){
        if(r1===promoRow) { ['q','r','b','n'].forEach(pr=>moves.push({from:{r,c},to:{r:r1,c},promo:pr})); }
        else moves.push({from:{r,c},to:{r:r1,c}});
        // forward 2
        const r2=r+dir*2;
        if(r===start && !b[r2][c]) moves.push({from:{r,c},to:{r:r2,c},double:true});
      }
      // captures
      for(const dc of [-1,1]){
        const rr=r+dir, cc=c+dc; if(!inBounds(rr,cc)) continue;
        const target=b[rr][cc];
        if(target && colorOf(target)===enemy){
          if(rr===promoRow) ['q','r','b','n'].forEach(pr=>moves.push({from:{r,c},to:{r:rr,c:cc},promo:pr,capture:true}));
          else moves.push({from:{r,c},to:{r:rr,c:cc},capture:true});
        }
        // en passant
        if(state.ep && state.ep.r===rr && state.ep.c===cc){
          moves.push({from:{r,c},to:{r:rr,c:cc},ep:true,capture:true});
        }
      }
    } else if(t==='n'){
      for(let i=0;i<8;i++){
        const dr=KNIGHT_DIRS[i][0], dc=KNIGHT_DIRS[i][1];
        const rr=r+dr,cc=c+dc; if(!inBounds(rr,cc)) continue;
        const target=b[rr][cc]; if(!target||colorOf(target)===enemy) moves.push({from:{r,c},to:{r:rr,c:cc},capture:!!target});
      }
    } else if(t==='k'){
      for(let dr=-1;dr<=1;dr++) for(let dc=-1;dc<=1;dc++){
        if(!dr&&!dc) continue; const rr=r+dr,cc=c+dc; if(!inBounds(rr,cc)) continue; const target=b[rr][cc]; if(!target||colorOf(target)===enemy) moves.push({from:{r,c},to:{r:rr,c:cc},capture:!!target});
      }
      // castling
      if(!inCheck(b,color)){
        const row = color==='w'?7:0;
        if(r===row && c===4){
          if(state.castling[color+'K'] && !b[row][5] && !b[row][6] && b[row][7]===color+'R' && !isAttacked(b,row,5,enemy) && !isAttacked(b,row,6,enemy)){
            moves.push({from:{r,c},to:{r:row,c:6},castle:'K'});
          }
          if(state.castling[color+'Q'] && !b[row][3] && !b[row][2] && !b[row][1] && b[row][0]===color+'R' && !isAttacked(b,row,3,enemy) && !isAttacked(b,row,2,enemy)){
            moves.push({from:{r,c},to:{r:row,c:2},castle:'Q'});
          }
        }
      }
    } else {
      const dirs = (t==='b') ? BISHOP_DIRS : (t==='r') ? ROOK_DIRS : QUEEN_DIRS;
      for(let di=0; di<dirs.length; di++){
        const dr=dirs[di][0], dc=dirs[di][1];
        let rr=r+dr,cc=c+dc;
        while(inBounds(rr,cc)){
          const target=b[rr][cc];
          if(!target){ moves.push({from:{r,c},to:{r:rr,c:cc}}); }
          else { if(colorOf(target)===enemy) moves.push({from:{r,c},to:{r:rr,c:cc},capture:true}); break; }
          rr+=dr; cc+=dc;
        }
      }
    }
  }
  return moves;
}

function makeMoveOn(b, m, state){
  const ns = {castling:{...state.castling}, ep:null, halfmove:state.halfmove, fullmove:state.fullmove};
  const nb = b.map(r=>r.slice());
  const p = nb[m.from.r][m.from.c];
  const color = colorOf(p);
  const enemy = color==='w'?'b':'w';
  const isPawn = typeOf(p)==='p';
  const captured = nb[m.to.r][m.to.c];

  // halfmove
  if(isPawn || captured || m.ep) ns.halfmove = 0; else ns.halfmove = state.halfmove + 1;

  // move piece
  nb[m.to.r][m.to.c] = p;
  nb[m.from.r][m.from.c] = null;

  // en passant capture
  if(m.ep){
    const capR = m.from.r;
    nb[capR][m.to.c] = null;
  }
  // promotion
  if(m.promo){
    nb[m.to.r][m.to.c] = color + m.promo.toUpperCase();
  }
  // castling move rook
  if(m.castle){
    const row = m.from.r;
    if(m.castle==='K'){ nb[row][5]=nb[row][7]; nb[row][7]=null; }
    else { nb[row][3]=nb[row][0]; nb[row][0]=null; }
  }
  // update castling rights
  const fromSq = m.from.r+','+m.from.c;
  const toSq = m.to.r+','+m.to.c;
  if(p==='wK'){ ns.castling.wK=false; ns.castling.wQ=false; }
  if(p==='bK'){ ns.castling.bK=false; ns.castling.bQ=false; }
  if(m.from.r===7 && m.from.c===0) ns.castling.wQ=false;
  if(m.from.r===7 && m.from.c===7) ns.castling.wK=false;
  if(m.from.r===0 && m.from.c===0) ns.castling.bQ=false;
  if(m.from.r===0 && m.from.c===7) ns.castling.bK=false;
  if(m.to.r===7 && m.to.c===0) ns.castling.wQ=false;
  if(m.to.r===7 && m.to.c===7) ns.castling.wK=false;
  if(m.to.r===0 && m.to.c===0) ns.castling.bQ=false;
  if(m.to.r===0 && m.to.c===7) ns.castling.bK=false;

  // en passant square (only when an enemy pawn can actually capture en passant)
  if(isPawn && Math.abs(m.to.r - m.from.r) === 2){
    for(const dc of [-1,1]){
      const ec = m.from.c + dc;
      if(inBounds(m.to.r,ec) && nb[m.to.r][ec] === enemy+'P'){
        ns.ep = {r:(m.from.r + m.to.r)/2, c:m.from.c};
        break;
      }
    }
  }

  if(color==='b') ns.fullmove = state.fullmove + 1;
  return {b:nb, state:ns};
}

function legalMoves(b, color, state){
  const pseudo = genMoves(b,color,state);
  const legal = [];
  for(const m of pseudo){
    const res = makeMoveOn(b,m,state);
    if(!inCheck(res.b, color)) legal.push(m);
  }
  return legal;
}

/* In-place make/unmake for the search hot path (no 8x8 board cloning per node) */
function makeFast(b, m, st){
  const fr=m.from.r, fc=m.from.c, tr=m.to.r, tc=m.to.c;
  const p=b[fr][fc], captured=b[tr][tc], cs=st.castling;
  const u = {p, captured, epCap:null, half:st.halfmove, full:st.fullmove, ep:st.ep,
             wK:cs.wK, wQ:cs.wQ, bK:cs.bK, bQ:cs.bQ};
  const color=p[0], enemy=color==='w'?'b':'w';
  const isPawn = typeOf(p)==='p';
  b[tr][tc]=p; b[fr][fc]=null;
  if(m.ep){ u.epCap=b[fr][tc]; b[fr][tc]=null; }
  if(m.promo) b[tr][tc]=color+m.promo.toUpperCase();
  if(m.castle){
    if(m.castle==='K'){ b[fr][5]=b[fr][7]; b[fr][7]=null; }
    else { b[fr][3]=b[fr][0]; b[fr][0]=null; }
  }
  if(p==='wK'){ cs.wK=false; cs.wQ=false; }
  if(p==='bK'){ cs.bK=false; cs.bQ=false; }
  if(fr===7&&fc===0) cs.wQ=false;
  if(fr===7&&fc===7) cs.wK=false;
  if(fr===0&&fc===0) cs.bQ=false;
  if(fr===0&&fc===7) cs.bK=false;
  if(tr===7&&tc===0) cs.wQ=false;
  if(tr===7&&tc===7) cs.wK=false;
  if(tr===0&&tc===0) cs.bQ=false;
  if(tr===0&&tc===7) cs.bK=false;
  st.halfmove = (isPawn || captured || m.ep) ? 0 : u.half+1;
  st.ep = null;
  if(isPawn && Math.abs(tr-fr)===2){
    for(const dc of [-1,1]){
      const ec=fc+dc;
      if(inBounds(tr,ec) && b[tr][ec]===enemy+'P'){
        st.ep={r:(fr+tr)/2, c:fc}; break;
      }
    }
  }
  if(color==='b') st.fullmove=u.full+1;
  return u;
}
function unmakeFast(b, m, st, u){
  const fr=m.from.r, fc=m.from.c, tr=m.to.r, tc=m.to.c, cs=st.castling;
  b[fr][fc]=u.p;
  b[tr][tc]=u.captured || null;
  if(m.ep) b[fr][tc]=u.epCap;
  if(m.castle){
    if(m.castle==='K'){ b[fr][7]=b[fr][5]; b[fr][5]=null; }
    else { b[fr][0]=b[fr][3]; b[fr][3]=null; }
  }
  st.halfmove=u.half; st.fullmove=u.full; st.ep=u.ep;
  cs.wK=u.wK; cs.wQ=u.wQ; cs.bK=u.bK; cs.bQ=u.bQ;
}
function withMoveFast(b, m, st, fn){
  const u = makeFast(b, m, st);
  try { return fn(); } finally { unmakeFast(b, m, st, u); }
}
function legalMovesFast(b, color, st){
  const pseudo = genMoves(b,color,st), legal=[];
  for(const m of pseudo){
    if(withMoveFast(b,m,st,()=>!inCheck(b,color))) legal.push(m);
  }
  return legal;
}

function hasAnyLegal(b,color,state){ return legalMoves(b,color,state).length > 0; }
function squareName(r,c){ return 'abcdefgh'[c] + (8-r); }
function moveToSAN(m, b, state, legal){
  // simple SAN-ish (not full disambiguation-heavy but readable)
  const p = b[m.from.r][m.from.c];
  const t = typeOf(p);
  if(m.castle==='K') return 'O-O';
  if(m.castle==='Q') return 'O-O-O';
  let s='';
  if(t!=='p') s += t.toUpperCase();
  // disambiguation minimal
  if(t!=='p'){
    const others = legal.filter(x=>!(x.from.r===m.from.r && x.from.c===m.from.c) && typeOf(b[x.from.r][x.from.c])===t && x.to.r===m.to.r && x.to.c===m.to.c);
    if(others.length>0){
      const sameFile = others.some(x=>x.from.c===m.from.c);
      const sameRank = others.some(x=>x.from.r===m.from.r);
      if(!sameFile) s += 'abcdefgh'[m.from.c];
      else if(!sameRank) s += (8-m.from.r);
      else s += 'abcdefgh'[m.from.c] + (8-m.from.r);
    }
  }
  const isCap = !!b[m.to.r][m.to.c] || m.ep;
  if(t==='p' && isCap) s += 'abcdefgh'[m.from.c];
  if(isCap) s += 'x';
  s += squareName(m.to.r,m.to.c);
  if(m.promo) s += '=' + m.promo.toUpperCase();
  // check/mate annotation
  const res = makeMoveOn(b,m,state);
  const enemy = colorOf(p)==='w'?'b':'w';
  if(inCheck(res.b, enemy)){
    const enemyMoves = legalMoves(res.b, enemy, res.state);
    s += enemyMoves.length===0 ? '#' : '+';
  }
  return s;
}

function applyMove(m){
  const san = moveToSAN(m, board, {castling,ep,halfmove,fullmove}, legalMoves(board, turn, {castling,ep,halfmove,fullmove}));
  sfxForMove(m, san);
  const mover = turn;
  const res = makeMoveOn(board, m, {castling,ep,halfmove,fullmove});
  board = res.b; castling=res.state.castling; ep=res.state.ep; halfmove=res.state.halfmove; fullmove=res.state.fullmove;
  lastMove = {from:{...m.from}, to:{...m.to}};
  if(mover === cpuSide) prevCpuMove = {from:{...m.from}, to:{...m.to}};
  moveList.push(san);
  turn = (turn==='w')?'b':'w';
  const key = boardHash(board, {castling,ep,halfmove,fullmove}, turn);
  seenPositions.set(key, (seenPositions.get(key) || 0) + 1);
}

function rebuildSeenPositions(){
  seenPositions = new Map();
  for(const s of moveHistory){
    const k = boardHash(s.board, {castling:s.castling, ep:s.ep, halfmove:s.halfmove, fullmove:s.fullmove}, s.turn);
    seenPositions.set(k, (seenPositions.get(k) || 0) + 1);
  }
  const k = boardHash(board, {castling,ep,halfmove,fullmove}, turn);
  seenPositions.set(k, (seenPositions.get(k) || 0) + 1);
}

function insufficientMaterial(b){
  let minors = 0, knights = 0, bishopColors = [];
  for(let r=0;r<8;r++) for(let c=0;c<8;c++){
    const p=b[r][c]; if(!p) continue;
    const t=p[1].toLowerCase();
    if(t==='p' || t==='r' || t==='q') return false;
    if(t==='n'){ minors++; knights++; }
    else if(t==='b'){ minors++; bishopColors.push((r+c)&1); }
  }
  if(minors <= 1) return true;
  if(minors === 2){
    if(knights === 2) return true; // K+NN vs K / K+N vs K+N
    if(bishopColors.length===2 && bishopColors[0]===bishopColors[1]) return true;
    if(knights === 1 && bishopColors.length === 1) return true; // K+B vs K+N
  }
  if(knights === 0 && bishopColors.length === 2 && bishopColors[0]===bishopColors[1]) return true; // K+BB vs K same color
  return false;
}
function resultText(){
  const st = {castling,ep,halfmove,fullmove};
  const moves = legalMoves(board, turn, st);
  if(moves.length===0){
    if(inCheck(board, turn)){
      const winner = turn==='w' ? 'Hitam' : 'Putih';
      return 'Skakmat! ' + winner + ' menang.';
    }
    return 'Remis (stalemate).';
  }
  // basic draw claims
  if(halfmove >= 100) return 'Remis (aturan 50 langkah).';
  if(insufficientMaterial(board)) return 'Remis (material tidak cukup).';
  if((seenPositions.get(boardHash(board, st, turn)) || 0) >= 3) return 'Remis (pengulangan 3x).';
  return null;
}
/* ===== Zobrist hash (deteksi pengulangan posisi) ===== */
let Z1=[],Z2=[];
(function(){
  let s=0x6d2b79f5;
  function rnd(){
    s = Math.imul(s ^ (s>>>15), 1 | s); s ^= s + Math.imul(s ^ (s>>>7), 61 | s);
    return (s ^ (s>>>14)) >>> 0;
  }
  for(let i=0;i<768;i++){ Z1.push(rnd()); Z2.push(rnd()); }
})();

function pIdx(p){ return (p[0]==='w'?0:6) + 'PNBRQK'.indexOf(p[1]); }
function boardHash(b, state, color){
  let h1=0,h2=0;
  for(let r=0;r<8;r++) for(let c=0;c<8;c++){
    const p=b[r][c]; if(!p) continue;
    const k=pIdx(p)*64 + r*8 + c;
    h1 ^= Z1[k]; h2 ^= Z2[k];
  }
  // side to move, castling rights & en passant square must be part of the key
  const cst = state ? (state.castling ? ((state.castling.wK?'K':'')+(state.castling.wQ?'Q':'')+(state.castling.bK?'k':'')+(state.castling.bQ?'q':'')) : '') : '';
  const epSq = state && state.ep ? (state.ep.r+','+state.ep.c) : '-';
  return h1 + ':' + h2 + ':' + (color||'w') + ':' + cst + ':' + epSq;
}

/* info pencarian terakhir (dipakai monitor read-only) */
let lastSearchInfo = '', lastSearchVal = 0;
