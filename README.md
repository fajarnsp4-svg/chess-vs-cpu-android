# Catur vs CPU (Android APK)

Game catur sederhana lawan CPU untuk Android. Dibungkus sebagai aplikasi WebView (offline, tanpa server).

## Fitur
- Main sebagai Putih atau Hitam
- Level CPU: Max saja (tanpa pilihan level lain)
- Mesin catur minimax + alpha-beta + PVS + aspiration window + late-move reduction + futility/razoring/reverse-futility pruning + transposition table + killer/history + null-move + quiescence (termasuk evasion skak), iterative deepening hingga kedalaman 24
- **Pencarian paralel Lazy SMP** memakai Web Workers (hingga 4 worker + thread utama) lewat `WebViewAssetLoader` origin `https://appassets.androidplatform.net/assets/`; hasil terbaik dipilih dari kedalaman terdalam + konsensus, tanpa mengurangi kedalaman atau kekuatan tiap thread
- Hot path dioptimalkan (make/unmake in-place tanpa kloning papan per node, tabel arah statis) ≈ 2,5× lebih banyak node/detik
- Evaluasi strategi berbasis fase (pembukaan/middle/endgame): pawn shield & file terbuka di sekitar raja, pusat, pion tersambung/terisolasi/ganda, pion lewat (skala endgame), benteng di file terbuka & baris ke-7, bishop pair; ditambah early-exit saat evaluasi stabil
- **Prediksi balasan pemain**: untuk kandidat root yang nilainya hampir sama (≤25 cp), CPU memodelkan balasan user yang paling plausibel (prioritas taktis/posisional + kualitas balasan) lalu memilih langkah dengan ekspektasi terbaik terhadap balasan tersebut; bobot minimax tetap dominan (85%) dan keunggulan taktis jelas tidak pernah dikalahkan
- Koreksi asimetri warna pada null-move / reverse-futility pruning, skor mate di tabel transposisi, serta penghapusan skor mate palsu saat horizon quiescence berakhir dalam skak; early-exit dilepas agar kedalaman terus naik sampai budget adaptif habis
- Koreksi evaluasi simetris warna (`typeOf(pp)==='p'` pada deteksi pion lewat & perisai raja): sebelumnya pion Hitam yang diblokir pion Putih tetap dianggap "passed" dan Raja Putih tidak mendapat bonus perisai, sehingga CPU sebagai Hitam meremehkan kehilangan buah dan mengorbankan kuda untuk pion
- Anti-shuffle: penalti kecil (18 cp) pada langkah diam yang langsung membalik langkah CPU sebelumnya (mis. `...Rg8` lalu `...Rh8`), diterapkan di main thread maupun Web Worker; hanya memecah near-tie, tidak pernah mengalahkan keunggulan taktis
- Budget waktu adaptif (maks 60 detik): pembukaan & langkah terpaksa cepat, middlegame kompleks / posisi tajam lebih lama, endgame menyesuaikan perlombaan pion
- Visualisasi proses mikir: panah kandidat langsung di papan (hijau = terbaik sementara, kuning = 2 alternatif) + status `CPU dN (done/total) - langkah · ms · node` di sebelah kanan status yang **tetap tertampil setelah langkah selesai**
- Tombol putar papan, Undo, highlight merah menyala untuk langkah terakhir, deteksi skak/skakmat/remis
- Promosi pion (pilih menteri/benteng/gajah/kuda)
- Efek suara offline (klip WAV tertanam, diputar via HTML5 Audio: klik langkah, tangkap, rokade, skak, akhir partai) + tombol mute di judul
- Offline (tanpa izin internet)

## Build
APK dibangun otomatis lewat GitHub Actions (`.github/workflows/build-apk.yml`).
- Buka tab **Actions** → workflow **Build Android APK** → download artifact `catur-vs-cpu-debug-apk`.

Build lokal (jika punya Android SDK + Gradle):
```bash
gradle assembleDebug
```

## Struktur
- `app/src/main/assets/index.html` — UI + koordinator paralel
- `app/src/main/assets/engine.js` — engine catur (dipakai UI & Web Worker)
- `app/src/main/assets/engine-worker.js` — worker Lazy SMP
- `app/src/main/assets/sounds.js` — klip WAV offline
- `app/src/main/java/com/fajar/catur/MainActivity.java` — WebView wrapper + WebViewAssetLoader
- `.github/workflows/build-apk.yml` — CI build APK
