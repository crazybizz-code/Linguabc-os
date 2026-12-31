import { Children, Fragment, cloneElement, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { cn } from "@/components/ui/primitives";

type El = ReactElement<{ children?: ReactNode; colSpan?: number }>;
const isTag = (n: ReactNode, tag: string): n is El => isValidElement(n) && n.type === tag;
const text = (n: ReactNode): string => (typeof n === "string" || typeof n === "number" ? String(n)
  : Array.isArray(n) ? n.map(text).join("") : isValidElement(n) ? text((n as El).props.children) : "");

/** The column headings, read from the table's own <thead>. */
function headings(children: ReactNode): string[] {
  const out: string[] = [];
  const walk = (n: ReactNode) => Children.forEach(n, (c) => {
    if (isTag(c, "th")) out.push(text(c.props.children).trim());
    else if (isValidElement(c)) walk((c as El).props.children);
  });
  Children.forEach(children, (c) => { if (isTag(c, "thead")) walk(c.props.children); });
  return out;
}

function label(rows: ReactNode, heads: string[]): ReactNode {
  return Children.map(rows, (r) => {
    if (isValidElement(r) && r.type === Fragment) return cloneElement(r as El, undefined, label((r as El).props.children, heads));
    if (!isTag(r, "tr")) return r;
    let at = 0;
    return cloneElement(r, undefined, Children.map(r.props.children, (c) => {
      if (!isTag(c, "td")) return c;
      const span = c.props.colSpan ?? 1, head = span === 1 ? heads[at] : undefined;
      at += span;
      return cloneElement(c as ReactElement<Record<string, unknown>>, { "data-label": head || undefined });
    }));
  });
}

/**
 * A <table> that becomes a list of cards on phones and tablets (.card-table in
 * globals.css): the first cell is the card's title, every other value carries
 * its column's heading. On a computer it is the same table as before.
 */
export function CardTable({ className, children, ...rest }: ComponentProps<"table">) {
  const heads = headings(children);
  return (
    <table {...rest} className={cn("card-table", className)}>
      {Children.map(children, (c) => (isTag(c, "tbody") || isTag(c, "tfoot") ? cloneElement(c, undefined, label(c.props.children, heads)) : c))}
    </table>
  );
}
