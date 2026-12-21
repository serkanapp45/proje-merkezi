"""Sistemin hafızası: portal verisi (durum.json) ve gruptaki mesajlar (mesajlar.db).

Claude'un önerdiği işlemler burada veriye uygulanır, sonra veri docs/veri.json'a
aktarılıp GitHub'a gönderilir.
"""

import copy
import json
import os
import shutil
import sqlite3
import subprocess
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

KOK = Path(__file__).resolve().parent.parent
VERI = KOK / "veri"
DURUM_DOSYASI = VERI / "durum.json"
PORTAL_VERI = KOK / "docs" / "veri.json"
TR = timezone(timedelta(hours=3))  # Türkiye saati (yaz saati uygulaması yok)

RENKLER = ["#4f46e5", "#0891b2", "#db2777", "#16a34a", "#ea580c", "#7c3aed",
           "#ca8a04", "#0d9488", "#dc2626", "#2563eb", "#9333ea", "#65a30d",
           "#c026d3", "#0284c7", "#b45309"]


def simdi():
    return datetime.now(TR)


def simdi_metin():
    return simdi().strftime("%Y-%m-%dT%H:%M:%S")


# ---------- Mesajlar ----------

@contextmanager
def db():
    """Veritabanını açar, iş bitince kaydedip kapatır."""
    VERI.mkdir(exist_ok=True)
    baglanti = sqlite3.connect(VERI / "mesajlar.db")
    baglanti.row_factory = sqlite3.Row
    try:
        baglanti.execute("""CREATE TABLE IF NOT EXISTS mesajlar (
            no INTEGER PRIMARY KEY AUTOINCREMENT,
            tg_id INTEGER, kisi TEXT, ad TEXT, metin TEXT, zaman TEXT,
            yanit TEXT, dosya_adi TEXT, link TEXT, islendi INTEGER DEFAULT 0)""")
        # Konulu (forum) gruplarda mesajın yazıldığı konu
        sutunlar = {r[1] for r in baglanti.execute("PRAGMA table_info(mesajlar)")}
        if "konu_id" not in sutunlar:
            baglanti.execute("ALTER TABLE mesajlar ADD COLUMN konu_id INTEGER")
            baglanti.execute("ALTER TABLE mesajlar ADD COLUMN konu_adi TEXT")
        yield baglanti
        baglanti.commit()
    finally:
        baglanti.close()


def mesaj_kaydet(**alanlar):
    alanlar = {"konu_id": None, "konu_adi": None, **alanlar}
    with db() as b:
        b.execute("INSERT INTO mesajlar (tg_id, kisi, ad, metin, zaman, yanit, dosya_adi, link, konu_id, konu_adi) "
                  "VALUES (:tg_id, :kisi, :ad, :metin, :zaman, :yanit, :dosya_adi, :link, :konu_id, :konu_adi)", alanlar)


def islenmemis_mesajlar():
    with db() as b:
        return [dict(r) for r in b.execute("SELECT * FROM mesajlar WHERE islendi = 0 ORDER BY no")]


def onceki_mesajlar(adet=15):
    with db() as b:
        satirlar = b.execute("SELECT * FROM mesajlar WHERE islendi = 1 ORDER BY no DESC LIMIT ?", (adet,))
        return [dict(r) for r in satirlar][::-1]


def bot_mesaji_kaydet(metin, konu_id=None):
    """Botun kendi yazdıklarını (araştırma sonuçları) sonraki analizlere bağlam olsun diye işlenmiş olarak saklar."""
    with db() as b:
        b.execute("INSERT INTO mesajlar (kisi, ad, metin, zaman, konu_id, islendi) VALUES ('bot', 'Köle (bot)', ?, ?, ?, 1)",
                  (metin[:1500], simdi_metin(), konu_id))


def islendi_isaretle(son_no):
    with db() as b:
        b.execute("UPDATE mesajlar SET islendi = 1 WHERE no <= ?", (son_no,))


def mesaj_getir(no):
    with db() as b:
        r = b.execute("SELECT * FROM mesajlar WHERE no = ?", (no,)).fetchone()
        return dict(r) if r else None


# ---------- Portal verisi ----------

SEMA_SURUM = 3  # v3: süreçler (tekrarlayan işler), sahipsiz akış kayıtlarının temizliği

