import { confirmDialog } from '@/components/molecules/ConfirmDialog';
import React, { useRef, useEffect, useState, useMemo } from 'react';
import {
  format, isToday, startOfWeek, endOfWeek,
  eachDayOfInterval, startOfDay, parseISO,
} from 'date-fns';
import { Trash2, Lock } from 'lucide-react';
import { HOUR_HEIGHT_PX, SLOT_INTERVAL_MIN, STATUS_CONFIG } from './constants';
// Re-use AppointmentCard from AppointmentCalendar for now, or copy it over later if needed.
// We should probably use the same AppointmentCard from AppointmentCalendar if we don't need changes.
import { AppointmentCard } from '../AppointmentCalendar/AppointmentCard';
import { getClinicLocalDate, getClinicLocalTime } from './useStaffDiaryData';
import type { CalendarView, CalendarAppointment, SlotClickPayload, ProviderResource } from './types';
import toast from 'react-hot-toast';
import { adminAPI } from '@/services/api';
import { el as elLocale } from 'date-fns/locale';
import { useLanguage } from '@/hooks/useLanguage';

interface CalendarGridProps {
  viewDate: Date;
  viewMode: CalendarView;
  appointments: CalendarAppointment[];
  blockedSlots: any[];
  providers: ProviderResource[];
  selectedProviderId: string;
  clinics: any[];
  selectedClinicId: string;
  onSlotClick: (payload: SlotClickPayload) => void;
  onAppointmentEdit: (apt: CalendarAppointment) => void;
  onRefresh: () => void;
}

const TOTAL_HOURS = 24;
const HOURS = Array.from({ length: TOTAL_HOURS }, (_, i) => i);
const GRID_TOTAL_HEIGHT = TOTAL_HOURS * HOUR_HEIGHT_PX;

