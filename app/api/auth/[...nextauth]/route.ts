import NextAuth from "next-auth";
import { authOptions } from "@/lib/auth";

/**
 * Next.js 14 route files may ONLY export HTTP handlers (GET/POST/…) — exporting
 * `authOptions` from here fails the build. That's why the config lives in
 * src/lib/auth.ts, where it's also imported by every
 * `getServerSession(authOptions)` call across the app.
 */
const handler = NextAuth(authOptions);

export { handler as GET, handler as POST };