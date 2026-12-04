import { json } from "@/lib/api";
import { moveTo } from "@/lib/cloud";

/**
 * "Is this Boardly?" The TV app asks every computer on its Wi-Fi (port 3000) when it doesn't know the server
 * yet, or can't reach it any more because the computer got a new address. Public, and says nothing else.
 */
export const dynamic = "force-dynamic";
export const GET = (req: Request) => json({ app: "boardly", player: "/player", moveTo: moveTo(req) });
