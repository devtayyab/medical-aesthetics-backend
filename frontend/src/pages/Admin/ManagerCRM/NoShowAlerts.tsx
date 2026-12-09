import { toast } from 'react-hot-toast';
import { useLanguage } from '@/hooks/useLanguage';
import React, { useEffect, useState, useCallback } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/Card";
import { DataTable } from"@/components/ui/DataTable";
import { Button } from"@/components/atoms/Button/Button";
import {
 AlertCircle,
 Phone,
 CheckCircle2,
 Clock,
 Calendar,
 Building2,
 Users,
 RefreshCcw,
 ArrowRight,
 TrendingDown
} from"lucide-react";
import { fetchNoShowAlerts, resolveNoShowAlert, NoShowAlert } from"@/services/managerCrm.service";
import { cn } from"@/lib/utils";

export const NoShowAlerts: React.FC = () => {
 const navigate = useNavigate();
 const { isGreek } = useLanguage();
 const [rows, setRows] = useState<NoShowAlert[]>([]);
 const [loading, setLoading] = useState(true);
 const [isRefreshing, setIsRefreshing] = useState(false);

 const loadData = useCallback(async (isRefresh = false) => {
 if (isRefresh) setIsRefreshing(true);
 else setLoading(true);

 try {
 const data = await fetchNoShowAlerts();
 // Past no-shows only (a future appointment can never be a no-show).
 setRows((data || []).filter((r: NoShowAlert) => (r.daysAgo ?? 0) >= 0));
 } catch (error) {
 console.error("Failed to fetch no-show alerts:", error);
 } finally {
 setLoading(false);
 setIsRefreshing(false);
 }
 }, []);

 useEffect(() => {
 loadData();
 }, [loadData]);

 const handleResolve = async (id: string, agentName: string) => {
 try {
 await resolveNoShowAlert(id, `Manager resolved no-show, assigned to ${agentName}`);
 toast.success(`No-show resolved. Follow-up task has been assigned to ${agentName}.`);
 loadData(true);
 } catch (error) {
 toast.error("Failed to resolve alert");
 }
 };

 const handleViewPatient = (patientId: string) => {
 if (patientId) {
 // Sanitize ID: remove any potential suffixes like ':1' that sometimes appear in console/logs
 const sanitizedId = patientId.split(':')[0];
 navigate(`/crm/customer/${sanitizedId}`);
 } else {
 toast.error("No patient ID available for this record.");
 }
 };

 const columns = [
    {
      accessorKey: "patientName",
      header: "Patient",
      cell: ({ row }: any) => {
        const sanitizedId = row.original.patientId ? row.original.patientId.split(':')[0] : null;
        return (
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-full bg-gray-100 flex items-center justify-center">
              <Users className="h-4 w-4 text-gray-500" />
            </div>
            <div>
              {sanitizedId ? (
                <Link
                  to={`/crm/customer/${sanitizedId}`}
                  className="font-semibold text-gray-900 hover:text-blue-600 hover:underline block"
                  title="View Customer Profile"
                >
                  {row.original.patientName}
                </Link>
              ) : (
                <div className="font-semibold text-gray-900">{row.original.patientName}</div>
              )}
              <div className="text-[10px] text-gray-500">ID: {row.original.appointmentId.slice(0, 8)}</div>
            </div>
          </div>
        );
      }
    },
 {
 accessorKey:"agentName",
 header:"Assigned Agent",
 cell: ({ row }: any) => (
 <div className="text-sm font-medium text-gray-700">{row.original.agentName}</div>
 )
 },
 {
 accessorKey:"clinicName",
 header:"Clinic",
 cell: ({ row }: any) => (
 <div className="flex items-center gap-1.5 text-xs text-gray-600">
 <Building2 className="h-3 w-3" />
 {row.original.clinicName}
 </div>
 )
 },
 {
 accessorKey:"date",
 header:"Appointment Date",
 cell: ({ row }: any) => (
 <div className="flex items-center gap-1.5 text-xs">
 <Calendar className="h-3 w-3 text-gray-400" />
 {row.original.date}
 </div>
 )
 },
 {
 accessorKey:"daysAgo",
 header:"Status",
 cell: ({ row }: any) => {
 const days = row.original.daysAgo;
 return (
 <div className={cn("inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider",
 days >= 7 ?"bg-red-100 text-red-700" : days >= 3 ?"bg-orange-100 text-orange-700" :"bg-blue-100 text-blue-700"
 )}>
 <Clock className="h-3 w-3" />
 {days} Days Ago
 </div>
 );
 }
 },
 {
 accessorKey:"actionRecommended",
 header:"Recommended Action",
 cell: ({ row }: any) => (
 <span className="text-xs text-gray-500">{row.original.actionRecommended}</span>
 )
 },
 {
 id:"actions",
 header:"",
 cell: ({ row }: any) => (
 <div className="flex items-center gap-2">
 <Button
 variant="outline"
 size="sm"
 className="h-8 gap-2 text-emerald-600 border-emerald-200 hover:bg-emerald-50"
 onClick={() => handleResolve(row.original.appointmentId, row.original.agentName)}
 >
 <CheckCircle2 className="h-3.5 w-3.5" />
 Resolve
 </Button>
            {row.original.patientId ? (
              <Link
                to={`/crm/customer/${row.original.patientId.split(':')[0]}`}
                className="h-8 w-8 text-gray-400 hover:text-gray-900 flex items-center justify-center rounded-md hover:bg-gray-100 transition-colors"
                title="View Customer Profile"
              >
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-gray-400 hover:text-gray-900"
                onClick={() => handleViewPatient(row.original.patientId)}
              >
                <ArrowRight className="h-4 w-4" />
              </Button>
            )}
 </div>
 )
 }
 ];

 const highPriorityCount = rows.filter(r => r.daysAgo >= 3).length;

 return (
 <div className="p-4 md:p-6 space-y-6 md:space-y-8 bg-gray-50/50 min-h-screen">
 {/* Header */}
 <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
 <div>
 <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-gray-900 flex items-center gap-3">
 <AlertCircle className="h-6 w-6 md:h-8 md:w-8 text-orange-500 shrink-0" />
 No-Show Alerts
 </h1>
 <p className="text-muted-foreground mt-1">Manage patients who missed their appointments and need follow-up.</p>
 </div>

 <div className="flex flex-wrap items-center gap-3">
 <Button
 variant="outline"
 onClick={() => loadData(true)}
 disabled={loading || isRefreshing}
 className="bg-white"
 >
 <RefreshCcw className={cn("h-4 w-4 mr-2", isRefreshing &&"animate-spin")} />
 Refresh
 </Button>
 </div>
 </div>

 {/* Stats Summary */}
 <div className="grid gap-4 md:grid-cols-3">
 <Card className="border-l-4 border-l-red-500">
 <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0 text-muted-foreground font-medium text-xs uppercase tracking-wider">
 Pending Alerts
 <AlertCircle className="h-4 w-4 text-red-500" />
 </CardHeader>
 <CardContent>
 <div className="text-2xl font-bold">{rows.length}</div>
 <p className="text-[10px] text-red-600 mt-1 font-semibold flex items-center gap-1">
 <TrendingDown className="h-3 w-3" />
 Action required
 </p>
 </CardContent>
 </Card>

 <Card className="border-l-4 border-l-orange-500">
 <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0 text-muted-foreground font-medium text-xs uppercase tracking-wider">
 High Priority ({">"}3 days)
 <Clock className="h-4 w-4 text-orange-500" />
 </CardHeader>
 <CardContent>
 <div className="text-2xl font-bold">{highPriorityCount}</div>
 <p className="text-[10px] text-gray-500 mt-1">{">"}3 days since the missed visit</p>
 </CardContent>
 </Card>

 <Card className="border-l-4 border-l-emerald-500">
 <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0 text-muted-foreground font-medium text-xs uppercase tracking-wider">
 {isGreek ? 'Επόμενο βήμα' : 'Next Step'}
 <Phone className="h-4 w-4 text-emerald-500" />
 </CardHeader>
 <CardContent>
 <div className="text-lg font-bold">Call the client</div>
 <p className="text-[10px] text-gray-500 mt-1">The client's salesperson calls to rebook.</p>
 </CardContent>
 </Card>
 </div>

 <Card className="shadow-sm border-gray-200/60 overflow-hidden">
 <CardHeader className="bg-gray-50/50 border-b">
 <div className="flex items-center gap-2">
 <Users className="h-4 w-4 text-gray-500" />
 <CardTitle className="text-lg">Patients to Follow Up</CardTitle>
 </div>
 <CardDescription>Contact these patients to reschedule and prevent revenue loss.</CardDescription>
 </CardHeader>
 <CardContent className="p-0">
 <DataTable
 columns={columns as any}
 data={rows as any}
 searchKey="patientName"
 />
 </CardContent>
 </Card>
 </div>
 );
};

export default NoShowAlerts;
