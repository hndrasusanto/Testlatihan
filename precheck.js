/* Port JavaScript dari precheck-payment-run/scripts/precheck.py (aturan SOP sama).
 * Jika aturan berubah, ubah KEDUA file dan jalankan tests/parity.html.
 * Input "book": { namaSheet: [[nomorBaris, [nilai, ...]], ...] }. */
(function (root) {
  "use strict";
  const TOLERANSI_NILAI = 1;            // Rp
  const STATUS_BLOKIR = ["DIBLOKIR"];
  const BULAN = { jan: 1, feb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, agu: 8, agt: 8, aug: 8,
    sep: 9, okt: 10, oct: 10, nov: 11, des: 12, dec: 12 };
  const ALIAS = {
    "no usulan": "no_usulan", "nomor usulan": "no_usulan", "id bayar": "id_bayar", "no bayar": "id_bayar",
    "kode vendor": "kode", "vendor code": "kode", "kode supplier": "kode", "nama vendor": "nama", "vendor": "nama",
    "no invoice": "invoice", "nomor invoice": "invoice", "ref tagihan": "invoice", "no tagihan": "invoice",
    "invoice": "invoice", "no. invoice": "invoice", "tgl invoice": "tgl_invoice", "tanggal invoice": "tgl_invoice",
    "deskripsi": "deskripsi", "keterangan": "deskripsi", "nilai": "nilai", "jumlah": "nilai", "nominal": "nilai",
    "nilai (rp)": "nilai", "bank tujuan": "bank", "bank": "bank", "rekening tujuan": "rekening",
    "no rekening": "rekening", "rekening": "rekening", "tgl bayar": "tgl_bayar", "tanggal bayar": "tgl_bayar",
    "npwp": "npwp", "status": "status", "rekening baru": "rek_baru", "berlaku mulai": "berlaku", "ref perubahan": "ref_ubah",
  };
  const BAKU = ["no usulan", "id bayar", "kode vendor", "nama vendor", "no invoice", "tgl invoice", "deskripsi", "nilai",
    "bank tujuan", "rekening tujuan", "tgl bayar", "npwp", "status", "bank", "rekening", "rekening baru", "berlaku mulai", "ref perubahan"];
  const WAJIB = { usulan: ["no_usulan", "kode", "invoice", "nilai", "rekening"], riwayat: ["id_bayar", "kode", "invoice", "nilai"],
    master: ["kode", "npwp", "rekening", "status"] };

  class InputError extends Error {}

  const str = (x) => (x == null ? "" : String(x));
  const pyRound = (v) => { const f = Math.floor(v), d = v - f; return d > 0.5 || (d === 0.5 && f % 2 !== 0) ? f + 1 : f; };
  const normKode = (x) => str(x).replace(/\s+/g, "").toUpperCase();
  const normInvoice = (x) => (str(x).toUpperCase().match(/[A-Z]+|\d+/g) || [])
    .map((t) => (/^\d+$/.test(t) ? t.replace(/^0+/, "") || "0" : t)).join("|");
  const normRek = (x) => { let s = str(x).trim(); if (/^\d+\.0+$/.test(s)) s = s.split(".")[0]; return s.replace(/[\s.\-]/g, ""); };
  const normNpwp = (x) => str(x).replace(/\D/g, "");
  const isNumStr = (s) => /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/.test(s);

  function parseNilai(x) {
    const s = str(x).trim();
    if (s === "") return [null, "nilai kosong"];
    if (typeof x === "number" || isNumStr(s)) return [pyRound(Number(s)), null];
    let t = s.replace(/rp\.?|idr|\s/gi, "");
    let note = `nilai berupa teks "${s}"`;
    const juta = /(jt|juta)$/i.exec(t);
    if (juta) t = t.slice(0, juta.index);
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
    else t = t.replace(/,/g, ".");
    if (!isNumStr(t)) return [null, `nilai tidak terbaca "${s}"`];
    let v = Number(t);
    if (juta) { v *= 1e6; note += " (satuan juta)"; }
    return [pyRound(v), note];
  }

  const mkDate = (y, m, d) => { const dt = new Date(Date.UTC(y, m - 1, d)); return dt.getUTCMonth() === m - 1 ? dt : null; };
  function parseTgl(x) {
    const s = str(x).trim();
    if (s === "") return [null, "tanggal kosong"];
    if (/^\d+(\.\d+)?$/.test(s)) return [new Date(Date.UTC(1899, 11, 30) + Math.trunc(Number(s)) * 864e5), null];
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if (m) return [mkDate(+m[1], +m[2], +m[3]), `format tanggal teks ISO "${s}"`];
    m = /^(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{4})$/.exec(s);
    if (m && BULAN[m[2].toLowerCase()]) return [mkDate(+m[3], BULAN[m[2].toLowerCase()], +m[1]), `format tanggal teks "${s}"`];
    m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/.exec(s);
    if (m) {
      const a = +m[1], b = +m[2], y = +m[3];
      if (a > 12) return [mkDate(y, b, a), `format tanggal DD/MM "${s}"`];
      if (b > 12) return [mkDate(y, a, b), `format tanggal MM/DD (gaya AS) "${s}"`];
      return [mkDate(y, a, b), `tanggal ambigu "${s}" (dibaca MM/DD; bisa juga DD/MM)`];
    }
    return [null, `tanggal tidak terbaca "${s}"`];
  }
  const pad = (n) => String(n).padStart(2, "0");
  const fmtTgl = (d) => (d ? `${pad(d.getUTCDate())}-${pad(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}` : "-");
  const fmtRp = (v) => (v == null ? "-" : (v < 0 ? "Rp-" : "Rp") + String(Math.abs(Math.round(v))).replace(/\B(?=(\d{3})+(?!\d))/g, "."));

  function findSheet(book, ...keys) {
    for (const name of Object.keys(book)) if (keys.every((k) => name.toLowerCase().includes(k))) return name;
    return null;
  }

  function cekWajib(ada, jenis, sheet) {
    const kurang = WAJIB[jenis].filter((k) => !ada.has(k));
    if (kurang.length) throw new InputError(`Sheet "${sheet}" tidak punya kolom wajib: ${kurang.join(", ")}. ` +
      "Pemeriksaan dihentikan; periksa nama kolom atau lampirkan file yang benar.");
  }

  function table(rows, catatan, sheet, jenis) {
    let hdrI = null, cols = null;
    for (let i = 0; i < Math.min(rows.length, 10); i++) {
      const vals = rows[i][1];
      const mapped = vals.map((v) => ALIAS[str(v).trim().toLowerCase()] || null);
      if (mapped.filter(Boolean).length >= 3) {
        hdrI = i; cols = mapped;
        const unknown = vals.filter((v, j) => str(v).trim() && !mapped[j]).map(str);
        if (unknown.length) catatan.push(`Sheet "${sheet}": kolom tidak dikenal diabaikan: ${unknown.join(", ")}`);
        const renamed = vals.map((v, j) => [v, mapped[j]]).filter(([v, mm]) => mm && !BAKU.includes(str(v).trim().toLowerCase()))
          .map(([v, mm]) => `"${v}" dibaca sebagai ${mm}`);
        if (renamed.length) catatan.push(`Sheet "${sheet}": nama kolom berbeda dari biasanya: ${renamed.join("; ")}`);
        break;
      }
    }
    if (hdrI === null) throw new InputError(`Header tidak ditemukan di sheet "${sheet}"`);
    if (jenis) cekWajib(new Set(cols.filter(Boolean)), jenis, sheet);
    return rows.slice(hdrI + 1).map(([rnum, vals]) => {
      const rec = { _baris: rnum };
      cols.forEach((c, j) => { if (c && j < vals.length) rec[c] = vals[j]; });
      return rec;
    });
  }

  function loadMaster(book, label, catatan) {
    const sh = findSheet(book, "master");
    if (!sh) throw new InputError(`Sheet master vendor tidak ditemukan di ${label} (sheet yang ada: ${Object.keys(book).join(", ")}).`);
    const master = {};
    for (const r of table(book[sh], catatan, sh, "master")) {
      const k = normKode(r.kode);
      if (!k) continue;
      const berlaku = str(r.berlaku).trim() ? parseTgl(r.berlaku)[0] : null;
      master[k] = { kode: k, nama: str(r.nama).trim(), npwp: normNpwp(r.npwp), npwp_raw: str(r.npwp).trim(),
        bank: str(r.bank).trim(), rek: normRek(r.rekening), status: str(r.status).trim(), rek_baru: normRek(r.rek_baru),
        berlaku, ref_ubah: str(r.ref_ubah).trim() };
    }
    return master;
  }

  function runDateFromBook(book) {
    for (const rows of Object.values(book)) for (const [, vals] of rows.slice(0, 40)) for (const v of vals) {
      const m = /payment run\s*:?\s*(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/i.exec(str(v));
      if (m) return mkDate(+m[3], +m[2], +m[1]);
    }
    return null;
  }

  function cleanRows(rows, idcol, kind, catatan, master) {
    const good = []; let skipped = 0, totalWritten = null;
    const pola = /^(UP|H)[-\w]*\d/i;
    for (const r of rows) {
      const rid = str(r[idcol]).trim();
      const isi = Object.keys(r).filter((k) => k !== "_baris").map((k) => str(r[k]).trim());
      if (!isi.some(Boolean)) { catatan.push(`${kind} baris ${r._baris}: baris kosong, dilewati`); skipped++; continue; }
      if (!pola.test(rid)) {
        if (/total|jumlah|subtotal/i.test(rid)) {
          totalWritten = parseNilai(r.nilai)[0];
          catatan.push(`${kind} baris ${r._baris}: baris "${rid}" (bukan transaksi), tidak ikut diperiksa`);
        } else catatan.push(`${kind} baris ${r._baris}: ID "${rid}" tidak berformat transaksi, dilewati, perlu konfirmasi`);
        skipped++; continue;
      }
      const rawKode = str(r.kode);
      r.kode_n = normKode(rawKode);
      if (rawKode !== r.kode_n) catatan.push(`${kind} ${rid} (baris ${r._baris}): kode vendor "${rawKode}" dirapikan menjadi ${r.kode_n}`);
      r.inv_n = normInvoice(r.invoice);
      const [nv, nNote] = parseNilai(r.nilai); r.nilai_n = nv;
      if (nNote) catatan.push(`${kind} ${rid} (baris ${r._baris}): ${nNote}, dibaca ${fmtRp(nv)}`);
      const [tv, tNote] = parseTgl(r.tgl_invoice); r.tgl_n = tv;
      if (tNote) catatan.push(`${kind} ${rid} (baris ${r._baris}): ${tNote}, dibaca ${fmtTgl(tv)}`);
      r.rek_n = normRek(r.rekening);
      const m = master[r.kode_n]; r.npwp_n = m ? m.npwp : null; r.id = rid;
      good.push(r);
    }
    return [good, skipped, totalWritten];
  }

  /** opts: { fileName, master: {book, label} | null, bawaan: {book, label}, runDate: Date|null } */
  function check(book, opts) {
    const catatan = [];
    const src = opts.master || opts.bawaan;
    const masterInfo = opts.master ? `dilampirkan pengguna (${opts.master.label})` : "bawaan skill (references/master_vendor.csv)";
    const master = loadMaster(src.book, src.label, catatan);
    const shU = findSheet(book, "usulan"), shH = findSheet(book, "riwayat");
    if (!shU) throw new InputError(`Sheet usulan pembayaran tidak ditemukan (sheet yang ada: ${Object.keys(book).join(", ")}).`);
    if (!shH) catatan.push("Sheet riwayat pembayaran tidak ditemukan: cek ganda hanya di dalam usulan");
    let runDate = opts.runDate, runInfo = "diberikan pengguna (--run-date)";
    if (!runDate) { runDate = runDateFromBook(book); runInfo = "sheet Petunjuk"; }
    if (!runDate) throw new InputError("Tanggal payment run tidak ditemukan di file. Tanyakan ke pengguna, lalu jalankan " +
      "ulang dengan --run-date YYYY-MM-DD. Pemeriksaan belum dijalankan.");

    const usulanRaw = table(book[shU], catatan, shU, "usulan");
    const riwayatRaw = shH ? table(book[shH], catatan, shH, "riwayat") : [];
    const [usulan, skipU, totalWritten] = cleanRows(usulanRaw, "no_usulan", "Usulan", catatan, master);
    const [riwayat, skipH] = cleanRows(riwayatRaw, "id_bayar", "Riwayat", catatan, master);

    const totalHitung = usulan.reduce((a, r) => a + (r.nilai_n || 0), 0);
    if (totalWritten != null && totalWritten !== totalHitung) {
      let hanyaAngka = 0;
      for (const r of usulan) { const s = str(r.nilai).trim(); if (typeof r.nilai === "number" || isNumStr(s)) hanyaAngka += pyRound(Number(s)); }
      const sebab = hanyaAngka === totalWritten ? ' Penyebab: TOTAL di file hanya menjumlah sel angka; nilai yang ditulis sebagai teks ' +
        '"Rp ..." tidak ikut terjumlah.' : " Perlu konfirmasi.";
      catatan.push(`Baris TOTAL di file (${fmtRp(totalWritten)}) berbeda dengan jumlah baris usulan (${fmtRp(totalHitung)}), ` +
        `selisih ${fmtRp(totalHitung - totalWritten)}.${sebab}`);
    }

    const ident = (r) => r.npwp_n || "KODE:" + r.kode_n;
    const temuan = [];
    const add = (r, jenis, detail, rekom, kirim, status, sop) => temuan.push({ no_usulan: r.id, baris: r._baris, kode: r.kode_n,
      nama: str(r.nama).trim(), invoice: str(r.invoice).trim(), jenis, detail, nilai_berisiko: r.nilai_n || 0,
      rekomendasi: rekom, kirim_ke: kirim, status: status || "Ditahan", aturan_sop: sop || "" });

    usulan.forEach((u, i) => {
      if (u.nilai_n == null || !u.inv_n) return;
      const kandidat = riwayat.map((h) => ["riwayat", h]).concat(usulan.slice(0, i).map((p) => ["usulan", p]));
      for (const [srcK, o] of kandidat) {
        if (o.inv_n !== u.inv_n || ident(o) !== ident(u) || o.nilai_n == null) continue;
        const selisih = Math.abs(o.nilai_n - u.nilai_n);
        const bedaTulis = str(o.invoice).trim() !== str(u.invoice).trim();
        if (selisih > TOLERANSI_NILAI) {
          catatan.push(`${u.id}: invoice ${u.invoice} sama dengan ${o.id} tetapi nilai beda ${fmtRp(selisih)} (> Rp${TOLERANSI_NILAI}), ` +
            "jadi bukan ganda menurut SOP. Perlu konfirmasi");
          continue;
        }
        const ref = srcK === "riwayat" ? `sudah dibayar ${fmtTgl(parseTgl(o.tgl_bayar)[0])} (${o.id}, baris ${o._baris} riwayat)`
          : `sama dengan usulan ${o.id} (baris ${o._baris}) di batch ini`;
        const tulis = bedaTulis ? `; ditulis "${u.invoice}" vs "${o.invoice}"` : "";
        if (o.kode_n !== u.kode_n) {
          add(u, "Kode vendor ganda (NPWP sama, kode beda)",
            `${u.kode_n} dan ${o.kode_n} ber-NPWP sama ${master[u.kode_n].npwp_raw}; invoice ${u.invoice} ${fmtRp(u.nilai_n)} ${ref}${tulis}`,
            `Keluarkan dari usulan; usulkan penonaktifan kode ${u.kode_n}`, "Procurement + Master Data", null,
            "Definisi pembayaran ganda (NPWP sama) + Tindak lanjut kode vendor ganda");
        } else {
          add(u, srcK === "riwayat" ? "Pembayaran ganda (sama dengan riwayat)" : "Pembayaran ganda (di dalam usulan)",
            `Invoice ${u.invoice} ${fmtRp(u.nilai_n)} ${ref}${tulis}`, "Keluarkan dari usulan pembayaran", "AP Manager", null,
            "Definisi pembayaran ganda (vendor, invoice ternormalisasi, nilai ±Rp1)");
        }
        break;
      }
    });

    for (const u of usulan) {
      const m = master[u.kode_n];
      if (!m) {
        add(u, "Vendor tidak ada di master", `Kode ${u.kode_n} tidak ditemukan di master vendor`,
          "Tahan; konfirmasi kode vendor ke Master Data", "AP Manager + Master Data", "Perlu konfirmasi", "Rekening tujuan harus sama dengan master");
        continue;
      }
      let harus, info;
      if (m.rek_baru && m.berlaku) {
        if (runDate >= m.berlaku) { harus = m.rek_baru; info = `rekening baru ${m.rek_baru} berlaku mulai ${fmtTgl(m.berlaku)} (${m.ref_ubah})`; }
        else { harus = m.rek; info = `rekening baru ${m.rek_baru} baru berlaku ${fmtTgl(m.berlaku)}`; }
      } else { harus = m.rek; info = "rekening master"; }
      if (u.rek_n !== harus) {
        add(u, "Rekening tidak sesuai master",
          `Rekening tujuan ${u.rek_n} (${str(u.bank).trim()}) berbeda dari ${info} ${harus} (${m.bank})`,
          "Tahan; verifikasi lewat kontak resmi di master (bukan dari email/invoice vendor)", "AP Manager + vendor", null, "Rekening tujuan");
      } else if (u.bank && m.bank && str(u.bank).trim().toUpperCase() !== m.bank.toUpperCase()) {
        add(u, "Bank tidak sesuai master", `Bank ${u.bank} berbeda dari master ${m.bank} (rekening sama)`,
          "Tahan; verifikasi", "AP Manager + vendor", "Perlu konfirmasi", "Rekening tujuan");
      }
      if (STATUS_BLOKIR.includes(m.status.toUpperCase()))
        add(u, "Vendor diblokir", `${m.kode} ${m.nama} berstatus ${m.status} di master`,
          "Keluarkan dari usulan sampai ada konfirmasi tertulis Procurement", "Procurement", null, "Status vendor");
    }

    const perUsulan = {};
    for (const t of temuan) if (!(t.no_usulan in perUsulan)) perUsulan[t.no_usulan] = t.nilai_berisiko;
    return {
      file: opts.fileName, tanggal_payment_run: fmtTgl(runDate), sumber_tanggal: opts.runDate ? "diisi pengguna di halaman" : runInfo,
      master_dipakai: masterInfo, sheet_usulan: shU, sheet_riwayat: shH,
      jumlah_usulan_dibaca: usulan.length, baris_usulan_dilewati: skipU, jumlah_riwayat_dibaca: riwayat.length, baris_riwayat_dilewati: skipH,
      total_nilai_usulan: totalHitung, jumlah_temuan: temuan.length, jumlah_usulan_bermasalah: Object.keys(perUsulan).length,
      total_nilai_berisiko: Object.values(perUsulan).reduce((a, b) => a + b, 0), temuan, catatan_data: catatan,
    };
  }

  /** Draf komunikasi per penerima (F8 sederhana), dari hasil check(). */
  function buildDrafts(r) {
    const by = {};
    for (const t of r.temuan) (by[t.kirim_ke] = by[t.kirim_ke] || []).push(t);
    const grup = (j) => j.replace(/\s*\(.*\)$/, "").toLowerCase();
    const hitung = {};
    for (const t of r.temuan) hitung[grup(t.jenis)] = (hitung[grup(t.jenis)] || 0) + 1;
    const rincian = Object.entries(hitung).map(([k, n]) => `${n} ${k}`).join(", ");
    const urgent = r.temuan.find((t) => /blokir/i.test(t.jenis)) || r.temuan.find((t) => /rekening|bank/i.test(t.jenis))
      || [...r.temuan].sort((a, b) => b.nilai_berisiko - a.nilai_berisiko)[0];
    const ap = (by["AP Manager"] || []).concat(by["AP Manager + vendor"] || [], by["AP Manager + Master Data"] || []);
    const list = (ts) => ts.map((t) => `- ${t.no_usulan} ${t.nama} ${fmtRp(t.nilai_berisiko)}: ${t.rekomendasi}\n`).join("");
    const sum = (ts) => fmtRp(ts.reduce((a, t) => a + t.nilai_berisiko, 0));
    const d = [];
    const isiHead = r.temuan.length
      ? `Bapak/Ibu Head of Finance Operation,\n\nPre-check payment run ${r.tanggal_payment_run} sudah selesai untuk ${r.jumlah_usulan_dibaca} usulan senilai ${fmtRp(r.total_nilai_usulan)}. ` +
        `Ada ${r.jumlah_usulan_bermasalah} usulan bermasalah dengan total nilai berisiko ${fmtRp(r.total_nilai_berisiko)} (${rincian}). ` +
        `Yang paling mendesak adalah ${urgent.no_usulan} (${urgent.nama}, ${fmtRp(urgent.nilai_berisiko)}): ${urgent.jenis.toLowerCase()}.` +
        (by["Procurement"] ? "" : " Tidak ada vendor diblokir di batch ini.") +
        `\n\nMohon persetujuan Bapak/Ibu sebelum pukul 15.00 agar daftar penahanan bisa diteruskan ke penerima terkait.\n\nLampiran: Tabel Hasil Pemeriksaan (${r.jumlah_temuan} baris).`
      : `Bapak/Ibu Head of Finance Operation,\n\nPre-check payment run ${r.tanggal_payment_run} sudah selesai untuk ${r.jumlah_usulan_dibaca} usulan senilai ${fmtRp(r.total_nilai_usulan)}. ` +
        "Tidak ditemukan pembayaran ganda, rekening tidak sesuai, maupun vendor diblokir. Mohon persetujuan agar payment run dapat dilanjutkan.";
    d.push({ id: "head-finops", kepada: "Head of Finance Operation",
      subjek: `[Pre-check] Payment Run ${r.tanggal_payment_run}: ${r.jumlah_usulan_bermasalah} usulan ditahan, ${fmtRp(r.total_nilai_berisiko)} berisiko`,
      isi: isiHead, usulan: r.temuan.map((t) => t.no_usulan) });
    if (ap.length) d.push({ id: "ap-manager", kepada: "AP Manager", subjek: `Usulan dikeluarkan/ditahan: Payment Run ${r.tanggal_payment_run}`,
      isi: `Yth. AP Manager,\n\nMohon ${ap.length} usulan berikut disesuaikan di payment run ${r.tanggal_payment_run} (total ${sum(ap)}):\n${list(ap)}\n` +
        "Untuk rekening yang tidak sesuai, mohon verifikasi lewat kontak resmi di master vendor, bukan lewat email atau nomor di invoice. " +
        "Konfirmasi penyesuaian kami harapkan paling lambat pukul 15.00.", usulan: ap.map((t) => t.no_usulan) });
    const pmd = by["Procurement + Master Data"];
    if (pmd) d.push({ id: "procurement-md", kepada: "Procurement + Master Data",
      subjek: `Kode vendor ganda ${[...new Set(pmd.map((t) => t.kode))].join(", ")}: usulan penonaktifan`,
      isi: `Yth. Tim Procurement dan Master Data,\n\nUsulan berikut dikeluarkan dari payment run ${r.tanggal_payment_run} karena ditagihkan lewat kode vendor kedua dengan NPWP yang sama:\n` +
        pmd.map((t) => `- ${t.no_usulan} ${t.kode} ${t.nama} ${fmtRp(t.nilai_berisiko)}: ${t.detail}\n`).join("") +
        `\nKami mengusulkan kode tersebut dinonaktifkan agar tagihan diproses lewat kode induk.`, usulan: pmd.map((t) => t.no_usulan) });
    const pr = by["Procurement"];
    if (pr) d.push({ id: "procurement", kepada: "Procurement", subjek: `Vendor diblokir: ${pr.length} usulan dikeluarkan (${r.tanggal_payment_run})`,
      isi: `Yth. Tim Procurement,\n\nUsulan berikut dikeluarkan dari payment run ${r.tanggal_payment_run} karena vendor berstatus Diblokir di master:\n${list(pr)}\n` +
        "Pembayaran baru bisa diproses setelah ada konfirmasi tertulis dari Procurement.", usulan: pr.map((t) => t.no_usulan) });
    return d;
  }

  /** Ubah workbook SheetJS menjadi bentuk "book". */
  function bookFromSheetJS(wb, XLSX) {
    const out = {};
    for (const name of wb.SheetNames) {
      const ws = wb.Sheets[name];
      if (!ws["!ref"]) { out[name] = []; continue; }
      const start = XLSX.utils.decode_range(ws["!ref"]).s.r;
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "", blankrows: true });
      out[name] = rows.map((vals, i) => [start + i + 1, vals.map((v) => (v instanceof Date ? v : v))]);
    }
    return out;
  }

  /** Master bawaan (CSV teks) menjadi bentuk "book". */
  function bookFromCsv(text, sheet) {
    const rows = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.length).map((l) => l.split(","));
    return { [sheet || "Master Vendor"]: rows.map((r, i) => [i + 1, r]) };
  }

  const api = { check, buildDrafts, bookFromSheetJS, bookFromCsv, InputError, normInvoice, parseNilai, parseTgl, fmtRp, fmtTgl };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Precheck = api;
})(typeof self !== "undefined" ? self : this);
