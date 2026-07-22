import Link from "next/link";
import { Sparkles } from "lucide-react";
import { UserMenu } from "@/components/user-menu";

/**
 * Sticky top bar shown on authenticated pages. `user` comes from the server
 * session so we never ship a SessionProvider to the client.
 */
export function SiteHeader({
  user,
}: {
  user: {
    name?: string | null;
    email?: string | null;
    image?: string | null;
  };
}) {
  return (
    <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-6">
          <Link href="/dashboard" className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Sparkles className="h-4 w-4" aria-hidden />
            </span>
            <span className="text-sm font-semibold tracking-tight">
              Custom CRM
            </span>
          </Link>

          <nav className="flex items-center gap-4 text-sm text-muted-foreground">
            <Link href="/dashboard" className="hover:text-foreground">
              Pipeline
            </Link>
            <Link href="/settings" className="hover:text-foreground">
              Settings
            </Link>
          </nav>
        </div>

        <UserMenu user={user} />
      </div>
    </header>
  );
}
