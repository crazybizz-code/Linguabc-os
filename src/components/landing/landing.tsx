import Link from "next/link";
import {
  BarChart3, Bell, BookOpen, CalendarCheck, ClipboardList, MessageCircle, ShieldCheck, Sparkles, Users, Wallet, Briefcase, Smartphone,
} from "lucide-react";

export type LandingLang = "uz" | "ru" | "en";
export const isLandingLang = (v: unknown): v is LandingLang => v === "uz" || v === "ru" || v === "en";

const SUPPORT = "https://t.me/JamySupportBot";

type Copy = {
  nav: { login: string; start: string };
  hero: { eyebrow: string; title: string; text: string; start: string; login: string; note: string };
  demoTitle: string;
  demo: string[];
  featuresTitle: string;
  features: [string, string][];
  rolesTitle: string;
  roles: [string, string][];
  stepsTitle: string;
  steps: [string, string][];
  trustTitle: string;
  trust: string[];
  priceTitle: string;
  priceText: string;
  priceCta: string;
  faqTitle: string;
  faq: [string, string][];
  finalTitle: string;
  finalText: string;
  support: string;
};

const COPY: Record<LandingLang, Copy> = {
  uz: {
    nav: { login: "Kirish", start: "Bepul boshlash" },
    hero: {
      eyebrow: "O‘quv markazlari uchun",
      title: "O‘quv markazingiz bitta tizimda",
      text: "O‘quvchilar, guruhlar va jadval, davomat, uy vazifalari, mock imtihonlar, to‘lovlar va o‘qituvchilar oyligi bir joyda. Ota-onalar esa hammasini Telegram orqali ko‘rib boradi.",
      start: "Bepul boshlash",
      login: "Kirish",
      note: "Ro‘yxatdan o‘tish 2 daqiqa. Ma’lumotlaringizni Exceldan o‘zimiz ko‘chirib beramiz.",
    },
    demoTitle: "Ota-ona Telegramda shunday xabar oladi",
    demo: ["❌ Aziz darsga kelmadi. IELTS B2 · Seshanba, 16:00", "✅ To‘lov qabul qilindi: 600 000 so‘m, chek R-000124. Rahmat!", "📊 Mock natijasi e’lon qilindi: umumiy ball 6.5"],
    featuresTitle: "Markazning har bir bo‘limi",
    features: [
      ["O‘quvchilar va guruhlar", "Har bir o‘quvchining guruhlari, davomati, to‘lovlari va natijalari bitta kartada. Haftalik jadvaldan darslar o‘zi yaratiladi."],
      ["Davomat", "O‘qituvchi darsda belgilaydi. Kelmagan o‘quvchining ota-onasiga darhol xabar boradi."],
      ["Uy vazifalari", "Jamy kutubxonasidagi maqola va podkastlar, yuklangan varaqa yoki AI yordamida yaratilgan topshiriq. Writing va speakingga AI izoh beradi."],
      ["Mock imtihonlar", "IELTS va Multilevel. Reading va listening onlayn, vaqt bilan topshiriladi va avtomatik tekshiriladi."],
      ["To‘lovlar", "Hisob-fakturalar, cheklar, qarzdorlar ro‘yxati va avtomatik eslatmalar. Paket va kurs bo‘yicha to‘lovlar ham bor."],
      ["O‘qituvchilar oyligi", "Har bir o‘qituvchiga o‘z qoidasi: oylik, dars uchun, o‘quvchi uchun yoki to‘lovlardan ulush. Oy oxirida hisob tayyor."],
      ["Ota-onalar uchun Telegram bot", "Davomat, to‘lovlar, uy vazifalari, natijalar va e’lonlar. O‘zbek va rus tillarida."],
      ["Hisobotlar va lidlar", "Daromad va xarajatlar, ketish xavfi bor o‘quvchilar, yangi murojaatlar va sinov darslari. Hammasini Excelga yuklab olish mumkin."],
    ],
    rolesTitle: "Har kim faqat o‘ziga keragini ko‘radi",
    roles: [
      ["Markaz egasi", "Butun markaz: pul, oylik, hisobotlar va sozlamalar."],
      ["Administrator", "O‘quvchilar, guruhlar, to‘lovlar va ota-onalar."],
      ["O‘qituvchi", "Faqat o‘z guruhlari: davomat, uy vazifasi va mock natijalari."],
      ["O‘quvchi va ota-ona", "O‘z jadvali, uy vazifalari, natijalari va to‘lovlari."],
    ],
    stepsTitle: "Qanday boshlanadi",
    steps: [
      ["Ro‘yxatdan o‘ting", "Markaz nomi va telefon raqamingizni kiriting. 2 daqiqa."],
      ["Ma’lumotlarni ko‘chiramiz", "Excel, daftar yoki boshqa tizimdan o‘quvchi va guruhlarni bepul ko‘chirib beramiz."],
      ["Jamoani taklif qiling", "O‘qituvchilar va ota-onalarga havola yuboring. Har biri o‘z kabinetiga kiradi."],
    ],
    trustTitle: "Ma’lumotlaringiz xavfsiz",
    trust: [
      "Har bir markazning ma’lumotlari alohida. Boshqa markaz ularni hech qachon ko‘rmaydi.",
      "Har bir rolning huquqlari ma’lumotlar bazasi darajasida tekshiriladi.",
      "Ikki bosqichli kirish va shifrlangan ulanish.",
      "Ma’lumotlar markazingizga tegishli: istalgan vaqtda Excelga yuklab olasiz.",
    ],
    priceTitle: "Narx",
    priceText: "Bepul sinov muddati bilan boshlaysiz. Narx o‘quvchilar soniga bog‘liq, to‘lov oyma-oy, uzoq muddatli shartnomasiz.",
    priceCta: "Narxni bilish",
    faqTitle: "Ko‘p beriladigan savollar",
    faq: [
      ["Telefonda ishlaydimi?", "Ha. Brauzerda ochib, ilova sifatida bosh ekranga qo‘shish mumkin. Ota-onalar uchun Telegram bot bor."],
      ["Ota-onalar onlayn to‘lay oladimi?", "Hozircha to‘lov markazda qabul qilinadi va tizimga yoziladi. Onlayn to‘lov tez orada qo‘shiladi."],
      ["Boshqa tizimdan o‘tish qiyinmi?", "Yo‘q. O‘quvchilar va guruhlarni Exceldan import qilish mumkin, yoki biz o‘zimiz bepul ko‘chirib beramiz."],
      ["Qaysi tillarda?", "Xodimlar uchun o‘zbek, rus va ingliz. Ota-onalar boti o‘zbek va rus tilida."],
    ],
    finalTitle: "Markazingizni bugun ulang",
    finalText: "Savollaringiz bo‘lsa, Telegramda yozing.",
    support: "Qo‘llab-quvvatlash",
  },
  ru: {
    nav: { login: "Войти", start: "Начать бесплатно" },
    hero: {
      eyebrow: "Для учебных центров",
      title: "Весь учебный центр в одной системе",
      text: "Ученики, группы и расписание, посещаемость, домашние задания, пробные экзамены, оплаты и зарплаты преподавателей в одном месте. А родители следят за всем в Telegram.",
      start: "Начать бесплатно",
      login: "Войти",
      note: "Регистрация за 2 минуты. Данные из Excel перенесём сами.",
    },
    demoTitle: "Такие сообщения родитель получает в Telegram",
    demo: ["❌ Пропуск урока: Азиз. IELTS B2 · Вторник, 16:00", "✅ Оплата получена: 600 000 сум, чек R-000124. Спасибо!", "📊 Опубликован результат mock: общий балл 6.5"],
    featuresTitle: "Каждый участок работы центра",
    features: [
      ["Ученики и группы", "Группы, посещаемость, оплаты и результаты каждого ученика в одной карточке. Уроки создаются из недельного расписания сами."],
      ["Посещаемость", "Преподаватель отмечает на уроке. Родитель отсутствующего сразу получает сообщение."],
      ["Домашние задания", "Статьи и подкасты из библиотеки Jamy, загруженный лист или задание, созданное с ИИ. ИИ комментирует writing и speaking."],
      ["Пробные экзамены", "IELTS и Multilevel. Reading и listening онлайн, с таймером и автоматической проверкой."],
      ["Оплаты", "Счета, чеки, список должников и автоматические напоминания. Есть оплата пакетами и за курс."],
      ["Зарплаты преподавателей", "У каждого своё правило: оклад, за урок, за ученика или доля от оплат. В конце месяца расчёт готов."],
      ["Telegram-бот для родителей", "Посещаемость, оплаты, домашние задания, результаты и объявления. На узбекском и русском."],
      ["Отчёты и заявки", "Доходы и расходы, ученики, которые могут уйти, новые заявки и пробные уроки. Всё можно выгрузить в Excel."],
    ],
    rolesTitle: "Каждый видит только своё",
    roles: [
      ["Владелец", "Весь центр: деньги, зарплаты, отчёты и настройки."],
      ["Администратор", "Ученики, группы, оплаты и родители."],
      ["Преподаватель", "Только свои группы: посещаемость, домашние задания и результаты mock."],
      ["Ученик и родитель", "Своё расписание, задания, результаты и оплаты."],
    ],
    stepsTitle: "Как начать",
    steps: [
      ["Зарегистрируйтесь", "Название центра и ваш номер телефона. 2 минуты."],
      ["Перенесём данные", "Бесплатно перенесём учеников и группы из Excel, тетради или другой системы."],
      ["Пригласите команду", "Отправьте ссылку преподавателям и родителям. Каждый входит в свой кабинет."],
    ],
    trustTitle: "Ваши данные в безопасности",
    trust: [
      "Данные каждого центра отделены. Другой центр их никогда не увидит.",
      "Права каждой роли проверяются на уровне базы данных.",
      "Двухэтапный вход и зашифрованное соединение.",
      "Данные принадлежат вашему центру: выгрузка в Excel в любой момент.",
    ],
    priceTitle: "Цена",
    priceText: "Начинаете с бесплатного пробного периода. Цена зависит от числа учеников, оплата помесячно, без долгосрочного договора.",
    priceCta: "Узнать цену",
    faqTitle: "Частые вопросы",
    faq: [
      ["Работает на телефоне?", "Да. Откройте в браузере и добавьте на главный экран как приложение. Для родителей есть Telegram-бот."],
      ["Могут ли родители платить онлайн?", "Пока оплата принимается в центре и записывается в систему. Онлайн-оплата скоро появится."],
      ["Сложно перейти с другой системы?", "Нет. Учеников и группы можно импортировать из Excel, или мы бесплатно перенесём их сами."],
      ["На каких языках?", "Для сотрудников узбекский, русский и английский. Бот для родителей на узбекском и русском."],
    ],
    finalTitle: "Подключите центр сегодня",
    finalText: "Есть вопросы? Напишите в Telegram.",
    support: "Поддержка",
  },
  en: {
    nav: { login: "Log in", start: "Start free" },
    hero: {
      eyebrow: "For learning centres",
      title: "Your whole learning centre in one system",
      text: "Students, groups and timetables, attendance, homework, mock tests, payments and teacher payroll in one place. Parents follow it all on Telegram.",
      start: "Start free",
      login: "Log in",
      note: "Signing up takes 2 minutes. We move your data from Excel for you.",
    },
    demoTitle: "What a parent receives on Telegram",
    demo: ["❌ Aziz missed today's lesson. IELTS B2 · Tuesday, 16:00", "✅ Payment received: 600,000 UZS, receipt R-000124. Thank you!", "📊 Mock result released: overall band 6.5"],
    featuresTitle: "Every part of the centre",
    features: [
      ["Students and groups", "Each student's groups, attendance, payments and results on one card. Lessons are created from the weekly timetable."],
      ["Attendance", "Teachers mark it in class. The parent of an absent student is told at once."],
      ["Homework", "Articles and podcasts from the Jamy library, an uploaded worksheet, or a task made with AI. AI comments on writing and speaking."],
      ["Mock tests", "IELTS and Multilevel. Reading and listening online, timed and marked automatically."],
      ["Payments", "Invoices, receipts, a debtors list and automatic reminders. Package and course plans too."],
      ["Teacher payroll", "Each teacher has a rule: fixed, per lesson, per student or a share of fees. At the end of the month the payslips are ready."],
      ["Telegram bot for parents", "Attendance, payments, homework, results and announcements, in Uzbek and Russian."],
      ["Reports and leads", "Income and expenses, students at risk of leaving, new enquiries and trial lessons. Everything downloads to Excel."],
    ],
    rolesTitle: "Everyone sees only what they need",
    roles: [
      ["Owner", "The whole centre: money, payroll, reports and settings."],
      ["Administrator", "Students, groups, payments and parents."],
      ["Teacher", "Their own groups only: attendance, homework and mock results."],
      ["Student and parent", "Their own timetable, homework, results and payments."],
    ],
    stepsTitle: "How to start",
    steps: [
      ["Sign up", "Your centre's name and your phone number. 2 minutes."],
      ["We move your data", "We move students and groups from Excel, a notebook or another system for free."],
      ["Invite your team", "Send teachers and parents a link. Each gets their own account."],
    ],
    trustTitle: "Your data is safe",
    trust: [
      "Each centre's data is kept apart. No other centre can ever see it.",
      "Every role's rights are checked by the database itself.",
      "Two-step sign-in and encrypted connections.",
      "The data belongs to your centre: download it to Excel at any time.",
    ],
    priceTitle: "Price",
    priceText: "You start with a free trial. The price depends on the number of students; you pay monthly, with no long contract.",
    priceCta: "Ask about price",
    faqTitle: "Common questions",
    faq: [
      ["Does it work on a phone?", "Yes. Open it in the browser and add it to your home screen as an app. Parents have the Telegram bot."],
      ["Can parents pay online?", "Not yet: payments are taken at the centre and recorded in Jamy. Online payment is coming soon."],
      ["Is it hard to move from another system?", "No. Import students and groups from Excel, or we move them for you for free."],
      ["Which languages?", "Uzbek, Russian and English for staff. The parents' bot speaks Uzbek and Russian."],
    ],
    finalTitle: "Connect your centre today",
    finalText: "Questions? Write to us on Telegram.",
    support: "Support",
  },
};

