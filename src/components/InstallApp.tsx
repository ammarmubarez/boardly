"use client";
import { createPortal } from "react-dom";
import { Modal } from "@/components/ui";

const Share = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Share icon"><path d="M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2" /></svg>
);

/** How to put Boardly on an iPad's or iPhone's Home Screen: Apple lets only the person do it, from Safari's Share menu. */
export function InstallApp({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  // on the page itself: inside the sidebar, parts of the page would draw over it
  return createPortal(
    <Modal open={open} onClose={onClose} title="Add Boardly to your Home Screen" width={460}
      footer={<><span style={{ flex: 1 }} /><button type="button" className="primary" onClick={onClose}>Done</button></>}>
      <p className="dialog-lead">It opens full screen from its own icon, like any other app.</p>
      <ol className="install-steps">
        <li><div>In Safari, tap <b>Share</b> <Share /><span>It&apos;s beside the address bar. If you don&apos;t see it, tap ··· first.</span></div></li>
        <li><div>Tap <b>Add to Home Screen</b><span>You may need to scroll down or tap More. If it offers <b>Open as Web App</b>, leave that on.</span></div></li>
        <li><div>Tap <b>Add</b>, then open Boardly from its icon<span>Sign in once more there. The app keeps its own sign-in.</span></div></li>
      </ol>
    </Modal>,
    document.body,
  );
}
