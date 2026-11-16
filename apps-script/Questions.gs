/**
 * Questions.gs — Bank soal Ulangan Harian Bab IV "Jejak Bermedia Digital".
 *
 * Sumber: Soal_Ulangan_Bab_IV_Jejak_Bermedia_Digital.pdf (40 soal pilihan ganda).
 * Teks soal & pilihan disalin apa adanya dari dokumen sumber. Penekanan tebal
 * pada dokumen sumber ditulis sebagai **teks**.
 *
 * File ini TIDAK berisi kunci jawaban. Kunci jawaban diisi guru melalui dashboard
 * dan disimpan di sheet KONFIGURASI. Soal hanya dikirim ke peserta yang sesinya valid.
 *
 * Struktur soal:
 *   no      : nomor soal (1–40)
 *   text    : kalimat soal (atau pengantar bila ada daftar)
 *   list    : (opsional) daftar bernomor di dalam soal
 *   after   : (opsional) kalimat pertanyaan setelah daftar
 *   stimulus: (opsional) bacaan/tabel bersama yang ditampilkan SEKALI di atas kartu soal ini,
 *             mis. tabel untuk beberapa soal sekaligus. Bentuk: { intro, table: { caption, head, rows } }
 *   options : pilihan A–D
 *
 * Format teks: **tebal**, *miring*.
 */

const SECTIONS = [
  { page: 1, code: 'A', title: 'Jejak Digital', from: 1, to: 10 },
  { page: 2, code: 'B', title: 'Media Sosial', from: 11, to: 20 },
  { page: 3, code: 'C', title: 'Etika Bermedia Digital', from: 21, to: 30 },
  { page: 4, code: 'D', title: 'Cyberbullying', from: 31, to: 40 },
];

/** Tabel 4.1 — dipakai soal nomor 13 dan 14. */
const TABEL_4_1 = {
  intro: 'Perhatikan Tabel 4.1 berikut untuk menjawab soal nomor 13 dan 14!',
  table: {
    caption: 'Tabel 4.1 Klasifikasi Media Sosial',
    head: ['No', 'Tipe', 'Contoh'],
    rows: [
      ['1.', '*Blog (web blog)*', 'Wordpress, Blogger'],
      ['2.', '*Forum*', 'Php BB, Stack Overflow'],
      ['3.', '*Microblog*', 'Wix, Tumblr, Medium'],
      ['4.', '*Photo sharing*', 'Photobucket, Google Photos, Flickr'],
      ['5.', '*Video sharing*', 'YouTube, Vidio, TikTok'],
      ['6.', '*Social network*', 'Facebook, Instagram'],
      ['7.', '*Social gaming*', 'Farmville, World of Warcraft, Mafia Wars'],
      ['8.', '*Social bookmarking*', 'Twitter, Pinterest'],
    ],
  },
};