const FEATURE_ICONS = [Users, CalendarCheck, BookOpen, ClipboardList, Wallet, Briefcase, Bell, BarChart3];
const LANG_LABEL: Record<LandingLang, string> = { uz: "O‘zbekcha", ru: "Русский", en: "English" };

/** Public page for visitors who are not signed in. Server-rendered, no client JavaScript. */
export function Landing({ lang }: { lang: LandingLang }) {
  const c = COPY[lang];
  const q = lang === "uz" ? "" : `?lang=${lang}`;
  return (
    <div lang={lang} className="min-h-screen bg-[#F5ECE8] text-[#17211D]">
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-5 sm:px-6">
        <Link href={`/${q}`} className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#12392B]">
            <Sparkles className="h-4 w-4 text-[#E8DCCB]" strokeWidth={1.8} />
          </span>
          <span className="text-[17px] font-semibold tracking-[-0.02em]">Jamy</span>
        </Link>
        <nav className="flex items-center gap-2 text-[13px]">
          <span className="hidden gap-1 sm:flex">
            {(Object.keys(LANG_LABEL) as LandingLang[]).map((l) => (
              <Link key={l} href={l === "uz" ? "/" : `/?lang=${l}`} aria-current={l === lang ? "true" : undefined}
                className={l === lang ? "rounded-full bg-[#12392B] px-2.5 py-1 text-[#FAF5EF]" : "rounded-full px-2.5 py-1 text-[#3B4A42] hover:bg-[#FCF8F4]"}>
                {l.toUpperCase()}
              </Link>
            ))}
          </span>
          <Link href="/login" className="rounded-full px-3 py-1.5 font-medium text-[#12392B] hover:bg-[#FCF8F4]">{c.nav.login}</Link>
          <Link href="/register" className="rounded-full bg-[#12392B] px-3.5 py-1.5 font-medium text-[#FAF5EF] hover:bg-[#0E2E22]">{c.nav.start}</Link>
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-14 pt-6 sm:px-6 lg:grid-cols-[1.15fr_1fr] lg:pt-12">
          <div>
            <p className="text-[12px] font-medium uppercase tracking-[0.12em] text-[#5C7A6A]">{c.hero.eyebrow}</p>
            <h1 className="mt-3 text-[34px] font-semibold leading-[1.1] tracking-[-0.03em] sm:text-[46px]">{c.hero.title}</h1>
            <p className="mt-4 max-w-xl text-[16px] leading-relaxed text-[#46564E]">{c.hero.text}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/register" className="rounded-[12px] bg-[#12392B] px-5 py-3 text-[15px] font-medium text-[#FAF5EF] hover:bg-[#0E2E22]">{c.hero.start}</Link>
              <Link href="/login" className="rounded-[12px] border border-[#D9CBC2] bg-[#FCF8F4] px-5 py-3 text-[15px] font-medium text-[#12392B] hover:bg-white">{c.hero.login}</Link>
            </div>
            <p className="mt-4 text-[13px] text-[#6B7A72]">{c.hero.note}</p>
          </div>
          <div className="rounded-[24px] bg-[#12392B] p-5 text-[#FAF5EF] shadow-[0_20px_60px_-30px_rgba(18,57,43,0.6)] sm:p-6">
            <p className="flex items-center gap-2 text-[13px] text-[#C9DACF]"><Smartphone className="h-4 w-4" /> {c.demoTitle}</p>
            <ul className="mt-4 space-y-2.5">
              {c.demo.map((m) => (
                <li key={m} className="rounded-[14px] rounded-tl-[4px] bg-[#FCF8F4] px-3.5 py-2.5 text-[14px] leading-snug text-[#17211D]">{m}</li>
              ))}
            </ul>
            <p className="mt-4 text-[12px] text-[#8FAA9C]">@JamyUzBot</p>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <h2 className="text-[26px] font-semibold tracking-[-0.02em]">{c.featuresTitle}</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {c.features.map(([title, text], i) => {
              const Icon = FEATURE_ICONS[i];
              return (
                <div key={title} className="rounded-[18px] bg-[#FCF8F4] p-5">
                  <Icon className="h-5 w-5 text-[#12392B]" strokeWidth={1.7} />
                  <h3 className="mt-3 text-[15px] font-semibold">{title}</h3>
                  <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#56655D]">{text}</p>
                </div>
              );
            })}
          </div>
        </section>

        <section className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:px-6 lg:grid-cols-2">
          <div>
            <h2 className="text-[26px] font-semibold tracking-[-0.02em]">{c.rolesTitle}</h2>
            <dl className="mt-5 space-y-3">
              {c.roles.map(([who, what]) => (
                <div key={who} className="rounded-[14px] bg-[#FCF8F4] px-4 py-3">
                  <dt className="text-[14px] font-semibold">{who}</dt>
                  <dd className="text-[13.5px] text-[#56655D]">{what}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div>
            <h2 className="text-[26px] font-semibold tracking-[-0.02em]">{c.stepsTitle}</h2>
            <ol className="mt-5 space-y-3">
              {c.steps.map(([title, text], i) => (
                <li key={title} className="flex gap-3 rounded-[14px] bg-[#FCF8F4] px-4 py-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#12392B] text-[13px] font-semibold text-[#FAF5EF]">{i + 1}</span>
                  <div><p className="text-[14px] font-semibold">{title}</p><p className="text-[13.5px] text-[#56655D]">{text}</p></div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto grid max-w-6xl gap-6 px-4 py-12 sm:px-6 lg:grid-cols-2">
          <div className="rounded-[22px] bg-[#12392B] p-6 text-[#FAF5EF]">
            <h2 className="flex items-center gap-2 text-[22px] font-semibold tracking-[-0.02em]"><ShieldCheck className="h-5 w-5" /> {c.trustTitle}</h2>
            <ul className="mt-4 space-y-2.5 text-[14px] leading-relaxed text-[#DCE7E0]">
              {c.trust.map((t) => <li key={t}>· {t}</li>)}
            </ul>
          </div>
          <div className="rounded-[22px] bg-[#FCF8F4] p-6">
            <h2 className="text-[22px] font-semibold tracking-[-0.02em]">{c.priceTitle}</h2>
            <p className="mt-3 text-[14.5px] leading-relaxed text-[#46564E]">{c.priceText}</p>
            <a href={SUPPORT} target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex items-center gap-2 rounded-[12px] bg-[#12392B] px-4 py-2.5 text-[14px] font-medium text-[#FAF5EF] hover:bg-[#0E2E22]">
              <MessageCircle className="h-4 w-4" /> {c.priceCta}
            </a>
          </div>
        </section>

        <section className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
          <h2 className="text-[26px] font-semibold tracking-[-0.02em]">{c.faqTitle}</h2>
          <div className="mt-5 divide-y divide-[#E3D6CD] rounded-[18px] bg-[#FCF8F4]">
            {c.faq.map(([q2, a]) => (
              <details key={q2} className="group px-5 py-4">
                <summary className="cursor-pointer list-none text-[14.5px] font-medium marker:hidden">{q2}</summary>
                <p className="mt-2 text-[14px] leading-relaxed text-[#56655D]">{a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6">
          <div className="rounded-[24px] bg-[#12392B] px-6 py-10 text-center text-[#FAF5EF]">
            <h2 className="text-[26px] font-semibold tracking-[-0.02em] sm:text-[30px]">{c.finalTitle}</h2>
            <p className="mt-2 text-[14.5px] text-[#C9DACF]">{c.finalText}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link href="/register" className="rounded-[12px] bg-[#FCF8F4] px-5 py-3 text-[15px] font-medium text-[#12392B] hover:bg-white">{c.hero.start}</Link>
              <a href={SUPPORT} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-[12px] border border-[#FCF8F4]/30 px-5 py-3 text-[15px] font-medium hover:bg-[#FCF8F4]/10">
                <MessageCircle className="h-4 w-4" /> @JamySupportBot
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 pb-8 text-[12.5px] text-[#6B7A72] sm:px-6">
        <span>© {new Date().getFullYear()} Jamy</span>
        <span className="flex gap-3">
          {(Object.keys(LANG_LABEL) as LandingLang[]).map((l) => (
            <Link key={l} href={l === "uz" ? "/" : `/?lang=${l}`} className="hover:text-[#12392B]">{LANG_LABEL[l]}</Link>
          ))}
          <a href={SUPPORT} target="_blank" rel="noopener noreferrer" className="hover:text-[#12392B]">{c.support}</a>
        </span>
      </footer>
    </div>
  );
}
