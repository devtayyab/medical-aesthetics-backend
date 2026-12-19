import React, { useState } from 'react';
import {
  ChevronLeft, ChevronRight, Calendar, Plus, Lock,
  SlidersHorizontal, RefreshCw, Clock, Download,
} from 'lucide-react';
import {
  format, addDays, subDays, addWeeks, subWeeks, addMonths, subMonths,
  startOfWeek, endOfWeek,
} from 'date-fns';
import { useLanguage } from '@/hooks/useLanguage';
import type { CalendarView, CalendarFilters } from './types';

interface CalendarToolbarProps {
  viewDate: Date;
  viewMode: CalendarView;
  filters: CalendarFilters;
  clinics: any[];
  activeFilterCount: number;
  isLoading: boolean;
  onViewDateChange: (date: Date) => void;
  onViewModeChange: (mode: CalendarView) => void;
  onTodayClick: () => void;
  onFilterClinicChange: (clinicId: string) => void;
  onNewAppointment: () => void;
  onBlockSlot: () => void;
  onBlockDay: () => void;
  onOpenFilters: () => void;
  onRefresh: () => void;
  /** Pending-only toggle: shown only where the page supports it (Global Calendar). */
  pendingOnly?: boolean;
  pendingCount?: number;
  onTogglePendingOnly?: () => void;
  /** Admin backup: download all appointments as Excel (button hidden when not provided). */
  onExportExcel?: () => void;
  isExporting?: boolean;
}

