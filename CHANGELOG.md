# Riwayat versi

Seri 1.x memakai mesin pencarian JavaScript internal. Sejak **2.0.0**, Stockfish 19 Full adalah satu-satunya mesin CPU (worker JS lama dihapus).

## 2.0.17
- Plafon mikir dipangkas **10 → 5 detik** (`softMs`/`minThinkMs` disesuaikan agar early-stop tetap dalam 5 dtk).
- Plafon pondering dipangkas **60 → 10 detik** (pembukaan tetap 5 dtk).

## 2.0.16
- Panah pondering ditampilkan di papan (biru putus-putus + kotak prediksi biru), dibedakan dari panah hijau/kuning saat CPU benar-benar berpikir. Panah dipetakan dari kandidat Stockfish pada **posisi setelah langkah pemain yang diprediksi**, lalu dibersihkan begitu langkah pemain masuk / ponder berhenti.
- `sfCandidates(pos)` kini bisa memetakan kandidat UCI ke posisi lain secara eksplisit; status ponder menandai "(prediksi)".

## 2.0.15
- Baris status diberi tinggi tetap & satu baris per teks (elipsis) agar papan tidak naik-turun saat teks berpikir memanjang/mendek.
- Pembukaan cepat dipangkas **10 → 6 langkah** (d14–18, maks 5 dtk); kekuatan penuh aktif mulai ply ke-6.

## 2.0.14
- Seluruh bidak hitam (termasuk pion & benteng) diisi abu-abu gelap `#4a4a4a`, bukan hitam pekat.
- Baris bidak yang dimakan diberi latar krem terang agar kontras dengan bidak abu-abu & putih.
- Plafon mikir dipangkas **20 → 10 detik** (`minThinkMs` 2,2–3,2 dtk, `softMs` ≤ 8,5 dtk); pondering tetap 60 detik.

## 2.0.13
- Bidak hitam diredupkan ke `#4a4a4a`; papan 10 langkah pembukaan (d14–18, maks 5 dtk).
- Plafon pondering **20 → 60 detik**; hasil ponder mengisi `sf.history`/`sf.latest`, dan `ponderhit` menyemai stabilitas + kandidat agar balasan lebih cepat tetap dalam plafon 20 dtk.
- Baris bidak yang pernah dimakan per pemain/CPU di atas & bawah papan (tahan undo/flip/restore).

## 2.0.12
- Set bidak klasik Cburnett SVG (12 file) + efek timbul, papan selebar layar.
- Status transisi UCI live menggantikan pesan statis "menyiapkan analisa"; pembukaan ringan 12 ply.

## 2.0.11
- Bidak putih murni `#fff` / hitam murni `#000` tanpa outline atau shadow.

## 2.0.10
- Plafon keras 20 detik untuk pencarian & analisa akurasi (dari 30 detik).

## 2.0.9
- Pondering (`go ponder` + `ponderhit`) dengan plafon 30 detik.

## 2.0.8
- `stop` sinkron dari `MainActivity.onPause()` + `caturLive` agar partai tidak reset saat minimize / *phantom process kill*.

## 2.0.7 – 2.0.1
- Plafon keras & pemulihan proses saat background; serialisasi UCI `stop → bestmove`; status berpikir langsung (kedalaman, node, n/s, detik) + hingga 4 panah kandidat; 8 thread / Hash 512 MB; riwayat partai & laporan akurasi; pencarian dinamis berbasis stabilitas tanpa `movetime`; pemetaan promosi UCI.

## 2.0.0
- Pasang Stockfish 19 Full native arm64 PIE (NNUE SFNNv16 lengkap) sebagai satu-satunya mesin CPU; hapus `engine-worker.js` dan semua fallback alpha-beta/PVS.
