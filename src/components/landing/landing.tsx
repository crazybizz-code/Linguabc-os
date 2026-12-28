import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { withParams } from "@/lib/auth/portals";
import { InstallApp, type InstallTexts } from "@/components/install-app";
import {
  ArrowRight, BarChart3, BookOpen, Briefcase, CalendarClock, Check, ClipboardList, Inbox, MessageCircle, ShieldCheck, Sparkles,
} from "lucide-react";

export type LandingLang = "uz" | "ru" | "en";
export const isLandingLang = (v: unknown): v is LandingLang => v === "uz" || v === "ru" || v === "en";

const SUPPORT = "https://t.me/JamySupportBot";

type Story = { kicker: string; title: string; text: string; points: string[] };
type Copy = {
  nav: { login: string; start: string };
  hero: { pill: string; title: string; accent: string; text: string; start: string; ask: string };
  facts: string[];
  bubbles: string[];
  replace: { label: string; items: string[]; result: string };
  stories: [Story, Story, Story];
  moreTitle: string;
  more: [string, string][];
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
  alt: { dashboard: string; payments: string; students: string; phone: string };
  install: InstallTexts;
};

const COPY: Record<LandingLang, Copy> = {
  uz: {
    nav: { login: "Kirish", start: "Bepul boshlash" },
    hero: {
      pill: "O‘quv markazlari uchun",
      title: "Markazingizni Excel va daftarsiz",
      accent: "boshqaring",
      text: "Davomat, to‘lovlar, uy vazifalari, mock imtihonlar va o‘qituvchilar oyligi bitta tizimda. Ota-onalar hammasini Telegramda ko‘rib boradi.",
      start: "Bepul boshlash",
      ask: "Savol berish",
    },
    facts: ["Ro‘yxatdan o‘tish 2 daqiqa", "Ma’lumotlarni bepul ko‘chiramiz", "Oyma-oy to‘lov, shartnomasiz"],
    bubbles: ["❌ Aziz bugun darsga kelmadi", "✅ To‘lov qabul qilindi: 600 000 so‘m"],
    replace: { label: "Endi kerak emas", items: ["Excel jadvallari", "Davomat daftari", "Telegram guruhlaridagi e’lonlar", "Qog‘oz cheklar"], result: "Hammasi bitta tizimda, har bir xodimning o‘z kabinetida." },
    stories: [
      { kicker: "To‘lovlar", title: "Kim to‘ladi va kim qarzdor, bir qarashda", text: "Har oy hisob-fakturalar o‘zi yoziladi. Siz faqat to‘lovni qayd etasiz, qolganini tizim kuzatadi.",
        points: ["To‘lov muddatidan 3 kun oldin va kechiksa har hafta ota-onaga eslatma", "Chek, qarzdorlar ro‘yxati va oylik tushum", "Paket va kurs bo‘yicha to‘lovlar"] },
      { kicker: "Ota-onalar", title: "Ota-onalar so‘ramasdan biladi", text: "Farzandi darsga kelmasa, to‘lov qabul qilinsa yoki natija chiqsa, ota-ona darhol Telegramda xabar oladi.",
        points: ["Shanba kungi haftalik hisobot", "Davomat, uy vazifalari va natijalar bir tugmada", "O‘zbek va rus tilida"] },
      { kicker: "O‘quvchilar", title: "Har bir o‘quvchi bitta qatorda", text: "Davomat, to‘lov holati va o‘zlashtirish yonma-yon. Ketish xavfi bor o‘quvchilarni tizim o‘zi belgilaydi.",
        points: ["Exceldan bir bosishda import", "Guruh va o‘qituvchi bo‘yicha saralash", "Har bir o‘quvchining to‘liq tarixi"] },
    ],
    moreTitle: "Yana nimalar bor",
    more: [
      ["Uy vazifalari", "Kutubxona, yuklangan varaqa yoki AI. Writing va speakingga AI izoh beradi."],
      ["Mock imtihonlar", "IELTS va Multilevel, onlayn va vaqt bilan, avtomatik tekshiruv."],
      ["O‘qituvchilar oyligi", "Oylik, dars yoki o‘quvchi uchun, yoki to‘lovlardan ulush."],
      ["Lidlar", "Yangi murojaatlar, sinov darslari va eslatmalar."],
      ["Jadval", "Xona va o‘qituvchi to‘qnashuvi tekshiriladi, darslar o‘zi yaratiladi."],
      ["Hisobotlar", "Daromad, xarajat va davomat. Hammasini Excelga yuklab olasiz."],
    ],
    stepsTitle: "Uch qadamda boshlaysiz",
    steps: [
      ["Ro‘yxatdan o‘ting", "Markaz nomi va telefon raqamingiz. 2 daqiqa."],
      ["Ma’lumotlarni ko‘chiramiz", "Excel, daftar yoki boshqa tizimdan, bepul."],
      ["Jamoani taklif qiling", "O‘qituvchi va ota-onalarga havola yuborasiz."],
    ],
    trustTitle: "Ma’lumotlaringiz xavfsiz",
    trust: ["Har bir markazning ma’lumotlari alohida saqlanadi", "Rollar huquqi ma’lumotlar bazasida tekshiriladi", "Ikki bosqichli kirish va shifrlangan ulanish", "Ma’lumotlar sizniki: istalgan vaqtda Excelga yuklab olasiz"],
    priceTitle: "Narx",
    priceText: "Bepul sinov muddati bilan boshlaysiz. Narx o‘quvchilar soniga bog‘liq, to‘lov oyma-oy, uzoq muddatli shartnomasiz.",
    priceCta: "Narxni bilish",
    faqTitle: "Savollar",
    faq: [
      ["Telefonda ishlaydimi?", "Ha. Brauzerda ochib, ilova sifatida bosh ekranga qo‘shish mumkin. Ota-onalar uchun Telegram bot bor."],
      ["Ota-onalar onlayn to‘lay oladimi?", "Hozircha to‘lov markazda qabul qilinadi va tizimga yoziladi. Onlayn to‘lov tez orada qo‘shiladi."],
      ["Boshqa tizimdan o‘tish qiyinmi?", "Yo‘q. O‘quvchilar va guruhlarni Exceldan import qilish mumkin, yoki biz o‘zimiz bepul ko‘chirib beramiz."],
      ["Qaysi tillarda?", "Xodimlar uchun o‘zbek, rus va ingliz. Ota-onalar boti o‘zbek va rus tilida."],
    ],
    finalTitle: "Markazingizni bugun ulang",
    finalText: "Savollaringiz bo‘lsa, Telegramda yozing.",
    support: "Qo‘llab-quvvatlash",
    alt: { dashboard: "Jamy: markaz egasining bosh sahifasi", payments: "Jamy: to‘lovlar sahifasi", students: "Jamy: o‘quvchilar ro‘yxati", phone: "Jamy: ota-ona telefonda" },
    install: {"title": "Jamy’ni telefoningizga o‘rnating", "text": "Oddiy ilovadek bir bosishda ochiladi.", "button": "Ilovani o‘rnatish", "iosStep1": "Ekran pastidagi «Ulashish» tugmasini bosing", "iosStep2": "«Bosh ekranga qo‘shish» ni tanlang", "iosSafari": "iPhone’ga o‘rnatish uchun bu sahifani Safari’da oching.", "hide": "Yopish"},
  },
  ru: {
    nav: { login: "Войти", start: "Начать бесплатно" },
    hero: {
      pill: "Для учебных центров",
      title: "Управляйте центром без Excel и",
      accent: "тетрадей",
      text: "Посещаемость, оплаты, домашние задания, пробные экзамены и зарплаты преподавателей в одной системе. Родители видят всё в Telegram.",
      start: "Начать бесплатно",
      ask: "Задать вопрос",
    },
    facts: ["Регистрация за 2 минуты", "Перенесём данные бесплатно", "Оплата помесячно, без договора"],
    bubbles: ["❌ Пропуск урока: Азиз", "✅ Оплата получена: 600 000 сум"],
    replace: { label: "Больше не нужно", items: ["Таблицы Excel", "Журнал посещаемости", "Объявления в Telegram-группах", "Бумажные чеки"], result: "Всё в одной системе, у каждого сотрудника свой кабинет." },
    stories: [
      { kicker: "Оплаты", title: "Кто заплатил и кто должен, с одного взгляда", text: "Счета выставляются каждый месяц сами. Вы только отмечаете оплату, остальное система отслеживает.",
        points: ["Напоминание родителю за 3 дня до срока и каждую неделю при просрочке", "Чеки, список должников и поступления за месяц", "Оплата пакетами и за курс"] },
      { kicker: "Родители", title: "Родители узнают, не спрашивая", text: "Пропуск урока, полученная оплата или новый результат: родитель сразу получает сообщение в Telegram.",
        points: ["Недельный отчёт по субботам", "Посещаемость, задания и результаты в одно нажатие", "На узбекском и русском"] },
      { kicker: "Ученики", title: "Каждый ученик в одной строке", text: "Посещаемость, оплата и успеваемость рядом. Учеников, которые могут уйти, система отмечает сама.",
        points: ["Импорт из Excel в одно нажатие", "Фильтры по группе и преподавателю", "Полная история каждого ученика"] },
    ],
    moreTitle: "Что ещё есть",
    more: [
      ["Домашние задания", "Библиотека, загруженный лист или ИИ. ИИ комментирует writing и speaking."],
      ["Пробные экзамены", "IELTS и Multilevel, онлайн с таймером и автопроверкой."],
      ["Зарплаты", "Оклад, за урок, за ученика или доля от оплат."],
      ["Заявки", "Новые обращения, пробные уроки и напоминания."],
      ["Расписание", "Проверка пересечений кабинетов и преподавателей, уроки создаются сами."],
      ["Отчёты", "Доходы, расходы и посещаемость. Всё выгружается в Excel."],
    ],
    stepsTitle: "Три шага, чтобы начать",
    steps: [
      ["Зарегистрируйтесь", "Название центра и ваш телефон. 2 минуты."],
      ["Перенесём данные", "Из Excel, тетради или другой системы, бесплатно."],
      ["Пригласите команду", "Отправьте ссылку преподавателям и родителям."],
    ],
    trustTitle: "Ваши данные в безопасности",
    trust: ["Данные каждого центра хранятся отдельно", "Права ролей проверяются в базе данных", "Двухэтапный вход и зашифрованное соединение", "Данные ваши: выгрузка в Excel в любой момент"],
    priceTitle: "Цена",
    priceText: "Начинаете с бесплатного пробного периода. Цена зависит от числа учеников, оплата помесячно, без долгосрочного договора.",
    priceCta: "Узнать цену",
    faqTitle: "Вопросы",
    faq: [
      ["Работает на телефоне?", "Да. Откройте в браузере и добавьте на главный экран как приложение. Для родителей есть Telegram-бот."],
      ["Могут ли родители платить онлайн?", "Пока оплата принимается в центре и записывается в систему. Онлайн-оплата скоро появится."],
      ["Сложно перейти с другой системы?", "Нет. Учеников и группы можно импортировать из Excel, или мы бесплатно перенесём их сами."],
      ["На каких языках?", "Для сотрудников узбекский, русский и английский. Бот для родителей на узбекском и русском."],
    ],
    finalTitle: "Подключите центр сегодня",
    finalText: "Есть вопросы? Напишите в Telegram.",
    support: "Поддержка",
    alt: { dashboard: "Jamy: главная страница владельца", payments: "Jamy: страница оплат", students: "Jamy: список учеников", phone: "Jamy: кабинет родителя на телефоне" },
    install: {"title": "Установите Jamy на телефон", "text": "Открывается в одно касание, как обычное приложение.", "button": "Установить приложение", "iosStep1": "Нажмите «Поделиться» внизу экрана", "iosStep2": "Выберите «На экран Домой»", "iosSafari": "Чтобы установить на iPhone, откройте эту страницу в Safari.", "hide": "Скрыть"},
  },
  en: {
    nav: { login: "Log in", start: "Start free" },
    hero: {
      pill: "For learning centres",
      title: "Run your centre without spreadsheets and",
      accent: "notebooks",
      text: "Attendance, payments, homework, mock tests and teacher payroll in one system. Parents follow it all on Telegram.",
      start: "Start free",
      ask: "Ask a question",
    },
    facts: ["Sign up in 2 minutes", "We move your data for free", "Monthly, no contract"],
    bubbles: ["❌ Aziz missed today's lesson", "✅ Payment received: 600,000 UZS"],
    replace: { label: "No longer needed", items: ["Excel sheets", "The attendance notebook", "Announcements in Telegram groups", "Paper receipts"], result: "Everything in one system, with an account for each member of staff." },
    stories: [
      { kicker: "Payments", title: "Who paid and who owes, at a glance", text: "Invoices are created every month. You record the payment; the system keeps track of the rest.",
        points: ["Reminders to parents 3 days before the due date, then weekly if late", "Receipts, a debtors list and monthly income", "Package and course plans"] },
      { kicker: "Parents", title: "Parents know without asking", text: "A missed lesson, a payment received, a new result: the parent hears about it on Telegram at once.",
        points: ["A weekly report every Saturday", "Attendance, homework and results in one tap", "In Uzbek and Russian"] },
      { kicker: "Students", title: "Every student on one line", text: "Attendance, payment status and progress side by side. Students at risk of leaving are flagged for you.",
        points: ["Import from Excel in one go", "Filter by group and teacher", "Each student's full history"] },
    ],
    moreTitle: "There is more",
    more: [
      ["Homework", "The library, an uploaded worksheet, or AI. AI comments on writing and speaking."],
      ["Mock tests", "IELTS and Multilevel, online, timed and marked automatically."],
      ["Payroll", "Fixed, per lesson, per student, or a share of fees."],
      ["Leads", "New enquiries, trial lessons and follow-up reminders."],
      ["Timetable", "Room and teacher clashes are checked; lessons are created for you."],
      ["Reports", "Income, expenses and attendance. Everything downloads to Excel."],
    ],
    stepsTitle: "Three steps to start",
    steps: [
      ["Sign up", "Your centre's name and phone number. 2 minutes."],
      ["We move your data", "From Excel, a notebook or another system, for free."],
      ["Invite your team", "Send teachers and parents a link."],
    ],
    trustTitle: "Your data is safe",
    trust: ["Each centre's data is kept apart", "Every role's rights are checked in the database", "Two-step sign-in and encrypted connections", "The data is yours: download it to Excel any time"],
    priceTitle: "Price",
    priceText: "You start with a free trial. The price depends on the number of students; you pay monthly, with no long contract.",
    priceCta: "Ask about price",
    faqTitle: "Questions",
    faq: [
      ["Does it work on a phone?", "Yes. Open it in the browser and add it to your home screen as an app. Parents have the Telegram bot."],
      ["Can parents pay online?", "Not yet: payments are taken at the centre and recorded in Jamy. Online payment is coming soon."],
      ["Is it hard to move from another system?", "No. Import students and groups from Excel, or we move them for you for free."],
      ["Which languages?", "Uzbek, Russian and English for staff. The parents' bot speaks Uzbek and Russian."],
    ],
    finalTitle: "Connect your centre today",
    finalText: "Questions? Write to us on Telegram.",
    support: "Support",
    alt: { dashboard: "Jamy: the owner's dashboard", payments: "Jamy: the payments page", students: "Jamy: the student list", phone: "Jamy: the parent's view on a phone" },
    install: {"title": "Install Jamy on your phone", "text": "Opens in one tap, like any other app.", "button": "Install the app", "iosStep1": "Tap Share at the bottom of the screen", "iosStep2": "Choose Add to Home Screen", "iosSafari": "To install on iPhone, open this page in Safari.", "hide": "Hide"},
  },
};

