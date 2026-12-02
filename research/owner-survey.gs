/**
 * LinguABC: short survey for learning-centre owners (Uzbek, 16 questions, ~5-7 min).
 * How to use: script.google.com -> New project -> paste this file -> Run createOwnerSurvey
 * -> allow access. The form is created in your Google Drive; the links appear in the log.
 */
function createOwnerSurvey() {
  var form = FormApp.create("O'quv markazlari uchun qisqa so'rovnoma");
  form.setDescription(
    "Biz LinguABC jamoasimiz: O'zbekistondagi o'quv markazlari uchun dastur ishlab chiqyapmiz. " +
    "So'rovnoma 5–7 daqiqa oladi. Javoblaringiz maxfiy saqlanadi va faqat tadqiqotimiz uchun ishlatiladi."
  );
  form.setProgressBar(true);
  form.setCollectEmail(false);
  form.setConfirmationMessage("Rahmat! Javobingiz qabul qilindi. Tez orada siz bilan bog'lanamiz.");

  var subjects = [
    "Umumiy ingliz tili (General English)",
    "IELTS",
    "CEFR (milliy sertifikat, multilevel)",
    "SAT",
    "Rus tili",
    "Boshqa xorijiy tillar",
    "Maktab fanlari yoki DTM (abituriyent) tayyorlov",
    "IT"
  ];

  // 1. Markazingiz haqida
  form.addSectionHeaderItem().setTitle("Markazingiz haqida");

  mc(form, "Markazdagi lavozimingiz",
    ["Asoschi (egasi)", "Asoschi va o'qituvchi", "Direktor yoki menejer", "Bosh o'qituvchi (metodist)"], true);

  form.addListItem().setTitle("Hudud").setRequired(true).setChoiceValues([
    "Toshkent shahri", "Toshkent viloyati", "Andijon", "Buxoro", "Farg'ona", "Jizzax",
    "Qashqadaryo", "Xorazm", "Namangan", "Navoiy", "Samarqand", "Surxondaryo",
    "Sirdaryo", "Qoraqalpog'iston"
  ]);

  mc(form, "Hozir nechta faol o'quvchingiz bor?",
    ["50 dan kam", "50–100", "100–300", "300–1000", "1000 dan ko'p"], false);

  mc(form, "Nechta o'qituvchingiz bor?",
    ["1–3", "4–10", "11–30", "30 dan ko'p"], false);

  cb(form, "Qaysi yo'nalishlarda dars berasiz?", subjects, true);

  mc(form, "Qaysi yo'nalish eng ko'p o'quvchi olib keladi?", subjects, true);

  // 2. Dars va testlar
  form.addPageBreakItem().setTitle("Dars va testlar");

  cb(form, "O'quvchilaringiz qanday testlar topshiradi?", [
    "Daraja aniqlash testi (placement)",
    "Haftalik kichik testlar",
    "Oylik testlar",
    "Daraja yakunidagi imtihon",
    "To'liq IELTS mock",
    "CEFR mock",
    "Muntazam test yo'q"
  ], false);

  mc(form, "IELTS o'quvchilari to'liq mockni qanchalik tez-tez topshiradi?", [
    "Har hafta", "Ikki haftada bir", "Oyda bir", "2–3 oyda bir",
    "Faqat haqiqiy imtihondan oldin", "Hech qachon", "IELTS o'qitmaymiz"
  ], false);

  cb(form, "Test natijalari qayerda yoziladi?", [
    "Qog'oz jurnal", "Excel yoki Google Sheets", "CRM dasturi", "Telegram", "Yozilmaydi"
  ], true);

  mc(form, "Ota-onalar farzandining o'zlashtirishi haqida qanchalik tez-tez ma'lumot oladi?", [
    "Har hafta", "Oyda bir", "Mockdan keyin", "Faqat o'zlari so'raganda", "Hech qachon"
  ], false);

  // 3. Markazni boshqarish
  form.addPageBreakItem().setTitle("Markazni boshqarish");

  cb(form, "Hozir markazni nima orqali boshqarasiz?", [
    "ModMe", "AlfaCRM", "Boshqa CRM", "Excel yoki Google Sheets", "Qog'oz",
    "Faqat Telegram", "O'zimizning tizim"
  ], true);

  mc(form, "Dasturlarga oyiga qancha to'laysiz?", [
    "Hech narsa", "300 ming so'mdan kam", "300 ming – 1 mln so'm", "1–3 mln so'm", "3 mln so'mdan ko'p"
  ], false);

  var leave = cb(form, "O'quvchilar ketishining asosiy sabablari (3 tagacha tanlang)", [
    "Narx", "Natija (o'sish) ko'rinmaydi", "O'qituvchi ketdi", "Dars vaqti to'g'ri kelmadi",
    "Boshqa markazga o'tdi", "Maqsadiga erishdi", "Ko'chib ketdi yoki maktabni tugatdi"
  ], true);
  leave.setValidation(FormApp.createCheckboxValidation()
    .setHelpText("Ko'pi bilan 3 ta tanlang").requireSelectAtMost(3).build());

  form.addParagraphTextItem()
    .setTitle("Agar bitta dastur markazingizdagi bitta muammoni hal qila olsa, qaysi muammoni hal qilishini xohlardingiz?");

  // 4. Keyingi qadam
  form.addPageBreakItem().setTitle("Keyingi qadam");

  mc(form, "Testlar va natijalar qanday yuritilishini ko'rish uchun 30–40 daqiqaga markazingizga kelsak bo'ladimi?",
    ["Ha", "Keyinroq", "Yo'q"], false).setRequired(true);

  form.addTextItem()
    .setTitle("Ismingiz, markaz nomi va telefon yoki Telegram (ixtiyoriy)")
    .setHelpText("Faqat shu tadqiqot bo'yicha bog'lanish uchun ishlatamiz.");

  Logger.log("Share this link with owners: " + form.getPublishedUrl());
  Logger.log("Edit the form here: " + form.getEditUrl());
}

function mc(form, title, choices, other) {
  var item = form.addMultipleChoiceItem().setTitle(title).setChoiceValues(choices);
  if (other) item.showOtherOption(true);
  return item;
}

function cb(form, title, choices, other) {
  var item = form.addCheckboxItem().setTitle(title).setChoiceValues(choices);
  if (other) item.showOtherOption(true);
  return item;
}
