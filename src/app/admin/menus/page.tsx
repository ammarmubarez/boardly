import { redirect } from "next/navigation";

/** Menus now live on each store and franchise page; keep old links working. */
export default function MenusPage() { redirect("/admin/locations"); }
