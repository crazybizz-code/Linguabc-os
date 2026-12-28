import { RecoverForm } from "./recover-form";

export const metadata = { title: "Choose a new password", referrer: "no-referrer" };

/**
 * For students who sign in with a phone and no email: their centre
 * starts it and the link is sent to their own Telegram (startPasswordReset). The code is after the "#", so it never
 * reaches a server log, and a link preview in a messenger can't spend it.
 */
export default function RecoverPage() {
  return <RecoverForm />;
}
