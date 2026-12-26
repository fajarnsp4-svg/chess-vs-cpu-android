/* ===== Chess engine (shared by main thread + Web Workers) ===== */
const PIECES = {
  wK:'\u2654', wQ:'\u2655', wR:'\u2656', wB:'\u2657', wN:'\u2658', wP:'\u2659',
  bK:'\u265A', bQ:'\u265B', bR:'\u265C', bB:'\u265D', bN:'\u265E', bP:'\u265F'
};
const VAL = {p:100,n:320,b:330,r:500,q:900,k:20000};
const PST = {
  p: [0,0,0,0,0,0,0,0, 5,10,10,-20,-20,10,10,5, 5,-5,-10,0,0,-10,-5,5, 0,0,0,20,20,0,0,0, 5,5,10,25,25,10,5,5, 10,10,20,30,30,20,10,10, 50,50,50,50,50,50,50,50, 0,0,0,0,0,0,0,0],
  n: [-50,-40,-30,-30,-30,-30,-40,-50,-40,-20,0,5,5,0,-20,-40,-30,5,10,15,15,10,5,-30,-30,0,15,20,20,15,0,-30,-30,5,15,20,20,15,5,-30,-30,0,10,15,15,10,0,-30,-40,-20,0,0,0,0,-20,-40,-50,-40,-30,-30,-30,-30,-40,-50],
  b: [-20,-10,-10,-10,-10,-10,-10,-20,-10,5,0,0,0,0,5,-10,-10,10,10,10,10,10,10,-10,-10,0,10,10,10,10,0,-10,-10,5,5,10,10,5,5,-10,-10,0,5,10,10,5,0,-10,-10,0,0,0,0,0,0,-10,-20,-10,-10,-10,-10,-10,-10,-20],
  r: [0,0,5,10,10,5,0,0,-5,0,0,0,0,0,0,-5,-5,0,0,0,0,0,0,-5,-5,0,0,0,0,0,0,-5,-5,0,0,0,0,0,0,-5,-5,0,0,0,0,0,0,-5,5,10,10,10,10,10,10,5,0,0,0,0,0,0,0,0],
  q: [-20,-10,-10,-5,-5,-10,-10,-20,-10,0,0,0,0,0,0,-10,-10,0,5,5,5,5,0,-10,-5,0,5,5,5,5,0,-5,0,0,5,5,5,5,0,-5,-10,5,5,5,5,5,0,-10,-10,0,5,0,0,0,0,-10,-20,-10,-10,-5,-5,-10,-10,-20],
  k: [20,30,10,0,0,10,30,20,20,20,0,0,0,0,20,20,-10,-20,-20,-20,-20,-20,-20,-10,-20,-30,-30,-40,-40,-30,-30,-20,-30,-40,-40,-50,-50,-40,-40,-30,-30,-40,-40,-50,-50,-40,-40,-30,-30,-40,-40,-50,-50,-40,-40,-30,-30,-40,-40,-50,-50,-40,-40,-30]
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
/* ===== Strategic Evaluation + AI ===== */
const PIECE_PHASE = {p:0,n:1,b:1,r:2,q:4,k:0};
// Endgame tables (index 0 = rank 8 / r=0, mirrored for black)
const EG_PST = {
  p: [90,90,90,90,90,90,90,90, 60,60,60,60,60,60,60,60,
      35,35,35,35,35,35,35,35, 20,20,20,20,20,20,20,20,
      10,10,12,12,12,12,10,10,  5, 5, 5, 5, 5, 5, 5, 5,
       0, 0, 0, 0, 0, 0, 0, 0,  0, 0, 0, 0, 0, 0, 0, 0],
  k: [-50,-40,-30,-20,-20,-30,-40,-50, -40,-20,0,5,5,0,-20,-40,
      -30,5,20,25,25,20,5,-30, -20,5,25,30,30,25,5,-20,
      -20,5,25,30,30,25,5,-20, -30,5,20,25,25,20,5,-30,
      -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-20,-20,-30,-40,-50]
};
function evaluate(b){
  // File counts packed 4 bits per file (no per-node allocations)
  let phase = 0, wBish = 0, bBish = 0, wPF = 0, bPF = 0, pawns = 0, knights = 0, bColorMask = 0;
  for(let r=0;r<8;r++) for(let c=0;c<8;c++){
    const p=b[r][c]; if(!p) continue;
    const color=p[0], t=p[1].toLowerCase();
    phase += PIECE_PHASE[t];
    if(t==='p'){
      pawns++;
      if(color==='w') wPF += 1 << (c*4); else bPF += 1 << (c*4);
    } else if(t==='b'){
      bColorMask |= 1 << ((r+c)&1);
      if(color==='w') wBish++; else bBish++;
    } else if(t==='n') knights++;
  }
  const minors = wBish + bBish + knights;
  const sameColorBish = bColorMask===1 || bColorMask===2;
  if(pawns===0 && phase===minors && (minors<=1 ||
     (minors===2 && (knights===2 || (sameColorBish && knights===0) || (knights===1 && wBish+bBish===1))))) return 0;
  const mg = Math.min(1, phase/24), eg = 1 - mg;
  let score = 0;
  for(let r=0;r<8;r++) for(let c=0;c<8;c++){
    const p=b[r][c]; if(!p) continue;
    const color=p[0], t=p[1].toLowerCase();
    const idx = color==='w' ? r*8+c : (7-r)*8+c;
    const eTbl = EG_PST[t] || PST[t];
    let v = VAL[t] + mg*(PST[t] ? PST[t][idx] : 0) + eg*(eTbl ? eTbl[idx] : 0);
    const sign = color==='w' ? 1 : -1;
    const dir = color==='w' ? -1 : 1;
    const ownPF = color==='w' ? wPF : bPF, oppPF = color==='w' ? bPF : wPF;
    const ownCnt = (ownPF >>> (c*4)) & 15, oppCnt = (oppPF >>> (c*4)) & 15;
    if(t==='p'){
      if(ownCnt > 1) v -= (ownCnt-1)*10;
      if((c===0 || ((ownPF >>> ((c-1)*4)) & 15)===0) && (c===7 || ((ownPF >>> ((c+1)*4)) & 15)===0)) v -= 12;
      // passed pawn (worth much more in endgame)
      let passed=true;
      for(let rr=r+dir; rr>=0 && rr<8 && passed; rr+=dir){
        for(let dc=-1;dc<=1;dc++){
          const cc=c+dc; if(cc<0||cc>7) continue;
          const pp=b[rr][cc];
          if(pp && pp[0]!==color && typeOf(pp)==='p'){ passed=false; break; }
        }
      }
      if(passed) v += (18 + (color==='w' ? (7-r)*4 : r*4)) * (1 + eg*1.5);
      // connected / defended pawn
      const dr = r + dir;
      if(dr>=0 && dr<8){
        if((c>0 && b[dr][c-1]===p) || (c<7 && b[dr][c+1]===p)) v += 8;
      }
      if((c===3||c===4) && (r===3||r===4)) v += 14;
    } else if(t==='r'){
      if(ownCnt===0) v += (oppCnt===0 ? 22 : 10); // open / semi-open file
      if(color==='w' ? r===1 : r===6) v += 16; // 7th rank
    } else if(t==='n'){
      if((c===3||c===4) && (r===3||r===4)) v += 12;
    } else if(t==='k' && mg>0.25){
      let shield=0;
      for(let d=1; d<=2; d++){
        const rr = r + dir*d;
        if(rr<0||rr>7) continue;
        for(let dc=-1;dc<=1;dc++){
          const cc=c+dc; if(cc<0||cc>7) continue;
          const pp=b[rr][cc];
          if(pp && pp[0]===color && typeOf(pp)==='p') shield++;
        }
      }
      v += shield * 10 * mg; // pawn shield
      if(ownCnt===0) v -= 18 * mg; // open file next to king
    }
    score += sign * v;
  }
  const bishopBonus = 30 + 10*eg;
  if(wBish>=2) score += bishopBonus;
  if(bBish>=2) score -= bishopBonus;
  return Math.round(score);
}

let searchNodes = 0;
let searchDeadline = 0;
let lastSearchInfo = '';

/* Zobrist + transposition table */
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
const TT = new Map();
const TT_EXACT=0, TT_LOWER=1, TT_UPPER=2;
const killers = [];
const historyTbl = [new Int32Array(512), new Int32Array(512)];
let searchSalt = 0;       // worker-only tiny ordering diversity for Lazy SMP
let lastSearchVal = 0, lastSearchDepth = 0;

function hasEnoughForNull(b){
  // Null-move pruning is unsafe in pawn/minor-piece endgames (zugzwang)
  let cnt = 0;
  for(let r=0;r<8;r++) for(let c=0;c<8;c++){
    const p=b[r][c];
    if(p && p[1]!=='P' && p[1]!=='p' && p[1]!=='K' && p[1]!=='k') cnt++;
  }
  return cnt >= 4;
}
function moveOrderScore(m,b,ttMove,ply,color){
  if(sameMove(m,ttMove)) return 1000000;
  let s=0;
  const p=b[m.from.r][m.from.c];
  const target=b[m.to.r][m.to.c];
  if(target || m.ep){
    const victim = m.ep ? 'p' : typeOf(target);
    s += 10000 + 10*(VAL[victim]||100) - (VAL[typeOf(p)]||0);
  }
  if(m.promo) s += 9000 + (VAL[m.promo]||0);
  if(m.castle) s += 500;
  const k = killers[ply];
  if(k){ if(sameMove(m,k[0])) s += 8000; else if(sameMove(m,k[1])) s += 7000; }
  s += historyTbl[color==='w'?0:1][m.from.r*64 + m.from.c*8 + m.to.c];
  const cr=Math.abs(3.5-m.to.r), cc=Math.abs(3.5-m.to.c);
  s += Math.round((4-cr-cc)*3);
  if(searchSalt){
    // tiny deterministic worker-specific jitter on quiet moves to diversify Lazy SMP trees
    s += (((m.from.r*8+m.from.c)*13 + (m.to.r*8+m.to.c)*7 + searchSalt*17) % 9) - 4;
  }
  return s;
}
function orderMovesFast(moves,b,ttMove,ply,color){
  const arr = moves.map(m=>({m,s:moveOrderScore(m,b,ttMove,ply,color)}));
  arr.sort((x,y)=>y.s-x.s);
  return arr;
}

function quiescenceTimed(b, state, alpha, beta, color, depth){
  searchNodes++;
  if((searchNodes & 511) === 0 && performance.now() > searchDeadline) return null;
  const checked = inCheck(b, color);
  const stand = evaluate(b);
  if(!checked){
    if(color==='w'){
      if(stand >= beta) return beta;
      if(stand > alpha) alpha = stand;
    } else {
      if(stand <= alpha) return alpha;
      if(stand < beta) beta = stand;
    }
  }
  // Never invent a mate score just because the qsearch horizon ended while in check
  if(depth<=0) return stand;
  if(!checked){
    // Delta pruning: skip hopeless captures
    if(stand + 1050 < alpha) return alpha;
    if(stand - 1050 > beta) return beta;
  }

  const all = checked ? legalMovesFast(b,color,state) : legalMovesFast(b,color,state).filter(m=>m.capture || m.promo);
  if(all.length===0) return checked ? (color==='w' ? -99000 : 99000) : stand;
  const ordered = orderMovesFast(all,b,null,30,color);
  const next = color==='w' ? 'b' : 'w';
  if(color==='w'){
    let value = stand;
    for(const {m} of ordered){
      const v = withMoveFast(b,m,state,()=>quiescenceTimed(b,state,alpha,beta,next,depth-1));
      if(v===null) return null;
      if(v>value) value=v;
      if(value>alpha) alpha=value;
      if(alpha>=beta) break;
    }
    return value;
  } else {
    let value = stand;
    for(const {m} of ordered){
      const v = withMoveFast(b,m,state,()=>quiescenceTimed(b,state,alpha,beta,next,depth-1));
      if(v===null) return null;
      if(v<value) value=v;
      if(value<beta) beta=value;
      if(alpha>=beta) break;
    }
    return value;
  }
}

function minimaxTimed(b, state, depth, alpha, beta, color, ply, maxPly, allowNull){
  searchNodes++;
  if((searchNodes & 511) === 0 && performance.now() > searchDeadline) return null;
  const checked = inCheck(b,color);
  const origAlpha = alpha, origBeta = beta;

  // Check extension (bounded) so tactics aren't missed at leaves
  if(checked && ply < maxPly + 4) depth++;
  if(depth<=0 && !checked){
    const qd = maxPly >= 8 ? 10 : (maxPly >= 5 ? 8 : 5);
    return quiescenceTimed(b,state,alpha,beta,color,qd);
  }

  if(state.halfmove >= 100) return 0;
  const key = boardHash(b, state, color);
  const tt = TT.get(key);
  let ttMove = null;
  if(tt){
    ttMove = tt.m;
    if(tt.d >= depth){
      // Normalize mate scores from stored ply to current ply
      const tv = tt.val > 90000 ? tt.val - ply : (tt.val < -90000 ? tt.val + ply : tt.val);
      if(tt.f === TT_EXACT) return tv;
      if(tt.f === TT_LOWER && tv >= beta) return tv;
      if(tt.f === TT_UPPER && tv <= alpha) return tv;
    }
  }

  // Null-move pruning (scores are white-positive: white fails high, black fails low)
  if(allowNull && !checked && depth>=3 && hasEnoughForNull(b)){
    const nullState = {castling:{...state.castling}, ep:null, halfmove:state.halfmove+1, fullmove:state.fullmove};
    const R = depth >= 6 ? 3 : 2;
    if(color==='w' && beta < 90000){
      const nv = minimaxTimed(b,nullState,depth-1-R,beta-1,beta,'b',ply+1,maxPly,false);
      if(nv===null) return null;
      if(nv >= beta) return beta;
    } else if(color==='b' && alpha > -90000){
      const nv = minimaxTimed(b,nullState,depth-1-R,alpha,alpha+1,'w',ply+1,maxPly,false);
      if(nv===null) return null;
      if(nv <= alpha) return alpha;
    }
  }

  // Reverse futility pruning (static null-move) when plenty of non-pawn material remains
  if(!checked && ply>0 && depth<=4 && alpha>-90000 && beta<90000 && hasEnoughForNull(b)){
    const standEval = evaluate(b), margin = 100 + 80*depth;
    if(color==='w' && standEval - margin >= beta) return beta;
    if(color==='b' && standEval + margin <= alpha) return alpha;
  }

  const moves = legalMovesFast(b,color,state);
  if(moves.length===0){
    if(checked) return (color==='w' ? -100000 + ply : 100000 - ply);
    return 0;
  }
  const ordered = orderMovesFast(moves,b,ttMove,ply,color);
  const hist = historyTbl[color==='w'?0:1];
  const kill = killers[ply];
  const nextColor = color==='w' ? 'b' : 'w';
  let best = color==='w' ? -Infinity : Infinity;
  let bestM = ordered[0].m;
  const futilityStand = (depth<=2 && !checked && ply>0 && alpha>-90000 && beta<90000) ? evaluate(b) : null;

  for(let idx=0; idx<ordered.length; idx++){
    const {m} = ordered[idx];
    // undefined = pruned (continue), null = time expired (abort)
    const val = withMoveFast(b,m,state,()=>{
      if(idx===0) return minimaxTimed(b,state,depth-1,alpha,beta,nextColor,ply+1,maxPly,true);
      const givesCheck = inCheck(b,nextColor);
      // Futility pruning: skip hopeless quiet moves at shallow frontier nodes
      if(futilityStand!==null && idx>=4 && !m.capture && !m.promo && !m.castle && !givesCheck){
        const margin = 200 + 120*depth;
        if(color==='w' && futilityStand + margin <= alpha) return undefined;
        if(color==='b' && futilityStand - margin >= beta) return undefined;
      }
      const killer = kill && (sameMove(m,kill[0]) || sameMove(m,kill[1]));
      const quiet = !m.capture && !m.promo && !m.castle && !checked && !sameMove(m,ttMove) && !killer && !givesCheck;
      const reduction = quiet && depth>=3 && idx>=3 ? (idx>=8 && depth>=5 ? 2 : 1) : 0;
      // PVS zero-window scout + Late Move Reduction
      const scoutAlpha = color==='w' ? alpha : beta-1;
      const scoutBeta  = color==='w' ? alpha+1 : beta;
      let v = minimaxTimed(b,state,depth-1-reduction,scoutAlpha,scoutBeta,nextColor,ply+1,maxPly,true);
      if(v!==null && reduction>0 && ((color==='w' && v>alpha) || (color==='b' && v<beta))){
        v = minimaxTimed(b,state,depth-1,scoutAlpha,scoutBeta,nextColor,ply+1,maxPly,true);
      }
      if(v!==null && v>alpha && v<beta){
        v = minimaxTimed(b,state,depth-1,alpha,beta,nextColor,ply+1,maxPly,true);
      }
      return v;
    });
    if(val===undefined) continue;
    if(val===null) return null;
    if(color==='w'){
      if(val>best){ best=val; bestM=m; }
      if(val>alpha) alpha=val;
      if(beta<=alpha){
        if(!m.capture && !m.promo){
          if(!killers[ply]) killers[ply]=[null,null];
          if(!sameMove(m,killers[ply][0])){ killers[ply][1]=killers[ply][0]; killers[ply][0]=m; }
          hist[m.from.r*64+m.from.c*8+m.to.c] += depth*depth;
          if(hist[m.from.r*64+m.from.c*8+m.to.c] > 50000){
            for(let i=0;i<512;i++) hist[i] >>= 1;
          }
        }
        break;
      }
    } else {
      if(val<best){ best=val; bestM=m; }
      if(val<beta) beta=val;
      if(beta<=alpha){
        if(!m.capture && !m.promo){
          if(!killers[ply]) killers[ply]=[null,null];
          if(!sameMove(m,killers[ply][0])){ killers[ply][1]=killers[ply][0]; killers[ply][0]=m; }
          hist[m.from.r*64+m.from.c*8+m.to.c] += depth*depth;
          if(hist[m.from.r*64+m.from.c*8+m.to.c] > 50000){
            for(let i=0;i<512;i++) hist[i] >>= 1;
          }
        }
        break;
      }
    }
  }
  const flag = best <= origAlpha ? TT_UPPER : (best >= origBeta ? TT_LOWER : TT_EXACT);
  if(TT.size > 250000) TT.clear();
  const prev = TT.get(key);
  const storedVal = best > 90000 ? best + ply : (best < -90000 ? best - ply : best);
  if(!prev || depth + 2 >= prev.d) TT.set(key, {d:depth, val:storedVal, f:flag, m:bestM});
  return best;
}

/* Opponent modelling: predict the user's plausible replies and use them to
   break near-tied root decisions in favour of moves that perform best against
   what a human is likely to play — never overriding a clear tactical minimax win. */
function userReplyPrior(m, b, oppColor, fm){
  const p=b[m.from.r][m.from.c], t=typeOf(p);
  let s=0;
  if(m.capture) s += 10 + (VAL[typeOf(b[m.to.r][m.to.c])||'p']||100)/45;
  if(m.promo) s += 18;
  if(m.castle) s += 9;
  const center = Math.abs(3.5-m.to.r) + Math.abs(3.5-m.to.c);
  s += Math.max(0, 6 - center*1.4);
  if((t==='n'||t==='b') && m.from.r !== (oppColor==='w'?7:0)) s += 3;
  if(t==='q' && fm<=8) s -= 7;
  if(t==='k' && fm<=12 && !m.castle) s -= 6;
  return s;
}
function predictUserAndChoose(rootBoard, state0, cpuSide, sorted, start, timeMs, token){
  const bestVal = sorted[0].val;
  const pool = sorted.filter(c => Math.abs(c.val - bestVal) <= 25).slice(0,3);
  if(pool.length <= 1 || !isFinite(bestVal) || Math.abs(bestVal) > 90000) return sorted[0];
  const oppColor = cpuSide==='w' ? 'b' : 'w';
  const savedDeadline = searchDeadline;
  const predEnd = performance.now() + 400;
  searchDeadline = predEnd;
  // Prediction only breaks near-ties; minimax score remains dominant
  const blend = (v, exp) => 0.85*v + 0.15*exp;
  let chosen = sorted[0], bestAdj = blend(sorted[0].val, sorted[0].val);
  for(const c of pool){
    if(performance.now() > predEnd) break;
    let sumW=0, sumWV=0;
    const scored = withMoveFast(rootBoard, c.m, state0, ()=>{
      const rs = legalMovesFast(rootBoard, oppColor, state0);
      return rs.map(r=>({r, p:userReplyPrior(r, rootBoard, oppColor, state0.fullmove) + (withMoveFast(rootBoard, r, state0, ()=>inCheck(rootBoard, cpuSide)) ? 8 : 0)}))
               .sort((a,b)=>b.p-a.p).slice(0,10);
    });
    for(const {r, p:prior} of scored){
      if(performance.now() > predEnd) break;
      const val = withMoveFast(rootBoard, c.m, state0, ()=>
        withMoveFast(rootBoard, r, state0, ()=>minimaxTimed(rootBoard, state0, 1, -Infinity, Infinity, cpuSide, 2, 2, true)));
      if(val===null) continue;
      // Scores are white-positive: white wants high val, black wants low val
      const quality = oppColor==='w' ? val : -val;
      const w = Math.exp(Math.max(-20, Math.min(20, prior*1.5 + quality/70)));
      sumW += w; sumWV += w*val;
    }
    const expected = sumW>0 ? sumWV/sumW : c.val;
    c.expected = expected;
    const adj = blend(c.val, expected);
    if(cpuSide==='w' ? adj > bestAdj : adj < bestAdj){
      chosen = c; bestAdj = adj;
    }
  }
  searchDeadline = savedDeadline;
  if(token !== undefined && token !== gameToken) return sorted[0];
  return chosen;
}

async function pickCpuMoveIterative(maxDepth, timeMs, onProgress, token){
  const rootBoard = board;
  const state0 = {castling:{...castling}, ep: ep?{...ep}:null, halfmove, fullmove};
  let moves = legalMoves(rootBoard, cpuSide, state0);
  if(moves.length===0) return null;
  TT.clear();
  killers.length = 0;
  historyTbl[0].fill(0); historyTbl[1].fill(0);
  const start = performance.now();
  searchDeadline = start + timeMs;
  searchNodes = 0;
  let best = orderMovesFast(moves, rootBoard, null, 0, cpuSide)[0].m;
  let completedDepth = 0;
  let lastYield = start;
  let prevBest = null, prevVal = null, stable = 0;
  let finalRootScores = [];

  async function runRoot(depth, ordered, alpha, beta){
    let bestVal = cpuSide==='w' ? -Infinity : Infinity;
    let bestM = null;
    let completed = true;
    const rootScores = [];
    for(let i=0; i<ordered.length; i++){
      const m = ordered[i].m;
      const nextColor = cpuSide==='w'?'b':'w';
      const val = withMoveFast(rootBoard,m,state0,()=>{
        let v;
        if(bestM === null){
          v = minimaxTimed(rootBoard,state0,depth-1,alpha,beta,nextColor,1,depth,true);
        } else if(cpuSide==='w'){
          v = minimaxTimed(rootBoard,state0,depth-1,alpha,alpha+1,nextColor,1,depth,true);
          if(v!==null && v>alpha && v<beta){
            v = minimaxTimed(rootBoard,state0,depth-1,alpha,beta,nextColor,1,depth,true);
          }
        } else {
          v = minimaxTimed(rootBoard,state0,depth-1,beta-1,beta,nextColor,1,depth,true);
          if(v!==null && v>alpha && v<beta){
            v = minimaxTimed(rootBoard,state0,depth-1,alpha,beta,nextColor,1,depth,true);
          }
        }
        return v;
      });
      if(val===null){ completed = false; break; }
      // Avoid repeating a position 3x unless it is clearly winning
      const rep = seenPositions.get(boardHash(rootBoard, state0, nextColor)) || 0;
      // Small anti-shuffle penalty for an immediate quiet back-and-forth of the
      // same piece (e.g. Rg8 then Rh8): breaks near-ties toward real development
      // without ever overriding a tactical or clearly better move.
      const undo = prevCpuMove && !m.capture && !m.promo && !m.castle &&
        m.from.r===prevCpuMove.to.r && m.from.c===prevCpuMove.to.c &&
        m.to.r===prevCpuMove.from.r && m.to.c===prevCpuMove.from.c;
      let adjVal = rep >= 2 ? (cpuSide==='w' ? val - 80 : val + 80) : val;
      if(undo) adjVal += cpuSide==='w' ? -18 : 18;
      rootScores.push({m, val: adjVal});
      if(cpuSide==='w'){
        if(adjVal>bestVal){ bestVal=adjVal; bestM=m; }
        if(adjVal>alpha) alpha=adjVal;
      } else {
        if(adjVal<bestVal){ bestVal=adjVal; bestM=m; }
        if(adjVal<beta) beta=adjVal;
      }
      // Yield so the UI can repaint the on-board candidate arrows
      if(onProgress && (performance.now()-lastYield > 120 || i===ordered.length-1)){
        const cands = rootScores.slice().sort((a,b)=> cpuSide==='w' ? b.val-a.val : a.val-b.val).slice(0,3);
        if(!cands.some(c=>sameMove(c.m, bestM||m))) cands.unshift({m:bestM||m, val:bestVal});
        onProgress({cands:cands.slice(0,3), depth, best:bestM||m, done:i+1, total:ordered.length, ms:Math.round(performance.now()-start), nodes:searchNodes, incomplete:true});
        await new Promise(r=>setTimeout(r,0));
        if(token !== undefined && token !== gameToken) return null;
        lastYield = performance.now();
      }
    }
    return {completed, bestVal, bestM, rootScores};
  }

  for(let depth=1; depth<=maxDepth; depth++){
    if(token !== undefined && token !== gameToken) return null;
    const ordered = orderMovesFast(moves, rootBoard, best, 0, cpuSide);
    let res = null;
    // Aspiration window around previous score first; fall back to full window on fail
    if(depth>=5 && prevVal!==null && Math.abs(prevVal)<90000){
      const a = prevVal - 60, b = prevVal + 60;
      const asp = await runRoot(depth, ordered, a, b);
      if(asp === null) return null;
      if(asp.completed && asp.bestVal>a && asp.bestVal<b) res = asp;
    }
    if(!res){
      res = await runRoot(depth, ordered, -Infinity, Infinity);
      if(res === null) return null;
    }
    if(!res.completed) break;
    const {bestVal, bestM, rootScores} = res;
    finalRootScores = rootScores;
    if(bestM) best = bestM;
    completedDepth = depth;
    if(prevBest && sameMove(best, prevBest) && Math.abs(bestVal - prevVal) < 30) stable++;
    else stable = 0;
    prevBest = best; prevVal = bestVal;
    if(onProgress){
      const cands = rootScores.slice().sort((a,b)=> cpuSide==='w' ? b.val-a.val : a.val-b.val).slice(0,3);
      onProgress({cands, depth, best, done:ordered.length, total:ordered.length, ms:Math.round(performance.now()-start), nodes:searchNodes, incomplete:false});
      await new Promise(r=>setTimeout(r,0));
      if(token !== undefined && token !== gameToken) return null;
      lastYield = performance.now();
    }
    if(isFinite(bestVal) && Math.abs(bestVal) > 90000) break; // mate found
    if(performance.now() >= searchDeadline) break;
  }
  let finalVal = prevVal;
  if(finalRootScores.length){
    const sorted = finalRootScores.slice().sort((a,b)=> cpuSide==='w' ? b.val-a.val : a.val-b.val);
    const chosen = predictUserAndChoose(rootBoard, state0, cpuSide, sorted, start, timeMs, token);
    if(chosen && chosen.m){ best = chosen.m; finalVal = chosen.val; }
  }
  lastSearchInfo = 'd' + completedDepth + ' · ' + searchNodes + 'n';
  lastSearchDepth = completedDepth;
  lastSearchVal = finalVal;
  return best;
}

// Adaptive strategic budget (Max level): depends on phase, tension, mobility & forcedness
function adaptiveSearchPlan(b, state, color){
  const st = {castling:{...state.castling}, ep:state.ep?{...state.ep}:null, halfmove:state.halfmove, fullmove:state.fullmove};
  const moves = legalMoves(b, color, st);
  if(moves.length===0) return {maxDepth:1, timeMs:100, complexity:0};
  const checked = inCheck(b, color);
  let captures = 0;
  for(const m of moves) if(m.capture || m.promo) captures++;
  let phase = 0, nonPawn = 0, passed = 0;
  for(let r=0;r<8;r++) for(let c=0;c<8;c++){
    const p=b[r][c]; if(!p) continue;
    const t = typeOf(p);
    phase += PIECE_PHASE[t];
    if(t!=='p' && t!=='k') nonPawn++;
    if(t==='p'){
      const co = colorOf(p), dir = co==='w' ? -1 : 1;
      let isPassed = true;
      for(let rr=r+dir; rr>=0 && rr<8 && isPassed; rr+=dir){
        for(let dc=-1; dc<=1; dc++){
          const cc=c+dc; if(cc<0||cc>7) continue;
          const q=b[rr][cc];
          if(q && q[0]!==co && q[1].toLowerCase()==='p'){ isPassed=false; break; }
        }
      }
      if(isPassed) passed++;
    }
  }
  const ph = Math.min(1, phase/24);
  let complexity = 0.26 + Math.min(0.30, moves.length/100) + Math.min(0.22, captures/12);
  if(checked) complexity += 0.14;
  if(moves.length <= 3) complexity *= 0.45;              // forced move
  if(state.fullmove <= 6) complexity *= 0.55;            // opening
  if(ph < 0.35) complexity += (passed > 0 ? 0.18 : -0.12); // pawn race vs dead endgame
  if(nonPawn <= 4) complexity *= 0.72;
  if(state.halfmove >= 80) complexity *= 0.5;
  complexity = Math.max(0.12, Math.min(1, complexity));
  const maxMs = 60000;
  const minMs = 800;
  return {maxDepth: 24, timeMs: Math.round(minMs + (maxMs-minMs)*complexity), complexity};
}

async function cpuMoveBase(token){
  if(gameOver || turn!==cpuSide) return;
  if(token !== undefined && token !== gameToken) return;
  const myToken = gameToken;
  clearThinking();
  await new Promise(r=>setTimeout(r,20));
  if(myToken !== gameToken) return;
  thinkingEl.textContent = 'CPU mikir...';

  const plan = adaptiveSearchPlan(board, {castling,ep,halfmove,fullmove}, cpuSide);
  const move = await pickCpuMoveIterative(plan.maxDepth, plan.timeMs, info=>{
    if(myToken !== gameToken) return;
    setThinkingArrows(info.cands, info);
  }, myToken);
  if(myToken !== gameToken) return;
  if(!move){
    clearThinking(); updateStatus(); return;
  }
  clearThinking();
  moveHistory.push(cloneState());
  applyMove(move);
  render();
  updateStatus();
}

function sameMove(a,b){ return a && b && a.from.r===b.from.r && a.from.c===b.from.c && a.to.r===b.to.r && a.to.c===b.to.c && (a.promo||'')===(b.promo||''); }
