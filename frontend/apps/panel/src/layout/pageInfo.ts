// Sayfa bilgisi kataloğu: paneldeki her ekranın, sekmenin ve sayfa içi bölümün
// ne işe yaradığını detaylı biçimde açıklar.
// Yalnız `pageInfo.view` iznine sahip (veya admin) kullanıcılar üst bardaki bilgi düğmesini görür.
import { matchPath } from 'react-router';

export interface PageInfoSection {
  heading: string;
  text: string;
  /** İsteğe bağlı örnek (istek, yanıt, ayar satırı); eş aralıklı kutuda gösterilir */
  code?: string;
}

export interface PageInfoEntry {
  title: string;
  summary: string;
  sections: PageInfoSection[];
  tip?: string;
}

interface PageInfoRule {
  pattern: string;
  /** İsteğe bağlı URL sorgu eşleşmesi (?sekme=... gibi sekmeli sayfalar için) */
  query?: { key: string; value: string };
  info: PageInfoEntry;
}

const PAGE_INFO_RULES: PageInfoRule[] = [
  // Genel Bakış
  {
    pattern: '/',
    info: {
      title: 'Genel Bakış',
      summary: 'Anket çalışmalarının genel durumunu, katılım eğilimlerini, aktif anketleri ve yakın tarihli gönderimleri tek ekranda özetler.',
      sections: [
        {
          heading: 'Dönem Seçici',
          text: 'Sağ üstteki dönem seçiciyle özet kartlarının ve katılım eğilimi grafiğinin hangi tarih aralığına göre hesaplanacağını (ör. son 7 gün, son 30 gün, bu çeyrek) belirleyebilirsiniz.',
        },
        {
          heading: 'Özet Kartları (KPI)',
          text: 'Seçili dönemdeki aktif anket sayısını, gönderilen davet sayısını, tamamlanan yanıtları ve genel katılım oranını bir önceki dönemle karşılaştırmalı olarak gösterir.',
        },
        {
          heading: 'Katılım Eğilimi ve Karşılaştırma',
          text: 'Zaman içindeki yanıt ve katılım değişimini grafik veya tablo görünümünde inceleyebilirsiniz. Karşılaştırma görünümüyle farklı dönemleri veya anketleri yan yana değerlendirebilirsiniz.',
        },
        {
          heading: 'Aktif Anketler',
          text: 'Şu an yanıt toplamaya devam eden anketleri, katılım oranlarını ve kalan sürelerini listeler; satıra tıklayarak doğrudan anket detayına geçebilirsiniz.',
        },
        {
          heading: 'Son Gönderimler',
          text: 'Yakın zamanda başlatılmış veya tamamlanmış gönderim dalgalarının teslim ve katılım durumunu özetler.',
        },
        {
          heading: 'Yaklaşanlar, Otomatik Gönderimler ve Sistem Kartları',
          text: 'Sağ sütunda ileri tarihe planlanmış gönderimleri, aktif otomatik gönderim kurallarının özetini ve (admin iseniz) zamanlayıcı sağlığı, bekleyen kuyruk ile başarısız aksiyon tetikleyicilerini yeniden deneme kontrollerini görebilirsiniz.',
        },
      ],
    },
  },

  // Anketler ve Şablonlar
  {
    pattern: '/anketler/:id/duzenle',
    info: {
      title: 'Anket Düzenleyici',
      summary: 'Anketin sorularını, soru tiplerini, mantık (dallanma) kurallarını ve genel ayarlarını görsel olarak tasarlamanızı sağlar.',
      sections: [
        {
          heading: 'Üst Araç Çubuğu ve Çakışma Koruması',
          text: 'Anket adını düzenleyebilir, otomatik kayıt durumunu izleyebilir, Önizleme ile gerçek doldurma ekranını birebir test edebilir, şablon olarak kaydedebilir ve anketi yayına/gönderime hazırlayabilirsiniz. Aynı anketi başka bir yönetici sizden sonra kaydettiyse (409 çakışması) otomatik kayıt durur; pencere "Son hali yükle" veya "Benimkini yine de kaydet" seçeneğini sunar.',
        },
        {
          heading: 'Soru Paleti ve Soru Bankası (Sol Panel)',
          text: '17 soru tipini (tek seçim, çoklu seçim, açılır liste, Evet/Hayır, 1–5 ölçek, yıldız, NPS 0–10, semantik fark, matris, sıralama, kısa/uzun metin, çoklu metin, tekrarlanan liste, fotoğraf [en fazla 3 görsel, otomatik WebP sıkıştırmalı], sayı ve tarih) veya Soru Bankası’ndaki hazır soruları buradan tuvale ekleyebilirsiniz.',
        },
        {
          heading: 'Soru Tuvali (Orta Alan)',
          text: 'Eklenen soruları ve sayfa/bölüm ayraçlarını sürükle-bırak ile yeniden sıralayabilir, kopyalayabilir veya silebilirsiniz. Bir soruya tıkladığınızda sağ panelde o sorunun ayarları açılır.',
        },
        {
          heading: 'Ayarlar ve Mantık Sekmeleri (Sağ Panel)',
          text: 'Ayarlar sekmesinden zorunluluk, seçenek listesi, ölçek uç metinleri ve anketin gizlilik/süre tercihlerini belirleyebilirsiniz. Mantık sekmesinden verilen cevaba göre başka bir soruya atlama veya soru gösterme/gizleme kuralları kurabilirsiniz.',
        },
        {
          heading: 'Sorunlar (Doğrulama) Paneli',
          text: 'Eksik soru metni, boş seçenek veya çelişkili mantık kuralı gibi yayınlamayı engelleyen hataları listeler; tıklayarak ilgili soruya doğrudan odaklanabilirsiniz.',
        },
      ],
      tip: 'Değişiklikler otomatik olarak taslağa kaydedilir. Yayındaki veya yanıt almış bir anketin soru yapısı veri tutarlılığı için kilitlenir.',
    },
  },
  {
    pattern: '/anketler/yeni',
    info: {
      title: 'Yeni Anket Oluştur',
      summary: 'Boş bir taslakla, hazır bir şablondan kopyalayarak veya Excel dosyasından soru aktararak yeni bir anket başlatmanızı sağlar.',
      sections: [
        {
          heading: 'Başlangıç Yöntemi',
          text: 'Sıfırdan boş anket oluşturabilir, kurum şablonlarından birini seçebilir ya da standart Excel formatından soruları doğrudan içeri aktarabilirsiniz.',
        },
        {
          heading: 'Temel Bilgiler ve Gizlilik',
          text: 'Anket başlığı, kategorisi ve gizlilik türü (Anonim veya İsimli) bu adımda belirlenir. Anonim anketlerde yanıtlar katılımcı kimliğinden bağımsız saklanır.',
        },
      ],
    },
  },
  {
    pattern: '/anketler/:id',
    info: {
      title: 'Anket Detayı',
      summary: 'Seçili anketin özet bilgilerini, yaşam döngüsü eylemlerini ve bu ankete bağlı tüm gönderim dalgalarını yönetmenizi sağlar.',
      sections: [
        {
          heading: 'Durumlar',
          text: "• Taslak: henüz yayınlanmadı. Yalnız taslak (ve hiç gönderilmemiş planlı) anket silinebilir.\n• Planlı: yayınlandı, gönderimin başlama saati bekleniyor. Planlı gönderimi yoksa \"Yayında: henüz gönderim yapılmadı\" görünür.\n• Aktif: gönderim başladı, cevaplar son güne kadar alınır. Sistem başlama saatinde kendisi geçirir.\n• Bitti: son gün geçti, herkes doldurdu ya da elle bitirildi; yeni cevap alınmaz. Açık gönderimi, etkin tekrarlayan tanımı ya da etkin otomatik kuralı olan anket kapanmaz. Gönderimi uzatınca yeniden Aktif olur.\n• Arşiv: elle arşivlenir, listede gizlenir; rapor açık kalır. \"Arşivden çıkar\" ile Bitti'ye döner.",
        },
        {
          heading: 'Üst Başlık ve Hızlı Eylemler',
          text: 'Anketin durumunu (Taslak, Planlı, Aktif, Bitti, Arşiv), gizlilik rozetini ve hızlı işlem düğmelerini (Düzenle, Gönder, Rapor, Kopyala, Şablon Yap, Arşivle) barındırır.',
        },
        {
          heading: 'Genel Sekmesi, Sürümler ve Rapor Erişimi',
          text: 'Anketin açıklamasını, kategorisini, soru sayısını, gizlilik eşiğini, tarihlerini ve yayınlanmış/taslak sürümler listesini gösterir. Anket sahibi veya süper yönetici iseniz Rapor Erişimi kartından raporu tüm yetkili yöneticilere açık bırakabilir ya da özel (kısıtlı) yapıp yalnız seçtiğiniz izleyici yöneticilere açabilirsiniz.',
        },
        {
          heading: 'Gönderimler Sekmesi',
          text: 'Bu anket için başlatılmış tüm tek seferlik, tekrarlayan ve otomatik gönderim dalgalarını listeler; her dalganın katılım durumunu görüp detayına gidebilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/anketler',
    info: {
      title: 'Anketlerim',
      summary: 'Oluşturduğunuz veya yetkiniz dahilindeki tüm anketleri listelemenizi, filtrelemenizi ve toplu işlemler yapmanızı sağlar.',
      sections: [
        {
          heading: 'Durumlar',
          text: "• Taslak: henüz yayınlanmadı. Yalnız taslak (ve hiç gönderilmemiş planlı) anket silinebilir.\n• Planlı: yayınlandı, gönderimin başlama saati bekleniyor. Planlı gönderimi yoksa \"Yayında: henüz gönderim yapılmadı\" görünür.\n• Aktif: gönderim başladı, cevaplar son güne kadar alınır. Sistem başlama saatinde kendisi geçirir.\n• Bitti: son gün geçti, herkes doldurdu ya da elle bitirildi; yeni cevap alınmaz. Açık gönderimi, etkin tekrarlayan tanımı ya da etkin otomatik kuralı olan anket kapanmaz. Gönderimi uzatınca yeniden Aktif olur.\n• Arşiv: elle arşivlenir, listede gizlenir; rapor açık kalır. \"Arşivden çıkar\" ile Bitti'ye döner.",
        },
        {
          heading: 'Durum Sekmeleri',
          text: 'Tümü, Taslak, Planlı, Aktif, Bitti ve Arşiv sekmeleriyle anketleri yaşam döngüsüne göre ayırabilirsiniz.',
        },
        {
          heading: 'Arama ve Filtre Çubuğu',
          text: 'Anket adı, kategori, gizlilik türü (anonim/isimli) ve sıralama ölçütleriyle listeyi daraltabilirsiniz. Tablo veya kart görünümü arasında geçiş yapabilirsiniz.',
        },
        {
          heading: 'Anket Listesi ve Satır İşlemleri',
          text: 'Her satırda anketin durumu, katılım ilerlemesi ve son günü görünür. Satır menüsünden düzenleme, gönderim başlatma, kopyalama, rapora gitme veya arşivleme yapabilirsiniz.',
        },
        {
          heading: 'Toplu İşlem Çubuğu',
          text: 'Birden fazla anketi seçtiğinizde toplu arşivleme veya silme gibi işlemleri tek seferde uygulayabilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/sablonlar',
    info: {
      title: 'Şablonlar',
      summary: 'Kurumda tekrar tekrar kullanılan anket yapılarını standart şablonlar hâlinde saklamanızı ve yeni anketlerde kullanmanızı sağlar.',
      sections: [
        {
          heading: 'Kategori Gezgini (Sol Menü)',
          text: 'Şablonları konularına (ör. Çalışan Memnuniyeti, Müşteri Deneyimi, Eğitim Değerlendirme) göre filtrelemenizi sağlar.',
        },
        {
          heading: 'Şablon Kartları ve Önizleme Çekmecesi',
          text: 'Her şablonun soru sayısını ve tahmini süresini görebilir, üzerine tıklayarak tüm soruları önizleme çekmecesinde inceleyebilirsiniz.',
        },
        {
          heading: 'Şablonu Kullan ve Yönet',
          text: '"Bu şablonu kullan" ile tek tıkla yeni bir anket taslağı açabilirsiniz. Yetkiniz varsa yeni şablon ekleyebilir, mevcut şablonları düzenleyebilir veya silebilirsiniz.',
        },
      ],
    },
  },

  // Gönderimler
  {
    pattern: '/gonderimler/yeni',
    info: {
      title: 'Yeni Gönderim Sihirbazı',
      summary: 'Bir anketi hedef kitleye SMS, WhatsApp veya e-posta üzerinden göndermek için 5 adımlı yapılandırma sunar.',
      sections: [
        {
          heading: 'Kanal seçimi ve yedek kanal',
          text: "Sıralı gönderimde (ör. SMS → WhatsApp → E-posta) her kişiye tek davet gider: sıradaki ilk uygun kanal kullanılır.\nGöndermeden önce atlanır:\n• SMS: SMS izni yok, numara daha önce \"geçersiz\" çıktı ya da telefon yok.\n• WhatsApp: izin yok, WhatsApp kapalı ya da onaylı şablon yok, numara daha önce \"geçersiz\" çıktı ya da son 14 günde \"WhatsApp'ta yok\" çıktı.\n• E-posta: izin ya da adres yok, adres engel listesinde, e-posta hesabı kapalı.\n• Kişi pasifse hiçbir kanaldan gitmez.\nİzin anahtarları ile numara/adres engelleri ayrıdır: engeller Kişiler'de kişinin kartında görünür, \"Engeli kaldır\" ile ya da numara/adres düzeltilince kalkar.\nGönderdikten sonra hata gelirse:\n• SMS \"geçersiz numara\": WhatsApp da atlanır (aynı numara), e-postaya geçilir.\n• SMS operatör reddi / ulaşmadı: WhatsApp denenir.\n• WhatsApp'ta yok, şablon reddi, ulaşmadı: sıradakine geçilir (\"yok\" ise numara 14 gün WhatsApp'a kapanır).\n• Geçici hatalar aynı kanaldan artan aralıkla en çok 3 kez denenir.\n\"Hepsinden gönder\" modunda uygun her kanaldan aynı link gider; biri başarısız olursa geçiş yapılmaz.",
        },
        {
          heading: '1. Adım — Anket Seçimi',
          text: 'Gönderilecek anketi seçer ve gönderim dalgasına açıklayıcı bir ad verirsiniz.',
        },
        {
          heading: '2. Adım — Hedef Kitle',
          text: 'Birim ağacından, gruplardan veya kişi listesinden alıcıları seçersiniz. Hariç Tutma kutusuyla belirli kişileri gönderim dışı bırakabilirsiniz.',
        },
        {
          heading: '3. Adım — Kanal ve Mesaj',
          text: 'SMS, WhatsApp ve/veya e-posta kanallarını sıralı (önce biri, ulaşmazsa yedek kanal) ya da paralel modda seçersiniz. Hazır mesaj şablonunu veya e-posta konu/gövdesini uyarlayabilir, dinamik değişkenleri önizleyebilir ve kendi numaranıza/e-postanıza test gönderimi yapabilirsiniz.',
        },
        {
          heading: '4. Adım — Zamanlama ve Hatırlatma',
          text: 'Gönderimin hemen mi yoksa ileri bir tarihte mi başlayacağını, bitiş tarihini ve yanıt vermeyenlere otomatik hatırlatma kurallarını belirlersiniz.',
        },
        {
          heading: '5. Adım — Özet ve Başlatma',
          text: 'Sağdaki özet paneli ve son kontrol ekranında toplam alıcı sayısını, iletişim bilgisi eksik olduğu için ulaşılamayacak kişileri görüp gönderimi onaylarsınız.',
        },
      ],
      tip: 'İlerleme sırasında başka sayfaya geçerseniz gönderim otomatik olarak taslak kaydedilir. İsimli anket gönderimi için ayrıca "İsimli gönderim" yetkisi gerekir; her kanalın kendi kullanım izni ayrı kontrol edilir.',
    },
  },
  {
    pattern: '/gonderimler/tekrarlayan/:id',
    info: {
      title: 'Tekrarlayan Gönderim Detayı',
      summary: 'Düzenli periyotlarla çalışan tekrarlayan bir gönderim planının kurallarını ve ürettiği dalgaları incelemenizi sağlar.',
      sections: [
        {
          heading: 'Durumlar',
          text: "• Etkin: her dönem vakti gelince yeni gönderim açılır.\n• Duraklatıldı: elle duraklatıldı.\n• Duraklatıldı: yetki — tanımlayanın yetkisi ya da kapsamı yetmiyor veya hesabı pasif (sistem durdurur).\n• Duraklatıldı: anket — anket silindi, arşivlendi ya da yayında değil (sistem durdurur).\nSebep düzelince elle \"Sürdür\"; kaçan dönemler topluca açılmaz.\n• Bitti: elle bitirildi (geri alınamaz) ya da bitiş koşulu doldu; açılmış gönderimler sürer.\n\"Son dönem atlandı\" notu: kitle eşik altında ya da boştu, ayar geçersizdi (ör. WhatsApp kapalı) veya sunucu kapalıydı; tekrarlama devam eder.",
        },
        {
          heading: 'Plan Özeti ve Periyot',
          text: 'Gönderimin hangi aralıkla (haftalık, aylık, çeyreklik vb.) tekrarlandığını, bir sonraki çalışma zamanını ve hedef kitle tanımını gösterir.',
        },
        {
          heading: 'Durum Kontrolleri',
          text: 'Planı geçici olarak duraklatabilir, yeniden başlatabilir veya kalıcı olarak sonlandırabilirsiniz.',
        },
        {
          heading: 'Geçmiş Dalgalar',
          text: 'Bu planın bugüne kadar otomatik olarak oluşturduğu her gönderim dalgasını ve katılım oranını listeler.',
        },
      ],
    },
  },
  {
    pattern: '/gonderimler/tekrarlayan',
    info: {
      title: 'Tekrarlayan Gönderimler',
      summary: 'Belirli aralıklarla (ör. her ayın ilk günü) otomatik olarak yeni gönderim dalgası başlatan planları yönetmenizi sağlar.',
      sections: [
        {
          heading: 'Durumlar',
          text: "• Etkin: her dönem vakti gelince yeni gönderim açılır.\n• Duraklatıldı: elle duraklatıldı.\n• Duraklatıldı: yetki — tanımlayanın yetkisi ya da kapsamı yetmiyor veya hesabı pasif (sistem durdurur).\n• Duraklatıldı: anket — anket silindi, arşivlendi ya da yayında değil (sistem durdurur).\nSebep düzelince elle \"Sürdür\"; kaçan dönemler topluca açılmaz.\n• Bitti: elle bitirildi (geri alınamaz) ya da bitiş koşulu doldu; açılmış gönderimler sürer.\n\"Son dönem atlandı\" notu: kitle eşik altında ya da boştu, ayar geçersizdi (ör. WhatsApp kapalı) veya sunucu kapalıydı; tekrarlama devam eder.",
        },
        {
          heading: 'Üst Sekmeler',
          text: 'Gönderimler, Tekrarlayan Gönderimler ve Otomatik Gönderimler ekranları arasında hızlıca geçiş yapabilirsiniz.',
        },
        {
          heading: 'Plan Listesi ve Detay Çekmecesi',
          text: 'Aktif, duraklatılmış ve tamamlanmış tekrarlayan planları görürsünüz. Bir satıra tıklayarak sağdan açılan çekmecede plan ayarlarını ve geçmiş çalışmalarını inceleyebilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/gonderimler/otomatik/yeni',
    info: {
      title: 'Yeni Otomatik Gönderim Kuralı',
      summary: 'Belirli bir kurum olayı gerçekleştiğinde (ör. satış, servis kapanışı) ilgili kişiye otomatik anket gönderen kuralı 6 adımda oluşturur.',
      sections: [
        {
          heading: '1. ve 2. Adım — Anket ve Tetikleyici',
          text: 'Gönderilecek isimli anketi seçip kurala ad verirsiniz; ardından hangi olay türünde ve hangi birim/rol kapsamında devreye gireceğini belirlersiniz.',
        },
        {
          heading: '3. ve 4. Adım — Zamanlama ve Kurallar',
          text: 'Olaydan kaç saat/gün sonra davet gideceğini, aynı kişiye tekrar anket gönderilmemesi için sıklık/soğuma sınırını, link geçerlilik gününü ve otomatik hatırlatmayı ayarlarsınız.',
        },
        {
          heading: '5. ve 6. Adım — Kanal, Mesaj ve Özet',
          text: 'SMS, WhatsApp ve e-posta kanallarını (sıralı veya paralel) ve mesaj şablonunu/metnini seçip son özette kuralı taslak olarak kaydedebilir veya hemen etkinleştirebilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/gonderimler/otomatik/:id/duzenle',
    info: {
      title: 'Otomatik Gönderim Kuralını Düzenle',
      summary: 'Mevcut bir otomatik gönderim kuralının 6 adımlı (Anket, Tetikleyici, Zamanlama, Kurallar, Kanal ve Mesaj, Özet) ayarlarını güncellemenizi sağlar.',
      sections: [
        {
          heading: 'Kural Adımları',
          text: 'Anket, tetikleyici, gecikme, soğuma/hatırlatma kuralları ve kanal/mesaj adımları arasında gezerek gerekli değişiklikleri yapabilirsiniz.',
        },
        {
          heading: 'Geçerlilik',
          text: 'Kaydedilen değişiklikler yeni gelen olaylarda hemen uygulanır; daha önce kuyruğa alınmış davetleri geriye dönük değiştirmez.',
        },
      ],
    },
  },
  {
    pattern: '/gonderimler/otomatik/:id',
    info: {
      title: 'Otomatik Gönderim Kuralı Detayı',
      summary: 'Seçili otomatik gönderim kuralının çalışmasını, olay günlüğünü, performansını ve müşteri takip kayıtlarını yönetmenizi sağlar.',
      sections: [
        {
          heading: 'Durumlar',
          text: "• Taslak: olay işlemez.\n• Aktif: kurala uyan her işlem için o kişiye tek kişilik gönderim planlanır. Anonim ankette gönderim anonimdir: hatırlatma ve iletişim onayı yoktur, kimin yanıtladığı gösterilmez.\n• Duraklatıldı: yeni işlem davet oluşturmaz, bekleyen davetler gönderilmez. Bantta sebep yazar: \"{ad} duraklattı\" (elle) ya da \"Sistem duraklattı\" (kural sahibi anketin sahibi değil ya da gönderim yetkisi yok). \"Devam ettir\" kuralı yeniden denetler.\nOlay günlüğü sonucu: Davet planlandı · Gönderildi · Dolduruldu (yalnız isimli ankette) · Atlandı.\nAtlama sebepleri: sıklık sınırı (bu kuraldan son N günde davet aldı) · yakın zamanda anket aldı · telefon yok · izin yok (kişi pasif ya da seçili kanalların hiçbirine izni/adresi yok) · süzgece uymadı (birim, işlem türü, kaçıncı işlem, kişi türü, kapsam ya da anket artık yayında değil) · kural duraklatılmış.",
        },
        {
          heading: 'Takip listesi',
          text: "Takip listesi: Yeni · Arandı · Çözüldü. Elle değişir, her değişiklik kaydedilir. Yalnız anket sonundaki \"İletişime geçelim mi?\" sorusuna Evet diyen müşteriler listelenir (anonim ankette bu soru sorulmaz).",
        },
        {
          heading: 'Kanal seçimi ve yedek kanal',
          text: "Sıralı gönderimde (ör. SMS → WhatsApp → E-posta) her kişiye tek davet gider: sıradaki ilk uygun kanal kullanılır.\nGöndermeden önce atlanır:\n• SMS: SMS izni yok, numara daha önce \"geçersiz\" çıktı ya da telefon yok.\n• WhatsApp: izin yok, WhatsApp kapalı ya da onaylı şablon yok, numara daha önce \"geçersiz\" çıktı ya da son 14 günde \"WhatsApp'ta yok\" çıktı.\n• E-posta: izin ya da adres yok, adres engel listesinde, e-posta hesabı kapalı.\n• Kişi pasifse hiçbir kanaldan gitmez.\nİzin anahtarları ile numara/adres engelleri ayrıdır: engeller Kişiler'de kişinin kartında görünür, \"Engeli kaldır\" ile ya da numara/adres düzeltilince kalkar.\nGönderdikten sonra hata gelirse:\n• SMS \"geçersiz numara\": WhatsApp da atlanır (aynı numara), e-postaya geçilir.\n• SMS operatör reddi / ulaşmadı: WhatsApp denenir.\n• WhatsApp'ta yok, şablon reddi, ulaşmadı: sıradakine geçilir (\"yok\" ise numara 14 gün WhatsApp'a kapanır).\n• Geçici hatalar aynı kanaldan artan aralıkla en çok 3 kez denenir.\n\"Hepsinden gönder\" modunda uygun her kanaldan aynı link gider; biri başarısız olursa geçiş yapılmaz.",
        },
        {
          heading: 'Üst Eylemler',
          text: 'Kuralı düzenleyebilir, geçici olarak duraklatıp yeniden başlatabilir ve gerçek veri etkilemeden Test Olayı göndererek akışı doğrulayabilirsiniz.',
        },
        {
          heading: 'Genel Sekmesi',
          text: 'Kuralın tetikleyici olayını, gecikme/soğuma ayarlarını, bağlı anketini ve mesaj özetini görüntüler.',
        },
        {
          heading: 'Olay Günlüğü Sekmesi',
          text: 'Sisteme düşen her tetikleyici olayın durumunu (gönderildi, soğuma nedeniyle atlandı, hata aldı vb.) tarih ve kişi bazında listeler.',
        },
        {
          heading: 'Teslim ve Katılım Sekmesi',
          text: 'Kural üzerinden giden toplam davet, teslimat ve yanıt istatistiklerini dönem bazında özetler.',
        },
        {
          heading: 'Takip Listesi Sekmesi',
          text: 'Yalnızca "Müşteri takibi" yetkisi olanlara görünür. Düşük puan veya olumsuz geri bildirim veren müşterileri arama/takip durumlarıyla birlikte yönetmenizi sağlar.',
        },
      ],
    },
  },
  {
    pattern: '/gonderimler/otomatik',
    info: {
      title: 'Otomatik Gönderimler',
      summary: 'Olay tabanlı otomatik anket gönderim kurallarını tek ekranda listeler ve yönetmenizi sağlar.',
      sections: [
        {
          heading: 'Durumlar',
          text: "• Taslak: olay işlemez.\n• Aktif: kurala uyan her işlem için o kişiye tek kişilik gönderim planlanır. Anonim ankette gönderim anonimdir: hatırlatma ve iletişim onayı yoktur, kimin yanıtladığı gösterilmez.\n• Duraklatıldı: yeni işlem davet oluşturmaz, bekleyen davetler gönderilmez. Bantta sebep yazar: \"{ad} duraklattı\" (elle) ya da \"Sistem duraklattı\" (kural sahibi anketin sahibi değil ya da gönderim yetkisi yok). \"Devam ettir\" kuralı yeniden denetler.\nOlay günlüğü sonucu: Davet planlandı · Gönderildi · Dolduruldu (yalnız isimli ankette) · Atlandı.\nAtlama sebepleri: sıklık sınırı (bu kuraldan son N günde davet aldı) · yakın zamanda anket aldı · telefon yok · izin yok (kişi pasif ya da seçili kanalların hiçbirine izni/adresi yok) · süzgece uymadı (birim, işlem türü, kaçıncı işlem, kişi türü, kapsam ya da anket artık yayında değil) · kural duraklatılmış.",
        },
        {
          heading: 'Kural Listesi',
          text: 'Her kuralın adını, bağlı olduğu olay türünü, durumunu (Aktif / Duraklatıldı / Taslak) ve toplam gönderim sayısını gösterir.',
        },
        {
          heading: 'Hızlı İşlemler',
          text: 'Yeni kural oluşturabilir, mevcut kuralları duraklatıp devam ettirebilir veya detay sayfasına geçerek olay günlüğünü inceleyebilirsiniz.',
        },
      ],
      tip: 'Otomatik gönderimler her zaman isimli anket olarak çalışır; bu sayfayı yönetmek için ilgili yetkiler gerekir.',
    },
  },
  {
    pattern: '/gonderimler/:id',
    info: {
      title: 'Gönderim Detayı',
      summary: 'Tek bir gönderim dalgasının teslimat hunisini, katılım oranını, başarısız mesajlarını ve hatırlatmalarını canlı olarak izlemenizi sağlar.',
      sections: [
        {
          heading: 'Durumlar',
          text: "• Taslak: sihirbaz yarım kaldı ya da plan iptal edildi. Yalnız taslak silinebilir.\n• Planlandı: başlama saati bekleniyor. \"İptal\" taslağa döndürür, anket yayında kalır.\n• Gönderiliyor: davetler kuyruğa alındı; bitiş gününe kadar açık kalır (mesajların hepsi gitse de).\n• Tamamlandı: bitiş geçti ya da herkes doldurdu. Kuyrukta bekleyen mesajlar silinir. \"Uzat\" ile yeniden açılır.\n• Durduruldu: elle durduruldu; gönderilmemiş mesajlar silinir, link yeni cevap almaz.",
        },
        {
          heading: 'Teslim ve katılım',
          text: "Teslim (mesaj): Kuyrukta → Gönderildi (operatöre / Meta'ya iletildi) → İletildi (telefona ulaştı); WhatsApp'ta ayrıca Okundu. Başarısız: sebebiyle yazılır (geçersiz numara, operatör reddi, izin yok, WhatsApp'ta yok…); \"Tekrar dene\" yeniden kuyruğa alır.\nKatılım (isimli gönderimde): Doldurdu · Doldurmadı (açtı ya da başladı da buraya sayılır) · Süresi doldu. Anonim gönderimde kişi bazında katılım gösterilmez.",
        },
        {
          heading: 'Kanal seçimi ve yedek kanal',
          text: "Sıralı gönderimde (ör. SMS → WhatsApp → E-posta) her kişiye tek davet gider: sıradaki ilk uygun kanal kullanılır.\nGöndermeden önce atlanır:\n• SMS: SMS izni yok, numara daha önce \"geçersiz\" çıktı ya da telefon yok.\n• WhatsApp: izin yok, WhatsApp kapalı ya da onaylı şablon yok, numara daha önce \"geçersiz\" çıktı ya da son 14 günde \"WhatsApp'ta yok\" çıktı.\n• E-posta: izin ya da adres yok, adres engel listesinde, e-posta hesabı kapalı.\n• Kişi pasifse hiçbir kanaldan gitmez.\nİzin anahtarları ile numara/adres engelleri ayrıdır: engeller Kişiler'de kişinin kartında görünür, \"Engeli kaldır\" ile ya da numara/adres düzeltilince kalkar.\nGönderdikten sonra hata gelirse:\n• SMS \"geçersiz numara\": WhatsApp da atlanır (aynı numara), e-postaya geçilir.\n• SMS operatör reddi / ulaşmadı: WhatsApp denenir.\n• WhatsApp'ta yok, şablon reddi, ulaşmadı: sıradakine geçilir (\"yok\" ise numara 14 gün WhatsApp'a kapanır).\n• Geçici hatalar aynı kanaldan artan aralıkla en çok 3 kez denenir.\n\"Hepsinden gönder\" modunda uygun her kanaldan aynı link gider; biri başarısız olursa geçiş yapılmaz.",
        },
        {
          heading: 'Üst Başlık ve Dalga Eylemleri',
          text: 'Dalganın durumunu, gizlilik türünü ve kullanılan kanalları gösterir. Duruma göre Hatırlat, Süreyi Uzat, Durdur, Düzenle veya İptal Et işlemlerini buradan yapabilirsiniz.',
        },
        {
          heading: 'Teslimat Hunisi Kartı',
          text: 'Hedeflenen, gönderilen, iletilen, tıklanan/açılan ve tamamlanan kişi sayılarını kanal kırılımıyla birlikte adım adım gösterir.',
        },
        {
          heading: 'Başarısız Mesajlar Kartı',
          text: 'Geçersiz numara, engelli adres veya servis hatası nedeniyle iletilemeyen gönderimleri listeler; nedeni inceleyip gerekirse yeniden deneme yapabilirsiniz.',
        },
        {
          heading: 'Katılımcı / Teslim Listesi Kartı',
          text: 'İsimli anketlerde kimlerin yanıtladığını veya beklemede olduğunu, anonim anketlerde ise yalnızca teslimat durumunu (yanıt içeriği olmadan) gösterir.',
        },
        {
          heading: 'Katılım, Hatırlatmalar ve Dalga Bilgileri (Sağ Sütun)',
          text: 'Anlık katılım oranını (anonim ankette eşik altındaysa kilitli görünür), planlanmış veya gönderilmiş hatırlatmaları ve dalganın başlangıç/bitiş/eşik bilgilerini sunar.',
        },
      ],
    },
  },
  {
    pattern: '/gonderimler',
    info: {
      title: 'Gönderimler',
      summary: 'Tüm anket gönderim dalgalarını takip etmenizi, filtrelemenizi ve yeni gönderim başlatmanızı sağlar.',
      sections: [
        {
          heading: 'Durumlar',
          text: "• Taslak: sihirbaz yarım kaldı ya da plan iptal edildi. Yalnız taslak silinebilir.\n• Planlandı: başlama saati bekleniyor. \"İptal\" taslağa döndürür, anket yayında kalır.\n• Gönderiliyor: davetler kuyruğa alındı; bitiş gününe kadar açık kalır (mesajların hepsi gitse de).\n• Tamamlandı: bitiş geçti ya da herkes doldurdu. Kuyrukta bekleyen mesajlar silinir. \"Uzat\" ile yeniden açılır.\n• Durduruldu: elle durduruldu; gönderilmemiş mesajlar silinir, link yeni cevap almaz.",
        },
        {
          heading: 'Gönderim Sekmeleri',
          text: 'Tek seferlik gönderimler, Tekrarlayan gönderimler ve Otomatik gönderimler arasında geçiş yapabilirsiniz.',
        },
        {
          heading: 'Filtre Çubuğu',
          text: 'Dalga adı, durum (Planlı, Gönderiliyor, Aktif, Tamamlandı, Durduruldu), kanal (SMS, WhatsApp, E-posta) ve anket bazında arama yapabilirsiniz.',
        },
        {
          heading: 'Gönderim Listesi',
          text: 'Her dalganın alıcı sayısını, teslimat ve katılım oranını, kanallarını ve tarih bilgilerini özetler. Satıra tıklayarak dalga detayına ulaşabilirsiniz.',
        },
      ],
    },
  },

  // Raporlar
  {
    pattern: '/raporlar/:id',
    query: { key: 'sekme', value: 'sorular' },
    info: {
      title: 'Rapor Detayı · Sorular Sekmesi',
      summary: 'Anketteki her bir sorunun yanıt dağılımını, ortalama/NPS skorlarını ve grafiklerini soru bazında analiz etmenizi sağlar.',
      sections: [
        {
          heading: 'Soru Kartları ve Grafikler',
          text: 'Soru tipine uygun grafikler (yatay çubuk, sütun, yığılmış çubuk, NPS göstergesi), "Diğer" metin yanıtları ve yüzdelik/adet dağılım tabloları bölüm başlıkları altında otomatik oluşturulur. Düşük performanslı bir sorudan doğrudan aksiyon başlatabilirsiniz.',
        },
        {
          heading: 'Fotoğraf Galerisi ve Tekil WebP İndirme',
          text: 'Fotoğraf sorularında katılımcıların yüklediği görseller küçük önizleme (thumbnail) olarak listelenir; tıklayarak sayfa içinde tam boy inceleyebilirsiniz. "Rapor dışa aktar" yetkiniz varsa her fotoğrafı yetki kontrollü tekil WebP dosyası olarak indirebilirsiniz.',
        },
        {
          heading: 'Metin Sorularından Yorumlara Geçiş',
          text: 'Açık uçlu metin sorularında doğrudan Yorumlar sekmesine o soru filtreli olarak geçebilirsiniz.',
        },
        {
          heading: 'Cevaplayanlar Dökümü (Yetkiye Bağlı)',
          text: 'İsimli anketlerde ve "Soru bazlı döküm" yetkiniz varsa belirli bir seçeneği kimlerin işaretlediğini gerekçe ve ek doğrulama ile görüntüleyebilirsiniz.',
        },
        {
          heading: 'Üst Çubuk (Dalga Filtresi, Erişim ve Dışa Aktarma)',
          text: 'Raporu tüm dalgalar veya tek bir gönderim dalgası için filtreleyebilir, anket sahibi/süper yöneticiyseniz erişim ayarlarına gidebilir, yetkiniz varsa Excel (XLSX) veya yazdırılabilir PDF çıktısı alabilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/raporlar/:id',
    query: { key: 'sekme', value: 'kirilimlar' },
    info: {
      title: 'Rapor Detayı · Kırılımlar Sekmesi',
      summary: 'Anket sonuçlarını birim, bayi, rol veya grup bazında karşılaştırmalı olarak incelemenizi sağlar.',
      sections: [
        {
          heading: 'Kırılım Boyutu Seçimi',
          text: 'Sonuçları organizasyon birimlerine, bayi/şubelere veya kişi rollerine göre kırarak hangi grupların yüksek veya düşük puan verdiğini görebilirsiniz.',
        },
        {
          heading: 'Gizlilik Eşiği ve Tamamlayıcı Gizleme Koruması',
          text: 'Anonim anketlerde yanıt sayısı gizlilik eşiğinin altında kalan birimler otomatik gizlenir; tek satırın gizlenmesiyle toplam farkından çıkarım yapılamaması için iki yönlü tamamlayıcı gizleme uygulanır.',
        },
        {
          heading: 'Aksiyon Başlatma',
          text: 'Düşük performans gösteren bir birim veya soru için doğrudan Aksiyonlar modülüne bağlı iyileştirme görevi açabilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/raporlar/:id',
    query: { key: 'sekme', value: 'yorumlar' },
    info: {
      title: 'Rapor Detayı · Yorumlar Sekmesi',
      summary: 'Açık uçlu sorulara verilen metin yanıtlarını maskeli veya yetkiye bağlı olarak ham hâliyle okumanızı, aramanızı ve incelemenizi sağlar.',
      sections: [
        {
          heading: 'Soru Seçici, Arama ve Sıralama',
          text: 'Yorumları açık uçlu soru bazında seçebilir ve metin içinde arayabilirsiniz. İsimli anketlerde sıralama seçenekleri açılır; anonim anketlerde zaman üzerinden kimlik çıkarımını önlemek için yalnız karışık sıra kullanılır.',
        },
        {
          heading: 'Otomatik Kişisel Veri Maskeleme',
          text: 'Yorumların içinde geçen ad, telefon veya e-posta gibi kişisel veriler varsayılan görünümde otomatik maskelenerek ([isim gizlendi], [telefon gizlendi] vb.) vurgulu gösterilir.',
        },
        {
          heading: 'Tekil ve Toplu Ham Yorum Erişimi (Hassas Yetki)',
          text: '"Ham yorumları görme" yetkisi olan kullanıcılar ek doğrulama (2FA step-up) ve gerekçe girerek tek bir yorumun ya da "Hepsinin ham hâlini göster" ile sayfadaki tüm yorumların ham metnini tek denetim kaydıyla açabilir ve dilediğinde yeniden maskeleyebilir.',
        },
      ],
    },
  },
  {
    pattern: '/raporlar/:id',
    query: { key: 'sekme', value: 'kisiler' },
    info: {
      title: 'Rapor Detayı · Kişiler Sekmesi',
      summary: 'İsimli anketlerde her bir katılımcının verdiği yanıtları kişi bazında döküm olarak incelemenizi sağlar.',
      sections: [
        {
          heading: 'Katılımcı Listesi ve Arama',
          text: 'Anketi tamamlayan kişileri ada, birime veya gönderim dalgasına göre sayfalı listede arayabilirsiniz.',
        },
        {
          heading: 'Kişi Yanıt Çekmecesi',
          text: 'Bir kişiye tıkladığınızda sağdan açılan çekmecede o kişinin bölüm başlıkları altında tüm sorulara verdiği cevapları (boş bırakılan veya mantık gereği gösterilmeyen sorular dahil) inceleyebilirsiniz.',
        },
      ],
      tip: 'Bu sekme yalnızca isimli anketlerde ve "Kişi bazlı döküm" hassas yetkisine sahip kullanıcılara gerekçe + 2FA doğrulamasıyla açılır; her açılış işlem loglarına kaydedilir.',
    },
  },
  {
    pattern: '/raporlar/:id',
    info: {
      title: 'Rapor Detayı · Özet Sekmesi',
      summary: 'Anketin genel katılım performansını, temel skorlarını, günlük yanıt grafiğini ve dönem karşılaştırmalarını tek ekranda sunar.',
      sections: [
        {
          heading: 'Kilit ve partiler',
          text: "Listedeki durum anketin durumudur: Aktif · Bitti · Arşiv.\n• Kilitli: anonim ankette cevap sayısı eşiğin (en az 5) altında; sayılar hiç gösterilmez. Eşik dolunca bildirim gelir.\n• Anonim ankette sonuçlar parti parti açılır (\"sonraki güncelleme N yeni cevapta\"); anket kapanınca hepsi görünür. İsimli ankette kilit yoktur.\nDışa aktarma: Hazırlanıyor (bitince bildirim gelir) · Çıktınız hazır · Çıktı oluşturulamadı.",
        },
        {
          heading: 'Rapor Başlığı, Dalga Seçici, Erişim ve Dışa Aktarma',
          text: 'Üst çubuktan tek bir gönderim dalgasını veya tüm dalgaları seçebilir; yetkiniz varsa raporu Excel (XLSX) veya yazdırılabilir PDF olarak dışa aktarabilirsiniz (fotoğraflar Excel’de dosya bağlantısı olmadan özetlenir, rapordaki galeriden tekil WebP olarak indirilir). Anket sahibi veya süper yönetici buradaki erişim düğmesiyle anketin rapor erişim ayarlarına ulaşabilir.',
        },
        {
          heading: 'Özet KPI Kutuları',
          text: 'Davet edilen kişi sayısı, tamamlanan yanıt, katılım oranı, ortalama doldurma süresi ve genel memnuniyet/NPS skorunu gösterir.',
        },
        {
          heading: 'Günlük Yanıt Dağılımı ve Dönem Karşılaştırması',
          text: 'Yanıtların günlere göre yoğunluğunu ve (tekrarlı gönderim varsa) önceki dalgalarla skor farklarını grafikle sunar.',
        },
        {
          heading: 'Diğer Rapor Sekmeleri',
          text: 'Sekme çubuğundan Sorular (grafikler ve fotoğraf galerisi), Kırılımlar (birim/rol karşılaştırması), Yorumlar (açık uçlu yanıtlar) ve yetkiniz varsa Kişiler sekmesine geçebilirsiniz.',
        },
      ],
      tip: 'Anonim anketlerde toplam yanıt sayısı gizlilik eşiğine ulaşmadan sonuç sekmeleri açılmaz; yalnızca gönderim ve teslim sayıları görünür.',
    },
  },
  {
    pattern: '/raporlar',
    info: {
      title: 'Raporlar',
      summary: 'Yetkiniz ve erişim izniniz dahilindeki tüm anketlerin rapor listesine ulaşmanızı sağlar.',
      sections: [
        {
          heading: 'Durumlar',
          text: "Listedeki durum anketin durumudur: Aktif · Bitti · Arşiv.\n• Kilitli: anonim ankette cevap sayısı eşiğin (en az 5) altında; sayılar hiç gösterilmez. Eşik dolunca bildirim gelir.\n• Anonim ankette sonuçlar parti parti açılır (\"sonraki güncelleme N yeni cevapta\"); anket kapanınca hepsi görünür. İsimli ankette kilit yoktur.\nDışa aktarma: Hazırlanıyor (bitince bildirim gelir) · Çıktınız hazır · Çıktı oluşturulamadı.",
        },
        {
          heading: 'Arama ve Filtreler',
          text: 'Anket adına, kategoriye, gizlilik türüne ve tarihe göre raporları filtreleyebilirsiniz.',
        },
        {
          heading: 'Rapor Listesi, Erişim ve Kilit Durumu',
          text: 'Her anketin katılım sayısını, oranını ve gizlilik eşiğine ulaşıp ulaşmadığını (kilit simgesi) görebilir; satıra tıklayarak rapor detayına veya doğrudan Excel çıktısına geçebilirsiniz. Özel erişime alınan anketler yalnız yetkili izleyicilere ve süper yöneticilere görünür.',
        },
      ],
    },
  },

  // Aksiyonlar
  {
    pattern: '/aksiyonlar/:id',
    info: {
      title: 'Aksiyon Detayı',
      summary: 'Anket geri bildirimlerine dayalı olarak açılmış bir iyileştirme aksiyonunun tüm bilgilerini, puan etkisini ve kapanış sürecini yönetmenizi sağlar.',
      sections: [
        {
          heading: 'Durumlar',
          text: "• Planlandı: açıldı (elle ya da otomatik aksiyon kuralıyla), henüz üzerinde çalışılmıyor. Yeni aksiyonlar böyle başlar.\n• Sürüyor: sorumlu işe başladı.\n• Engellendi: iş ilerleyemiyor (ör. müşteriye ulaşılamadı, başka birimi bekliyor).\n• Tamamlandı: iş bitti; gerekirse yeniden \"Sürüyor\"a açılabilir. Portal talebi portalda kapanınca aksiyon kendiliğinden tamamlanır.\n• İptal edildi: yalnız yönetici iptal eder, sebep zorunludur; son durumdur, geri açılmaz.\nİlk üçü birbirine ve Tamamlandı'ya serbestçe geçer. Durumu sorumlu ya da yönetici elle değiştirir.\nGecikmiş ayrı bir durum değildir: son tarihi geçmiş ve tamamlanmamış/iptal edilmemiş aksiyondur; sorumluya günde bir hatırlatma e-postası gider.\n\"Açık işler\" süzgeci Planlandı, Sürüyor ve Engellendi'yi birlikte gösterir.",
        },
        {
          heading: 'Aksiyon Bilgileri ve Tekil Cevap Özeti',
          text: 'Başlık, açıklama, öncelik, sorumlu yönetici, takipçiler, ilgili birim, hedef tarih ve bağlı anket/soru kaydını gösterir. Otomatik açılan aksiyonlarda tetikleyici tekil cevabın özeti ve katılımcı iletişim izni verdiyse iletişim bilgileri görüntülenir.',
        },
        {
          heading: 'Önce / Sonra Puanı',
          text: 'Aksiyon belirli bir soruya bağlıysa açıldığı dönemdeki baz puanı, sonraki dalgadaki güncel/nihai puanı ve aradaki değişimi (delta) karşılaştırmalı sunar.',
        },
        {
          heading: 'Durum Geçişleri, Gelişme Kaydı ve Paylaşım',
          text: 'Durumu Planlandı, Sürüyor, Engellendi, Tamamlandı veya gerekçeli İptal olarak güncelleyebilir, gelişme kaydına not ekleyebilirsiniz. Girişsiz cihaz-kilitli aksiyon paylaşım bağlantısı (/a/:token) ile e-posta/OTP doğrulamalı takip de desteklenir.',
        },
      ],
    },
  },
  {
    pattern: '/aksiyonlar',
    info: {
      title: 'Aksiyonlar',
      summary: 'Anket sonuçlarından çıkan iyileştirme ihtiyaçlarını somut görevlere dönüştürmenizi, sorumlulara atamanızı ve takip etmenizi sağlar.',
      sections: [
        {
          heading: 'Durumlar',
          text: "• Planlandı: açıldı (elle ya da otomatik aksiyon kuralıyla), henüz üzerinde çalışılmıyor. Yeni aksiyonlar böyle başlar.\n• Sürüyor: sorumlu işe başladı.\n• Engellendi: iş ilerleyemiyor (ör. müşteriye ulaşılamadı, başka birimi bekliyor).\n• Tamamlandı: iş bitti; gerekirse yeniden \"Sürüyor\"a açılabilir. Portal talebi portalda kapanınca aksiyon kendiliğinden tamamlanır.\n• İptal edildi: yalnız yönetici iptal eder, sebep zorunludur; son durumdur, geri açılmaz.\nİlk üçü birbirine ve Tamamlandı'ya serbestçe geçer. Durumu sorumlu ya da yönetici elle değiştirir.\nGecikmiş ayrı bir durum değildir: son tarihi geçmiş ve tamamlanmamış/iptal edilmemiş aksiyondur; sorumluya günde bir hatırlatma e-postası gider.\n\"Açık işler\" süzgeci Planlandı, Sürüyor ve Engellendi'yi birlikte gösterir.",
        },
        {
          heading: 'Filtreler ve Durum Görünümü',
          text: 'Durum (Tümü, Planlandı, Sürüyor, Engellendi, Tamamlandı, İptal), sorumlu kişi, birim, öncelik ve gecikme durumuna göre aksiyonları filtreleyebilirsiniz.',
        },
        {
          heading: 'Aksiyon Tablosu ve Detay Çekmecesi',
          text: 'Satıra tıklayarak sağdan açılan çekmecede aksiyonun detaylarını, tekil cevap özetini, önce/sonra puanlarını ve gelişme kaydını görüntüleyebilir, durumunu güncelleyebilir veya düzenleyebilirsiniz.',
        },
        {
          heading: 'Elle, Otomatik ve Portal Bağlantılı Aksiyonlar',
          text: '"Aksiyon yönet" yetkiniz varsa yeni aksiyon açabilirsiniz. Ayarlar → Olay Kaynağı bölümündeki kurallar, isimli anketlerde düşük puan veya iletişim onayı geldiğinde (ikisi aynı cevapta birleşirse tek aksiyon olarak) otomatik aksiyon açar; kurum portalı bağlıysa portalda talep oluşturup kapanışını izleyebilir.',
        },
      ],
      tip: 'Hedef tarihi geçmiş açık aksiyonlar sol menüde uyarı sayısıyla vurgulanır ve sorumlusuna bildirim gider.',
    },
  },

  // Kişiler ve Gruplar
  {
    pattern: '/kisiler/gruplar',
    info: {
      title: 'Gruplar',
      summary: 'Gönderimlerde hedef kitle olarak tekrar kullanabileceğiniz sabit veya kural tabanlı katılımcı grupları oluşturmanızı sağlar.',
      sections: [
        {
          heading: 'Sabit ve Dinamik (Kural Tabanlı) Gruplar',
          text: 'Sabit gruplarda kişileri tek tek seçersiniz. Kural tabanlı gruplarda ise birim, rol veya durum koşulları tanımlarsınız; koşullara uyan kişiler gruba otomatik dahil olur.',
        },
        {
          heading: 'Grup Çekmecesi ve Üye Önizleme',
          text: 'Bir gruba tıklayarak kurallarını düzenleyebilir, anlık üye listesini görebilir ve üye ekleyip çıkarabilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/kisiler/ice-aktar',
    info: {
      title: 'Kişi İçe Aktarma Sihirbazı',
      summary: 'Excel veya CSV dosyasından toplu olarak yeni kişi eklemenizi ve mevcut kayıtları güncellemenizi sağlar.',
      sections: [
        {
          heading: '1. Adım — Dosya Yükleme',
          text: 'Örnek şablonu indirebilir ve hazırladığınız Excel/CSV dosyasını sisteme yükleyebilirsiniz.',
        },
        {
          heading: '2. Adım — Sütun Eşleştirme',
          text: 'Dosyanızdaki sütunları ad, soyad, telefon, e-posta, birim ve rol gibi sistem alanlarıyla eşleştirirsiniz; sık kullanılan düzenler kaydedilebilir.',
        },
        {
          heading: '3. Adım — Önizleme ve Doğrulama',
          text: 'Eklenecek, güncellenecek, mükerrer ve hatalı satırları işlem yapılmadan önce tek tek görürsünüz.',
        },
        {
          heading: '4. Adım — Onay ve Aktarım',
          text: 'Onayladığınızda geçerli kayıtlar rehbere işlenir ve sonuç özeti İçe Aktarmalar geçmişine kaydedilir.',
        },
      ],
    },
  },
  {
    pattern: '/kisiler/pasife-al',
    info: {
      title: 'Toplu Pasife Alma Sihirbazı',
      summary: 'Dosyadan verilen kişi listesini tek seferde pasif duruma alarak gelecek anket gönderimlerinin dışında bırakır.',
      sections: [
        {
          heading: 'Dosya ve Eşleştirme',
          text: 'Kurumdan ayrılan veya pasife alınacak kişilerin telefon/e-posta/sicil listesini yüklersiniz.',
        },
        {
          heading: 'Önizleme ve Onay',
          text: 'Sistemde eşleşen ve pasife alınacak kişileri işlem öncesinde doğrulayıp tek adımda uygularsınız.',
        },
      ],
    },
  },
  {
    pattern: '/kisiler/ice-aktarmalar',
    info: {
      title: 'Kişi İçe Aktarmaları',
      summary: 'Daha önce gerçekleştirilmiş toplu kişi yükleme ve pasife alma işlemlerinin geçmişini ve sonuç raporlarını listeler.',
      sections: [
        {
          heading: 'Durumlar',
          text: "• Tamamlandı: bütün satırlar işlendi.\n• Kısmen (atlananlar var): bazı satırlar hatalı ya da atlandı; atlananlar indirilebilir.\nÖnizlemede satırlar Yeni · Güncellenecek · Değişmeyecek · Hatalı · Olası tekrar olarak işaretlenir; onaylanmayan önizleme uygulanmaz.",
        },
        {
          heading: 'Aktarım Geçmişi',
          text: 'Her işlemin tarihini, yapan kullanıcıyı, eklenen/güncellenen/hatalı satır sayılarını görebilirsiniz.',
        },
        {
          heading: 'Hızlı Başlatma',
          text: 'Sağ üstten yeni Kişi İçe Aktarma veya Toplu Pasife Alma sihirbazını başlatabilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/kisiler',
    info: {
      title: 'Kişiler',
      summary: 'Anket gönderilebilecek çalışan, müşteri ve paydaş kayıtlarını yönettiğiniz ana rehber ekranıdır.',
      sections: [
        {
          heading: 'Durumlar',
          text: "• Aktif: gönderim kitlelerine girer.\n• Pasif: hiçbir gönderime girmez (otomatik kuralda \"izin yok\" diye atlanır). Elle, Excel ile toplu pasife almayla ya da kişi kaynağı eşitlemesiyle pasife alınır; \"Aktifleştir\" ile döner (numara başka aktif kişide kayıtlıysa dönmez).\nKaynağı şirket sistemi (entegrasyon) olan kişinin kimlik alanları panelden düzenlenmez; değişiklik kaynak sistemde yapılmalıdır.\nKanal engelleri (kişi kartında, izinlerin altında): numara geçersiz çıktıysa SMS ve WhatsApp, numara WhatsApp'ta yoksa 14 gün WhatsApp, adres geçersizse e-posta gönderilmez. İzin anahtarı engeli kaldırmaz; numara/adres düzeltilince kendiliğinden kalkar ya da \"Engeli kaldır\" ile hemen kaldırılır (işlem loguna yazılır).",
        },
        {
          heading: 'Üst Sekmeler',
          text: 'Kişiler, Gruplar ve İçe Aktarmalar sekmeleri arasında geçiş yapabilirsiniz.',
        },
        {
          heading: 'Arama ve Filtreler',
          text: 'Ad, birim, kişi rolü, aktif/pasif durumu ve ulaşılabilir kanal (SMS/WhatsApp/E-posta) bilgisine göre listeyi filtreleyebilirsiniz.',
        },
        {
          heading: 'Kişi Detay Çekmecesi ve Anket Geçmişi',
          text: 'Bir kişiye tıkladığınızda sağdan açılan çekmecede iletişim bilgilerini düzenleyebilir, bağlı birim/rol bilgilerini ve geçmiş gönderim kayıtlarını görebilirsiniz.',
        },
        {
          heading: 'Telefon Gizliliği ve Toplu İşlemler',
          text: 'Telefon numaraları maskeli gösterilir; "Telefonu açık görme" yetkisi olanlar gerekçe girerek numarayı açabilir. Çoklu seçimle toplu birim/durum değişikliği yapabilirsiniz.',
        },
      ],
    },
  },

  // Birimler ve Bayiler
  {
    pattern: '/birimler/ice-aktar',
    info: {
      title: 'Birim İçe Aktarma Sihirbazı',
      summary: 'Excel veya CSV dosyasından kurumun organizasyon ve bayi ağacını toplu olarak oluşturmanızı veya güncellemenizi sağlar.',
      sections: [
        {
          heading: 'Dosya ve Sütun Eşleştirme',
          text: 'Birim kodu, adı, türü ve üst birim bilgilerini içeren dosyayı yükleyip sütunları eşleştirirsiniz.',
        },
        {
          heading: 'Önizleme ve Hiyerarşi Kontrolü',
          text: 'Üst birimi eksik veya döngüsel bağlantısı olan satırlar aktarım öncesi uyarı olarak gösterilir.',
        },
      ],
    },
  },
  {
    pattern: '/birimler/ice-aktarmalar',
    info: {
      title: 'Birim İçe Aktarmaları',
      summary: 'Geçmişte yapılmış toplu birim aktarma işlemlerinin tarihçesini ve özet sonuçlarını gösterir.',
      sections: [
        {
          heading: 'Durumlar',
          text: "• Tamamlandı: bütün satırlar işlendi.\n• Kısmen (atlananlar var): bazı satırlar hatalı ya da atlandı; atlananlar indirilebilir.\nÖnizlemede satırlar Yeni · Güncellenecek · Değişmeyecek · Hatalı · Olası tekrar olarak işaretlenir; onaylanmayan önizleme uygulanmaz.",
        },
        {
          heading: 'Geçmiş Kayıtları',
          text: 'Her yüklemede eklenen, güncellenen ve atlanan birim sayılarını kontrol edebilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/birimler',
    info: {
      title: 'Birimler ve Bayiler',
      summary: 'Kurumun departman, bölge, şube ve bayi hiyerarşisini ağaç yapısında görüntülemenizi ve yönetmenizi sağlar.',
      sections: [
        {
          heading: 'Birim Ağacı (Sol Panel)',
          text: 'Tüm organizasyon yapısını hiyerarşik olarak arayıp açıp kapatabilirsiniz. Yetkiniz varsa birimleri sürükle-bırak ile başka bir üst birimin altına taşıyabilirsiniz.',
        },
        {
          heading: 'Birim Detayı (Sağ Panel)',
          text: 'Seçili birimin bilgilerini, alt birimlerini, bağlı kişi sayısını ve geçmiş değişiklik notlarını gösterir. Düzenleme, alt birim ekleme ve pasife alma buradan yapılır.',
        },
        {
          heading: 'Birim Türleri ve İçe Aktarma',
          text: 'Üst çubuktan kurumun birim türlerini (Genel Müdürlük, Bölge, Bayi vb.) tanımlayabilir veya toplu içe aktarma sekmesine geçebilirsiniz.',
        },
        {
          heading: 'Birim ve Bayileri API ile Almak',
          text: 'İki yol var, yalnız birini kullanın:\n1) Çekme: Ayarlar → Kişi Kaynağı\'nda "Birim listesi yolu" doldurulur; anket sistemi şirket sistemini düzenli aralıkla çağırır (ayrıntı o sayfanın bilgi bölümünde).\n2) Gönderme: şirket sistemi tüm ağacı kendisi yollar. Kurulum:\n   a) Ayarlar → Olay Kaynağı → "Dış sistem anahtarları (API)" bölümünde "Birim / bayi aktar" yetkili anahtar oluşturun.\n   b) Şirket sistemi aşağıdaki isteği değişiklik oldukça (ya da örneğin her gece) gönderir.\n   c) Sonuç Birimler → İçe aktarmalar geçmişinde görünür.\nAlanlar: name (ad), code (kod), parent veya parentCode (üst birimin kodu ya da adı; boşsa köke bağlanır), type (Birim türleri\'ndeki ad; boşsa gövdedeki defaultType), address, city, contact.\nEşleşme: kodu olan birim kodla, kodu olmayan "üst birim + ad" ile bulunur; aynı isteği tekrar göndermek kopya oluşturmaz. Üst birim aynı istekte daha aşağıda da olabilir.\n"deactivateMissing": true gönderilirse listede olmayan birimler pasife alınır; içinde aktif kişi ya da aktif alt birim olan birim kapatılmaz, sebebiyle raporlanır. Tek istekte en çok 10.000 satır.',
          code: `POST https://anket.kurum.com/api/external/units
Authorization: Bearer ank_xxxxxxxxxxxxxxxxxxxx
Content-Type: application/json

{
  "defaultType": "Bayi",
  "deactivateMissing": false,
  "rows": [
    { "code": "BLG-IST", "name": "İstanbul Bölge", "type": "Bölge" },
    { "code": "KDK-01", "name": "Kadıköy Bayi", "parentCode": "BLG-IST",
      "city": "İstanbul", "contact": "0216 000 00 00" }
  ]
}

200 OK → { "batchId": "...", "received": 2, "created": 2,
           "updated": 0, "deactivated": 0, "errors": [] }`,
        },
      ],
      tip: 'İçinde aktif kişi veya aktif alt birim bulunan birimler veri bütünlüğü için doğrudan pasife alınamaz.',
    },
  },

  // Yöneticiler ve Yetkiler
  {
    pattern: '/yoneticiler/bekleyen',
    info: {
      title: 'Bekleyen Kullanıcılar',
      summary: 'Sisteme kaydı oluşmuş ancak henüz yetki paketi ve kapsamı atanmamış kullanıcıları değerlendirmenizi sağlar.',
      sections: [
        {
          heading: 'Durumlar',
          text: "• Aktif: giriş yapabilir.\n• Onay bekliyor: davet edildi, parolasını henüz kurmadı (davet bağlantısı 24 saat geçerli). \"Yetki ver\" ya da \"Daveti iptal et\".\n• Pasif: elle ya da davet iptaliyle kapatıldı; giriş yapamaz. Açtığı API anahtarları da iptal olur.\nSistem rolleri pasife alınamaz.",
        },
        {
          heading: 'Onay ve Yetkilendirme',
          text: 'Bekleyen bir kullanıcıyı açıp yetki paketi ve birim kapsamı tanımlayarak panele erişimini etkinleştirebilirsiniz.',
        },
        {
          heading: 'Reddetme',
          text: 'Panele erişmemesi gereken kayıtları gerekçesiyle reddedebilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/yoneticiler/paketler',
    info: {
      title: 'Yetki Paketleri',
      summary: 'Yöneticilere toplu olarak atanabilen standart ve özel yetki setlerini oluşturmanızı ve yönetmenizi sağlar.',
      sections: [
        {
          heading: 'Sistem ve Özel Paketler',
          text: 'Kurulumla gelen sistem paketleri (ör. İK, Birim yöneticisi, Rapor izleyici) doğrudan değiştirilmez; kopyalanarak kuruma özel yeni paketler üretilebilir.',
        },
        {
          heading: 'Paket Düzenleme',
          text: 'Bir özel pakete izin eklediğinizde veya çıkardığınızda değişiklik o paketi kullanan tüm yöneticilere anında yansır.',
        },
      ],
    },
  },
  {
    pattern: '/yoneticiler/:id',
    query: { key: 'sekme', value: 'permissions' },
    info: {
      title: 'Yönetici Detayı · Özellik Yetkileri',
      summary: 'Seçili yöneticinin hangi panel özelliklerini ve hassas işlemleri kullanabileceğini belirlemenizi sağlar.',
      sections: [
        {
          heading: 'Yetki Paketi Seçimi',
          text: 'Yöneticiye temel yetkilerini belirleyen bir yetki paketi atayabilirsiniz.',
        },
        {
          heading: 'Ek İzinler ve Kısıtlamalar',
          text: 'Pakette olmayan tekil izinleri (ör. Ayarlar grubundan "Sayfa bilgilerini göster") ek olarak açabilir veya paketteki bir izni bu kişi için kapatabilirsiniz.',
        },
        {
          heading: 'Hassas İzinler ve Süre Sınırı',
          text: 'Kilit simgeli hassas izinler (telefon açma, ham yorum, kişi dökümü vb.) iki adımlı doğrulama (2FA) gerektirir; dilerseniz bu izinlere otomatik bitiş tarihi koyabilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/yoneticiler/:id',
    query: { key: 'sekme', value: 'scope' },
    info: {
      title: 'Yönetici Detayı · Gönderim Kapsamı',
      summary: 'Yöneticinin hangi birimlere ve kişi türlerine anket gönderebileceğini ve raporlarını görebileceğini sınırlar.',
      sections: [
        {
          heading: 'Birim Kapsamı',
          text: 'Tüm kurum veya seçili birimler (ve alt birimleri) şeklinde erişim sınırı tanımlayabilirsiniz.',
        },
        {
          heading: 'Kişi Türü / Rol Kapsamı',
          text: 'Yöneticinin yalnızca belirli kişi türlerine (ör. Çalışan veya Müşteri) ulaşmasını sağlayabilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/yoneticiler/:id',
    query: { key: 'sekme', value: 'children' },
    info: {
      title: 'Yönetici Detayı · Alt Yöneticiler',
      summary: 'Bu yöneticiye bağlı olan alt yöneticileri ve hiyerarşi ilişkisini görüntüler.',
      sections: [
        {
          heading: 'Bağlı Yöneticiler Listesi',
          text: 'Üst yöneticisi bu kişi olarak tanımlanmış tüm yöneticileri, durumlarını ve yetki paketlerini listeler.',
        },
      ],
    },
  },
  {
    pattern: '/yoneticiler/:id',
    query: { key: 'sekme', value: 'surveys' },
    info: {
      title: 'Yönetici Detayı · Anketler',
      summary: 'Yöneticinin sahip olduğu anketleri listeler ve gerektiğinde başka bir yöneticiye devretmenizi sağlar.',
      sections: [
        {
          heading: 'Anket Sahipliği ve Devir',
          text: 'Görev değişikliği veya pasife alma durumunda yöneticinin anketlerini veri kaybı olmadan başka bir aktif yöneticiye devredebilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/yoneticiler/:id',
    query: { key: 'sekme', value: 'activity' },
    info: {
      title: 'Yönetici Detayı · Etkinlik',
      summary: 'Yalnızca bu yöneticinin sistemde gerçekleştirdiği giriş ve yönetim işlemlerinin özet geçmişini gösterir.',
      sections: [
        {
          heading: 'İşlem Geçmişi',
          text: 'Son oturum açma, yetki değişikliği ve anket/gönderim işlemlerini tarih sırasıyla inceleyebilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/yoneticiler/:id',
    info: {
      title: 'Yönetici Detayı · Genel Sekmesi',
      summary: 'Seçili yöneticinin hesap bilgilerini, hiyerarşi bağlantısını, 2FA güvenlik durumunu ve hesap işlemlerini yönetmenizi sağlar.',
      sections: [
        {
          heading: 'Temel Bilgiler ve Üst Yönetici',
          text: 'Ad, e-posta, süper admin durumu, üst yönetici bağlantısı ve son giriş bilgilerini görüntüler ve günceller.',
        },
        {
          heading: 'Güvenlik ve Hesap Eylemleri',
          text: 'Üst çubuktan yöneticiyi pasife alabilir, yeniden aktifleştirebilir, telefon kaybı gibi durumlarda iki adımlı doğrulamasını (2FA) sıfırlayabilirsiniz.',
        },
        {
          heading: 'Diğer Sekmeler',
          text: 'Özellik Yetkileri, Gönderim Kapsamı, Alt Yöneticiler, Anketler ve Etkinlik sekmelerinden yöneticinin tüm ayarlarını tek taslakta kaydedebilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/yoneticiler',
    info: {
      title: 'Yöneticiler ve Yetkiler',
      summary: 'Panele erişen tüm yöneticileri, yetki paketlerini ve bekleyen kullanıcıları merkezi olarak yönetmenizi sağlar.',
      sections: [
        {
          heading: 'Durumlar',
          text: "• Aktif: giriş yapabilir.\n• Onay bekliyor: davet edildi, parolasını henüz kurmadı (davet bağlantısı 24 saat geçerli). \"Yetki ver\" ya da \"Daveti iptal et\".\n• Pasif: elle ya da davet iptaliyle kapatıldı; giriş yapamaz. Açtığı API anahtarları da iptal olur.\nSistem rolleri pasife alınamaz.",
        },
        {
          heading: 'Üst Sekmeler',
          text: 'Yöneticiler, Bekleyen Kullanıcılar ve Yetki Paketleri sekmeleri arasında geçiş yapabilirsiniz.',
        },
        {
          heading: 'Liste ve Hiyerarşi Görünümü',
          text: 'Yöneticileri tablo hâlinde filtreleyebilir veya üst-alt yönetici ilişkilerini ağaç (hiyerarşi) görünümünde inceleyebilirsiniz.',
        },
        {
          heading: 'Yeni Yönetici Davet Etme ve Devir',
          text: 'Yeni yönetici ekleyip parola kurulum daveti gönderebilir; pasife alınan yöneticilerin anketlerini başka yöneticilere devredebilirsiniz.',
        },
      ],
    },
  },

  // Ayarlar
  {
    pattern: '/ayarlar/sms',
    info: {
      title: 'Ayarlar · SMS',
      summary: 'Anket davetlerinin SMS ile iletilmesi için SMS sağlayıcı (İleti Merkezi) bağlantı bilgilerini yapılandırır.',
      sections: [
        {
          heading: 'Sağlayıcı ve Gönderici Başlığı',
          text: 'API anahtarı, onaylı gönderici başlığı (maks. 11 karakter) ve İYS (bilgilendirme/ticari) tercihlerini tanımlarsınız.',
        },
        {
          heading: 'Test SMS Gönderimi',
          text: 'Ayarları kaydettikten sonra kendi numaranıza test SMS’i göndererek bağlantının sorunsuz çalıştığını doğrulayabilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/ayarlar/whatsapp',
    info: {
      title: 'Ayarlar · WhatsApp',
      summary: 'Meta WhatsApp Business API entegrasyonunu ve anket gönderim kanalını yapılandırır.',
      sections: [
        {
          heading: 'Kanal Durumu ve Hesap Bilgileri',
          text: 'WhatsApp gönderim kanalını açıp kapatabilir, telefon numarası kimliği ve işletme hesabı ayarlarını yönetebilirsiniz.',
        },
        {
          heading: 'Şablon Onayı',
          text: 'WhatsApp üzerinden ilk davetlerin iletilebilmesi için Meta tarafından onaylanmış mesaj şablonlarıyla eşleşme sağlanır.',
        },
      ],
    },
  },
  {
    pattern: '/ayarlar/e-posta',
    info: {
      title: 'Ayarlar · E-posta',
      summary: 'Anket davetleri, yönetici davetleri ve parola sıfırlama bildirimleri için SMTP e-posta sunucusunu yapılandırır.',
      sections: [
        {
          heading: 'SMTP Sunucu Ayarları',
          text: 'Sunucu adresi, port, güvenlik protokolü (STARTTLS / TLS), kullanıcı adı, parola ve gönderen ad/adres bilgilerini girersiniz.',
        },
        {
          heading: 'Bağlantı ve Test E-postası',
          text: 'Parola güvenle sunucuda saklanır; test e-postası göndererek teslimatın çalıştığını doğrulayabilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/ayarlar/mesaj-sablonlari',
    info: {
      title: 'Ayarlar · Mesaj Şablonları',
      summary: 'SMS, WhatsApp ve e-posta gönderimlerinde kullanılacak davet, hatırlatma ve devralma kodu metinlerini standartlaştırmanızı sağlar.',
      sections: [
        {
          heading: 'Durumlar',
          text: "WhatsApp onayı Meta'dan okunur, elle seçilmez:\n• Onaylı: kullanılabilir.\n• Onay bekliyor: Meta inceliyor (Meta'ya ulaşılamazsa da böyle görünür).\n• Reddedildi: Meta reddetti, durdurdu ya da kapattı.\n• Meta'da bulunamadı: şablon adı ve dili kontrol edilmeli.\nYalnız onaylı şablonla WhatsApp gider; değilse sıradaki kanala geçilir.\nHer kanal ve tür için tek \"Varsayılan\" şablon olur, silinemez. Kullanılmış şablon silinmez, pasife alınır.",
        },
        {
          heading: 'Kanal Bazlı Şablon Listesi',
          text: 'SMS, WhatsApp (Meta onay durumuyla birlikte) ve e-posta için davet, hatırlatma ve cihaz devralma kodu şablonları oluşturabilir, düzenleyebilir ve her tür için bir şablonu varsayılan olarak işaretleyebilirsiniz.',
        },
        {
          heading: 'Dinamik Değişkenler ve Karakter Sayacı',
          text: 'Anket adı, katılımcı adı, olay alanları ve anket linki gibi değişkenleri metne ekleyebilir; SMS’te kaç parçalık (kontör) mesaj oluşacağını canlı görebilirsiniz.',
        },
        {
          heading: 'Yerleşik Sistem Metinleri',
          text: 'Kurumun varsayılan şablonu tanımlı olmadığında sistemin kullandığı yerleşik SMS ve e-posta metinlerini alt karttan özelleştirebilir veya tek tıkla varsayılana döndürebilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/ayarlar/doldurma',
    info: {
      title: 'Ayarlar · Doldurma Ekranı',
      summary: 'Katılımcıların anket linkine tıkladığında gördüğü doldurma uygulamasının varsayılan karşılama/teşekkür metinlerini ve logo konumunu yönetir.',
      sections: [
        {
          heading: 'Karşılama, Teşekkür ve Logo Konumu',
          text: 'Katılımcıya gösterilen varsayılan başlangıç notunu, anket bitimindeki teşekkür mesajını (anket bazında ayrıca özelleştirilebilir) ve kurum logosunun konumunu (sol, orta veya gizli) belirleyebilirsiniz.',
        },
        {
          heading: 'Sabit Gizlilik Güvencesi ve Canlı Önizleme',
          text: 'Anonimlik ve isimli anket gizlilik güvence metinleri veri koruma standardı gereği sistem tarafından sabit tutulur. Alt karttaki canlı önizlemede anonim ve isimli ekranların katılımcıya nasıl görüneceğini test edebilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/ayarlar/kisi-rolleri',
    info: {
      title: 'Ayarlar · Kişi Rolleri',
      summary: 'Rehberdeki kişileri sınıflandırmak için kullanılan rolleri (Çalışan, Müşteri, Paydaş vb.) yönetir.',
      sections: [
        {
          heading: 'Rol Tanımları',
          text: 'Yeni kişi rolleri ekleyebilir, mevcut rollerin adlarını düzenleyebilir veya kullanım dışı rolleri pasife alabilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/ayarlar/kisi-kaynagi',
    info: {
      title: 'Ayarlar · Kişi Kaynağı',
      summary: 'Kişi ve birim/bayi listesini şirket sisteminden (ÇİP, İK, CRM) API ile otomatik çeker. Bu yönde anket sistemi şirket sistemini çağırır (çekme). Excel ile ekleme her zaman açık kalır.',
      sections: [
        {
          heading: 'Durumlar',
          text: "Son eşitleme: Başarılı · Onay bekliyor (pasife düşecek kişi oranı %20'yi aşınca eşitleme durur; \"Onayla ve uygula\" gerekir) · Başarısız (sebep yazılır).\nSon eşitlemeler: Uygulandı · Onay bekliyor. Satır sonuçları: Hatalı · Atlandı · Pasife alındı.",
        },
        {
          heading: '1. Nasıl çalışır',
          text: 'Anket sistemi seçtiğiniz sıklıkla şirket sistemine GET isteği atar, kişi (ve isterseniz birim) listesini okur, Excel aktarmasıyla aynı kurallarla farkı uygular: yeni kişiyi ekler, değişeni günceller, aynısını atlar.\nŞirket sisteminde yalnız okuma yapan bir iki uç yeterlidir; anket sistemi oraya hiçbir şey yazmaz.',
        },
        {
          heading: '2. Şirket sisteminde gerekenler',
          text: '1) Kişi listesini veren bir GET ucu (ör. /personel).\n2) İsteğe bağlı: birim/bayi listesini veren bir GET ucu (ör. /birimler).\n3) Bu uçlara erişim için bir API anahtarı. Anket sistemi her istekte "Authorization: Bearer <anahtar>" başlığını gönderir.\n4) Yanıt JSON olmalı: doğrudan dizi ya da {"items": [...]} veya {"data": [...]}.\nSınırlar: en çok 10.000 kayıt, 20 MB yanıt, 20 saniye içinde cevap. Sayfalama yoktur; liste tek yanıtta gelmelidir.',
          code: `GET https://cip.sirket.com/api/personel
Authorization: Bearer <şirketin verdiği anahtar>
Accept: application/json

200 OK
{ "items": [
  { "sicil": "P-1042", "ad": "Ayşe", "soyad": "Yılmaz",
    "gsm": "05321234567", "eposta": "ayse@sirket.com",
    "birim": { "kod": "KDK-01" } }
] }`,
        },
        {
          heading: '3. Sunucu izin listesi',
          text: 'Güvenlik için anket sunucusu yalnız izin verilen adreslere istek atar. Sunucudaki .env dosyasına şirket sisteminin kök adresi yazılır, sonra backend yeniden başlatılır.\nAlan adı iç ağda çözülüyorsa adresin yanına =IP eklenir. Bu yapılmazsa "Bağlantıyı dene" düğmesi "izin listesinde yok" hatası verir.',
          code: `PEOPLE_SOURCE_ALLOWED_TARGETS=https://cip.sirket.com
# iç ağ adı için:  https://cip.sirket.local=10.20.0.15`,
        },
        {
          heading: '4. Bu ekranda adım adım kurulum',
          text: '1) "Kişi kaynağı açık" anahtarını açın.\n2) Bağlantı adresi: şirket sisteminin kök adresi (ör. https://cip.sirket.com/api).\n3) API anahtarı: şirket sisteminin uçlarına erişim anahtarı. Şifreli saklanır, bir daha gösterilmez.\n4) Kişi listesi yolu: /personel. Birimler de gelecekse Birim listesi yolu: /birimler (boşsa birimler çekilmez).\n5) Kişi alanları ve birim alanları eşlemesini yapın (5. ve 6. maddeler).\n6) Kaydet → "Bağlantıyı dene" (hiçbir şey yazmaz, bulunan kişi/birim sayısını ve örnek satırları gösterir) → "Şimdi senkronla".\n7) Sonuç doğruysa Sıklık seçin (15 dk – günde bir); senkron kendiliğinden çalışır.',
        },
        {
          heading: '5. Kişi alanlarını eşleme',
          text: 'Şirket sistemindeki JSON alan adını ilgili kutuya yazarsınız; alan adları serbesttir. İç içe alan için nokta kullanılır (ör. birim.kod).\nAd, soyad ve telefon zorunludur; sicil, birim kodu, e-posta ve tür isteğe bağlıdır. Kişiler önce sicille, sicil yoksa telefonla eşleşir. Birim kodu, Birimler ekranındaki birim koduyla eşleşir; bulunamazsa satır atlanır ve sebebi Son senkronlar → Ayrıntı\'da görünür.',
        },
        {
          heading: '6. Birim ve bayileri API ile çekme',
          text: '"Birim listesi yolu" doluysa her senkronda önce birim/bayi ağacı, sonra kişiler çekilir; böylece yeni açılan bayiye bağlı kişiler aynı senkronda yerleşir.\nEşlenecek birim alanları: Birim kodu, Birim adı, Üst birim kodu, Birim türü.\nEşleşme: kodu olan birim kodla, kodu olmayan "üst birim + ad" ile bulunur. Üst birim kodu boşsa birim köke bağlanır. Tür adı Birimler → Birim türleri\'ndeki adla eşleşir; boşsa "Varsayılan birim türü" kullanılır.',
          code: `GET https://cip.sirket.com/api/birimler

[
  { "kod": "BLG-IST", "ad": "İstanbul Bölge", "ust": null,      "tur": "Bölge" },
  { "kod": "KDK-01",  "ad": "Kadıköy Bayi",   "ust": "BLG-IST", "tur": "Bayi" }
]

Eşleme: Birim kodu = kod · Birim adı = ad · Üst birim kodu = ust · Birim türü = tur`,
        },
        {
          heading: '7. Diğer yol: şirket sistemi birimleri kendisi gönderir',
          text: 'Şirket sistemi çağrılmak yerine listeyi kendisi göndermek isterse (gönderme / push): Olay Kaynağı → "Dış sistem anahtarları (API)" bölümünde "Birim / bayi aktar" yetkili anahtar oluşturulur, şirket sistemi tüm ağacı POST /api/external/units adresine yollar. Ayrıntı ve örnek Birimler ekranının bilgi sayfasındadır. İki yoldan yalnız birini kullanın.',
        },
        {
          heading: '8. Senkron ve emniyet',
          text: '"Listede olmayanları pasife al" yalnız şirket sisteminden gelmiş kişilere uygulanır; elle veya Excel ile eklenenlere dokunulmaz. Tek seferde %20\'den fazla kişi pasife düşecekse senkron durur ve "Onayla ve uygula" ile onay ister (yanlışlıkla boş liste dönen bir uç herkesi pasife almasın diye).',
        },
        {
          heading: '9. Son senkronlar',
          text: 'Her çalışmanın eklenen, güncellenen, atlanan ve pasife alınan sayıları; Ayrıntı ile satır satır sebepler.',
        },
      ],
      tip: 'Şirket sisteminden gelen kişilerin ad, telefon ve sicili panelden değiştirilemez; değişiklik şirket sisteminde yapılır, bir sonraki senkronda gelir. Sorun olursa önce "Bağlantıyı dene" düğmesinin mesajına bakın: anahtar, adres, izin listesi ve JSON biçimi hatalarını Türkçe söyler.',
    },
  },
  {
    pattern: '/ayarlar/olay-kaynagi',
    info: {
      title: 'İşlemler ve anketler',
      summary: 'İşlem türleri ve alanları şirket sisteminden veya dosyadan otomatik alınır.',
      sections: [
        { heading: 'Anket bağlama', text: 'İşlemin yanındaki Anket bağla düğmesiyle yayınlanmış bir anket seçin. Etkinleştirdikten sonra yeni işlemler otomatik gönderim kuralına girer.' },
        { heading: 'Eski işlemler', text: 'Etkin anketi olmayan ve 30 gündür veri gelmeyen türler eski işlemlere taşınır. Yeni işlem geldiğinde tekrar görünürler.' },
      ],
    },
  },
  {
    pattern: '/ayarlar/entegrasyonlar',
    info: {
      title: 'Ayarlar · Entegrasyonlar',
      summary: 'Otomatik anket gönderimlerini tetikleyen olayları, olaya eklenecek ek veri alanlarını ve cevap geldiğinde otomatik aksiyon açacak kuralları tek yerden yönetir.',
      sections: [
        {
          heading: 'Olay kaynağı durumları',
          text: "İstek durumu:\n• Başarılı: bütün satırlar kabul edildi.\n• Kısmen kabul: bazı satırlar kabul edildi, bazıları atlandı (üzerine gelince sayılar görünür).\n• Atlandı: bütün satırlar atlandı (ör. aynı gün tekrar); hata sayılmaz.\n• Onay bekliyor: yeni işlem türü geldi, onay bekleniyor.\n• Reddedildi: istek hatalıydı (ör. bozuk gövde).\n• İmza hatalı: imza açıkken X-Signature yok ya da tutmuyor.\n• Yetkisiz anahtar: iptal edilmiş ya da süresi dolmuş anahtarla geldi. İptal edilen anahtar hemen kesilir.\nSayaçlar: Hatalı istek yalnız Reddedildi, İmza hatalı ve Yetkisiz anahtarı sayar. Kart altındaki \"Listele\" o dönemin isteklerini sebepleriyle gösterir.\nSatır atlama sebepleri: telefon geçersiz · bayi bulunamadı · tarih anlaşılamadı · aynı kişiye ait işlem aynı gün tekrarlandı · işlem türü belli değil · işlem türü adı çok uzun · yeni bayi açılamadı.",
        },
        {
          heading: '1. API bağlantısı nasıl kurulur (adım adım)',
          text: 'API ve portal bağlantıları altında Olay gönder yetkili bir anahtar oluşturun. Şirket sistemine tanımlayın. İlk olay geldiğinde İşlemler ve anketler ekranında ilgili işleme anket bağlayabilirsiniz.',
        },
        {
          heading: '2. İstek biçimi',
          text: 'Adres: POST https://<anket alan adınız>/api/external/events\nZorunlu alanlar: phone (Türkiye cep numarası) ve date (YYYY-AA-GG).\nİsteğe bağlı alanlar: name (ad soyad), dealer (bayi adı ya da kodu), type (satır bazında tür; boşsa gövdedeki eventType), attributes (Olay Alanları kodu → değer).\nKurallar:\n• Tek istekte en çok 1000 satır.\n• Bulunamayan bayi ya da geçersiz telefon/tarih içeren satır atlanır, diğerleri işlenir.\n• Aynı gün aynı kişi aynı türde ikinci kez gelirse yinelenen sayılıp atlanır.\n• Yeni türler otomatik oluşturulur. Onay beklemek için confirmNewTypes değerini false gönderin.\n• "historyOnly": true ile gönderilen olaylar yalnız geçmişe yazılır, anket gönderilmez (eski işlemleri sıklık kontrolü için yüklemekte kullanılır).',
          code: `POST https://anket.kurum.com/api/external/events
Authorization: Bearer ank_xxxxxxxxxxxxxxxxxxxx
Content-Type: application/json
X-Signature: sha256=<imza>      ← yalnız imza açıksa

{
  "eventType": "Satış Tamamlandı",
  "rows": [
    { "phone": "05321234567", "name": "Ayşe Yılmaz",
      "dealer": "Kadıköy Bayi", "date": "2026-12-17",
      "attributes": { "urun_grubu": "Beyaz eşya" } }
  ]
}

200 OK → { "accepted": 1, "skipped": [], ... }
Atlanan satırlar: { "row": 2, "reason": "unknown_dealer" }`,
        },
        {
          heading: '3. İmza (X-Signature) nasıl hesaplanır',
          text: 'İmza anahtarı açıksa şirket sistemi isteğin ham gövdesini (gönderilen JSON metninin kendisi, boşluklar dahil) imza anahtarıyla HMAC-SHA256 ile imzalar ve sonucu onaltılık (hex) olarak başlığa yazar. İmzası tutmayan istek reddedilir ve "İmza hatalı" olarak görünür. Anahtarı yenilediğinizde eski anahtar hemen geçersiz olur; şirket sistemindeki anahtar aynı anda güncellenmelidir.',
          code: `imza = HMAC_SHA256(imza_anahtarı, ham_gövde)  → hex
X-Signature: sha256=<imza>

# Node.js örneği
const sig = crypto.createHmac('sha256', anahtar).update(govde).digest('hex');`,
        },
        {
          heading: '4. Sık görülen hatalar',
          text: '401: Authorization başlığı yok ya da anahtar iptal edilmiş / süresi dolmuş.\n403: anahtarda "Olay gönder" yetkisi yok.\n400 / 422: gövde biçimi yanlış (rows dizi değil, 1000 satırdan fazla).\n"İmza hatalı": imza ham gövdeden hesaplanmamış ya da eski anahtar kullanılıyor.\n429: dakikada 600 istek sınırı aşıldı; toplu işlem için satırları 1000\'lik isteklerde birleştirin.',
        },
        {
          heading: '5. Bağlantı durumu ve imza (API)',
          text: 'Şirket sistemi olayları API anahtarıyla POST /api/external/events adresine gönderir. Üstteki kart anahtarları, son alınan olayı, 24 saat / 7 gün sayılarını ve son istekleri gösterir. İmza anahtarı açılırsa her istek X-Signature başlığı taşımalı; tutmayan istek reddedilir.',
        },
        {
          heading: '6. İşlem / Olay Yükleme (Excel)',
          text: 'Dış sistemden (ERP/CRM) alınan işlem listesini Excel/CSV olarak yükleyerek ilgili otomatik gönderim kurallarını tetiklersiniz. Tanımladığınız Olay Alanları burada ek sütun olarak eşlenebilir (sütun başlığı alan adıyla aynıysa otomatik eşlenir).',
        },
        {
          heading: '7. Olay Türleri',
          text: 'Otomatik gönderim kurallarında tetikleyici olarak seçilebilecek olay türlerini (ör. Satış Tamamlandı, Servis Kapandı) tanımlamanızı sağlar.',
        },
        {
          heading: '8. Olay Alanları (Serbest Alanlar)',
          text: 'Her olaya ek bilgi (ör. Ürün Grubu, Satış Temsilcisi E-postası, Şehir, Tutar) eklemenizi sağlar. Metin, Sayı, Tarih veya Seçim türünde en fazla 30 alan tanımlanabilir. Bu alanlar hem Excel yüklerken sütun olarak eşlenir hem de Aksiyon Kuralları yönlendirme tablosunda "kime atansın?" kararında kullanılır.',
        },
        {
          heading: '9. Otomatik Aksiyon Ayarları',
          text: 'Kurum genelinde kural beklemeden otomatik aksiyon açılmasını tek anahtarla etkinleştirir; devreye girme puan eşiğini (0–10) ve minimum yanıt sayısını belirlersiniz.',
        },
        {
          heading: '10. Aksiyon Kuralları (Otomatik Aksiyon & Yönlendirme)',
          text: 'Bir ankete (yalnız isimli gönderimlerde) cevap geldiğinde otomatik aksiyon açılmasını sağlar. Koşul olarak "Puan eşiğin altında kalınca" (0–10 arası; 5’li ölçek/yıldız otomatik ×2 ile 10’luk puana çevrilir) veya "Müşteri iletişime geçelim deyince" seçilir (ikisi aynı cevapta gerçekleşirse tek birleşik aksiyon açılır). Yönlendirme tablosundaki satırlar yukarıdan aşağıya denenir; ilk eşleşen satırın hedefi (sabit kişi, birim yöneticisi, cevaplayanın birim yöneticisi veya olay alanındaki e-posta) aksiyonun sorumlusu olur. Hiçbiri eşleşmezse ya da hedef yönetici bulunamazsa en alttaki Varsayılan satır devreye girer.',
        },
        {
          heading: '11. Kurum Portalı Bağlantısı',
          text: 'Açılan aksiyonlar için kurumun kendi destek/iş takip portalında otomatik talep oluşturur ve portalda talep kapandığında aksiyonu kapatır. Canlı sistem için Genel HTTP (URL, yol, Bearer/özel başlık kimlik doğrulama, kapalı durum listesi, webhook imza anahtarı ve isteğe bağlı durum yoklama), test için Sahte Portal (sandbox) sürücüsü kullanılabilir.',
        },
        {
          heading: '12. Dış Sistem API Anahtarları',
          text: 'ÇİP, ERP veya CRM gibi dış sistemler için kapsam bazlı (olay gönderme, aksiyon okuma, aksiyon yazma) ve isteğe bağlı son kullanma tarihli API anahtarları üretir ve iptal etmenizi sağlar. Anahtar güvenlik gereği yalnız oluşturulduğu anda bir kez gösterilir.',
        },
      ],
      tip: 'Adım adım kullanım: (1) Gerekirse Olay Alanları ekleyin → (2) Olay Türü ve Otomatik Gönderim kuralı tanımlayın → (3) Aksiyon Kuralı ekleyip en alta mutlaka Varsayılan sorumlu seçin → (4) Dış API anahtarı veya Excel ile olay gönderdiğinizde giden isimli ankete düşük puan gelirse aksiyon otomatik açılır, sorumluya bildirim ve bağlıysa kurum portalına talep gider.',
    },
  },
  {
    pattern: '/ayarlar/saklama',
    info: {
      title: 'Ayarlar · Veri Saklama (KVKK)',
      summary: 'Anketler, yanıtlar, pasif kişiler, pasif kullanıcılar ve işlem logları için veri saklama sürelerini ve yaklaşan temizlik kayıtlarını yönetir.',
      sections: [
        {
          heading: 'Saklama Süreleri (Ay / Yıl / Süresiz)',
          text: 'Her kayıt türü için ay, yıl veya Süresiz (0) seçeneğini belirleyebilirsiniz (anketler ve yanıtlar en az 1 ay; kişiler, kullanıcılar ve işlem logları en az 1 yıl; en çok 10 yıl). Pasif kişi ve kullanıcılar silinmez, kişisel bilgileri temizlenerek kimliksizleştirilir. Anket fotoğrafları yanıtla birlikte silinir; gönderilmemiş geçici yüklemeler 24 saat sonra otomatik temizlenir.',
        },
        {
          heading: '30 Gün İçinde Temizlenecek Kayıtlar',
          text: 'Saklama süresi önümüzdeki 30 gün içinde dolacak pasif kayıtları listeler. Satıra tıklayarak ilgili pasif listeye gidebilir, kaydı yeniden etkinleştirerek temizlikten koruyabilirsiniz.',
        },
      ],
      tip: 'Süre kısaltıldığında daha önce süresi dolmuş pasif kayıtlar gece temizlik işinde sıraya girebilir; kaydetmeden önce uyarıyı kontrol edin.',
    },
  },
  {
    pattern: '/ayarlar/rapor-etiketleri',
    info: {
      title: 'Ayarlar · Rapor Etiketleri',
      summary: 'Anket düzenleyicide sorulara atanan boyut ve tema etiketlerini (ör. Bağlılık, Yönetici, Ücret) yönetmenizi sağlar.',
      sections: [
        {
          heading: 'Soru Boyutu / Etiket Yönetimi',
          text: 'Yeni rapor etiketi ekleyebilir, mevcut etiketleri yeniden adlandırabilir, kaç soruda kullanıldığını görebilir veya kullanım dışı etiketleri pasife alabilirsiniz.',
        },
        {
          heading: 'Pasif Etiket Kuralı',
          text: 'Pasife alınan bir etiket yeni eklenen sorularda seçilemez; ancak geçmiş sorularda ve önceki raporlarda veri kaybı olmaması için korunur.',
        },
      ],
    },
  },
  {
    pattern: '/ayarlar/kategoriler',
    info: {
      title: 'Ayarlar · Kategoriler',
      summary: 'Anketleri ve şablonları konularına göre gruplamak için kullanılan kategori listesini ve renklerini yönetir.',
      sections: [
        {
          heading: 'Kategori Ekleme ve Düzenleme',
          text: 'Satır içi formla yeni kategori oluşturabilir, mevcut kategorilerin adını ve rengini düzenleyebilir, kullanan anket ve şablon sayılarını görebilirsiniz.',
        },
        {
          heading: 'Birleştirme ve Pasife Alma',
          text: 'Tekrarlanan veya eski bir kategoriyi başka bir aktif kategoriyle birleştirerek tüm anket ve şablonları tek seferde taşıyabilirsiniz. Hazır şablon kategorileri pasife alınamaz ve birleştirilemez.',
        },
      ],
    },
  },
  {
    pattern: '/ayarlar/genel',
    info: {
      title: 'Ayarlar · Genel',
      summary: 'Kurumun adını, açık/koyu tema logolarını, anonim sonuç eşiği alt sınırını, destek iletişim bilgisini ve aksiyon modülünü yapılandırır.',
      sections: [
        {
          heading: 'Kurum Kimliği ve Açık / Koyu Tema Logoları',
          text: 'Üst barda, sekme başlığında ve doldurma ekranında görünecek kurum adını; açık ve isteğe bağlı koyu tema logolarını (PNG/SVG, en çok 2 MB) yüklersiniz. PNG’lerin şeffaf kenarları otomatik kırpılır, SVG’ler statik güvenlik denetiminden geçer.',
        },
        {
          heading: 'Sonuç Eşiği Alt Sınırı',
          text: 'Anonim anketlerde sonuçların açılması için kurum genelinde zorunlu olan minimum katılımcı sayısını (en az 5) belirlersiniz.',
        },
        {
          heading: 'Destek İletişimi ve Aksiyon Takibi Modülü',
          text: 'Kullanıcılara gösterilecek kurum destek iletişim bilgisini tanımlayabilir ve Aksiyonlar modülünü kurum genelinde açıp kapatabilirsiniz (kapatıldığında menü ve rapordaki "aksiyon aç" düğmeleri gizlenir).',
        },
        {
          heading: 'Diğer Ayar Sekmeleri',
          text: 'Sol menüden SMS, WhatsApp, E-posta, Mesaj Şablonları, Doldurma Ekranı, Kişi Rolleri, Kişi Kaynağı, Olay Kaynağı, Veri Saklama, Rapor Etiketleri ve Kategoriler sekmelerine geçebilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/ayarlar/:sekme',
    info: {
      title: 'Ayarlar',
      summary: 'Kurum kimliği, iletişim kanalları, mesaj şablonları, entegrasyonlar, veri saklama süreleri ve sistem tanımlarını yapılandırır.',
      sections: [
        {
          heading: 'Sol Ayar Menüsü',
          text: 'Genel, SMS, WhatsApp, E-posta, Mesaj Şablonları, Doldurma Ekranı, Kişi Rolleri, Kişi Kaynağı, Olay Kaynağı, Veri Saklama, Rapor Etiketleri ve Kategoriler sekmeleri arasında geçiş yapabilirsiniz.',
        },
      ],
    },
  },
  {
    pattern: '/ayarlar',
    info: {
      title: 'Ayarlar · Genel',
      summary: 'Kurumun adını, açık/koyu tema logolarını, anonim sonuç eşiği alt sınırını, destek iletişim bilgisini ve aksiyon modülünü yapılandırır.',
      sections: [
        {
          heading: 'Kurum Kimliği ve Açık / Koyu Tema Logoları',
          text: 'Üst barda, sekme başlığında ve doldurma ekranında görünecek kurum adını; açık ve isteğe bağlı koyu tema logolarını (PNG/SVG, en çok 2 MB) yüklersiniz. PNG’lerin şeffaf kenarları otomatik kırpılır, SVG’ler statik güvenlik denetiminden geçer.',
        },
        {
          heading: 'Sonuç Eşiği Alt Sınırı',
          text: 'Anonim anketlerde sonuçların açılması için kurum genelinde zorunlu olan minimum katılımcı sayısını (en az 5) belirlersiniz.',
        },
        {
          heading: 'Destek İletişimi ve Aksiyon Takibi Modülü',
          text: 'Kullanıcılara gösterilecek kurum destek iletişim bilgisini tanımlayabilir ve Aksiyonlar modülünü kurum genelinde açıp kapatabilirsiniz (kapatıldığında menü ve rapordaki "aksiyon aç" düğmeleri gizlenir).',
        },
        {
          heading: 'Diğer Ayar Sekmeleri',
          text: 'Sol menüden SMS, WhatsApp, E-posta, Mesaj Şablonları, Doldurma Ekranı, Kişi Rolleri, Kişi Kaynağı, Olay Kaynağı, Veri Saklama, Rapor Etiketleri ve Kategoriler sekmelerine geçebilirsiniz.',
        },
      ],
    },
  },

  // İşlem Logları ve Etkinliğim
  {
    pattern: '/loglar',
    info: {
      title: 'İşlem Logları',
      summary: 'Sistemde yapılan tüm kritik yönetim, güvenlik, yetki, gönderim ve hassas veri erişim işlemlerinin denetim kaydını sunar.',
      sections: [
        {
          heading: 'Filtre Çubuğu',
          text: 'Tarih aralığı, işlemi yapan kullanıcı, işlem kategorisi/türü ve arama metnine (anket başlığı dahil) göre kayıtları daraltabilirsiniz.',
        },
        {
          heading: 'Kayıt Tablosu ve Detay Çekmecesi',
          text: 'Bir satıra tıkladığınızda sağdan açılan çekmecede işlemin öncesi/sonrası değişikliklerini, girilen erişim gerekçesini ve istemci/IP özetini inceleyebilirsiniz.',
        },
        {
          heading: 'Dışa Aktarma',
          text: 'Filtrelenmiş denetim kayıtlarını inceleme veya arşivleme amacıyla dışa aktarabilirsiniz.',
        },
      ],
      tip: 'Denetim kayıtları değiştirilemez bütünlük zinciriyle saklanır.',
    },
  },
  {
    pattern: '/etkinligim',
    info: {
      title: 'Etkinliğim',
      summary: 'Yalnızca kendi hesabınızla gerçekleştirdiğiniz oturum açma, güvenlik ve panel işlemlerinin kişisel geçmişini gösterir.',
      sections: [
        {
          heading: 'Oturum ve Güvenlik Kayıtları',
          text: 'Giriş denemelerinizi, parola değişikliklerinizi, iki adımlı doğrulama (2FA) ve kurtarma kodu işlemlerinizi tarih sırasıyla görebilirsiniz.',
        },
        {
          heading: 'Panel İşlemleriniz',
          text: 'Oluşturduğunuz anketler, başlattığınız gönderimler ve hassas veri erişimleriniz bu listede özetlenir.',
        },
      ],
    },
  },
];

/** Geçerli URL yolu ve sorgu parametrelerine (?sekme= vb.) karşılık gelen sayfa bilgisini döndürür. */
export function findPageInfo(pathname: string, search = ''): PageInfoEntry | undefined {
  const params = new URLSearchParams(search);
  for (const rule of PAGE_INFO_RULES) {
    if (!matchPath({ path: rule.pattern, end: true }, pathname)) continue;
    if (rule.query && params.get(rule.query.key) !== rule.query.value) continue;
    return rule.info;
  }
  return undefined;
}
