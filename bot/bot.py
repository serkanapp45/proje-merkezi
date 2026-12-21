"""SA Proje Asistanı: Telegram grubunu dinler, konuşmaları Claude ile analiz edip
portalı günceller ve hatırlatma gönderir.

Çalıştırmak için: baslat.bat
"""

import asyncio
import logging
import socket
import sys
from datetime import timedelta

from telegram import Update
from telegram.constants import ChatType
from telegram.ext import Application, CommandHandler, ContextTypes, MessageHandler, filters

import depo
from analiz import analiz_et, arastir

depo.VERI.mkdir(exist_ok=True)
logging.basicConfig(format="%(asctime)s %(levelname)s %(message)s", level=logging.INFO,
                    handlers=[logging.FileHandler(depo.KOK / "veri" / "bot.log", encoding="utf-8"),
                              *([logging.StreamHandler()] if sys.stderr else [])])  # arka planda konsol yok
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("apscheduler").setLevel(logging.WARNING)
log = logging.getLogger("bot")


def ayarlari_oku():
    ayar = {"CLAUDE_MODEL": "sonnet", "ANALIZ_DAKIKA": "10", "BEKLEME_SANIYE": "10",
            "PORTAL_URL": "https://serkanapp45.github.io/proje-merkezi/", "BILDIRIM": "acik"}
    for satir in (depo.KOK / ".env").read_text(encoding="utf-8").splitlines():
        if "=" in satir and not satir.lstrip().startswith("#"):
            anahtar, deger = satir.split("=", 1)
            ayar[anahtar.strip()] = deger.strip()
    return ayar


AYAR = ayarlari_oku()
kilit = asyncio.Lock()  # veri dosyasına aynı anda tek iş yazsın
arastirma_sirasi = asyncio.Semaphore(2)  # aynı anda en fazla iki araştırma


def grup_id():
    return depo.yukle().get("ayarlar", {}).get("grup_id")


def bizim_grup(update: Update):
    return update.effective_chat and update.effective_chat.id == grup_id()


# ---------- Konular (forum grubu) ----------

_konu_adlari = {}  # konu kimliği -> adı (gruptan öğrenilenler)


def konu_adi_ogren(konu_id, ad):
    if konu_id and ad:
        _konu_adlari[konu_id] = ad


def konu_adi(d, konu_id):
    if not konu_id:
        return None
    p = next((p for p in d["projeler"] if p.get("konu_id") == konu_id), None)
    if p:
        return f"{p['ad']} (proje id {p['id']})"
    return _konu_adlari.get(konu_id) or d.get("ayarlar", {}).get("konular", {}).get(str(konu_id))


async def konu_acildi(update: Update, context: ContextTypes.DEFAULT_TYPE):
    m = update.effective_message
    konu_adi_ogren(m.message_thread_id, m.forum_topic_created.name)


async def konu_ac_yetkisi(bot, gid):
    try:
        sohbet = await bot.get_chat(gid)
        if not sohbet.is_forum:
            return False
        uye = await bot.get_chat_member(gid, bot.id)
        return uye.status == "creator" or bool(getattr(uye, "can_manage_topics", False))
    except Exception:
        log.exception("Konu yetkisi kontrol edilemedi")
        return False


