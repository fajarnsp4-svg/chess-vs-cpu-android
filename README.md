# Catur vs CPU (Android APK)

Game catur sederhana lawan CPU untuk Android. Dibungkus sebagai aplikasi WebView (offline, tanpa server).

## Fitur
- Main sebagai Putih atau Hitam
- Level CPU: 1–10 (Mudah → Level 10 / Max)
- Mesin catur minimax + alpha-beta + PVS + transposition table + killer/history + null-move + quiescence, iterative deepening dengan budget waktu (Level 10: depth 10, ~7 detik maks)
- Undo, highlight langkah terakhir, deteksi skak/skakmat/remis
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
