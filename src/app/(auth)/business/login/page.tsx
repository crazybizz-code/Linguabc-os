import { PortalLogin } from "@/components/auth/portal-login";

export const metadata = { title: { absolute: "Jamy Business" } };

export default function Page({ searchParams }: PageProps<"/business/login">) {
  return <PortalLogin portal="business" searchParams={searchParams} />;
}