async def konulari_ac(bot, gid, d, istekler):
    """Konusu olmayan projelere ve açıkça istenen konulara Telegram konusu açar.
    Döner: (portal özetine eklenecek satırlar, ayrıca gruba yazılacak uyarı ya da None). d yerinde güncellenir."""
    projeler = [p for p in d["projeler"] if not p.get("konu_id") and p.get("durum") != "tamamlandi"]
    if not projeler and not istekler:
        return [], None
    if not await konu_ac_yetkisi(bot, gid):
        ayar = d.setdefault("ayarlar", {})
        if ayar.get("konu_uyarisi") and not istekler:
            return [], None
        ayar["konu_uyarisi"] = True
        return [], ("Projelere ayrı konu (topic) açabilmem için beni grupta yönetici yapıp "
                    "\"Konuları yönet\" iznini vermeniz gerekiyor. İzni verince konuları kendim açarım.")
    ayar = d.setdefault("ayarlar", {})
    ayar.pop("konu_uyarisi", None)
    bildirim = []
    for p in projeler:
        try:
            k = await bot.create_forum_topic(gid, p["ad"][:128])
            p["konu_id"] = k.message_thread_id
            await bot.send_message(gid, f"📁 {p['ad']} projesinin konusu. Bu projeyle ilgili her şeyi burada konuşabilirsiniz.",
                                   message_thread_id=k.message_thread_id)
            bildirim.append(f"'{p['ad']}' için konu açıldı")
        except Exception:
            log.exception("Konu açılamadı: %s", p["ad"])
    for i in istekler:
        p = next((p for p in d["projeler"] if p["id"] == i.get("proje")), None)
        if p and p.get("konu_id"):
            continue
        try:
            k = await bot.create_forum_topic(gid, str(i.get("ad") or (p and p["ad"]) or "Yeni konu")[:128])
            if p:
                p["konu_id"] = k.message_thread_id
            else:
                d.setdefault("ayarlar", {}).setdefault("konular", {})[str(k.message_thread_id)] = k.name
            bildirim.append(f"'{k.name}' konusu açıldı")
        except Exception:
            log.exception("Konu açılamadı: %s", i)
    return bildirim, None


async def gonder(bot, gid, metin, konu_id=None, **ek):
    try:
        return await bot.send_message(gid, metin, message_thread_id=konu_id, **ek)
    except Exception:
        if konu_id is None:
            raise
        return await bot.send_message(gid, metin, **ek)  # konu kapanmış/silinmişse genele yaz


# ---------- Mesaj toplama ----------

async def grup_tasindi(update: Update, context: ContextTypes.DEFAULT_TYPE):
    """Telegram normal grubu süper gruba çevirince grubun kimliği değişir."""
    m = update.effective_message
    if m.chat.id != grup_id() or not m.migrate_to_chat_id:
        return
    async with kilit:
        d = depo.yukle()
        d["ayarlar"]["grup_id"] = m.migrate_to_chat_id
        depo.kaydet(d)
    log.info("Grup süper gruba taşındı, yeni kimlik: %s", m.migrate_to_chat_id)


async def mesaj_al(update: Update, context: ContextTypes.DEFAULT_TYPE):
    m = update.effective_message
    if not bizim_grup(update) or not m or not update.effective_user or update.effective_user.is_bot:
        return
    kisi = update.effective_user
    dosya_adi = None
    if m.document:
        dosya_adi = m.document.file_name
    elif m.photo:
        dosya_adi = f"fotograf-{m.message_id}.jpg"
    elif m.video:
        dosya_adi = m.video.file_name or f"video-{m.message_id}.mp4"
    metin = m.text or m.caption or ""
    if dosya_adi:
        metin = f"[dosya paylaştı: {dosya_adi}] {metin}".strip()
    if not metin:
        return
    konu_id = m.message_thread_id if m.is_topic_message else None
    yanit = None
    r = m.reply_to_message
    if r and r.forum_topic_created:
        # Konudaki her mesaj teknik olarak konunun açılış mesajına yanıttır; konunun adını buradan öğreniriz.
        konu_adi_ogren(konu_id, r.forum_topic_created.name)
    elif r:
        yanit = f"{r.from_user.full_name if r.from_user else '?'}: {(r.text or r.caption or '')[:200]}"
    # Süper gruplarda mesaj linki yalnızca grup üyelerine açılır.
    link = f"https://t.me/c/{str(m.chat.id).removeprefix('-100')}/{m.message_id}" if dosya_adi else None

    async with kilit:
        d = depo.yukle()
        depo.kisi_guncelle(d, str(kisi.id), kisi.full_name, kisi.username)
        depo.kaydet(d)
        depo.mesaj_kaydet(tg_id=m.message_id, kisi=str(kisi.id), ad=kisi.full_name, metin=metin,
                          zaman=m.date.astimezone(depo.TR).strftime("%Y-%m-%dT%H:%M:%S"),
                          yanit=yanit, dosya_adi=dosya_adi, link=link,
                          konu_id=konu_id, konu_adi=konu_adi(d, konu_id))

    # Her mesajdan sonra kısa bir süre beklenir; o arada yeni mesaj gelirse süre baştan başlar.
    # Böylece art arda yazılan mesajlar tek seferde analiz edilir.
    for is_ in context.job_queue.get_jobs_by_name("mesaj-sonrasi-analiz"):
        is_.schedule_removal()
    context.job_queue.run_once(analiz_zamanlayici, int(AYAR["BEKLEME_SANIYE"]), name="mesaj-sonrasi-analiz")


