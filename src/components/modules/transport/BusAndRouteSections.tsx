import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bus,
  Edit3,
  MapPin,
  Phone,
  Plus,
  Route as RouteIcon,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../../../lib/api';
import { formatRupees, type TransportBus, type TransportRoute } from './types';

interface BusSectionProps {
  buses: TransportBus[];
  onChanged: () => Promise<void>;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

const EMPTY_BUS_FORM = {
  bus_number: '',
  registration_number: '',
  bus_name: '',
  route_name: '',
  driver_name: '',
  driver_mobile: '',
  conductor_name: '',
  conductor_mobile: '',
  seating_capacity: '40',
  status: 'Active' as 'Active' | 'Inactive' | 'Under Maintenance',
  notes: '',
};

export function BusManagementSection({ buses, onChanged, onFeedback }: BusSectionProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBus, setEditingBus] = useState<TransportBus | null>(null);
  const [form, setForm] = useState(EMPTY_BUS_FORM);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const filtered = buses.filter((b) => {
    if (statusFilter && b.status !== statusFilter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      b.bus_number.toLowerCase().includes(q) ||
      b.registration_number.toLowerCase().includes(q) ||
      b.bus_name.toLowerCase().includes(q) ||
      b.route_name.toLowerCase().includes(q) ||
      b.driver_name.toLowerCase().includes(q) ||
      b.driver_mobile.toLowerCase().includes(q) ||
      b.conductor_name.toLowerCase().includes(q)
    );
  });

  const openAdd = () => {
    setEditingBus(null);
    setForm(EMPTY_BUS_FORM);
    setModalOpen(true);
  };

