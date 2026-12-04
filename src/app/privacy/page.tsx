import Link from "next/link";
import { PrivacyText } from "@/components/PrivacyText";

export const metadata = { title: "Privacy · Boardly" };
export const dynamic = "force-static";

/** Public: linked from the sign-in page and shown on every TV's Home screen. */
export default function PrivacyPage() {
  return (
    <main className="legal">
      <Link href="/login" className="legal-brand"><span className="mark" aria-hidden>B</span>Boardly</Link>
      <h1>Privacy policy</h1>
      <PrivacyText />
    </main>
  );
}
