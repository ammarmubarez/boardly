import { route, json } from "@/lib/api";
import { apiUser, getMenuFor } from "@/lib/auth";
import { menuRegister } from "@/lib/menu-register";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/menus/{id}/register?store= — what the register of the menu's store sells, for putting it on the menu (null: none connected). */
export const GET = route<Ctx>(async (req, { params }) => {
  const u = await apiUser();
  return json({ register: await menuRegister(u, await getMenuFor(u, (await params).id), new URL(req.url).searchParams.get("store")) });
});
