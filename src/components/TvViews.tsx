import Link from "next/link";

/** Home's two ways to look at the TVs: pictures of what they show, or a list with serial numbers and app versions. */
export function TvViews({ on }: { on: "wall" | "list" }) {
  return (
    <div className="seg seg-links" role="group" aria-label="View">
      <Link href="/admin" className={on === "wall" ? "on" : ""} aria-current={on === "wall" ? "page" : undefined}>Pictures</Link>
      <Link href="/admin/tvs" className={on === "list" ? "on" : ""} aria-current={on === "list" ? "page" : undefined}>List</Link>
    </div>
  );
}
