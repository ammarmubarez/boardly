import Player from "./Player";

export const metadata = { title: "Boardly Player", manifest: null };
export const dynamic = "force-static";

export default function PlayerPage() {
  return (
    <>
      {/* In `next dev` Next adds its "N" badge and error toasts; a menu board must never show them. */}
      <style>{"nextjs-portal{display:none!important}"}</style>
      <Player />
    </>
  );
}
