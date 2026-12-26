/* Parallel Lazy SMP worker — shares the exact same engine.js as the UI thread. */
importScripts('engine.js');

let activeToken = -1;

self.onmessage = function(e){
  const d = e.data;
  if(d.cmd === 'cancel'){
    activeToken = -1;
    gameToken = -1;
    return;
  }
  if(d.cmd !== 'search') return;
  const id = d.id;
  activeToken = id;
  board = d.board.map(r => r.slice());
  turn = cpuSide = d.cpuSide;
  playerSide = d.cpuSide === 'w' ? 'b' : 'w';
  castling = {...d.castling};
  ep = d.ep ? {...d.ep} : null;
  halfmove = d.halfmove;
  fullmove = d.fullmove;
  seenPositions = new Map(d.seen);
  prevCpuMove = d.prevCpuMove ? {...d.prevCpuMove} : null;
  gameToken = id;
  searchSalt = d.salt || 1;
  TT.clear();
  killers.length = 0;
  historyTbl[0].fill(0);
  historyTbl[1].fill(0);
  const t0 = performance.now();
  pickCpuMoveIterative(d.maxDepth, d.timeMs, null, id).then(move=>{
    if(id !== activeToken) return;
    self.postMessage({id, move, depth:lastSearchDepth, val:lastSearchVal, nodes:searchNodes, ms:Math.round(performance.now()-t0)});
  }).catch(err=>{
    self.postMessage({id, error:String(err)});
  });
};
