import { PortalLogin } from "@/components/auth/portal-login";

export const metadata = { title: { absolute: "Jamy Learn" } };

export default function Page({ searchParams }: PageProps<"/learn/login">) {
  return <PortalLogin portal="learn" searchParams={searchParams} />;
}
