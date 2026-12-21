// SA Proje Merkezi: veri.json dosyasını okuyup portal sayfalarını çizer.
// Veri giriş yapılmaz; veri.json'u Telegram botu (Köle) günceller. Portal hem Köle'nin veri tabanı
// hem de projelerin toplu rapor ekranıdır. Proje sayfaları projenin şablonuna göre çizilir.
// Tasarımı örnek verilerle görmek için adresin sonuna ?ornek ekleyin.

const durumAdi = { yapilacak: "Yapılacak", devam: "Sürüyor", tamamlandi: "Tamamlandı", bekliyor: "Bekliyor", sirada: "Sırada", engellendi: "Engellendi" };
const projeDurumu = { planlandi: ["Planlandı", ""], aktif: ["Aktif", "vurgu"], beklemede: ["Beklemede", "amber"], tamamlandi: ["Tamamlandı", "yesil"], iptal: ["İptal", ""] };
const SAGLIK = { yesil: ["Yolunda", "yesil"], sari: ["Riskli", "amber"], kirmizi: ["Gecikmede", "kirmizi"], pasif: ["", ""], tamam: ["Tamamlandı", "yesil"] };
const ONCELIK = { yuksek: ["Yüksek öncelik", "amber"], kritik: ["Kritik", "kirmizi"] };
const ETKI = { dusuk: ["Düşük etki", ""], orta: ["Orta etki", "amber"], yuksek: ["Yüksek etki", "kirmizi"] };
const PROJE_RENKLERI = ["#1e4466", "#0f7a72", "#c0563f", "#2f6fdb", "#a07a2c", "#4b5d70", "#0e7490", "#8a4b5c"];
const VIDEO = { id: "6WbqxaOQFDo", bas: 6, son: 69.5 }; // baştaki logo ve sondaki kapanış kartı atlanır
// veri.json'da şablon tanımı yoksa (eski veri) kullanılan yedek; asıl tanımlar bot/depo.py SABLONLAR'da.
const SABLON_YEDEK = {
  diger: { ad: "Genel proje", bilesenler: ["yol_haritasi", "kilometre_taslari", "riskler", "kararlar", "dosyalar", "hareketler"], ilerleme: "gorev" },
  kucuk: { ad: "Küçük çalışma", bilesenler: ["kontrol_listesi", "dosyalar", "hareketler"], ilerleme: "gorev" },
};

let V = null;
let gorevFiltre = { kisi: "hepsi", sekme: "acik" };
let aramaMetni = "";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ---------- İkonlar ---------- */
const IKON = {
  pano: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  liste: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3 6 1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/>',
  takvim: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  kisiler: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  klasor: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  saat: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  uyari: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
  zil: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  dosya: '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><path d="M14 2v6h6"/>',
  bayrak: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7"/>',
  tik: '<path d="M20 6 9 17l-5-5"/>',
  ok: '<path d="m6 9 6 6 6-6"/>',
  geri: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  kalkan: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  kilit: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  kisi: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>',
  uyku: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  karar: '<path d="m14 13-7.5 7.5a2.1 2.1 0 0 1-3-3L11 10M16 16l6-6M8 8l6-6M9 7l8 8M21 11l-8-8"/>',
  grafik: '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 6-6"/>',
};
const ikon = (ad, sinif = "") => `<svg class="ikon ${sinif}" viewBox="0 0 24 24" aria-hidden="true">${IKON[ad]}</svg>`;

/* ---------- Tarih yardımcıları ---------- */
function bugun() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
function tarih(s) { return s ? new Date(s.length <= 10 ? s + "T00:00:00" : s) : null; }
function gunFarki(s) { const t = tarih(s); t.setHours(0, 0, 0, 0); return Math.round((t - bugun()) / 86400000); }
function kisaTarih(s) { return tarih(s).toLocaleDateString("tr-TR", { day: "numeric", month: "short" }); }
function uzunTarih(s) { return tarih(s).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" }); }
function saatli(s) { return tarih(s).toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); }
function saatMetni(s) { return tarih(s).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }); }
function goreli(s) {
  const dk = Math.round((Date.now() - tarih(s)) / 60000);
  if (dk < 1) return "az önce";
  if (dk < 60) return `${dk} dk önce`;
  if (dk < 60 * 24) return `${Math.round(dk / 60)} saat önce`;
  if (dk < 60 * 24 * 7) return `${Math.round(dk / 1440)} gün önce`;
  return kisaTarih(s);
}
function tarihKutusu(s) {
  const d = tarih(s), f = gunFarki(s);
  return `<div class="tarih ${f < 0 ? "gecti" : f === 0 ? "bugun" : ""}"><b>${d.getDate()}</b><span>${d.toLocaleDateString("tr-TR", { month: "short" })}</span></div>`;
}

