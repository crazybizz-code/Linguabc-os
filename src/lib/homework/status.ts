/** Who homework counts for: the same rules as app.homework_expected (0099). Pure. */
type Hw = { audience?: string | null; withdrawn_at?: string | null };
type Sub = { status: string; attempt?: number | null };

/** With the teacher now, or marked. */
export const isIn = (s?: Sub | null) => !!s && (s.status === "submitted" || s.status === "reviewed");
/** Handed in at least once: work that came back for correction is not missed. */
export const handedIn = (s?: Sub | null) => isIn(s) || (!!s && (s.attempt ?? 1) > 1);
/** Out for correction. */
export const isReturned = (s?: Sub | null) => !!s && !isIn(s) && (s.attempt ?? 1) > 1;
/** Homework for chosen students is only theirs; withdrawn homework stays with those who handed it in. */
export const counts = (h: Hw, s?: Sub | null) => (h.withdrawn_at ? isIn(s) : h.audience !== "students" || !!s);
