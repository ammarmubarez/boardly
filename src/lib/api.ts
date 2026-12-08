import { NextResponse } from "next/server";
import { HttpError } from "./auth";

type Handler<C> = (req: Request, ctx: C) => Promise<Response>;

/** Wrap a route handler so HttpError / unexpected errors become JSON responses. */
export function route<C = any>(fn: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try {
      return await fn(req, ctx);
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
      // the database refused an id that isn't one (a typo, an old link): there is no such thing
      if ((e as { code?: string })?.code === "22P02") return NextResponse.json({ error: "Not found" }, { status: 404 });
      console.error(e);
      return NextResponse.json({ error: "Server error" }, { status: 500 });
    }
  };
}

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });

export async function body<T = any>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }
}

export function str(v: unknown, field: string, max = 200, required = true): string {
  if (typeof v !== "string" || (required && !v.trim())) {
    if (!required && (v === undefined || v === null)) return "";
    throw new HttpError(400, `${field} is required`);
  }
  if (v.length > max) throw new HttpError(400, `${field} is too long`);
  return v.trim();
}
