// SA Proje Merkezi: veri.json dosyasını okuyup portal sayfalarını çizer.
// Veri giriş yapılmaz; veri.json'u Telegram botu günceller.
// Tasarımı örnek verilerle görmek için adresin sonuna ?ornek ekleyin.

const durumAdi = { yapilacak: "Yapılacak", devam: "Devam ediyor", tamamlandi: "Tamamlandı", bekliyor: "Sırada" };
const projeDurumu = { aktif: ["Aktif", "vurgu"], beklemede: ["Beklemede", "amber"], tamamlandi: ["Tamamlandı", "yesil"] };
const PROJE_RENKLERI = ["#1e4466", "#0f7a72", "#c0563f", "#2f6fdb", "#a07a2c", "#4b5d70", "#0e7490", "#8a4b5c"];
const VIDEO = { id: "6WbqxaOQFDo", bas: 6, son: 69.5 }; // baştaki logo ve sondaki kapanış kartı atlanır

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
  return `<span class="rozet ${{ tamamlandi: "yesil", devam: "amber", yapilacak: "" }[d] ?? ""}">${durumAdi[d] || d}</span>`;
}

// Projelerdeki görevler ve proje dışındaki ufak işler tek listede.
function tumGorevler() {
  const liste = [];
  for (const p of V.projeler) for (const a of p.asamalar || []) for (const g of a.gorevler || []) liste.push({ ...g, proje: p, asama: a });
  for (const g of V.isler || []) liste.push({ ...g, proje: null });
  return liste;
}
const tarihSirasi = (a, b) => (a.bitis ? tarih(a.bitis) : Infinity) - (b.bitis ? tarih(b.bitis) : Infinity);
const acikMi = (g) => g.durum !== "tamamlandi";
const gecikmisMi = (g) => acikMi(g) && g.bitis && gunFarki(g.bitis) < 0;

function ilerleme(p) {
  const gorevler = (p.asamalar || []).flatMap((a) => a.gorevler || []);
  if (gorevler.length) return Math.round((100 * gorevler.filter((g) => g.durum === "tamamlandi").length) / gorevler.length);
  const asamalar = p.asamalar || [];
  return asamalar.length ? Math.round((100 * asamalar.filter((a) => a.durum === "tamamlandi").length) / asamalar.length) : 0;
}
function asamaIlerleme(a) {
  if (a.durum === "tamamlandi") return 100;
  const g = a.gorevler || [];
  return g.length ? Math.round((100 * g.filter((x) => x.durum === "tamamlandi").length) / g.length) : 0;
}
function ilerlemeHucresi(y) { return `<div class="ilerleme-hucre"><div class="cubuk"><i style="width:${y}%"></i></div><small>%${y}</small></div>`; }
function ekipOf(p) {
  const ids = new Set([p.sorumlu]);
  (p.asamalar || []).forEach((a) => (a.gorevler || []).forEach((g) => ids.add(g.sorumlu)));
  return [...ids].filter(Boolean);
}
function mevcutAsama(p) {
  const as = p.asamalar || [];
  return as.find((a) => a.durum === "devam") || as.find((a) => a.durum !== "tamamlandi") || null;
}
function yaklasanHatirlatmalar() {
  return (V.hatirlatmalar || []).filter((h) => tarih(h.zaman) >= bugun()).sort((a, b) => tarih(a.zaman) - tarih(b.zaman));
}

function notlar(akis) {
  if (!akis.length) return '<p class="bos">Henüz hareket yok.</p>';
  return `<div class="satirlar">${akis.map((a) => {
    const p = a.proje && V.projeler.find((x) => x.id === a.proje);
    return `<div class="not"><div class="not-bas"><strong>${esc(kisi(a.kisi).ad)}</strong>
      ${p ? `<a class="rozet vurgu" href="#/proje/${p.id}">${esc(p.ad)}</a>` : ""}<span>${saatli(a.zaman)}</span></div>
      <div>${esc(kisi(a.kisi).ad.split(" ")[0])} ${esc(a.metin)}.</div></div>`;
  }).join("")}</div>`;
}

/* ---------- Sayfalar ---------- */

