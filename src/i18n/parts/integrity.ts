/** Translations: the rules and the password link of migration 0095. English keys; both languages in every entry. */
export const integrity: Record<string, { uz: string; ru: string }> = {
  "A payment can't be dated in the future.": { uz: "To'lov sanasi kelajakda bo'lishi mumkin emas.", ru: "Дата платежа не может быть в будущем." },
  "Payroll for that month is already approved. Record the money with today's date: it then counts in the next payroll.": {
    uz: "O'sha oyning ish haqi allaqachon tasdiqlangan. Pulni bugungi sana bilan kiriting: u keyingi ish haqida hisobga olinadi.",
    ru: "Зарплата за тот месяц уже утверждена. Внесите деньги сегодняшней датой: они войдут в следующий расчёт зарплаты." },
  "A student on this list was not in this group on the day of the lesson. Reload the page.": {
    uz: "Ro'yxatdagi bir o'quvchi dars kuni bu guruhda bo'lmagan. Sahifani yangilang.",
    ru: "Один из учеников в списке не состоял в этой группе в день урока. Обновите страницу." },
  "Say how you made sure it is the student.": { uz: "Bu o'quvchining o'zi ekaniga qanday ishonch hosil qilganingizni tanlang.", ru: "Укажите, как вы убедились, что это сам ученик." },
  "This student has no working login yet. Send an invitation instead.": { uz: "Bu o'quvchining ishlaydigan akkaunti hali yo'q. Unga taklif yuboring.", ru: "У этого ученика ещё нет действующего входа. Отправьте ему приглашение." },
  "This login is used for more than being a student here, so the centre can't reset it. Contact Jamy support.": {
    uz: "Bu akkaunt faqat shu markaz o'quvchisi sifatida ishlatilmaydi, shuning uchun markaz uning parolini tiklay olmaydi. Jamy yordam xizmatiga yozing.",
    ru: "Этот вход используется не только как ученик вашего центра, поэтому центр не может сбросить пароль. Обратитесь в поддержку Jamy." },
  "This student signed up with an email. They can use \"Forgot?\" on the login page.": {
    uz: "Bu o'quvchi email bilan ro'yxatdan o'tgan. U kirish sahifasidagi \"Forgot?\" havolasidan foydalanishi mumkin.",
    ru: "Этот ученик зарегистрирован с email. Он может нажать «Forgot?» на странице входа." },
  "This login has no phone number. Contact Jamy support.": { uz: "Bu akkauntda telefon raqami yo'q. Jamy yordam xizmatiga yozing.", ru: "У этого входа нет номера телефона. Обратитесь в поддержку Jamy." },
  "Too many password links today. Try again tomorrow or contact Jamy support.": { uz: "Bugun parol havolalari juda ko'p yaratildi. Ertaga urinib ko'ring yoki Jamy yordam xizmatiga yozing.", ru: "Сегодня создано слишком много ссылок для пароля. Попробуйте завтра или обратитесь в поддержку Jamy." },
  "Password links aren't available yet.": { uz: "Parol havolalari hali ishga tushmagan.", ru: "Ссылки для смены пароля пока недоступны." },
  "Reset password": { uz: "Parolni tiklash", ru: "Сбросить пароль" },
  "New password for {name}": { uz: "{name} uchun yangi parol", ru: "Новый пароль: {name}" },
  "How did you make sure it is the student?": { uz: "Bu o'quvchining o'zi ekaniga qanday ishonch hosil qildingiz?", ru: "Как вы убедились, что это сам ученик?" },
  "Saved in the audit log with your name.": { uz: "Audit jurnalida ismingiz bilan saqlanadi.", ru: "Сохраняется в журнале аудита с вашим именем." },
  "They are here in person": { uz: "U shu yerda, yonimda", ru: "Он здесь лично" },
  "I called the phone number in their record": { uz: "Kartochkasidagi telefon raqamiga qo'ng'iroq qildim", ru: "Я позвонил(а) по номеру из его карточки" },
  "Their parent confirmed it": { uz: "Ota-onasi tasdiqladi", ru: "Подтвердил родитель" },
  "Password changed": { uz: "Parol o'zgartirildi", ru: "Пароль изменён" },
  // 0097
  "The student's Jamy password was changed with a link sent to the student's own Telegram. If nobody in the family asked for it, tell the centre.": {
    uz: "O'quvchining Jamy paroli uning o'z Telegramiga yuborilgan havola orqali o'zgartirildi. Agar oilangizdan hech kim buni so'ramagan bo'lsa, markazga xabar bering.",
    ru: "Пароль ученика в Jamy изменён по ссылке, отправленной в его собственный Telegram. Если никто из семьи об этом не просил, сообщите центру." },
  "Telegram connected for password recovery": { uz: "Parolni tiklash uchun Telegram ulandi", ru: "Подключён Telegram для восстановления пароля" },
  "Codes for a new Jamy password now go to the Telegram the student connected. If the student did not do this, tell the centre.": {
    uz: "Yangi Jamy paroli uchun kodlar endi o'quvchi ulagan Telegramga keladi. Agar buni o'quvchi qilmagan bo'lsa, markazga xabar bering.",
    ru: "Коды для нового пароля Jamy теперь приходят в Telegram, который подключил ученик. Если ученик этого не делал, сообщите центру." },
  "This student has not connected Telegram for password recovery, so nobody can reset the password from here.": {
    uz: "Bu o'quvchi parolni tiklash uchun Telegramini ulamagan, shuning uchun parolni bu yerdan hech kim tiklay olmaydi.",
    ru: "Этот ученик не подключил Telegram для восстановления пароля, поэтому сбросить пароль отсюда никто не может." },
  "This student already has a login. It can't be replaced by another one.": { uz: "Bu o'quvchining akkaunti bor. Uni boshqasiga almashtirib bo'lmaydi.", ru: "У этого ученика уже есть вход. Заменить его другим нельзя." },
  "Password links can't be sent: the Telegram bot is not set up.": { uz: "Parol havolalarini yuborib bo'lmaydi: Telegram bot sozlanmagan.", ru: "Ссылки для пароля отправить нельзя: Telegram-бот не настроен." },
  "Telegram did not take the message, so there is no link. Ask the student to open the Jamy bot, then try again.": {
    uz: "Telegram xabarni qabul qilmadi, shuning uchun havola yo'q. O'quvchidan Jamy botini ochishini so'rang va qayta urinib ko'ring.",
    ru: "Telegram не принял сообщение, поэтому ссылки нет. Попросите ученика открыть бот Jamy и попробуйте снова." },
  "A link goes to the Telegram the student connected in their profile. They choose the password themselves; you see neither.": {
    uz: "Havola o'quvchi profilida ulagan Telegramga boradi. Parolni o'quvchining o'zi tanlaydi; siz ikkalasini ham ko'rmaysiz.",
    ru: "Ссылка придёт в Telegram, который ученик подключил в профиле. Пароль он выбирает сам; вы не увидите ни ссылку, ни пароль." },
  "Send the link": { uz: "Havolani yuborish", ru: "Отправить ссылку" },
  "Sent to the student's Telegram. It works once, for 15 minutes, and asks for the phone number they log in with. Never ask them to show or forward it.": {
    uz: "O'quvchining Telegramiga yuborildi. U bir marta, 15 daqiqa davomida ishlaydi va kirishda ishlatiladigan telefon raqamini so'raydi. Uni ko'rsatishni yoki yuborishni hech qachon so'ramang.",
    ru: "Отправлено в Telegram ученика. Ссылка сработает один раз в течение 15 минут и спросит номер телефона для входа. Никогда не просите показать или переслать её." },
};