const QUESTION_BANK = [
  /* ---------------- A. JEJAK DIGITAL (1–10) ---------------- */
  {
    no: 1,
    text: 'Dina tidak pernah mengunggah apa pun tentang sepatu. Namun, setelah ia mencari “sepatu lari murah” di mesin pencari, iklan sepatu terus muncul di media sosialnya. Analisis yang paling tepat terhadap kasus tersebut adalah …',
    options: {
      A: 'riwayat pencarian Dina terekam sebagai jejak digital pasif tanpa ia sengaja membagikannya',
      B: 'iklan yang muncul di layar Dina merupakan jejak digital aktif milik Dina',
      C: 'pencarian Dina termasuk jejak digital aktif karena ia sendiri yang mengetik kata kunci',
      D: 'kasus ini bukan jejak digital karena Dina tidak mengunggah konten apa pun',
    },
  },
  {
    no: 2,
    text: 'Perhatikan kegiatan berikut!',
    list: [
      'Membagikan lokasi di Maps',
      'Server mencatat kunjungan pengguna di media sosial',
      'Menulis status WhatsApp',
      'Alamat IP tercatat saat membuka situs',
    ],
    after: 'Kegiatan yang meninggalkan jejak digital **pasif** ditunjukkan oleh nomor …',
    options: { A: '1 dan 3', B: '2 dan 4', C: '2 dan 3', D: '1 dan 4' },
  },
  {
    no: 3,
    text: 'Raka menghapus unggahan berisi kata-kata kasar lima menit setelah diunggah. Pernyataan yang paling tepat tentang unggahan tersebut adalah …',
    options: {
      A: 'unggahan hanya benar-benar hilang jika Raka menghapus akunnya',
      B: 'jejaknya masih mungkin ada karena dapat sudah disalin atau ditangkap layar oleh orang lain',
      C: 'setelah dihapus, unggahan berubah menjadi jejak digital pasif yang aman',
      D: 'unggahan hilang sepenuhnya karena dihapus sebelum banyak orang melihat',
    },
  },
  {
    no: 4,
    text: 'Lina mengunggah foto lucu sahabatnya ke grup kelas yang beranggotakan 30 orang. Seminggu kemudian, foto itu muncul di akun meme dengan ribuan pengikut dan persahabatan mereka menjadi renggang. Alasan pentingnya jejak digital yang **paling sesuai** dengan kasus ini adalah …',
    options: {
      A: 'konten untuk kelompok pribadi dapat menyebar ke kalangan lebih luas sehingga merusak hubungan',
      B: 'data yang diunggah berpotensi dicuri lalu dijual kepada pihak lain',
      C: 'jejak digital menentukan reputasi profil digital seseorang di dunia kerja',
      D: 'jejak digital dapat digunakan untuk melacak perangkat seseorang',
    },
  },
  {
    no: 5,
    text: 'Sebuah sekolah membatalkan penerimaan calon pengurus OSIS setelah menemukan komentar kasar calon tersebut di media sosial dua tahun lalu. Pernyataan yang paling tepat menilai keputusan itu berdasarkan materi jejak digital adalah …',
    options: {
      A: 'reputasi profil digital dianggap sama pentingnya dengan reputasi profil di dunia nyata',
      B: 'keputusan itu hanya sah jika komentar tersebut masih viral',
      C: 'keputusan itu keliru karena komentar termasuk jejak digital pasif',
      D: 'keputusan itu keliru karena jejak digital lama tidak lagi berlaku',
    },
  },
  {
    no: 6,
    text: 'Alya menemukan nama lengkap, nama sekolah, dan foto lamanya muncul di mesin pencari. Ternyata semuanya berasal dari blog yang sudah tiga tahun tidak ia gunakan. Langkah yang paling tepat dilakukan Alya adalah …',
    options: {
      A: 'berhenti menggunakan mesin pencari agar datanya tidak terlihat lagi',
      B: 'membuat akun baru dengan nama samaran agar data lama tertutupi',
      C: 'menghapus atau menonaktifkan blog yang sudah tidak digunakan tersebut',
      D: 'mengganti foto profil di semua media sosial yang masih aktif',
    },
  },
  {
    no: 7,
    text: 'Sebuah situs pendaftaran lomba beralamat https://lomba-gratis-hadiah.com. Pernyataan yang paling tepat tentang situs tersebut adalah …',
    options: {
      A: 'situs pasti aman dan benar sehingga data pribadi boleh langsung diisi',
      B: 'data yang diisi di situs ini tidak akan menjadi jejak digital',
      C: 'situs memiliki fitur keamanan koneksi, tetapi kebenaran isi dan pemiliknya tetap perlu diperiksa',
      D: 'situs pasti milik lembaga resmi karena alamatnya diawali https',
    },
  },
  {
    no: 8,
    text: 'Budi akan mendaftar beasiswa dan ingin tahu kesan yang didapat panitia jika mereka mencari namanya di internet. Langkah pertama yang paling tepat dilakukan Budi adalah …',
    options: {
      A: 'mengganti kata sandi semua akun yang ia miliki',
      B: 'mencari namanya sendiri di mesin pencari, lalu menilai hasil yang muncul',
      C: 'membuat banyak akun baru yang berisi daftar prestasinya',
      D: 'menghapus semua aplikasi media sosial dari ponselnya',
    },
  },
  {
    no: 9,
    text: 'Sinta mengunggah story: “Liburan seminggu ke luar kota! Rumah kosong, dadah!” disertai penanda lokasi rumahnya. Risiko yang paling serius dari unggahan tersebut adalah …',
    options: {
      A: 'unggahan tersebut melanggar hak cipta karena memuat lokasi',
      B: 'unggahan tersebut aman karena story akan hilang dalam 24 jam',
      C: 'unggahan tersebut menghabiskan kuota internet teman-teman Sinta',
      D: 'informasi itu dapat disalahgunakan orang lain karena Sinta tidak dapat mengendalikan siapa yang memanfaatkannya',
    },
  },
  {
    no: 10,
    text: 'Pasangan kegiatan yang **keduanya** menghasilkan jejak digital aktif adalah …',
    options: {
      A: 'mengunggah video TikTok dan alamat IP yang tercatat',
      B: 'mengisi formulir online dan histori pencarian',
      C: 'menulis komentar di YouTube dan mengisi formulir online',
      D: 'riwayat lokasi yang direkam aplikasi dan unggahan Instagram',
    },
  },

  /* ---------------- B. MEDIA SOSIAL (11–20) ---------------- */
  {
    no: 11,
    text: 'Sebuah stasiun televisi menayangkan berita yang hanya dapat ditonton pemirsa. Di akun media sosial stasiun yang sama, pemirsa dapat berkomentar, saling membalas, dan membagikan ulang berita. Perbedaan **paling penting** yang ditunjukkan kasus tersebut adalah …',
    options: {
      A: 'biaya produksi berita',
      B: 'jangkauan wilayah siaran',
      C: 'kualitas gambar',
      D: 'sifat interaktif',
    },
  },
  {
    no: 12,
    text: 'Pernyataan yang tepat tentang pola hubungan sumber dan penerima informasi adalah …',
    options: {
      A: 'media sosial: banyak sumber ke satu penerima; media tradisional: satu sumber ke satu penerima',
      B: 'media sosial: satu sumber ke banyak penerima; media tradisional: banyak sumber ke banyak penerima',
      C: 'media sosial: banyak sumber ke banyak penerima; media tradisional: satu sumber ke banyak penerima',
      D: 'keduanya sama-sama memiliki pola satu sumber ke banyak penerima',
    },
  },
  {
    no: 13,
    stimulus: TABEL_4_1,
    text: 'Rudi mengalami error saat membuat program. Ia menuliskan pertanyaannya di Stack Overflow, lalu puluhan programmer dari berbagai negara menjawab dan saling menanggapi. Berdasarkan Tabel 4.1, Stack Overflow termasuk tipe media sosial …',
    options: {
      A: 'blog',
      B: 'social bookmarking',
      C: 'forum',
      D: 'social network',
    },
  },
  {
    no: 14,
    text: 'Pasangan tipe media sosial dan contohnya yang sesuai dengan Tabel 4.1 adalah …',
    options: {
      A: 'photo sharing – Flickr',
      B: 'video sharing – Google Photos',
      C: 'social network – Pinterest',
      D: 'microblog – Wordpress',
    },
  },
  {
    no: 15,
    text: 'Beredar pengumuman libur sekolah tambahan yang mengatasnamakan kementerian dari situs kemendikbud-info.blogspot.com. Bagian yang **paling** perlu dicurigai dari situs tersebut adalah …',
    options: {
      A: 'nama kementerian ditulis di bagian depan alamat',
      B: 'pengumuman disampaikan dalam bahasa Indonesia',
      C: 'domainnya bukan go.id dan menggunakan layanan blog gratis',
      D: 'alamat situsnya terlalu panjang untuk diingat',
    },
  },
  {
    no: 16,
    text: 'Beredar video seorang pejabat yang mengumumkan libur sekolah selama sebulan. Wajahnya tampak terlalu halus, ia jarang berkedip, dan gerak bibirnya tidak selaras dengan suara. Sikap yang paling tepat adalah …',
    options: {
      A: 'memercayainya karena wajah dan suara pejabat terlihat jelas',
      B: 'menduga video itu deepfake, tidak membagikannya, lalu mengecek ke sumber resmi',
      C: 'membagikannya segera karena video lebih sulit dipalsukan daripada teks',
      D: 'membagikannya dengan keterangan “belum tentu benar” agar orang lain menilai sendiri',
    },
  },
  {
    no: 17,
    text: 'Polisi berhasil menangkap pelaku pengeroyokan setelah pelaku sendiri mengunggah video kejadian tersebut ke media sosial. Kasus ini menunjukkan dampak positif media sosial dalam hal …',
    options: {
      A: 'proses rekrutmen karyawan',
      B: 'kedekatan sosial antarpengguna',
      C: 'penegakan hukum dan investigasi',
      D: 'pertumbuhan aplikasi dan lapangan kerja baru',
    },
  },
  {
    no: 18,
    text: 'Foto profil dan nama lengkap Tika disalin seseorang untuk membuat akun baru. Akun itu kemudian meminjam uang kepada teman-teman Tika. Dampak negatif media sosial yang ditunjukkan adalah …',
    options: {
      A: 'ujaran kebencian',
      B: 'pengaruh terhadap kesehatan emosional',
      C: 'berita bohong',
      D: 'pencurian data',
    },
  },
  {
    no: 19,
    text: 'Kamu menerima pesan berantai: “Semua operator membagikan kuota 100 GB gratis hari ini! Klik tautan ini dan teruskan ke 10 grup.” Pesan itu dikirim oleh wali kelasmu. Tindakan yang paling tepat adalah …',
    options: {
      A: 'mengklik tautannya terlebih dahulu untuk membuktikan kebenarannya',
      B: 'meneruskannya ke grup keluarga agar mereka juga mendapat kuota',
      C: 'memercayainya karena dikirim oleh orang yang dihormati',
      D: 'mencurigainya karena tawarannya tidak masuk akal, lalu memeriksa situs resmi operator atau situs cek fakta',
    },
  },
  {
    no: 20,
    text: 'Sebuah unggahan memuat foto pantai penuh sampah dengan keterangan “Pantai Kuta hari ini”. Kamu curiga foto itu berasal dari tempat atau waktu yang berbeda. Cara paling tepat untuk mengetahui situs yang pertama kali mengunggah foto tersebut adalah …',
    options: {
      A: 'menanyakan kebenarannya di kolom komentar unggahan tersebut',
      B: 'menghitung jumlah suka dan komentar pada unggahan tersebut',
      C: 'mengunggah tangkapan layar foto ke Google Images, lalu melihat hasil pencarian teratas',
      D: 'memperbesar foto untuk mencari bayangan aneh dan tepi yang tidak mulus',
    },
  },

  /* ---------------- C. ETIKA BERMEDIA DIGITAL (21–30) ---------------- */
  {
    no: 21,
    text: 'Kelas 8B menyepakati aturan: “Tidak mengirim pesan WhatsApp kepada guru setelah pukul 21.00 dan selalu menyapa sebelum bertanya di chat.” Aturan tersebut termasuk etika …',
    options: {
      A: 'kontemporer, karena hanya berlaku di lingkungan sekolah',
      B: 'kontemporer, karena berkembang dari interaksi melalui teknologi elektronik dan online',
      C: 'tradisional, karena merupakan kesepakatan bersama kelompok',
      D: 'tradisional, karena menyangkut sopan santun kepada guru',
    },
  },
  {
    no: 22,
    text: 'Raka menyalin artikel dari internet untuk tugas, lalu mengumpulkannya tanpa menyebut sumber seolah-olah tulisannya sendiri. Ruang lingkup etika yang paling jelas dilanggar Raka adalah …',
    options: { A: 'kesadaran', B: 'integritas', C: 'kebajikan', D: 'tanggung jawab' },
  },
  {
    no: 23,
    text: 'Sambil menonton TV, Mira terus menggulir media sosial dan tanpa sadar memberi tanda suka pada unggahan yang mengejek teman sekelasnya. Prinsip etika yang **kurang** dimiliki Mira saat itu adalah …',
    options: { A: 'kesadaran', B: 'tanggung jawab', C: 'kebajikan', D: 'integritas' },
  },
  {
    no: 24,
    text: 'Setelah komentarnya membuat temannya sakit hati, Dina menghapus komentar tersebut, meminta maaf secara terbuka, dan menerima teguran dari wali kelas. Sikap Dina mencerminkan ruang lingkup etika …',
    options: { A: 'integritas', B: 'kebajikan', C: 'tanggung jawab', D: 'kesadaran' },
  },
  {
    no: 25,
    text: 'Ketut membuat video tutorial gratis untuk membantu teman-teman yang kesulitan memahami pelajaran matematika. Tindakan Ketut paling mencerminkan ruang lingkup etika …',
    options: { A: 'kesadaran', B: 'integritas', C: 'tanggung jawab', D: 'kebajikan' },
  },
  {
    no: 26,
    text: 'Pernyataan yang tepat tentang istilah netizen dan netiket adalah …',
    options: {
      A: 'netizen adalah sebutan bagi pengguna internet, sedangkan netiket adalah etiket yang berlaku saat menggunakan internet',
      B: 'netizen dan netiket sama-sama berarti warga yang aktif di media sosial',
      C: 'netiket hanya berlaku bagi admin grup, sedangkan netizen berlaku bagi semua pengguna',
      D: 'netizen adalah aturan sopan santun di internet, sedangkan netiket adalah sebutan bagi pengguna internet',
    },
  },
  {
    no: 27,
    text: 'Tanpa bertanya lebih dulu, Dodi mengirim video berukuran 500 MB ke grup kelas yang sebagian anggotanya memakai kuota terbatas. Netiket yang dilanggar Dodi adalah …',
    options: {
      A: 'hormati privasi orang lain',
      B: 'hormati waktu dan kuota orang lain',
      C: 'gunakan bahasa yang sopan',
      D: 'jangan menyalahgunakan kekuasaan',
    },
  },
  {
    no: 28,
    text: 'Sebagai admin grup kelas, Bayu mengeluarkan anggota yang berbeda pendapat dengannya, lalu mengancam akan mengeluarkan siapa pun yang membela anggota tersebut. Netiket yang paling jelas dilanggar Bayu adalah …',
    options: {
      A: 'maafkanlah jika orang lain berbuat kesalahan',
      B: 'jangan menyalahgunakan kekuasaan',
      C: 'bagilah ilmu dan keahlian',
      D: 'hormati waktu dan kuota orang lain',
    },
  },
  {
    no: 29,
    text: 'Di antara tindakan berikut, yang **sesuai** dengan cara bijak berinteraksi pada aplikasi percakapan adalah …',
    options: {
      A: 'memotong video yang panjang sebelum dibagikan agar lebih mudah dipahami',
      B: 'memberikan nomor teman kepada kakak kelas yang meminta, karena tujuannya baik',
      C: 'meneruskan peringatan bencana yang belum pasti kebenarannya supaya orang waspada',
      D: 'memperkenalkan diri dan menyebutkan asal nomor saat menghubungi orang yang belum mengenal kita',
    },
  },
  {
    no: 30,
    text: 'Saat teman mengunggah kabar duka, Andi memberi reaksi emoji tertawa karena salah tekan dan tidak segera memperbaikinya. Cara bijak berinteraksi di media sosial yang paling berkaitan dengan kasus ini adalah …',
    options: {
      A: 'jangan takut melaporkan akun bermasalah',
      B: 'jangan memberikan informasi pribadi',
      C: 'selalu menghormati hak cipta orang lain',
      D: 'bijaksana dalam memberikan tanda emoji',
    },
  },

  /* ---------------- D. CYBERBULLYING (31–40) ---------------- */
  {
    no: 31,
    text: 'Kasus yang **paling tepat** disebut cyberbullying sesuai pengertian dalam buku adalah …',
    options: {
      A: 'dua sahabat saling membalas ejekan satu kali di chat, lalu berbaikan esok harinya',
      B: 'siswa kelas IX berulang kali selama berminggu-minggu mengirim pesan merendahkan kepada adik kelas yang tidak berani membalas',
      C: 'seorang guru memberikan masukan tentang kekurangan karya siswa di kolom komentar',
      D: 'seorang siswa lupa memasukkan temannya ke grup kerja kelompok, lalu segera meminta maaf',
    },
  },
  {
    no: 32,
    text: 'Korban cyberbullying sering mengalami tekanan yang lebih berat daripada korban perundungan di dunia nyata. Penyebab yang paling tepat adalah …',
    options: {
      A: 'pelaku cyberbullying selalu mudah diidentifikasi',
      B: 'pelaku cyberbullying selalu berhadapan langsung dengan korban',
      C: 'cyberbullying tidak mengenal batas waktu dan lokasi sehingga korban sulit melarikan diri',
      D: 'cyberbullying hanya terjadi di lingkungan sekolah',
    },
  },
  {
    no: 33,
    text: 'Saat bermain game online, seorang pemain terus-menerus mengirim pesan yang menjengkelkan dan mengancam kepada pemain lain di ruang obrolan game. Bentuk cyberbullying ini disebut …',
    options: {
      A: 'jajak pendapat yang melecehkan',
      B: 'penggunaan akun palsu',
      C: 'pengucilan',
      D: 'trolling',
    },
  },
  {
    no: 34,
    text: 'Seseorang membuat polling “Siapa murid paling jelek di kelas?” di media sosial. Andi tidak membuat polling itu, tetapi ia ikut memilih nama salah satu temannya. Penilaian yang tepat terhadap tindakan Andi adalah …',
    options: {
      A: 'Andi ikut melakukan cyberbullying karena memberikan suara dalam jajak pendapat yang melecehkan',
      B: 'Andi tidak bersalah karena yang melakukan cyberbullying hanya pembuat polling',
      C: 'tindakan Andi hanya candaan karena tidak ada kata kasar yang ditulisnya',
      D: 'Andi tidak bersalah karena polling bersifat anonim',
    },
  },
  {
    no: 35,
    text: 'Sebelum menghapus komentar jahat di unggahannya, Nia disarankan menyimpan tangkapan layar komentar tersebut. Alasan yang paling tepat adalah …',
    options: {
      A: 'tangkapan layar membuat komentar tersebut berubah menjadi jejak pasif',
      B: 'komentar jahat tidak dapat dihapus sebelum ditangkap layar',
      C: 'tangkapan layar dapat dibagikan ulang untuk mempermalukan pelaku',
      D: 'perundungan dunia maya meninggalkan jejak digital yang dapat menjadi bukti saat melapor',
    },
  },
  {
    no: 36,
    text: 'Di grup kelas, seorang siswa terus diejek. Puluhan anggota grup membaca pesan itu, tetapi tidak ada yang menegur. Dampak yang paling mungkin terjadi akibat sikap para anggota grup adalah …',
    options: {
      A: 'korban menjadi lebih kuat karena tidak ada yang ikut mengejek',
      B: 'anggota grup terlindungi dari dampak apa pun karena mereka hanya membaca',
      C: 'pelaku akan berhenti dengan sendirinya karena tidak mendapat tanggapan',
      D: 'perundungan dianggap dapat diterima secara sosial sehingga dapat muncul pelaku baru',
    },
  },
  {
    no: 37,
    text: 'Berikut ini yang **bukan** dampak cyberbullying bagi pelaku menurut buku adalah …',
    options: {
      A: 'merasakan gejala depresi seperti sakit perut dan sakit kepala',
      B: 'cenderung bersifat agresif, impulsif, dan mudah marah',
      C: 'dijauhi oleh teman-temannya',
      D: 'cenderung ingin mendominasi dan tidak menghormati orang lain',
    },
  },
  {
    no: 38,
    text: 'Menurut buku, langkah **pertama** yang sebaiknya dilakukan ketika kalian atau teman kalian menjadi korban cyberbullying adalah …',
    options: {
      A: 'tidak membalas dan tetap tenang',
      B: 'segera melapor kepada pihak kepolisian',
      C: 'menghapus semua akun media sosial',
      D: 'langsung memblokir perundung dan melepas tanda (untag) dari gambar',
    },
  },
  {
    no: 39,
    text: 'Setelah dirundung, Bima memutuskan berhenti menggunakan internet selamanya. Menurut UNICEF dalam buku, keputusan tersebut **kurang tepat** karena …',
    options: {
      A: 'internet tidak memiliki risiko apa pun bagi pengguna yang berhati-hati',
      B: 'korban tidak bersalah, dan menghindar justru bisa membuat perundung merasa perilakunya diterima',
      C: 'korban wajib membalas perundung agar tidak terulang',
      D: 'menghapus aplikasi untuk sementara waktu juga dilarang',
    },
  },
  {
    no: 40,
    text: 'Nina ingin melaporkan dan memblokir akun yang terus mengirim komentar jahat, tetapi ia takut pelaku tahu lalu semakin marah. Tanggapan yang paling tepat untuk Nina adalah …',
    options: {
      A: 'di sebagian besar aplikasi media sosial, orang tidak diberi tahu saat kita memblokir, membatasi, atau melaporkannya',
      B: 'Nina harus meminta izin pelaku sebelum memblokirnya',
      C: 'Nina sebaiknya membalas komentar itu agar pelaku tahu ia tidak takut',
      D: 'pelaporan hanya bisa dilakukan oleh admin aplikasi, bukan oleh pengguna',
    },
  },
];

/** Paket soal untuk peserta (tanpa kunci jawaban). */
function questionPayload_() {
  return {
    sections: SECTIONS,
    questions: QUESTION_BANK.map(function (q) {
      const out = { no: q.no, text: q.text, options: q.options };
      if (q.list) out.list = q.list;
      if (q.after) out.after = q.after;
      if (q.stimulus) out.stimulus = q.stimulus;
      return out;
    }),
  };
}