# ---------- Analiz ----------

async def analiz(context: ContextTypes.DEFAULT_TYPE, bos_ise_soyle=False):
    """Yeni mesajları analiz eder. bos_ise_soyle: /analiz ile istendiyse sonuç yoksa da gruba yazar."""
    gid = grup_id()
    async with kilit:
        yeni = depo.islenmemis_mesajlar()
        if not yeni or not gid:
            if bos_ise_soyle:
                await context.bot.send_message(gid, "Analiz edilecek yeni mesaj yok.")
            return
        d = depo.yukle()
        log.info("%d yeni mesaj analiz ediliyor", len(yeni))
        yetki = await konu_ac_yetkisi(context.bot, gid)
        try:
            yanit = await asyncio.to_thread(analiz_et, d, yeni, depo.onceki_mesajlar(), AYAR["CLAUDE_MODEL"],
                                            context.bot.username, yetki)
        except Exception:
            log.exception("Analiz başarısız; mesajlar bir sonraki turda tekrar denenecek")
            if bos_ise_soyle:
                await context.bot.send_message(gid, "⚠️ Analiz şu an yapılamadı, birazdan tekrar denenecek.")
            return
        konu_istekleri = [i for i in yanit["islemler"] if i.get("islem") == "konu_ac"]
        islemler = [i for i in yanit["islemler"] if i.get("islem") != "konu_ac"]
        hatalar = depo.islemleri_uygula(d, islemler)
        for h in hatalar:
            log.warning("Uygulanamayan işlem: %s", h)
        konu_bildirim, konu_uyari = await konulari_ac(context.bot, gid, d, konu_istekleri)
        zaman = depo.simdi_metin()
        d["akis"] = [{**a, "zaman": zaman} for a in yanit["akis"]] + d["akis"]
        depo.kaydet(d)
        depo.islendi_isaretle(yeni[-1]["no"])
        log.info("%d işlem uygulandı", len(islemler) - len(hatalar) + len(konu_istekleri))
        if islemler or konu_bildirim:
            hata = await asyncio.to_thread(depo.portala_aktar, d)
            if hata:
                log.error("Portal GitHub'a gönderilemedi: %s", hata)

    # Cevap, son mesajın yazıldığı konuya gider.
    konu = yeni[-1].get("konu_id")
    ozet = yanit["ozet"] + konu_bildirim
    if bos_ise_soyle and not ozet and not yanit["gruba_mesaj"]:
        await gonder(context.bot, gid, f"{len(yeni)} yeni mesaja baktım, portala işlenecek bir şey bulamadım.", konu)
    if ozet and AYAR["BILDIRIM"] == "acik":
        await gonder(context.bot, gid, "📝 Portala işledim:\n" + "\n".join(f"• {o}" for o in ozet), konu,
                     disable_notification=True)
    if yanit["gruba_mesaj"]:
        await gonder(context.bot, gid, "🤖 " + yanit["gruba_mesaj"], konu)
    if konu_uyari:
        await gonder(context.bot, gid, "ℹ️ " + konu_uyari, konu)
    for a in yanit["arastirmalar"]:
        if isinstance(a, dict) and a.get("istek"):
            asyncio.create_task(arastirma_yap(context.bot, gid, a["istek"], _ad(d, a.get("kisi")), konu))


# ---------- İnternet araştırması ----------

def _parcala(metin, boy=3900):
    """Telegram mesajı 4096 karakterle sınırlı; uzun metni paragraf sınırlarından böler."""
    parcalar = []
    while len(metin) > boy:
        kes = metin.rfind("\n", 0, boy)
        kes = kes if kes > boy // 2 else boy
        parcalar.append(metin[:kes])
        metin = metin[kes:].lstrip()
    return parcalar + [metin]


