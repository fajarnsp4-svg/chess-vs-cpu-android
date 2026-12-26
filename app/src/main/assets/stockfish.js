/* ===== Stockfish 19 full (native arm64 UCI bridge) =====
 * Engine process dijalankan MainActivity dari nativeLibraryDir/libstockfish.so.
 * Baris UCI masuk lewat window.stockfishLine(line); perintah keluar lewat stockfishBridge.uci().
 * Pencarian dinamis: go depth <kedalaman adaptif>, berhenti lebih awal bila evaluasi stabil
 * (atau setelah target efisiensi tercapai tanpa perbaikan evaluasi), dengan plafon aman
 * 60 detik untuk posisi yang benar-benar kompleks.
 */
(function () {
  if (typeof window === 'undefined') return;

  const MAX_THINK_MS = 60000;
  const sf = {
    ready: false,
    started: false,
    pending: null,
    info: {},          // multipv -> {depth, score, nodes, pv, uci}
    history: [],       // kandidat terbaik per kedalaman (panah + early-stop)
    bestDepth: 0,
    lastInfoAt: 0,
    readyWaiters: [],
    cancelWait: false,   // menunggu bestmove dari pencarian yang di-stop agar tak bocor ke pencarian baru
    cancelTimer: null
  };

  function bridge() {
    return (typeof window.stockfishBridge !== 'undefined' && window.stockfishBridge.isAvailable())
      ? window.stockfishBridge : null;
  }
  function send(cmd) {
    const b = bridge();
    if (b) b.uci(cmd);
  }
  function scoreCp(e) {
    if (!e) return 0;
    if (e.scoreMate !== undefined) return e.scoreMate > 0 ? 99900 - Math.abs(e.scoreMate) : -99900 + Math.abs(e.scoreMate);
    return e.score || 0;
  }
  function now() {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  }
  function finishPending(result) {
    if (!sf.pending) return;
    const p = sf.pending;
    sf.pending = null;
    clearTimeout(p.safetyTimer);
    p.resolve(result);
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

  // Setelah 'stop', Stockfish baru mengirim bestmove pencarian lama beberapa saat kemudian
  // (bisa setelah readyok / setelah perintah position+go baru dikirim). Tahan pengiriman
  // 'position' + 'go' berikutnya sampai bestmove lama tiba / dibuang.
  function armCancelBarrier() {
    if (sf.cancelWait) return;
    sf.cancelWait = true;
    clearTimeout(sf.cancelTimer);
    sf.cancelTimer = setTimeout(() => {
      sf.cancelWait = false;
      if (sf.pending && !sf.pending.started) startSearch(sf.pending);
    }, 4000);
  }
  function startSearch(p) {
    if (p.started || sf.pending !== p) return;
    p.started = true;
    p.t0 = now();
    send('position fen ' + p.fen);
    send('go depth ' + (p.plan.maxDepth || 24));
  }

  window.sfCancel = function () {
    if (sf.pending) {
      send('stop');
      armCancelBarrier();
    }
    finishPending(null);
  };

  window.stockfishDied = function () {
    sf.ready = false;
    sf.started = false;
    sf.cancelWait = false;
    clearTimeout(sf.cancelTimer);
    finishPending(null);
    // Proses bisa keluar (mis. FEN ditolak / OOM): minta MainActivity meluncurkan ulang
    const b = (typeof window.stockfishBridge !== 'undefined') ? window.stockfishBridge : null;
    if (b && typeof b.restart === 'function') {
      setTimeout(() => b.restart(), 300);
      startHandshakePoll();
    }
  };

  // plan: { minDepth, maxDepth, minThinkMs, softMs } — tanpa movetime; plafon aman 60 dtk
  window.sfSearch = function (fen, plan, onInfo, onProgress) {
    if (sf.pending) window.sfCancel();
    return new Promise(resolve => {
      sf.info = {};
      sf.history = [];
      sf.bestDepth = 0;
      sf.lastInfoAt = 0;
      const p = {
        onInfo: onInfo || null,
        onProgress: onProgress || null,
        resolve: resolve,
        fen: fen,
        plan: plan,
        started: false,
        t0: now(),
        recent: [],        // evaluasi akhir tiap kedalaman: {depth, uci, score}
        stopSent: false,
        safetyTimer: null
      };
      p.safetyTimer = setTimeout(() => {
        if (sf.pending === p && p.started && !p.stopSent) {
          p.stopSent = true;
          send('stop');
        }
      }, MAX_THINK_MS);
      sf.pending = p;
      if (!sf.cancelWait) startSearch(p);
    });
  };

  window.sfCandidates = function () {
    const out = [];
    for (const h of sf.history) {
      if (out.some(x => x.uci === h.uci)) continue;
      const m = window.uciToMove(h.uci);
      if (m) out.push({ m: m, val: scoreCp(h) });
      if (out.length >= 3) break;
    }
    return out;
  };

  window.uciToMove = function (uci) {
    if (!uci || typeof legalMoves !== 'function') return null;
    // UCI promosi = "f2f1q", sedangkan moveLabel() = "f2f1=Q" → buang '='
    const target = String(uci).toLowerCase().replace('=', '').replace(/^0000$/, '');
    if (!target) return null;
    const moves = legalMoves(board, turn, { castling: castling, ep: ep, halfmove: halfmove, fullmove: fullmove });
    for (const m of moves) {
      if (typeof moveLabel === 'function' && moveLabel(m).toLowerCase().replace('=', '') === target) return m;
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
      send('setoption name MultiPV value 1'); // kekuatan penuh, panah dari riwayat kedalaman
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
    if (line.indexOf('info depth ') === 0 && line.indexOf(' currmove ') > 0) {
      if (sf.cancelWait || !sf.pending || !sf.pending.started) return;
      const p = sf.pending;
      if (p && p.onProgress) {
        const dm = /depth (\d+)/.exec(line);
        const cm = /currmove (\S+)/.exec(line);
        if (dm && cm) {
          const nowMs = now();
          if (nowMs - sf.lastInfoAt >= 250) {
            sf.lastInfoAt = nowMs;
            p.onProgress({ depth: parseInt(dm[1], 10), uci: cm[1] });
          }
        }
      }
      return;
    }
    // Baris info dari pencarian lama (saat menunggu bestmove pembatalan) jangan
    // mencemari info/history/early-stop pencarian baru.
    if (line.indexOf('info ') === 0) {
      if (sf.cancelWait || !sf.pending || !sf.pending.started) return;
      const dm = /depth (\d+)/.exec(line);
      const sm = /score (cp|mate) (-?\d+)/.exec(line);
      const pm = / pv (\S+)/.exec(line);
      const nm = /nodes (\d+)/.exec(line);
      if (!dm || !sm || !pm) return;
      const d = parseInt(dm[1], 10);
      const entry = {
        depth: d,
        score: sm[1] === 'cp' ? parseInt(sm[2], 10) : undefined,
        scoreMate: sm[1] === 'mate' ? parseInt(sm[2], 10) : undefined,
        nodes: nm ? parseInt(nm[1], 10) : 0,
        pv: / pv (.+)$/.exec(line)[1].trim(),
        uci: pm[1]
      };
      sf.info[1] = entry;
      if (d > sf.bestDepth) sf.bestDepth = d;

      const prev = sf.history[0];
      if (!prev || prev.uci !== entry.uci) sf.history.unshift(entry);
      else { prev.depth = d; prev.nodes = entry.nodes; prev.score = entry.score; prev.scoreMate = entry.scoreMate; }
      if (sf.history.length > 16) sf.history.length = 16;

      const p = sf.pending;
      if (!p) return;
      if (now() - sf.lastInfoAt >= 140) {
        sf.lastInfoAt = now();
        if (p.onInfo) p.onInfo({ depth: sf.bestDepth, nodes: entry.nodes, score: scoreCp(entry) });
      }
      // Early-stop dinamis: tidak boleh berhenti sebelum kedalaman & waktu minimum tercapai.
      // Setelah itu, stop bila evaluasi benar-benar stabil; posisi tajam terus mendalam
      // hingga plafon aman 60 detik.
      const plan = p.plan || {};
      const minD = plan.minDepth || 18;
      const minThinkMs = plan.minThinkMs || 3000;
      const softMs = plan.softMs || 8000;
      if (!p.stopSent && d >= minD && d < plan.maxDepth && entry.score !== undefined) {
        const elapsed = now() - p.t0;
        if (elapsed < minThinkMs) return;
        p.recent.push({ depth: d, uci: entry.uci, score: entry.score });
        if (p.recent.length > 4) p.recent.shift();
        const r = p.recent;
        const spread = Math.max(...r.map(x => x.score)) - Math.min(...r.map(x => x.score));
        const last2 = r.length >= 2 && r[r.length - 1].uci === r[r.length - 2].uci
          && Math.abs(r[r.length - 1].score - r[r.length - 2].score) <= 8;
        const stable = (r.length >= 3 && r.every(x => x.uci === r[0].uci) && spread <= 6)
          || (elapsed >= softMs && last2)
          || (r.length >= 3 && elapsed >= softMs && spread <= 12);
        if (stable) {
          p.stopSent = true;
          send('stop');
        }
      }
      return;
    }
    if (line.indexOf('bestmove ') === 0) {
      if (sf.cancelWait) {
        // bestmove dari pencarian yang dibatalkan: buang, lalu boleh mulai pencarian baru
        sf.cancelWait = false;
        clearTimeout(sf.cancelTimer);
        if (sf.pending && !sf.pending.started) startSearch(sf.pending);
        return;
      }
      const p = sf.pending;
      if (!p || !p.started) return;
      const bm = /bestmove (\S+)/.exec(line);
      finishPending({
        uci: bm ? bm[1] : '(none)',
        fen: p.fen,
        info: sf.info,
        depth: sf.bestDepth,
        nodes: sf.info[1] ? sf.info[1].nodes : 0,
        ms: Math.round(now() - p.t0)
      });
    }
  };

  // Tunggu hingga MainActivity selesai meluncurkan proses Stockfish, lalu handshake UCI.
  function startHandshakePoll() {
    const start = Date.now();
    const poll = setInterval(() => {
      if (bridge()) {
        clearInterval(poll);
        sf.handshake();
      } else if (Date.now() - start > 15000) {
        clearInterval(poll);
      }
    }, 100);
  }
  window.startHandshakePoll = startHandshakePoll;
  startHandshakePoll();
})();
