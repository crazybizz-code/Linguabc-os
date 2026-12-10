import { PortalPay } from "../../../portal-pages";

export const metadata = { title: "Pay" };

export default async function Page({ params }: PageProps<"/parent/pay/[id]">) {
  const { id } = await params;
  return <PortalPay kind="parent" id={id} />;
}