async def arastirma_yap(bot, gid, istek, isteyen, konu):
    """Uzun sürebilir; analiz kilidini tutmadan arka planda çalışır."""
    async with arastirma_sirasi:
        log.info("Araştırma başladı: %s", istek[:120])
        try:
            sonuc = await asyncio.to_thread(arastir, istek, isteyen, depo.yukle(), AYAR["CLAUDE_MODEL"])
        except Exception:
            log.exception("Araştırma başarısız")
            await gonder(bot, gid, "⚠️ Araştırmayı tamamlayamadım, biraz sonra tekrar isteyebilir misiniz?", konu)
            return
    log.info("Araştırma bitti (%d karakter)", len(sonuc))
    depo.bot_mesaji_kaydet(f"[araştırma sonucu] {sonuc}", konu)
    for i, parca in enumerate(_parcala(sonuc)):
        await gonder(bot, gid, ("🔎 " if i == 0 else "") + parca, konu, disable_web_page_preview=True)


async def analiz_zamanlayici(context: ContextTypes.DEFAULT_TYPE):
    await analiz(context)


# ---------- Hatırlatma ve günlük özet ----------

def _ad(d, kisi_id):
    k = next((k for k in d["kisiler"] if k["id"] == kisi_id), None)
    return k["ad"] if k else (kisi_id or "Sahipsiz")


async def hatirlatma_kontrol(context: ContextTypes.DEFAULT_TYPE):
    gid = grup_id()
    if not gid:
        return
    simdi = depo.simdi_metin()
    gonderilecek = []
    async with kilit:
        d = depo.yukle()
        for h in d["hatirlatmalar"]:
            if not h.get("gonderildi") and h["zaman"] <= simdi:
                h["gonderildi"] = True
                gonderilecek.append(h)
        if gonderilecek:
            depo.kaydet(d)
    for h in gonderilecek:
        kime = f" ({_ad(d, h['kisi'])})" if h.get("kisi") else ""
        p = next((p for p in d["projeler"] if p["id"] == h.get("proje")), None)
        await gonder(context.bot, gid, f"🔔 Hatırlatma{kime}: {h['metin']}", p and p.get("konu_id"))


def durum_metni(d, sadece=None):
    bugun = depo.simdi().strftime("%Y-%m-%d")
    yarin = (depo.simdi() + timedelta(days=1)).strftime("%Y-%m-%d")
    acik = [g for g in depo.tum_gorevler(d) if g.get("durum") != "tamamlandi"
            and (sadece is None or g.get("sorumlu") == sadece)]
    gruplar = [("⏰ Geciken", [g for g in acik if g.get("bitis") and g["bitis"] < bugun]),
               ("📌 Bugün", [g for g in acik if g.get("bitis") == bugun]),
               ("🗓 Yarın", [g for g in acik if g.get("bitis") == yarin])]
    satirlar = []
    for baslik, liste in gruplar:
        if liste:
            satirlar.append(f"\n{baslik}")
            satirlar += [f"• {g['baslik']} — {_ad(d, g.get('sorumlu'))}" for g in liste]
    return satirlar, len(acik)



# ---------- Komutlar ----------

async def kur(update: Update, context: ContextTypes.DEFAULT_TYPE):
    chat = update.effective_chat
    if chat.type not in (ChatType.GROUP, ChatType.SUPERGROUP):
        await update.message.reply_text("Bu komutu ekibin Telegram grubunda yazın.")
        return
    async with kilit:
        d = depo.yukle()
        mevcut = d.setdefault("ayarlar", {}).get("grup_id")
        if mevcut and mevcut != chat.id:
            await update.message.reply_text("Bu bot başka bir gruba bağlı.")
            return
        d["ayarlar"]["grup_id"] = chat.id
        depo.kaydet(d)
    log.info("Grup bağlandı: %s (%s)", chat.title, chat.id)
    await update.message.reply_text(
        "✅ Bu grup bağlandı. Bundan sonra konuşmalarınızı takip edip görevleri, tarihleri ve "
        f"projeleri portala işleyeceğim. Benimle ayrıca konuşmanıza gerek yok.\n\nPortal: {AYAR['PORTAL_URL']}\n"
        "Komutlar için /yardim")


