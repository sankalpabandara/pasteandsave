import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/admin-guard";
import LoginForm from "./LoginForm";
import "../admin.css";

export const metadata: Metadata = {
  title: "Admin sign in",
  robots: { index: false, follow: false },
};

export default async function AdminLoginPage() {
  if (await isAdmin()) redirect("/admin");
  return (
    <div className="admin flex items-start justify-center px-4 pt-[18vh]">
      <main className="a-panel w-full max-w-sm p-6">
        <h1 className="text-lg font-semibold">Sign in to the admin panel</h1>
        <LoginForm />
      </main>
    </div>
  );
}