  const openEdit = (bus: TransportBus) => {
    setEditingBus(bus);
    setForm({
      bus_number: bus.bus_number || '',
      registration_number: bus.registration_number || '',
      bus_name: bus.bus_name || '',
      route_name: bus.route_name || '',
      driver_name: bus.driver_name || '',
      driver_mobile: bus.driver_mobile || '',
      conductor_name: bus.conductor_name || '',
      conductor_mobile: bus.conductor_mobile || '',
      seating_capacity: String(bus.seating_capacity ?? 0),
      status: bus.status,
      notes: bus.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.bus_number.trim() || !form.registration_number.trim()) {
      onFeedback('error', 'Please enter both Bus Number and Vehicle Registration Number.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        seating_capacity: Number(form.seating_capacity || 0),
      };
      if (editingBus) {
        await apiRequest(`/api/transport/buses/${editingBus.id}`, {
          method: 'PUT',
          body: payload,
        });
        onFeedback('success', `Bus ${form.bus_number} updated and saved.`);
      } else {
        await apiRequest('/api/transport/buses', {
          method: 'POST',
          body: payload,
        });
        onFeedback('success', `Bus ${form.bus_number} added and saved.`);
      }
      setModalOpen(false);
      await onChanged();
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to save bus record.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (bus: TransportBus) => {
    setDeletingId(bus.id);
    try {
      await apiRequest(`/api/transport/buses/${bus.id}`, { method: 'DELETE' });
      onFeedback('success', `Bus ${bus.bus_number} removed.`);
      await onChanged();
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to delete bus record.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search bus number, reg no, driver, route..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
            <option value="Under Maintenance">Under Maintenance</option>
          </select>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg transition-colors shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add New Bus</span>
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <Bus className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-800">
            {buses.length === 0 ? 'No school buses added yet' : 'No buses match your search filter'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {buses.length === 0
              ? 'Click "Add New Bus" to register your school fleet with driver, conductor, and seating capacity details.'
              : 'Try clearing the search box or status filter.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((bus) => {
            const assigned = Number(bus.assigned_students || 0);
            const cap = Number(bus.seating_capacity || 0);
            const pct = cap > 0 ? Math.min(100, Math.round((assigned / cap) * 100)) : 0;
            return (
              <div
                key={bus.id}
                className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 hover:border-blue-300 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-bold text-blue-950">{bus.bus_number}</span>
                      <span className="text-xs font-mono font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
                        {bus.registration_number}
                      </span>
                    </div>
                    {bus.bus_name && (
                      <p className="text-xs font-medium text-slate-600 mt-0.5">{bus.bus_name}</p>
                    )}
                    {bus.route_name && (
                      <p className="text-xs text-blue-800 mt-0.5 flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{bus.route_name}</span>
                      </p>
                    )}
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-md text-xs font-bold shrink-0 ${
                      bus.status === 'Active'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : bus.status === 'Under Maintenance'
                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                        : 'bg-slate-100 text-slate-600 border border-slate-200'
                    }`}
                  >
                    {bus.status}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 text-xs">
                  <div className="bg-slate-50 rounded-lg p-2.5">
                    <p className="text-[11px] font-semibold text-slate-500">Driver</p>
                    <p className="font-bold text-slate-900 mt-0.5">{bus.driver_name || 'Not assigned'}</p>
                    {bus.driver_mobile && (
                      <a
                        href={`tel:${bus.driver_mobile}`}
                        className="inline-flex items-center gap-1 text-blue-700 font-medium mt-0.5 hover:underline"
                      >
                        <Phone className="w-3 h-3" />
                        <span>{bus.driver_mobile}</span>
                      </a>
                    )}
                  </div>
                  <div className="bg-slate-50 rounded-lg p-2.5">
                    <p className="text-[11px] font-semibold text-slate-500">Conductor</p>
                    <p className="font-bold text-slate-900 mt-0.5">{bus.conductor_name || 'Not assigned'}</p>
                    {bus.conductor_mobile && (
                      <a
                        href={`tel:${bus.conductor_mobile}`}
                        className="inline-flex items-center gap-1 text-blue-700 font-medium mt-0.5 hover:underline"
                      >
                        <Phone className="w-3 h-3" />
                        <span>{bus.conductor_mobile}</span>
                      </a>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-600 font-medium flex items-center gap-1">
                      <Users className="w-3.5 h-3.5 text-blue-700" />
                      Students: <strong className="text-slate-900">{assigned}</strong> / {cap} seats
                    </span>
                    <span className="text-slate-500 tabular-nums">
                      Odometer: <strong>{Number(bus.latest_odometer_km || 0).toLocaleString('en-IN')} km</strong>
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        pct >= 95 ? 'bg-rose-600' : pct >= 75 ? 'bg-amber-500' : 'bg-blue-700'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                  <div className="flex flex-wrap gap-3 text-slate-600">
                    <span>
                      Fuel: <strong className="text-slate-900">{formatRupees(bus.total_fuel_expense)}</strong>
                    </span>
                    <span>
                      Maint: <strong className="text-slate-900">{formatRupees(bus.total_maintenance_expense)}</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEdit(bus)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === bus.id}
                      onClick={() => void handleDelete(bus)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-700 font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{deletingId === bus.id ? '...' : 'Delete'}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-xl sm:rounded-2xl rounded-t-2xl max-h-[92vh] overflow-y-auto shadow-xl">
            <div className="sticky top-0 bg-white border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingBus ? `Edit Bus — ${editingBus.bus_number}` : 'Add New School Bus'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Bus Number <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={form.bus_number}
                    onChange={(e) => setForm({ ...form, bus_number: e.target.value })}
                    placeholder="e.g., BUS-01"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Vehicle Registration Number <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={form.registration_number}
                    onChange={(e) => setForm({ ...form, registration_number: e.target.value.toUpperCase() })}
                    placeholder="e.g., KA-33-F-1234"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Bus Name / Identification
                  </label>
                  <input
                    type="text"
                    value={form.bus_name}
                    onChange={(e) => setForm({ ...form, bus_name: e.target.value })}
                    placeholder="e.g., SBR Express 1 / Tata Starbus"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Bus Route</label>
                  <input
                    type="text"
                    value={form.route_name}
                    onChange={(e) => setForm({ ...form, route_name: e.target.value })}
                    placeholder="e.g., Shorapur Town - Hasnapur"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Driver Name</label>
                  <input
                    type="text"
                    value={form.driver_name}
                    onChange={(e) => setForm({ ...form, driver_name: e.target.value })}
                    placeholder="Full name"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Driver Mobile Number</label>
                  <input
                    type="tel"
                    value={form.driver_mobile}
                    onChange={(e) => setForm({ ...form, driver_mobile: e.target.value })}
                    placeholder="10-digit mobile number"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Conductor Name</label>
                  <input
                    type="text"
                    value={form.conductor_name}
                    onChange={(e) => setForm({ ...form, conductor_name: e.target.value })}
                    placeholder="Full name"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Conductor Mobile Number</label>
                  <input
                    type="tel"
                    value={form.conductor_mobile}
                    onChange={(e) => setForm({ ...form, conductor_mobile: e.target.value })}
                    placeholder="10-digit mobile number"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Seating Capacity</label>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={form.seating_capacity}
                    onChange={(e) => setForm({ ...form, seating_capacity: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Current Bus Status</label>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        status: e.target.value as 'Active' | 'Inactive' | 'Under Maintenance',
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                    <option value="Under Maintenance">Under Maintenance</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Notes / Remarks</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Optional insurance/fitness notes..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : editingBus ? 'Update Bus' : 'Save Bus'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

interface RouteSectionProps {
  routes: TransportRoute[];
  buses: TransportBus[];
  onChanged: () => Promise<void>;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

const EMPTY_ROUTE_FORM = {
  route_number: '',
  route_name: '',
  starting_point: '',
  destination: 'SBR Public School, Shorapur',
  distance_km: '',
  bus_id: '',
  monthly_fee: '',
  annual_fee: '',
  status: 'Active' as 'Active' | 'Inactive',
};

export function BusRouteManagementSection({
  routes,
  buses,
  onChanged,
  onFeedback,
}: RouteSectionProps) {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRoute, setEditingRoute] = useState<TransportRoute | null>(null);
  const [form, setForm] = useState(EMPTY_ROUTE_FORM);
  const [stops, setStops] = useState<string[]>([]);
  const [newStopText, setNewStopText] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const filtered = routes.filter((r) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      r.route_number.toLowerCase().includes(q) ||
      r.route_name.toLowerCase().includes(q) ||
      r.starting_point.toLowerCase().includes(q) ||
      r.destination.toLowerCase().includes(q) ||
      (r.bus_number || '').toLowerCase().includes(q) ||
      r.stops.some((s) => s.toLowerCase().includes(q))
    );
  });

  const openAdd = () => {
    setEditingRoute(null);
    setForm(EMPTY_ROUTE_FORM);
    setStops([]);
    setNewStopText('');
    setModalOpen(true);
  };

  const openEdit = (route: TransportRoute) => {
    setEditingRoute(route);
    setForm({
      route_number: route.route_number,
      route_name: route.route_name,
      starting_point: route.starting_point,
      destination: route.destination,
      distance_km: String(route.distance_km ?? ''),
      bus_id: route.bus_id ? String(route.bus_id) : '',
      monthly_fee: String(route.monthly_fee ?? ''),
      annual_fee: String(route.annual_fee ?? ''),
      status: route.status,
    });
    setStops(Array.isArray(route.stops) ? [...route.stops] : []);
    setNewStopText('');
    setModalOpen(true);
  };

  const addStop = () => {
    const cleaned = newStopText.trim();
    if (!cleaned) return;
    // Allow comma-separated quick entry too
    const additions = cleaned
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    setStops((prev) => [...prev, ...additions]);
    setNewStopText('');
  };

  const moveStop = (idx: number, dir: -1 | 1) => {
    const next = idx + dir;
    if (next < 0 || next >= stops.length) return;
    setStops((prev) => {
      const copy = [...prev];
      const temp = copy[idx];
      copy[idx] = copy[next];
      copy[next] = temp;
      return copy;
    });
  };

  const removeStop = (idx: number) => {
    setStops((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.route_number.trim() || !form.route_name.trim() || !form.starting_point.trim()) {
      onFeedback('error', 'Route Number, Route Name, and Starting Point are required.');
      return;
    }
    const finalStops = newStopText.trim()
      ? [...stops, ...newStopText.split(',').map((s) => s.trim()).filter(Boolean)]
      : stops;

    setSaving(true);
    try {
      const payload = {
        ...form,
        stops: finalStops,
        distance_km: Number(form.distance_km || 0),
        bus_id: form.bus_id ? Number(form.bus_id) : null,
        monthly_fee: Number(form.monthly_fee || 0),
        annual_fee: Number(form.annual_fee || 0),
      };
      if (editingRoute) {
        await apiRequest(`/api/transport/routes/${editingRoute.id}`, {
          method: 'PUT',
          body: payload,
        });
        onFeedback('success', `Route ${form.route_number} updated.`);
      } else {
        await apiRequest('/api/transport/routes', {
          method: 'POST',
          body: payload,
        });
        onFeedback('success', `Route ${form.route_number} added.`);
      }
      setModalOpen(false);
      await onChanged();
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to save route.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (route: TransportRoute) => {
    setDeletingId(route.id);
    try {
      await apiRequest(`/api/transport/routes/${route.id}`, { method: 'DELETE' });
      onFeedback('success', `Route ${route.route_number} removed.`);
      await onChanged();
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Unable to delete route.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search route number, name, bus, or stop..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg transition-colors shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add New Route</span>
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
          <RouteIcon className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-800">
            {routes.length === 0 ? 'No bus routes configured yet' : 'No routes match your search'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Add bus routes with starting point, stops, distance in KM, assigned bus, and monthly/annual fees.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((route) => (
            <div
              key={route.id}
              className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 hover:border-blue-300 transition-colors"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-mono font-bold bg-blue-50 text-blue-800 border border-blue-200 px-2 py-0.5 rounded">
                      {route.route_number}
                    </span>
                    <h4 className="text-base font-bold text-slate-900">{route.route_name}</h4>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                        route.status === 'Active'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {route.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">
                    <strong>{route.starting_point}</strong> → <strong>{route.destination}</strong> ·{' '}
                    <span className="font-semibold text-slate-800">{route.distance_km} km</span>
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEdit(route)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    disabled={deletingId === route.id}
                    onClick={() => void handleDelete(route)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 hover:bg-rose-50 text-xs font-semibold text-rose-700 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs bg-slate-50 rounded-lg p-3">
                <div>
                  <p className="text-slate-500">Assigned Bus</p>
                  <p className="font-bold text-slate-900 mt-0.5">
                    {route.bus_number ? `${route.bus_number}` : 'Unassigned'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Students</p>
                  <p className="font-bold text-slate-900 mt-0.5">{route.assigned_students || 0} students</p>
                </div>
                <div>
                  <p className="text-slate-500">Monthly Fee</p>
                  <p className="font-bold text-blue-900 mt-0.5">{formatRupees(route.monthly_fee)}</p>
                </div>
                <div>
                  <p className="text-slate-500">Annual Fee</p>
                  <p className="font-bold text-emerald-800 mt-0.5">{formatRupees(route.annual_fee)}</p>
                </div>
              </div>

              {route.stops.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold text-slate-500 mb-1.5">
                    Route Stops ({route.stops.length})
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {route.stops.map((stop, idx) => (
                      <span
                        key={`${route.id}-stop-${idx}`}
                        className="inline-flex items-center gap-1 text-xs bg-white border border-slate-200 text-slate-700 px-2.5 py-1 rounded-md"
                      >
                        <span className="text-[10px] font-mono font-bold text-blue-700">{idx + 1}.</span>
                        <span>{stop}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-xl sm:rounded-2xl rounded-t-2xl max-h-[92vh] overflow-y-auto shadow-xl">
            <div className="sticky top-0 bg-white border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingRoute ? `Edit Route — ${editingRoute.route_number}` : 'Add New Bus Route'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Route Number <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={form.route_number}
                    onChange={(e) => setForm({ ...form, route_number: e.target.value })}
                    placeholder="e.g., R-01"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Route Name <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={form.route_name}
                    onChange={(e) => setForm({ ...form, route_name: e.target.value })}
                    placeholder="e.g., Shorapur Main Line"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Starting Point <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={form.starting_point}
                    onChange={(e) => setForm({ ...form, starting_point: e.target.value })}
                    placeholder="e.g., Bus Stand Circle"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Destination</label>
                  <input
                    type="text"
                    value={form.destination}
                    onChange={(e) => setForm({ ...form, destination: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Distance (KM)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.1"
                    value={form.distance_km}
                    onChange={(e) => setForm({ ...form, distance_km: e.target.value })}
                    placeholder="e.g., 14.5"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Bus Assigned to Route
                  </label>
                  <select
                    value={form.bus_id}
                    onChange={(e) => setForm({ ...form, bus_id: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="">-- Unassigned --</option>
                    {buses.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bus_number} ({b.registration_number})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Monthly Transport Fee (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={form.monthly_fee}
                    onChange={(e) => {
                      const val = e.target.value;
                      const num = Number(val || 0);
                      setForm((prev) => ({
                        ...prev,
                        monthly_fee: val,
                        annual_fee:
                          prev.annual_fee === '' ||
                          Number(prev.annual_fee) === Number(prev.monthly_fee || 0) * 10
                            ? num > 0
                              ? String(num * 10)
                              : ''
                            : prev.annual_fee,
                      }));
                    }}
                    placeholder="e.g., 800"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Annual Transport Fee (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={form.annual_fee}
                    onChange={(e) => setForm({ ...form, annual_fee: e.target.value })}
                    placeholder="e.g., 8000"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Route Status</label>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm({ ...form, status: e.target.value as 'Active' | 'Inactive' })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
              </div>

              {/* Multi-stop builder */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                <label className="block text-xs font-bold text-slate-800">
                  All Stops Along the Route ({stops.length})
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newStopText}
                    onChange={(e) => setNewStopText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addStop();
                      }
                    }}
                    placeholder="Enter stop name (or comma-separated stops)..."
                    className="flex-1 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="button"
                    onClick={addStop}
                    className="px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg shrink-0 cursor-pointer"
                  >
                    Add Stop
                  </button>
                </div>
                {stops.length > 0 && (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                    {stops.map((stop, idx) => (
                      <div
                        key={`edit-stop-${idx}`}
                        className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs"
                      >
                        <span className="font-medium text-slate-800 truncate">
                          <span className="font-mono text-blue-700 font-bold mr-1.5">{idx + 1}.</span>
                          {stop}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => moveStop(idx, -1)}
                            disabled={idx === 0}
                            className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveStop(idx, 1)}
                            disabled={idx === stops.length - 1}
                            className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeStop(idx)}
                            className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : editingRoute ? 'Update Route' : 'Save Route'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
