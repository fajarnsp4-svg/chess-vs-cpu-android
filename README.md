# Catur vs CPU (Android APK)

Game catur lawan **Stockfish 19 Full** untuk Android. Dibungkus sebagai aplikasi WebView (offline, tanpa server, tanpa izin internet).

## Fitur
- Main sebagai Putih atau Hitam
- **Satu-satunya mesin CPU: Stockfish 19 Full** (rilis `sf_19`, NNUE SFNNv16 penuh tertanam ~98 MB), dikompilasi native arm64 PIE via Android NDK r27c di GitHub Actions dan dijalankan rootless dari `nativeLibraryDir`
- Multi-thread (2–4 thread sesuai jumlah core, Hash 256 MB), **MultiPV 1 (kekuatan penuh)**; panah kandidat diambil dari riwayat langkah terbaik antar-kedalaman
- **Pencarian dinamis tanpa `movetime`**: kedalaman adaptif 22–30 sesuai fase & kompleksitas posisi (`go depth`), minimal berpikir 3–4,5 dtk dan tidak berhenti sebelum kedalaman minimum 18+; setelah itu berhenti bila evaluasi benar-benar stabil (3 kedalaman berturut-turut, selisih ≤ 6 cp), dengan plafon aman **60 detik** bila posisi benar-benar keras
- Aturan & validasi langkah di sisi klien (legal moves, rokade, en passant, promosi, skak/skakmat/remis, pengulangan 3x, material tidak cukup, 50 langkah); `bestmove` dari Stockfish dipetakan ke langkah legal sebelum dieksekusi. Serialisasi UCI ketat: hanya satu pencarian aktif, `stop` menunggu `bestmove` pencarian lama sebelum `position`+`go` baru dikirim, dan FEN hasil dicocokkan agar `bestmove` basi tak pernah dipakai
- Visualisasi proses mikir: status diperbarui tiap 250 ms dari snapshot langsung (`kedalaman · node · n/s · detik · currmove`) sehingga tidak pernah tampak diam saat analisa mendalam + hingga 4 panah kandidat unik dari riwayat kedalaman (MultiPV 1 tetap penuh kekuatan; Stockfish mengevaluasi semua langkah tapi hanya membuka 1 PV per kedalaman) + status `Stockfish 19 dN - langkah · ms · node` yang **tetap tertampil setelah langkah selesai**; biner otomatis diulang bila proses berhenti tak terduga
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
- `app/src/main/assets/sounds.js` — klip WAV offline
- `app/src/main/java/com/fajar/catur/MainActivity.java` — WebView wrapper + WebViewAssetLoader + proses Stockfish & `stockfishBridge`
- `app/src/main/jniLibs/arm64-v8a/libstockfish.so` — dihasilkan CI (tidak di-commit), diekstrak ke `nativeLibraryDir`
- `tools/engine-test.js` — regresi perft, FEN, pemetaan UCI, dan alur `cpuMove` via mock UCI
- `.github/workflows/build-apk.yml` — CI build Stockfish 19 + APK
