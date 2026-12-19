import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { CheckCircle2, XCircle, Clock, Calendar, TrendingUp } from 'lucide-react';
import { useSelector } from 'react-redux';
import type { RootState } from '@/store';
import { useLanguage } from '@/hooks/useLanguage';

import { CalendarToolbar } from '../AppointmentCalendar/CalendarToolbar';
import { StaffSidebar } from './StaffSidebar';
import { StaffCalendarGrid } from './StaffCalendarGrid';
import { MonthListView } from './MonthListView';
// Temporarily using AppointmentCalendar modals until they need to be decoupled.
import { AppointmentModal } from '../AppointmentCalendar/AppointmentModal';
import { BlockSlotModal } from '../AppointmentCalendar/BlockSlotModal';
import { BlockDayModal } from '../AppointmentCalendar/BlockDayModal';
import { FiltersPanel } from '../AppointmentCalendar/FiltersPanel';
import { useStaffDiaryData, getClinicLocalDate } from './useStaffDiaryData';
import { format, startOfWeek, endOfWeek, startOfMonth, endOfMonth } from 'date-fns';

import type {
  CalendarView,
  StaffCalendarFilters,
  AppointmentFormData,
  SlotClickPayload,
  CalendarAppointment,
} from './types';

const DEFAULT_FILTERS: StaffCalendarFilters = {
  clinicId: 'all',
  providerId: 'all',
  status: 'all',
  paymentStatus: 'all',
};

interface StaffDiaryProps {
  clinicId?: string;
  onClinicChange?: (clinicId: string) => void;
  onNewAppointment?: () => void;
}

