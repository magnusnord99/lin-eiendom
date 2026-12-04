import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import AdminNavbar from "./AdminNavbar";

export default async function AdminProtectedLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    redirect("/admin/innlogging");
  }

  return (
    <div className="min-h-screen bg-[var(--surface)]">
      <AdminNavbar brukerNavn={session.user?.name ?? "Ukjent bruker"} />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {children}
      </div>
    </div>
  );
}
