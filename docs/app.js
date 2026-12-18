// SA Proje Merkezi: veri.json dosyasını okuyup portal sayfalarını çizer.
// Veri giriş yapılmaz; veri.json'u Telegram botu günceller.
// Tasarımı örnek verilerle görmek için adresin sonuna ?ornek ekleyin.

const durumAdi = { yapilacak: "Yapılacak", devam: "Devam ediyor", tamamlandi: "Tamamlandı", bekliyor: "Sırada" };
const projeDurumu = { aktif: ["Aktif", "mavi"], beklemede: ["Beklemede", "amber"], tamamlandi: ["Tamamlandı", "yesil"] };
const PROJE_RENKLERI = ["#2f4bff", "#d9480f", "#0b8a6a", "#9c36b5", "#c2255c", "#1971c2", "#e67700", "#5f3dc4"];

let V = null;
let gorevFiltre = "hepsi";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ---------- İkonlar ---------- */
const IKON = {
  geri: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  tik: '<path d="M20 6 9 17l-5-5"/>',
  ok: '<path d="m6 9 6 6 6-6"/>',
  takvim: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  zil: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  dosya: '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><path d="M14 2v6h6"/>',
  bayrak: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7"/>',
  nabiz: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  kisiler: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  saat: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  sohbet: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
};
const ikon = (ad) => `<svg class="ikon" viewBox="0 0 24 24" aria-hidden="true">${IKON[ad]}</svg>`;

/* ---------- Tarih yardımcıları ---------- */
function bugun() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
function tarih(s) { return s ? new Date(s.length <= 10 ? s + "T00:00:00" : s) : null; }
function gunFarki(s) { const t = tarih(s); t.setHours(0, 0, 0, 0); return Math.round((t - bugun()) / 86400000); }
function kisaTarih(s) { return tarih(s).toLocaleDateString("tr-TR", { day: "numeric", month: "short" }); }
function uzunTarih(s) { return tarih(s).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" }); }
function saatli(s) { return tarih(s).toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); }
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
  const sinif = f < 0 ? "gecti" : f === 0 ? "bugun" : "";
  return `<div class="tarih ${sinif}"><b>${d.getDate()}</b><span>${d.toLocaleDateString("tr-TR", { month: "short" })}</span></div>`;
}

/* ---------- Veri yardımcıları ---------- */
function kisi(id) { return V.kisiler.find((k) => k.id === id) || { ad: id || "Sahipsiz", renk: "#a8a497" }; }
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

function teslimRozeti(s, durum) {
  if (!s) return "";
  if (durum === "tamamlandi") return `<span>${kisaTarih(s)}</span>`;
  const f = gunFarki(s);
  if (f < 0) return `<span class="rozet kirmizi">${-f} gün gecikti</span>`;
  if (f === 0) return `<span class="rozet amber">Bugün</span>`;
  if (f === 1) return `<span class="rozet amber">Yarın</span>`;
  if (f <= 3) return `<span class="rozet amber">${f} gün kaldı</span>`;
  return `<span style="display:inline-flex;gap:5px;align-items:center">${ikon("takvim")} ${kisaTarih(s)}</span>`;
}

// Projelerdeki görevler ve proje dışındaki ufak işler tek listede.
function tumGorevler() {
  const liste = [];
  for (const p of V.projeler) for (const a of p.asamalar || []) for (const g of a.gorevler || []) liste.push({ ...g, proje: p, asama: a });
  for (const g of V.isler || []) liste.push({ ...g, proje: null });
  return liste;
}
const tarihSirasi = (a, b) => (a.bitis ? tarih(a.bitis) : Infinity) - (b.bitis ? tarih(b.bitis) : Infinity);