export const CalendarToolbar: React.FC<CalendarToolbarProps> = ({
  viewDate,
  viewMode,
  filters,
  clinics,
  activeFilterCount,
  isLoading,
  onViewDateChange,
  onViewModeChange,
  onTodayClick,
  onFilterClinicChange,
  onNewAppointment,
  onBlockSlot,
  onBlockDay,
  onOpenFilters,
  onRefresh,
  pendingOnly = false,
  pendingCount = 0,
  onTogglePendingOnly,
  onExportExcel,
  isExporting,
}) => {
  const { isGreek } = useLanguage();
  const t = (el: string, en: string) => (isGreek ? el : en);
  const [showBlockMenu, setShowBlockMenu] = useState(false);
  // The Block button can wrap to the left edge of the toolbar: the menu then opens to the
  // right of the button instead of being cut off on the left.
  const [blockMenuAlignLeft, setBlockMenuAlignLeft] = useState(false);
  const BLOCK_MENU_WIDTH = 192;

  const weekStart = startOfWeek(viewDate, { weekStartsOn: 1 });
  const weekEnd = endOfWeek(viewDate, { weekStartsOn: 1 });

  const navigatePrev = () => {
    if (viewMode === 'month-list') onViewDateChange(subMonths(viewDate, 1));
    else if (viewMode === 'week') onViewDateChange(subWeeks(viewDate, 1));
    else onViewDateChange(subDays(viewDate, 1));
  };
  const navigateNext = () => {
    if (viewMode === 'month-list') onViewDateChange(addMonths(viewDate, 1));
    else if (viewMode === 'week') onViewDateChange(addWeeks(viewDate, 1));
    else onViewDateChange(addDays(viewDate, 1));
  };

  // Greek dates come from the browser's el-GR names; same dates, only the wording differs.
  const elDate = (d: Date, opts: Intl.DateTimeFormatOptions) => d.toLocaleDateString('el-GR', opts);
  const dateLabel = isGreek
    ? viewMode === 'month-list'
      ? elDate(viewDate, { month: 'long', year: 'numeric' })
      : viewMode === 'week'
      ? `${elDate(weekStart, { day: 'numeric', month: 'short' })} – ${elDate(weekEnd, { day: 'numeric', month: 'short', year: 'numeric' })}`
      : elDate(viewDate, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    : viewMode === 'month-list'
      ? format(viewDate, 'MMMM yyyy')
      : viewMode === 'week'
      ? `${format(weekStart, 'MMM d')} – ${format(weekEnd, 'MMM d, yyyy')}`
      : format(viewDate, 'EEEE, MMMM d, yyyy');

  return (
    <div data-calendar-toolbar className="bg-white border-b border-slate-200 z-20 sticky top-0">
      {/* Top row */}
      <div className="flex items-center justify-between px-3 sm:px-4 py-2 sm:py-3 gap-2 sm:gap-3 flex-wrap">
        {/* Brand + Title (not on phones: the controls need the room) */}
        <div className="hidden sm:flex items-center gap-3">
          <div className="w-9 h-9 bg-gradient-to-br from-indigo-500 to-violet-600 rounded-xl flex items-center justify-center shadow-lg shadow-indigo-200">
            <Calendar className="w-4.5 h-4.5 text-white" />
          </div>
          <div>
            <h1 className="text-base font-black text-slate-900 leading-tight tracking-tight">
              {t('Ημερολόγιο ραντεβού', 'Appointment Calendar')}
            </h1>
            <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">
              {t('Κρατήσεις σε πολλές κλινικές', 'Multi-Clinic Booking')}
            </p>
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Clinic Filter */}
          <div className="relative">
            <select
              value={filters.clinicId}
              onChange={e => onFilterClinicChange(e.target.value)}
              className="h-9 bg-slate-50 border border-slate-200 text-slate-700 text-[11px] font-semibold rounded-lg pl-3 pr-7 focus:outline-none focus:ring-2 focus:ring-indigo-500 appearance-none cursor-pointer"
            >
              <option value="all">{t('Όλες οι κλινικές', 'All Clinics')}</option>
              {[...clinics].sort((a, b) => (a.name || '').localeCompare(b.name || '', ['el', 'en'], { sensitivity: 'base' })).map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <ChevronLeft className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-400 rotate-[-90deg] pointer-events-none" />
          </div>

          {/* Date Navigator */}
          <div className="flex items-center bg-slate-50 border border-slate-200 rounded-lg h-9 overflow-hidden">
            <button
              onClick={navigatePrev}
              className="w-9 h-9 flex items-center justify-center hover:bg-slate-100 transition-colors text-slate-500"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2 sm:px-3 text-[11px] font-bold text-slate-700 whitespace-nowrap min-w-[110px] sm:min-w-[140px] text-center">
              {dateLabel}
            </span>
            <button
              onClick={navigateNext}
              className="w-9 h-9 flex items-center justify-center hover:bg-slate-100 transition-colors text-slate-500"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Today */}
          <button
            onClick={onTodayClick}
            className="h-9 px-3 text-[11px] font-bold text-slate-600 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors"
          >
            {t('Σήμερα', 'Today')}
          </button>

          {/* View Mode Toggle (first on phones, so Day / Week is always in the top row) */}
          <div className="order-first sm:order-none flex bg-slate-100 p-1 rounded-lg h-9 items-center gap-0.5">
            {(['day', 'week'] as CalendarView[]).map(mode => (
              <button
                key={mode}
                onClick={() => onViewModeChange(mode)}
                className={`px-3 py-1 text-[10px] font-black uppercase rounded-md transition-all ${
                  viewMode === mode
                    ? 'bg-white shadow-sm text-indigo-600'
                    : 'text-slate-400 hover:text-slate-600'
                }`}
              >
                {isGreek ? (mode === 'day' ? 'Ημέρα' : 'Εβδομάδα') : mode}
              </button>
            ))}
          </div>

          {/* Pending Only: all appointments awaiting confirmation, every clinic */}
          {onTogglePendingOnly && (
          <button
            onClick={onTogglePendingOnly}
            title={t(
              'Εμφάνιση μόνο των ραντεβού που αναμένουν επιβεβαίωση, σε όλες τις κλινικές',
              'Show only appointments awaiting confirmation, across all clinics',
            )}
            className={`h-9 px-3 flex items-center gap-1.5 text-[11px] font-bold rounded-lg border transition-colors ${
              pendingOnly
                ? 'bg-orange-500 border-orange-500 text-white'
                : 'bg-orange-50 border-orange-200 text-orange-700 hover:bg-orange-100'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>{pendingOnly ? t('Πίσω στο ημερολόγιο', 'Back to calendar') : t('Μόνο σε αναμονή', 'Pending Only (PENDING)')}</span>
            {pendingCount > 0 && (
              <span className={`min-w-[18px] h-[18px] px-1 rounded-full text-[9px] font-black flex items-center justify-center ${
                pendingOnly ? 'bg-white text-orange-600' : 'bg-orange-500 text-white'
              }`}>
                {pendingCount}
              </span>
            )}
          </button>
          )}

          {/* Filters */}
          <button
            onClick={onOpenFilters}
            className={`relative h-9 w-9 flex items-center justify-center rounded-lg border transition-colors ${
              activeFilterCount > 0
                ? 'bg-indigo-600 border-indigo-600 text-white'
                : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            {activeFilterCount > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-white text-[8px] font-black rounded-full flex items-center justify-center">
                {activeFilterCount}
              </span>
            )}
          </button>

          {/* Refresh */}
          <button
            onClick={onRefresh}
            className={`h-9 w-9 flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100 transition-colors ${isLoading ? 'animate-spin' : ''}`}
          >
            <RefreshCw className="w-4 h-4" />
          </button>

          {onExportExcel && (
            <button
              onClick={onExportExcel}
              disabled={isExporting}
              title={t(
                'Λήψη όλων των ραντεβού (όλες οι κλινικές, όλες οι ημερομηνίες) σε αρχείο Excel',
                'Download all appointments (every clinic, all dates) as an Excel file',
              )}
              className="h-9 px-3 flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isExporting ? t('Εξαγωγή...', 'Exporting...') : 'Excel'}</span>
            </button>
          )}

          {/* Block Slot menu (admins, clinic staff and salespeople) */}
          {(
            <div className="relative">
              <button
                onClick={(e) => {
                  const button = e.currentTarget.getBoundingClientRect();
                  const toolbarLeft = e.currentTarget.closest('[data-calendar-toolbar]')?.getBoundingClientRect().left ?? 0;
                  setBlockMenuAlignLeft(button.right - BLOCK_MENU_WIDTH < toolbarLeft);
                  setShowBlockMenu(v => !v);
                }}
                className="h-9 px-3 flex items-center gap-1.5 text-[11px] font-bold text-slate-600 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <Lock className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t('Αποκλεισμός', 'Block')}</span>
                <ChevronLeft className="w-3 h-3 rotate-[-90deg]" />
              </button>

              {showBlockMenu && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setShowBlockMenu(false)}
                  />
                  <div className={`absolute ${blockMenuAlignLeft ? 'left-0' : 'right-0'} top-full mt-1 w-48 whitespace-nowrap bg-white border border-slate-200 rounded-xl shadow-xl z-50 overflow-hidden`}>
                    <button
                      onClick={() => { setShowBlockMenu(false); onBlockSlot(); }}
                      className="w-full px-4 py-3 text-left text-[12px] font-semibold text-slate-700 hover:bg-slate-50 transition-colors flex items-center gap-2"
                    >
                      <Lock className="w-3.5 h-3.5 text-slate-400" />
                      {t('Αποκλεισμός ώρας', 'Block Time Slot')}
                    </button>
                    <button
                      onClick={() => { setShowBlockMenu(false); onBlockDay(); }}
                      className="w-full px-4 py-3 text-left text-[12px] font-semibold text-slate-700 hover:bg-slate-50 transition-colors flex items-center gap-2 border-t border-slate-100"
                    >
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      {t('Αποκλεισμός ημέρας', 'Block Entire Day')}
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* New Appointment */}
          <button
            onClick={onNewAppointment}
            className="h-9 px-4 flex items-center gap-2 text-[11px] font-black bg-gradient-to-r from-indigo-600 to-violet-600 text-white rounded-lg shadow-lg shadow-indigo-200 hover:shadow-indigo-300 hover:scale-[1.02] transition-all"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">{t('Νέο ραντεβού', 'New Appointment')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