/* ---------- Veri yardımcıları ---------- */
function kisi(id) { return V.kisiler.find((k) => k.id === id) || { ad: id || "Sahipsiz", renk: "#ab9d96" }; }
function basHarf(ad) { return ad.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toLocaleUpperCase("tr-TR"); }
function avatar(id, sinif = "") {
  const k = kisi(id);
  return `<span class="avatar ${sinif}" style="background:${k.renk}" title="${esc(k.ad)}">${esc(basHarf(k.ad))}</span>`;
}
function projeRengi(p) {
  let h = 0;
  for (const c of p.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PROJE_RENKLERI[h % PROJE_RENKLERI.length];
}
function kisaltma(p) {
  const kelimeler = p.ad.split(/\s+/).filter((w) => /\p{L}/u.test(w[0]));
  return (kelimeler.length > 1 ? kelimeler.slice(0, 3).map((w) => w[0]).join("") : p.ad.slice(0, 3)).toLocaleUpperCase("tr-TR");
}
function amblem(p, sinif = "amblem") { return `<span class="${sinif}" style="--renk:${projeRengi(p)}">${esc(kisaltma(p))}</span>`; }
const projeBul = (id) => V.projeler.find((p) => p.id === id);

function teslimRozeti(s, durum) {
  if (!s) return '<span class="soluk">—</span>';
  if (durum === "tamamlandi") return `<span class="soluk">${kisaTarih(s)}</span>`;
  const f = gunFarki(s);
  if (f < 0) return `<span class="rozet kirmizi">${-f} gün gecikti</span>`;
  if (f === 0) return `<span class="rozet amber">Bugün</span>`;
  if (f === 1) return `<span class="rozet amber">Yarın</span>`;
  if (f <= 3) return `<span class="rozet amber">${f} gün kaldı</span>`;
  return `<span>${kisaTarih(s)}</span>`;
}
function durumRozeti(d) {
  return `<span class="rozet ${{ tamamlandi: "yesil", devam: "amber", engellendi: "kirmizi", bekliyor: "amber" }[d] ?? ""}">${durumAdi[d] || esc(d)}</span>`;
}
function oncelikRozeti(o) { return ONCELIK[o] ? `<span class="rozet ${ONCELIK[o][1]}">${ONCELIK[o][0]}</span>` : ""; }

// Şablon: projenin sayfada hangi bölümleri, hangi sırayla göstereceğini ve ilerleme hesabını belirler.
function sablonOf(p) {
  const S = V.sablonlar || SABLON_YEDEK;
  const anahtar = p.sablon || p.kategori || (p.tur === "kucuk" ? "kucuk" : "diger");
  return S[anahtar] || SABLON_YEDEK[anahtar] || SABLON_YEDEK.diger;
}
const bilesenleri = (p) => (p.gorunum && p.gorunum.bilesenler) || sablonOf(p).bilesenler;
const ilerlemeTuru = (p) => (p.gorunum && p.gorunum.ilerleme) || sablonOf(p).ilerleme || "gorev";

// Projelerdeki görevler ve proje dışındaki ufak işler tek listede.
function tumGorevler() {
  const liste = [];
  for (const p of V.projeler) for (const a of p.asamalar || []) for (const g of a.gorevler || []) liste.push({ ...g, proje: p, asama: a });
  for (const g of V.isler || []) liste.push({ ...g, proje: null });
  return liste;
}
const projeGorevleri = (p) => (p.asamalar || []).flatMap((a) => (a.gorevler || []).map((g) => ({ ...g, proje: p, asama: a })));
const tarihSirasi = (a, b) => (a.bitis ? tarih(a.bitis) : Infinity) - (b.bitis ? tarih(b.bitis) : Infinity);
const acikMi = (g) => g.durum !== "tamamlandi";
const gecikmisMi = (g) => acikMi(g) && g.bitis && gunFarki(g.bitis) < 0;
const projeAcikMi = (p) => !["tamamlandi", "iptal"].includes(p.durum);
const tasAcikMi = (k) => !["tamamlandi", "iptal"].includes(k.durum);

function asamaIlerleme(a) {
  if (a.durum === "tamamlandi") return 100;
  const g = a.gorevler || [];
  return g.length ? Math.round((100 * g.filter((x) => x.durum === "tamamlandi").length) / g.length) : 0;
}
function ilerleme(p) {
  if (p.durum === "tamamlandi") return 100;
  const asamalar = p.asamalar || [];
  const tur = ilerlemeTuru(p);
  if (tur === "elle" && p.gorunum && p.gorunum.ilerleme_deger != null) return Math.max(0, Math.min(100, Math.round(p.gorunum.ilerleme_deger)));
  if ((tur === "asama" || tur === "agirlikli") && asamalar.length) {
    const w = (a) => (tur === "agirlikli" ? Number(a.agirlik) || 1 : 1);
    const toplam = asamalar.reduce((s, a) => s + w(a), 0);
    return Math.round(asamalar.reduce((s, a) => s + w(a) * asamaIlerleme(a), 0) / toplam);
  }
  const gorevler = asamalar.flatMap((a) => a.gorevler || []);
  if (gorevler.length) return Math.round((100 * gorevler.filter((g) => g.durum === "tamamlandi").length) / gorevler.length);
  return asamalar.length ? Math.round((100 * asamalar.filter((a) => a.durum === "tamamlandi").length) / asamalar.length) : 0;
}
const ILERLEME_ACIKLAMA = { gorev: "biten görev oranı", asama: "aşamaların ortalaması", agirlikli: "aşama ağırlıklarına göre", elle: "proje sorumlusunun bildirdiği" };
function ilerlemeHucresi(y) { return `<div class="ilerleme-hucre"><div class="cubuk"><i style="width:${y}%"></i></div><small>%${y}</small></div>`; }
function ekipOf(p) {
  const ids = new Set([p.sorumlu, ...(p.ekip || [])]);
  (p.asamalar || []).forEach((a) => (a.gorevler || []).forEach((g) => { ids.add(g.sorumlu); (g.altgorevler || []).forEach((x) => ids.add(x.sorumlu)); }));
  return [...ids].filter(Boolean);
}
function mevcutAsama(p) {
  const as = p.asamalar || [];
  return as.find((a) => a.durum === "devam") || as.find((a) => a.durum !== "tamamlandi") || null;
}
function siradakiTas(p) {
  return (p.kilometre_taslari || []).filter((k) => tasAcikMi(k) && k.tarih).sort((a, b) => tarih(a.tarih) - tarih(b.tarih))[0] || null;
}
function yaklasanHatirlatmalar() {
  return (V.hatirlatmalar || []).filter((h) => tarih(h.zaman) >= bugun()).sort((a, b) => tarih(a.zaman) - tarih(b.zaman));
}
// Projede en son ne zaman bir şey değişti (kayıt izi, hareket akışı, başlangıç).
function sonHareket(p) {
  const zamanlar = [p.baslangic, ...(V.degisiklikler || []).filter((k) => k.proje === p.id).map((k) => k.zaman),
    ...(V.akis || []).filter((a) => a.proje === p.id).map((a) => a.zaman)].filter(Boolean);
  return zamanlar.length ? zamanlar.reduce((a, b) => (tarih(a) > tarih(b) ? a : b)) : null;
}

// Proje sağlığı: Köle ya da sorumlu elle belirlediyse o; yoksa tarih, gecikme, risk ve hareketsizlikten hesaplanır.
function saglik(p) {
  if (p.durum === "tamamlandi") return { d: "tamam", nedenler: [] };
  if (!projeAcikMi(p) || p.durum === "beklemede" || p.durum === "planlandi") return { d: "pasif", nedenler: [(projeDurumu[p.durum] || [""])[0]] };
  if (p.saglik && SAGLIK[p.saglik.durum]) return { d: p.saglik.durum, nedenler: [p.saglik.neden || "Elle belirlendi"].filter(Boolean), elle: true };
  const kirmizi = [], sari = [];
  const gorevler = projeGorevleri(p);
  const acik = gorevler.filter(acikMi);
  const geciken = gorevler.filter(gecikmisMi);
  if (p.bitis && gunFarki(p.bitis) < 0) kirmizi.push("Hedef tarih geçti");
  const kacan = (p.kilometre_taslari || []).filter((k) => tasAcikMi(k) && (k.durum === "kacti" || (k.tarih && gunFarki(k.tarih) < 0)));
  if (kacan.length) kirmizi.push(`${kacan.length} kilometre taşı kaçtı`);
  if (geciken.length >= 3 || (acik.length >= 4 && geciken.length / acik.length > 0.25)) kirmizi.push(`${geciken.length} görev gecikti`);
  else if (geciken.length) sari.push(`${geciken.length} görev gecikti`);
  const engelli = acik.filter((g) => g.durum === "engellendi").length;
  if (engelli) sari.push(`${engelli} görev engellendi`);
  const risk = (p.riskler || []).filter((r) => r.durum !== "kapandi" && r.etki === "yuksek").length;
  if (risk) sari.push(`${risk} yüksek risk açık`);
  const son = sonHareket(p);
  if (son && -gunFarki(son.slice(0, 10)) >= 7) sari.push(`${-gunFarki(son.slice(0, 10))} gündür hareket yok`);
  if (p.baslangic && p.bitis) {
    const top = tarih(p.bitis) - tarih(p.baslangic), gecen = bugun() - tarih(p.baslangic);
    if (top > 0 && gecen > 0 && ilerleme(p) + 25 < (100 * gecen) / top) sari.push("Planın gerisinde");
  }
  return kirmizi.length ? { d: "kirmizi", nedenler: [...kirmizi, ...sari] } : sari.length ? { d: "sari", nedenler: sari } : { d: "yesil", nedenler: [] };
}
function saglikIsigi(s, uzun = false) {
  if (s.d === "pasif") return `<span class="isik pasif">${esc(s.nedenler[0] || "Pasif")}</span>`;
  const [ad, sinif] = SAGLIK[s.d];
  return `<span class="isik ${sinif}" title="${esc(s.nedenler.join(" · "))}"><i></i>${ad}${uzun && s.nedenler.length ? `<em>${esc(s.nedenler.join(" · "))}</em>` : ""}</span>`;
}

/* ---------- Süreçler (tekrarlayan işler) ---------- */
const SIKLIK = { gunluk: "Her gün", haftalik: "Haftalık", iki_haftalik: "İki haftada bir", aylik: "Aylık", donemlik: "Dönemlik", yillik: "Yıllık" };
const surecler = () => V.surecler || [];
const surecAktif = (s) => (s.durum || "aktif") === "aktif";
const surecKacti = (s) => surecAktif(s) && s.sonraki && gunFarki(s.sonraki) < 0;

/* ---------- Kayıt izi (değişiklikler) ---------- */
const ISLEM_ADI = {
  proje_ekle: "Yeni proje", gorev_ekle: "Yeni görev", asama_ekle: "Yeni aşama", altgorev_ekle: "Yeni alt görev",
  kilometre_tasi_ekle: "Yeni kilometre taşı", karar_ekle: "Karar", risk_ekle: "Yeni risk", hatirlatma_ekle: "Hatırlatma",
  dosya_ekle: "Dosya", proje_sil: "Proje silindi", gorev_sil: "Görev silindi", altgorev_sil: "Alt görev silindi",
  hatirlatma_sil: "Hatırlatma silindi", sablon_uygula: "Şablon", proje_gorunum_ayarla: "Görünüm", saglik_guncelle: "Sağlık",
  gorev_tasi: "Taşındı", metrik_guncelle: "Metrik",
};
const ALAN_ADI = { durum: "durum", bitis: "teslim", tarih: "tarih", sorumlu: "sorumlu", baslik: "başlık", ad: "ad", oncelik: "öncelik", sablon: "şablon", saglik: "sağlık", konum: "konum", deger: "değer" };
function degerMetni(alan, v) {
  if (v == null || v === "") return "—";
  if (["bitis", "tarih", "baslangic"].includes(alan) && /^\d{4}-\d\d-\d\d/.test(v)) return kisaTarih(v);
  if (["sorumlu", "karar_veren"].includes(alan)) return kisi(v).ad;
  if (alan === "durum") return durumAdi[v] || (projeDurumu[v] || [v])[0];
  if (alan === "saglik") return (SAGLIK[v] || [v])[0] || v;
  return Array.isArray(v) ? v.join(", ") : String(v);
}
function degisiklikTuru(k) {
  const a = k.alanlar || {};
  if (a.durum && a.durum[1] === "tamamlandi") return "tamamlanan";
  for (const alan of ["bitis", "tarih"]) if (a[alan] && a[alan][0] && a[alan][1] && a[alan][1] > a[alan][0]) return "ertelenen";
  if (/_ekle$/.test(k.islem)) return "eklenen";
  return "diger";
}
function degisiklikMetni(k) {
  const a = k.alanlar || {};
  const alanlar = Object.keys(a);
  let metin = `<b>${esc(k.hedef || "")}</b>`;
  if (alanlar.length) metin += ": " + alanlar.slice(0, 2).map((x) => `${ALAN_ADI[x] || x} ${esc(degerMetni(x, a[x][0]))} → ${esc(degerMetni(x, a[x][1]))}`).join(", ");
  const tur = ISLEM_ADI[k.islem] || (alanlar.length ? "" : "Güncellendi");
  return (tur ? `<span class="rozet">${tur}</span> ` : "") + metin;
}
function kayitSatirlari(liste) {
  if (!liste.length) return '<p class="bos">Henüz kayıt yok.</p>';
  return `<div class="satirlar">${liste.map((k) => {
    const p = k.proje && projeBul(k.proje);
    return `<div class="not"><div class="not-bas">${p ? `<a class="rozet vurgu" href="#/proje/${esc(p.id)}">${esc(p.ad)}</a>` : ""}<span>${saatli(k.zaman)}</span>
      ${k.kisi ? `<span>talimat: ${esc(kisi(k.kisi).ad)}</span>` : ""}${k.kaynak ? `<span>mesaj #${esc(k.kaynak)}</span>` : ""}</div>
      <div>${degisiklikMetni(k)}</div></div>`;
  }).join("")}</div>`;
}

function notlar(akis) {
  akis = akis.filter((a) => !a.proje || projeBul(a.proje)); // silinmiş projelere ait eski kayıtlar görünmesin
  if (!akis.length) return '<p class="bos">Henüz hareket yok.</p>';
  return `<div class="satirlar">${akis.map((a) => {
    const p = a.proje && projeBul(a.proje);
    return `<div class="not"><div class="not-bas"><strong>${esc(kisi(a.kisi).ad)}</strong>
      ${p ? `<a class="rozet vurgu" href="#/proje/${esc(p.id)}">${esc(p.ad)}</a>` : ""}<span>${saatli(a.zaman)}</span></div>
      <div>${esc(kisi(a.kisi).ad.split(" ")[0])} ${esc(a.metin)}.</div></div>`;
  }).join("")}</div>`;
}

/* ---------- Zaman çizelgesi (basit Gantt) ---------- */
// satirlar: [{ etiket (html), bas, bit, acikUc, parcalar: [{bas, bit, durum, ad}], taslar: [{tarih, ad, durum}] }]
function zamanCizelgesi(satirlar) {
  const gun = 86400000;
  const tarihler = satirlar.flatMap((s) => [s.bas, s.bit, ...(s.taslar || []).map((t) => t.tarih)]).filter(Boolean).map(tarih);
  if (!tarihler.length) return '<p class="bos">Çizelge için tarih bilgisi yok.</p>';
  let min = new Date(Math.min(...tarihler, bugun()) - 7 * gun), max = new Date(Math.max(...tarihler, +bugun() + 14 * gun) + 7 * gun);
  if (max - min < 45 * gun) max = new Date(+min + 45 * gun);
  const yuzde = (s) => Math.max(0, Math.min(100, (100 * (tarih(s) - min)) / (max - min)));
  const bugunX = (100 * (bugun() - min)) / (max - min);
  const aylar = [];
  for (let d = new Date(min.getFullYear(), min.getMonth() + 1, 1); d < max; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    aylar.push(`<span style="left:${(100 * (d - min)) / (max - min)}%">${d.toLocaleDateString("tr-TR", { month: "short" })}${d.getMonth() === 0 ? " " + d.getFullYear() : ""}</span>`);
  }
  const satir = (s) => {
    const bas = s.bas || s.bit, bit = s.bit || s.bas;
    const cubuk = bas ? `<div class="g-cubuk ${s.acikUc ? "acik-uc" : ""}" style="left:${yuzde(bas)}%;width:${Math.max(0.8, yuzde(bit) - yuzde(bas))}%"
      title="${esc(`${s.ad}: ${kisaTarih(bas)} – ${kisaTarih(bit)}`)}"></div>` : "";
    const parcalar = (s.parcalar || []).filter((x) => x.bas && x.bit && tarih(x.bit) > tarih(x.bas)).map((x) =>
      `<div class="g-parca ${x.durum}" style="left:${yuzde(x.bas)}%;width:${yuzde(x.bit) - yuzde(x.bas)}%" title="${esc(`${x.ad} · ${durumAdi[x.durum === "bekliyor" ? "sirada" : x.durum] || ""} · ${kisaTarih(x.bas)} – ${kisaTarih(x.bit)}`)}"></div>`).join("");
    const taslar = (s.taslar || []).filter((t) => t.tarih).map((t) =>
      `<i class="g-tas ${t.durum === "tamamlandi" ? "bitti" : tasAcikMi(t) && gunFarki(t.tarih) < 0 ? "kacti" : ""}" style="left:${yuzde(t.tarih)}%" title="${esc(`◆ ${t.ad} · ${kisaTarih(t.tarih)}`)}"></i>`).join("");
    return `<div class="g-satir"><div class="g-etiket">${s.etiket}</div><div class="g-iz">${cubuk}${parcalar}${taslar}<b class="g-bugun" style="left:${bugunX}%"></b></div></div>`;
  };
  return `<div class="gantt-sar"><div class="gantt">
    <div class="g-satir g-olcek"><div class="g-etiket"></div><div class="g-iz">${aylar.join("")}<b class="g-bugun etiketli" style="left:${bugunX}%"><em>Bugün</em></b></div></div>
    ${satirlar.map(satir).join("")}</div>
    <div class="g-aciklama"><span><i class="g-ornek tamamlandi"></i>Biten aşama</span><span><i class="g-ornek devam"></i>Süren aşama</span><span><i class="g-ornek bekliyor"></i>Sıradaki aşama</span><span><i class="g-tas-ornek"></i>Kilometre taşı</span><span><i class="g-bugun-ornek"></i>Bugün</span></div></div>`;
}
function projeCizelgeSatiri(p, etiket) {
  const gorevTarihleri = projeGorevleri(p).map((g) => g.bitis).filter(Boolean);
  const sonlar = [p.bitis, ...(p.asamalar || []).map((a) => a.bitis), ...(p.kilometre_taslari || []).map((k) => k.tarih), ...gorevTarihleri].filter(Boolean);
  const bit = p.bitis || (sonlar.length ? sonlar.reduce((a, b) => (tarih(a) > tarih(b) ? a : b)) : null);
  let onceki = p.baslangic;
  const parcalar = (p.asamalar || []).map((a) => {
    const bas = a.baslangic || onceki;
    if (a.bitis) onceki = a.bitis;
    return { bas, bit: a.bitis, durum: a.durum, ad: a.ad };
  });
  return { etiket, ad: p.ad, bas: p.baslangic, bit, acikUc: !p.bitis, parcalar, taslar: p.kilometre_taslari || [] };
}

/* ---------- Sayfalar ---------- */

const SAYFALAR = {
  genel: { baslik: "Pano", alt: () => `Tüm projelerin raporu · ${bugun().toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long" })}`, ciz: pano },
  gorevler: { baslik: "Görevler", alt: () => "Projelerdeki görevler ve tek seferlik ufak işler", ciz: gorevlerSayfasi },
  takvim: { baslik: "Takvim", alt: () => "Teslim tarihleri, kilometre taşları, hatırlatmalar ve proje hedefleri", ciz: takvimSayfasi },
  ekip: { baslik: "Ekip", alt: () => "Grupta yazan herkes burada otomatik yer alır", ciz: ekipSayfasi },
  surecler: { baslik: "Süreçler", alt: () => "Tekrarlayan işler: haftalık rapor, aylık kontrol vb.", ciz: surecSayfasi },
  kayit: { baslik: "Kayıt izi", alt: () => "Köle'nin portala işlediği her değişiklik, kaynağıyla", ciz: kayitSayfasi },
};

function dikkatListesi() {
  const ogeler = [];
  const ekle = (onem, ik, metin, p, ek = "") => ogeler.push({ onem, ik, metin, p, ek });
  for (const p of V.projeler.filter(projeAcikMi)) {
    if (p.saglik && p.saglik.durum === "kirmizi") ekle(0, "uyari", `Proje kırmızıda: ${esc(p.saglik.neden || "")}`, p);
    if (p.bitis && gunFarki(p.bitis) < 0 && p.durum === "aktif") ekle(0, "bayrak", `Hedef tarih ${-gunFarki(p.bitis)} gün önce geçti`, p);
    for (const k of (p.kilometre_taslari || []).filter((k) => tasAcikMi(k) && k.tarih && gunFarki(k.tarih) < 0)) ekle(1, "bayrak", `Kilometre taşı kaçtı: <b>${esc(k.ad)}</b> (${kisaTarih(k.tarih)})`, p);
    for (const r of (p.riskler || []).filter((r) => r.durum !== "kapandi" && r.etki === "yuksek")) ekle(2, "kalkan", `Yüksek risk: <b>${esc(r.metin)}</b>`, p, r.sorumlu ? esc(kisi(r.sorumlu).ad) : "sorumlu yok");
    const son = sonHareket(p);
    if (p.durum === "aktif" && son && -gunFarki(son.slice(0, 10)) >= 7) ekle(4, "uyku", `${-gunFarki(son.slice(0, 10))} gündür hareket yok`, p);
  }
  for (const s of surecler().filter(surecKacti)) ekle(1, "saat", `Süreç kaçırıldı: <b>${esc(s.ad)}</b> · ${-gunFarki(s.sonraki)} gün geçti`, s.proje && projeBul(s.proje), s.sorumlu ? esc(kisi(s.sorumlu).ad) : "sorumlu yok");
  for (const g of tumGorevler().filter(acikMi)) {
    if (gecikmisMi(g)) ekle(1, "saat", `<b>${esc(g.baslik)}</b> · ${-gunFarki(g.bitis)} gün gecikti`, g.proje, esc(kisi(g.sorumlu).ad));
    if (g.durum === "engellendi") ekle(2, "kilit", `Engellendi: <b>${esc(g.baslik)}</b>${g.engel ? ` (${esc(g.engel)})` : ""}`, g.proje, esc(kisi(g.sorumlu).ad));
    if (!g.sorumlu) ekle(3, "kisi", `Sahipsiz görev: <b>${esc(g.baslik)}</b>`, g.proje);
  }
  return ogeler.sort((a, b) => a.onem - b.onem);
}

function haftaninDegisiklikleri() {
  const sinir = +bugun() - 7 * 86400000;
  const liste = (V.degisiklikler || []).filter((k) => tarih(k.zaman) >= sinir);
  const sayi = { tamamlanan: 0, eklenen: 0, ertelenen: 0, diger: 0 };
  liste.forEach((k) => sayi[degisiklikTuru(k)]++);
  const akis = (V.akis || []).filter((a) => tarih(a.zaman) >= sinir);
  return { liste, sayi, akis };
}

function pano() {
  const gorevler = tumGorevler();
  const acik = gorevler.filter(acikMi);
  const buHafta = acik.filter((g) => g.bitis && gunFarki(g.bitis) >= 0 && gunFarki(g.bitis) <= 7);
  const geciken = gorevler.filter(gecikmisMi);
  const suren = V.projeler.filter(projeAcikMi);
  const sagliklar = new Map(V.projeler.map((p) => [p.id, saglik(p)]));
  const riskli = suren.filter((p) => ["sari", "kirmizi"].includes(sagliklar.get(p.id).d));

  const kpiler = `<div class="kpiler bes">
    <div class="kart kpi"><span class="kpi-ikon">${ikon("klasor")}</span><div><div class="etiket">Süren proje</div><b>${suren.length}</b><small>${V.projeler.length - suren.length} proje kapandı</small></div></div>
    <div class="kart kpi vurgulu"><span class="kpi-ikon">${ikon("liste")}</span><div><div class="etiket">Açık görev</div><b>${acik.length}</b><small>${gorevler.length - acik.length} görev tamamlandı</small></div></div>
    <div class="kart kpi"><span class="kpi-ikon">${ikon("saat")}</span><div><div class="etiket">Bu hafta teslim</div><b>${buHafta.length}</b><small>önümüzdeki 7 gün</small></div></div>
    <div class="kart kpi ${geciken.length ? "uyari" : ""}"><span class="kpi-ikon">${ikon("uyari")}</span><div><div class="etiket">Geciken görev</div><b>${geciken.length}</b><small>${geciken.length ? "takip gerekiyor" : "her şey yolunda"}</small></div></div>
    <div class="kart kpi ${riskli.length ? "uyari" : ""}"><span class="kpi-ikon">${ikon("kalkan")}</span><div><div class="etiket">Riskli proje</div><b>${riskli.length}</b><small>${riskli.length ? "sarı ya da kırmızı ışık" : "hepsi yeşil"}</small></div></div>
  </div>`;

  if (!V.projeler.length && !gorevler.length) {
    return `${kpiler}<div class="kart"><div class="bos-alan"><h2>Henüz proje yok</h2>
      <p>Bu portala kimse elle veri girmiyor. Telegram grubunda Köle'ye talimat verin ya da normal konuşun; Köle projeyi uygun şablonla açar, aşamaları, görevleri, riskleri ve tarihleri buraya işler.</p>
      <div class="adimlar">
        <div><b>1</b><strong>Talimat verin</strong><span>“Köle, FRC 2027 projesini aç, yarışma şablonu, sorumlu Serkan, kickoff 9 Ocak.”</span></div>
        <div><b>2</b><strong>Köle işler</strong><span>Şablonu seçer; aşamaları, kilometre taşlarını, sorumluları ve tarihleri kaydeder.</span></div>
        <div><b>3</b><strong>Burada izleyin</strong><span>Pano projelerin sağlığını, gecikmeleri ve haftalık değişimi kendiliğinden gösterir.</span></div>
      </div></div></div>`;
  }

  // Dikkat gerekenler
  const dikkat = dikkatListesi();
  const dikkatKart = `<div class="kart"><div class="kart-bas"><h2>Dikkat gerekenler</h2><span>${dikkat.length ? `${dikkat.length} konu` : "temiz"}</span></div>
    ${dikkat.length ? `<div class="satirlar">${dikkat.slice(0, 9).map((o) => `<div class="satir dikkat o${o.onem}"><span class="dikkat-ikon">${ikon(o.ik)}</span>
      <div class="govde"><div>${o.metin}</div><div class="meta">${o.p ? `<a href="#/proje/${esc(o.p.id)}">${esc(o.p.ad)}</a>` : "<span>Ufak iş</span>"}${o.ek ? `<span>${o.ek}</span>` : ""}</div></div></div>`).join("")}</div>
      ${dikkat.length > 9 ? `<p class="soluk kucuk" style="margin-top:10px">+${dikkat.length - 9} konu daha · <a href="#/gorevler">görevlere git</a></p>` : ""}`
      : '<p class="bos">Geciken, engellenen, sahipsiz iş ya da açık yüksek risk yok.</p>'}</div>`;

  // Bu hafta ne değişti
  const h = haftaninDegisiklikleri();
  const haftaKart = `<div class="kart"><div class="kart-bas"><h2>Bu hafta ne değişti</h2><a href="#/kayit">Kayıt izi</a></div>
    <div class="mini-sayilar"><div><b>${h.sayi.tamamlanan}</b><span>tamamlandı</span></div><div><b>${h.sayi.eklenen}</b><span>eklendi</span></div>
      <div><b>${h.sayi.ertelenen}</b><span>ertelendi</span></div><div><b>${h.sayi.diger}</b><span>güncellendi</span></div></div>
    ${h.liste.length ? kayitSatirlari(h.liste.slice(0, 6)) : h.akis.length ? notlar(h.akis.slice(0, 6)) : '<p class="bos">Son 7 günde değişiklik yok.</p>'}</div>`;

  // Portföy: kategoriye göre gruplu proje kartları
  const gruplar = new Map();
  const sirali = [...V.projeler].sort((a, b) => (!projeAcikMi(a)) - (!projeAcikMi(b)) || ({ kirmizi: 0, sari: 1, yesil: 2 }[sagliklar.get(a.id).d] ?? 3) - ({ kirmizi: 0, sari: 1, yesil: 2 }[sagliklar.get(b.id).d] ?? 3));
  for (const p of sirali) {
    const k = sablonOf(p).ad;
    if (!gruplar.has(k)) gruplar.set(k, []);
    gruplar.get(k).push(p);
  }
  // Kategoriler tek ızgarada sırayla dizilir; tür adı kartın üstünde yazar (tek projeli kategoriler satır israf etmesin).
  const portfoy = V.projeler.length ? `<div class="portfoy">${[...gruplar].flatMap(([ad, liste]) => liste.map((p) => {
    const s = sagliklar.get(p.id), as = mevcutAsama(p), tas = siradakiTas(p), y = ilerleme(p);
    return `<a class="proje-karti ${projeAcikMi(p) ? "" : "kapali"}" href="#/proje/${esc(p.id)}">
      <span class="pk-tur">${esc(ad)}</span>
      <div class="pk-bas">${amblem(p)}<div><b>${esc(p.ad)}</b><small>${esc(kisi(p.sorumlu).ad)}${p.bitis ? ` · hedef ${kisaTarih(p.bitis)}` : ""}</small></div></div>
      ${saglikIsigi(s, true)}
      ${ilerlemeHucresi(y)}
      <div class="pk-meta"><span>${ikon("bayrak")}${as ? esc(as.ad) : (p.asamalar || []).length ? "Aşamalar bitti" : "Aşamasız"}</span>
        ${tas ? `<span title="Sıradaki kilometre taşı">◆ ${esc(tas.ad)} · ${kisaTarih(tas.tarih)}</span>` : ""}</div>
    </a>`;
  })).join("")}</div>` : '<p class="bos">Henüz proje yok.</p>';

  // Tüm projelerin zaman çizelgesi
  const cizelgeProjeleri = V.projeler.filter((p) => projeAcikMi(p) && (p.baslangic || p.bitis));
  const cizelge = cizelgeProjeleri.length ? zamanCizelgesi(cizelgeProjeleri.map((p) =>
    projeCizelgeSatiri(p, `<a href="#/proje/${esc(p.id)}">${amblem(p, "rozetim")}<span>${esc(p.ad)}</span></a>`))) : '<p class="bos">Tarihi olan süren proje yok.</p>';

  // Kişi başı iş yükü
  const yuk = [...V.kisiler.map((k) => k.id), null].map((id) => {
    const benim = acik.filter((g) => (g.sorumlu || null) === id);
    return { id, acik: benim.length, gec: benim.filter(gecikmisMi).length, hafta: benim.filter((g) => g.bitis && gunFarki(g.bitis) >= 0 && gunFarki(g.bitis) <= 7).length,
      alt: id ? tumGorevler().flatMap((g) => g.altgorevler || []).filter((x) => x.sorumlu === id && acikMi(x)).length : 0 };
  }).filter((x) => x.acik || x.alt).sort((a, b) => b.acik - a.acik);
  const enCok = Math.max(1, ...yuk.map((x) => x.acik));
  const yukKart = `<div class="kart"><div class="kart-bas"><h2>Kişi başı iş yükü</h2><a href="#/ekip">Ekip</a></div>
    ${yuk.length ? `<div class="yuk">${yuk.map((x) => `<div class="yuk-satir" title="${esc(`${kisi(x.id).ad}: ${x.acik} açık görev, ${x.gec} geciken, ${x.hafta} bu hafta, ${x.alt} alt görev`)}">
      <div class="kisi-hucre">${x.id ? avatar(x.id) : `<span class="avatar" style="background:#ab9d96">?</span>`}<span>${esc(x.id ? kisi(x.id).ad : "Sahipsiz")}</span></div>
      <div class="cubuk"><i style="width:${Math.round((100 * x.acik) / enCok)}%"></i></div>
      <div class="yuk-sayi"><b>${x.acik}</b> açık${x.gec ? ` <span class="rozet kirmizi">${x.gec} geciken</span>` : ""}${x.hafta ? ` <span class="rozet amber">${x.hafta} bu hafta</span>` : ""}${x.alt ? ` <span class="soluk">+${x.alt} alt görev</span>` : ""}</div>
    </div>`).join("")}</div>` : '<p class="bos">Açık görev yok.</p>'}</div>`;

  // Yaklaşan 14 gün: görev teslimleri, kilometre taşları, hatırlatmalar
  const yaklasan = [
    ...acik.filter((g) => g.bitis && gunFarki(g.bitis) >= 0 && gunFarki(g.bitis) <= 14).map((g) => ({ t: g.bitis, tur: "gorev", g })),
    ...V.projeler.filter(projeAcikMi).flatMap((p) => (p.kilometre_taslari || []).filter((k) => tasAcikMi(k) && k.tarih && gunFarki(k.tarih) >= 0 && gunFarki(k.tarih) <= 14).map((k) => ({ t: k.tarih, tur: "tas", k, p }))),
    ...yaklasanHatirlatmalar().filter((x) => gunFarki(x.zaman.slice(0, 10)) <= 14).map((x) => ({ t: x.zaman, tur: "hatirlatma", h: x })),
    ...surecler().filter((s) => surecAktif(s) && s.sonraki && gunFarki(s.sonraki) >= 0 && gunFarki(s.sonraki) <= 14).map((s) => ({ t: s.sonraki, tur: "surec", s })),
  ].sort((a, b) => tarih(a.t) - tarih(b.t));
  const yaklasanKart = `<div class="kart"><div class="kart-bas"><h2>Yaklaşan 14 gün</h2><a href="#/takvim">Takvim</a></div>
    ${yaklasan.length ? `<div class="satirlar">${yaklasan.slice(0, 8).map(takvimSatiri).join("")}</div>` : '<p class="bos">Önümüzdeki 14 günde teslim ya da etkinlik yok.</p>'}</div>`;

  return `${kpiler}
  <div class="izgara iki">${dikkatKart}${haftaKart}</div>
  <div class="kart"><div class="kart-bas"><h2>Projeler</h2><span>Işık: tarih, gecikme, risk ve hareketlilikten hesaplanır</span></div>${portfoy}</div>
  <div class="kart"><div class="kart-bas"><h2>Zaman çizelgesi</h2><span>Süren projelerin aşamaları ve kilometre taşları</span></div>${cizelge}</div>
  <div class="izgara iki">${yukKart}${yaklasanKart}</div>
  <div class="kart"><div class="kart-bas"><h2>Son hareketler</h2><span>Gruptan otomatik · en yeni üstte</span></div>${notlar((V.akis || []).slice(0, 6))}</div>`;
}

/* ---------- Proje sayfası: şablona göre bölümler ---------- */

function gorevKarti(x, kompakt = false) {
  const alt = x.altgorevler || [];
  return `<div class="gorev">
    <span class="kutu ${x.durum}">${x.durum === "tamamlandi" ? ikon("tik") : ""}</span>
    <div class="govde"><div class="${x.durum === "tamamlandi" ? "ustu-cizili" : ""}">${esc(x.baslik)}</div>
      <div class="meta">${avatar(x.sorumlu)}<span>${esc(kisi(x.sorumlu).ad)}</span>${(x.destek || []).map((d) => avatar(d)).join("")}
        ${teslimRozeti(x.bitis, x.durum)}${["engellendi", "bekliyor"].includes(x.durum) ? durumRozeti(x.durum) : ""}${oncelikRozeti(x.oncelik)}
        ${x.alan ? `<span class="rozet">${esc(x.alan)}</span>` : ""}${!kompakt && x.asamaAdi ? `<span>${esc(x.asamaAdi)}</span>` : ""}</div>
      ${x.engel ? `<div class="engel">${ikon("kilit")}${esc(x.engel)}</div>` : ""}
      ${!kompakt && (x.bagli || []).length ? `<div class="soluk kucuk">Önce bitmeli: ${x.bagli.map((b) => esc((tumGorevler().find((g) => g.id === b) || { baslik: b }).baslik)).join(", ")}</div>` : ""}
      ${alt.length ? `<ul class="alt-gorevler">${alt.map((a) => `<li class="${a.durum}"><span>${esc(a.baslik)}</span>${a.sorumlu ? `<em>${esc(kisi(a.sorumlu).ad)}</em>` : ""}${a.bitis ? `<em>${teslimRozeti(a.bitis, a.durum)}</em>` : ""}</li>`).join("")}</ul>` : ""}
    </div></div>`;
}

const BILESEN = {
  yol_haritasi: { genis: true, ciz: (p) => {
    const yol = (p.asamalar || []).map((a, n) => {
      const g = a.gorevler || [];
      const biten = g.filter((x) => x.durum === "tamamlandi").length;
      return `<details class="asama ${a.durum}" ${a.durum === "devam" ? "open" : ""}>
        <summary>
          <span class="asama-no">${a.durum === "tamamlandi" ? ikon("tik") : n + 1}</span>
          <div><h3>${esc(a.ad)}</h3><div class="meta">${durumRozeti(a.durum === "bekliyor" ? "sirada" : a.durum)}
            ${g.length ? `<span>${biten}/${g.length} görev</span>` : "<span>Henüz görev yok</span>"}${a.sorumlu ? `<span>${esc(kisi(a.sorumlu).ad)}</span>` : ""}
            ${a.baslangic || a.bitis ? `<span>${a.baslangic ? kisaTarih(a.baslangic) + " – " : ""}${a.bitis ? kisaTarih(a.bitis) : ""}</span>` : ""}</div></div>
          ${ilerlemeHucresi(asamaIlerleme(a))}
          ${ikon("ok", "ok")}
        </summary>
        ${g.length ? `<div class="asama-gorevler">${g.map((x) => gorevKarti(x, true)).join("")}</div>` : ""}
      </details>`;
    }).join("");
    return `<div class="kart"><div class="kart-bas"><h2>Yol haritası</h2><span>${(p.asamalar || []).length} aşama</span></div>
      <div class="yol">${yol || '<p class="bos">Henüz aşama yok.</p>'}</div></div>`;
  } },

  kanban: { genis: true, ciz: (p) => {
    const g = projeGorevleri(p).map((x) => ({ ...x, asamaAdi: x.asama.ad }));
    const sutunlar = [["Yapılacak", g.filter((x) => x.durum === "yapilacak" || !durumAdi[x.durum])], ["Sürüyor", g.filter((x) => x.durum === "devam")],
      ["Bekliyor / engelli", g.filter((x) => ["bekliyor", "engellendi"].includes(x.durum))], ["Tamamlandı", g.filter((x) => x.durum === "tamamlandi")]];
    return `<div class="kart"><div class="kart-bas"><h2>Pano (kanban)</h2><span>${g.length} görev</span></div>
      <div class="kanban">${sutunlar.map(([ad, l]) => `<div class="kanban-sutun"><h3>${ad} <span>${l.length}</span></h3>
        ${l.sort(tarihSirasi).map((x) => gorevKarti(x)).join("") || '<p class="bos kucuk">—</p>'}</div>`).join("")}</div></div>`;
  } },

  zaman_cizelgesi: { genis: true, ciz: (p) => {
    const satirlar = (p.asamalar || []).map((a, n) => {
      const onceki = (p.asamalar[n - 1] || {}).bitis || p.baslangic;
      const bas = a.baslangic || onceki;
      return { etiket: `<span>${esc(a.ad)}</span>`, ad: a.ad, bas, bit: a.bitis, parcalar: [{ bas, bit: a.bitis, durum: a.durum, ad: a.ad }],
        taslar: (p.kilometre_taslari || []).filter((k) => k.asama === a.id) };
    });
    const bagimsiz = (p.kilometre_taslari || []).filter((k) => !k.asama || !(p.asamalar || []).some((a) => a.id === k.asama));
    if (bagimsiz.length) satirlar.push({ etiket: "<span>Kilometre taşları</span>", ad: "Kilometre taşları", taslar: bagimsiz });
    return `<div class="kart"><div class="kart-bas"><h2>Zaman çizelgesi</h2><span>Aşamalar ve kilometre taşları</span></div>${zamanCizelgesi(satirlar)}</div>`;
  } },

  kontrol_listesi: { genis: true, ciz: (p) => {
    const g = projeGorevleri(p).map((x) => ({ ...x, asamaAdi: (p.asamalar || []).length > 1 ? x.asama.ad : "" }));
    const sirali = [...g.filter(acikMi).sort(tarihSirasi), ...g.filter((x) => !acikMi(x))];
    return `<div class="kart"><div class="kart-bas"><h2>Yapılacaklar</h2><span>${g.filter((x) => !acikMi(x)).length}/${g.length} tamam</span></div>
      ${sirali.length ? `<div class="kontrol">${sirali.map((x) => gorevKarti(x)).join("")}</div>` : '<p class="bos">Henüz görev yok.</p>'}</div>`;
  } },

  alanlar: { genis: true, ciz: (p) => {
    const g = projeGorevleri(p);
    const adlar = [...new Set([...(p.alanlar || []), ...g.map((x) => x.alan).filter(Boolean)])];
    const gruplar = adlar.map((ad) => [ad, g.filter((x) => x.alan === ad)]);
    const alansiz = g.filter((x) => !x.alan);
    if (alansiz.length) gruplar.push(["Alan belirtilmemiş", alansiz]);
    return `<div class="kart"><div class="kart-bas"><h2>Alanlar</h2><span>Görevler iş koluna göre</span></div>
      ${gruplar.length ? `<div class="alanlar">${gruplar.map(([ad, l]) => {
        const biten = l.filter((x) => !acikMi(x)).length;
        return `<details class="alan-kutu" ${l.some(acikMi) ? "open" : ""}><summary><b>${esc(ad)}</b><span>${biten}/${l.length}</span>
          ${ilerlemeHucresi(l.length ? Math.round((100 * biten) / l.length) : 0)}</summary>
          ${l.length ? l.sort(tarihSirasi).map((x) => gorevKarti({ ...x, asamaAdi: x.asama.ad })).join("") : '<p class="bos kucuk">Görev yok</p>'}</details>`;
      }).join("")}</div>` : '<p class="bos">Henüz alan tanımlanmadı.</p>'}</div>`;
  } },

  kilometre_taslari: { ciz: (p) => {
    const l = [...(p.kilometre_taslari || [])].sort((a, b) => (a.tarih ? tarih(a.tarih) : Infinity) - (b.tarih ? tarih(b.tarih) : Infinity));
    return `<div class="kart"><div class="kart-bas"><h2>Kilometre taşları</h2><span>${l.filter((k) => k.durum === "tamamlandi").length}/${l.length}</span></div>
      ${l.length ? `<div class="satirlar">${l.map((k) => `<div class="satir">${k.tarih ? tarihKutusu(k.tarih) : '<div class="tarih"><b>?</b></div>'}
        <div class="govde"><div class="${k.durum === "tamamlandi" ? "ustu-cizili" : ""}">◆ ${esc(k.ad)}</div>
          <div class="meta">${k.asama ? `<span>${esc(((p.asamalar || []).find((a) => a.id === k.asama) || { ad: "" }).ad)}</span>` : ""}</div></div>
        ${k.durum === "tamamlandi" ? '<span class="rozet yesil">Ulaşıldı</span>' : k.durum === "iptal" ? '<span class="rozet">İptal</span>' : k.durum === "kacti" ? '<span class="rozet kirmizi">Kaçtı</span>' : teslimRozeti(k.tarih, k.durum)}
      </div>`).join("")}</div>` : '<p class="bos">Henüz kilometre taşı yok.</p>'}</div>`;
  } },

  geri_sayim: { ciz: (p) => {
    const tas = siradakiTas(p);
    const hedef = tas ? { ad: tas.ad, t: tas.tarih } : p.bitis ? { ad: "Proje hedefi", t: p.bitis } : null;
    if (!hedef) return `<div class="kart"><div class="kart-bas"><h2>Geri sayım</h2></div><p class="bos">Hedef tarih belirlenmedi.</p></div>`;
    const f = gunFarki(hedef.t);
    return `<div class="kart geri-sayim"><div class="kart-bas"><h2>Geri sayım</h2><span>${uzunTarih(hedef.t)}</span></div>
      <div class="gs-sayi ${f < 0 ? "gecti" : ""}"><b>${Math.abs(f)}</b><span>${f < 0 ? "gün geçti" : f === 0 ? "bugün!" : "gün kaldı"}</span></div>
      <div class="gs-ad">${esc(hedef.ad)}</div>
      ${tas && p.bitis ? `<div class="soluk kucuk">Proje hedefi: ${uzunTarih(p.bitis)} (${gunFarki(p.bitis)} gün)</div>` : ""}</div>`;
  } },

  riskler: { ciz: (p) => {
    const sira = { acik: 0, izleniyor: 1, kapandi: 2 }, etkiSira = { yuksek: 0, orta: 1, dusuk: 2 };
    const l = [...(p.riskler || [])].sort((a, b) => (sira[a.durum] ?? 0) - (sira[b.durum] ?? 0) || (etkiSira[a.etki] ?? 1) - (etkiSira[b.etki] ?? 1));
    return `<div class="kart"><div class="kart-bas"><h2>Riskler</h2><span>${l.filter((r) => r.durum !== "kapandi").length} açık</span></div>
      ${l.length ? `<div class="satirlar">${l.map((r) => `<div class="satir ${r.durum === "kapandi" ? "soluk-satir" : ""}"><span class="dikkat-ikon">${ikon("kalkan")}</span>
        <div class="govde"><div>${esc(r.metin)}</div>
          <div class="meta"><span class="rozet ${(ETKI[r.etki] || ["", ""])[1]}">${(ETKI[r.etki] || ["Etki ?"])[0]}</span>
            <span>${{ acik: "Açık", izleniyor: "İzleniyor", kapandi: "Kapandı" }[r.durum] || esc(r.durum)}</span>
            ${r.sorumlu ? `<span>${esc(kisi(r.sorumlu).ad)}</span>` : ""}</div>
          ${r.onlem ? `<div class="soluk kucuk">Önlem: ${esc(r.onlem)}</div>` : ""}</div></div>`).join("")}</div>` : '<p class="bos">Kayıtlı risk yok.</p>'}</div>`;
  } },

  kararlar: { ciz: (p) => `<div class="kart"><div class="kart-bas"><h2>Kararlar</h2><span>${(p.kararlar || []).length} karar</span></div>
    ${(p.kararlar || []).length ? `<div class="satirlar">${p.kararlar.map((k) => `<div class="satir"><span class="dikkat-ikon">${ikon("karar")}</span>
      <div class="govde"><div>${esc(k.metin)}</div><div class="meta">${k.karar_veren ? `<span>${esc(kisi(k.karar_veren).ad)}</span>` : ""}${k.tarih ? `<span>${kisaTarih(k.tarih)}</span>` : ""}${k.kaynak ? `<span>mesaj #${esc(k.kaynak)}</span>` : ""}</div></div></div>`).join("")}</div>`
      : '<p class="bos">Kayıtlı karar yok.</p>'}</div>` },

  metrikler: { ciz: (p) => `<div class="kart"><div class="kart-bas"><h2>Metrikler</h2><span>Hedefe göre</span></div>
    ${(p.metrikler || []).length ? `<div class="metrikler">${p.metrikler.map((m) => {
      const sayisal = typeof m.deger === "number" && typeof m.hedef === "number" && m.hedef > 0;
      const y = sayisal ? Math.min(100, Math.round((100 * m.deger) / m.hedef)) : null;
      return `<div class="metrik"><span>${esc(m.ad)}</span><b>${esc(typeof m.deger === "number" ? m.deger.toLocaleString("tr-TR") : m.deger ?? "—")}${m.birim ? ` <small>${esc(m.birim)}</small>` : ""}</b>
        ${m.hedef != null ? `<small>hedef ${esc(typeof m.hedef === "number" ? m.hedef.toLocaleString("tr-TR") : m.hedef)}${m.birim ? " " + esc(m.birim) : ""}</small>` : ""}${y != null ? ilerlemeHucresi(y) : ""}</div>`;
    }).join("")}</div>` : '<p class="bos">Henüz metrik yok.</p>'}</div>` },

  dosyalar: { ciz: (p) => `<div class="kart"><div class="kart-bas"><h2>Dosyalar</h2><span>Gruba paylaşılanlar</span></div>
    ${(p.dosyalar || []).length ? `<div class="satirlar">${p.dosyalar.map((d) => `<div class="satir dosya"><span class="dosya-ikon">${ikon("dosya")}</span><div class="govde">
      <div>${d.link ? `<a href="${esc(d.link)}" target="_blank" rel="noopener">${esc(d.ad)}</a>` : esc(d.ad)}</div>
      <div class="meta"><span>${esc(kisi(d.ekleyen).ad)}</span><span>${kisaTarih(d.tarih)}</span></div></div></div>`).join("")}</div>`
      : '<p class="bos">Henüz dosya paylaşılmadı.</p>'}</div>` },

  hareketler: { ciz: (p) => {
    const kayit = (V.degisiklikler || []).filter((k) => k.proje === p.id).slice(0, 8);
    const akis = (V.akis || []).filter((a) => a.proje === p.id).slice(0, 6);
    return `<div class="kart"><div class="kart-bas"><h2>Hareketler</h2><span>Gruptan otomatik</span></div>${notlar(akis)}</div>
      <div class="kart"><div class="kart-bas"><h2>Kayıt izi</h2><span>Bu bilgi nereden geldi</span></div>${kayitSatirlari(kayit)}</div>`;
  } },
};

function projeSayfasi(id) {
  const p = projeBul(id);
  if (!p) return `<div class="kart"><p class="bos">Proje bulunamadı. <a href="#/">Panoya dön</a></p></div>`;
  const y = ilerleme(p);
  const [durumAd, renk] = projeDurumu[p.durum] || [p.durum, ""];
  const as = mevcutAsama(p);
  const gorevler = projeGorevleri(p);
  const s = saglik(p);

  const bas = `<div class="proje-bas">
    <div class="kart">
      <div class="etiketler"><span class="rozet ${renk}">${esc(durumAd)}</span><span class="rozet">${esc(sablonOf(p).ad)}</span>${oncelikRozeti(p.oncelik)}
        ${(p.etiketler || []).map((e) => `<span class="rozet">#${esc(e)}</span>`).join("")}</div>
      <h2>${amblem(p)}${esc(p.ad)}</h2>
      <p>${esc(p.aciklama)}</p>
      ${p.hedef ? `<p class="hedef">${ikon("bayrak")}<span><b>Başarı ölçütü:</b> ${esc(p.hedef)}</span></p>` : ""}
      <div class="meta" style="font-size:13px;gap:6px 18px">
        <span>Sorumlu: <b style="color:var(--yazi)">${esc(kisi(p.sorumlu).ad)}</b></span>
        ${p.baslangic ? `<span>Başlangıç: ${uzunTarih(p.baslangic)}</span>` : ""}
        <span>${gorevler.length} görev · ${gorevler.filter(acikMi).length} açık</span>
      </div>
      <div>${saglikIsigi(s, true)}${s.elle && p.saglik.guncelleyen ? ` <span class="soluk kucuk">· ${esc(kisi(p.saglik.guncelleyen).ad)} belirledi</span>` : ""}</div>
    </div>
    <div class="kart kpi vurgulu" style="display:block">
      <div class="etiket">İlerleme <small style="display:inline">· ${ILERLEME_ACIKLAMA[ilerlemeTuru(p)] || ""}</small></div>
      <div class="buyuk-yuzde">%${y}</div>
      <div class="cubuk" style="margin-top:12px;background:rgba(255,255,255,.15);box-shadow:none"><i style="width:${y}%;background:#fff"></i></div>
      <div class="kunye">
        <div><span>Şu anki aşama</span><b>${as ? esc(as.ad) : (p.asamalar || []).length ? "Tamamlandı" : "—"}</b></div>
        <div><span>Hedef tarih</span><b>${p.bitis ? uzunTarih(p.bitis) : "Belirlenmedi"}</b></div>
        <div><span>Ekip</span><div class="avatarlar">${ekipOf(p).map((k) => avatar(k)).join("")}</div></div>
      </div>
    </div>
  </div>`;

  // Bölümler şablondaki sırayla çizilir; dar olanlar ikişer ikişer yan yana dizilir.
  let govde = "", dar = [];
  const darlariBosalt = () => { if (dar.length) govde += `<div class="izgara iki">${dar.join("")}</div>`; dar = []; };
  for (const ad of bilesenleri(p)) {
    const b = BILESEN[ad];
    if (!b) continue;
    if (b.genis) { darlariBosalt(); govde += b.ciz(p); }
    else dar.push(b.ciz(p));
  }
  darlariBosalt();
  return bas + govde;
}

function gorevlerSayfasi() {
  const ara = aramaMetni.toLocaleLowerCase("tr-TR");
  const tum = tumGorevler()
    .filter((g) => gorevFiltre.kisi === "hepsi" || g.sorumlu === gorevFiltre.kisi || (g.altgorevler || []).some((a) => a.sorumlu === gorevFiltre.kisi))
    .filter((g) => !ara || (g.baslik + " " + (g.proje ? g.proje.ad : "") + " " + (g.alan || "")).toLocaleLowerCase("tr-TR").includes(ara));
  const sekmeler = [
    ["acik", "Açık", tum.filter(acikMi)],
    ["devam", "Süren", tum.filter((g) => g.durum === "devam")],
    ["geciken", "Geciken", tum.filter(gecikmisMi)],
    ["engel", "Bekleyen / engelli", tum.filter((g) => ["bekliyor", "engellendi"].includes(g.durum))],
    ["tamamlandi", "Tamamlanan", tum.filter((g) => g.durum === "tamamlandi")],
    ["hepsi", "Hepsi", tum],
  ];
  const [, sekmeAdi, liste] = sekmeler.find((s) => s[0] === gorevFiltre.sekme) || sekmeler[0];
  const kisiler = V.kisiler.filter((k) => tumGorevler().some((g) => g.sorumlu === k.id || (g.altgorevler || []).some((a) => a.sorumlu === k.id)));

  return `<div class="arac">
    <select class="secim" id="kisiSecim"><option value="hepsi">Bütün ekip</option>
      ${kisiler.map((k) => `<option value="${esc(k.id)}" ${gorevFiltre.kisi === k.id ? "selected" : ""}>${esc(k.ad)}</option>`).join("")}</select>
    <div class="sekmeler">${sekmeler.map(([k, ad, l]) => `<button data-sekme="${k}" class="${gorevFiltre.sekme === k ? "secili" : ""}">${ad} (${l.length})</button>`).join("")}</div>
  </div>
  <div class="kart"><div class="kart-bas"><h2>${sekmeAdi} görevler (${liste.length})</h2>${aramaMetni ? `<span>“${esc(aramaMetni)}” araması</span>` : ""}</div>
    ${liste.length ? `<div class="tablo-sar"><table>
      <thead><tr><th></th><th>Görev</th><th>Proje</th><th>Sorumlu</th><th>Teslim</th><th>Durum</th></tr></thead>
      <tbody>${[...liste].sort(tarihSirasi).map((g) => {
        const alt = g.altgorevler || [];
        return `<tr>
        <td style="width:28px"><span class="kutu ${g.durum}">${g.durum === "tamamlandi" ? ikon("tik") : ""}</span></td>
        <td style="white-space:normal;min-width:200px;font-weight:600"><span class="${g.durum === "tamamlandi" ? "ustu-cizili" : ""}">${esc(g.baslik)}</span>
          ${oncelikRozeti(g.oncelik)}${alt.length ? `<div class="soluk kucuk" style="font-weight:400">${alt.filter((a) => a.durum === "tamamlandi").length}/${alt.length} alt görev</div>` : ""}</td>
        <td>${g.proje ? `<a class="proje-hucre" style="font-weight:500" href="#/proje/${esc(g.proje.id)}">${amblem(g.proje)}${esc(g.proje.ad)}</a>` : '<span class="soluk">Ufak iş</span>'}</td>
        <td><div class="kisi-hucre" style="font-weight:500">${avatar(g.sorumlu)}${esc(kisi(g.sorumlu).ad)}</div></td>
        <td>${teslimRozeti(g.bitis, g.durum)}</td>
        <td>${durumRozeti(g.durum)}</td></tr>`;
      }).join("")}</tbody></table></div>`
      : '<p class="bos">Bu filtrede görev yok.</p>'}
  </div>`;
}

function takvimSatiri(o) {
  let govde, sag = "";
  if (o.tur === "gorev") {
    govde = `<div>${esc(o.g.baslik)}</div><div class="meta">${avatar(o.g.sorumlu)}<span>${esc(kisi(o.g.sorumlu).ad)}</span><span>${o.g.proje ? esc(o.g.proje.ad) : "Ufak iş"}</span></div>`;
    sag = teslimRozeti(o.g.bitis, o.g.durum);
  } else if (o.tur === "hatirlatma") {
    govde = `<div>${esc(o.h.metin)}</div><div class="meta">${ikon("zil")}<span>Hatırlatma · ${saatMetni(o.h.zaman)}</span></div>`;
  } else if (o.tur === "surec") {
    const p = o.s.proje && projeBul(o.s.proje);
    govde = `<div>↻ ${esc(o.s.ad)}</div><div class="meta">${o.s.sorumlu ? `${avatar(o.s.sorumlu)}<span>${esc(kisi(o.s.sorumlu).ad)}</span>` : ""}<span>${SIKLIK[o.s.siklik] || "Süreç"}</span>${p ? `<a href="#/proje/${esc(p.id)}">${esc(p.ad)}</a>` : ""}</div>`;
    sag = surecKacti(o.s) ? '<span class="rozet kirmizi">Kaçırıldı</span>' : '<a class="rozet vurgu" href="#/surecler">Süreç</a>';
  } else if (o.tur === "tas") {
    govde = `<div>◆ ${esc(o.k.ad)}</div><div class="meta"><a href="#/proje/${esc(o.p.id)}">${esc(o.p.ad)}</a><span>Kilometre taşı</span></div>`;
    sag = '<span class="rozet vurgu">Kilometre taşı</span>';
  } else {
    govde = `<div><a href="#/proje/${esc(o.p.id)}">${esc(o.p.ad)}</a></div><div class="meta">${ikon("bayrak")}<span>Proje hedef tarihi</span></div>`;
    sag = '<span class="rozet vurgu">Hedef</span>';
  }
  return `<div class="satir">${tarihKutusu(o.t)}<div class="govde">${govde}</div>${sag}</div>`;
}

function takvimSayfasi() {
  const olaylar = [
    ...tumGorevler().filter((g) => g.bitis && acikMi(g)).map((g) => ({ t: g.bitis, tur: "gorev", g })),
    ...yaklasanHatirlatmalar().map((h) => ({ t: h.zaman, tur: "hatirlatma", h })),
    ...V.projeler.filter(projeAcikMi).flatMap((p) => (p.kilometre_taslari || []).filter((k) => tasAcikMi(k) && k.tarih).map((k) => ({ t: k.tarih, tur: "tas", k, p }))),
    ...V.projeler.filter((p) => p.bitis && projeAcikMi(p)).map((p) => ({ t: p.bitis, tur: "proje", p })),
    ...surecler().filter((s) => surecAktif(s) && s.sonraki).map((s) => ({ t: s.sonraki, tur: "surec", s })),
  ].sort((a, b) => tarih(a.t) - tarih(b.t));

  const aylar = new Map();
  for (const o of olaylar) {
    const ay = tarih(o.t).toLocaleDateString("tr-TR", { month: "long", year: "numeric" });
    if (!aylar.has(ay)) aylar.set(ay, []);
    aylar.get(ay).push(o);
  }
  if (!aylar.size) return '<div class="kart"><div class="bos-alan"><h2>Takvim boş</h2><p>Grupta bir teslim tarihi ya da toplantı konuşulduğunda burada görünecek.</p></div></div>';
  return [...aylar].map(([ay, liste]) => `<div class="kart"><div class="kart-bas"><h2 style="text-transform:capitalize">${esc(ay)}</h2><span>${liste.length} kayıt</span></div>
    <div class="satirlar">${liste.map(takvimSatiri).join("")}</div></div>`).join("");
}

function ekipSayfasi() {
  const tum = tumGorevler();
  if (!V.kisiler.length) return '<div class="kart"><p class="bos">Henüz kimse yok.</p></div>';
  const enCok = Math.max(1, ...V.kisiler.map((k) => tum.filter((g) => g.sorumlu === k.id && acikMi(g)).length));
  return `<div class="kart"><div class="kart-bas"><h2>Ekip (${V.kisiler.length})</h2><span>Kimin üzerinde ne var</span></div>
    <div class="tablo-sar"><table>
      <thead><tr><th>Kişi</th><th>Açık</th><th>Süren</th><th>Tamamlanan</th><th>Geciken</th><th>Alt görev</th><th>Sıradaki iş</th><th>İş yükü</th></tr></thead>
      <tbody>${V.kisiler.map((k) => {
        const benim = tum.filter((g) => g.sorumlu === k.id);
        const acik = benim.filter(acikMi).sort(tarihSirasi);
        const gec = benim.filter(gecikmisMi).length;
        const alt = tum.flatMap((g) => g.altgorevler || []).filter((a) => a.sorumlu === k.id && acikMi(a)).length;
        return `<tr>
          <td><div class="kisi-hucre">${avatar(k.id)}<div>${esc(k.ad)}<div class="soluk kucuk" style="font-weight:400">${esc(k.rol || "Ekip üyesi")}</div></div></div></td>
          <td>${acik.length}</td><td>${benim.filter((g) => g.durum === "devam").length}</td>
          <td>${benim.length - acik.length}</td>
          <td>${gec ? `<span class="rozet kirmizi">${gec}</span>` : "0"}</td>
          <td>${alt}</td>
          <td style="white-space:normal;min-width:160px">${acik[0] ? `${esc(acik[0].baslik)}<div class="soluk kucuk">${acik[0].bitis ? kisaTarih(acik[0].bitis) : "Tarih yok"}</div>` : '<span class="soluk">—</span>'}</td>
          <td><div class="ilerleme-hucre"><div class="cubuk"><i style="width:${Math.round(100 * acik.length / enCok)}%"></i></div></div></td></tr>`;
      }).join("")}</tbody></table></div></div>`;
}

function surecSayfasi() {
  const l = [...surecler()].sort((a, b) => surecAktif(b) - surecAktif(a) || (a.sonraki ? tarih(a.sonraki) : Infinity) - (b.sonraki ? tarih(b.sonraki) : Infinity));
  if (!l.length) return `<div class="kart"><div class="bos-alan"><h2>Henüz süreç yok</h2>
    <p>Tekrarlayan işleri Köle'ye söyleyin: “Köle, her pazartesi haftalık raporu Elif hazırlasın.” Köle süreci kaydeder, yapıldıkça işaretler; kaçırılanlar burada ve Panoda görünür.</p></div></div>`;
  const kacan = l.filter(surecKacti).length;
  return `<div class="kart"><div class="kart-bas"><h2>Süreçler (${l.length})</h2><span>${kacan ? `${kacan} süreç kaçırıldı` : "kaçırılan yok"}</span></div>
    <div class="tablo-sar"><table>
      <thead><tr><th>Süreç</th><th>Sıklık</th><th>Sorumlu</th><th>Son yapılış</th><th>Sıradaki</th><th>Durum</th></tr></thead>
      <tbody>${l.map((s) => {
        const p = s.proje && projeBul(s.proje);
        const gecmis = (s.gecmis || []).slice(0, 6);
        return `<tr>
          <td style="white-space:normal;min-width:200px"><b>${esc(s.ad)}</b>${s.aciklama ? `<div class="soluk kucuk">${esc(s.aciklama)}</div>` : ""}
            ${p ? `<a class="rozet vurgu" href="#/proje/${esc(p.id)}">${esc(p.ad)}</a>` : ""}
            ${gecmis.length ? `<div class="surec-gecmis" title="Son yapılışlar">${gecmis.map((g) => `<i title="${esc(`${kisaTarih(g.tarih)}${g.kisi ? " · " + kisi(g.kisi).ad : ""}${g.not ? " · " + g.not : ""}`)}"></i>`).join("")}</div>` : ""}</td>
          <td>${esc(SIKLIK[s.siklik] || s.siklik || "—")}${s.gun ? `<div class="soluk kucuk">${esc(s.gun)}</div>` : ""}</td>
          <td>${s.sorumlu ? `<div class="kisi-hucre" style="font-weight:500">${avatar(s.sorumlu)}${esc(kisi(s.sorumlu).ad)}</div>` : '<span class="soluk">Sahipsiz</span>'}</td>
          <td>${s.son ? kisaTarih(s.son) : '<span class="soluk">—</span>'}</td>
          <td>${surecAktif(s) && s.sonraki ? teslimRozeti(s.sonraki, "") : '<span class="soluk">—</span>'}</td>
          <td>${!surecAktif(s) ? '<span class="rozet">Durduruldu</span>' : surecKacti(s) ? '<span class="rozet kirmizi">Kaçırıldı</span>' : '<span class="rozet yesil">Düzenli</span>'}</td></tr>`;
      }).join("")}</tbody></table></div></div>`;
}

function kayitSayfasi() {
  const liste = V.degisiklikler || [];
  return `<div class="kart"><div class="kart-bas"><h2>Kayıt izi (${liste.length})</h2><span>En yeni üstte · Telegram mesaj numarasıyla</span></div>
    ${liste.length ? kayitSatirlari(liste.slice(0, 150)) : '<p class="bos">Henüz kayıt yok. Köle bundan sonra yaptığı her değişikliği buraya yazar.</p>'}</div>
    <div class="kart"><div class="kart-bas"><h2>Grup hareketleri</h2><span>Konuşmalardan</span></div>${notlar((V.akis || []).slice(0, 30))}</div>`;
}

/* ---------- Kabuk: menü ve yönlendirme ---------- */

function menuCiz(sayfa, projeId) {
  const acikSayi = tumGorevler().filter(acikMi).length;
  const ogeler = [["genel", "#/", "pano", "Pano"], ["gorevler", "#/gorevler", "liste", "Görevler", acikSayi],
    ["takvim", "#/takvim", "takvim", "Takvim"], ["ekip", "#/ekip", "kisiler", "Ekip"], ["surecler", "#/surecler", "saat", "Süreçler", surecler().filter(surecKacti).length], ["kayit", "#/kayit", "grafik", "Kayıt izi"]];
  $("#menu").innerHTML = ogeler.map(([k, href, ik, ad, sayi]) =>
    `<a class="menu-ogesi ${sayfa === k ? "aktif" : ""}" href="${href}">${ikon(ik)}${ad}${sayi ? `<span class="sayac">${sayi}</span>` : ""}</a>`).join("");
  $("#menuProjeler").innerHTML = V.projeler.map((p) =>
    `<a class="menu-proje ${projeId === p.id ? "aktif" : ""}" href="#/proje/${esc(p.id)}">${amblem(p, "rozetim")}<span>${esc(p.ad)}</span><i class="menu-isik ${saglik(p).d}"></i></a>`).join("")
    || '<div class="menu-proje" style="opacity:.6">Henüz proje yok</div>';
}

function ciz() {
  const yol = location.hash.replace(/^#\/?/, "").split("/");
  const sayfa = yol[0] || "genel";
  if (sayfa === "proje") {
    const p = V.projeler.find((x) => x.id === decodeURIComponent(yol[1] || ""));
    $("#sayfaBaslik").textContent = p ? p.ad : "Proje";
    $("#sayfaAlt").textContent = p ? `${(projeDurumu[p.durum] || [p.durum])[0]} · ${sablonOf(p).ad}` : "";
    $("#icerik").innerHTML = projeSayfasi(decodeURIComponent(yol[1] || ""));
    menuCiz("", p && p.id);
  } else {
    const s = SAYFALAR[sayfa] || SAYFALAR.genel;
    $("#sayfaBaslik").textContent = s.baslik;
    $("#sayfaAlt").textContent = s.alt();
    $("#icerik").innerHTML = s.ciz();
    menuCiz(SAYFALAR[sayfa] ? sayfa : "genel");
  }
  document.body.classList.remove("menu-acik");
}

document.addEventListener("click", (e) => {
  const sekme = e.target.closest("[data-sekme]");
  if (sekme) { gorevFiltre.sekme = sekme.dataset.sekme; ciz(); return; }
  const satir = e.target.closest("tr[data-git]");
  if (satir && !e.target.closest("a")) location.hash = satir.dataset.git;
});
document.addEventListener("change", (e) => {
  if (e.target.id === "kisiSecim") { gorevFiltre.kisi = e.target.value; ciz(); }
});
$("#arama").addEventListener("input", (e) => {
  aramaMetni = e.target.value.trim();
  if (!location.hash.startsWith("#/gorevler")) { gorevFiltre.sekme = "hepsi"; location.hash = "#/gorevler"; } else ciz();
});
$("#menuAc").addEventListener("click", () => document.body.classList.add("menu-acik"));
$("#ortu").addEventListener("click", () => document.body.classList.remove("menu-acik"));
window.addEventListener("hashchange", () => { ciz(); window.scrollTo(0, 0); });

/* ---------- Karşılama ekranı ---------- */

function karsilamaGoster() {
  const giris = $("#giris");
  let videoyuKapat = () => {};
  giris.hidden = false;
  document.body.classList.add("giris-acik");
  const acik = tumGorevler().filter(acikMi).length;
  $("#girisOzet").innerHTML = V.projeler.length || acik
    ? `<span>${V.projeler.filter((p) => p.durum !== "tamamlandi").length} süren proje</span><span>${acik} açık görev</span><span>${V.kisiler.length} kişi</span>` : "";

  // Açılış: dört logo köşelerden gelip ortada birleşir, sonra kart belirir.
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const sov = document.createElement("div");
    sov.id = "logoAcilis";
    sov.setAttribute("aria-hidden", "true");
    sov.innerHTML = '<span class="halka"></span>' + ["5993", "12414", "12415", "12416"]
      .map((t, i) => `<span class="karo k${i + 1}"><img src="logo/${t}.png" alt=""></span>`).join("");
    document.body.append(sov);
    document.body.classList.add("acilis-suruyor");
    requestAnimationFrame(() => requestAnimationFrame(() => sov.classList.add("basla")));
    setTimeout(() => document.body.classList.add("acilis-bitti"), 1500);
    setTimeout(() => { sov.remove(); document.body.classList.remove("acilis-suruyor"); }, 2300);

    // Arka plan videosu: sessiz, kontrolsüz, döngüde.
    let oynatici = null;
    window.onYouTubeIframeAPIReady = () => {
      oynatici = new YT.Player("ytOynatici", {
        videoId: VIDEO.id, host: "https://www.youtube-nocookie.com",
        playerVars: { autoplay: 1, mute: 1, controls: 0, playsinline: 1, rel: 0, modestbranding: 1, iv_load_policy: 3, disablekb: 1, fs: 0, start: VIDEO.bas },
        events: {
          onReady: (e) => { e.target.mute(); e.target.playVideo(); },
          onStateChange: (e) => {
            if (e.data === 1) $("#girisVideo").classList.add("oynuyor");
            if (e.data === 0) { e.target.seekTo(VIDEO.bas, true); e.target.playVideo(); }
          },
        },
      });
    };
    const dongu = setInterval(() => {
      try { if (oynatici && oynatici.getCurrentTime && oynatici.getCurrentTime() >= VIDEO.son) oynatici.seekTo(VIDEO.bas, true); } catch (x) { /* sessiz */ }
    }, 250);
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    document.head.append(s);
    videoyuKapat = () => { clearInterval(dongu); try { oynatici && oynatici.destroy(); } catch (x) { /* sessiz */ } };
  }

  $("#girisDugme").addEventListener("click", () => {
    try { sessionStorage.setItem("giris-goruldu", "1"); } catch (x) { /* gizli sekme */ }
    document.body.classList.remove("giris-acik");
    giris.classList.add("kapaniyor");
    setTimeout(() => { giris.hidden = true; videoyuKapat(); }, 500);
  });
}

function karsilamaGosterilsinMi() {
  if (new URLSearchParams(location.search).has("giris")) return true;
  try { return !sessionStorage.getItem("giris-goruldu"); } catch (x) { return true; }
}

/* ---------- Başlat ---------- */

const kaynak = new URLSearchParams(location.search).has("ornek") ? "ornek.json" : "veri.json";
fetch(kaynak + "?v=" + Date.now())
  .then((r) => r.json())
  .then((v) => {
    V = v;
    $("#yanAlt").innerHTML = `<b><i></i>Canlı</b>Güncellendi ${goreli(v.guncelleme)}<br>Veriler Telegram grubundan gelir.`;
    ciz();
    if (karsilamaGosterilsinMi()) karsilamaGoster();
  })
  .catch(() => { $("#icerik").innerHTML = '<div class="kart"><p class="bos">Veriler yüklenemedi. Sayfayı yenilemeyi deneyin.</p></div>'; });
