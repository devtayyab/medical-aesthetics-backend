import React, { useEffect, useState } from"react";
import { useLanguage } from '@/hooks/useLanguage';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { DataTable } from"@/components/ui/DataTable";
import { fetchAdvertisementStats, fetchServicePerformance, AdvertisementStat, ServicePerformance } from"@/services/managerCrm.service";

export const Advertising: React.FC = () => {
 const [ads, setAds] = useState<AdvertisementStat[]>([]);
 const [services, setServices] = useState<ServicePerformance[]>([]);
 const [loading, setLoading] = useState(true);
 const [error, setError] = useState<string | null>(null);
 const { isGreek } = useLanguage();

 useEffect(() => {
 const load = async () => {
 setLoading(true);
 setError(null);
 try {
 const [a, s] = await Promise.all([fetchAdvertisementStats(), fetchServicePerformance()]);
 setAds(a);
 setServices(s);
 } catch (err) {
 // Without this the loader spins forever on a failed request.
 console.error('Failed to load advertising stats', err);
 setError('Failed to load advertising & services performance. Please try again.');
 } finally {
 setLoading(false);
 }
 };
 load();
 }, []);

 // EUR to match the rest of the platform (was USD).
 const money = (n: number) => new Intl.NumberFormat("en-US", { style:"currency", currency:"EUR", maximumFractionDigits: 0 }).format(n);

 return (
 <div className="container mx-auto p-4 space-y-6">
 <h1 className="text-2xl font-bold">{isGreek ? 'Απόδοση διαφημίσεων & υπηρεσιών' : 'Advertising & Services Performance'}</h1>

 {error && (
 <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
 {error}
 </div>
 )}

 <Card>
 <CardHeader>
 <CardTitle>{isGreek ? 'Διαφημίσεις' : 'Advertisements'}</CardTitle>
 </CardHeader>
 <CardContent>
 {loading ? (isGreek ? 'Φόρτωση...' : 'Loading...') : (
 <DataTable
 columns={[
 { accessorKey:"channel", header: isGreek ? "Κανάλι" : "Channel" },
 { accessorKey:"campaignName", header: isGreek ? "Καμπάνια / Φόρμα" : "Campaign / Form" },
 { accessorKey:"leads", header: isGreek ? "Leads" : "Leads" },
 { accessorKey:"appointments", header: isGreek ? "Ραντεβού" : "Appointments" },
 { accessorKey:"bookingRate", header: isGreek ? "% Κράτησης" : "Booking %", cell: ({ row }: any) => `${Number(row.original.bookingRate || 0).toFixed(1)}%` },
 { accessorKey:"patientsCame", header: isGreek ? "Προσήλθαν" : "Patients Came" },
 { accessorKey:"cancelled", header: isGreek ? "Ακυρώσεις" : "Cancelled" },
 { accessorKey:"noShows", header: isGreek ? "Μη εμφάνιση" : "No-show" },
 { accessorKey:"spent", header: isGreek ? "Δαπάνη" : "Spent", cell: ({ row }: any) => money(row.original.spent) },
 { accessorKey:"totalRevenue", header: isGreek ? "Έσοδα" : "Revenue", cell: ({ row }: any) => money(row.original.totalRevenue) },
 ] as any}
 data={ads as any}
 searchKey="campaignName"
 />
 )}
 </CardContent>
 </Card>

 <Card>
 <CardHeader>
 <CardTitle>{isGreek ? 'Στατιστικά ανά υπηρεσία' : 'Statistics per Service'}</CardTitle>
 </CardHeader>
 <CardContent>
 {loading ? (isGreek ? 'Φόρτωση...' : 'Loading...') : (
 <DataTable
 columns={[
 { accessorKey:"serviceName", header:"Service" },
 { accessorKey:"totalAppointments", header:"Appointments" },
 { accessorKey:"totalRevenue", header:"Revenue", cell: ({ row }: any) => money(row.original.totalRevenue) },
 { accessorKey:"cancellations", header:"Cancelled" },
 ] as any}
 data={services as any}
 searchKey="serviceName"
 />
 )}
 </CardContent>
 </Card>
 </div>
 );
};

export default Advertising;
