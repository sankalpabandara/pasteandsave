import type { Metadata } from "next";
import AdsEditor from "@/components/admin/AdsEditor";
import AdminShell from "../AdminShell";
import { openPage } from "../load";

export const metadata: Metadata = {
  title: "Admin ads",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function AdsPage() {
  const { now, tz } = await openPage();
  return (
    // Not refreshed on its own: somebody may be halfway through a code.
    <AdminShell page="ads" title="Ads and analytics codes" now={now} tz={tz} live={false}>
      <AdsEditor />
    </AdminShell>
  );
}
