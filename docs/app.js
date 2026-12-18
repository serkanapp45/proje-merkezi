// SA Proje Merkezi: veri.json dosyasını okuyup portal sayfalarını çizer.
// Veri giriş yapılmaz; veri.json'u Telegram botu günceller.

const durumAdi = { yapilacak: "Yapılacak", devam: "Devam ediyor", tamamlandi: "Tamamlandı", bekliyor: "Bekliyor" };
const projeDurumu = {
  aktif: ["Aktif", "mavi"], beklemede: ["Beklemede", "turuncu"], tamamlandi: ["Tamamlandı", "yesil"],
};

let V = null;
let gorevFiltre = "hepsi";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function bugun() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
function tarih(s) { return s ? new Date(s.length <= 10 ? s + "T00:00:00" : s) : null; }
function gunFarki(s) { return Math.round((tarih(s) - bugun()) / 86400000); }
function kisaTarih(s) { return tarih(s).toLocaleDateString("tr-TR", { day: "numeric", month: "short" }); }
function uzunTarih(s) { return tarih(s).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" }); }
function saatli(s) {
  return tarih(s).toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function kisi(id) { return V.kisiler.find((k) => k.id === id) || { ad: id || "?", renk: "#98a1b3" }; }
function basHarf(ad) { return ad.split(" ").map((p) => p[0]).slice(0, 2).join("").toLocaleUpperCase("tr-TR"); }
function avatar(id) {
  const k = kisi(id);
  return `<span class="avatar" style="background:${k.renk}" title="${esc(k.ad)}">${esc(basHarf(k.ad))}</span>`;
}

// Teslim tarihi rozeti: geciken kırmızı, 3 gün içinde turuncu.
function teslimRozeti(s, durum) {
  if (!s) return "";
  if (durum === "tamamlandi") return `<span class="rozet gri">${kisaTarih(s)}</span>`;
  const f = gunFarki(s);
  if (f < 0) return `<span class="rozet kirmizi">${-f} gün gecikti</span>`;
  if (f === 0) return `<span class="rozet turuncu">Bugün</span>`;
  if (f <= 3) return `<span class="rozet turuncu">${f} gün kaldı</span>`;
  return `<span class="rozet gri">${kisaTarih(s)}</span>`;
}

// Tüm görevleri tek listede toplar; proje dışındaki ufak işler de dahil.
function tumGorevler() {
  const liste = [];
  for (const p of V.projeler) {
    for (const a of p.asamalar || []) {
      for (const g of a.gorevler || []) liste.push({ ...g, proje: p, asama: a });
    }
  }
  for (const g of V.isler || []) liste.push({ ...g, proje: null });
  return liste;
}

function ilerleme(p) {
  const gorevler = (p.asamalar || []).flatMap((a) => a.gorevler || []);
  if (gorevler.length) return Math.round((100 * gorevler.filter((g) => g.durum === "tamamlandi").length) / gorevler.length);
  const asamalar = p.asamalar || [];
  return asamalar.length ? Math.round((100 * asamalar.filter((a) => a.durum === "tamamlandi").length) / asamalar.length) : 0;
}
function ilerlemeCubugu(yuzde) {
  return `<div class="ilerleme ${yuzde === 100 ? "tamam" : ""}"><span style="width:${yuzde}%"></span></div>`;
}
function ekipOf(p) {
  const ids = new Set([p.sorumlu]);
  (p.asamalar || []).forEach((a) => (a.gorevler || []).forEach((g) => ids.add(g.sorumlu)));
  return [...ids].filter(Boolean);
}
function mevcutAsama(p) {
  const a = (p.asamalar || []).find((a) => a.durum === "devam") || (p.asamalar || []).find((a) => a.durum !== "tamamlandi");
  return a ? a.ad : "Tüm aşamalar tamamlandı";
}

function gorevSatiri(g, projeGoster) {
  const alt = (g.altgorevler || []).length
    ? `<ul class="alt-gorevler">${g.altgorevler.map((a) => `<li class="${a.durum}">${a.durum === "tamamlandi" ? "✓" : "○"} ${esc(a.baslik)}</li>`).join("")}</ul>`
    : "";
  const proje = projeGoster && g.proje ? `<a href="#/proje/${g.proje.id}">${esc(g.proje.ad)}</a>` : "";
  return `<div class="gorev ${g.durum}">
    <span class="kutu ${g.durum}">${g.durum === "tamamlandi" ? "✓" : ""}</span>
    <div class="govde">
      <div class="gorev-baslik">${esc(g.baslik)}</div>
      <div class="meta">${avatar(g.sorumlu)} ${esc(kisi(g.sorumlu).ad)} ${teslimRozeti(g.bitis, g.durum)} ${proje}</div>
      ${alt}
    </div>
  </div>`;
}

/* ---------- Sayfalar ---------- */

function genelBakis() {
  const gorevler = tumGorevler();
  const acik = gorevler.filter((g) => g.durum !== "tamamlandi");
  const buHafta = acik.filter((g) => g.bitis && gunFarki(g.bitis) >= 0 && gunFarki(g.bitis) <= 7);
  const geciken = acik.filter((g) => g.bitis && gunFarki(g.bitis) < 0);
  const aktif = V.projeler.filter((p) => p.durum !== "tamamlandi");

  const yaklasan = acik.filter((g) => g.bitis).sort((a, b) => tarih(a.bitis) - tarih(b.bitis)).slice(0, 6);
  const hatirlatma = (V.hatirlatmalar || []).filter((h) => gunFarki(h.zaman.slice(0, 10)) >= 0)
    .sort((a, b) => tarih(a.zaman) - tarih(b.zaman)).slice(0, 4);

  return `
  <div class="baslik-satiri">
    <div><h1>Genel Bakış</h1><p>${bugun().toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p></div>
  </div>
  <div class="izgara istatistik">
    <div class="kart"><div class="sayi">${aktif.length}</div><div class="etiket">Süren proje</div></div>
    <div class="kart"><div class="sayi">${acik.length}</div><div class="etiket">Açık görev</div></div>
    <div class="kart"><div class="sayi">${buHafta.length}</div><div class="etiket">Bu hafta teslim</div></div>
    <div class="kart"><div class="sayi" style="color:${geciken.length ? "var(--kirmizi)" : "inherit"}">${geciken.length}</div><div class="etiket">Geciken görev</div></div>
  </div>
  <div class="iki-sutun">
    <section>
      <h2>Projeler</h2>
      <div class="izgara projeler">${V.projeler.map(projeKarti).join("") || '<p class="bos">Henüz proje yok. Telegram grubunda bir proje konuşulduğunda burada görünecek.</p>'}</div>
    </section>
    <aside class="yan">
      <div class="kart"><h2>Yaklaşan teslimler</h2>
        ${yaklasan.length ? yaklasan.map((g) => gorevSatiri(g, true)).join("") : '<p class="bos">Yaklaşan teslim yok.</p>'}
      </div>
      <div class="kart"><h2>Hatırlatmalar</h2>
        <ul class="liste">${hatirlatma.map((h) => `<li>🔔<div class="govde"><div>${esc(h.metin)}</div><div class="soluk kucuk">${saatli(h.zaman)}</div></div></li>`).join("") || '<p class="bos">Hatırlatma yok.</p>'}</ul>
      </div>
      <div class="kart"><h2>Son hareketler</h2>${akisListesi(V.akis.slice(0, 6))}</div>
    </aside>
  </div>`;
}

function projeKarti(p) {
  const y = ilerleme(p);
  const [durumAd, renk] = projeDurumu[p.durum] || ["", "gri"];
  return `<a class="kart proje-kart" href="#/proje/${p.id}">
    <div class="rozetler"><span class="rozet ${renk}">${durumAd}</span><span class="rozet gri">${p.tur === "buyuk" ? "Büyük proje" : "Küçük çalışma"}</span></div>
    <h3>${esc(p.ad)}</h3>
    <p>${esc(p.aciklama)}</p>
    <div><div class="ilerleme-metin"><span>${esc(mevcutAsama(p))}</span><span>%${y}</span></div>${ilerlemeCubugu(y)}</div>
    <div class="alt-bilgi"><div class="avatarlar">${ekipOf(p).map(avatar).join("")}</div>${p.bitis ? `<span class="soluk kucuk">${kisaTarih(p.bitis)}</span>` : ""}</div>
  </a>`;
}

function akisListesi(akis) {
  if (!akis.length) return '<p class="bos">Henüz hareket yok.</p>';
  return `<ul class="liste">${akis.map((a) => `<li>${avatar(a.kisi)}<div class="govde">
    <div><strong>${esc(kisi(a.kisi).ad)}</strong> ${esc(a.metin)}</div>
    <div class="soluk kucuk">${saatli(a.zaman)}</div></div></li>`).join("")}</ul>`;
}

function projeSayfasi(id) {
  const p = V.projeler.find((p) => p.id === id);
  if (!p) return `<a class="geri" href="#/">← Genel bakış</a><p class="bos">Proje bulunamadı.</p>`;
  const y = ilerleme(p);
  const [durumAd, renk] = projeDurumu[p.durum] || ["", "gri"];
  const asamalar = (p.asamalar || []).map((a) => {
    const g = a.gorevler || [];
    const biten = g.filter((x) => x.durum === "tamamlandi").length;
    return `<details class="asama ${a.durum}" ${a.durum === "devam" ? "open" : ""}>
      <summary class="kart" style="display:block">
        <span class="asama-nokta"></span>
        <div style="display:flex;justify-content:space-between;gap:12px;align-items:center">
          <div><h3>${esc(a.ad)}</h3><div class="soluk kucuk">${durumAdi[a.durum]}${a.bitis ? " · " + kisaTarih(a.bitis) : ""}</div></div>
          <span class="rozet ${a.durum === "tamamlandi" ? "yesil" : a.durum === "devam" ? "mavi" : "gri"}">${biten}/${g.length}</span>
        </div>
        ${g.length ? `<div class="asama-gorevler">${g.map((x) => gorevSatiri(x, false)).join("")}</div>` : ""}
      </summary>
    </details>`;
  }).join("");
  const akis = V.akis.filter((a) => a.proje === p.id);

  return `<a class="geri" href="#/">← Genel bakış</a>
  <div class="kart proje-ust" style="margin-bottom:24px">
    <div class="rozetler" style="margin-bottom:10px"><span class="rozet ${renk}">${durumAd}</span><span class="rozet gri">${p.tur === "buyuk" ? "Büyük proje" : "Küçük çalışma"}</span>${(p.etiketler || []).map((e) => `<span class="rozet gri">#${esc(e)}</span>`).join("")}</div>
    <h1>${esc(p.ad)}</h1>
    <p class="soluk" style="margin:6px 0 14px">${esc(p.aciklama)}</p>
    <div class="ilerleme-metin"><span>${esc(mevcutAsama(p))}</span><span>%${y}</span></div>${ilerlemeCubugu(y)}
    <div class="meta-satir">
      <span>Sorumlu: <strong>${esc(kisi(p.sorumlu).ad)}</strong></span>
      ${p.baslangic ? `<span>Başlangıç: ${uzunTarih(p.baslangic)}</span>` : ""}
      ${p.bitis ? `<span>Hedef: ${uzunTarih(p.bitis)}</span>` : ""}
    </div>
  </div>
  <div class="iki-sutun">
    <section><h2>Yol haritası</h2><div class="yol">${asamalar || '<p class="bos">Henüz aşama yok.</p>'}</div></section>
    <aside class="yan">
      <div class="kart"><h2>Dosyalar</h2>
        <ul class="liste">${(p.dosyalar || []).map((d) => `<li>📎<div class="govde"><div>${d.link ? `<a href="${esc(d.link)}" style="color:var(--vurgu)">${esc(d.ad)}</a>` : esc(d.ad)}</div><div class="soluk kucuk">${esc(kisi(d.ekleyen).ad)} · ${kisaTarih(d.tarih)}</div></div></li>`).join("") || '<p class="bos">Dosya yok.</p>'}</ul>
      </div>
      <div class="kart"><h2>Ekip</h2><ul class="liste">${ekipOf(p).map((k) => `<li>${avatar(k)}<div class="govde">${esc(kisi(k).ad)}<div class="soluk kucuk">${esc(kisi(k).rol || "")}</div></div></li>`).join("")}</ul></div>
      <div class="kart"><h2>Proje hareketleri</h2>${akisListesi(akis)}</div>
    </aside>
  </div>`;
}

function gorevlerSayfasi() {
  const tum = tumGorevler().filter((g) => gorevFiltre === "hepsi" || g.sorumlu === gorevFiltre);
  const sirala = (a, b) => (a.bitis ? tarih(a.bitis) : Infinity) - (b.bitis ? tarih(b.bitis) : Infinity);
  const sutun = (durum) => {
    const l = tum.filter((g) => g.durum === durum).sort(sirala);
    return `<div class="sutun"><h2>${durumAdi[durum]} <span class="soluk">${l.length}</span></h2>
      ${l.map((g) => `<div class="kanban-kart">
        <div>${esc(g.baslik)}</div>
        <div class="soluk kucuk">${g.proje ? `<a href="#/proje/${g.proje.id}">${esc(g.proje.ad)}</a>` : "Ufak iş"}</div>
        <div class="meta">${avatar(g.sorumlu)}${teslimRozeti(g.bitis, g.durum)}</div>
      </div>`).join("") || '<p class="bos kucuk">Boş</p>'}
    </div>`;
  };
  return `<div class="baslik-satiri"><div><h1>Görevler</h1><p>Projelerdeki görevler ve ufak işler bir arada</p></div></div>
  <div class="filtre">
    <button data-kisi="hepsi" class="${gorevFiltre === "hepsi" ? "secili" : ""}">Herkes</button>
    ${V.kisiler.map((k) => `<button data-kisi="${k.id}" class="${gorevFiltre === k.id ? "secili" : ""}">${esc(k.ad)}</button>`).join("")}
  </div>
  <div class="kanban">${sutun("yapilacak")}${sutun("devam")}${sutun("tamamlandi")}</div>`;
}

function takvimSayfasi() {
  const olaylar = [
    ...tumGorevler().filter((g) => g.bitis && g.durum !== "tamamlandi")
      .map((g) => ({ t: g.bitis, tur: "gorev", g })),
    ...(V.hatirlatmalar || []).map((h) => ({ t: h.zaman, tur: "hatirlatma", h })),
    ...V.projeler.filter((p) => p.bitis && p.durum !== "tamamlandi").map((p) => ({ t: p.bitis, tur: "proje", p })),
  ].sort((a, b) => tarih(a.t) - tarih(b.t));

  let ay = "";
  let html = `<div class="baslik-satiri"><div><h1>Takvim</h1><p>Teslim tarihleri, hatırlatmalar ve proje hedefleri</p></div></div><div class="kart">`;
  for (const o of olaylar) {
    const d = tarih(o.t);
    const buAy = d.toLocaleDateString("tr-TR", { month: "long", year: "numeric" });
    if (buAy !== ay) { html += `${ay ? "</ul>" : ""}<div class="ay-baslik">${buAy}</div><ul class="liste">`; ay = buAy; }
    let govde;
    if (o.tur === "gorev") govde = `<div class="ust-satir"><span>${esc(o.g.baslik)}</span>${teslimRozeti(o.g.bitis, o.g.durum)}</div><div class="soluk kucuk">${esc(kisi(o.g.sorumlu).ad)} · ${o.g.proje ? esc(o.g.proje.ad) : "Ufak iş"}</div>`;
    else if (o.tur === "hatirlatma") govde = `<div>🔔 ${esc(o.h.metin)}</div><div class="soluk kucuk">Hatırlatma · ${saatli(o.h.zaman)}</div>`;
    else govde = `<div>🏁 <a href="#/proje/${o.p.id}"><strong>${esc(o.p.ad)}</strong></a></div><div class="soluk kucuk">Proje hedef tarihi</div>`;
    html += `<li><div class="tarih-kutu"><div class="gun">${d.getDate()}</div><div class="ay">${d.toLocaleDateString("tr-TR", { weekday: "short" })}</div></div><div class="govde">${govde}</div></li>`;
  }
  return html + (ay ? "</ul>" : '<p class="bos">Takvimde bir şey yok.</p>') + "</div>";
}

function ekipSayfasi() {
  const tum = tumGorevler();
  return `<div class="baslik-satiri"><div><h1>Ekip</h1><p>Kimin üzerinde ne var</p></div></div>
  <div class="izgara ekip">${V.kisiler.map((k) => {
    const acik = tum.filter((g) => g.sorumlu === k.id && g.durum !== "tamamlandi").sort((a, b) => (a.bitis ? tarih(a.bitis) : Infinity) - (b.bitis ? tarih(b.bitis) : Infinity));
    const biten = tum.filter((g) => g.sorumlu === k.id && g.durum === "tamamlandi").length;
    return `<div class="kart">
      <div class="kisi-ust">${avatar(k.id)}<div><h3>${esc(k.ad)}</h3><div class="soluk kucuk">${esc(k.rol || "")}</div></div></div>
      <div class="rozetler" style="margin-bottom:8px"><span class="rozet mavi">${acik.length} açık</span><span class="rozet yesil">${biten} tamamlandı</span></div>
      ${acik.slice(0, 4).map((g) => gorevSatiri(g, true)).join("")}
    </div>`;
  }).join("")}</div>`;
}

/* ---------- Yönlendirme ---------- */

function ciz() {
  const yol = location.hash.replace(/^#\/?/, "").split("/");
  const sayfa = yol[0] || "genel";
  document.querySelectorAll(".menu a").forEach((a) => a.classList.toggle("aktif", a.dataset.sayfa === (sayfa === "proje" ? "genel" : sayfa)));
  const icerik = $("#icerik");
  if (sayfa === "proje") icerik.innerHTML = projeSayfasi(yol[1]);
  else if (sayfa === "gorevler") icerik.innerHTML = gorevlerSayfasi();
  else if (sayfa === "takvim") icerik.innerHTML = takvimSayfasi();
  else if (sayfa === "ekip") icerik.innerHTML = ekipSayfasi();
  else icerik.innerHTML = genelBakis();
  window.scrollTo(0, 0);
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-kisi]");
  if (b) { gorevFiltre = b.dataset.kisi; ciz(); }
});
window.addEventListener("hashchange", ciz);

fetch("veri.json?v=" + Date.now())
  .then((r) => r.json())
  .then((v) => {
    V = v;
    $("#alt").textContent = "Son güncelleme: " + saatli(v.guncelleme) + " · Veriler Telegram grubundan otomatik aktarılır";
    ciz();
  })
  .catch(() => { $("#icerik").innerHTML = '<p class="bos">Veriler yüklenemedi.</p>'; });