/** Screenshots of the real app in the page language (public/landing). */
const shot = (name: string, lang: LandingLang) => `/landing/${name}${lang === "uz" ? "" : `-${lang}`}.webp`;

const MORE_ICONS = [BookOpen, ClipboardList, Briefcase, Inbox, CalendarClock, BarChart3];
const LANG_LABEL: Record<LandingLang, string> = { uz: "O‘zbekcha", ru: "Русский", en: "English" };

function BrowserFrame({ src, alt, priority = false }: { src: string; alt: string; priority?: boolean }) {
  return (
    <div className="overflow-hidden rounded-[18px] bg-[#0B241B] p-1.5 shadow-[0_40px_90px_-40px_rgba(0,0,0,0.7)] ring-1 ring-white/10">
      <div className="flex items-center gap-1.5 px-2.5 py-2">
        <span className="h-2.5 w-2.5 rounded-full bg-[#F0C9C2]" /><span className="h-2.5 w-2.5 rounded-full bg-[#F3D9B5]" /><span className="h-2.5 w-2.5 rounded-full bg-[#CFE0CB]" />
        <span className="ml-3 hidden rounded-full bg-white/10 px-3 py-0.5 text-[11px] text-[#9FB8AA] sm:inline">Jamy</span>
      </div>
      <Image src={src} alt={alt} width={1600} height={1000} priority={priority} sizes="(min-width: 1024px) 760px, 100vw" className="rounded-[12px]" />
    </div>
  );
}