export const StaffDiary: React.FC<StaffDiaryProps> = ({ clinicId, onClinicChange, onNewAppointment }) => {
  const { user } = useSelector((state: RootState) => state.auth);
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const isDoctor = user?.role?.toLowerCase() === 'doctor';
  const { isGreek } = useLanguage();
  const t = (el: string, en: string) => (isGreek ? el : en);

  // ── View State ──────────────────────────────────────────────────────────────
  const [viewDate, setViewDate] = useState(new Date());
  const [viewMode, setViewMode] = useState<CalendarView>(() =>
    // Phones open in Day view: a week of columns cuts the names off.
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'day' : 'week',
  );
  const [selectedProviderId, setSelectedProviderId] = useState<string>(() => (user?.role?.toLowerCase() === 'doctor' && user?.id ? user.id : 'all'));
  const [filters, setFilters] = useState<StaffCalendarFilters>({
    ...DEFAULT_FILTERS,
    clinicId: clinicId || 'all'
  });

  // ── Modal State ─────────────────────────────────────────────────────────────
  const [isAptModalOpen, setIsAptModalOpen] = useState(false);
  const [aptModalMode, setAptModalMode] = useState<'create' | 'edit'>('create');
  const [selectedApt, setSelectedApt] = useState<CalendarAppointment | null>(null);
  const [initialAptData, setInitialAptData] = useState<Partial<AppointmentFormData> | undefined>();

  const [isBlockSlotOpen, setIsBlockSlotOpen] = useState(false);
  const [isBlockDayOpen, setIsBlockDayOpen] = useState(false);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);

  const [blockInitialDate, setBlockInitialDate] = useState<string | undefined>();
  const [blockInitialTime, setBlockInitialTime] = useState<string | undefined>();

  // Remember the clinic being viewed so Availability opens on it too.
  React.useEffect(() => {
    try {
      if (filters.clinicId && filters.clinicId !== 'all') sessionStorage.setItem('calendar.viewedClinicId', filters.clinicId);
    } catch {
      // storage unavailable: nothing to remember
    }
  }, [filters.clinicId]);

  // ── Data ────────────────────────────────────────────────────────────────────
  const filtersWithProvider = useMemo(
    () => ({
      ...filters,
      providerId: isDoctor && user?.id ? user.id : (selectedProviderId !== 'all' ? selectedProviderId : filters.providerId),
    }),
    [filters, selectedProviderId, isDoctor, user?.id],
  );

  const { appointments, clinics, providers, blockedSlots, isLoading, refreshAppointments } =
    useStaffDiaryData({
      viewDate,
      viewMode,
      filters: filtersWithProvider,
    });

  // Keep clinicId synced with prop
  useEffect(() => {
    if (clinicId && clinicId !== 'all') {
      setFilters(prev => ({ ...prev, clinicId }));
      // For doctor, always keep doctor selected. For others, default to 'all'
      setSelectedProviderId(isDoctor && user?.id ? user.id : 'all');
    }
  }, [clinicId, isDoctor, user?.id]);

  // Set default clinic when clinics load if not yet selected or if current selection is not accessible
  useEffect(() => {
    if (clinics && clinics.length > 0) {
      setFilters(prev => {
        const hasPrev = prev.clinicId && prev.clinicId !== 'all' && clinics.some((c: any) => c.id === prev.clinicId);
        if (!hasPrev) {
          const propValid = clinicId && clinicId !== 'all' && clinics.some((c: any) => c.id === clinicId);
          const targetId = propValid ? clinicId : clinics[0].id;
          return { ...prev, clinicId: targetId };
        }
        return prev;
      });
    }
  }, [clinics, clinicId]);

  // ── Filtered appointments (hide cancelled unless explicitly filtered, plus payment status) ──
  const displayAppointments = useMemo(() => {
    const showCancelled = String(filters.status || '').toUpperCase() === 'CANCELLED';
    return appointments.filter((apt: CalendarAppointment) => {
      if (!showCancelled && String(apt.status || '').toUpperCase() === 'CANCELLED') return false;
      return filters.paymentStatus === 'all' || apt.computedPaymentStatus === filters.paymentStatus;
    });
  }, [appointments, filters.paymentStatus, filters.status]);

  // ── Stats ───────────────────────────────────────────────────────────────────
  // Only real appointments of the period on screen: no blocked time, no neighbouring days
  // (the API pads the range by a day for timezones); cancelled ones have their own counter.
  const stats = useMemo(() => {
    const mode = String(viewMode);
    const rangeStart = mode === 'day' ? viewDate : mode === 'month' ? startOfMonth(viewDate) : startOfWeek(viewDate, { weekStartsOn: 1 });
    const rangeEnd = mode === 'day' ? viewDate : mode === 'month' ? endOfMonth(viewDate) : endOfWeek(viewDate, { weekStartsOn: 1 });
    const from = format(rangeStart, 'yyyy-MM-dd');
    const to = format(rangeEnd, 'yyyy-MM-dd');
    const inView = appointments.filter((a: CalendarAppointment) => {
      if ((a as any).isBlocked || (a as any).isMaskedPrivate || String(a.status || '').toUpperCase() === 'BLOCKED') return false;
      const tz = (a as any).clinic?.timezone || clinics.find((c: any) => c.id === (a as any).clinicId)?.timezone || 'Europe/Athens';
      const day = getClinicLocalDate(a.startTime, tz);
      return day >= from && day <= to;
    });
    const status = (a: CalendarAppointment) => String(a.status || '').toUpperCase();
    const cancelled = inView.filter(a => status(a) === 'CANCELLED').length;
    const total = inView.length - cancelled;
    const confirmed = inView.filter(a => status(a) === 'CONFIRMED').length;
    const completed = inView.filter(a => status(a) === 'COMPLETED' || status(a) === 'EXECUTED').length;
    const noShow = inView.filter(a => status(a) === 'NO_SHOW').length;
    return { total, confirmed, completed, cancelled, noShow };
  }, [appointments, clinics, viewDate, viewMode]);

  // ── Active filter count ──────────────────────────────────────────────────────
  const activeFilterCount = useMemo(
    () =>
      [
        filters.clinicId !== 'all',
        filters.providerId !== 'all',
        filters.status !== 'all',
        filters.paymentStatus !== 'all',
      ].filter(Boolean).length,
    [filters],
  );

  // ── Handlers ────────────────────────────────────────────────────────────────

  const handleSlotClick = useCallback(
    (payload: SlotClickPayload) => {
      // Local date parts: toISOString() turns local midnight into the previous day in Athens.
      const d = payload.date;
      setInitialAptData({
        date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
        startTime: payload.timeStr,
        clinicId: filters.clinicId !== 'all' ? filters.clinicId : clinics[0]?.id || '',
        providerId: selectedProviderId !== 'all' ? selectedProviderId : user?.id || '',
      });
      setAptModalMode('create');
      setSelectedApt(null);
      setIsAptModalOpen(true);
    },
    [filters.clinicId, clinics, selectedProviderId, user?.id],
  );

  const handleAppointmentEdit = useCallback((apt: CalendarAppointment) => {
    setSelectedApt(apt);
    setAptModalMode('edit');
    setInitialAptData(undefined);
    setIsAptModalOpen(true);
  }, []);

  const handleNewAppointment = useCallback(() => {
    if (onNewAppointment) {
      onNewAppointment();
      return;
    }
    setInitialAptData({
      clinicId: filters.clinicId !== 'all' ? filters.clinicId : '',
      providerId: selectedProviderId !== 'all' ? selectedProviderId : user?.id || '',
    });
    setAptModalMode('create');
    setSelectedApt(null);
    setIsAptModalOpen(true);
  }, [filters.clinicId, clinics, selectedProviderId, user?.id, onNewAppointment]);

  const handleBlockSlot = useCallback(() => {
    setBlockInitialDate(undefined);
    setBlockInitialTime(undefined);
    setIsBlockSlotOpen(true);
  }, []);

  const handleBlockDay = useCallback(() => {
    setBlockInitialDate(undefined);
    setIsBlockDayOpen(true);
  }, []);

  const handleModalSuccess = useCallback(() => {
    refreshAppointments();
  }, [refreshAppointments]);

  return (
    <div className="flex flex-1 h-full w-full min-h-0 bg-slate-50 overflow-hidden">
      {/* Provider / Clinic Sidebar */}
      <StaffSidebar
        providers={providers}
        selectedId={isDoctor && user?.id ? user.id : selectedProviderId}
        currentUserId={user?.id}
        currentUserName={
          user?.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : undefined
        }
        isManager={isSuperAdmin}
        userRole={user?.role}
        onSelect={isDoctor ? () => { } : setSelectedProviderId}
        clinics={clinics}
        selectedClinicId={filters.clinicId}
        onClinicChange={(nextClinicId) => {
          setFilters(prev => ({ ...prev, clinicId: nextClinicId }));
          setSelectedProviderId(isDoctor && user?.id ? user.id : 'all');
          onClinicChange?.(nextClinicId);
        }}
      />

      {/* Main Content */}
      <div className="flex flex-col flex-1 min-w-0 min-h-0 h-full overflow-hidden">
        {/* Toolbar */}
        <CalendarToolbar
          viewDate={viewDate}
          viewMode={viewMode}
          filters={filters as any}
          clinics={clinics}
          activeFilterCount={activeFilterCount}
          isLoading={isLoading}
          onViewDateChange={setViewDate}
          onViewModeChange={setViewMode}
          onTodayClick={() => setViewDate(new Date())}
          onFilterClinicChange={nextClinicId => {
            setFilters(prev => ({ ...prev, clinicId: nextClinicId }));
            onClinicChange?.(nextClinicId);
          }}
          onNewAppointment={handleNewAppointment}
          onBlockSlot={handleBlockSlot}
          onBlockDay={handleBlockDay}
          onOpenFilters={() => setIsFiltersOpen(true)}
          onRefresh={refreshAppointments}
        />

        {/* Stats Strip */}
        <div className="bg-white border-b border-slate-100 px-3 sm:px-4 py-2 sm:py-2.5 flex flex-wrap items-center gap-2 sm:gap-3">
          <StatBadge
            icon={<Calendar className="w-3.5 h-3.5" />}
            label={t('Σύνολο', 'Total')}
            value={stats.total}
            bg="bg-slate-100"
            text="text-slate-700"
          />
          <StatBadge
            icon={<CheckCircle2 className="w-3.5 h-3.5" />}
            label={t('Επιβεβαιωμένα', 'Confirmed')}
            value={stats.confirmed}
            bg="bg-emerald-100"
            text="text-emerald-700"
          />
          <StatBadge
            icon={<TrendingUp className="w-3.5 h-3.5" />}
            label={t('Ολοκληρωμένα', 'Completed')}
            value={stats.completed}
            bg="bg-purple-100"
            text="text-purple-700"
          />
          <StatBadge
            icon={<XCircle className="w-3.5 h-3.5" />}
            label={t('Ακυρωμένα', 'Cancelled')}
            value={stats.cancelled}
            bg="bg-red-100"
            text="text-red-700"
          />
          <StatBadge
            icon={<Clock className="w-3.5 h-3.5" />}
            label={t('Μη προσέλευση', 'No Show')}
            value={stats.noShow}
            bg="bg-gray-100"
            text="text-gray-600"
          />
        </div>

        {/* Calendar Grid or Month List */}
        <div className="flex-1 h-0 min-h-0 overflow-hidden bg-white flex flex-col">
          {viewMode === 'month-list' ? (
            <MonthListView
              appointments={displayAppointments}
              providers={providers}
              selectedProviderId={selectedProviderId}
              onAppointmentEdit={handleAppointmentEdit}
            />
          ) : (
            <StaffCalendarGrid
              viewDate={viewDate}
              viewMode={viewMode}
              appointments={displayAppointments}
              blockedSlots={blockedSlots}
              providers={providers}
              selectedProviderId={selectedProviderId}
              clinics={clinics}
              selectedClinicId={filters.clinicId}
              onSlotClick={handleSlotClick}
              onAppointmentEdit={handleAppointmentEdit}
              onRefresh={refreshAppointments}
            />
          )}
        </div>
      </div>

      {/* Modals */}
      {/* We cast to any for salespersons since the modals currently expect salespersons array. 
          We'll pass providers array to fill the same role in the dropdowns for now, 
          but if they are decoupled, they should accept providers explicitly. */}
      <AppointmentModal
        isOpen={isAptModalOpen}
        mode={aptModalMode}
        initialData={initialAptData as any}
        existingAppointment={selectedApt as any}
        clinics={clinics}
        salespersons={providers as any}
        appointments={appointments}
        blockedSlots={blockedSlots}
        currentUserId={user?.id}
        onClose={() => setIsAptModalOpen(false)}
        onSuccess={handleModalSuccess}
      />

      <BlockSlotModal
        isOpen={isBlockSlotOpen}
        initialDate={blockInitialDate}
        initialTime={blockInitialTime}
        initialClinicId={filters.clinicId}
        clinics={clinics}
        salespersons={providers as any}
        onClose={() => setIsBlockSlotOpen(false)}
        onSuccess={handleModalSuccess}
      />

      <BlockDayModal
        isOpen={isBlockDayOpen}
        initialDate={blockInitialDate}
        initialClinicId={filters.clinicId}
        clinics={clinics}
        onClose={() => setIsBlockDayOpen(false)}
        onSuccess={handleModalSuccess}
      />

      <FiltersPanel
        isOpen={isFiltersOpen}
        filters={filters as any}
        clinics={clinics}
        salespersons={providers as any}
        onFiltersChange={setFilters as any}
        onClose={() => setIsFiltersOpen(false)}
      />
    </div>
  );
};

// ── Stat Badge Component ───────────────────────────────────────────────────────

interface StatBadgeProps {
  icon: React.ReactNode;
  label: string;
  value: number;
  bg: string;
  text: string;
}

const StatBadge: React.FC<StatBadgeProps> = ({ icon, label, value, bg, text }) => (
  <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg ${bg} flex-shrink-0`}>
    <span className={text}>{icon}</span>
    <div>
      <span className={`text-[10px] font-black leading-none ${text}`}>{value}</span>
      <span className={`text-[9px] font-semibold ml-1 ${text} opacity-70`}>{label}</span>
    </div>
  </div>
);

export default StaffDiary;