function ilerleme(p) {
  const gorevler = (p.asamalar || []).flatMap((a) => a.gorevler || []);
  if (gorevler.length) return Math.round((100 * gorevler.filter((g) => g.durum === "tamamlandi").length) / gorevler.length);
  const asamalar = p.asamalar || [];
  return asamalar.length ? Math.round((100 * asamalar.filter((a) => a.durum === "tamamlandi").length) / asamalar.length) : 0;
}
function asamaIlerleme(a) {
  const g = a.gorevler || [];
  if (a.durum === "tamamlandi") return 100;
  return g.length ? Math.round((100 * g.filter((x) => x.durum === "tamamlandi").length) / g.length) : 0;
}
function ekipOf(p) {
  const ids = new Set([p.sorumlu]);
  (p.asamalar || []).forEach((a) => (a.gorevler || []).forEach((g) => ids.add(g.sorumlu)));
  return [...ids].filter(Boolean);
}
function mevcutAsama(p) {
  const as = p.asamalar || [];
  return as.find((a) => a.durum === "devam") || as.find((a) => a.durum !== "tamamlandi") || null;
}
function adimlar(p) {
  return `<div class="adimlar">${(p.asamalar || []).map((a) =>
    `<i class="${a.durum}" style="--y:${Math.max(asamaIlerleme(a), 12)}%" title="${esc(a.ad)}"></i>`).join("")}</div>`;
}

function gorevSatiri(g, projeGoster) {
  const alt = (g.altgorevler || []).length
    ? `<ul class="alt-gorevler">${g.altgorevler.map((a) => `<li class="${a.durum}">${esc(a.baslik)}</li>`).join("")}</ul>` : "";
  const proje = projeGoster && g.proje ? `<a href="#/proje/${g.proje.id}">${esc(g.proje.ad)}</a>` : projeGoster ? "<span>Ufak iş</span>" : "";
  return `<div class="gorev ${g.durum}">
    <span class="kutu ${g.durum}">${g.durum === "tamamlandi" ? ikon("tik") : ""}</span>
    <div class="govde">
      <div class="gorev-baslik">${esc(g.baslik)}</div>
      <div class="meta">${avatar(g.sorumlu)}<span>${esc(kisi(g.sorumlu).ad)}</span>${teslimRozeti(g.bitis, g.durum)}${proje}</div>
      ${alt}
    </div>
  </div>`;
}

function akisListesi(akis) {
  if (!akis.length) return '<p class="bos">Henüz hareket yok.</p>';
  return `<ul class="akis">${akis.map((a) => `<li>${avatar(a.kisi)}<div class="govde">
    <strong>${esc(kisi(a.kisi).ad)}</strong> ${esc(a.metin)}
    <div class="soluk kucuk">${goreli(a.zaman)}</div></div></li>`).join("")}</ul>`;
}

function yaklasanHatirlatmalar() {
  return (V.hatirlatmalar || []).filter((h) => tarih(h.zaman) >= bugun()).sort((a, b) => tarih(a.zaman) - tarih(b.zaman));
}

/* ---------- Sayfalar ---------- */

