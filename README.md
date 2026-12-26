# Catur vs CPU (Android APK)

Game catur lawan **Stockfish 19 Full** untuk Android. Dibungkus sebagai aplikasi WebView (offline, tanpa server, tanpa izin internet).

## Fitur
- Main sebagai Putih atau Hitam
- **Satu-satunya mesin CPU: Stockfish 19 Full** (rilis `sf_19`, NNUE SFNNv16 penuh tertanam ~98 MB), dikompilasi native arm64 PIE via Android NDK r27c di GitHub Actions dan dijalankan rootless dari `nativeLibraryDir`
- Multi-thread (hingga 8 thread sesuai jumlah core; di Mi 17: 8 thread ~3,39 juta nps vs 1,72 juta nps pada 4 thread, Hash 512 MB), **MultiPV 1 (kekuatan penuh)**; panah kandidat diambil dari riwayat langkah terbaik antar-kedalaman
- **Pencarian dinamis tanpa `movetime`**: kedalaman adaptif 24–34 sesuai fase & kompleksitas posisi (`go depth`), minimal berpikir 2,2–3,2 dtk dan tidak berhenti sebelum kedalaman minimum 20+; early-stop ketat (minimal 3 kedalaman berturut-turut dengan langkah sama & spread ≤ 4 cp; atau 4 kedalaman & spread ≤ 8 cp setelah `softMs`), dengan **plafon keras 10 detik** untuk semua pencarian (termasuk analisa akurasi)
- **Pembukaan ringan & cepat**: 10 langkah pertama dengan material lengkap cukup kedalaman 14–18 dan maks 5 dtk (tidak perlu berpikir mendalam); setelah itu kekuatan penuh aktif kembali
- **Pondering (tombol on/off, aktif default)**: saat giliran kamu, Stockfish memakai waktumu untuk mencari balasan yang diprediksi dari PV utama (`go ponder`, maks **60 dtk per giliran**, otomatis stop saat app ke background). Bila langkahmu cocok (`ponderhit`), CPU lanjut dari hash, kedalaman, evaluasi & kandidat yang sudah terkumpul tanpa mengulang dari nol (early-stop memakai stabilitas hasil ponder dengan konfirmasi ≥1 kedalaman baru & ≥1,2 dtk); bila meleset, pencarian dimulai ulang untuk posisi sebenarnya. Plafon mikir tetap **10 dtk**, jadi pondering benar-benar mempercepat & memperkuat balasan
- Aturan & validasi langkah di sisi klien (legal moves, rokade, en passant, promosi, skak/skakmat/remis, pengulangan 3x, material tidak cukup, 50 langkah); `bestmove` dari Stockfish dipetakan ke langkah legal sebelum dieksekusi. Serialisasi UCI ketat: hanya satu pencarian aktif, `stop` menunggu `bestmove` pencarian lama sebelum `position`+`go` baru dikirim, dan FEN hasil dicocokkan agar `bestmove` basi tak pernah dipakai
- Visualisasi proses mikir: status diperbarui tiap 250 ms dari snapshot langsung (`kedalaman · node · n/s · detik · currmove`) sehingga tidak pernah tampak diam saat analisa mendalam (saat menunggu `stop`→`bestmove` juga tetap menampilkan angka & alasan transisi yang bergerak, bukan pesan generik) + hingga 4 panah kandidat unik dari riwayat kedalaman (MultiPV 1 tetap penuh kekuatan; Stockfish mengevaluasi semua langkah tapi hanya membuka 1 PV per kedalaman) + status `Stockfish 19 dN - langkah · ms · node` yang **tetap tertampil setelah langkah selesai**; biner otomatis diulang bila proses berhenti tak terduga
- **Riwayat & laporan akurasi**: partai otomatis tersimpan di `localStorage` (5 partai terakhir, tahan restart); tombol **Riwayat & Akurasi** menampilkan daftar langkah dan menghitung akurasi CPU vs pemain (rumus centipawn loss → persentase) memakai Stockfish 19 `d16, MultiPV 8` on-demand, lalu kembali ke MultiPV 1
- **Tahan minimize / process kill**: posisi partai berjalan disimpan setiap langkah dan pencarian dihentikan saat app masuk background (menghindari *phantom process killer* Android yang membunuh child process CPU-tinggi); saat dibuka lagi papan dilanjutkan, bukan reset
- Papan klasik Cburnett SVG (bidak putih berisi putih bertepi hitam, bidak hitam abu gelap `#4a4a4a` termasuk pion & benteng agar tidak terlalu gelap, keduanya sedikit timbul) ditampilkan selebar layar + baris bidak yang dimakan oleh Kamu dan CPU di atas/bawah papan dengan latar terang agar kontras (tahan undo & restore)
- Tombol putar papan, Undo, highlight merah menyala untuk langkah terakhir
- Promosi pion (pilih menteri/benteng/gajah/kuda)
- Efek suara offline (klip WAV tertanam, diputar via HTML5 Audio: klik langkah, tangkap, rokade, skak, akhir partai) + tombol mute di judul
- Offline (tanpa izin internet)

## Build
APK dibangun otomatis lewat GitHub Actions (`.github/workflows/build-apk.yml`), termasuk kompilasi Stockfish 19 Full dari sumber resmi `official-stockfish/Stockfish` tag `sf_19` dengan NDK r27c (`ARCH=armv8 COMP=ndk`, PIE + page alignment 16 KB).
- Buka tab **Actions** → workflow **Build Android APK** → download artifact `catur-vs-cpu-debug-apk` (~70 MB, hanya arm64-v8a).

Build lokal tanpa biner Stockfish (`gradle assembleDebug`) akan menghasilkan APK UI tanpa mesin CPU; gunakan artifact CI untuk bermain melawan Stockfish 19.

## Struktur
- `app/src/main/assets/index.html` — UI + koordinator UCI Stockfish
- `app/src/main/assets/stockfish.js` — jembatan UCI: FEN, handshake, parsing `info`/`bestmove`, kandidat panah
- `app/src/main/assets/engine.js` — aturan catur & validasi langkah (tanpa mesin pencarian)
- `app/src/main/assets/pieces/` — 12 bidak klasik Cburnett SVG (putih & hitam)
- `app/src/main/assets/sounds.js` — klip WAV offline
- `app/src/main/java/com/fajar/catur/MainActivity.java` — WebView wrapper + WebViewAssetLoader + proses Stockfish & `stockfishBridge`
- `app/src/main/jniLibs/arm64-v8a/libstockfish.so` — dihasilkan CI (tidak di-commit), diekstrak ke `nativeLibraryDir`
- `tools/engine-test.js` — regresi perft, FEN, pemetaan UCI, dan alur `cpuMove` via mock UCI
- `.github/workflows/build-apk.yml` — CI build Stockfish 19 + APK