const SAYFALAR = {
  genel: { baslik: "Genel Bakış", alt: () => `Ekibin tüm projeleri · ${bugun().toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long" })}`, ciz: genelBakis },
  gorevler: { baslik: "Görevler", alt: () => "Projelerdeki görevler ve tek seferlik ufak işler", ciz: gorevlerSayfasi },
  takvim: { baslik: "Takvim", alt: () => "Teslim tarihleri, hatırlatmalar ve proje hedefleri", ciz: takvimSayfasi },
  ekip: { baslik: "Ekip", alt: () => "Grupta yazan herkes burada otomatik yer alır", ciz: ekipSayfasi },
};

function genelBakis() {
  const gorevler = tumGorevler();
  const acik = gorevler.filter(acikMi);
  const buHafta = acik.filter((g) => g.bitis && gunFarki(g.bitis) >= 0 && gunFarki(g.bitis) <= 7);
  const geciken = gorevler.filter(gecikmisMi);
  const suren = V.projeler.filter((p) => p.durum !== "tamamlandi");
  const biten = gorevler.length - acik.length;
  const yaklasan = acik.filter((g) => g.bitis).sort(tarihSirasi).slice(0, 5);
  const hatirlatma = yaklasanHatirlatmalar().slice(0, 5);
  const sirali = [...V.projeler].sort((a, b) => (a.durum === "tamamlandi") - (b.durum === "tamamlandi"));

  const kpiler = `<div class="kpiler">
    <div class="kart kpi"><span class="kpi-ikon">${ikon("klasor")}</span><div><div class="etiket">Süren proje</div><b>${suren.length}</b><small>${V.projeler.length - suren.length} proje tamamlandı</small></div></div>
    <div class="kart kpi vurgulu"><span class="kpi-ikon">${ikon("liste")}</span><div><div class="etiket">Açık görev</div><b>${acik.length}</b><small>${biten} görev tamamlandı${gorevler.length ? ` · %${Math.round(100 * biten / gorevler.length)}` : ""}</small></div></div>
    <div class="kart kpi"><span class="kpi-ikon">${ikon("saat")}</span><div><div class="etiket">Bu hafta teslim</div><b>${buHafta.length}</b><small>önümüzdeki 7 gün</small></div></div>
    <div class="kart kpi ${geciken.length ? "uyari" : ""}"><span class="kpi-ikon">${ikon("uyari")}</span><div><div class="etiket">Geciken görev</div><b>${geciken.length}</b><small>${geciken.length ? "takip gerekiyor" : "her şey yolunda"}</small></div></div>
  </div>`;

  const projeTablosu = V.projeler.length ? `<div class="tablo-sar"><table>
    <thead><tr><th>Proje</th><th>Aşama</th><th>Görev</th><th>Açık</th><th>Ekip</th><th>Hedef</th><th>İlerleme</th></tr></thead>
    <tbody>${sirali.map((p) => {
      const g = (p.asamalar || []).flatMap((a) => a.gorevler || []);
      const as = mevcutAsama(p);
      return `<tr class="tik" data-git="#/proje/${p.id}">
        <td><div class="proje-hucre">${amblem(p)}<div>${esc(p.ad)}<div class="soluk kucuk" style="font-weight:400">${(projeDurumu[p.durum] || [""])[0]}</div></div></div></td>
        <td>${as ? esc(as.ad) : '<span class="rozet yesil">Tamamlandı</span>'}</td>
        <td>${g.length}</td><td>${g.filter(acikMi).length}</td>
        <td><div class="avatarlar">${ekipOf(p).slice(0, 4).map((k) => avatar(k)).join("")}</div></td>
        <td>${p.bitis ? kisaTarih(p.bitis) : "—"}</td>
        <td>${ilerlemeHucresi(ilerleme(p))}</td></tr>`;
    }).join("")}</tbody></table></div>`
    : `<div class="bos-alan"><h2>Henüz proje yok</h2>
        <p>Bu sayfayı kimse elle doldurmuyor. Telegram grubunda konuştukça asistan konuşmaları takip eder ve her şeyi buraya işler.</p>
        <div class="adimlar">
          <div><b>1</b><strong>Konuşun</strong><span>“Bahar şenliğini nisan sonunda yapalım, afişi Mert hazırlasın.”</span></div>
          <div><b>2</b><strong>Asistan yakalar</strong><span>Projeyi, aşamaları, sorumluları ve tarihleri ayıklar.</span></div>
          <div><b>3</b><strong>Burada görün</strong><span>Birkaç dakika içinde proje, yol haritası ve görevler belirir.</span></div>
        </div></div>`;

  return `${kpiler}
  <div class="kart"><div class="kart-bas"><h2>Projeler</h2><span>İlerleme görev tamamlanma oranıdır</span></div>${projeTablosu}</div>
  <div class="izgara iki">
    <div class="kart"><div class="kart-bas"><h2>Yaklaşan teslimler</h2><a href="#/gorevler">Tüm görevler</a></div>
      ${yaklasan.length ? `<div class="satirlar">${yaklasan.map((g) => `<div class="satir">${tarihKutusu(g.bitis)}<div class="govde">
        <div>${esc(g.baslik)}</div><div class="meta">${avatar(g.sorumlu)}<span>${esc(kisi(g.sorumlu).ad)}</span><span>${g.proje ? esc(g.proje.ad) : "Ufak iş"}</span></div></div>
        ${teslimRozeti(g.bitis, g.durum)}</div>`).join("")}</div>` : '<p class="bos">Yaklaşan teslim yok.</p>'}
    </div>
    <div class="kart"><div class="kart-bas"><h2>Hatırlatmalar</h2><a href="#/takvim">Takvim</a></div>
      ${hatirlatma.length ? `<div class="satirlar">${hatirlatma.map((h) => `<div class="satir">${tarihKutusu(h.zaman)}<div class="govde">
        <div>${esc(h.metin)}</div><div class="meta"><span>${saatMetni(h.zaman)}</span>${h.kisi ? `<span>${esc(kisi(h.kisi).ad)}</span>` : ""}</div></div></div>`).join("")}</div>`
        : '<p class="bos">Yaklaşan hatırlatma yok.</p>'}
    </div>
  </div>
  <div class="kart"><div class="kart-bas"><h2>Son hareketler</h2><span>Gruptan otomatik · en yeni üstte</span></div>${notlar(V.akis.slice(0, 8))}</div>`;
}

