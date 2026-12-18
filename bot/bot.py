"""SA Proje Asistanı: Telegram grubunu dinler, konuşmaları Claude ile analiz edip
portalı günceller, hatırlatma ve günlük özet gönderir.

Çalıştırmak için: baslat.bat
"""

import asyncio
import logging
from datetime import time as saat, timedelta

from telegram import Update
from telegram.constants import ChatType
from telegram.ext import Application, CommandHandler, ContextTypes, MessageHandler, filters

import depo
from analiz import analiz_et

depo.VERI.mkdir(exist_ok=True)
logging.basicConfig(format="%(asctime)s %(levelname)s %(message)s", level=logging.INFO,
                    handlers=[logging.FileHandler(depo.KOK / "veri" / "bot.log", encoding="utf-8"),
                              logging.StreamHandler()])
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("apscheduler").setLevel(logging.WARNING)
log = logging.getLogger("bot")


def ayarlari_oku():
    ayar = {"CLAUDE_MODEL": "sonnet", "ANALIZ_DAKIKA": "10", "BEKLEME_SANIYE": "20", "GUNLUK_OZET_SAATI": "09:00",
            "PORTAL_URL": "https://serkanapp45.github.io/proje-merkezi/", "BILDIRIM": "acik"}
    for satir in (depo.KOK / ".env").read_text(encoding="utf-8").splitlines():
        if "=" in satir and not satir.lstrip().startswith("#"):
            anahtar, deger = satir.split("=", 1)
            ayar[anahtar.strip()] = deger.strip()
    return ayar


AYAR = ayarlari_oku()
kilit = asyncio.Lock()  # veri dosyasına aynı anda tek iş yazsın


def grup_id():
    return depo.yukle().get("ayarlar", {}).get("grup_id")


def bizim_grup(update: Update):
    return update.effective_chat and update.effective_chat.id == grup_id()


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
    yanit = None
    if m.reply_to_message:
        r = m.reply_to_message
        yanit = f"{r.from_user.full_name if r.from_user else '?'}: {(r.text or r.caption or '')[:200]}"
    # Süper gruplarda mesaj linki yalnızca grup üyelerine açılır.
    link = f"https://t.me/c/{str(m.chat.id).removeprefix('-100')}/{m.message_id}" if dosya_adi else None

    async with kilit:
        d = depo.yukle()
        depo.kisi_guncelle(d, str(kisi.id), kisi.full_name, kisi.username)
        depo.kaydet(d)
        depo.mesaj_kaydet(tg_id=m.message_id, kisi=str(kisi.id), ad=kisi.full_name, metin=metin,
                          zaman=m.date.astimezone(depo.TR).strftime("%Y-%m-%dT%H:%M:%S"),
                          yanit=yanit, dosya_adi=dosya_adi, link=link)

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
        try:
            yanit = await asyncio.to_thread(analiz_et, d, yeni, depo.onceki_mesajlar(), AYAR["CLAUDE_MODEL"],
                                            context.bot.username)
        except Exception:
            log.exception("Analiz başarısız; mesajlar bir sonraki turda tekrar denenecek")
            if bos_ise_soyle:
                await context.bot.send_message(gid, "⚠️ Analiz şu an yapılamadı, birazdan tekrar denenecek.")
            return
        hatalar = depo.islemleri_uygula(d, yanit["islemler"])
        for h in hatalar:
            log.warning("Uygulanamayan işlem: %s", h)
        zaman = depo.simdi_metin()
        d["akis"] = [{**a, "zaman": zaman} for a in yanit["akis"]] + d["akis"]
        depo.kaydet(d)
        depo.islendi_isaretle(yeni[-1]["no"])
        log.info("%d işlem uygulandı", len(yanit["islemler"]) - len(hatalar))
        if yanit["islemler"]:
            hata = await asyncio.to_thread(depo.portala_aktar, d)
            if hata:
                log.error("Portal GitHub'a gönderilemedi: %s", hata)

    if bos_ise_soyle and not yanit["ozet"] and not yanit["gruba_mesaj"]:
        await context.bot.send_message(gid, f"{len(yeni)} yeni mesaja baktım, portala işlenecek bir şey bulamadım.")
    if yanit["ozet"] and AYAR["BILDIRIM"] == "acik":
        await context.bot.send_message(gid, "📝 Portala işledim:\n" + "\n".join(f"• {o}" for o in yanit["ozet"]),
                                       disable_notification=True)
    if yanit["gruba_mesaj"]:
        await context.bot.send_message(gid, "🤖 " + yanit["gruba_mesaj"])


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
        await context.bot.send_message(gid, f"🔔 Hatırlatma{kime}: {h['metin']}")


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


async def gunluk_ozet(context: ContextTypes.DEFAULT_TYPE):
    gid = grup_id()
    if not gid:
        return
    d = depo.yukle()
    satirlar, acik = durum_metni(d)
    if not satirlar:
        return
    await context.bot.send_message(gid, "☀️ Günaydın! Bugünün durumu:" + "\n".join(satirlar)
                                   + f"\n\nToplam açık görev: {acik}\n{AYAR['PORTAL_URL']}")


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
        "Ben grubu sessizce takip ederim; siz normal konuşun, ben görevleri, tarihleri ve projeleri yakalarım.\n\n"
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


def main():
    uygulama = Application.builder().token(AYAR["TELEGRAM_BOT_TOKEN"]).build()
    uygulama.add_handler(CommandHandler(["kur", "start"], kur))
    uygulama.add_handler(CommandHandler(["yardim", "help"], yardim))
    uygulama.add_handler(CommandHandler("portal", portal))
    uygulama.add_handler(CommandHandler("durum", durum))
    uygulama.add_handler(CommandHandler("gorevlerim", gorevlerim))
    uygulama.add_handler(CommandHandler("analiz", analiz_komutu))
    uygulama.add_handler(MessageHandler(filters.StatusUpdate.MIGRATE, grup_tasindi))
    uygulama.add_handler(MessageHandler(~filters.COMMAND & filters.ChatType.GROUPS, mesaj_al))

    is_kuyrugu = uygulama.job_queue
    is_kuyrugu.run_repeating(analiz_zamanlayici, interval=int(AYAR["ANALIZ_DAKIKA"]) * 60, first=30)
    is_kuyrugu.run_repeating(hatirlatma_kontrol, interval=60, first=10)
    sa, dk = map(int, AYAR["GUNLUK_OZET_SAATI"].split(":"))
    is_kuyrugu.run_daily(gunluk_ozet, saat(sa, dk, tzinfo=depo.TR))

    log.info("Bot çalışıyor. Durdurmak için bu pencereyi kapatın.")
    uygulama.run_polling(allowed_updates=Update.ALL_TYPES)


if __name__ == "__main__":
    main()
