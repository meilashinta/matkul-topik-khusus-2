

### **Prompt 1**
Buatlah dokumen `docs/product.md` untuk proyek **'High-Performance E-commerce Product API (Node.js)'**. 
**Latar belakang:** Proyek ini adalah pengembangan lebih lanjut untuk mengoptimalkan performa katalog produk. Fokus utama adalah pada pemrosesan tugas asinkron untuk mendukung skalabilitas sistem saat terjadi perubahan data produk secara massal atau permintaan laporan.
**Ruang Lingkup & Fitur Utama:** Sistem harus dibagi menjadi dua proyek/folder terpisah:
1. **Product API (Publisher):** Menerima permintaan manajemen produk dari pengguna dan menerbitkannya ke Message Queue.
2. **Product Worker (Consumer):** Berjalan di latar belakang untuk memproses antrean. Consumer ini harus dirancang untuk menangani minimal 3 tugas berbeda, yaitu:
   a) **Invalidasi Cache:** Menghapus data produk di cache saat ada perubahan.
   b) **Sinkronisasi Search Engine:** Mengirim data produk terbaru ke layanan pencarian.
   c) **Generate Report:** Memproses pembuatan laporan inventaris atau log aktivitas produk secara asinkron.

---

### **Prompt 2**
Berdasarkan `docs/product.md`, susunlah dokumen `docs/architecture.md`. 
**Aturan Arsitektur:**
1. Gunakan **Node.js** dan **RabbitMQ**.
2. **Pola Sistem:** Mengikuti arsitektur Web servers -> Message Queue -> Workers.
3. Gunakan dua repositori ini sebagai referensi utama arsitektur kodenya (silakan sesuaikan pola dari repositori Go ini ke dalam Node.js): `https://github.com/kusnadi8605/notification_publisher` (untuk bagian Publisher) dan `https://github.com/kusnadi8605/notification_consumer` (untuk bagian Consumer).
4. Pastikan arsitektur mendukung **routing key** yang berbeda di RabbitMQ agar Consumer bisa membedakan payload untuk Invalidasi Cache, Sinkronisasi Search, dan Generate Report.

---

### **Prompt 3**
Buatlah file `agent/agent-rules.md`. Anda bertindak sebagai **Senior Node.js Developer**. 
**Aturan wajib:**
1. Terapkan arsitektur **Controller → Service** pada modul Publisher.
2. Untuk modul Consumer, pastikan kode bersifat modular: pisahkan handler atau service untuk Invalidasi Cache, Sinkronisasi Search, dan Generate Report ke dalam file/fungsi yang berbeda.
3. Kelola koneksi RabbitMQ dengan baik untuk menghindari memory leak dan buat mekanisme **reconnect otomatis** jika koneksi terputus.
4. Berikan komentar singkat untuk mendokumentasikan setiap keputusan teknis yang Anda ambil di dalam kode (seperti penggunaan *promises* atau *async/await*).

---

### **Prompt 4**
Buatlah file `workflows/implement-rabbitmq.md` yang memuat alur standar integrasi:
1. **Definisi Exchange & Routing:** Buat satu Exchange utama (misal: `product_exchange`) dengan 3 Routing Key berbeda (misal: `product.cache`, `product.search`, `product.report`).
2. **Publisher:** Buat fungsi terpusat yang menerima tipe tugas produk dan meneruskan payload JSON ke Routing Key yang sesuai.
3. **Consumer:** Buat Worker daemon yang melakukan *listen* pada Queue, lalu menggunakan *switch-case* atau *router* untuk mengarahkan pesan ke handler Cache, Search, atau Report.

---

### **Prompt 5A**
**Tugas:** Buat source code untuk proyek **Publisher**. 
**Konteks:** Baca `docs/product.md`, `docs/architecture.md`, `agent/agent-rules.md`, dan `workflows/implement-rabbitmq.md`. 
**Instruksi:** Di dalam folder/proyek Publisher (Node.js), buat endpoint API (contoh: `POST /api/product-tasks`) yang bisa menerima payload JSON. API ini harus memvalidasi tipe tugas (Cache, Search, atau Report) lalu mempublikasikannya ke RabbitMQ berdasarkan referensi pola Publisher yang disepakati. Pastikan API mengembalikan respons cepat (asinkron) tanpa menunggu tugas selesai diproses.

---

### **Prompt 5B**
**Tugas:** Buat source code untuk proyek **Consumer**. 
**Konteks:** Gunakan semua dokumen di `docs/` dan `agent/`. 
**Instruksi:** Di dalam folder/proyek Consumer (Node.js), buat aplikasi daemon background. Aplikasi ini harus terhubung ke RabbitMQ dan mendengarkan pesan masuk. Buat 3 fungsi handler terpisah:
1. Handler simulasi **Invalidasi Cache**.
2. Handler simulasi **Sinkronisasi Search Engine**.
3. Handler simulasi **Generate Report**. 
Worker harus mengevaluasi routing key atau tipe pesan yang masuk, memanggil fungsi handler yang tepat, lalu mencetak log keberhasilannya di terminal. Gunakan pola referensi Consumer yang telah didefinisikan.

---

### **Prompt 6**
**Tugas:** Buatlah file `README.md` yang berfungsi sebagai dokumentasi dan deskripsi utama untuk proyek **'High-Performance E-commerce Product API (Node.js)'**.
**Konteks:** Gunakan informasi yang telah disepakati di dalam `docs/product.md` dan `docs/architecture.md`.
**Instruksi Eksekusi:** Susun file markdown tersebut dengan struktur yang rapi dan profesional. Pastikan bagian-bagian berikut ini ada di dalamnya:
1. **Identitas Pembuat (Mahasiswa):** Buat sebuah section khusus di bagian paling atas dokumen (setelah judul utama) yang memuat identitas saya. Gunakan format placeholder seperti [Nama Lengkap: Meilashinta Putri Yuliantoni], [NIM: 2311081024], [Program Studi / Kelas: 3D TRPL], dan [Mata Kuliah: Topik Khusus], agar saya bisa mengisi data aslinya nanti.
2. **Deskripsi Proyek & Latar Belakang:** Jelaskan secara ringkas bahwa sistem ini dibangun menggunakan Node.js dan RabbitMQ, serta dirancang untuk menangani tugas-tugas berat di balik layar secara asinkron guna menjaga performa API produk tetap tinggi.
3. **Arsitektur Sistem:** Deskripsikan bahwa sistem dipisah menjadi dua modul independen: `/product-api` (sebagai Publisher) dan `/product-worker` (sebagai Consumer) yang saling berkomunikasi melalui Message Queue.
4. **Fitur Utama (Tugas Consumer):** Sebutkan secara spesifik 3 tugas utama yang dikerjakan oleh Worker, yaitu: Invalidasi Cache, Sinkronisasi Search Engine, dan Generate Report.
5. **Cara Menjalankan (Getting Started):** Berikan panduan langkah demi langkah tentang cara menginisialisasi RabbitMQ, serta cara menjalankan server Publisher dan daemon Consumer secara bersamaan.

---