function genelBakis() {
  const gorevler = tumGorevler();
  const acik = gorevler.filter((g) => g.durum !== "tamamlandi");
  const buHafta = acik.filter((g) => g.bitis && gunFarki(g.bitis) >= 0 && gunFarki(g.bitis) <= 7);
  const geciken = acik.filter((g) => g.bitis && gunFarki(g.bitis) < 0);
  const suren = V.projeler.filter((p) => p.durum !== "tamamlandi");
  const yaklasan = acik.filter((g) => g.bitis).sort(tarihSirasi).slice(0, 5);
  const hatirlatma = yaklasanHatirlatmalar().slice(0, 4);
  const sirali = [...V.projeler].sort((a, b) => (a.durum === "tamamlandi") - (b.durum === "tamamlandi"));
  const bugunMetin = bugun().toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long" });

  let giris;
  if (!V.projeler.length && !acik.length) giris = "Grupta konuşulan projeler, görevler ve tarihler burada kendiliğinden belirecek.";
  else giris = `Şu an ${suren.length} süren proje ve ${acik.length} açık görev var.` +
    (buHafta.length ? ` Bu hafta ${buHafta.length} teslim bekleniyor.` : "") +
    (geciken.length ? ` ${geciken.length} iş gecikmiş durumda.` : " Geciken iş yok.");

  const bos = `<div class="bos-buyuk">
      <h3>Vitrin hazır, sıra ilk projede.</h3>
      <p>Bu sayfayı kimse elle doldurmuyor. Telegram grubunda konuştukça asistan konuşmaları takip eder ve her şeyi buraya işler.</p>
      <div class="nasil">
        <div><b>1</b><strong>Konuşun</strong><span>“Bahar şenliğini nisan sonunda yapalım, afişi Mert hazırlasın.”</span></div>
        <div><b>2</b><strong>Asistan yakalar</strong><span>Projeyi, aşamaları, sorumluları ve tarihleri ayıklar.</span></div>
        <div><b>3</b><strong>Burada görün</strong><span>Birkaç dakika içinde proje, yol haritası ve görevler belirir.</span></div>
      </div>
    </div>`;

  return `
  <section class="karsilama">
    <div>
      <div class="ust-baslik">${esc(bugunMetin)}</div>
      <h1 class="dev">Ekibin tüm işleri, <em>tek bakışta.</em></h1>
      <p class="giris">${esc(giris)}</p>
    </div>
    <div class="sayilar">
      <div class="sayi"><b>${suren.length}</b><span>Süren proje</span></div>
      <div class="sayi"><b>${acik.length}</b><span>Açık görev</span></div>
      <div class="sayi"><b>${buHafta.length}</b><span>Bu hafta teslim</span></div>
      <div class="sayi ${geciken.length ? "uyari" : ""}"><b>${geciken.length}</b><span>Geciken</span></div>
    </div>
  </section>
  <div class="duzen">
    <section>
      <div class="bolum-baslik"><h2>Projeler</h2>${V.projeler.length ? `<span>${V.projeler.length} proje</span>` : ""}</div>
      ${V.projeler.length ? `<div class="projeler">${sirali.map(projeKarti).join("")}</div>` : bos}
    </section>
    <aside class="yan">
      <div class="panel"><h3>${ikon("saat")} Yaklaşan teslimler</h3>
        ${yaklasan.length ? `<ul class="ajanda">${yaklasan.map((g) => `<li>${tarihKutusu(g.bitis)}<div class="govde">
          <div>${esc(g.baslik)}</div><div class="meta">${avatar(g.sorumlu)}<span>${esc(kisi(g.sorumlu).ad)}</span></div></div></li>`).join("")}</ul>`
          : '<p class="bos">Yaklaşan teslim yok.</p>'}
      </div>
      <div class="panel"><h3>${ikon("zil")} Hatırlatmalar</h3>
        ${hatirlatma.length ? `<ul class="ajanda">${hatirlatma.map((h) => `<li>${tarihKutusu(h.zaman)}<div class="govde">
          <div>${esc(h.metin)}</div><div class="soluk kucuk">${tarih(h.zaman).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}</div></div></li>`).join("")}</ul>`
          : '<p class="bos">Yaklaşan hatırlatma yok.</p>'}
      </div>
      <div class="panel"><h3>${ikon("nabiz")} Son hareketler</h3>${akisListesi(V.akis.slice(0, 6))}</div>
    </aside>
  </div>`;
}

function projeKarti(p) {
  const y = ilerleme(p);
  const [durumAd, renk] = projeDurumu[p.durum] || ["", ""];
  const asama = mevcutAsama(p);
  return `<a class="proje ${p.durum === "tamamlandi" ? "bitti" : ""}" href="#/proje/${p.id}" style="--renk:${projeRengi(p)}">
    <div class="proje-ust"><span class="monogram">${esc(p.ad[0])}</span><span class="rozet ${renk}">${durumAd}</span></div>
    <div><h3>${esc(p.ad)}</h3></div>
    <p>${esc(p.aciklama)}</p>
    <div class="proje-alt">
      <div>
        <div class="asama-etiket"><b>${asama ? esc(asama.ad) : "Tamamlandı"}</b><span class="soluk">%${y}</span></div>
        <div style="margin-top:8px">${adimlar(p)}</div>
      </div>
      <div class="proje-satir">
        <div class="avatarlar">${ekipOf(p).slice(0, 5).map((k) => avatar(k)).join("")}</div>
        ${p.bitis ? `<span style="display:inline-flex;gap:6px;align-items:center">${ikon("bayrak")} ${kisaTarih(p.bitis)}</span>` : ""}
      </div>
    </div>
  </a>`;
}