async def yardim(update: Update, context: ContextTypes.DEFAULT_TYPE):
    await update.message.reply_text(
        "Ben Köle. Grubu takip ederim; siz normal konuşun, ben görevleri, tarihleri ve projeleri yakalayıp "
        "portala işlerim. Bana doğrudan iş de verebilirsiniz: \"Köle, şunu proje olarak gir\", "
        "\"Köle, Mert'e cuma teslim afiş görevi ekle\", \"Köle, yarın 10'da toplantıyı hatırlat\".\n"
        "Her yeni projeye grupta kendi konusunu açarım (yönetici izni gerekir).\n\n"
        "/durum — geciken ve yaklaşan işler\n"
        "/gorevlerim — bana atanmış açık işler\n"
        "/analiz — beklemeden şimdi analiz et\n"
        "/portal — portal adresi")


async def portal(update: Update, context: ContextTypes.DEFAULT_TYPE):
    await update.message.reply_text(AYAR["PORTAL_URL"])


async def durum(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not bizim_grup(update):
        return
    satirlar, acik = durum_metni(depo.yukle())
    await update.message.reply_text(("Durum:" + "\n".join(satirlar) if satirlar else "Geciken ya da yaklaşan iş yok 👍")
                                    + f"\n\nToplam açık görev: {acik}")


async def gorevlerim(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not bizim_grup(update):
        return
    d = depo.yukle()
    benim = [g for g in depo.tum_gorevler(d) if g.get("sorumlu") == str(update.effective_user.id)
             and g.get("durum") != "tamamlandi"]
    benim.sort(key=lambda g: g.get("bitis") or "9999")
    if not benim:
        await update.message.reply_text("Üzerinde açık görev yok 🎉")
        return
    await update.message.reply_text("Açık görevlerin:\n" + "\n".join(
        f"• {g['baslik']}" + (f" ({g['bitis'][8:10]}.{g['bitis'][5:7]})" if g.get("bitis") else "") for g in benim))


async def analiz_komutu(update: Update, context: ContextTypes.DEFAULT_TYPE):
    if not bizim_grup(update):
        return
    await update.message.reply_text("🔍 Analiz ediyorum…", disable_notification=True)
    await analiz(context, bos_ise_soyle=True)


def tek_kopya_kilidi():
    """Aynı anda iki bot çalışırsa Telegram ikisine de hata verir; ikinci kopya hemen kapanır."""
    kilit_soket = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        kilit_soket.bind(("127.0.0.1", 47613))
    except OSError:
        log.info("Bot zaten çalışıyor; bu kopya kapanıyor.")
        print("Bot zaten arka planda calisiyor. Bu pencereyi kapatabilirsiniz.")
        sys.exit(0)
    return kilit_soket


def main():
    _kilit = tek_kopya_kilidi()  # noqa: F841 (program boyunca açık kalmalı)
    uygulama = Application.builder().token(AYAR["TELEGRAM_BOT_TOKEN"]).build()
    uygulama.add_handler(CommandHandler(["kur", "start"], kur))
    uygulama.add_handler(CommandHandler(["yardim", "help"], yardim))
    uygulama.add_handler(CommandHandler("portal", portal))
    uygulama.add_handler(CommandHandler("durum", durum))
    uygulama.add_handler(CommandHandler("gorevlerim", gorevlerim))
    uygulama.add_handler(CommandHandler("analiz", analiz_komutu))
    uygulama.add_handler(MessageHandler(filters.StatusUpdate.MIGRATE, grup_tasindi))
    uygulama.add_handler(MessageHandler(filters.StatusUpdate.FORUM_TOPIC_CREATED, konu_acildi))
    uygulama.add_handler(MessageHandler(~filters.COMMAND & filters.ChatType.GROUPS, mesaj_al))

    is_kuyrugu = uygulama.job_queue
    is_kuyrugu.run_repeating(analiz_zamanlayici, interval=int(AYAR["ANALIZ_DAKIKA"]) * 60, first=30)
    is_kuyrugu.run_repeating(hatirlatma_kontrol, interval=60, first=10)

    log.info("Bot çalışıyor. Durdurmak için bu pencereyi kapatın.")
    uygulama.run_polling(allowed_updates=Update.ALL_TYPES)


if __name__ == "__main__":
    main()
