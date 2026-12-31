import { signOut } from "@/app/(auth)/actions";

/** For a lost phone or a shared computer: ends every session of this account. */
export function SignOutEverywhere({ t }: { t: (key: string) => string }) {
  return (
    <form action={signOut} className="text-center">
      <input type="hidden" name="everywhere" value="1" />
      <p className="text-[12.5px] leading-relaxed text-muted-foreground">{t("Lost a phone or used somebody else's computer? This ends your sign-in on every device, this one included.")}</p>
      <button className="mt-3 flex h-11 w-full items-center justify-center rounded-[12px] border border-border/80 bg-[#FCF8F4] px-4 text-[13px] font-medium text-[#17211D] hover:bg-white">
        {t("Sign out on all devices")}
      </button>
    </form>
  );
}
