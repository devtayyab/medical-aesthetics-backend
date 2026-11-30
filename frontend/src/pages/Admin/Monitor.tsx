import React, { useEffect } from"react";
import { useDispatch, useSelector } from"react-redux";
import { fetchLogs } from"@/store/slices/adminSlice";
import type { RootState, AppDispatch } from"@/store";
import {
 Table,
 TableBody,
 TableCell,
 TableHead,
 TableHeader,
 TableRow,
} from"@/components/molecules/Table/Table";
import { Card, CardContent, CardHeader, CardTitle } from"@/components/molecules/Card/Card";
import { Badge } from"@/components/atoms/Badge";
import { Activity, User as UserIcon, Clock } from"lucide-react";
import { useLanguage } from "@/hooks/useLanguage";

export const Monitor: React.FC = () => {
 const { isGreek } = useLanguage();
 const t = (el: string, en: string) => (isGreek ? el : en);
 const dispatch = useDispatch<AppDispatch>();
 const { logs, isLoading, error } = useSelector(
 (state: RootState) => state.admin
 );

 useEffect(() => {
 dispatch(fetchLogs());
 }, [dispatch]);

 const getActionColor = (action: string) => {
 const lower = action.toLowerCase();
 if (lower.includes('login')) return 'success';
 if (lower.includes('error') || lower.includes('fail')) return 'error';
 if (lower.includes('update')) return 'info';
 if (lower.includes('create')) return 'success';
 if (lower.includes('delete')) return 'error';
 return 'default';
 };

 return (
 <div className="space-y-6">
 <div className="flex justify-between items-center">
 <div>
 <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-gray-900">{t('Παρακολούθηση συστήματος', 'System Monitor')}</h1>
 <p className="text-muted-foreground mt-2 text-gray-500">
 {t('Δείτε τη δραστηριότητα του συστήματος σε πραγματικό χρόνο και τα αρχεία ελέγχου.', 'View real-time system activity and audit logs.')}
 </p>
 </div>
 </div>

 <div className="grid gap-4 md:grid-cols-3">
 <Card>
 <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
 <CardTitle className="text-sm font-medium">{t('Σύνολο ενεργειών', 'Total Activities')}</CardTitle>
 <Activity className="h-4 w-4 text-muted-foreground" />
 </CardHeader>
 <CardContent>
 <div className="text-2xl font-bold">{logs.length}</div>
 <p className="text-xs text-muted-foreground text-gray-500">{t('Καταγεγραμμένα συμβάντα', 'Recorded events')}</p>
 </CardContent>
 </Card>
 {/* Add more summary cards if needed */}
 </div>

 <Card>
 <CardHeader>
 <CardTitle>{t('Αρχείο δραστηριότητας', 'Activity Log')}</CardTitle>
 </CardHeader>
 <CardContent>
 {isLoading ? (
 <div className="text-center py-8">{t('Φόρτωση αρχείων καταγραφής...', 'Loading logs...')}</div>
 ) : error ? (
 <div className="text-center py-8 text-red-500">{t('Σφάλμα', 'Error')}: {error}</div>
 ) : (
 <Table>
 <TableHeader>
 <TableRow>
 <TableHead>{t('Ημερομηνία & ώρα', 'Timestamp')}</TableHead>
 <TableHead>{t('Χρήστης', 'User')}</TableHead>
 <TableHead>{t('Ενέργεια', 'Action')}</TableHead>
 <TableHead>{t('Αναγνωριστικό συμβάντος', 'Event ID')}</TableHead>
 </TableRow>
 </TableHeader>
 <TableBody>
 {logs.map((log) => (
 <TableRow key={log.id}>
 <TableCell className="font-medium">
 <div className="flex items-center gap-2">
 <Clock className="w-4 h-4 text-gray-400" />
 {new Date(log.timestamp).toLocaleString()}
 </div>
 </TableCell>
 <TableCell>
 <div className="flex items-center gap-2">
 <UserIcon className="w-4 h-4 text-gray-400" />
 <span className="font-mono text-xs">{log.userId}</span>
 </div>
 </TableCell>
 <TableCell>
 <Badge variant={getActionColor(log.action)}>
 {log.action}
 </Badge>
 </TableCell>
 <TableCell className="text-gray-500 text-xs font-mono">
 {log.id}
 </TableCell>
 </TableRow>
 ))}
 {logs.length === 0 && (
 <TableRow>
 <TableCell colSpan={4} className="text-center py-8 text-gray-500">
 {t('Δεν βρέθηκαν αρχεία καταγραφής.', 'No logs found.')}
 </TableCell>
 </TableRow>
 )}
 </TableBody>
 </Table>
 )}
 </CardContent>
 </Card>
 </div>
 );
};