function projeSayfasi(id) {
  const p = V.projeler.find((p) => p.id === id);
  if (!p) return `<div class="kart"><p class="bos">Proje bulunamadı. <a href="#/">Genel bakışa dön</a></p></div>`;
  const y = ilerleme(p);
  const [durumAd, renk] = projeDurumu[p.durum] || ["", ""];
  const as = mevcutAsama(p);
  const gorevler = (p.asamalar || []).flatMap((a) => a.gorevler || []);

  const yol = (p.asamalar || []).map((a, n) => {
    const g = a.gorevler || [];
    const biten = g.filter((x) => x.durum === "tamamlandi").length;
    return `<details class="asama ${a.durum}" ${a.durum === "devam" ? "open" : ""}>
      <summary>
        <span class="asama-no">${a.durum === "tamamlandi" ? ikon("tik") : n + 1}</span>
        <div><h3>${esc(a.ad)}</h3><div class="meta">${durumRozeti(a.durum === "bekliyor" ? "bekliyor" : a.durum)}
          ${g.length ? `<span>${biten}/${g.length} görev</span>` : "<span>Henüz görev yok</span>"}${a.bitis ? `<span>${kisaTarih(a.bitis)}</span>` : ""}</div></div>
        ${ilerlemeHucresi(asamaIlerleme(a))}
        ${ikon("ok", "ok")}
      </summary>
      ${g.length ? `<div class="asama-gorevler">${g.map((x) => `<div class="gorev">
        <span class="kutu ${x.durum}">${x.durum === "tamamlandi" ? ikon("tik") : ""}</span>
        <div class="govde"><div class="${x.durum === "tamamlandi" ? "ustu-cizili" : ""}">${esc(x.baslik)}</div>
          <div class="meta">${avatar(x.sorumlu)}<span>${esc(kisi(x.sorumlu).ad)}</span>${teslimRozeti(x.bitis, x.durum)}</div>
          ${(x.altgorevler || []).length ? `<ul class="alt-gorevler">${x.altgorevler.map((a) => `<li class="${a.durum}">${esc(a.baslik)}</li>`).join("")}</ul>` : ""}
        </div></div>`).join("")}</div>` : ""}
    </details>`;
  }).join("");

  return `<div class="proje-bas">
    <div class="kart">
      <div class="etiketler"><span class="rozet ${renk}">${durumAd}</span><span class="rozet">${p.tur === "buyuk" ? "Büyük proje" : "Küçük çalışma"}</span>
        ${(p.etiketler || []).map((e) => `<span class="rozet">#${esc(e)}</span>`).join("")}</div>
      <h2>${amblem(p)}${esc(p.ad)}</h2>
      <p>${esc(p.aciklama)}</p>
      <div class="meta" style="font-size:13px;gap:6px 18px">
        <span>Sorumlu: <b style="color:var(--yazi)">${esc(kisi(p.sorumlu).ad)}</b></span>
        ${p.baslangic ? `<span>Başlangıç: ${uzunTarih(p.baslangic)}</span>` : ""}
        <span>${gorevler.length} görev · ${gorevler.filter(acikMi).length} açık</span>
      </div>
    </div>
    <div class="kart kpi vurgulu" style="display:block">
      <div class="etiket">İlerleme</div>
      <div class="buyuk-yuzde">%${y}</div>
      <div class="cubuk" style="margin-top:12px;background:rgba(255,255,255,.15);box-shadow:none"><i style="width:${y}%;background:#fff"></i></div>
      <div class="kunye">
        <div><span>Şu anki aşama</span><b>${as ? esc(as.ad) : "Tamamlandı"}</b></div>
        <div><span>Hedef tarih</span><b>${p.bitis ? uzunTarih(p.bitis) : "Belirlenmedi"}</b></div>
        <div><span>Ekip</span><div class="avatarlar">${ekipOf(p).map((k) => avatar(k)).join("")}</div></div>
      </div>
    </div>
  </div>
  <div class="kart"><div class="kart-bas"><h2>Yol haritası</h2><span>${(p.asamalar || []).length} aşama</span></div>
    <div class="yol">${yol || '<p class="bos">Henüz aşama yok.</p>'}</div></div>
  <div class="izgara iki">
    <div class="kart"><div class="kart-bas"><h2>Dosyalar</h2><span>Gruba paylaşılanlar</span></div>
      ${(p.dosyalar || []).length ? `<div class="satirlar">${p.dosyalar.map((d) => `<div class="satir dosya"><span class="dosya-ikon">${ikon("dosya")}</span><div class="govde">
        <div>${d.link ? `<a href="${esc(d.link)}" target="_blank" rel="noopener">${esc(d.ad)}</a>` : esc(d.ad)}</div>
        <div class="meta"><span>${esc(kisi(d.ekleyen).ad)}</span><span>${kisaTarih(d.tarih)}</span></div></div></div>`).join("")}</div>`
        : '<p class="bos">Henüz dosya paylaşılmadı.</p>'}
    </div>
    <div class="kart"><div class="kart-bas"><h2>Proje hareketleri</h2></div>${notlar(V.akis.filter((a) => a.proje === p.id).slice(0, 6))}</div>
  </div>`;
}

function gorevlerSayfasi() {
  const ara = aramaMetni.toLocaleLowerCase("tr-TR");
  const tum = tumGorevler()
    .filter((g) => gorevFiltre.kisi === "hepsi" || g.sorumlu === gorevFiltre.kisi)
    .filter((g) => !ara || (g.baslik + " " + (g.proje ? g.proje.ad : "")).toLocaleLowerCase("tr-TR").includes(ara));
  const sekmeler = [
    ["acik", "Açık", tum.filter(acikMi)],
    ["devam", "Devam eden", tum.filter((g) => g.durum === "devam")],
    ["geciken", "Geciken", tum.filter(gecikmisMi)],
    ["tamamlandi", "Tamamlanan", tum.filter((g) => g.durum === "tamamlandi")],
    ["hepsi", "Hepsi", tum],
  ];
  const [, sekmeAdi, liste] = sekmeler.find((s) => s[0] === gorevFiltre.sekme) || sekmeler[0];
  const kisiler = V.kisiler.filter((k) => tumGorevler().some((g) => g.sorumlu === k.id));

  return `<div class="arac">
    <select class="secim" id="kisiSecim"><option value="hepsi">Bütün ekip</option>
      ${kisiler.map((k) => `<option value="${esc(k.id)}" ${gorevFiltre.kisi === k.id ? "selected" : ""}>${esc(k.ad)}</option>`).join("")}</select>
    <div class="sekmeler">${sekmeler.map(([k, ad, l]) => `<button data-sekme="${k}" class="${gorevFiltre.sekme === k ? "secili" : ""}">${ad} (${l.length})</button>`).join("")}</div>
  </div>
  <div class="kart"><div class="kart-bas"><h2>${sekmeAdi} görevler (${liste.length})</h2>${aramaMetni ? `<span>“${esc(aramaMetni)}” araması</span>` : ""}</div>
    ${liste.length ? `<div class="tablo-sar"><table>
      <thead><tr><th></th><th>Görev</th><th>Proje</th><th>Sorumlu</th><th>Teslim</th><th>Durum</th></tr></thead>
      <tbody>${[...liste].sort(tarihSirasi).map((g) => `<tr>
        <td style="width:28px"><span class="kutu ${g.durum}">${g.durum === "tamamlandi" ? ikon("tik") : ""}</span></td>
        <td style="white-space:normal;min-width:200px;font-weight:600" class="${g.durum === "tamamlandi" ? "ustu-cizili" : ""}">${esc(g.baslik)}</td>
        <td>${g.proje ? `<a class="proje-hucre" style="font-weight:500" href="#/proje/${g.proje.id}">${amblem(g.proje)}${esc(g.proje.ad)}</a>` : '<span class="soluk">Ufak iş</span>'}</td>
        <td><div class="kisi-hucre" style="font-weight:500">${avatar(g.sorumlu)}${esc(kisi(g.sorumlu).ad)}</div></td>
        <td>${teslimRozeti(g.bitis, g.durum)}</td>
        <td>${durumRozeti(g.durum)}</td></tr>`).join("")}</tbody></table></div>`
      : '<p class="bos">Bu filtrede görev yok.</p>'}
  </div>`;
}

function takvimSayfasi() {
  const olaylar = [
    ...tumGorevler().filter((g) => g.bitis && acikMi(g)).map((g) => ({ t: g.bitis, tur: "gorev", g })),
    ...yaklasanHatirlatmalar().map((h) => ({ t: h.zaman, tur: "hatirlatma", h })),
    ...V.projeler.filter((p) => p.bitis && p.durum !== "tamamlandi").map((p) => ({ t: p.bitis, tur: "proje", p })),
  ].sort((a, b) => tarih(a.t) - tarih(b.t));

  const aylar = new Map();
  for (const o of olaylar) {
    const ay = tarih(o.t).toLocaleDateString("tr-TR", { month: "long", year: "numeric" });
    if (!aylar.has(ay)) aylar.set(ay, []);
    aylar.get(ay).push(o);
  }
  const satir = (o) => {
    let govde, sag = "";
    if (o.tur === "gorev") {
      govde = `<div>${esc(o.g.baslik)}</div><div class="meta">${avatar(o.g.sorumlu)}<span>${esc(kisi(o.g.sorumlu).ad)}</span><span>${o.g.proje ? esc(o.g.proje.ad) : "Ufak iş"}</span></div>`;
      sag = teslimRozeti(o.g.bitis, o.g.durum);
    } else if (o.tur === "hatirlatma") {
      govde = `<div>${esc(o.h.metin)}</div><div class="meta">${ikon("zil")}<span>Hatırlatma · ${saatMetni(o.h.zaman)}</span></div>`;
    } else {
      govde = `<div><a href="#/proje/${o.p.id}">${esc(o.p.ad)}</a></div><div class="meta">${ikon("bayrak")}<span>Proje hedef tarihi</span></div>`;
      sag = '<span class="rozet vurgu">Hedef</span>';
    }
    return `<div class="satir">${tarihKutusu(o.t)}<div class="govde">${govde}</div>${sag}</div>`;
  };
  if (!aylar.size) return '<div class="kart"><div class="bos-alan"><h2>Takvim boş</h2><p>Grupta bir teslim tarihi ya da toplantı konuşulduğunda burada görünecek.</p></div></div>';
  return [...aylar].map(([ay, liste]) => `<div class="kart"><div class="kart-bas"><h2 style="text-transform:capitalize">${esc(ay)}</h2><span>${liste.length} kayıt</span></div>
    <div class="satirlar">${liste.map(satir).join("")}</div></div>`).join("");
}

function ekipSayfasi() {
  const tum = tumGorevler();
  if (!V.kisiler.length) return '<div class="kart"><p class="bos">Henüz kimse yok.</p></div>';
  const enCok = Math.max(1, ...V.kisiler.map((k) => tum.filter((g) => g.sorumlu === k.id && acikMi(g)).length));
  return `<div class="kart"><div class="kart-bas"><h2>Ekip (${V.kisiler.length})</h2><span>Kimin üzerinde ne var</span></div>
    <div class="tablo-sar"><table>
      <thead><tr><th>Kişi</th><th>Açık</th><th>Devam eden</th><th>Tamamlanan</th><th>Geciken</th><th>Sıradaki iş</th><th>İş yükü</th></tr></thead>
      <tbody>${V.kisiler.map((k) => {
        const benim = tum.filter((g) => g.sorumlu === k.id);
        const acik = benim.filter(acikMi).sort(tarihSirasi);
        const gec = benim.filter(gecikmisMi).length;
        return `<tr>
          <td><div class="kisi-hucre">${avatar(k.id)}<div>${esc(k.ad)}<div class="soluk kucuk" style="font-weight:400">${esc(k.rol || "Ekip üyesi")}</div></div></div></td>
          <td>${acik.length}</td><td>${benim.filter((g) => g.durum === "devam").length}</td>
          <td>${benim.length - acik.length}</td>
          <td>${gec ? `<span class="rozet kirmizi">${gec}</span>` : "0"}</td>
          <td style="white-space:normal;min-width:160px">${acik[0] ? `${esc(acik[0].baslik)}<div class="soluk kucuk">${acik[0].bitis ? kisaTarih(acik[0].bitis) : "Tarih yok"}</div>` : '<span class="soluk">—</span>'}</td>
          <td><div class="ilerleme-hucre"><div class="cubuk"><i style="width:${Math.round(100 * acik.length / enCok)}%"></i></div></div></td></tr>`;
      }).join("")}</tbody></table></div></div>`;
}

/* ---------- Kabuk: menü ve yönlendirme ---------- */

function menuCiz(sayfa, projeId) {
  const acikSayi = tumGorevler().filter(acikMi).length;
  const ogeler = [["genel", "#/", "pano", "Genel Bakış"], ["gorevler", "#/gorevler", "liste", "Görevler", acikSayi],
    ["takvim", "#/takvim", "takvim", "Takvim"], ["ekip", "#/ekip", "kisiler", "Ekip"]];
  $("#menu").innerHTML = ogeler.map(([k, href, ik, ad, sayi]) =>
    `<a class="menu-ogesi ${sayfa === k ? "aktif" : ""}" href="${href}">${ikon(ik)}${ad}${sayi ? `<span class="sayac">${sayi}</span>` : ""}</a>`).join("");
  $("#menuProjeler").innerHTML = V.projeler.map((p) =>
    `<a class="menu-proje ${projeId === p.id ? "aktif" : ""}" href="#/proje/${p.id}">${amblem(p, "rozetim")}<span>${esc(p.ad)}</span></a>`).join("")
    || '<div class="menu-proje" style="opacity:.6">Henüz proje yok</div>';
}

function ciz() {
  const yol = location.hash.replace(/^#\/?/, "").split("/");
  const sayfa = yol[0] || "genel";
  if (sayfa === "proje") {
    const p = V.projeler.find((x) => x.id === decodeURIComponent(yol[1] || ""));
    $("#sayfaBaslik").textContent = p ? p.ad : "Proje";
    $("#sayfaAlt").textContent = p ? `${(projeDurumu[p.durum] || [""])[0]} · ${p.tur === "buyuk" ? "Büyük proje" : "Küçük çalışma"}` : "";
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
