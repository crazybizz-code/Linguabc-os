/**
 * What a person may read of a database error. Our own functions raise plain
 * sentences meant for them; Postgres and PostgREST name tables, columns and
 * constraints, which help nobody but an attacker. Those go to the log.
 */
const INTERNAL = [
  /violates (check|foreign key|unique|not-null|exclusion|row-level)/i,
  /null value in column|duplicate key value|row-level security/i,
  /invalid input (syntax|value)|malformed (array|record|range) literal|unexpected end of input/i,
  /(relation|column|function|operator|type|schema|role|constraint|record) .*does not exist/i,
  /(numeric field overflow|out of range|value too long for type|cannot cast|syntax error at)/i,
  /(could not find the|schema cache|\bPGRST\d+|\bJWT\b|JWSError)/i,
  /(deadlock detected|could not serialize|canceling statement|lock timeout|could not obtain lock|too many connections)/i,
  /(fetch failed|ECONNREFUSED|ECONNRESET|ENOTFOUND|terminating connection|<html)/i,
];

export const isInternalDbError = (message: string) => INTERNAL.some((r) => r.test(message));

/** The message as it is when it was written for people, else a general one. */
export function publicDbError(message: string): string {
  if (!isInternalDbError(message)) return message;
  console.error("database:", message);
  return "Something went wrong. Try again.";
}
