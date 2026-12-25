import { PortalChatThread } from "../../../chat-pages";

export const metadata = { title: "Chat" };

export default async function StudentChatThread({ params }: PageProps<"/student/chat/[thread]">) {
  return <PortalChatThread kind="student" thread={(await params).thread} />;
}
