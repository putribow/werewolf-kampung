# Werewolf Kampung (versi online)

Tiap pemain memakai perangkat sendiri. Polisi hanya ada untuk 7 pemain atau lebih.

Tombol "Buat ruangan" hanya muncul setelah browser membuka alamat `/tuan-rumah` satu kali. Berjalan di Cloudflare Workers.

## Memasang lewat GitHub
1. Simpan folder ini sebagai repositori GitHub.
2. Di dashboard Cloudflare: Workers & Pages, buat aplikasi baru, lalu pilih impor repositori.
3. Pilih repositori ini. Nama proyeknya `werewolf-kampung`, perintah deploy `npx wrangler deploy`.

## Menjalankan di komputer sendiri (perlu Node.js)
    npm install
    npm run dev

## Tes aturan
    npm test

Lama tiap giliran diatur di `SECONDS` pada `src/game.js`.
