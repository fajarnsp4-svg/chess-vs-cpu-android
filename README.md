# Catur vs CPU (Android)

Aplikasi catur offline lawan **Stockfish 19 Full** untuk Android (arm64-v8a). Dibungkus sebagai WebView tanpa server dan tanpa izin internet. Versi saat ini: **2.0.15** (`versionCode 41`).

## Spesifikasi

| Aspek | Nilai |
| --- | --- |
| Mesin | Satu-satunya mesin: Stockfish 19 Full (`sf_19`, NNUE SFNNv16 ~98 MB), native arm64 PIE, rootless dari `nativeLibraryDir` |
| Thread / Hash | Hingga 8 thread, Hash 512 MB (di Mi 17 ≈ 3,39 juta n/s) |
| MultiPV | 1 (kekuatan penuh); panah kandidat diambil dari riwayat langkah terbaik antar-kedalaman |
| Pencarian | `go depth` adaptif 24–34 (minimal kedalaman 20+), tanpa `movetime`, early-stop berbasis stabilitas |
| Plafon mikir | **10 detik** keras untuk semua pencarian, termasuk setelah `ponderhit` dan analisa akurasi |
| Pembukaan | 6 langkah pertama (material lengkap): kedalaman 14–18, maks 5 detik |
| Pondering | `go ponder` maks **60 detik** per giliran (5 detik saat pembukaan), tombol on/off; hasilnya menyemai hash, evaluasi & kandidat untuk `ponderhit` |
| Akurasi | Rumus centipawn-loss gaya chess.com, analisa on-demand `d16, MultiPV 8` lalu kembali ke MultiPV 1 |

## Fitur

**Mesin & pencarian**
- Early-stop ketat: minimal 3 kedalaman berturut-turut dengan langkah sama & spread ≤ 4 cp, atau 4 kedalaman & spread ≤ 8 cp setelah `softMs` (2,2–3,2 dtk minimum berpikir di fase normal).
- Pondering memakai waktu pemain untuk mencari balasan yang diprediksi dari PV utama. Bila langkah pemain cocok (`ponderhit`), CPU lanjut tanpa mengulang dari nol dan memakai stabilitas hasil ponder; bila meleset, pencarian dimulai ulang untuk posisi sebenarnya. Otomatis berhenti saat aplikasi ke background.
- Serialisasi UCI ketat: hanya satu pencarian aktif; `stop` menunggu `bestmove` lama sebelum `position`+`go` baru dikirim, dan FEN dicocokkan agar `bestmove` basi tak pernah dipakai. Proses Stockfish otomatis diulang bila berhenti tak terduga.
- Tahan minimize / *phantom process killer* Android: posisi partai disimpan di `localStorage` (`caturLive`) setiap langkah dan pencarian dihentikan sinkron dari `MainActivity.onPause()`. Saat dibuka lagi partai dilanjutkan, bukan reset.

**Aturan & antarmuka**
- Validasi lengkap di sisi klien: legal moves, rokade, en passant, promosi (menteri/benteng/gajah/kuda), skak/skakmat/remis, pengulangan 3×, material tidak cukup, aturan 50 langkah. `bestmove` dipetakan ke langkah legal sebelum dieksekusi.
- Status berpikir transparan tiap 250 ms: kedalaman, node, n/s, detik, dan `currmove` (termasuk saat menunggu transisi `stop → bestmove`); status `Stockfish 19 dN …` tetap tertampil setelah langkah selesai. Baris status tinggi tetap (teks dipangkas elipsis), sehingga tidak menggeser papan saat panjangnya berubah.
- Papan klasik Cburnett SVG selebar layar: bidak putih berisi putih bertepi hitam, bidak hitam abu gelap `#4a4a4a` (termasuk pion & benteng), keduanya sedikit timbul. Baris **Kamu (… ) makan** dan **CPU (… ) makan** dengan latar terang menampilkan bidak lawan yang tertangkap (tahan undo, flip & restore).
- Highlight merah menyala untuk langkah terakhir, tombol putar papan, Undo, tombol pondering, efek suara WAV offline dengan tombol mute.
- **Riwayat & Akurasi**: 5 partai terakhir tersimpan di `localStorage`; laporan menampilkan daftar langkah serta akurasi CPU vs pemain.

## Build & pengujian

CI GitHub Actions (`.github/workflows/build-apk.yml`) menjalankan tes regresi, mengompilasi Stockfish 19 dari tag resmi `official-stockfish/Stockfish` `sf_19` dengan NDK r27c (`ARCH=armv8 COMP=ndk`, PIE + page alignment 16 KB), lalu membangun APK:

- Buka tab **Actions** → **Build Android APK** → unduh artifact `catur-vs-cpu-debug-apk` (~80 MB, arm64-v8a saja).
- `gradle assembleDebug` lokal tanpa biner Stockfish hanya menghasilkan APK UI tanpa mesin CPU; gunakan artifact CI untuk bermain.
- Tes regresi (perft, FEN, pemetaan UCI, plafon waktu, ponderhit, bidak termakan) dijalankan dengan `node tools/engine-test.js`.

## Struktur repo

| Path | Isi |
| --- | --- |
| `app/src/main/assets/index.html` | UI, aturan koordinator & pondering |
| `app/src/main/assets/engine.js` | Aturan catur & validasi langkah (tanpa mesin pencarian) |
| `app/src/main/assets/stockfish.js` | Jembatan UCI Stockfish, parsing `info`/`bestmove`, kandidat panah |
| `app/src/main/assets/pieces/` | 12 bidak klasik Cburnett SVG |
| `app/src/main/assets/sounds.js` | Klip WAV offline (dari `tools/gen-sounds.py`) |
| `app/src/main/java/com/fajar/catur/MainActivity.java` | WebView wrapper, `WebViewAssetLoader`, proses Stockfish & `stockfishBridge` |
| `app/src/main/jniLibs/arm64-v8a/libstockfish.so` | Dihasilkan CI, tidak di-commit |
| `tools/engine-test.js` | Regresi aturan catur + mock UCI |
| `tools/gen-sounds.py` | Generator `sounds.js` |
| `.github/workflows/build-apk.yml` | CI build Stockfish 19 + APK |

## Riwayat versi

Lihat [`CHANGELOG.md`](CHANGELOG.md) untuk ringkasan perubahan seri 2.0.x (Stockfish 19 Full, stabilitas UCI, pondering, tampilan bidak & bidak termakan).
