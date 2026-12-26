# Catur vs CPU (Android APK)

Game catur sederhana lawan CPU untuk Android. Dibungkus sebagai aplikasi WebView (offline, tanpa server).

## Fitur
- Main sebagai Putih atau Hitam
- Level CPU: 1–10 (Mudah → Level 10 / Max)
- Mesin catur minimax + alpha-beta + PVS + transposition table + killer/history + null-move + quiescence, iterative deepening
- Evaluasi strategi berbasis fase (pembukaan/middle/endgame): pawn shield & file terbuka di sekitar raja, pusat, pion tersambung/terisolasi/ganda, pion lewat (skala endgame), benteng di file terbuka & baris ke-7, bishop pair; ditambah early-exit saat evaluasi stabil
- Budget waktu adaptif (Level 10 maks 30 detik): pembukaan & langkah terpaksa cepat, middlegame kompleks / posisi tajam lebih lama, endgame menyesuaikan perlombaan pion
- Visualisasi proses mikir langsung di papan via panah kandidat (hijau = terbaik sementara, kuning = 2 alternatif), tanpa angka/teks
- Daftar langkah (notasi SAN), Undo, highlight langkah terakhir, deteksi skak/skakmat/remis
- Promosi pion (pilih menteri/benteng/gajah/kuda)
- Offline (tanpa izin internet)

## Build
APK dibangun otomatis lewat GitHub Actions (`.github/workflows/build-apk.yml`).
- Buka tab **Actions** → workflow **Build Android APK** → download artifact `catur-vs-cpu-debug-apk`.

Build lokal (jika punya Android SDK + Gradle):
```bash
gradle assembleDebug
```

## Struktur
- `app/src/main/assets/index.html` — UI + engine catur (JS)
- `app/src/main/java/com/fajar/catur/MainActivity.java` — WebView wrapper
- `.github/workflows/build-apk.yml` — CI build APK
