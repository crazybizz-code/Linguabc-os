import { FileText, Headphones, ImageIcon, Library, Link2, StickyNote } from "lucide-react";
import { fileView } from "@/lib/learning";

export function MaterialIcon({ kind, path }: { kind: string; path: string | null }) {
  const view = kind === "file" ? fileView(path) : null;
  const Icon = kind === "link" ? Link2 : kind === "note" ? StickyNote : kind === "library" ? Library : view === "image" ? ImageIcon : view === "audio" ? Headphones : FileText;
  return <Icon className="h-4 w-4 shrink-0 text-[#3B4A42]" strokeWidth={1.8} />;
}
