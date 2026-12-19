import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { requireAccess } from "@/lib/auth/current";
import { Card, PageHeader } from "@/components/ui/primitives";
import { InstallApp } from "@/components/install-app";

export const metadata = { title: "Help" };

type Step = { title: string; body: string; href?: string; roles?: string[] };

// English text is the i18n key; uz.ts and ru.ts translate it.
const START: Step[] = [
  { title: "1. Add your branches and rooms", body: "Settings → Branches and rooms. A branch is one address; rooms are where lessons happen.", href: "/branches", roles: ["owner", "admin", "academic_manager"] },
  { title: "2. Create courses", body: "Groups → Courses: the programme, its level and the usual monthly fee.", href: "/groups?tab=courses", roles: ["owner", "admin", "academic_manager"] },
  { title: "3. Invite your staff", body: "Staff → Invite. Each person gets a link and chooses their own password. Their role decides what they can see.", href: "/staff", roles: ["owner", "admin", "academic_manager"] },
  { title: "4. Create groups with a timetable", body: "Groups → New group: the course, the teacher, the room and the weekly lesson times. Lessons are created for the coming weeks automatically.", href: "/groups", roles: ["owner", "admin", "academic_manager"] },
  { title: "5. Add students, or import them from Excel", body: "Students → Add student, or Import from Excel for a whole list. Enrol each student in a group; the first invoice is created for you.", href: "/students", roles: ["owner", "admin"] },
  { title: "6. Connect parents", body: "Parents: send each family an invitation to the parent portal and a Telegram link. Parents then get absences, payments, results and announcements on Telegram.", href: "/parents", roles: ["owner", "admin"] },
  { title: "Mark attendance", body: "Attendance or Today: open the lesson after it starts and mark each student. Parents of absent students are told at once.", href: "/attendance" },
  { title: "Set homework", body: "Homework → New: pick from the Jamy library, upload a worksheet, or create one with AI. Students see it in their portal.", href: "/homework/new" },
];

const QUESTIONS: { q: string; a: string }[] = [
  { q: "How do I record a payment?", a: "Payments → Record payment, or from the student's page. Choose the invoice, the amount and how it was paid. A receipt is created and the parent gets a Telegram message." },
  { q: "Can parents pay online?", a: "Not yet. Parents pay at the centre and you record the payment. Online payment is coming soon; there is nothing to set up." },
  { q: "A parent did not get the Telegram link working.", a: "Open Parents, find the family and create a new Telegram link. It works once, for 24 hours, and must be opened on the parent's own phone." },
  { q: "Someone forgot their password.", a: "On the sign-in page they choose \"Forgot?\" and get a reset link by email. If they sign in with a phone number only, write to Jamy support." },
  { q: "How do I download our data?", a: "Settings → Your data: each area as an Excel file, or everything in one file (owner only)." },
  { q: "Can I use Jamy on my phone?", a: "Yes. Open Jamy in Chrome or Safari and choose \"Install app\" or \"Add to Home Screen\"." },
];

/** Getting started and common questions, plus the support bot (@JamySupportBot unless SUPPORT_TELEGRAM says otherwise). */
export default async function HelpPage() {
  const { workspace, t } = await requireAccess("/help");
  const support = (process.env.SUPPORT_TELEGRAM || "JamySupportBot").replace(/^@/, "");
  const steps = START.filter((s) => !s.roles || s.roles.includes(workspace.role));
  return (
    <div className="space-y-6">
      <PageHeader eyebrow={t("Help")} title={t("Help and support")} description={t("How to get started, and answers to common questions.")} />
      <InstallApp dismissible={false} texts={{ title: t("Install Jamy on your phone"), text: t("Opens in one tap, like any other app."), button: t("Install the app"), iosStep1: t("Tap Share at the bottom of the screen"), iosStep2: t("Choose Add to Home Screen"), iosSafari: t("To install on iPhone, open this page in Safari."), hide: t("Hide") }} />
      {support && /^[A-Za-z0-9_]{5,32}$/.test(support) && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <h2 className="text-[15px] font-semibold">{t("Need help?")}</h2>
            <p className="text-[12.5px] text-muted-foreground">{t("Write to Jamy support on Telegram. We answer in Uzbek, Russian and English.")}</p>
          </div>
          <a href={`https://t.me/${support}`} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-md bg-primary px-3.5 py-2 text-[13px] font-medium text-primary-foreground hover:opacity-90">
            <MessageCircle className="size-4" /> @{support}
          </a>
        </Card>
      )}
      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-[15px] font-semibold">{t("Getting started")}</h2>
          <ol className="mt-3 space-y-3">
            {steps.map((s) => (
              <li key={s.title}>
                <p className="text-[13px] font-medium">{s.href ? <Link href={s.href} className="hover:underline">{t(s.title)}</Link> : t(s.title)}</p>
                <p className="text-[12.5px] text-muted-foreground">{t(s.body)}</p>
              </li>
            ))}
          </ol>
        </Card>
        <Card className="p-5">
          <h2 className="text-[15px] font-semibold">{t("Common questions")}</h2>
          <dl className="mt-3 space-y-3">
            {QUESTIONS.map((x) => (
              <div key={x.q}>
                <dt className="text-[13px] font-medium">{t(x.q)}</dt>
                <dd className="text-[12.5px] text-muted-foreground">{t(x.a)}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </div>
  );
}