# Proje şablonları: varsayılan aşamalar, portalda proje sayfasında görünecek bölümler
# (sırasıyla) ve ilerlemenin nasıl hesaplanacağı. Köle proje açarken birini seçer;
# görünüm daha sonra proje_gorunum_ayarla ile projeye özel değiştirilebilir.
# Bölüm havuzu: yol_haritasi, kanban, zaman_cizelgesi, kontrol_listesi, alanlar,
# kilometre_taslari, geri_sayim, riskler, kararlar, metrikler, dosyalar, hareketler
SABLONLAR = {
    "etkinlik": {
        "ad": "Etkinlik",
        "asamalar": ["Hazırlık", "Planlama ve bütçe", "Tanıtım", "Etkinlik günü", "Değerlendirme"],
        "bilesenler": ["geri_sayim", "yol_haritasi", "kilometre_taslari", "metrikler", "riskler",
                       "kararlar", "dosyalar", "hareketler"],
        "ilerleme": "gorev",
    },
    "yarisma": {
        "ad": "Yarışma / robotik",
        "asamalar": ["Sezon öncesi hazırlık", "Kickoff ve strateji", "Tasarım ve prototip", "Üretim ve montaj",
                     "Test ve sürüş antrenmanı", "Yarışmalar", "Sezon değerlendirmesi"],
        "alanlar": ["Şasi", "Mekanizma", "Yazılım", "Elektrik", "Strateji ve scouting", "Sponsorluk ve outreach"],
        "bilesenler": ["geri_sayim", "kilometre_taslari", "yol_haritasi", "alanlar", "riskler",
                       "metrikler", "kararlar", "dosyalar", "hareketler"],
        "ilerleme": "agirlikli",
    },
    "yazilim": {
        "ad": "Yazılım / dijital",
        "asamalar": ["Analiz ve tasarım", "Geliştirme", "Test", "Yayın", "Bakım"],
        "bilesenler": ["kanban", "kilometre_taslari", "yol_haritasi", "riskler", "kararlar", "dosyalar", "hareketler"],
        "ilerleme": "gorev",
    },
    "icerik": {
        "ad": "İçerik / yayın",
        "asamalar": ["Toplama", "Yazım", "Düzenleme", "Tasarım ve mizanpaj", "Baskı / yayın"],
        "bilesenler": ["zaman_cizelgesi", "yol_haritasi", "kilometre_taslari", "kararlar", "dosyalar", "hareketler"],
        "ilerleme": "asama",
    },
    "arastirma": {
        "ad": "Araştırma / rapor",
        "asamalar": ["Soru ve kapsam", "Kaynak tarama", "Analiz", "Rapor", "Sunum"],
        "bilesenler": ["yol_haritasi", "kontrol_listesi", "kararlar", "metrikler", "dosyalar", "hareketler"],
        "ilerleme": "asama",
    },
    "kucuk": {
        "ad": "Küçük çalışma",
        "asamalar": [],
        "bilesenler": ["kontrol_listesi", "dosyalar", "hareketler"],
        "ilerleme": "gorev",
    },
    "diger": {
        "ad": "Genel proje",
        "asamalar": [],
        "bilesenler": ["yol_haritasi", "kilometre_taslari", "riskler", "kararlar", "dosyalar", "hareketler"],
        "ilerleme": "gorev",
    },
}


def bos_durum():
    return {"sema_surum": SEMA_SURUM, "guncelleme": simdi_metin(), "kisiler": [], "projeler": [], "isler": [],
            "hatirlatmalar": [], "surecler": [], "akis": [], "degisiklikler": [], "ayarlar": {}}


def _altgorevleri_duzelt(g):
    for n, a in enumerate(g.get("altgorevler") or []):
        a.setdefault("id", f"{g['id']}-a{n + 1}")
        a.setdefault("durum", "yapilacak")


def sema_yukselt(d):
    """Eski veriyi güncel şemaya taşır. Eksik alanları ekler, var olanlara dokunmaz; tekrar çalıştırmak zararsızdır."""
    for alan, bos in (("kisiler", []), ("projeler", []), ("isler", []), ("hatirlatmalar", []), ("surecler", []),
                      ("akis", []), ("degisiklikler", []), ("ayarlar", {})):
        d.setdefault(alan, bos)
    # Silinmiş projelere ait eski akış kayıtları portalda boşa görünmesin
    proje_idleri = {p.get("id") for p in d["projeler"]}
    d["akis"] = [a for a in d["akis"] if not a.get("proje") or a["proje"] in proje_idleri]
    for s in d["surecler"]:
        s.setdefault("gecmis", [])
    for p in d["projeler"]:
        if not p.get("kategori"):
            p["kategori"] = "kucuk" if p.get("tur") == "kucuk" else "diger"
        p.setdefault("tur", "kucuk" if p["kategori"] == "kucuk" else "buyuk")  # eski alan, okuyanlar için
        p.setdefault("sablon", p["kategori"] if p["kategori"] in SABLONLAR else "diger")
        for alan in ("asamalar", "dosyalar", "kilometre_taslari", "kararlar", "riskler", "metrikler", "etiketler"):
            p.setdefault(alan, [])
        for n, a in enumerate(p["asamalar"]):
            a.setdefault("sira", n)
            a.setdefault("gorevler", [])
            for g in a["gorevler"]:
                _altgorevleri_duzelt(g)
    for g in d["isler"]:
        _altgorevleri_duzelt(g)
    d["sema_surum"] = SEMA_SURUM
    return d


def yukle():
    if DURUM_DOSYASI.exists():
        return sema_yukselt(json.loads(DURUM_DOSYASI.read_text(encoding="utf-8")))
    return bos_durum()


def kaydet(d):
    VERI.mkdir(exist_ok=True)
    d["guncelleme"] = simdi_metin()
    d["akis"] = d["akis"][:200]
    d["degisiklikler"] = d.get("degisiklikler", [])[:400]
    gecici = DURUM_DOSYASI.with_suffix(".tmp")
    gecici.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
    gecici.replace(DURUM_DOSYASI)


def kisi_guncelle(d, kisi_id, ad, kullanici):
    for k in d["kisiler"]:
        if k["id"] == kisi_id:
            k["ad"], k["kullanici"] = ad, kullanici
            return
    d["kisiler"].append({"id": kisi_id, "ad": ad, "kullanici": kullanici, "rol": "",
                         "renk": RENKLER[len(d["kisiler"]) % len(RENKLER)]})


