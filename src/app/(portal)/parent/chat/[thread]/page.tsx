import { PortalChatThread } from "../../../chat-pages";

export const metadata = { title: "Chat" };

export default async function ParentChatThread({ params }: PageProps<"/parent/chat/[thread]">) {
  return <PortalChatThread kind="parent" thread={(await params).thread} />;
}
