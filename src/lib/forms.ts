import type { FormEvent } from "react";

/**
 * React empties a form's fields after every server action, a refused one too.
 * On a form with `onReset={keepOnError(state)}` what somebody typed stays when
 * the action came back with an error, and the form is emptied after a success.
 */
export const keepOnError = (state: { error?: string } | undefined | null) => (e: FormEvent<HTMLFormElement>) => {
  if (state?.error) e.preventDefault();
};