def portala_aktar(d):
    """Portal verisini yazar ve değiştiyse GitHub'a gönderir. Hata metni döner, sorun yoksa None."""
    portal = {k: v for k, v in d.items() if k != "ayarlar"}
    portal["sablonlar"] = SABLONLAR  # portal, proje sayfasını şablona göre çizer
    PORTAL_VERI.write_text(json.dumps(portal, ensure_ascii=False, indent=1), encoding="utf-8")

    def git(*arg):
        return subprocess.run(["git", *arg], cwd=KOK, capture_output=True, text=True, encoding="utf-8",
                              creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))

    git("add", "docs/veri.json")
    if git("diff", "--cached", "--quiet").returncode == 0:
        return None
    git("commit", "-m", f"Veri güncellemesi {simdi().strftime('%d.%m.%Y %H:%M')}")
    sonuc = git("push")
    return None if sonuc.returncode == 0 else sonuc.stderr.strip()[-300:]


def tasarim_dosyalari(is_id):
    """Bir ajan işinin değiştirdiği portal (docs) dosyaları; veri.json hariç."""
    liste = VERI / "yedek" / is_id / "liste.json"
    if not liste.exists():
        return []
    docs = (KOK / "docs").resolve()
    yollar = []
    for k in json.loads(liste.read_text(encoding="utf-8")):
        if k.get("tur") == "dosya":
            yol = Path(k["yol"])
            if docs in yol.parents and yol != PORTAL_VERI.resolve():
                yollar.append(yol)
    return yollar


