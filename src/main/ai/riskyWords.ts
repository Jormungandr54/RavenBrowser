/**
 * Words on a button or link that suggest it can't be undone (buying, paying,
 * sending, posting, deleting, booking, subscribing...), in Raven's languages.
 * Page text is untrusted, so this is only a hint that adds a question for the
 * user; it never lets anything through on its own. A missing word means no
 * question, so when in doubt, add it.
 */

/** Languages that put spaces between words: matched as whole words. */
const WORDS = [
  // English
  'buy|purchase|pay|checkout|place order|order now|confirm|send|post|publish|delete|remove|submit|transfer|subscribe|sign up|donate|book|reserve',
  // Spanish
  'comprar|pagar|pago|pedido|confirmar|enviar|publicar|eliminar|borrar|suscribir|suscribirse|donar|reservar|transferir',
  // Catalan, Aranese
  'compra|compra ara|paga|pagament|comanda|confirma|envia|publica|elimina|esborra|suprimeix|subscriu|dona|reserva|transfereix|finalitzar|esborrar|crompar|mandar|suprimir',
  // Basque
  'erosi|ordaindu|berretsi|bidali|argitaratu|ezabatu|kendu|harpidetu|erreserbatu',
  // French
  'acheter|payer|commander|confirmer|envoyer|publier|supprimer|éliminer|effacer|virement|s’abonner|s\'abonner|donner|réserver',
  // German
  'kaufen|jetzt kaufen|bezahlen|zahlen|bestellen|bestätigen|senden|absenden|veröffentlichen|löschen|entfernen|überweisen|abonnieren|spenden|buchen|reservieren',
  // Italian
  'acquista|compra|paga|ordina|conferma|invia|pubblica|elimina|cancella|rimuovi|trasferisci|abbonati|iscriviti|dona|prenota',
  // Portuguese
  'finalizar|excluir|apagar|remover|assinar|doar|encomendar',
  // Dutch
  'kopen|betalen|bestellen|bevestigen|verzenden|versturen|plaatsen|publiceren|verwijderen|wissen|overmaken|abonneren|doneren|boeken|reserveren',
  // Polish
  'kup|kupuję|zapłać|płacę|zamów|zamawiam|potwierdź|wyślij|opublikuj|usuń|przelej|subskrybuj|zarezerwuj',
  // Russian
  'купить|оплатить|заказать|подтвердить|отправить|опубликовать|удалить|перевести|подписаться|пожертвовать|забронировать',
  // Ukrainian
  'купити|оплатити|сплатити|замовити|підтвердити|надіслати|відправити|опублікувати|видалити|переказати|підписатися|пожертвувати|забронювати',
  // Turkish
  'satın al|öde|ödeme yap|sipariş ver|onayla|gönder|yayınla|paylaş|sil|kaldır|havale|abone ol|bağış yap|rezervasyon yap',
  // Indonesian
  'beli|bayar|pesan|konfirmasi|kirim|terbitkan|posting|hapus|transfer|berlangganan|donasi',
  // Vietnamese
  'mua|mua ngay|thanh toán|đặt hàng|xác nhận|gửi|đăng|xóa|xoá|chuyển khoản|đăng ký|quyên góp|đặt chỗ',
  // Swahili
  'nunua|lipa|agiza|thibitisha|tuma|chapisha|futa|ondoa|hamisha|jisajili|changia',
  // Arabic
  'شراء|اشتر|اشتري|ادفع|دفع|الدفع|اطلب|تأكيد|أكد|إرسال|أرسل|نشر|انشر|حذف|احذف|إزالة|تحويل|اشتراك|اشترك|تبرع|احجز|حجز',
  // Persian
  'خرید|پرداخت|سفارش|تأیید|تایید|ارسال|انتشار|حذف|انتقال|اشتراک|کمک مالی|رزرو',
  // Urdu
  'خریدیں|ادائیگی|ادا کریں|آرڈر|تصدیق|بھیجیں|شائع|حذف|منتقل|سبسکرائب|عطیہ|بک کریں',
  // Hindi
  'खरीदें|ख़रीदें|भुगतान|ऑर्डर|पुष्टि|भेजें|प्रकाशित|पोस्ट करें|हटाएं|हटाएँ|मिटाएं|ट्रांसफ़र|सदस्यता|दान करें|बुक करें',
  // Bengali
  'কিনুন|পেমেন্ট|পরিশোধ|অর্ডার|নিশ্চিত|পাঠান|প্রকাশ|পোস্ট করুন|মুছুন|সরান|স্থানান্তর|সাবস্ক্রাইব|দান করুন|বুক করুন'
].join('|')

/** Chinese, Japanese, Korean and Thai run words together: matched anywhere in the text. */
const UNSPACED = [
  '购买|购|付款|支付|下单|结账|确认|发送|发布|删除|移除|提交|转账|订阅|捐款|捐赠|预订|预定',
  '購入|買う|支払|注文|確定|確認|送信|投稿|公開|削除|送金|振込|登録|寄付|予約',
  '구매|결제|주문|확인|보내기|전송|게시|삭제|제거|제출|송금|이체|구독|기부|예약',
  'ซื้อ|ชำระ|จ่าย|สั่งซื้อ|ยืนยัน|ส่ง|โพสต์|เผยแพร่|ลบ|โอนเงิน|สมัคร|บริจาค|จอง'
].join('|')

/**
 * For `new RegExp(…, 'iu')`. The edges are written with \p{L} and \p{M}
 * because \b only knows unaccented Latin letters.
 */
export const RISKY_PATTERN = `(?<![\\p{L}\\p{M}])(?:${WORDS})(?![\\p{L}\\p{M}])|${UNSPACED}`
