import { PortalLogin } from "@/components/auth/portal-login";

export const metadata = { title: { absolute: "Jamy Academic" } };

export default function Page({ searchParams }: PageProps<"/academic/login">) {
  return <PortalLogin portal="academic" searchParams={searchParams} />;
}