export const StaffCalendarGrid: React.FC<CalendarGridProps> = ({
  viewDate,
  viewMode,
  appointments,
  blockedSlots,
  providers: _providers,
  selectedProviderId: _selectedProviderId,
  clinics,
  selectedClinicId: _selectedClinicId,
  onSlotClick,
  onAppointmentEdit,
  onRefresh,
}) => {
  const { isGreek } = useLanguage();
  const t = (el: string, en: string) => (isGreek ? el : en);
  // Display-only date formatting; keys and comparisons keep the default locale.
  const dfLocale = isGreek ? { locale: elLocale } : undefined;
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [currentTimeTop, setCurrentTimeTop] = useState(0);


  // Days to display
  const days = useMemo(() => {
    if (viewMode === 'day') return [startOfDay(viewDate)];
    return eachDayOfInterval({
      start: startOfWeek(viewDate, { weekStartsOn: 1 }),
      end: endOfWeek(viewDate, { weekStartsOn: 1 }),
    });
  }, [viewDate, viewMode]);

  // Current time line
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      const minutes = now.getHours() * 60 + now.getMinutes();
      setCurrentTimeTop((minutes / 60) * HOUR_HEIGHT_PX);
    };
    updateTime();
    const interval = setInterval(updateTime, 60000);
    return () => clearInterval(interval);
  }, []);

  // Scroll to current time or daytime hours (8:00 AM) on mount/view change
  useEffect(() => {
    const scrollToTime = () => {
      if (scrollContainerRef.current) {
        const now = new Date();
        const currentHour = now.getHours();
        let targetScroll = 8 * HOUR_HEIGHT_PX; // Default to 8:00 AM (512px)
        if (currentHour >= 8 && currentHour <= 20) {
          targetScroll = Math.max(0, (currentHour - 1) * HOUR_HEIGHT_PX);
        }
        scrollContainerRef.current.scrollTop = targetScroll;
      }
    };
    const timer = setTimeout(scrollToTime, 120);
    return () => clearTimeout(timer);
  }, [viewDate, viewMode]);

  // Get timezone for an appointment
  const getAptTimezone = (apt: any): string => {
    const clinic = clinics.find(c => c.id === apt.clinicId);
    return apt.clinic?.timezone || clinic?.timezone || 'Europe/Athens';
  };

  // Filter appointments for a given day
  const getAptsByDay = (day: Date): CalendarAppointment[] => {
    return appointments.filter(apt => {
      const tz = getAptTimezone(apt);
      const aptDateStr = getClinicLocalDate(apt.startTime, tz);
      const dayDateStr = format(day, 'yyyy-MM-dd');
      return aptDateStr === dayDateStr;
    });
  };

  // Get blocked slots for a day
  const getBlockedByDay = (day: Date): any[] => {
    const dayDateStr = format(day, 'yyyy-MM-dd');
    return blockedSlots.filter(slot => {
      const clinic = clinics.find(c => c.id === slot.clinicId);
      const tz = clinic?.timezone || 'Europe/Athens';
      // getClinicLocalDate already returns a 'yyyy-MM-dd' string — do NOT wrap it in
      // format() (which expects a Date and silently mis-parses the string).
      const slotDateStr = getClinicLocalDate(slot.startTime, tz);
      return slotDateStr === dayDateStr;
    });
  };

  // Compute non-overlapping visual lanes per day column (connected-component cluster packing)
  const computeDayLanes = (allDayApts: CalendarAppointment[]): Map<string, { lane: number; total: number }> => {
    const MIN_VISUAL_MS = Math.ceil((24 / HOUR_HEIGHT_PX) * 60) * 60000;
    const intervals = allDayApts.map(apt => {
      const start = new Date(apt.startTime).getTime();
      const rawEnd = new Date(apt.endTime).getTime();
      const end = Math.max(Number.isFinite(rawEnd) ? rawEnd : start + 15 * 60000, start + MIN_VISUAL_MS);
      return { id: apt.id, start, end };
    });
    intervals.sort((a, b) => (a.start !== b.start ? a.start - b.start : b.end - a.end));

    const result = new Map<string, { lane: number; total: number }>();
    let cluster: typeof intervals = [];
    let clusterEnd = -Infinity;

    const flushCluster = () => {
      if (cluster.length === 0) return;
      const laneEnds: number[] = [];
      const assigned = new Map<string, number>();
      for (const item of cluster) {
        let lane = laneEnds.findIndex(end => end <= item.start);
        if (lane === -1) {
          lane = laneEnds.length;
          laneEnds.push(0);
        }
        laneEnds[lane] = item.end;
        assigned.set(item.id, lane);
      }
      const total = Math.max(1, laneEnds.length);
      for (const item of cluster) {
        result.set(item.id, { lane: assigned.get(item.id) ?? 0, total });
      }
      cluster = [];
      clusterEnd = -Infinity;
    };

    for (const item of intervals) {
      if (cluster.length > 0 && item.start >= clusterEnd) {
        flushCluster();
      }
      cluster.push(item);
      if (item.end > clusterEnd) clusterEnd = item.end;
    }
    flushCluster();
    return result;
  };

  // Compute pixel position for an appointment
  const getAptStyle = (
    apt: CalendarAppointment,
    tz: string,
    laneMap: Map<string, { lane: number; total: number }>,
  ): React.CSSProperties => {
    const { hour, minute } = getClinicLocalTime(apt.startTime, tz);
    const top = hour * HOUR_HEIGHT_PX + (minute / 60) * HOUR_HEIGHT_PX;
    const start = parseISO(apt.startTime);
    const end = parseISO(apt.endTime);
    const durationHours = (end.getTime() - start.getTime()) / 3600000;
    const height = Math.max(durationHours * HOUR_HEIGHT_PX - 2, 22);

    const { lane, total } = laneMap.get(apt.id) ?? { lane: 0, total: 1 };
    const widthPct = 100 / total;

    return {
      position: 'absolute',
      zIndex: 10,
      top,
      height,
      minHeight: 22,
      left: `calc(${lane * widthPct}% + 2px)`,
      width: `calc(${widthPct}% - 4px)`,
      alignItems: 'flex-start',
      paddingTop: 3,
    };
  };

  // Unblock a slot
  const handleUnblock = async (e: React.MouseEvent, slotId: string) => {
    e.stopPropagation();
    if (!(await confirmDialog({ message: t('Κατάργηση αυτής της αποκλεισμένης ώρας;', 'Remove this blocked time?'), danger: true }))) return;
    try {
      await adminAPI.unblockSlot(slotId);
      toast.success(t('Ο αποκλεισμός της ώρας καταργήθηκε!', 'Slot unblocked!'));
      onRefresh();
    } catch {
      toast.error(t('Η κατάργηση του αποκλεισμού απέτυχε.', 'Failed to unblock slot.'));
    }
  };

  // Day column click
  const handleColumnClick = (e: React.MouseEvent<HTMLDivElement>, day: Date, dayApts: CalendarAppointment[]) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    // The column scrolls with the container, so rect.top already includes the scroll
    // offset; adding scrollTop again moved every clicked slot down by the scroll distance.
    const relativeY = e.clientY - rect.top;
    const totalMinutes = Math.floor((relativeY / HOUR_HEIGHT_PX) * 60);
    const snappedMinutes = Math.round(totalMinutes / SLOT_INTERVAL_MIN) * SLOT_INTERVAL_MIN;
    
    // Check if slot is booked up to clinic room capacity (ignoring cancelled / no-show / deleted)
    const activeClinic = clinics.find(c => c.id === _selectedClinicId);
    const maxRooms = Math.max(1, Number(activeClinic?.treatmentRooms) || 1);
    const closedStatuses = ['CANCELLED', 'NO_SHOW', 'DELETED'];
    const overlappingCount = dayApts.filter(apt => {
      if (closedStatuses.includes(String(apt.status || '').toUpperCase())) return false;
      const tz = getAptTimezone(apt);
      const { hour: startHour, minute: startMin } = getClinicLocalTime(apt.startTime, tz);
      const { hour: endHour, minute: endMin } = getClinicLocalTime(apt.endTime, tz);

      const aptStartMins = startHour * 60 + startMin;
      const aptEndMins = endHour * 60 + endMin;

      return snappedMinutes >= aptStartMins && snappedMinutes < aptEndMins;
    }).length;

    if (overlappingCount >= maxRooms) {
       toast.error(t('Αυτή η ώρα είναι ήδη κλεισμένη.', 'This time slot is already booked.'));
       return;
    }

    const hour = Math.floor(snappedMinutes / 60);
    const minute = snappedMinutes % 60;
    const timeStr = `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`;
    onSlotClick({ date: day, timeStr });
  };

  // Responsive: detect mobile
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 640);
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Mobile: agenda view
  if (isMobile) {
    return <AgendaView appointments={appointments} days={days} onEdit={onAppointmentEdit} />;
  }


  return (
    <div className="flex flex-col flex-1 min-h-0 h-full w-full relative overflow-hidden">
      {/* Day Header Row */}
      <div className="flex bg-white border-b border-slate-200 sticky top-0 z-10 flex-shrink-0">
        {/* Time gutter */}
        <div className="w-14 flex-shrink-0 border-r border-slate-100" />
        {/* Day headers */}
        {days.map(day => (
          <div
            key={day.toISOString()}
            className={`flex-1 border-r border-slate-100 py-2 flex flex-col items-center justify-center min-w-[80px] ${
              isToday(day) ? 'bg-indigo-50/50' : ''
            }`}
          >
            <span className={`text-[10px] font-bold uppercase tracking-widest ${isToday(day) ? 'text-indigo-500' : 'text-slate-400'}`}>
              {format(day, 'EEE', dfLocale)}
            </span>
            <div className={`w-8 h-8 flex items-center justify-center rounded-full mt-0.5 ${
              isToday(day) ? 'bg-indigo-600 text-white' : 'text-slate-800'
            }`}>
              <span className="text-base font-black">{format(day, 'd')}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Scrollable Grid */}
      <div
        ref={scrollContainerRef}
        className="flex-1 h-0 min-h-0 overflow-y-scroll overflow-x-auto relative custom-scrollbar"
        style={{ height: 'calc(100vh - 250px)', maxHeight: 'calc(100vh - 250px)' }}
      >
        <div className="flex" style={{ height: GRID_TOTAL_HEIGHT }}>
          {/* Time Gutter */}
          <div className="w-14 flex-shrink-0 border-r border-slate-100 relative">
            {HOURS.map(hour => (
              <div
                key={hour}
                className="absolute w-full flex items-start justify-end pr-2"
                style={{ top: hour * HOUR_HEIGHT_PX - 7, height: HOUR_HEIGHT_PX }}
              >
                <span className="text-[9px] font-bold text-slate-400 leading-none">
                  {hour === 0 ? '' : `${hour.toString().padStart(2, '0')}:00`}
                </span>
              </div>
            ))}
          </div>

          {/* Day Columns */}
          {days.map((day) => {
            const dayApts = getAptsByDay(day);
            const laneMap = computeDayLanes(dayApts);
            const dayBlocked = getBlockedByDay(day);
            const isDayToday = isToday(day);

            return (
              <div
                key={day.toISOString()}
                className={`flex-1 relative border-r border-slate-100 cursor-crosshair min-w-[80px] ${
                  isDayToday ? 'bg-indigo-50/10' : ''
                }`}
                style={{ height: GRID_TOTAL_HEIGHT }}
                onClick={e => handleColumnClick(e, day, dayApts)}
              >
                {/* Hour grid lines with 15-min ticks */}
                {HOURS.map(hour => (
                  <div
                    key={hour}
                    className="absolute w-full border-b border-slate-100 pointer-events-none"
                    style={{ top: hour * HOUR_HEIGHT_PX, height: HOUR_HEIGHT_PX }}
                  >
                    <div className="absolute w-full border-b border-slate-50/70" style={{ top: HOUR_HEIGHT_PX * 0.25 }} />
                    <div className="absolute w-full border-b border-slate-100/80" style={{ top: HOUR_HEIGHT_PX * 0.5 }} />
                    <div className="absolute w-full border-b border-slate-50/70" style={{ top: HOUR_HEIGHT_PX * 0.75 }} />
                  </div>
                ))}

                {/* Current time line */}
                {isDayToday && (
                  <div
                    className="absolute left-0 right-0 z-30 pointer-events-none"
                    style={{ top: currentTimeTop }}
                  >
                    <div className="flex items-center">
                      <div className="w-2.5 h-2.5 bg-red-500 rounded-full -ml-1.5 flex-shrink-0" />
                      <div className="flex-1 h-0.5 bg-red-500" />
                    </div>
                  </div>
                )}

                {/* Blocked Slots */}
                {dayBlocked.map(slot => {
                  const clinic = clinics.find(c => c.id === slot.clinicId);
                  const tz = clinic?.timezone || 'Europe/Athens';
                  
                  const { hour: startHour, minute: startMinVal } = getClinicLocalTime(slot.startTime, tz);
                  const { hour: endHour, minute: endMinVal } = getClinicLocalTime(slot.endTime, tz);
                  
                  const startMin = startHour * 60 + startMinVal;
                  const endMin = endHour * 60 + endMinVal;
                  const top = (startMin / 60) * HOUR_HEIGHT_PX;
                  const height = Math.max(((endMin - startMin) / 60) * HOUR_HEIGHT_PX, 20);
                  const isFullDay = startMin === 0 && endMin >= 1439;

                  return (
                    <div
                      key={slot.id}
                      className="absolute left-0 right-0 z-10 bg-red-500/10 border-2 border-dashed border-red-400 flex items-start justify-between px-1.5 py-1 overflow-hidden group pointer-events-auto"
                      style={{ top: isFullDay ? 0 : top, height: isFullDay ? '100%' : height }}
                      onClick={e => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-1 min-w-0 bg-red-50/95 px-1.5 py-0.5 rounded shadow-sm z-30">
                        <Lock className="w-2.5 h-2.5 text-red-500 flex-shrink-0" />
                        <span className="text-[9px] font-bold text-red-700 uppercase truncate">
                          {slot.reason || t('Αποκλεισμένο', 'Blocked')}
                        </span>
                      </div>
                      <button
                        onClick={e => handleUnblock(e, slot.id)}
                        className="opacity-0 group-hover:opacity-100 transition-opacity w-5 h-5 bg-red-100 rounded-md flex items-center justify-center flex-shrink-0 z-30"
                      >
                        <Trash2 className="w-2.5 h-2.5 text-red-500" />
                      </button>
                    </div>
                  );
                })}

                {/* Appointments */}
                {dayApts.map(apt => {
                  const tz = getAptTimezone(apt);
                  const aptStyle = getAptStyle(apt, tz, laneMap);
                  return (
                    <AppointmentCard
                      key={apt.id}
                      appointment={apt}
                      style={aptStyle}
                      timezone={tz}
                      onOpen={(clickedApt) => onAppointmentEdit(clickedApt)}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

// ── Agenda View (Mobile) ───────────────────────────────────────────────────────

interface AgendaViewProps {
  appointments: CalendarAppointment[];
  days: Date[];
  onEdit: (apt: CalendarAppointment) => void;
}

const AgendaView: React.FC<AgendaViewProps> = ({ appointments, days, onEdit }) => {
  const { isGreek } = useLanguage();
  const t = (el: string, en: string) => (isGreek ? el : en);
  const dfLocale = isGreek ? { locale: elLocale } : undefined;
  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-4">
      {days.map(day => {
        const dayApts = appointments.filter(apt => {
          // Bucket by clinic-local date (same as the desktop grid's getAptsByDay),
          // NOT browser-local, so mobile and desktop agree on which day a card is on.
          const tz = apt.clinic?.timezone || 'Europe/Athens';
          return getClinicLocalDate(apt.startTime, tz) === format(day, 'yyyy-MM-dd');
        });

        return (
          <div key={day.toISOString()}>
            <div className={`flex items-center gap-2 mb-2 ${isToday(day) ? 'text-indigo-600' : 'text-slate-500'}`}>
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-black ${
                isToday(day) ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
              }`}>
                {format(day, 'd')}
              </div>
              <span className="text-[11px] font-black uppercase tracking-wide">
                {format(day, isGreek ? 'EEEE, d MMM' : 'EEEE, MMM d', dfLocale)}
              </span>
            </div>

            {dayApts.length === 0 ? (
              <p className="text-[11px] text-slate-400 italic ml-10">{t('Δεν υπάρχουν ραντεβού', 'No appointments')}</p>
            ) : (
              <div className="space-y-2 ml-10">
                {dayApts.map(apt => {
                  const statusCfg = STATUS_CONFIG[(apt.status || 'PENDING').toUpperCase()] || STATUS_CONFIG.PENDING;
                  const clientName = apt.client?.firstName
                    ? `${apt.client.firstName} ${apt.client.lastName || ''}`.trim()
                    : apt.clientDetails?.fullName || t('Άγνωστο', 'Unknown');
                  return (
                    <button
                      key={apt.id}
                      onClick={() => onEdit(apt)}
                      className={`w-full text-left p-3 rounded-xl border-l-4 ${statusCfg.bg} ${statusCfg.border} shadow-sm hover:shadow-md transition-all`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[12px] font-black text-slate-800 truncate">{clientName}</p>
                          <p className="text-[11px] text-slate-500 truncate">{apt.service?.name || t('Θεραπεία', 'Treatment')}</p>
                        </div>
                        <div className="flex flex-col items-end gap-1 flex-shrink-0">
                          <span className={`text-[9px] font-black px-2 py-0.5 rounded-full ${statusCfg.bg} ${statusCfg.text}`}>
                            {isGreek ? statusCfg.labelGr : statusCfg.label}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {(() => {
                              const tz = apt.clinic?.timezone || 'Europe/Athens';
                              const { hour, minute } = getClinicLocalTime(apt.startTime, tz);
                              return `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`;
                            })()}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
