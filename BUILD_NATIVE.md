# Panduan Distribusi & Pengujian Dua Varian Android (.APK)

Proyek **GURU ADMIN PRO** kini mendukung **2 varian aplikasi** dalam satu basis kode menggunakan **Kotlin + Gradle Kotlin DSL (`productFlavors`)**:

| Varian | Nama Aplikasi | Application ID | Target Pengguna | Database |
| :--- | :--- | :--- | :--- | :--- |
| **USER (`user`)** | `GURU ADMIN PRO` | `id.sch.guruadminpro.app` | Admin & Guru Sekolah | **Produksi Sekolah** (`ai-studio-remix...` + `guru_admin_pro_db_v1`) |
| **DEVELOPER (`dev`)** | `GURU ADMIN PRO DEV` | `id.sch.guruadminpro.dev` | Pengembang / QA | **Terisolasi** (Sandbox `guru_admin_pro_dev_db_v1` atau `VITE_DEV_FIRESTORE_DB_ID` terpisah; **DB produksi diblokir**) |

---

## 1. Menyiapkan Keystore Permanen & Android Developer Console

1. Buka aplikasi **GURU ADMIN PRO** → **Pengaturan** → **Integrasi GitHub & Keystore Permanen**.
2. Hubungkan akun GitHub dan pilih repositori target.
3. Klik **Buat & Simpan Keystore Permanen ke GitHub** agar GitHub Actions Secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) tersimpan aman.
4. Daftarkan package **`id.sch.guruadminpro.app`** dan **SHA-256 Certificate Fingerprint** di **Android Developer Console**.
5. Jika diminta verifikasi kepemilikan (`adi-registration.properties`), tempelkan isinya pada panel Integrasi GitHub lalu simpan.
6. Varian `user` (`GURU-ADMIN-PRO.apk`) sudah dikeraskan keamanannya (`isDebuggable = false`, `android:allowBackup = false`, `android:usesCleartextTraffic = false`, `@xml/network_security_config`, tanpa API debugging WebView). Jika HP tetap menampilkan *"Aplikasi terdeteksi tidak aman"* saat instal manual (sideload) sebelum verifikasi Google Play Protect/ADI selesai, pastikan bukan memakai keystore sementara, pilih **Detail selengkapnya → Tetap instal** pada Play Protect, dan matikan sementara **Pemblokir Otomatis (Auto Blocker)** pada perangkat Samsung.

---

## 2. Membangun di Android Studio (Kotlin & Gradle Kotlin DSL)

1. Sinkronkan web bundle sesuai varian yang ingin diuji:
   - Untuk **USER VERSION**:
     ```bash
     npm run build:user
     npx cap sync android
     npm run android:configure
     ```
   - Untuk **DEVELOPER VERSION**:
     ```bash
     npm run build:dev
     npx cap sync android
     npm run android:configure
     ```
2. Buka folder `android/` di **Android Studio**:
   - Buka panel **Build Variants** (sisi kiri bawah Android Studio).
   - Pilih `userDebug` / `userRelease` untuk menguji **GURU ADMIN PRO**, atau `devDebug` / `devRelease` untuk menguji **GURU ADMIN PRO DEV**.
   - Jalankan ke perangkat/emulator atau via terminal:
     ```bash
     cd android
     ./gradlew assembleUserRelease
     ./gradlew assembleDevRelease
     ```

---

## 3. Build Otomatis via GitHub Actions

Workflow `.github/workflows/build-native-apps.yml` otomatis menghasilkan dua file APK bertanda tangan keystore permanen:
- `release-apk/GURU-ADMIN-PRO.apk` (`user` — produksi untuk guru & admin)
- `release-apk/GURU-ADMIN-PRO-DEV.apk` (`dev` — diagnostik untuk pengembang)

Keduanya memakai `applicationId` dan `FileProvider` berbeda sehingga **bisa dipasang berdampingan** di satu HP Android yang sama.

---

## 4. Panduan Pengujian Masing-Masing Varian

### A. Pengujian USER VERSION (`GURU ADMIN PRO`)
1. Pasang `GURU-ADMIN-PRO.apk` atau jalankan `userRelease` di Android Studio.
2. Periksa launcher HP: nama aplikasi tampil **`GURU ADMIN PRO`** dengan package **`id.sch.guruadminpro.app`**.
3. Login sebagai Admin/Guru sekolah dan pastikan:
   - Seluruh menu sekolah berjalan normal (Absensi, Penilaian, Perangkat Ajar, Laporan, Master Data Sheets).
   - **Tidak ada** menu **Developer Tools** di sidebar maupun menu mobile.
   - **Tidak ada** debug log atau WebView remote debugging (`chrome://inspect` tidak menampilkan WebView produksi).
   - Akses ke `/api/dev/health` ditolak backend (`HTTP 403`).

### B. Pengujian DEVELOPER VERSION (`GURU ADMIN PRO DEV`)
1. Pasang `GURU-ADMIN-PRO-DEV.apk` (dapat dipasang bersamaan dengan versi User).
2. Periksa launcher HP: nama aplikasi tampil **`GURU ADMIN PRO DEV`** dengan package **`id.sch.guruadminpro.dev`**.
3. Login di versi DEV lalu buka menu **Developer Tools**:
   - **Informasi Versi & Varian**: pastikan `flavor = dev`, `applicationId = id.sch.guruadminpro.dev`, dan informasi versi dari `AppFlavorPlugin.kt` cocok.
   - **Koneksi Server Backend**: klik **Uji Koneksi Server** dan pastikan status `OK` dengan latensi ms tampil tanpa secret/password.
   - **Status Database Uji**: pastikan status menunjukkan **DB Produksi: Diblokir Aman** dan storage memakai `guru_admin_pro_dev_db_v1`.
   - **Uji Isolasi**: ubah data atau tekan **Reset Database Uji** di varian DEV, lalu buka varian USER — pastikan data sekolah produksi tidak berubah sedikit pun.
   - **Uji Redaksi Log**: klik **Uji Redaksi Log** dan pastikan token, email, serta password otomatis berubah menjadi `[REDACTED]`.
