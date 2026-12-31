import { GoTv } from "../GoTv";

export const metadata = { title: "Boardly TV · Connecting…" };

export default async function GoCodePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <GoTv initialCode={code} />;
}