def tasarimi_yayinla(yollar, aciklama):
    """Değişen portal dosyalarını GitHub'a gönderir. Hata metni döner, sorun yoksa None."""
    def git(*arg):
        return subprocess.run(["git", *arg], cwd=KOK, capture_output=True, text=True, encoding="utf-8",
                              creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    goreli = [str(y.relative_to(KOK)) for y in yollar]
    git("add", "-A", "--", *goreli)
    if git("diff", "--cached", "--quiet").returncode == 0:
        return None
    sonuc = git("commit", "-m", f"Portal revizyonu (Köle): {aciklama[:80]}", "--", *goreli)
    if sonuc.returncode != 0:
        return sonuc.stderr.strip()[-300:]
    sonuc = git("push")
    return None if sonuc.returncode == 0 else sonuc.stderr.strip()[-300:]


# ---------- Claude'un işlemlerini uygulama ----------

GOREV_DURUMLARI = {"yapilacak", "devam", "bekliyor", "engellendi", "tamamlandi"}
PROJE_DURUMLARI = {"planlandi", "aktif", "beklemede", "tamamlandi", "iptal"}
GOREV_ALANLARI = ["baslik", "aciklama", "sorumlu", "destek", "durum", "oncelik", "baslangic", "bitis",
                  "etiketler", "alan", "bagli", "engel", "not"]
PROJE_ALANLARI = ["ad", "aciklama", "durum", "oncelik", "sorumlu", "ekip", "baslangic", "bitis", "etiketler",
                  "hedef", "alanlar", "kategori", "tur"]
ASAMA_ALANLARI = ["ad", "durum", "sorumlu", "baslangic", "bitis", "agirlik"]
SUREC_SIKLIKLARI = {"gunluk", "haftalik", "iki_haftalik", "aylik", "donemlik", "yillik"}
_SIKLIK_GUN = {"gunluk": 1, "haftalik": 7, "iki_haftalik": 14}


def _sonraki_tarih(tarih, siklik):
    """Sürecin bir sonraki yapılış tarihi (YYYY-MM-DD)."""
    t = datetime.strptime(tarih[:10], "%Y-%m-%d")
    if siklik in _SIKLIK_GUN:
        return (t + timedelta(days=_SIKLIK_GUN[siklik])).strftime("%Y-%m-%d")
    ay = {"aylik": 1, "donemlik": 6, "yillik": 12}.get(siklik, 1)
    y, m = divmod(t.month - 1 + ay, 12)
    gun = min(t.day, 28)
    return f"{t.year + y:04d}-{m + 1:02d}-{gun:02d}"


def _bul(liste, kimlik):
    return next((x for x in liste if x.get("id") == kimlik), None)


def _sart(nesne, ne, kimlik):
    if nesne is None:
        raise KeyError(f"{ne} bulunamadı: {kimlik}")
    return nesne


def _proje(d, kimlik):
    return _sart(_bul(d["projeler"], kimlik), "proje", kimlik)


def _tum_idler(d):
    ids = set()
    for p in d["projeler"]:
        ids.add(p.get("id"))
        ids |= {a.get("id") for a in p.get("asamalar", [])}
        for alan in ("kilometre_taslari", "kararlar", "riskler"):
            ids |= {x.get("id") for x in p.get(alan, [])}
    for g in tum_gorevler(d):
        ids.add(g.get("id"))
        ids |= {a.get("id") for a in g.get("altgorevler") or []}
    ids |= {h.get("id") for h in d["hatirlatmalar"]}
    ids |= {s.get("id") for s in d.get("surecler", [])}
    ids.discard(None)
    return ids


def _yeni_id(d, istenen, onek):
    """Çakışmayan bir kimlik üretir."""
    mevcut = _tum_idler(d)
    kimlik = istenen or f"{onek}{len(mevcut) + 1}"
    temel, i = kimlik, 2
    while kimlik in mevcut:
        kimlik, i = f"{temel}-{i}", i + 1
    return kimlik


def tum_gorevler(d):
    for p in d["projeler"]:
        for a in p.get("asamalar", []):
            yield from a.get("gorevler", [])
    yield from d["isler"]


def gorev_konumu(d, kimlik):
    """(görev, içinde bulunduğu liste, proje, aşama) döner; proje dışı işlerde proje/aşama None."""
    for p in d["projeler"]:
        for a in p.get("asamalar", []):
            for g in a.get("gorevler", []):
                if g["id"] == kimlik:
                    return g, a["gorevler"], p, a
    for g in d["isler"]:
        if g["id"] == kimlik:
            return g, d["isler"], None, None
    return None, None, None, None


def gorev_bul(d, kimlik):
    """(görev, içinde bulunduğu liste) döner."""
    g, liste, _, _ = gorev_konumu(d, kimlik)
    return g, liste


def _gorev(d, kimlik):
    g, liste, p, a = gorev_konumu(d, kimlik)
    _sart(g, "görev", kimlik)
    return g, liste, p, a


def _asama_bul(proje, asama):
    """Aşamayı kimliğiyle ya da adıyla bulur; verilmezse süren aşamayı seçer."""
    asamalar = proje.setdefault("asamalar", [])
    if asama:
        a = _bul(asamalar, asama) or next((x for x in asamalar if x["ad"].lower() == str(asama).lower()), None)
        if a:
            return a
    a = next((x for x in asamalar if x["durum"] == "devam"), None) \
        or next((x for x in asamalar if x["durum"] != "tamamlandi"), None)
    if not a:
        a = {"id": proje["id"] + "-genel", "ad": "Genel", "durum": "devam", "sira": len(asamalar), "gorevler": []}
        asamalar.append(a)
    return a


def _guncelle(hedef, kaynak, alanlar):
    """Verilen alanları yazar; {alan: [eski, yeni]} biçiminde yapılan değişiklikleri döner."""
    degisen = {}
    for alan in alanlar:
        if kaynak.get(alan) is not None and hedef.get(alan) != kaynak[alan]:
            degisen[alan] = [hedef.get(alan), kaynak[alan]]
            hedef[alan] = kaynak[alan]
    return degisen


def _durum_kontrol(deger, gecerli, ne):
    if deger is not None and deger not in gecerli:
        raise ValueError(f"geçersiz {ne} durumu: {deger}")


def _yeni_asama(d, a, n, varsayilan_durum=None):
    if isinstance(a, str):
        a = {"ad": a}
    return {"id": _yeni_id(d, a.get("id"), "a"), "ad": a["ad"], "sira": n,
            "durum": a.get("durum") or varsayilan_durum or ("devam" if n == 0 else "bekliyor"),
            "sorumlu": a.get("sorumlu"), "baslangic": a.get("baslangic"), "bitis": a.get("bitis"),
            "agirlik": a.get("agirlik", 1), "gorevler": []}


def _yeni_altgorev(d, g, a):
    if isinstance(a, str):
        a = {"baslik": a}
    mevcut = {x.get("id") for x in g.get("altgorevler") or []}
    kimlik, n = a.get("id"), len(mevcut) + 1
    while not kimlik or kimlik in mevcut:
        kimlik, n = f"{g['id']}-a{n}", n + 1
    return {"id": _yeni_id(d, kimlik, "a"), "baslik": a["baslik"], "durum": a.get("durum", "yapilacak"),
            "sorumlu": a.get("sorumlu"), "bitis": a.get("bitis")}


def _sablon_uygula(d, p, sablon, asamalari_kur=True):
    s = SABLONLAR.get(sablon)
    if not s:
        raise ValueError(f"bilinmeyen şablon: {sablon} (seçenekler: {', '.join(SABLONLAR)})")
    p["sablon"] = p["kategori"] = sablon
    p["tur"] = "kucuk" if sablon == "kucuk" else "buyuk"
    p.pop("gorunum", None)  # projeye özel görünüm ayarı varsa şablonunkine döner
    if s.get("alanlar") and not p.get("alanlar"):
        p["alanlar"] = list(s["alanlar"])
    if asamalari_kur and not p.get("asamalar"):
        p["asamalar"] = [_yeni_asama(d, {"id": f"{p['id']}-{n + 1}", "ad": ad}, n) for n, ad in enumerate(s["asamalar"])]


def _altgorev(g, i):
    altlar = g.get("altgorevler") or []
    if i.get("altgorev"):
        a = _bul(altlar, i["altgorev"])
    else:
        a = next((a for a in altlar if a["baslik"].lower() == str(i.get("baslik", "")).lower()), None)
    return _sart(a, "alt görev", i.get("altgorev") or i.get("baslik"))


def _liste_ogesi(p, alan, kimlik, ne):
    return _sart(_bul(p.get(alan, []), kimlik), ne, kimlik)


def islem_uygula(d, i):
    """İşlemi veriye uygular; değişiklik kaydı için {"proje", "hedef", "alanlar"} sözlüğü döner."""
    tur = i.get("islem")
    bugun = simdi().strftime("%Y-%m-%d")

    if tur == "proje_ekle":
        pid = _yeni_id(d, i.get("id"), "p")
        sablon = i.get("sablon") or i.get("kategori") or ("kucuk" if i.get("tur") == "kucuk" else "diger")
        _durum_kontrol(i.get("durum"), PROJE_DURUMLARI, "proje")
        proje = {"id": pid, "ad": i["ad"], "aciklama": i.get("aciklama", ""), "durum": i.get("durum") or "aktif",
                 "oncelik": i.get("oncelik", "normal"), "sorumlu": i.get("sorumlu"), "ekip": i.get("ekip", []),
                 "baslangic": i.get("baslangic") or bugun, "bitis": i.get("bitis"), "hedef": i.get("hedef"),
                 "etiketler": i.get("etiketler", []), "asamalar": [], "dosyalar": [], "kilometre_taslari": [],
                 "kararlar": [], "riskler": [], "metrikler": []}
        if i.get("alanlar"):
            proje["alanlar"] = i["alanlar"]
        d["projeler"].append(proje)
        for n, a in enumerate(i.get("asamalar", [])):
            proje["asamalar"].append(_yeni_asama(d, a, n))
        _sablon_uygula(d, proje, sablon if sablon in SABLONLAR else "diger")
        for k in i.get("kilometre_taslari", []):
            proje["kilometre_taslari"].append({"id": _yeni_id(d, k.get("id"), f"{pid}-k"), "ad": k["ad"],
                                               "tarih": k.get("tarih"), "durum": "bekliyor"})
        return {"proje": pid, "hedef": i["ad"]}

    if tur == "proje_guncelle":
        p = _proje(d, i["proje"])
        _durum_kontrol(i.get("durum"), PROJE_DURUMLARI, "proje")
        degisen = _guncelle(p, i, PROJE_ALANLARI)
        if degisen.get("durum", [None, None])[1] == "tamamlandi":
            p["gercek_bitis"] = bugun
        return {"proje": p["id"], "hedef": p["ad"], "alanlar": degisen}

    if tur == "proje_sil":
        p = _proje(d, i["proje"])
        d["projeler"].remove(p)
        d["hatirlatmalar"] = [h for h in d["hatirlatmalar"] if h.get("proje") != p["id"]]
        d["akis"] = [a for a in d["akis"] if a.get("proje") != p["id"]]
        for s in d.get("surecler", []):
            if s.get("proje") == p["id"]:
                s["proje"] = None
        return {"proje": p["id"], "hedef": p["ad"]}

    if tur == "surec_ekle":
        _durum_kontrol(i.get("siklik"), SUREC_SIKLIKLARI, "süreç sıklığı")
        if i.get("proje"):
            _proje(d, i["proje"])
        s = {"id": _yeni_id(d, i.get("id"), "s"), "ad": i["ad"], "aciklama": i.get("aciklama", ""),
             "siklik": i.get("siklik") or "haftalik", "gun": i.get("gun"), "sorumlu": i.get("sorumlu"),
             "proje": i.get("proje"), "durum": "aktif", "son": None,
             "sonraki": i.get("sonraki") or i.get("baslangic") or bugun, "gecmis": []}
        d.setdefault("surecler", []).append(s)
        return {"proje": s["proje"], "hedef": s["ad"]}

    if tur == "surec_guncelle":
        s = _sart(_bul(d.get("surecler", []), i["surec"]), "süreç", i["surec"])
        _durum_kontrol(i.get("siklik"), SUREC_SIKLIKLARI, "süreç sıklığı")
        _durum_kontrol(i.get("durum"), {"aktif", "durduruldu"}, "süreç")
        return {"proje": s.get("proje"), "hedef": s["ad"],
                "alanlar": _guncelle(s, i, ["ad", "aciklama", "siklik", "gun", "sorumlu", "proje", "durum", "sonraki"])}

    if tur == "surec_yapildi":
        s = _sart(_bul(d.get("surecler", []), i["surec"]), "süreç", i["surec"])
        tarih = i.get("tarih") or bugun
        s.setdefault("gecmis", []).insert(0, {"tarih": tarih, "kisi": i.get("kisi"), "not": i.get("not")})
        s["gecmis"] = s["gecmis"][:52]
        eski = s.get("sonraki")
        s["son"], s["sonraki"] = tarih, i.get("sonraki") or _sonraki_tarih(tarih, s.get("siklik"))
        return {"proje": s.get("proje"), "hedef": s["ad"], "alanlar": {"sonraki": [eski, s["sonraki"]]}}

    if tur == "surec_sil":
        s = _sart(_bul(d.get("surecler", []), i["surec"]), "süreç", i["surec"])
        d["surecler"].remove(s)
        return {"proje": s.get("proje"), "hedef": s["ad"]}

    if tur == "sablon_uygula":
        p = _proje(d, i["proje"])
        eski = p.get("sablon")
        _sablon_uygula(d, p, i["sablon"], i.get("asamalari_kur", True))
        return {"proje": p["id"], "hedef": p["ad"], "alanlar": {"sablon": [eski, i["sablon"]]}}

    if tur == "proje_gorunum_ayarla":
        p = _proje(d, i["proje"])
        g = p.setdefault("gorunum", {})
        degisen = _guncelle(g, i, ["bilesenler", "ilerleme", "ilerleme_deger", "not"])
        if i.get("varsayilan"):  # şablonun görünümüne dön
            p.pop("gorunum", None)
        return {"proje": p["id"], "hedef": p["ad"], "alanlar": degisen}

    if tur == "saglik_guncelle":
        p = _proje(d, i["proje"])
        eski = (p.get("saglik") or {}).get("durum", "otomatik")
        if i.get("durum") in (None, "otomatik"):
            p.pop("saglik", None)
        else:
            _durum_kontrol(i["durum"], {"yesil", "sari", "kirmizi"}, "sağlık")
            p["saglik"] = {"durum": i["durum"], "neden": i.get("neden", ""), "guncelleyen": i.get("kisi"),
                           "zaman": simdi_metin()}
        return {"proje": p["id"], "hedef": p["ad"], "alanlar": {"saglik": [eski, i.get("durum") or "otomatik"]}}

    if tur == "asama_ekle":
        p = _proje(d, i["proje"])
        asamalar = p.setdefault("asamalar", [])
        sira = i.get("sira")
        a = _yeni_asama(d, i, len(asamalar), i.get("durum", "bekliyor"))
        asamalar.insert(sira if isinstance(sira, int) else len(asamalar), a)
        for n, x in enumerate(asamalar):
            x["sira"] = n
        return {"proje": p["id"], "hedef": a["ad"]}

    if tur == "asama_guncelle":
        p = _proje(d, i["proje"])
        a = _asama_bul(p, i["asama"])
        _durum_kontrol(i.get("durum"), {"bekliyor", "devam", "tamamlandi"}, "aşama")
        return {"proje": p["id"], "hedef": a["ad"], "alanlar": _guncelle(a, i, ASAMA_ALANLARI)}

    if tur == "gorev_ekle":
        _durum_kontrol(i.get("durum"), GOREV_DURUMLARI, "görev")
        g = {"id": _yeni_id(d, i.get("id"), "g"), "baslik": i["baslik"], "sorumlu": i.get("sorumlu"),
             "durum": i.get("durum", "yapilacak"), "bitis": i.get("bitis"), "eklenme": bugun, "altgorevler": []}
        for alan in ("aciklama", "destek", "oncelik", "baslangic", "etiketler", "alan", "bagli", "engel", "not"):
            if i.get(alan) is not None:
                g[alan] = i[alan]
        for a in i.get("altgorevler", []):
            g["altgorevler"].append(_yeni_altgorev(d, g, a))
        proje = _proje(d, i["proje"]) if i.get("proje") else None
        (_asama_bul(proje, i.get("asama"))["gorevler"] if proje else d["isler"]).append(g)
        return {"proje": proje and proje["id"], "hedef": g["baslik"]}

    if tur == "gorev_guncelle":
        g, liste, p, _ = _gorev(d, i["gorev"])
        _durum_kontrol(i.get("durum"), GOREV_DURUMLARI, "görev")
        degisen = _guncelle(g, i, GOREV_ALANLARI)
        if "durum" in degisen and g["durum"] == "tamamlandi":
            g["tamamlanma"] = bugun
        if i.get("asama") and i.get("proje"):  # eski kullanım: güncellerken taşıma
            liste.remove(g)
            p = _proje(d, i["proje"])
            _asama_bul(p, i["asama"])["gorevler"].append(g)
        return {"proje": p and p["id"], "hedef": g["baslik"], "alanlar": degisen}

    if tur == "gorev_tasi":
        g, liste, eski_p, eski_a = _gorev(d, i["gorev"])
        yeni_p = _proje(d, i["proje"]) if i.get("proje") else None
        hedef_liste = _asama_bul(yeni_p, i.get("asama"))["gorevler"] if yeni_p else d["isler"]
        liste.remove(g)
        hedef_liste.append(g)
        nereden = f"{eski_p['ad']} / {eski_a['ad']}" if eski_p else "ufak işler"
        nereye = f"{yeni_p['ad']} / {_asama_bul(yeni_p, i.get('asama'))['ad']}" if yeni_p else "ufak işler"
        return {"proje": yeni_p and yeni_p["id"], "hedef": g["baslik"], "alanlar": {"konum": [nereden, nereye]}}

    if tur == "gorev_sil":
        g, liste, p, _ = _gorev(d, i["gorev"])
        liste.remove(g)
        return {"proje": p and p["id"], "hedef": g["baslik"]}

    if tur == "altgorev_ekle":
        g, _, p, _ = _gorev(d, i["gorev"])
        a = _yeni_altgorev(d, g, i)
        g.setdefault("altgorevler", []).append(a)
        return {"proje": p and p["id"], "hedef": f"{g['baslik']} › {a['baslik']}"}

    if tur == "altgorev_guncelle":
        g, _, p, _ = _gorev(d, i["gorev"])
        a = _altgorev(g, i)
        _durum_kontrol(i.get("durum"), GOREV_DURUMLARI, "alt görev")
        alanlar = ["sorumlu", "bitis", "durum"] + (["baslik"] if i.get("altgorev") else [])
        if not any(i.get(x) is not None for x in alanlar):
            i = {**i, "durum": "tamamlandi"}  # eski kullanım: yalnız ad verildiyse tamamlandı say
        return {"proje": p and p["id"], "hedef": f"{g['baslik']} › {a['baslik']}", "alanlar": _guncelle(a, i, alanlar)}

    if tur == "altgorev_sil":
        g, _, p, _ = _gorev(d, i["gorev"])
        a = _altgorev(g, i)
        g["altgorevler"].remove(a)
        return {"proje": p and p["id"], "hedef": f"{g['baslik']} › {a['baslik']}"}

    if tur == "kilometre_tasi_ekle":
        p = _proje(d, i["proje"])
        k = {"id": _yeni_id(d, i.get("id"), f"{p['id']}-k"), "ad": i["ad"], "tarih": i.get("tarih"),
             "durum": i.get("durum", "bekliyor"), "asama": i.get("asama")}
        p.setdefault("kilometre_taslari", []).append(k)
        return {"proje": p["id"], "hedef": k["ad"]}

    if tur == "kilometre_tasi_guncelle":
        p = _proje(d, i["proje"])
        k = _liste_ogesi(p, "kilometre_taslari", i["kilometre_tasi"], "kilometre taşı")
        _durum_kontrol(i.get("durum"), {"bekliyor", "tamamlandi", "kacti", "iptal"}, "kilometre taşı")
        return {"proje": p["id"], "hedef": k["ad"], "alanlar": _guncelle(k, i, ["ad", "tarih", "durum", "asama"])}

    if tur == "karar_ekle":
        p = _proje(d, i["proje"])
        k = {"id": _yeni_id(d, i.get("id"), f"{p['id']}-karar"), "metin": i["metin"],
             "karar_veren": i.get("karar_veren"), "tarih": i.get("tarih") or bugun, "kaynak": i.get("kaynak")}
        p.setdefault("kararlar", []).insert(0, k)
        return {"proje": p["id"], "hedef": k["metin"][:80]}

    if tur == "risk_ekle":
        p = _proje(d, i["proje"])
        _durum_kontrol(i.get("etki"), {"dusuk", "orta", "yuksek"}, "risk etkisi")
        r = {"id": _yeni_id(d, i.get("id"), f"{p['id']}-r"), "metin": i["metin"], "etki": i.get("etki", "orta"),
             "olasilik": i.get("olasilik"), "onlem": i.get("onlem"), "sorumlu": i.get("sorumlu"),
             "durum": "acik", "tarih": bugun}
        p.setdefault("riskler", []).append(r)
        return {"proje": p["id"], "hedef": r["metin"][:80]}

    if tur == "risk_guncelle":
        p = _proje(d, i["proje"])
        r = _liste_ogesi(p, "riskler", i["risk"], "risk")
        _durum_kontrol(i.get("durum"), {"acik", "izleniyor", "kapandi"}, "risk")
        return {"proje": p["id"], "hedef": r["metin"][:80],
                "alanlar": _guncelle(r, i, ["metin", "etki", "olasilik", "onlem", "sorumlu", "durum"])}

    if tur == "metrik_guncelle":
        p = _proje(d, i["proje"])
        metrikler = p.setdefault("metrikler", [])
        m = next((m for m in metrikler if m["ad"].lower() == i["ad"].lower()), None)
        if m is None:
            m = {"ad": i["ad"]}
            metrikler.append(m)
        degisen = _guncelle(m, i, ["deger", "hedef", "birim"])
        m["tarih"] = bugun
        return {"proje": p["id"], "hedef": m["ad"], "alanlar": degisen}

    if tur == "hatirlatma_ekle":
        h = {"id": _yeni_id(d, i.get("id"), "h"), "metin": i["metin"], "zaman": i["zaman"],
             "proje": i.get("proje"), "kisi": i.get("kisi"), "gonderildi": False}
        d["hatirlatmalar"].append(h)
        return {"proje": h["proje"], "hedef": h["metin"][:80]}

    if tur == "hatirlatma_sil":
        h = _sart(_bul(d["hatirlatmalar"], i["hatirlatma"]), "hatırlatma", i["hatirlatma"])
        d["hatirlatmalar"].remove(h)
        return {"proje": h.get("proje"), "hedef": h["metin"][:80]}

    if tur == "dosya_ekle":
        m = _sart(mesaj_getir(i["mesaj"]), "mesaj", i["mesaj"])
        p = _proje(d, i["proje"])
        p.setdefault("dosyalar", []).append({"ad": m["dosya_adi"] or "dosya", "ekleyen": m["kisi"],
                                             "tarih": m["zaman"][:10], "link": m["link"]})
        return {"proje": p["id"], "hedef": m["dosya_adi"] or "dosya"}

    if tur == "kisi_guncelle":
        k = _sart(_bul(d["kisiler"], i["kisi"]), "kişi", i["kisi"])
        return {"proje": None, "hedef": k["ad"], "alanlar": _guncelle(k, i, ["rol"])}

    raise ValueError(f"bilinmeyen işlem: {tur}")


def islemleri_uygula(d, islemler):
    """Her işlemi ayrı dener; uygulanamayanları hata listesi olarak döner.
    Başarılı her işlem "degisiklikler" kayıt izine (en yeni üstte) yazılır."""
    hatalar = []
    kayitlar = []
    for i in islemler:
        try:
            kayit = islem_uygula(d, i) or {}
        except Exception as e:  # tek bir hatalı işlem diğerlerini engellemesin
            hatalar.append(f"{i.get('islem')}: {type(e).__name__} {e}")
            continue
        if kayit.get("alanlar") == {}:  # güncelleme istendi ama hiçbir şey değişmedi
            continue
        kayitlar.append({"zaman": simdi_metin(), "islem": i.get("islem"), "proje": kayit.get("proje"),
                         "hedef": kayit.get("hedef"), "alanlar": kayit.get("alanlar") or {},
                         "kaynak": i.get("kaynak"), "kisi": i.get("talimat_veren")})
    d["degisiklikler"] = kayitlar[::-1] + d.get("degisiklikler", [])
    return hatalar


# ---------- Geri alma geçmişi (/gerial) ----------

GECMIS = VERI / "gecmis"
GECMIS_LISTE = VERI / "gecmis.json"
YEDEK = VERI / "yedek"


def gecmis():
    try:
        return json.loads(GECMIS_LISTE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []


def _gecmis_yaz(liste):
    GECMIS.mkdir(parents=True, exist_ok=True)
    tut, at = liste[-30:], liste[:-30]
    for k in at:  # eski kayıtların kopyalarını da temizle
        (GECMIS / f"{k['id']}.json").unlink(missing_ok=True)
        if k["tur"] == "is":
            shutil.rmtree(YEDEK / k["id"], ignore_errors=True)
    GECMIS_LISTE.write_text(json.dumps(tut, ensure_ascii=False, indent=1), encoding="utf-8")


def gecmis_ekle(tur, aciklama, kayit_id=None, onceki_durum=None):
    """tur: "portal" (onceki_durum = değişiklikten önceki veri) ya da "is" (ajan işi; dosya yedekleri kancada)."""
    kayit_id = kayit_id or uuid.uuid4().hex[:8]
    if tur == "portal":
        GECMIS.mkdir(parents=True, exist_ok=True)
        (GECMIS / f"{kayit_id}.json").write_text(json.dumps(onceki_durum, ensure_ascii=False), encoding="utf-8")
    liste = gecmis()
    liste.append({"id": kayit_id, "tur": tur, "aciklama": aciklama[:120], "zaman": simdi_metin(), "geri_alindi": False})
    _gecmis_yaz(liste)
    return kayit_id


def geri_al(kayit_id):
    """Döner: (portal değişti mi, Patron'a gösterilecek açıklama)."""
    liste = gecmis()
    k = next((k for k in liste if k["id"] == kayit_id), None)
    if not k:
        return False, "Bu kayıt artık geçmişte yok."
    if k["geri_alindi"]:
        return False, "Bu zaten geri alınmış."
    if k["tur"] == "portal":
        eski = json.loads((GECMIS / f"{kayit_id}.json").read_text(encoding="utf-8"))
        d = yukle()
        for alan in ("projeler", "isler", "hatirlatmalar", "surecler", "akis", "degisiklikler"):
            d[alan] = eski.get(alan, [])
        kaydet(d)
        sonrakiler = sum(1 for x in liste[liste.index(k) + 1:] if x["tur"] == "portal" and not x["geri_alindi"])
        for x in liste[liste.index(k):]:  # bundan sonraki portal değişiklikleri de geri alınmış olur
            if x["tur"] == "portal":
                x["geri_alindi"] = True
        _gecmis_yaz(liste)
        ek = f" Sonrasındaki {sonrakiler} portal değişikliği de geri alındı." if sonrakiler else ""
        return True, f"Portal, \"{k['aciklama']}\" öncesindeki haline döndü.{ek}"
    # Ajan işi: kancanın yedeklerinden dosyaları eski haline getir (portal dosyaları bot tarafından yeniden yayınlanır)
    dosya = YEDEK / kayit_id / "liste.json"
    kayitlar = json.loads(dosya.read_text(encoding="utf-8")) if dosya.exists() else []
    donen, silinen, komutlar, hatalar = 0, 0, [], []
    for r in reversed(kayitlar):
        try:
            if r["tur"] == "komut":
                komutlar.append(r["komut"])
            elif r["vardi"]:
                shutil.copy2(r["kopya"], r["yol"])
                donen += 1
            elif os.path.exists(r["yol"]):
                os.remove(r["yol"])
                silinen += 1
        except OSError as h:
            hatalar.append(f"{r.get('yol')}: {h}")
    k["geri_alindi"] = True
    _gecmis_yaz(liste)
    parcalar = []
    if donen:
        parcalar.append(f"{donen} dosya eski haline döndü")
    if silinen:
        parcalar.append(f"işin oluşturduğu {silinen} dosya silindi")
    metin = ("; ".join(parcalar) + ".") if parcalar else "Bu işte geri alınacak dosya değişikliği yoktu."
    if komutlar:
        metin += "\nŞu komutlar geri alınamaz, etkilerine bakmak gerekebilir:\n" + "\n".join(
            f"• {c[:150]}" for c in komutlar[::-1][:8])
    if hatalar:
        metin += "\nGeri alınamayanlar:\n" + "\n".join(f"• {h}" for h in hatalar[:5])
    return False, metin
