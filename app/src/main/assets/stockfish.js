/* ===== Stockfish 19 full (native arm64 UCI bridge) =====
 * Engine process dijalankan MainActivity dari nativeLibraryDir/libstockfish.so.
 * Baris UCI masuk lewat window.stockfishLine(line); perintah keluar lewat stockfishBridge.uci().
 * Pencarian dinamis: go depth <kedalaman adaptif>, berhenti lebih awal bila evaluasi stabil,
 * dengan plafon keras 10 detik. Saat giliran pemain, 'go ponder' memakai waktu pemain
 * hingga 60 detik untuk mencari balasan yang diprediksi; bila langkah cocok (ponderhit),
 * hash, kedalaman, kandidat & evaluasi ponder langsung dipakai melanjutkan pencarian CPU.
 *
 * Serialisasi UCI: selalu hanya ada SATU pencarian aktif. sfCancel() mengirim 'stop' dan
 * menandai pencarian itu cancelled; 'bestmove' berikutnya menutupnya dengan null. Pencarian
 * baru baru mengirim 'position'+'go' setelah prev.then(...) itu selesai, sehingga bestmove
 * yang tertunda tak pernah bisa tertelan permanen atau salah dianggap jawaban posisi baru.
 */
(function () {
  if (typeof window === 'undefined') return;

  const MAX_THINK_MS = 10000;     // plafon keras mikir (termasuk setelah ponderhit): 10 detik
  const MAX_PONDER_MS = 60000;    // plafon keras pondering di waktu pemain: 60 detik
  const DEFAULT_THREADS = 8;      // Mi 17: 8 core (2 prime + 6 mid)
  const DEFAULT_HASH = 512;       // MB, aman dengan RAM > 4 GB
  const sf = {
    ready: false,
    started: false,
    pending: null,
    info: {},          // multipv -> {depth, score, nodes, pv, uci}
    history: [],       // kandidat terbaik per kedalaman (panah + early-stop)
    bestDepth: 0,
    lastInfoAt: 0,
    latest: null,      // baris info lengkap terakhir: {depth, uci, score, nodes, nps, timeMs}
    currmove: null,    // {depth, uci} progres currmove terakhir (bila dikirim Stockfish)
    readyWaiters: []
  };

  function bridge() {
    return (typeof window.stockfishBridge !== 'undefined' && window.stockfishBridge.isAvailable())
      ? window.stockfishBridge : null;
  }
  function send(cmd) {
    const b = bridge();
    if (!b) return false;
    b.uci(cmd);
    return true;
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

  // Batalkan pencarian aktif: UCI menjamin 'bestmove' dikirim sebagai jawaban 'stop'.
  // Promise lama baru ditutup saat bestmove itu tiba (dengan null), sehingga urutan
  // perintah tetap sinkron dengan mesin tanpa timer/flag yang bisa macet.
  window.sfCancel = function () {
    if (!sf.pending || sf.pending.cancelled) return;
    sf.pending.cancelled = true;
    send('stop');
  };

  window.stockfishDied = function () {
    sf.ready = false;
    sf.started = false;
    finishPending(null);
    // Proses bisa keluar (mis. FEN ditolak / OOM): minta MainActivity meluncurkan ulang
    const b = (typeof window.stockfishBridge !== 'undefined') ? window.stockfishBridge : null;
    if (b && typeof b.restart === 'function') {
      setTimeout(() => b.restart(), 300);
      startHandshakePoll();
    }
  };

  function beginSearch(fen, plan, onInfo, onProgress, resolve) {
    sf.info = {};
    sf.history = [];
    sf.latest = null;
    sf.currmove = null;
    sf.bestDepth = 0;
    sf.lastInfoAt = 0;
    const p = {
      onInfo: onInfo || null,
      onProgress: onProgress || null,
      resolve: resolve,
      fen: fen,
      plan: plan,
      analysis: !!plan.analysis,
      ponder: !!plan.ponder,
      ponderExpected: plan.ponderExpected || null,
      t0: now(),
      recent: [],        // evaluasi akhir tiap kedalaman: {depth, uci, score}
      stopSent: false,
      cancelled: false,
      safetyTimer: null
    };
    p.safetyTimer = setTimeout(() => {
      if (sf.pending === p && !p.stopSent && !p.cancelled) {
        p.stopSent = send('stop');
      }
    }, p.ponder
      ? Math.min(MAX_PONDER_MS, plan.maxThinkMs || MAX_PONDER_MS)
      : Math.min(MAX_THINK_MS, plan.maxThinkMs || MAX_THINK_MS));
    sf.pending = p;
    if (plan.multiPV && plan.multiPV > 1) send('setoption name MultiPV value ' + plan.multiPV);
    send('position fen ' + fen);
    // 'go ponder' tanpa batas depth: cari sedalam mungkin di waktu pemain, dibatasi
    // safetyTimer 60 dtk; 'ponderhit' nanti melanjutkan hash & riwayat yang sudah terisi.
    send(p.ponder ? 'go ponder' : 'go depth ' + (plan.maxDepth || 28));
  }

  // plan: { minDepth, maxDepth, minThinkMs, softMs } — tanpa movetime; plafon keras 10 dtk
  window.sfSearch = function (fen, plan, onInfo, onProgress) {
    const prev = sf.pending;
    if (prev) window.sfCancel();
    return new Promise(resolve => {
      if (!prev) { beginSearch(fen, plan, onInfo, onProgress, resolve); return; }
      // Mulai pencarian baru tepat setelah bestmove pencarian lama menutup promise-nya
      const prevResolve = prev.resolve;
      prev.resolve = v => { prevResolve(v); beginSearch(fen, plan, onInfo, onProgress, resolve); };
    });
  };

  // Analisa akurasi on-demand: MultiPV sementara, tanpa early-stop, lalu kembali ke MultiPV 1
  window.sfAnalyze = function (fen, depth, multiPV) {
    return window.sfSearch(fen, {
      analysis: true,
      multiPV: multiPV || 8,
      maxDepth: depth || 16,
      minDepth: depth || 16,
      minThinkMs: 0,
      softMs: 0,
      maxThinkMs: MAX_THINK_MS
    }, null);
  };

  // Pondering: Stockfish mencari di waktu pemain untuk posisi setelah balasan yang diprediksi.
  // 'go ponder' tidak mengirim bestmove sampai ponderhit / stop, sehingga tetap memakai
  // satu antrean UCI yang sama dengan pencarian biasa (serialisasi ketat tanpa watchdog).
  window.sfPonder = function (fen, plan, expectedUci) {
    if (!sf.ready) return Promise.resolve(null);
    const prev = sf.pending;
    if (prev) window.sfCancel();
    return new Promise(resolve => {
      const begin = () => beginSearch(fen, Object.assign({}, plan, {
        ponder: true,
        ponderExpected: String(expectedUci || '').toLowerCase(),
        onInfo: null,
        onProgress: null
      }), null, null, resolve);
      if (!prev) { begin(); return; }
      const prevResolve = prev.resolve;
      prev.resolve = v => { prevResolve(v); begin(); };
    });
  };

  // Apakah langkah pemain cocok dengan prediksi ponder yang sedang berjalan?
  window.sfPonderMatch = function (uci) {
    const p = sf.pending;
    return !!(p && p.ponder && !p.cancelled && !p.stopSent &&
      p.ponderExpected === String(uci || '').toLowerCase());
  };

  // Lanjutkan pencarian ponder tanpa mengulang dari nol (kirim ponderhit).
  // Mengembalikan promise yang sama; resolve saat bestmove tiba, atau null bila tak ada ponder.
  window.sfPonderHit = function (plan, onInfo, onProgress, fen) {
    const p = sf.pending;
    if (!p || !p.ponder || p.cancelled || p.stopSent) return null;
    clearTimeout(p.safetyTimer);
    p.ponder = false;
    p.ponderExpected = null;
    p.t0 = now();
    p.plan = plan;
    p.onInfo = onInfo || null;
    p.onProgress = onProgress || null;
    // Ponder sudah mencari posisi ini: pakai evaluasi/kedalaman terakhirnya sebagai
    // modal early-stop & panah kandidat, lalu butuh >=1 kedalaman baru setelah hit.
    p.recent = sf.history.slice(0, 4)
      .filter(x => x.score !== undefined && x.depth >= (plan.minDepth || 14))
      .map(x => ({ depth: x.depth, uci: x.uci, score: x.score }));
    p.hitMinThinkMs = 1200;
    p.hitDepths = 0;
    if (fen) p.fen = fen;
    const out = new Promise(resolve => {
      const orig = p.resolve;
      p.resolve = v => { orig(v); resolve(v); };
    });
    p.safetyTimer = setTimeout(() => {
      if (sf.pending === p && !p.stopSent && !p.cancelled) p.stopSent = send('stop');
    }, Math.min(MAX_THINK_MS, plan.maxThinkMs || MAX_THINK_MS));
    send('ponderhit');
    return out;
  };

  // Pasang callback progres/penanda panah ke pencarian yang sedang berjalan (dipakai
  // setelah ponderhit, karena 'ponderhit' dikirim segera saat langkah pemain masuk).
  window.sfSetCallbacks = function (onInfo, onProgress) {
    const p = sf.pending;
    if (!p) return;
    p.onInfo = onInfo || null;
    p.onProgress = onProgress || null;
  };

  // Status pondering untuk UI (tidak mengganggu sfLive yang dipakai saat giliran CPU)
  window.sfPonderLive = function () {
    const p = sf.pending;
    if (!p || !p.ponder || p.cancelled || p.stopSent) return null;
    const l = sf.latest;
    return {
      depth: sf.bestDepth,
      nodes: l ? l.nodes : 0,
      nps: l ? l.nps : 0,
      expected: p.ponderExpected,
      ms: Math.round(now() - p.t0)
    };
  };

  // Snapshot status saat belum ada pencarian aktif (menunggu 'bestmove' dari 'stop',
  // transisi antrean UCI, atau mesin masih memuat): dipakai UI supaya baris status
  // tetap menampilkan progres & waktu yang bergerak, bukan pesan statis yang tampak macet.
  window.sfStatus = function () {
    const p = sf.pending;
    const l = sf.latest;
    let phase = 'idle';
    if (p) {
      phase = p.cancelled ? 'cancelling' : p.stopSent ? 'stopping'
        : p.ponder ? 'ponder' : 'searching';
    }
    return {
      phase: phase,
      depth: sf.bestDepth,
      nodes: l ? l.nodes : 0,
      nps: l ? l.nps : 0,
      ms: p ? Math.round(now() - p.t0) : 0
    };
  };

  // Snapshot progres langsung untuk status UI (tetap bergerak walau baris info jarang)
  window.sfLive = function () {
    const p = sf.pending;
    if (!p || p.cancelled || p.ponder) return null;
    const l = sf.latest;
    return {
      depth: sf.bestDepth,
      nodes: l ? l.nodes : 0,
      nps: l ? l.nps : 0,
      score: l ? scoreCp(l) : null,
      uci: l ? l.uci : null,
      currmove: sf.currmove ? sf.currmove.uci : null,
      ms: Math.round(now() - p.t0),
      stopping: !!p.stopSent
    };
  };

  // UCI kandidat mentah (untuk memetakan panah pada posisi prediksi ponder)
  window.sfHistoryUcis = function () {
    return sf.history.map(h => h.uci);
  };

  // pos opsional = {board,turn,castling,ep,halfmove,fullmove}; dipakai bila kandidat
  // berasal dari posisi lain (mis. hasil ponder pada posisi prediksi pemain)
  window.sfCandidates = function (pos) {
    const out = [];
    const legal = pos && pos.board ? window.legalMoves(pos.board, pos.turn, pos) : null;
    for (const h of sf.history) {
      if (out.some(x => x.uci === h.uci)) continue;
      const uci = String(h.uci || '').toLowerCase().replace('=', '');
      const m = legal
        ? legal.find(x => window.moveLabel(x).toLowerCase().replace('=', '') === uci)
        : window.uciToMove(h.uci);
      if (m) out.push({ m: m, val: scoreCp(h) });
      if (out.length >= 4) break;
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
      const threads = Math.min(DEFAULT_THREADS, Math.max(2, cores));
      send('setoption name Threads value ' + threads);
      send('setoption name Hash value ' + DEFAULT_HASH);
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
    // Baris info dari pencarian yang sudah dibatalkan diabaikan sampai bestmove-nya tiba;
    // bestmove tetap diproses untuk menutup promise pencarian lama.
    if (line.indexOf('info depth ') === 0 && line.indexOf(' currmove ') > 0) {
      const p = sf.pending;
      if (!p || p.cancelled) return;
      const dm = /depth (\d+)/.exec(line);
      const cm = /currmove (\S+)/.exec(line);
      if (dm && cm) {
        sf.currmove = { depth: parseInt(dm[1], 10), uci: cm[1] };
        const nowMs = now();
        if (p.onProgress && nowMs - sf.lastInfoAt >= 250) {
          sf.lastInfoAt = nowMs;
          p.onProgress({ depth: parseInt(dm[1], 10), uci: cm[1] });
        }
      }
      return;
    }
    if (line.indexOf('info ') === 0) {
      if (!sf.pending || sf.pending.cancelled) return;
      const dm = /depth (\d+)/.exec(line);
      const mm = /multipv (\d+)/.exec(line);
      const sm = /score (cp|mate) (-?\d+)/.exec(line);
      const pm = / pv (\S+)/.exec(line);
      const nm = /nodes (\d+)/.exec(line);
      const sp = /nps (\d+)/.exec(line);
      const tm = /time (\d+)/.exec(line);
      if (!dm || !sm || !pm) return;
      const p = sf.pending;
      const d = parseInt(dm[1], 10);
      const entry = {
        depth: d,
        score: sm[1] === 'cp' ? parseInt(sm[2], 10) : undefined,
        scoreMate: sm[1] === 'mate' ? parseInt(sm[2], 10) : undefined,
        nodes: nm ? parseInt(nm[1], 10) : 0,
        nps: sp ? parseInt(sp[1], 10) : 0,
        timeMs: tm ? parseInt(tm[1], 10) : 0,
        pv: / pv (.+)$/.exec(line)[1].trim(),
        uci: pm[1]
      };
      const mp = mm ? parseInt(mm[1], 10) : 1;
      if (p.analysis && d > sf.bestDepth) sf.info = {}; // simpan hanya kedalaman final
      sf.info[mp] = entry;
      if (mp === 1) sf.latest = entry;
      if (d > sf.bestDepth) sf.bestDepth = d;
      if (p.analysis) return; // analisa: kumpulkan info tanpa early-stop
      // Ponder juga mengisi sf.history & sf.latest: saat ponderhit, panah kandidat,
      // evaluasi & stabilitas kedalaman langsung melanjutkan hasil ponder.

      const prev = sf.history[0];
      if (!prev || prev.uci !== entry.uci) sf.history.unshift(entry);
      else { prev.depth = d; prev.nodes = entry.nodes; prev.score = entry.score; prev.scoreMate = entry.scoreMate; }
      if (sf.history.length > 16) sf.history.length = 16;

      if (now() - sf.lastInfoAt >= 100) {
        sf.lastInfoAt = now();
        if (p.onInfo) p.onInfo({ depth: sf.bestDepth, nodes: entry.nodes, nps: entry.nps, score: scoreCp(entry) });
      }
      if (p.ponder) return; // ponder: kumpulkan riwayat tanpa early-stop / callback
      if (p.hitMinThinkMs) p.hitDepths = (p.hitDepths || 0) + 1;

      // Early-stop ketat untuk akurasi tinggi: baru berhenti bila >=3 kedalaman berturut-turut
      // memilih langkah sama dengan spread evaluasi <=4 cp (atau <=8 cp setelah softMs dengan
      // 4 kedalaman konsisten). Posisi tajam / evaluasi bergoyang memakai penuh plafon waktu.
      const plan = p.plan || {};
      const minD = plan.minDepth || 22;
      const minThinkMs = p.hitMinThinkMs || plan.minThinkMs || 5000;
      const softMs = plan.softMs || 14000;
      if (!p.stopSent && mp === 1 && d >= minD && entry.score !== undefined) {
        const elapsed = now() - p.t0;
        if (elapsed < minThinkMs) return;
        if (p.hitMinThinkMs && !p.hitDepths) return; // konfirmasi >=1 kedalaman baru setelah ponderhit
        p.recent.push({ depth: d, uci: entry.uci, score: entry.score });
        if (p.recent.length > 4) p.recent.shift();
        const r = p.recent;
        const same = r.length >= 3 && r.every(x => x.uci === r[0].uci);
        const spread = Math.max(...r.map(x => x.score)) - Math.min(...r.map(x => x.score));
        const stable = (same && spread <= 4)
          || (same && r.length >= 4 && elapsed >= softMs && spread <= 8);
        if (stable) p.stopSent = send('stop');
      }
      return;
    }
    if (line.indexOf('bestmove ') === 0) {
      const p = sf.pending;
      if (!p) return;
      if (p.analysis) send('setoption name MultiPV value 1'); // kembalikan mode kekuatan penuh
      // Menutup pencarian lama yang dibatalkan; sfSearch berikutnya baru mulai setelah ini.
      if (p.cancelled) { finishPending(null); return; }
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
