/* ===== Stockfish 19 full (native arm64 UCI bridge) =====
 * Engine process dijalankan MainActivity dari nativeLibraryDir/libstockfish.so.
 * Baris UCI masuk lewat window.stockfishLine(line); perintah keluar lewat stockfishBridge.uci().
 */
(function () {
  if (typeof window === 'undefined') return;

  const sf = {
    ready: false,
    started: false,
    pending: null,
    info: {},          // multipv -> {depth, score, nodes, pv, uci}
    bestDepth: 0,
    lastInfoAt: 0,
    readyWaiters: []
  };

  function bridge() {
    return (typeof window.stockfishBridge !== 'undefined' && window.stockfishBridge.isAvailable())
      ? window.stockfishBridge : null;
  }
  function send(cmd) {
    const b = bridge();
    if (b) b.uci(cmd);
  }
  function scoreCp(m) {
    if (!m) return -99999;
    if (m.scoreMate !== undefined) return m.scoreMate > 0 ? 99900 - Math.abs(m.scoreMate) : -99900 + Math.abs(m.scoreMate);
    return m.score || 0;
  }

  sf.handshake = function () {
    if (sf.started || !bridge()) return;
    sf.started = true;
    send('uci');
  };

  window.sfIsReady = function () { return sf.ready; };

  window.sfWaitReady = function (timeoutMs) {
    if (sf.ready) return Promise.resolve(true);
    return new Promise(resolve => {
      const done = v => resolve(v);
      sf.readyWaiters.push(done);
      setTimeout(() => {
        const i = sf.readyWaiters.indexOf(done);
        if (i >= 0) sf.readyWaiters.splice(i, 1);
        done(false);
      }, timeoutMs || 4000);
    });
  };

  window.sfCancel = function () {
    if (sf.pending) {
      const p = sf.pending;
      sf.pending = null;
      p.resolve(null);
    }
    send('stop');
  };

  window.sfSearch = function (fen, timeMs, onInfo) {
    if (sf.pending) window.sfCancel();
    return new Promise(resolve => {
      sf.info = {};
      sf.bestDepth = 0;
      sf.pending = {
        onInfo: onInfo || null,
        resolve: resolve,
        t0: (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()
      };
      send('position fen ' + fen);
      send('go movetime ' + Math.round(timeMs));
    });
  };

  window.sfCandidates = function (info) {
    const entries = Object.keys(info || {}).map(k => info[k]).filter(x => x && x.uci);
    entries.sort((a, b) => scoreCp(b) - scoreCp(a));
    const out = [];
    for (const e of entries) {
      const m = window.uciToMove(e.uci);
      if (m) out.push({ m: m, val: scoreCp(e) });
      if (out.length >= 3) break;
    }
    return out;
  };

  window.uciToMove = function (uci) {
    if (!uci || typeof legalMoves !== 'function') return null;
    const target = String(uci).toLowerCase();
    const moves = legalMoves(board, turn, { castling: castling, ep: ep, halfmove: halfmove, fullmove: fullmove });
    for (const m of moves) {
      if (typeof moveLabel === 'function' && moveLabel(m).toLowerCase() === target) return m;
    }
    return null;
  };

  window.boardToFen = function () {
    const rows = [];
    for (let r = 0; r < 8; r++) {
      let s = '', empty = 0;
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (!p) { empty++; continue; }
        if (empty) { s += empty; empty = 0; }
        s += (p[0] === 'w') ? p[1].toUpperCase() : p[1].toLowerCase();
      }
      if (empty) s += empty;
      rows.push(s);
    }
    const cr = (castling.wK ? 'K' : '') + (castling.wQ ? 'Q' : '') +
               (castling.bK ? 'k' : '') + (castling.bQ ? 'q' : '') || '-';
    const epSq = ep ? squareName(ep.r, ep.c) : '-';
    return rows.join('/') + ' ' + (turn === 'w' ? 'w' : 'b') + ' ' + cr + ' ' + epSq + ' ' + halfmove + ' ' + fullmove;
  };

  window.stockfishLine = function (line) {
    if (line === 'uciok') {
      const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
      const threads = Math.min(4, Math.max(2, Math.floor(cores / 2)));
      send('setoption name Threads value ' + threads);
      send('setoption name Hash value 256');
      send('setoption name MultiPV value 3');
      send('isready');
      return;
    }
    if (line === 'readyok') {
      if (!sf.ready) {
        sf.ready = true;
        const ws = sf.readyWaiters.splice(0);
        for (const w of ws) w(true);
      }
      return;
    }
    if (line.indexOf('info ') === 0) {
      const dm = /depth (\d+)/.exec(line);
      const sm = /score (cp|mate) (-?\d+)/.exec(line);
      const pm = / pv (\S+)/.exec(line);
      const mm = /multipv (\d+)/.exec(line);
      const nm = /nodes (\d+)/.exec(line);
      if (!dm || !sm || !pm) return;
      const idx = mm ? parseInt(mm[1], 10) : 1;
      const d = parseInt(dm[1], 10);
      const entry = {
        depth: d,
        score: sm[1] === 'cp' ? parseInt(sm[2], 10) : undefined,
        scoreMate: sm[1] === 'mate' ? parseInt(sm[2], 10) : undefined,
        nodes: nm ? parseInt(nm[1], 10) : 0,
        pv: / pv (.+)$/.exec(line)[1].trim(),
        uci: pm[1]
      };
      sf.info[idx] = entry;
      if (idx === 1 && d > sf.bestDepth) sf.bestDepth = d;
      const p = sf.pending;
      if (p && p.onInfo) {
        const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        if (now - sf.lastInfoAt >= 140) {
          sf.lastInfoAt = now;
          p.onInfo({ depth: sf.bestDepth, nodes: entry.nodes, info: sf.info });
        }
      }
      return;
    }
    if (line.indexOf('bestmove ') === 0) {
      const bm = /bestmove (\S+)/.exec(line);
      const p = sf.pending;
      sf.pending = null;
      if (!p) return;
      const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      p.resolve({
        uci: bm ? bm[1] : '(none)',
        info: sf.info,
        depth: sf.bestDepth,
        nodes: sf.info[1] ? sf.info[1].nodes : 0,
        ms: Math.round(now - p.t0)
      });
    }
  };

  // Tunggu hingga MainActivity selesai meluncurkan proses Stockfish, lalu handshake UCI.
  const start = Date.now();
  const poll = setInterval(() => {
    if (bridge()) {
      clearInterval(poll);
      sf.handshake();
    } else if (Date.now() - start > 15000) {
      clearInterval(poll);
    }
  }, 100);
})();
