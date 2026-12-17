import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Bus,
  CheckCircle2,
  FileBarChart2,
  Fuel,
  IndianRupee,
  RefreshCw,
  Route as RouteIcon,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { SchoolClass } from '../../types/school';
import {
  ACADEMIC_YEARS,
  formatRupees,
  type MaintenanceAlert,
  type TransportBus,
  type TransportRoute,
  type TransportSummary,
} from './transport/types';
import {
  BusManagementSection,
  BusRouteManagementSection,
} from './transport/BusAndRouteSections';
import {
  StudentTransportSection,
  TransportFeeManagementSection,
} from './transport/StudentAndFeeSections';
import {
  FuelManagementSection,
  MaintenanceSection,
  TransportReportsSection,
} from './transport/FuelMaintenanceReportSections';

type TransportTab =
  | 'buses'
  | 'routes'
  | 'students'
  | 'fees'
  | 'fuel'
  | 'maintenance'
  | 'reports';

const TABS: Array<{ id: TransportTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'buses', label: 'Bus Management', icon: Bus },
  { id: 'routes', label: 'Bus Routes', icon: RouteIcon },
  { id: 'students', label: 'Student Transport', icon: Users },
  { id: 'fees', label: 'Transport Fees', icon: IndianRupee },
  { id: 'fuel', label: 'Fuel Management', icon: Fuel },
  { id: 'maintenance', label: 'Maintenance & Service', icon: Wrench },
  { id: 'reports', label: 'Reports & Export', icon: FileBarChart2 },
];

