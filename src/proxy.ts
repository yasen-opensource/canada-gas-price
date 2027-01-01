import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

export default createMiddleware(routing);

export const config = {
  matcher: [
    "/",
    "/(en|zh|fr|es|pt|ru|ar|hi)/:path*",
    // Optional fallback for unprefixed pages while skipping API, Next internals, and static files:
    "/((?!api|trpc|_next|_vercel|.*\\..*).*)",
  ],
};