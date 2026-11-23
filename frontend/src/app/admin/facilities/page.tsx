import { FacilityManager } from "@/components/admin/facility-manager";

export default async function AdminFacilitiesPage({ searchParams }: {
  searchParams: Promise<{ location?: string | string[] }>;
}) {
  const { location } = await searchParams;
  return <FacilityManager initialLocation={location === "pending" ? "pending" : "all"} />;
}