export function TransportManagementModule() {
  const [activeTab, setActiveTab] = useState<TransportTab>('buses');
  const [academicYear, setAcademicYear] = useState<string>(ACADEMIC_YEARS[0]);
  const [summary, setSummary] = useState<TransportSummary | null>(null);
  const [alerts, setAlerts] = useState<MaintenanceAlert[]>([]);
  const [buses, setBuses] = useState<TransportBus[]>([]);
  const [routes, setRoutes] = useState<TransportRoute[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const showFeedback = useCallback((type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
  }, []);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 6000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const loadCoreData = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      try {
        const [summaryRes, busesRes, routesRes, classesRes] = await Promise.all([
          apiRequest<{ summary: TransportSummary; alerts: MaintenanceAlert[] }>(
            `/api/transport/summary?academic_year=${encodeURIComponent(academicYear)}`
          ),
          apiRequest<{ buses: TransportBus[] }>('/api/transport/buses'),
          apiRequest<{ routes: TransportRoute[] }>('/api/transport/routes'),
          apiRequest<{ classes: SchoolClass[] }>('/api/classes'),
        ]);
        setSummary(summaryRes.summary);
        setAlerts(summaryRes.alerts || []);
        setBuses(busesRes.buses || []);
        setRoutes(routesRes.routes || []);
        setClasses(classesRes.classes || []);
      } catch (err) {
        showFeedback(
          'error',
          err instanceof Error ? err.message : 'Unable to load Transport Management data.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [academicYear, showFeedback]
  );

  useEffect(() => {
    void loadCoreData(false);
  }, [loadCoreData]);

  useEffect(() => {
    const handleReload = () => {
      void loadCoreData(true);
    };
    window.addEventListener('sbr:cloud-restored', handleReload);
    window.addEventListener('sbr:app-reconnected', handleReload);
    return () => {
      window.removeEventListener('sbr:cloud-restored', handleReload);
      window.removeEventListener('sbr:app-reconnected', handleReload);
    };
  }, [loadCoreData]);

  const handleDataChanged = useCallback(async () => {
    await loadCoreData(true);
  }, [loadCoreData]);

  const overdueCount = summary?.overdueAlertsCount ?? 0;
  const upcomingCount = summary?.upcomingAlertsCount ?? 0;

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <section className="bg-blue-950 text-white rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="min-w-0">
          <p className="text-xs font-medium text-blue-200 uppercase tracking-wider">
            Administrator Transport Control Center
          </p>
          <h2 className="mt-1 text-xl sm:text-2xl font-bold tracking-tight flex items-center gap-2.5">
            <Bus className="w-6 h-6 text-blue-300 shrink-0" />
            <span>School Transport Management</span>
          </h2>
          <p className="mt-1 text-xs text-blue-200">
            Manage buses, routes, student boarding, transport fees, fuel logs, service reminders &
            official PDF/Excel reports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <label className="flex items-center gap-2 bg-blue-900/80 border border-blue-800 rounded-lg px-3 py-1.5 text-xs">
            <span className="text-blue-200 font-medium">Year</span>
            <select
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              aria-label="Academic Year"
              className="bg-transparent text-white font-bold focus:outline-none cursor-pointer"
            >
              {ACADEMIC_YEARS.map((yr) => (
                <option key={yr} value={yr} className="text-slate-900">
                  {yr}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={() => void loadCoreData(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-blue-950 hover:bg-blue-50 text-xs font-bold transition-colors disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>
      </section>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-3 text-sm no-print ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
            )}
            <span className="font-medium">{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss notification"
            className="p-1 rounded-lg hover:bg-black/5 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Service Alert Strip (if any overdue or upcoming maintenance) */}
      {(overdueCount > 0 || upcomingCount > 0) && (
        <div
          className={`rounded-xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs no-print ${
            overdueCount > 0
              ? 'bg-rose-50 border-rose-200 text-rose-950'
              : 'bg-amber-50 border-amber-200 text-amber-950'
          }`}
        >
          <div className="flex items-start sm:items-center gap-2.5">
            {overdueCount > 0 ? (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5 sm:mt-0" />
            ) : (
              <BellRing className="w-4 h-4 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
            )}
            <div>
              <p className="font-bold">
                {overdueCount > 0
                  ? `${overdueCount} Overdue Bus Service Alert${overdueCount > 1 ? 's' : ''}`
                  : ''}
                {overdueCount > 0 && upcomingCount > 0 ? ' · ' : ''}
                {upcomingCount > 0
                  ? `${upcomingCount} Upcoming Service Reminder${upcomingCount > 1 ? 's' : ''}`
                  : ''}
              </p>
              {alerts[0] && (
                <p className="opacity-85 mt-0.5">
                  Latest: Bus {alerts[0].bus_number} ({alerts[0].service_type}) — {alerts[0].reason}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('maintenance')}
            className={`px-3 py-1.5 rounded-lg font-bold whitespace-nowrap self-start sm:self-center cursor-pointer ${
              overdueCount > 0
                ? 'bg-rose-700 hover:bg-rose-800 text-white'
                : 'bg-amber-700 hover:bg-amber-800 text-white'
            }`}
          >
            View Service Alerts
          </button>
        </div>
      )}

      {/* KPI Summary Cards */}
      {loading && !summary ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 no-print">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse"
            />
          ))}
        </div>
      ) : summary ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 no-print">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500">Fleet & Routes</p>
            <p className="mt-1 text-xl sm:text-2xl font-bold text-blue-950 tabular-nums">
              {summary.totalBuses} Buses
            </p>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              {summary.activeBuses} active · {summary.totalRoutes} routes · {summary.totalCapacity}{' '}
              seats
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500">Students Using Bus</p>
            <p className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
              {summary.studentsUsingBus}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              Linked to existing student records
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500">
              Transport Fee Collected ({academicYear})
            </p>
            <p className="mt-1 text-xl sm:text-2xl font-bold text-emerald-700 tabular-nums">
              {formatRupees(summary.totalFeeCollected)}
            </p>
            <p className="text-[11px] text-rose-700 font-semibold mt-1 tabular-nums">
              Pending: {formatRupees(summary.totalFeePending)}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs font-medium text-slate-500">This Month Expenses</p>
            <p className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
              {formatRupees(summary.monthlyTotalExpense)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
              Fuel {formatRupees(summary.monthlyFuelExpense)} · Service{' '}
              {formatRupees(summary.monthlyMaintenanceExpense)}
            </p>
          </div>
        </div>
      ) : null}

      {/* Mobile-Friendly Scrollable Navigation Tabs */}
      <div className="bg-white border border-slate-200 rounded-xl p-1.5 overflow-x-auto no-print">
        <div className="flex items-center gap-1 min-w-max">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            const badgeCount =
              tab.id === 'maintenance' ? overdueCount + upcomingCount : 0;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-950 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.label}</span>
                {badgeCount > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums ${
                      overdueCount > 0
                        ? 'bg-rose-600 text-white'
                        : 'bg-amber-500 text-white'
                    }`}
                  >
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Section */}
      <div>
        {activeTab === 'buses' && (
          <BusManagementSection
            buses={buses}
            onChanged={handleDataChanged}
            onFeedback={showFeedback}
          />
        )}

        {activeTab === 'routes' && (
          <BusRouteManagementSection
            routes={routes}
            buses={buses}
            onChanged={handleDataChanged}
            onFeedback={showFeedback}
          />
        )}

        {activeTab === 'students' && (
          <StudentTransportSection
            buses={buses}
            routes={routes}
            classes={classes}
            academicYear={academicYear}
            onChanged={handleDataChanged}
            onFeedback={showFeedback}
          />
        )}

        {activeTab === 'fees' && (
          <TransportFeeManagementSection
            buses={buses}
            routes={routes}
            classes={classes}
            academicYear={academicYear}
            onAcademicYearChange={setAcademicYear}
            onChanged={handleDataChanged}
            onFeedback={showFeedback}
          />
        )}

        {activeTab === 'fuel' && (
          <FuelManagementSection
            buses={buses}
            onChanged={handleDataChanged}
            onFeedback={showFeedback}
          />
        )}

        {activeTab === 'maintenance' && (
          <MaintenanceSection
            buses={buses}
            onChanged={handleDataChanged}
            onFeedback={showFeedback}
          />
        )}

        {activeTab === 'reports' && (
          <TransportReportsSection
            buses={buses}
            routes={routes}
            classes={classes}
            academicYear={academicYear}
            onAcademicYearChange={setAcademicYear}
            onFeedback={showFeedback}
          />
        )}
      </div>
    </div>
  );
}