function projeSayfasi(id) {
  const p = V.projeler.find((p) => p.id === id);
  if (!p) return `<a class="geri" href="#/">${ikon("geri")} Genel bakış</a><p class="bos">Proje bulunamadı.</p>`;
  const y = ilerleme(p);
  const renkKodu = projeRengi(p);
  const [durumAd, renk] = projeDurumu[p.durum] || ["", ""];
  const asamalar = (p.asamalar || []).map((a, n) => {
    const g = a.gorevler || [];
    const biten = g.filter((x) => x.durum === "tamamlandi").length;
    return `<div class="asama ${a.durum}" style="--renk:${renkKodu}">
      <div class="asama-no">${a.durum === "tamamlandi" ? `<svg class="ikon" viewBox="0 0 24 24">${IKON.tik}</svg>` : n + 1}</div>
      <details class="asama-kart" ${a.durum === "devam" ? "open" : ""}>
        <summary>
          <div><h3>${esc(a.ad)}</h3><div class="meta" style="margin-top:6px">
            <span class="rozet ${a.durum === "tamamlandi" ? "yesil" : a.durum === "devam" ? "mavi" : ""}">${durumAdi[a.durum]}</span>
            ${g.length ? `<span>${biten}/${g.length} görev</span>` : ""}${a.bitis ? `<span>${kisaTarih(a.bitis)}</span>` : ""}</div></div>
          ${g.length ? ikon("ok").replace('class="ikon"', 'class="ikon ok"') : ""}
        </summary>
        ${g.length ? `<div class="asama-gorevler">${g.map((x) => gorevSatiri(x, false)).join("")}</div>` : ""}
      </details>
    </div>`;
  }).join("");
  const akis = V.akis.filter((a) => a.proje === p.id);

  return `<a class="geri" href="#/">${ikon("geri")} Genel bakış</a>
  <section class="proje-kahraman" style="--renk:${renkKodu}">
    <div>
      <div class="etiketler"><span class="rozet ${renk}">${durumAd}</span><span class="rozet sade">${p.tur === "buyuk" ? "Büyük proje" : "Küçük çalışma"}</span>
        ${(p.etiketler || []).map((e) => `<span class="rozet sade">#${esc(e)}</span>`).join("")}</div>
      <h1 class="buyuk">${esc(p.ad)}</h1>
      <p>${esc(p.aciklama)}</p>
    </div>
    <div class="kunye">
      <div class="genis"><span>İlerleme</span><div style="display:flex;justify-content:space-between;align-items:baseline">
        <span class="yuzde">%${y}</span><span class="soluk kucuk">${mevcutAsama(p) ? esc(mevcutAsama(p).ad) : "Tamamlandı"}</span></div>
        <div class="cubuk"><i style="width:${y}%"></i></div></div>
      <div><span>Sorumlu</span><b>${avatar(p.sorumlu)} ${esc(kisi(p.sorumlu).ad)}</b></div>
      <div><span>Hedef</span><b>${p.bitis ? uzunTarih(p.bitis) : "Belirlenmedi"}</b></div>
    </div>
  </section>
  <div class="duzen">
    <section>
      <div class="bolum-baslik"><h2>Yol haritası</h2><span>${(p.asamalar || []).length} aşama</span></div>
      <div class="yol">${asamalar || '<p class="bos">Henüz aşama yok.</p>'}</div>
    </section>
    <aside class="yan">
      <div class="panel"><h3>${ikon("kisiler")} Ekip</h3>
        ${ekipOf(p).map((k) => `<div class="kisi-satir">${avatar(k)}<div>${esc(kisi(k).ad)}<div class="soluk kucuk">${esc(kisi(k).rol || "")}</div></div></div>`).join("")}</div>
      <div class="panel"><h3>${ikon("dosya")} Dosyalar</h3>
        ${(p.dosyalar || []).map((d) => `<div class="dosya"><span class="dosya-ikon">${ikon("dosya")}</span><div style="min-width:0">
          <div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${d.link ? `<a href="${esc(d.link)}" target="_blank" rel="noopener">${esc(d.ad)}</a>` : esc(d.ad)}</div>
          <div class="soluk kucuk">${esc(kisi(d.ekleyen).ad)} · ${kisaTarih(d.tarih)}</div></div></div>`).join("") || '<p class="bos">Henüz dosya paylaşılmadı.</p>'}
      </div>
      <div class="panel"><h3>${ikon("nabiz")} Proje hareketleri</h3>${akisListesi(akis)}</div>
    </aside>
  </div>`;
}

function gorevlerSayfasi() {
  const tum = tumGorevler().filter((g) => gorevFiltre === "hepsi" || g.sorumlu === gorevFiltre);
  const sutun = (durum) => {
    const l = tum.filter((g) => g.durum === durum).sort(tarihSirasi);
    return `<div class="sutun"><div class="sutun-bas">${durumAdi[durum]} <span>${l.length}</span></div>
      ${l.map((g) => `<div class="pano-kart" style="--renk:${g.proje ? projeRengi(g.proje) : "var(--soluk)"}">
        <div class="proje-adi"><i></i>${g.proje ? `<a href="#/proje/${g.proje.id}">${esc(g.proje.ad)}</a>` : "Ufak iş"}</div>
        <div class="gorev-baslik">${esc(g.baslik)}</div>
        <div class="meta">${avatar(g.sorumlu)}${teslimRozeti(g.bitis, g.durum)}</div>
      </div>`).join("") || '<p class="bos kucuk" style="padding:4px 6px">Boş</p>'}
    </div>`;
  };
  const kisiler = V.kisiler.filter((k) => tumGorevler().some((g) => g.sorumlu === k.id));
  return `<div class="sayfa-bas"><div><div class="ust-baslik">Görevler</div><h1 class="buyuk" style="margin-top:10px">Kim, neyi, ne zamana?</h1>
    <p>Projelerdeki görevler ve tek seferlik ufak işler bir arada.</p></div></div>
  ${kisiler.length ? `<div class="filtre">
    <button data-kisi="hepsi" class="metin ${gorevFiltre === "hepsi" ? "secili" : ""}">Herkes</button>
    ${kisiler.map((k) => `<button data-kisi="${esc(k.id)}" class="${gorevFiltre === k.id ? "secili" : ""}">${avatar(k.id)}${esc(k.ad)}</button>`).join("")}
  </div>` : ""}
  <div class="pano">${sutun("yapilacak")}${sutun("devam")}${sutun("tamamlandi")}</div>`;
}

function takvimSayfasi() {
  const olaylar = [
    ...tumGorevler().filter((g) => g.bitis && g.durum !== "tamamlandi").map((g) => ({ t: g.bitis, tur: "gorev", g })),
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
    let govde;
    if (o.tur === "gorev") govde = `<div>${esc(o.g.baslik)}</div><div class="meta">${avatar(o.g.sorumlu)}<span>${esc(kisi(o.g.sorumlu).ad)}</span>
      <span>${o.g.proje ? esc(o.g.proje.ad) : "Ufak iş"}</span>${teslimRozeti(o.g.bitis, o.g.durum)}</div>`;
    else if (o.tur === "hatirlatma") govde = `<div>${esc(o.h.metin)}</div><div class="meta"><span class="tur-ikon">${ikon("zil")} Hatırlatma · ${tarih(o.h.zaman).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}</span></div>`;
    else govde = `<div><a href="#/proje/${o.p.id}">${esc(o.p.ad)}</a></div><div class="meta"><span class="tur-ikon">${ikon("bayrak")} Proje hedef tarihi</span></div>`;
    return `<li>${tarihKutusu(o.t)}<div class="govde">${govde}</div></li>`;
  };
  return `<div class="sayfa-bas"><div><div class="ust-baslik">Takvim</div><h1 class="buyuk" style="margin-top:10px">Önümüzdeki günler</h1>
    <p>Teslim tarihleri, hatırlatmalar ve proje hedefleri.</p></div></div>
    ${[...aylar].map(([ay, liste]) => `<section class="ay"><h2>${esc(ay)}</h2><div class="panel"><ul class="ajanda">${liste.map(satir).join("")}</ul></div></section>`).join("")
      || '<div class="bos-buyuk"><h3>Takvim boş.</h3><p>Grupta bir tarih ya da toplantı konuşulduğunda burada görünecek.</p></div>'}`;
}

function ekipSayfasi() {
  const tum = tumGorevler();
  return `<div class="sayfa-bas"><div><div class="ust-baslik">Ekip</div><h1 class="buyuk" style="margin-top:10px">Kimin üzerinde ne var</h1>
    <p>Grupta yazan herkes burada otomatik olarak yer alır.</p></div></div>
  <div class="ekip">${V.kisiler.map((k) => {
    const acik = tum.filter((g) => g.sorumlu === k.id && g.durum !== "tamamlandi").sort(tarihSirasi);
    const biten = tum.filter((g) => g.sorumlu === k.id && g.durum === "tamamlandi").length;
    const gec = acik.filter((g) => g.bitis && gunFarki(g.bitis) < 0).length;
    return `<div class="kisi">
      <div class="kisi-ust">${avatar(k.id, "b")}<div><h3>${esc(k.ad)}</h3><div class="soluk kucuk">${esc(k.rol || "Ekip üyesi")}</div></div></div>
      <div class="yuk"><div><b>${acik.length}</b>açık</div><div><b>${biten}</b>tamamlandı</div>${gec ? `<div style="color:var(--kirmizi)"><b style="color:inherit">${gec}</b>gecikmiş</div>` : ""}</div>
      ${acik.slice(0, 4).map((g) => gorevSatiri(g, true)).join("") || '<p class="bos">Üzerinde açık iş yok.</p>'}
    </div>`;
  }).join("") || '<p class="bos">Henüz kimse yok.</p>'}</div>`;
}

/* ---------- Yönlendirme ---------- */

function ciz() {
  const yol = location.hash.replace(/^#\/?/, "").split("/");
  const sayfa = yol[0] || "genel";
  document.querySelectorAll(".menu a").forEach((a) => a.classList.toggle("aktif", a.dataset.sayfa === (sayfa === "proje" ? "genel" : sayfa)));
  const sayfalar = { proje: () => projeSayfasi(decodeURIComponent(yol[1] || "")), gorevler: gorevlerSayfasi, takvim: takvimSayfasi, ekip: ekipSayfasi };
  $("#icerik").innerHTML = (sayfalar[sayfa] || genelBakis)();
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-kisi]");
  if (b) { gorevFiltre = b.dataset.kisi; ciz(); }
});
window.addEventListener("hashchange", () => { ciz(); window.scrollTo(0, 0); });

const kaynak = new URLSearchParams(location.search).has("ornek") ? "ornek.json" : "veri.json";
fetch(kaynak + "?v=" + Date.now())
  .then((r) => r.json())
  .then((v) => {
    V = v;
    $("#canli span").textContent = "Güncellendi " + goreli(v.guncelleme);
    $("#alt").innerHTML = `<span>SA Proje Merkezi · Veriler Telegram grubundan otomatik aktarılır</span><span>Son güncelleme ${saatli(v.guncelleme)}</span>`;
    ciz();
  })
  .catch(() => { $("#icerik").innerHTML = '<p class="bos">Veriler yüklenemedi. Sayfayı yenilemeyi deneyin.</p>'; });
