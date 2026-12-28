import { TaskFigure } from "@/components/questions/figure";
import { SignedImage } from "./signed";
import type { T } from "@/i18n";
import type { Figure } from "@/lib/exams";
import type { Picture } from "@/lib/homework/files";

/** What a question or a shared list shows besides its words: a picture, a table, a chart or steps. */
export function Media({ of: x, t }: { of: { image?: Picture; data?: Figure } | undefined; t: T }) {
  if (!x?.image && !x?.data) return null;
  return <>{x.image && <SignedImage key={x.image.path} picture={x.image} />}{x.data && <TaskFigure figure={x.data} t={t} />}</>;
}
