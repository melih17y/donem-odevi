OMR Optik Form Okuyucu (PWA) - Web Tabanlı Mobil Uygulama Geliştirme Dönem Ödevi

DOSYALAR
  index.html, style.css, app.js     Uygulama arayüzü ve mantığı
  omr.js                            Görüntü işleme (gri tonlama, eşikleme, bağlantılı bileşenler,
                                    köşe/daire işareti, homografi, baloncuk doluluk analizi)
  layout.js                         Optik formun yerleşimi (mm). Form değişirse yalnızca burası güncellenir.
  form.html                         Optik form (yazdırılabilir A4)
  manifest.webmanifest, sw.js       PWA dosyaları (ana ekrana yükleme, çevrimdışı çalışma)
  icons/                            Uygulama ikonları

AYARLAR
  - Adınız:        app.js içindeki  ME = { no: '254442020', name: '' }  satırına adınızı yazın.
  - Hocanın formu: Ödev, hocanın verdiği standart form.html'in kullanılmasını ister. O dosyayı form.html
                   yerine koyduktan sonra layout.js içindeki konumları (köşe işaretleri, numara ve cevap
                   baloncukları) o forma göre güncelleyin.

YAYINLAMA
  Dosyaları GitHub Pages'e olduğu gibi yükleyin (index.html ana dizinde). Kamera için HTTPS gerekir.

KULLANIM
  1) Anahtar sekmesi: numarası 000000000 olan formu kameraya tutun (üst kenar kameranın soluna baksın,
     daire işareti ekranda sağ üstte olmalı). 2) Öğrenci Tara: öğrenci formlarını tutun, otomatik okunur.
  3) Sonuçlar: puanlar, ayrıntı kartları, CSV indirme ve silme.