function PhoneFrame({ src, alt, className = "" }: { src: string; alt: string; className?: string }) {
  return (
    <div className={`w-[190px] overflow-hidden rounded-[34px] border-[7px] border-[#0B241B] bg-[#0B241B] shadow-[0_30px_70px_-30px_rgba(0,0,0,0.75)] sm:w-[220px] ${className}`}>
      <Image src={src} alt={alt} width={600} height={1298} sizes="220px" className="rounded-[27px]" />
    </div>
  );
}

function Bubble({ text, className = "" }: { text: string; className?: string }) {
  return (
    <div className={`rounded-[16px] rounded-bl-[4px] bg-[#FCF8F4] px-3.5 py-2.5 text-[13px] font-medium text-[#17211D] shadow-[0_18px_40px_-20px_rgba(0,0,0,0.55)] ${className}`}>
      {text}
      <span className="ml-2 align-middle text-[10px] text-[#8A9A91]">@JamyUzBot</span>
    </div>
  );
}

/** Public page for visitors who are not signed in. Server-rendered, no client JavaScript. */
export function Landing({ lang }: { lang: LandingLang }) {
  const c = COPY[lang];
  const home = lang === "uz" ? "/" : `/?lang=${lang}`;
  const [pay, parents, students] = c.stories;
  return (
    <div lang={lang} className="min-h-screen bg-[#F5ECE8] text-[#17211D]">
      {/* hero */}
      <section className="relative overflow-hidden bg-[#12392B] text-[#FAF5EF]">
        <div className="pointer-events-none absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full bg-[#2E6B52]/40 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-56 -left-32 h-[480px] w-[480px] rounded-full bg-[#E9B872]/10 blur-3xl" />
        <header className="relative mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-5 sm:px-6">
          <Link href={home} className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-white/10 ring-1 ring-white/15">
              <Sparkles className="h-4 w-4 text-[#E8DCCB]" strokeWidth={1.8} />
            </span>
            <span className="text-[18px] font-semibold tracking-[-0.02em]">Jamy</span>
          </Link>
          <nav className="flex items-center gap-1.5 text-[13px]">
            <span className="mr-1 hidden gap-0.5 sm:flex">
              {(Object.keys(LANG_LABEL) as LandingLang[]).map((l) => (
                <Link key={l} href={l === "uz" ? "/" : `/?lang=${l}`} aria-current={l === lang ? "true" : undefined}
                  className={l === lang ? "rounded-full bg-white/15 px-2.5 py-1 font-medium" : "rounded-full px-2.5 py-1 text-[#B9CEC2] hover:text-white"}>
                  {l.toUpperCase()}
                </Link>
              ))}
            </span>
            <Link href={withParams("/signin", lang)} className="rounded-full px-3 py-1.5 font-medium text-[#E8F0EB] hover:bg-white/10">{c.nav.login}</Link>
            <Link href="/register" className="hidden rounded-full bg-[#FCF8F4] px-3.5 py-1.5 font-medium text-[#12392B] hover:bg-white sm:inline-block">{c.nav.start}</Link>
          </nav>
        </header>

        <div className="relative mx-auto max-w-6xl px-4 pb-0 pt-8 sm:px-6 lg:pt-14">
          <div className="max-w-3xl">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[12.5px] text-[#D6E4DC] ring-1 ring-white/15">
              <span className="h-1.5 w-1.5 rounded-full bg-[#E9B872]" /> {c.hero.pill}
            </span>
            <h1 className="mt-5 text-[38px] font-semibold leading-[1.05] tracking-[-0.035em] sm:text-[56px] lg:text-[64px]">
              {c.hero.title} <span className="text-[#E9B872]">{c.hero.accent}</span>
            </h1>
            <p className="mt-5 max-w-2xl text-[16.5px] leading-relaxed text-[#C9DACF] sm:text-[18px]">{c.hero.text}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/register" className="inline-flex items-center gap-2 rounded-[14px] bg-[#FCF8F4] px-6 py-3.5 text-[15px] font-semibold text-[#12392B] hover:bg-white">
                {c.hero.start} <ArrowRight className="h-4 w-4" />
              </Link>
              <a href={SUPPORT} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-[14px] px-6 py-3.5 text-[15px] font-medium text-[#FAF5EF] ring-1 ring-white/25 hover:bg-white/10">
                <MessageCircle className="h-4 w-4" /> {c.hero.ask}
              </a>
            </div>
            <div className="mt-3"><InstallApp texts={c.install} variant="button" dismissible={false} /></div>
            <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-[13.5px] text-[#B9CEC2]">
              {c.facts.map((f) => <li key={f} className="flex items-center gap-1.5"><Check className="h-4 w-4 text-[#E9B872]" /> {f}</li>)}
            </ul>
          </div>

          <div className="relative mt-12 lg:mt-16">
            <div className="lg:ml-[150px]"><BrowserFrame src={shot("dashboard", lang)} alt={c.alt.dashboard} priority /></div>
            <PhoneFrame src={shot("parent-phone", lang)} alt={c.alt.phone} className="absolute -bottom-6 left-2 hidden md:block lg:left-0" />
            <div className="absolute -right-4 top-36 hidden flex-col items-end gap-2.5 lg:flex">
              <Bubble text={c.bubbles[0]} />
              <Bubble text={c.bubbles[1]} className="mr-8" />
            </div>
          </div>
        </div>
        <div className="h-16 sm:h-20" />
      </section>

      {/* what it replaces */}
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="flex flex-col gap-5 rounded-[24px] bg-[#FCF8F4] p-6 sm:p-8 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-[12px] font-medium uppercase tracking-[0.12em] text-[#8A6A4B]">{c.replace.label}</p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {c.replace.items.map((x) => <li key={x} className="rounded-full bg-[#F1E4DC] px-3.5 py-1.5 text-[14px] text-[#6B5546] line-through decoration-[#C8A58A]">{x}</li>)}
            </ul>
          </div>
          <p className="max-w-sm text-[17px] font-medium leading-snug text-[#12392B]">{c.replace.result}</p>
        </div>
      </section>

      {/* stories */}
      <section className="mx-auto max-w-6xl space-y-20 px-4 py-8 sm:px-6 lg:space-y-28">
        <StoryRow story={pay} image={<BrowserFrame src={shot("payments", lang)} alt={c.alt.payments} />} />
        <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.1fr]">
          <div className="relative order-2 mx-auto flex h-[460px] w-full max-w-[460px] items-center justify-center rounded-[28px] bg-[#12392B] lg:order-1">
            <PhoneFrame src={shot("parent-phone", lang)} alt={c.alt.phone} />
            <Bubble text={c.bubbles[0]} className="absolute left-4 top-10 sm:left-0" />
            <Bubble text={c.bubbles[1]} className="absolute bottom-12 right-4 sm:right-0" />
          </div>
          <StoryText story={parents} className="order-1 lg:order-2" />
        </div>
        <StoryRow story={students} image={<BrowserFrame src={shot("students", lang)} alt={c.alt.students} />} />
      </section>

      {/* more */}
      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <h2 className="text-[30px] font-semibold tracking-[-0.03em] sm:text-[36px]">{c.moreTitle}</h2>
        <div className="mt-8 grid gap-px overflow-hidden rounded-[22px] bg-[#E3D6CD] sm:grid-cols-2 lg:grid-cols-3">
          {c.more.map(([title, text], i) => {
            const Icon = MORE_ICONS[i];
            return (
              <div key={title} className="bg-[#FCF8F4] p-6">
                <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#12392B]/[0.07]"><Icon className="h-[18px] w-[18px] text-[#12392B]" strokeWidth={1.8} /></span>
                <h3 className="mt-4 text-[16px] font-semibold">{title}</h3>
                <p className="mt-1.5 text-[14px] leading-relaxed text-[#56655D]">{text}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* steps */}
      <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
        <h2 className="text-[30px] font-semibold tracking-[-0.03em] sm:text-[36px]">{c.stepsTitle}</h2>
        <ol className="mt-8 grid gap-5 md:grid-cols-3">
          {c.steps.map(([title, text], i) => (
            <li key={title} className="rounded-[22px] bg-[#FCF8F4] p-6">
              <span className="text-[44px] font-semibold leading-none tracking-[-0.04em] text-[#E9B872]">0{i + 1}</span>
              <p className="mt-4 text-[17px] font-semibold">{title}</p>
              <p className="mt-1 text-[14px] text-[#56655D]">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* trust + price */}
      <section className="mx-auto grid max-w-6xl gap-5 px-4 pb-20 sm:px-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="rounded-[24px] bg-[#12392B] p-7 text-[#FAF5EF]">
          <h2 className="flex items-center gap-2.5 text-[22px] font-semibold tracking-[-0.02em]"><ShieldCheck className="h-6 w-6 text-[#E9B872]" /> {c.trustTitle}</h2>
          <ul className="mt-5 grid gap-3 sm:grid-cols-2">
            {c.trust.map((t) => <li key={t} className="flex gap-2 text-[14px] leading-snug text-[#DCE7E0]"><Check className="mt-0.5 h-4 w-4 shrink-0 text-[#E9B872]" /> {t}</li>)}
          </ul>
        </div>
        <div className="flex flex-col justify-between rounded-[24px] bg-[#FCF8F4] p-7">
          <div>
            <h2 className="text-[22px] font-semibold tracking-[-0.02em]">{c.priceTitle}</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-[#46564E]">{c.priceText}</p>
          </div>
          <a href={SUPPORT} target="_blank" rel="noopener noreferrer" className="mt-6 inline-flex w-fit items-center gap-2 rounded-[12px] bg-[#12392B] px-5 py-3 text-[14.5px] font-medium text-[#FAF5EF] hover:bg-[#0E2E22]">
            <MessageCircle className="h-4 w-4" /> {c.priceCta}
          </a>
        </div>
      </section>

      {/* faq */}
      <section className="mx-auto max-w-3xl px-4 pb-20 sm:px-6">
        <h2 className="text-[30px] font-semibold tracking-[-0.03em] sm:text-[36px]">{c.faqTitle}</h2>
        <div className="mt-7 divide-y divide-[#E3D6CD] rounded-[22px] bg-[#FCF8F4]">
          {c.faq.map(([q, a]) => (
            <details key={q} className="group px-6 py-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[15.5px] font-medium [&::-webkit-details-marker]:hidden">
                {q}<span className="text-[20px] leading-none text-[#8A9A91] transition group-open:rotate-45">+</span>
              </summary>
              <p className="mt-2.5 text-[14.5px] leading-relaxed text-[#56655D]">{a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* final */}
      <section className="mx-auto max-w-6xl px-4 pb-14 sm:px-6">
        <div className="relative overflow-hidden rounded-[28px] bg-[#12392B] px-6 py-14 text-center text-[#FAF5EF]">
          <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#2E6B52]/50 blur-3xl" />
          <h2 className="relative text-[30px] font-semibold tracking-[-0.03em] sm:text-[40px]">{c.finalTitle}</h2>
          <p className="relative mt-3 text-[15.5px] text-[#C9DACF]">{c.finalText}</p>
          <div className="relative mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/register" className="inline-flex items-center gap-2 rounded-[14px] bg-[#FCF8F4] px-6 py-3.5 text-[15px] font-semibold text-[#12392B] hover:bg-white">{c.hero.start} <ArrowRight className="h-4 w-4" /></Link>
            <a href={SUPPORT} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-[14px] px-6 py-3.5 text-[15px] font-medium ring-1 ring-white/25 hover:bg-white/10">
              <MessageCircle className="h-4 w-4" /> @JamySupportBot
            </a>
          </div>
        </div>
      </section>

      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 pb-10 text-[13px] text-[#6B7A72] sm:px-6">
        <span className="flex items-center gap-2"><Sparkles className="h-3.5 w-3.5 text-[#12392B]" /> Jamy · {new Date().getFullYear()}</span>
        <span className="flex flex-wrap gap-4">
          {(Object.keys(LANG_LABEL) as LandingLang[]).map((l) => (
            <Link key={l} href={l === "uz" ? "/" : `/?lang=${l}`} className="hover:text-[#12392B]">{LANG_LABEL[l]}</Link>
          ))}
          <Link href={withParams("/signin", lang)} className="hover:text-[#12392B]">{c.nav.login}</Link>
          <a href={SUPPORT} target="_blank" rel="noopener noreferrer" className="hover:text-[#12392B]">{c.support}</a>
        </span>
      </footer>
    </div>
  );
}

function StoryText({ story, className = "" }: { story: Story; className?: string }) {
  return (
    <div className={className}>
      <p className="text-[12.5px] font-semibold uppercase tracking-[0.12em] text-[#8A6A4B]">{story.kicker}</p>
      <h2 className="mt-3 text-[30px] font-semibold leading-[1.12] tracking-[-0.03em] sm:text-[38px]">{story.title}</h2>
      <p className="mt-4 text-[16px] leading-relaxed text-[#46564E]">{story.text}</p>
      <ul className="mt-6 space-y-3">
        {story.points.map((p) => (
          <li key={p} className="flex gap-2.5 text-[15px] text-[#2B3A33]">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#12392B]"><Check className="h-3 w-3 text-[#FAF5EF]" strokeWidth={3} /></span>
            {p}
          </li>
        ))}
      </ul>
    </div>
  );
}

function StoryRow({ story, image }: { story: Story; image: ReactNode }) {
  return (
    <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.25fr]">
      <StoryText story={story} />
      <div>{image}</div>
    </div>
  );
}
